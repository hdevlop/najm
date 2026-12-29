// ============================================================================
// najm-storage - Storage Service
// ============================================================================

import { readFile, realpath, stat } from 'node:fs/promises';
import { isAbsolute, relative, resolve as resolvePath, sep } from 'node:path';
import { Service, Meta, Inject, DI, Container, LoggerService, HttpError } from 'najm-core';
import { Events } from 'najm-event';
import { STORAGE_CONFIG } from './tokens';
import type { StorageConfig, IStorageProvider, FileInfo, StorageSchema, StorageDialect, ProcessFileOptions, ListOptions, ListResult, NamespaceInfo, UsageSummary, UsageCategory, BucketConfig, BucketProblem, PreviewOptions, TagInfo, StorageCapabilities, MoveOptions, BatchDeleteResult } from './types';
import { LocalStorageProvider } from './providers/LocalStorageProvider';
import { DbStorageProvider } from './providers/DbStorageProvider';
import { storageSchema as pgSchema } from './schema/pg';
import { storageSchema as sqliteSchema } from './schema/sqlite';
import { storageSchema as mysqlSchema } from './schema/mysql';
import { StorageValidator } from './StorageValidator';
import { pageOf, readListing } from './listing';
import { typeFromBytes } from './mediaType';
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
      const local = new LocalStorageProvider(basePath, this.config.preview);
      await local.finishInterruptedRename();
      this.provider = local;
    }

    // Auto-create fixed buckets from config
    await this.seedFixedBuckets();
  }

  private async seedFixedBuckets(): Promise<void> {
    for (const item of this.config.buckets ?? []) {
      const config: BucketConfig = typeof item === 'string' ? { name: item } : item;
      this.validator.validateNamespace(config.name);
      if (!this.provider.ensureBucket) throw new Error('Provider does not support the buckets of the configuration');
      const made = await this.provider.ensureBucket(config);
      this.log.debug(`Storage: bucket "${config.name}" ${made ? 'created' : 'already exists'}`);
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
    // By its name and its bytes. Only a name that does not tell needs what was stored with the file.
    const named = this.validator.resolveMimeType(null, target.filePath);
    const mimeType = named === 'application/octet-stream'
      ? (await this.provider.getInfo(target.namespace, target.filePath))?.mimeType ?? named
      : typeFromBytes(named, fileData);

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
    // An "original" may come out in another format, such as a drawing made into a PNG.
    const contentType = typeFromBytes(previewOptions.format === 'original' ? info.mimeType : `image/${previewOptions.format}`, data);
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
      mimeType: typeFromBytes(target.mimeType, data),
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

    // The checks above are on what was declared; what is kept is what the bytes say.
    const actualType = typeFromBytes(target.mimeType, data);
    await this.provider.save(target.namespace, target.filePath, data, actualType);
    this.events.emit('storage.saved', {
      namespace: target.namespace,
      filePath: target.filePath,
      mimeType: actualType,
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

  /**
   * Changes a bucket's settings. Another `name` renames it with its files,
   * their Trash and their tags, all or nothing: a taken name is refused (409).
   * The addresses of its files change with it, and those an application has
   * stored do not: `storage.bucket.renamed` tells it when to change them.
   */
  async updateBucket(name: string, patch: Partial<BucketConfig>): Promise<void> {
    this.validator.validateNamespace(name);
    if (patch.name !== undefined) this.validator.validateNamespace(patch.name);
    if (!this.provider.updateBucket) throw new Error('Provider does not support bucket updates');
    const renamed = patch.name !== undefined && patch.name !== name;
    if (renamed && this.config.buckets?.some((item) => (typeof item === 'string' ? item : item.name) === name)) {
      HttpError.create(409, `Bucket "${name}" is in the configuration, which would make it again: take it out there first`);
    }
    await this.provider.updateBucket(name, patch);
    if (renamed) this.events.emit('storage.bucket.renamed', { from: name, to: patch.name });
  }

  /**
   * Stored data that does not agree with the bucket it is in, such as files a
   * rename of 4.2 or earlier left under their old ids. A bucket whose files or
   * tags it names cannot be renamed until they are put right. Only reads.
   */
  async checkBuckets(): Promise<BucketProblem[]> {
    return this.provider.checkBuckets ? this.provider.checkBuckets() : [];
  }

  async deleteBucket(name: string): Promise<void> {
    this.validator.validateNamespace(name);
    if (!this.provider.deleteBucket) throw new Error('Provider does not support bucket deletion');
    return this.provider.deleteBucket(name);
  }

  /**
   * One page of a bucket's files and folders, in the order of their paths.
   * `nextCursor`, given back with the same options, continues after it; null
   * on the last page.
   */
  async listObjects(namespace: string, options?: ListOptions): Promise<ListResult> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    if (this.provider.listObjects) return this.provider.listObjects(safeNamespace, options);
    const listing = readListing(safeNamespace, options);
    const { items, folders, nextCursor } = pageOf(await this.provider.list(safeNamespace), (file) => file.filePath, listing);
    return { files: items, folders, nextCursor };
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

  /**
   * An address that opens one file for a limited time. A storage that cannot
   * make one answers 409: `getServePath` gives the ordinary address, which
   * does not expire and stays behind the guards.
   */
  async presign(namespace: string, filePath: string, method: string, ttlSeconds: number): Promise<string> {
    const target = this.validator.resolveTarget(namespace, filePath);
    if (!this.provider.presign || !(await this.getCapabilities()).presign) {
      HttpError.create(409, 'This storage cannot make links that expire');
    }
    return this.provider.presign!(target.namespace, target.filePath, method, ttlSeconds);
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
  private get table(): any { return (this.provider as DbStorageProvider).table; }
  private get db(): any { return (this.provider as DbStorageProvider).db; }

  private get tagStore(): DbStorageProvider { return this.provider as DbStorageProvider; }

  private ensureTagSupport(): void {
    if (!this.tagTable || !this.fileTagTable) {
      throw new Error('Tag operations require a database storage provider');
    }
  }

  private normalizeTagName(name: string): string {
    return name.toLowerCase().trim();
  }

  private normalizeTagNames(names: string[] = []): string[] {
    return Array.from(new Set(names.map((name) => this.normalizeTagName(name)).filter(Boolean)));
  }

  private ensureTagName(name: string): void {
    if (!name || name.length > 40) HttpError.create(400, 'Tag name must be 1-40 characters');
  }

  /** Refuses names no tag may have, before any file changes. A longer one from an earlier version still works. */
  private async ensureTagNames(namespace: string, names: string[]): Promise<void> {
    for (const name of names) {
      if (name.length > 40 && !(await this.tagStore.hasTag(namespace, name))) this.ensureTagName(name);
    }
  }

  async listTags(namespace: string): Promise<TagInfo[]> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    if (!this.tagTable || !this.fileTagTable) return [];
    const tagsTable = this.tagTable;
    const fileTagsTable = this.fileTagTable;
    const live = this.table.deletedAt ? isNull(this.table.deletedAt) : undefined;

    const rows = await this.db
      .select({
        id: tagsTable.id,
        namespace: tagsTable.namespace,
        name: tagsTable.name,
        color: tagsTable.color,
        count: sql<number>`count(${this.table.id})`.as('count'),
      })
      .from(tagsTable)
      .leftJoin(fileTagsTable, eq(tagsTable.id, fileTagsTable.tagId))
      .leftJoin(this.table, and(eq(fileTagsTable.fileId, this.table.id), live))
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
    this.ensureTagName(normalizedName);
    return this.tagStore.createTag(safeNamespace, normalizedName, color ?? null);
  }

  async updateTag(namespace: string, tagId: string, data: { name?: string; color?: string | null }): Promise<TagInfo> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);
    const patch: { name?: string; color?: string | null } = {};
    if (data.name !== undefined) {
      patch.name = this.normalizeTagName(data.name);
      this.ensureTagName(patch.name);
    }
    if (data.color !== undefined) patch.color = data.color ?? null;
    return this.tagStore.updateTag(safeNamespace, tagId, patch);
  }

  async deleteTag(namespace: string, tagId: string): Promise<void> {
    this.ensureTagSupport();
    await this.tagStore.deleteTag(this.validator.validateNamespace(namespace), tagId);
  }

  /** Gives a file exactly these tags, or leaves it as it was. */
  async setFileTags(namespace: string, filePath: string, tagNames: string[]): Promise<TagInfo[]> {
    this.ensureTagSupport();
    const target = this.validator.resolveTarget(namespace, filePath);
    const set = this.normalizeTagNames(tagNames);
    await this.ensureTagNames(target.namespace, set);
    return this.tagStore.changeFileTags(target.namespace, target.filePath, { set });
  }

  async getFileTags(namespace: string, filePath: string): Promise<TagInfo[]> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    const safeFilePath = this.validator.normalizePath(filePath);
    if (!this.tagTable || !this.fileTagTable) return [];

    const rows = await this.db
      .select({
        id: this.tagTable.id,
        namespace: this.tagTable.namespace,
        name: this.tagTable.name,
        color: this.tagTable.color,
      })
      .from(this.fileTagTable)
      .innerJoin(this.tagTable, eq(this.fileTagTable.tagId, this.tagTable.id))
      .innerJoin(this.table, eq(this.fileTagTable.fileId, this.table.id))
      .where(and(eq(this.table.namespace, safeNamespace), eq(this.table.filePath, safeFilePath)));

    return rows.map((r: any) => ({
      id: r.id,
      namespace: r.namespace,
      name: r.name,
      color: r.color,
    }));
  }

  /** One page of the files that carry a tag. Continues like `listObjects`. */
  async listFilesByTag(namespace: string, tagName: string, opts?: ListOptions): Promise<ListResult> {
    const safeNamespace = this.validator.validateNamespace(namespace);
    if (!this.tagTable || !this.fileTagTable) return { files: [], folders: [], nextCursor: null };
    return this.tagStore.listTagged(safeNamespace, this.normalizeTagName(tagName), opts);
  }

  /** Takes tags off and puts tags on, file by file: each one changes whole or is reported in `failed`. */
  async patchFileTags(namespace: string, paths: string[], patch: { add?: string[]; remove?: string[] }): Promise<{ updated: string[]; failed: string[] }> {
    this.ensureTagSupport();
    const safeNamespace = this.validator.validateNamespace(namespace);
    const change = { add: this.normalizeTagNames(patch.add), remove: this.normalizeTagNames(patch.remove) };
    await this.ensureTagNames(safeNamespace, change.add);
    const updated: string[] = [];
    const failed: string[] = [];

    for (const rawPath of paths) {
      try {
        const filePath = this.validator.normalizePath(rawPath);
        await this.tagStore.changeFileTags(safeNamespace, filePath, change);
        updated.push(filePath);
      } catch {
        failed.push(rawPath);
      }
    }

    return { updated, failed };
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
