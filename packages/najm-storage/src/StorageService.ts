// ============================================================================
// najm-storage - Storage Service
// ============================================================================

import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve as resolvePath, sep } from 'node:path';
import { Service, Meta, Inject, DI, Container, LoggerService, HttpError } from 'najm-core';
import { Events } from 'najm-event';
import { STORAGE_CONFIG } from './tokens';
import type { StorageConfig, IStorageProvider, FileInfo, StorageSchema, StorageDialect, ProcessFileOptions, ListOptions, ListResult, NamespaceInfo, UsageSummary, UsageCategory, BucketConfig, PreviewOptions, TagInfo, StorageCapabilities, MoveOptions, BatchDeleteResult } from './types';
import { LocalStorageProvider } from './providers/LocalStorageProvider';
import { DbStorageProvider } from './providers/DbStorageProvider';
import { storageSchema as pgSchema } from './schema/pg';
import { storageSchema as sqliteSchema } from './schema/sqlite';
import { storageSchema as mysqlSchema } from './schema/mysql';
import { StorageValidator } from './StorageValidator';
import { isStoragePath, isFileObject, getFileExtension, FileCategory } from './fileUtils';
import { eq, and, isNull, sql } from 'drizzle-orm';

function detectDialect(db: any): StorageDialect {
  const name: string = db?.dialect?.constructor?.name?.toLowerCase() ?? '';
  if (name.includes('mysql')) return 'mysql';
  if (name.includes('pg') || name.includes('postgres')) return 'pg';
  return 'sqlite'; // covers SQLiteAsyncDialect, SQLiteSyncDialect, and fallback
}

function schemaForDialect(dialect: StorageDialect): StorageSchema {
  if (dialect === 'pg') return pgSchema;
  if (dialect === 'mysql') return mysqlSchema;
  return sqliteSchema;
}

function summarizeUsage(files: FileInfo[]): UsageSummary {
  const categoryMap = new Map<string, UsageCategory>();
  let totalBytes = 0;

  for (const f of files) {
    totalBytes += f.size;
    const key = f.category.toLowerCase();
    const existing = categoryMap.get(key);
    if (existing) {
      existing.count++;
      existing.bytes += f.size;
    } else {
      categoryMap.set(key, { category: key, count: 1, bytes: f.size });
    }
  }

  return {
    totalBytes,
    totalCount: files.length,
    categories: Array.from(categoryMap.values()),
  };
}

function encodePathSegments(path: string): string {
  return path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
}

function parseBoundedInt(value: number | undefined, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(Math.max(min, Math.round(value)), max);
}

@Service()
@Meta({ layer: 'plugin' })
export class StorageService {
  @DI() private container!: Container;
  @Inject(STORAGE_CONFIG) private config!: StorageConfig;
  @Inject(LoggerService) private log!: LoggerService;
  @Inject(StorageValidator) private validator!: StorageValidator;
  @Events() private events!: { emit: (event: string, data?: any) => void; on: (event: string, handler: (data: any) => void) => void };

  private provider!: IStorageProvider;

  // ============================================================================
  // LIFECYCLE
  // ============================================================================

  async configure(): Promise<void> {
    if (this.config.provider === 'database') {
      const dbName = this.config.database ?? 'default';
      const db = this.container.get(`Database:${dbName}`);
      const dialect = this.config.dialect ?? detectDialect(db);
      const schema = this.config.schema ?? schemaForDialect(dialect);

      this.log.debug(`Storage: using ${dialect} schema for database "${dbName}"`);
      this.provider = new DbStorageProvider(db, schema, dialect);
    } else {
      const basePath = this.config.basePath ?? 'storage';
      this.provider = new LocalStorageProvider(basePath, this.config.preview);
    }

    // Auto-create fixed buckets from config
    await this.seedFixedBuckets();
  }

  private async seedFixedBuckets(): Promise<void> {
    if (!this.config.buckets?.length) return;
    for (const item of this.config.buckets) {
      const config: BucketConfig = typeof item === 'string' ? { name: item } : item;
      try {
        if (this.provider.createBucket) {
          await this.provider.createBucket(config);
          this.log.info(`Storage: auto-created bucket "${config.name}"`);
        }
      } catch (err: any) {
        if (err?.message?.includes('already exists')) {
          this.log.debug(`Storage: bucket "${config.name}" already exists`);
        } else {
          this.log.error(`Storage: failed to create bucket "${config.name}"`, err);
        }
      }
    }
  }

  async activate(): Promise<void> {
    if (this.config.enableCascadeDelete !== false) {
      this.events.on('namespace:deleted', async ({ namespace }: { namespace: string }) => {
        try {
          await this.provider.deleteAll(namespace);
          this.log.info(`Storage: cascade-deleted all files for namespace "${namespace}"`);
        } catch (err) {
          this.log.error(`Storage: cascade-delete failed for namespace "${namespace}"`, err);
        }
      });
    }
  }

  async onReady(): Promise<void> {
    this.log.debug(`Storage plugin ready: provider=${this.config.provider}`);
  }

  // ============================================================================
  // PUBLIC API
  // ============================================================================

  async listFiles(namespace: string): Promise<FileInfo[]> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    return this.list(safeNamespace);
  }

  async getFileInfo(namespace: string, rawPath: string): Promise<FileInfo> {
    const target = this.validator.resolveTarget(namespace, rawPath);
    return this.getInfoOrThrow(target.namespace, target.filePath);
  }

  async serveFile(namespace: string, rawPath: string): Promise<Response> {
    const target = this.validator.resolveTarget(namespace, rawPath);
    const data = await this.get(target.namespace, target.filePath);
    const fileData = this.validator.ensureFileExists(data, target.filePath);
    const mimeType = this.validator.resolveMimeType(null, target.filePath);

    return new Response(new Uint8Array(fileData), {
      headers: {
        'Content-Type': mimeType,
        'Content-Length': String(fileData.length),
        'Cache-Control': this.cacheControlFor(target.namespace, target.filePath),
      },
    });
  }

  /**
   * The `Cache-Control` of a served file or preview: `cacheControl`, else the
   * deprecated `cacheMaxAge` as public caching, else nothing kept. Storage
   * routes usually sit behind guards, and a `public` response may be stored by
   * a shared cache even when the request carried credentials.
   */
  private cacheControlFor(namespace: string, filePath: string): string {
    const { cacheControl, cacheMaxAge } = this.config;
    if (typeof cacheControl === 'function') return cacheControl({ namespace, filePath });
    if (cacheControl) return cacheControl;
    if (cacheMaxAge !== undefined) return `public, max-age=${cacheMaxAge}`;
    return 'private, no-store';
  }

  async servePreview(namespace: string, rawPath: string, opts: PreviewOptions): Promise<Response | null> {
    if (!this.config.preview?.enabled) return null;
    const target = this.validator.resolveTarget(namespace, rawPath);
    const info = await this.getInfoOrThrow(target.namespace, target.filePath);
    if (info.category !== FileCategory.IMAGE) return null;
    if (!this.provider.getPreview) return null;
    const previewOptions = this.normalizePreviewOptions(opts);
    const data = await this.provider.getPreview!(target.namespace, target.filePath, previewOptions);
    if (!data) return null;
    const contentType = previewOptions.format === 'original'
      ? info.mimeType
      : `image/${previewOptions.format}`;
    return new Response(data as any, {
      headers: {
        'Content-Type': contentType,
        'Cache-Control': this.cacheControlFor(target.namespace, target.filePath),
      },
    });
  }

  private normalizePreviewOptions(opts: PreviewOptions): PreviewOptions {
    const maxDimension = this.config.preview?.maxDimension ?? 2048;
    const defaultQuality = this.config.preview?.defaultQuality ?? 80;
    const width = parseBoundedInt(opts.width, 1, maxDimension);
    const height = parseBoundedInt(opts.height, 1, maxDimension);
    const quality = parseBoundedInt(opts.quality, 1, 100) ?? defaultQuality;
    const format = opts.format ?? 'original';
    const fit = opts.fit ?? 'cover';
    return { width, height, quality, format, fit };
  }

  async uploadFile(
    namespace: string,
    rawPath: string,
    body: ArrayBuffer,
    contentType: string | undefined,
  ): Promise<{ message: string; namespace: string; filePath: string; size: number; mimeType: string }> {
    const target = this.validator.resolveUploadTarget(namespace, rawPath, contentType);
    const data = Buffer.from(body);

    await this.save(target.namespace, target.filePath, data, target.mimeType);

    return {
      message: 'File uploaded',
      namespace: target.namespace,
      filePath: target.filePath,
      size: data.length,
      mimeType: target.mimeType,
    };
  }

  async deleteFile(namespace: string, rawPath: string): Promise<{ message: string; namespace: string; filePath: string }> {
    const target = this.validator.resolveTarget(namespace, rawPath);
    await this.deleteOrThrow(target.namespace, target.filePath);

    return {
      message: 'File deleted',
      namespace: target.namespace,
      filePath: target.filePath,
    };
  }

  async deleteNamespace(namespace: string): Promise<{ message: string; namespace: string }> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    await this.deleteAll(safeNamespace);

    return {
      message: 'Namespace deleted',
      namespace: safeNamespace,
    };
  }

  async get(namespace: string, filePath: string): Promise<Buffer | null> {
    const target = this.validator.resolveTarget(namespace, filePath);
    return this.provider.get(target.namespace, target.filePath);
  }

  async save(
    namespace: string,
    filePath: string,
    data: Buffer,
    mimeType: string,
  ): Promise<void> {
    const target = this.validator.resolveUploadTarget(namespace, filePath, mimeType);

    this.validator.validateSize(data.length);
    this.validator.validateSecurity(target.mimeType, target.filePath);
    this.validator.validateCategory(target.mimeType);

    await this.provider.save(target.namespace, target.filePath, data, target.mimeType);
    this.events.emit('storage.saved', {
      namespace: target.namespace,
      filePath: target.filePath,
      mimeType: target.mimeType,
      size: data.length,
    });
  }

  async createFolder(namespace: string, folderPath: string): Promise<string> {
    const cleaned = folderPath.replace(/^\/+|\/+$/g, '');
    if (!cleaned) throw new Error('Folder path is required');
    const placeholder = `${cleaned}/.keep`;
    const target = this.validator.resolveTarget(namespace, placeholder);
    await this.provider.save(target.namespace, target.filePath, Buffer.alloc(0), 'application/octet-stream');
    this.events.emit('storage.saved', {
      namespace: target.namespace,
      filePath: target.filePath,
      mimeType: 'application/octet-stream',
      size: 0,
    });
    return target.filePath;
  }

  async delete(namespace: string, filePath: string): Promise<boolean> {
    const target = this.validator.resolveTarget(namespace, filePath);
    const deleted = await this.provider.delete(target.namespace, target.filePath);

    if (deleted) {
      this.events.emit('storage.deleted', { namespace: target.namespace, filePath: target.filePath });
    }

    return deleted;
  }

  async getInfo(namespace: string, filePath: string): Promise<FileInfo | null> {
    const target = this.validator.resolveTarget(namespace, filePath);
    return this.provider.getInfo(target.namespace, target.filePath);
  }

  async getInfoOrThrow(namespace: string, filePath: string, message?: string): Promise<FileInfo> {
    const target = this.validator.resolveTarget(namespace, filePath);
    const info = await this.provider.getInfo(target.namespace, target.filePath);
    return this.validator.ensureFileExists(info, target.filePath, message);
  }

  async list(namespace: string): Promise<FileInfo[]> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    return this.provider.list(safeNamespace);
  }

  async deleteAll(namespace: string): Promise<void> {
    const safeNamespace = this.validator.validateNamespace(namespace);

    await this.provider.deleteAll(safeNamespace);
    this.events.emit('storage.namespace.deleted', { namespace: safeNamespace });
  }

  async deleteOrThrow(namespace: string, filePath: string, message?: string): Promise<void> {
    const target = this.validator.resolveTarget(namespace, filePath);
    const deleted = await this.delete(target.namespace, target.filePath);
    this.validator.ensureDeleteSucceeded(deleted, target.filePath, message);
  }

  async saveBase64(namespace: string, filePath: string, base64: string, mimeType?: string): Promise<void> {
    const target = this.validator.resolveUploadTarget(namespace, filePath, mimeType);
    const data = this.validator.decodeBase64(base64);
    await this.save(target.namespace, target.filePath, data, target.mimeType);
  }

  async uploadBase64File(namespace: string, filePath: string, base64: string, mimeType?: string): Promise<FileInfo> {
    await this.saveBase64(namespace, filePath, base64, mimeType);
    return this.getInfoOrThrow(namespace, filePath);
  }

  async uploadFromPath(namespace: string, filePath: string, sourcePath: string): Promise<FileInfo> {
    const policy = this.config.mcpUploadFromPath;
    if (!policy?.allowedRoots?.length ||
        (process.env.NODE_ENV === 'production' && policy.allowInProduction !== true)) {
      throw new Error('Server-path uploads are disabled');
    }
    if (!isAbsolute(sourcePath)) throw new Error('Source path must be absolute');
    const absolute = await realpath(resolvePath(sourcePath));
    const permitted = await Promise.all(policy.allowedRoots.map(async (root) => {
      const resolvedRoot = await realpath(resolvePath(root));
      const info = await stat(resolvedRoot);
      if (!info.isDirectory()) throw new Error(`Allowed root is not a directory: ${root}`);
      const inside = relative(resolvedRoot, absolute);
      return inside !== '..' && !inside.startsWith(`..${sep}`) && !isAbsolute(inside);
    }));
    if (!permitted.includes(true)) throw new Error('Source path is outside the allowed roots');
    const info = await stat(absolute).catch(() => null);
    if (!info || !info.isFile()) {
      throw new Error(`Source file not found: ${absolute}`);
    }
    this.validator.validateSize(info.size);
    const data = await readFile(absolute);
    const mimeType = this.validator.resolveMimeType(null, absolute);
    await this.save(namespace, filePath, Buffer.from(data), mimeType);
    return this.getInfoOrThrow(namespace, filePath);
  }

  async copy(sourceNs: string, targetNs: string): Promise<void> {
    const safeSource = this.validator.validateNamespace(sourceNs);
    const safeTarget = this.validator.validateNamespace(targetNs);
    return this.provider.copy(safeSource, safeTarget);
  }

  // ============================================================================
  // STUDIO API — higher-level methods for the admin UI
  // ============================================================================

  async listNamespaces(): Promise<NamespaceInfo[]> {
    if (!this.provider.listNamespaces) throw new Error('Provider does not support namespace listing');
    return this.provider.listNamespaces();
  }

  async listBuckets(): Promise<BucketConfig[]> {
    if (!this.provider.listBuckets) throw new Error('Provider does not support bucket listing');
    return this.provider.listBuckets();
  }

  async createBucket(config: BucketConfig): Promise<void> {
    this.validator.validateNamespace(config.name);
    if (!this.provider.createBucket) throw new Error('Provider does not support bucket creation');
    return this.provider.createBucket(config);
  }

  async updateBucket(name: string, patch: Partial<BucketConfig>): Promise<void> {
    this.validator.validateNamespace(name);
    if (patch.name) this.validator.validateNamespace(patch.name);
    if (!this.provider.updateBucket) throw new Error('Provider does not support bucket updates');
    return this.provider.updateBucket(name, patch);
  }

  async deleteBucket(name: string): Promise<void> {
    this.validator.validateNamespace(name);
    if (!this.provider.deleteBucket) throw new Error('Provider does not support bucket deletion');
    return this.provider.deleteBucket(name);
  }

  async listObjects(namespace: string, options?: ListOptions): Promise<ListResult> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    if (this.provider.listObjects) return this.provider.listObjects(safeNamespace, options);
    return { files: await this.provider.list(safeNamespace), folders: [], nextCursor: null };
  }

  /**
   * Gives a file another path. A taken path is refused (409) unless
   * `overwrite`, which replaces the file there; a failure keeps both.
   */
  async moveFile(namespace: string, from: string, to: string, options: MoveOptions = {}): Promise<void> {
    if (!this.provider.move) throw new Error('Provider does not support move');
    const safeNs = this.validator.validateNamespace(namespace);
    const safeFrom = this.validator.normalizePath(from);
    const safeTo = this.validator.normalizePath(to);
    if (safeFrom === safeTo) return;
    await this.provider.move(safeNs, safeFrom, safeTo, { overwrite: options.overwrite === true });
    this.events.emit('storage.moved', { namespace: safeNs, from: safeFrom, to: safeTo });
  }

  /** Copies a file. A taken path is refused (409) unless `overwrite`. */
  async copyFile(namespace: string, from: string, to: string, options: MoveOptions = {}): Promise<void> {
    if (!this.provider.copyFile) throw new Error('Provider does not support copyFile');
    const safeNs = this.validator.validateNamespace(namespace);
    const safeFrom = this.validator.normalizePath(from);
    const safeTo = this.validator.normalizePath(to);
    if (safeFrom === safeTo) return;
    await this.provider.copyFile(safeNs, safeFrom, safeTo, { overwrite: options.overwrite === true });
    this.events.emit('storage.copied', { namespace: safeNs, from: safeFrom, to: safeTo });
  }

  /** Whether this storage keeps deleted files. The bundled database schemas do not. */
  private get hasTrash(): boolean {
    return this.provider.getCapabilities ? this.provider.getCapabilities().trash : !!this.provider.softDelete;
  }

  private ensureTrash(): void {
    if (!this.hasTrash) HttpError.create(409, 'This storage has no Trash: ask for a permanent deletion instead');
  }

  /**
   * Moves files to the Trash, or with `hard` deletes the live files for good.
   * One is never done in place of the other: a storage without a Trash refuses
   * the whole request, and a file that could not be moved is reported in `failed`.
   */
  async batchDelete(namespace: string, paths: string[], opts: { hard?: boolean } = {}): Promise<BatchDeleteResult> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    if (!opts.hard) this.ensureTrash();
    const result: BatchDeleteResult = { deleted: [], failed: [], errors: [] };
    for (const raw of paths) {
      try {
        const filePath = this.validator.normalizePath(raw);
        const done = opts.hard
          ? await this.provider.delete(safeNamespace, filePath)
          : await this.provider.softDelete!(safeNamespace, filePath);
        this.validator.ensureDeleteSucceeded(done, filePath);
        result.deleted.push(raw);
      } catch (error) {
        result.failed.push(raw);
        // A disk or database error names the server's own folders and queries: only its code leaves.
        const { status, message, code } = error as { status?: number; message?: string; code?: string };
        result.errors.push({ path: raw, message: status && message ? message : `Could not be deleted${code ? ` (${code})` : ''}` });
      }
    }
    if (result.deleted.length) this.events.emit('storage.batchDeleted', { namespace: safeNamespace, deleted: result.deleted });
    return result;
  }

  /** Moves the live file to the Trash. False when there is none. */
  async softDeleteFile(namespace: string, filePath: string): Promise<boolean> {
    this.ensureTrash();
    const target = this.validator.resolveTarget(namespace, filePath);
    const ok = await this.provider.softDelete!(target.namespace, target.filePath);
    if (ok) this.events.emit('storage.deleted', { namespace: target.namespace, filePath: target.filePath });
    return ok;
  }

  /** Brings a file back from the Trash. False when the Trash has none; refused (409) when its place is taken. */
  async restoreFile(namespace: string, filePath: string): Promise<boolean> {
    if (!this.provider.restore) throw new Error('Provider does not support restore');
    const target = this.validator.resolveTarget(namespace, filePath);
    return this.provider.restore(target.namespace, target.filePath);
  }

  /** Deletes the trashed copy for good, never the live file. False when the Trash has none. */
  async purgeFile(namespace: string, filePath: string): Promise<boolean> {
    this.ensureTrash();
    if (!this.provider.purge) HttpError.create(409, 'This storage cannot delete from the Trash');
    const target = this.validator.resolveTarget(namespace, filePath);
    return this.provider.purge!(target.namespace, target.filePath);
  }

  /** Whether the Trash holds a file of this name. */
  async isTrashed(namespace: string, filePath: string): Promise<boolean> {
    const target = this.validator.resolveTarget(namespace, filePath);
    return (await this.listTrash()).some((file) => file.namespace === target.namespace && file.filePath === target.filePath);
  }

  async listTrash(): Promise<FileInfo[]> {
    if (!this.provider.listTrash) return [];
    return this.provider.listTrash();
  }

  async presign(namespace: string, filePath: string, method: string, ttlSeconds: number): Promise<string> {
    const target = this.validator.resolveTarget(namespace, filePath);
    if (this.provider.presign) {
      return this.provider.presign(target.namespace, target.filePath, method, ttlSeconds);
    }
    // Fallback for providers without native presign: return direct serve path
    return this.getServePath(target.namespace, target.filePath);
  }

  async getUsage(): Promise<UsageSummary> {
    const namespaces = await this.listNamespaces();
    const allFiles = (await Promise.all(namespaces.map((ns) => this.provider.list(ns.name)))).flat();
    const activeFiles = allFiles.filter((f) => !f.deletedAt);
    return summarizeUsage(activeFiles);
  }

  async getCapabilities(): Promise<StorageCapabilities> {
    if (this.provider.getCapabilities) return this.provider.getCapabilities();
    return {
      tags: false,
      presign: !!this.provider.presign,
      trash: !!this.provider.listTrash,
      buckets: !!this.provider.listBuckets,
    };
  }

  // ============================================================================
  // TAG API
  // ============================================================================

  private get tagTable(): any { return (this.provider as DbStorageProvider).tagTable; }
  private get fileTagTable(): any { return (this.provider as DbStorageProvider).fileTagTable; }
  private get db(): any { return (this.provider as DbStorageProvider).db; }
  private get dbDialect(): StorageDialect { return (this.provider as DbStorageProvider).dialect; }

  private ensureTagSupport(): void {
    if (!this.tagTable || !this.fileTagTable) {
      throw new Error('Tag operations require a database storage provider');
    }
  }

  private normalizeTagName(name: string): string {
    return name.toLowerCase().trim();
  }

  private async insertFileTag(fileId: string, tagId: string, createdAt: string): Promise<void> {
    const insertQ = this.db.insert(this.fileTagTable).values({ fileId, tagId, createdAt });
    if (this.dbDialect === 'mysql') {
      await insertQ.onDuplicateKeyUpdate({ set: { fileId } });
    } else {
      await insertQ.onConflictDoNothing();
    }
  }

  async listTags(namespace: string): Promise<TagInfo[]> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    if (!this.tagTable || !this.fileTagTable) return [];
    const tagsTable = this.tagTable;
    const fileTagsTable = this.fileTagTable;

    const rows = await this.db
      .select({
        id: tagsTable.id,
        namespace: tagsTable.namespace,
        name: tagsTable.name,
        color: tagsTable.color,
        count: sql<number>`count(${fileTagsTable.fileId})`.as('count'),
      })
      .from(tagsTable)
      .leftJoin(fileTagsTable, sql`${tagsTable.id} = ${fileTagsTable.tagId}`)
      .where(eq(tagsTable.namespace, safeNamespace))
      .groupBy(tagsTable.id);

    return rows.map((r: any) => ({
      id: r.id,
      namespace: r.namespace,
      name: r.name,
      color: r.color,
      count: Number(r.count),
    }));
  }

  async createTag(namespace: string, name: string, color?: string): Promise<TagInfo> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);
    const normalizedName = this.normalizeTagName(name);
    if (!normalizedName || normalizedName.length > 40) {
      throw new Error('Tag name must be 1-40 characters');
    }
    const id = `${safeNamespace}:tag:${normalizedName}`;
    const now = new Date().toISOString();

    const insertQ = this.db.insert(this.tagTable).values({
      id,
      namespace: safeNamespace,
      name: normalizedName,
      color: color ?? null,
      createdAt: now,
    });

    if (this.dbDialect === 'mysql') {
      await insertQ.onDuplicateKeyUpdate({ set: { name: normalizedName } });
    } else {
      await insertQ.onConflictDoNothing();
    }

    const [existing] = await this.db
      .select()
      .from(this.tagTable)
      .where(eq(this.tagTable.id, id))
      .limit(1);

    const tag = existing ?? { id, namespace: safeNamespace, name: normalizedName, color: color ?? null };
    return { id: tag.id, namespace: tag.namespace, name: tag.name, color: tag.color };
  }

  async updateTag(namespace: string, tagId: string, data: { name?: string; color?: string | null }): Promise<TagInfo> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);

    const [existing] = await this.db
      .select()
      .from(this.tagTable)
      .where(eq(this.tagTable.id, tagId))
      .limit(1);

    if (!existing || existing.namespace !== safeNamespace) {
      throw new Error('Tag not found');
    }

    const updates: Record<string, any> = {};
    if (data.name !== undefined) {
      const normalizedName = this.normalizeTagName(data.name);
      if (!normalizedName || normalizedName.length > 40) {
        throw new Error('Tag name must be 1-40 characters');
      }
      updates.name = normalizedName;
    }
    if (data.color !== undefined) {
      updates.color = data.color ?? null;
    }

    if (Object.keys(updates).length > 0) {
      await this.db
        .update(this.tagTable)
        .set(updates)
        .where(eq(this.tagTable.id, tagId));
    }

    return {
      id: tagId,
      namespace: safeNamespace,
      name: updates.name ?? existing.name,
      color: updates.color !== undefined ? updates.color : existing.color,
    };
  }

  async deleteTag(namespace: string, tagId: string): Promise<void> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);

    const [tag] = await this.db
      .select({ id: this.tagTable.id })
      .from(this.tagTable)
      .where(and(eq(this.tagTable.id, tagId), eq(this.tagTable.namespace, safeNamespace)))
      .limit(1);

    if (!tag) throw new Error(`Tag not found: ${tagId}`);

    await this.db.delete(this.fileTagTable).where(eq(this.fileTagTable.tagId, tagId));
    await this.db.delete(this.tagTable).where(eq(this.tagTable.id, tagId));
  }

  async setFileTags(namespace: string, filePath: string, tagNames: string[]): Promise<TagInfo[]> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);
    const safeFilePath = this.validator.normalizePath(filePath);
    const file = await this.provider.getInfo(safeNamespace, safeFilePath);
    if (!file) throw new Error(`File not found: ${safeFilePath}`);

    const fileId = `${safeNamespace}/${safeFilePath}`;
    const now = new Date().toISOString();
    const tags: TagInfo[] = [];
    const names = Array.from(new Set(tagNames.map((raw) => this.normalizeTagName(raw)).filter(Boolean)));

    await this.db.delete(this.fileTagTable).where(eq(this.fileTagTable.fileId, fileId));

    for (const name of names) {
      let tagId = `${safeNamespace}:tag:${name}`;

      const [existing] = await this.db
        .select({ id: this.tagTable.id, name: this.tagTable.name, color: this.tagTable.color })
        .from(this.tagTable)
        .where(and(eq(this.tagTable.namespace, safeNamespace), eq(this.tagTable.name, name)))
        .limit(1);

      if (!existing) {
        await this.db.insert(this.tagTable).values({
          id: tagId,
          namespace: safeNamespace,
          name,
          color: null,
          createdAt: now,
        });
        tags.push({ id: tagId, namespace: safeNamespace, name, color: null });
      } else {
        tagId = existing.id;
        tags.push({ id: existing.id, namespace: safeNamespace, name: existing.name, color: existing.color });
      }

      await this.insertFileTag(fileId, tagId, now);
    }

    return tags;
  }

  async getFileTags(namespace: string, filePath: string): Promise<TagInfo[]> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    const safeFilePath = this.validator.normalizePath(filePath);
    if (!this.tagTable || !this.fileTagTable) return [];
    const fileId = `${safeNamespace}/${safeFilePath}`;

    const rows = await this.db
      .select({
        id: this.tagTable.id,
        namespace: this.tagTable.namespace,
        name: this.tagTable.name,
        color: this.tagTable.color,
      })
      .from(this.fileTagTable)
      .innerJoin(this.tagTable, sql`${this.fileTagTable.tagId} = ${this.tagTable.id}`)
      .where(eq(this.fileTagTable.fileId, fileId));

    return rows.map((r: any) => ({
      id: r.id,
      namespace: r.namespace,
      name: r.name,
      color: r.color,
    }));
  }

  async listFilesByTag(namespace: string, tagName: string, opts?: ListOptions): Promise<ListResult> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    const normalizedName = this.normalizeTagName(tagName);
    if (!this.tagTable || !this.fileTagTable) return { files: [], folders: [], nextCursor: null };

    const [tag] = await this.db
      .select({ id: this.tagTable.id })
      .from(this.tagTable)
      .where(and(eq(this.tagTable.namespace, safeNamespace), eq(this.tagTable.name, normalizedName)))
      .limit(1);

    if (!tag) return { files: [], folders: [], nextCursor: null };

    const limit = opts?.limit ?? 1000;
    const rows = await this.db
      .select({
        namespace: this.table.namespace,
        filePath: this.table.filePath,
        mimeType: this.table.mimeType,
        size: this.table.size,
        category: this.table.category,
        createdAt: this.table.createdAt,
        updatedAt: this.table.updatedAt,
      })
      .from(this.fileTagTable)
      .innerJoin(this.table, sql`${this.fileTagTable.fileId} = ${this.table.id}`)
      .where(and(
        eq(this.fileTagTable.tagId, tag.id),
        eq(this.table.namespace, safeNamespace),
        ...(this.table.deletedAt ? [isNull(this.table.deletedAt)] : []),
      ))
      .limit(limit + 1);

    const files = rows.slice(0, limit).map((row: any) => this.toFileInfoFromRow(row, normalizedName));
    return { files, folders: [], nextCursor: rows.length > limit ? String(limit) : null };
  }

  async patchFileTags(namespace: string, paths: string[], patch: { add?: string[]; remove?: string[] }): Promise<{ updated: string[]; failed: string[] }> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);
    const updated: string[] = [];
    const failed: string[] = [];

    for (const rawPath of paths) {
      const filePath = this.validator.normalizePath(rawPath);
      try {
        const fileId = `${safeNamespace}/${filePath}`;
        const file = await this.provider.getInfo(safeNamespace, filePath);
        if (!file) { failed.push(filePath); continue; }

        const now = new Date().toISOString();

        if (patch.remove?.length) {
          for (const rawName of Array.from(new Set(patch.remove))) {
            const name = this.normalizeTagName(rawName);
            const [tag] = await this.db
              .select({ id: this.tagTable.id })
              .from(this.tagTable)
              .where(and(eq(this.tagTable.namespace, safeNamespace), eq(this.tagTable.name, name)))
              .limit(1);
            if (tag) {
              await this.db.delete(this.fileTagTable)
                .where(and(eq(this.fileTagTable.fileId, fileId), eq(this.fileTagTable.tagId, tag.id)));
            }
          }
        }

        if (patch.add?.length) {
          for (const rawName of Array.from(new Set(patch.add))) {
            const name = this.normalizeTagName(rawName);
            if (!name) continue;
            let tagId = `${safeNamespace}:tag:${name}`;

            const [existing] = await this.db
              .select({ id: this.tagTable.id })
              .from(this.tagTable)
              .where(and(eq(this.tagTable.namespace, safeNamespace), eq(this.tagTable.name, name)))
              .limit(1);

            if (!existing) {
              await this.db.insert(this.tagTable).values({
                id: tagId,
                namespace: safeNamespace,
                name,
                color: null,
                createdAt: now,
              });
            } else {
              tagId = existing.id;
            }

            await this.insertFileTag(fileId, tagId, now);
          }
        }

        updated.push(filePath);
      } catch {
        failed.push(filePath);
      }
    }

    return { updated, failed };
  }

  private get table(): any { return (this.provider as DbStorageProvider).table; }

  private toFileInfoFromRow(row: any, tag?: string): FileInfo {
    return {
      namespace: row.namespace,
      filePath: row.filePath,
      mimeType: row.mimeType,
      size: row.size,
      category: (row.category as FileCategory) ?? FileCategory.UNKNOWN,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      tags: tag ? [tag] : [],
    };
  }

  // ============================================================================
  // DX API — high-level helpers for common file patterns
  // ============================================================================

  /**
   * Returns the HTTP path used to serve a file.
   *
   * @example
   * storage.getServePath('students', 'avatar.png')
   * // → '/students/files/serve/avatar.png'
   * // → '/api/students/files/serve/avatar.png'  (when servePrefix: '/api')
   */
  getServePath(namespace: string, filePath: string): string {
    const prefix = this.config.servePrefix ?? '';
    return `${prefix}/${encodeURIComponent(namespace)}/files/serve/${encodePathSegments(filePath)}`;
  }

  getPreviewPath(namespace: string, filePath: string, opts?: PreviewOptions): string {
    const prefix = this.config.servePrefix ?? '';
    const qs = new URLSearchParams();
    if (opts?.width) qs.set('w', String(opts.width));
    if (opts?.height) qs.set('h', String(opts.height));
    if (opts?.quality) qs.set('q', String(opts.quality));
    if (opts?.format && opts.format !== 'original') qs.set('format', opts.format);
    if (opts?.fit) qs.set('fit', opts.fit);
    const query = qs.toString();
    return `${prefix}/${encodeURIComponent(namespace)}/files/preview/${encodePathSegments(filePath)}${query ? `?${query}` : ''}`;
  }

  /**
   * Saves a Web API `File` or `Blob` directly — no manual Buffer conversion needed.
   * Returns the FileInfo of the saved file.
   *
   * @example
   * const info = await storage.saveFile('students', 'avatar.png', file);
   */
  async saveFile(namespace: string, filePath: string, file: File | Blob): Promise<FileInfo> {
    const buffer = Buffer.from(await file.arrayBuffer());
    const mimeType = file.type || 'application/octet-stream';
    await this.save(namespace, filePath, buffer, mimeType);
    return this.getInfoOrThrow(namespace, filePath);
  }

  /**
   * Smart file handler — the single method for all upload patterns.
   *
   * Accepts `File | Blob | string | null | undefined` and resolves to a serve path:
   * - If `input` is already a path string (starts with `/`, `http`, `storage/`) → returns it unchanged
   * - If `input` is a File/Blob → uploads it and returns the serve path
   * - If `input` is null/undefined and `options.fallback` is set → returns the fallback
   * - Otherwise → returns null
   *
   * @example
   * // In StudentService.create():
   * const avatarPath = await storage.processFile(
   *   studentId,
   *   data.image,
   *   { filePath: 'avatar.png', fallback: '/images/student_male.png' }
   * );
   */
  async processFile(
    namespace: string,
    input: File | Blob | string | null | undefined,
    options: ProcessFileOptions = {},
  ): Promise<string | null> {
    // Already a stored path — return as-is
    if (isStoragePath(input)) {
      return input as string;
    }

    // File or Blob — upload it
    if (isFileObject(input)) {
      const file = input as File | Blob;
      const ext = getFileExtension(file);
      const filePath = options.filePath ?? `file.${ext}`;
      await this.saveFile(namespace, filePath, file);
      return this.getServePath(namespace, filePath);
    }

    // Nothing to upload — use fallback
    return options.fallback ?? null;
  }

  /**
   * Emits a `namespace:deleted` event, triggering cascade deletion of all files
   * associated with the given namespace (when `enableCascadeDelete` is true).
   *
   * Call this when deleting an entity to automatically clean up its files.
   *
   * @example
   * await studentRepository.delete(id);
   * storage.emitDeleted(id);
   */
  emitDeleted(namespace: string): void {
    this.events.emit('namespace:deleted', { namespace });
  }
}
