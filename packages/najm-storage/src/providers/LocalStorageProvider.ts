// ============================================================================
// najm-storage - Local Filesystem Provider
// ============================================================================

import { promises as fs } from 'fs';
import { join, dirname, extname, posix } from 'path';
import { createHash, randomUUID } from 'crypto';
import { HttpError } from 'najm-core';
import type { IStorageProvider, MoveOptions, FileInfo, ListOptions, ListResult, NamespaceInfo, BucketConfig, BucketProblem, PreviewOptions, PreviewConfig, StorageCapabilities } from '../types';
import { FileCategory, getFileCategoryFromMimeType } from '../fileUtils';
import { isFolderPlaceholder, pageOf, readListing } from '../listing';
import { HEAD_BYTES, isNamedType, resolveMediaType } from '../mediaType';

const FOLDER_PLACEHOLDER = '.keep';
const TRASH = '.trash';

/** What a file system answers when it has no hard links, or none between these two places. */
const NO_HARD_LINKS = new Set(['EPERM', 'EACCES', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EXDEV', 'EMLINK', 'UNKNOWN']);

/** What Windows answers for a folder while a file in it is open, which reading one takes a moment. */
const IN_USE = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** A rename under way: its files move first, then the bucket list is written. */
interface PendingRename {
  from: string;
  settings: BucketConfig;
}

function errorCode(error: unknown): string | undefined {
  return (error as NodeJS.ErrnoException | undefined)?.code;
}

/** `photos/` and `photos` are one place. */
function withoutEndSlash(filePath: string): string {
  return filePath.replace(/\/+$/, '');
}

/** In the Trash's own folder, however it is written: Windows ignores letter case and a name's last dots and spaces. */
function isTrashPath(filePath: string): boolean {
  return /^\.trash[. ]*$/i.test(posix.normalize(filePath.replace(/\\/g, '/')).split('/')[0] ?? '');
}

function assertOutsideTrash(...paths: string[]): void {
  if (paths.some(isTrashPath)) HttpError.create(400, 'The Trash folder is reached by restoring and purging only');
}

function refuseTaken(filePath: string): never {
  return HttpError.create(409, `"${filePath}" already exists`) as never;
}

function normalizePreviewCacheDir(cacheDir: string | undefined): string {
  const normalized = (cacheDir ?? '.thumbnails')
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment && segment !== '.' && segment !== '..')
    .join('/');
  const safe = normalized || '.thumbnails';
  return safe.split('/')[0]?.startsWith('.') ? safe : `.${safe}`;
}

function parseBoundedInt(value: number | undefined, min: number, max: number): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  return Math.min(Math.max(min, Math.round(value)), max);
}

export class LocalStorageProvider implements IStorageProvider {
  private readonly previewConfig?: PreviewConfig;
  private readonly inflight = new Map<string, Promise<Uint8Array | null>>();
  /** The bucket list is read, changed and written: one change at a time. */
  private bucketChange: Promise<unknown> = Promise.resolve();

  constructor(private readonly basePath: string, previewConfig?: PreviewConfig) {
    this.previewConfig = previewConfig
      ? { ...previewConfig, cacheDir: normalizePreviewCacheDir(previewConfig.cacheDir) }
      : undefined;
  }

  private resolve(namespace: string, filePath: string): string {
    return join(this.basePath, namespace, filePath);
  }

  private trashSlot(namespace: string, filePath: string): string {
    return join(this.basePath, namespace, TRASH, withoutEndSlash(filePath));
  }

  private get previewCacheRoot(): string {
    return join(this.basePath, this.previewConfig?.cacheDir ?? '.thumbnails');
  }

  private isPreviewCacheNamespace(namespace: string): boolean {
    const rootSegment = (this.previewConfig?.cacheDir ?? '.thumbnails').replace(/\\/g, '/').split('/')[0];
    return namespace === rootSegment;
  }

  async get(namespace: string, filePath: string): Promise<Buffer | null> {
    if (this.isPreviewCacheNamespace(namespace)) return null;
    try {
      return await fs.readFile(this.resolve(namespace, filePath));
    } catch {
      return null;
    }
  }

  async getInfo(namespace: string, filePath: string): Promise<FileInfo | null> {
    if (this.isPreviewCacheNamespace(namespace)) return null;
    try {
      return await this.describe(namespace, filePath, this.resolve(namespace, filePath));
    } catch {
      return null;
    }
  }

  private async describe(namespace: string, filePath: string, full: string): Promise<FileInfo> {
    const stat = await fs.stat(full);
    const mimeType = resolveMediaType(filePath, null, isNamedType(filePath) || stat.isDirectory() ? null : await this.head(full));
    return {
      namespace,
      filePath,
      mimeType,
      size: stat.size,
      category: getFileCategoryFromMimeType(mimeType),
      createdAt: stat.birthtime.toISOString(),
      updatedAt: stat.mtime.toISOString(),
    };
  }

  /** The first bytes of a file, and no more of it. Null when it cannot be read: its name is then all there is. */
  private async head(full: string): Promise<Uint8Array | null> {
    try {
      const file = await fs.open(full, 'r');
      try {
        const { buffer, bytesRead } = await file.read(new Uint8Array(HEAD_BYTES), 0, HEAD_BYTES, 0);
        return buffer.subarray(0, bytesRead);
      } finally {
        await file.close();
      }
    } catch {
      return null;
    }
  }

  async save(namespace: string, filePath: string, data: Buffer, _mimeType: string): Promise<void> {
    assertOutsideTrash(filePath);
    const dest = this.resolve(namespace, filePath);
    await fs.mkdir(dirname(dest), { recursive: true });
    await fs.writeFile(dest, data);
    await this.invalidatePreviewCache(namespace, filePath);
  }

  async delete(namespace: string, filePath: string): Promise<boolean> {
    if (isTrashPath(filePath)) return false;
    try {
      await fs.unlink(this.resolve(namespace, filePath));
    } catch {
      return false;
    }
    await this.invalidatePreviewCache(namespace, filePath);
    return true;
  }

  async list(namespace: string): Promise<FileInfo[]> {
    return this.describeAll(namespace, await this.visibleFiles(namespace));
  }

  /** In order and a few at a time: one by one, opening each file made a long list several times slower. */
  private async describeAll(namespace: string, files: Array<{ full: string; relPath: string }>): Promise<FileInfo[]> {
    const infos: FileInfo[] = [];
    for (let i = 0; i < files.length; i += 32) {
      const group = files.slice(i, i + 32).map(({ full, relPath }) => this.describe(namespace, relPath, full).catch(() => null));
      // an unreadable entry is left out
      for (const info of await Promise.all(group)) if (info) infos.push(info);
    }
    return infos;
  }

  private async visibleFiles(namespace: string): Promise<Array<{ full: string; relPath: string }>> {
    if (this.isPreviewCacheNamespace(namespace)) return [];
    const nsDir = join(this.basePath, namespace);
    return (await this.readDirRecursive(nsDir))
      .map(({ full }) => ({ full, relPath: full.slice(nsDir.length + 1).replace(/\\/g, '/') }))
      .filter(({ relPath }) => !isTrashPath(relPath) && !isFolderPlaceholder(relPath));
  }

  async deleteAll(namespace: string): Promise<void> {
    const nsDir = join(this.basePath, namespace);
    try {
      await fs.rm(nsDir, { recursive: true, force: true });
    } catch {
      // namespace directory may not exist
    }
    await this.invalidateNamespacePreviewCache(namespace);
  }

  async copy(sourceNs: string, targetNs: string): Promise<void> {
    const files = await this.list(sourceNs);

    await Promise.all(
      files.map(async (file) => {
        const data = await this.get(sourceNs, file.filePath);
        if (data) {
          await this.save(targetNs, file.filePath, data, file.mimeType);
        }
      })
    );
  }

  async listObjects(namespace: string, options?: ListOptions): Promise<ListResult> {
    const listing = readListing(namespace, options);
    if (this.isPreviewCacheNamespace(namespace)) return { files: [], folders: [], nextCursor: null };
    const base = join(this.basePath, namespace);
    const files = (await this.readDirRecursive(base))
      .map(({ full }) => ({ full, relPath: full.slice(base.length + 1).replace(/\\/g, '/') }))
      .filter(({ relPath }) => !isTrashPath(relPath));
    const { items, folders, nextCursor } = pageOf(files, ({ relPath }) => relPath, listing);
    return { files: await this.describeAll(namespace, items), folders, nextCursor };
  }

  async listNamespaces(): Promise<NamespaceInfo[]> {
    try {
      const entries = await fs.readdir(this.basePath, { withFileTypes: true });
      const namespaces: NamespaceInfo[] = [];

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith('.')) continue;
        let fileCount = 0;
        let totalBytes = 0;
        for (const { full } of await this.visibleFiles(entry.name)) {
          const stat = await fs.stat(full).catch(() => null);
          if (!stat) continue;
          fileCount += 1;
          totalBytes += stat.size;
        }
        namespaces.push({ name: entry.name, fileCount, totalBytes });
      }

      return namespaces;
    } catch {
      return [];
    }
  }

  async move(namespace: string, from: string, to: string, options: MoveOptions = {}): Promise<void> {
    assertOutsideTrash(from, to);
    const src = this.resolve(namespace, withoutEndSlash(from));
    const dst = this.resolve(namespace, withoutEndSlash(to));
    if (src === dst) return;
    await this.place(src, dst, from, to, options.overwrite === true);
    await this.invalidatePreviewCache(namespace, from);
    await this.invalidatePreviewCache(namespace, to);
  }

  async copyFile(namespace: string, from: string, to: string, options: MoveOptions = {}): Promise<void> {
    assertOutsideTrash(from, to);
    const src = this.resolve(namespace, from);
    const dst = this.resolve(namespace, to);
    if (src === dst) return;
    const source = await this.entry(src);
    if (!source) HttpError.create(404, `File not found: ${from}`);
    if (source!.isDirectory()) HttpError.create(400, 'Folders cannot be copied');
    const target = await this.entry(dst);
    if (target && (!options.overwrite || target.isDirectory())) refuseTaken(to);
    await fs.mkdir(dirname(dst), { recursive: true });
    if (options.overwrite) {
      // Beside the destination, then over it in one step: a copy that fails leaves the old file whole.
      const partial = join(dirname(dst), `.${randomUUID()}.partial`);
      try {
        await fs.copyFile(src, partial);
        await fs.rename(partial, dst);
      } catch (error) {
        await fs.unlink(partial).catch(() => {});
        throw error;
      }
    } else {
      await this.copyIntoFreeName(src, dst, to);
    }
    await this.invalidatePreviewCache(namespace, to);
  }

  private async entry(full: string) {
    try {
      return await fs.lstat(full, { bigint: true });
    } catch (error) {
      if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') return null;
      throw error;
    }
  }

  /**
   * Gives a file or a folder another name. A taken name is refused by the file
   * system itself, not only by looking first, so that of two moves to one name
   * one is refused. Only a file replaces a file, in one step.
   */
  private async place(src: string, dst: string, from: string, to: string, overwrite = false): Promise<void> {
    const source = await this.entry(src);
    if (!source) HttpError.create(404, `File not found: ${from}`);
    const folder = source!.isDirectory();
    if (folder && `${dst}`.startsWith(join(src, '/'))) HttpError.create(400, 'A folder cannot be moved into itself');
    const target = await this.entry(dst);
    // The same file under another letter case, where the file system does not tell them apart.
    const recased = !!target && src.toLowerCase() === dst.toLowerCase() && target.ino === source!.ino && target.dev === source!.dev;
    if (target && !recased && (!overwrite || folder || target.isDirectory())) refuseTaken(to);

    await fs.mkdir(dirname(dst), { recursive: true });
    if (recased || (overwrite && !folder)) return fs.rename(src, dst);
    if (folder) {
      try {
        // A folder never replaces a file, nor a folder that holds anything.
        return await fs.rename(src, dst);
      } catch (error) {
        if (await this.entry(dst)) refuseTaken(to);
        throw error;
      }
    }
    try {
      await fs.link(src, dst);
    } catch (error) {
      if (errorCode(error) === 'EEXIST') refuseTaken(to);
      if (errorCode(error) === 'ENOENT') HttpError.create(404, `File not found: ${from}`);
      if (!NO_HARD_LINKS.has(errorCode(error) ?? '')) throw error;
      await this.copyIntoFreeName(src, dst, to);
      const { atime, mtime } = await fs.stat(src).catch(() => ({ atime: new Date(), mtime: new Date() }));
      await fs.utimes(dst, atime, mtime).catch(() => {});
    }
    try {
      await fs.unlink(src);
    } catch (error) {
      // Two names for one file: the old one stays (or another move took it), the new one goes.
      await fs.unlink(dst).catch(() => {});
      if (errorCode(error) === 'ENOENT') HttpError.create(404, `File not found: ${from}`);
      throw error;
    }
  }

  /** Takes the name first, so that what a failure removes is only ever what this call made. */
  private async copyIntoFreeName(src: string, dst: string, to: string): Promise<void> {
    try {
      await (await fs.open(dst, 'wx')).close();
    } catch (error) {
      if (errorCode(error) === 'EEXIST') refuseTaken(to);
      throw error;
    }
    try {
      await fs.copyFile(src, dst);
    } catch (error) {
      await fs.unlink(dst).catch(() => {});
      throw error;
    }
  }

  async softDelete(namespace: string, filePath: string): Promise<boolean> {
    if (isTrashPath(filePath)) return false;
    const src = this.resolve(namespace, withoutEndSlash(filePath));
    if (!(await this.entry(src))) return false;
    const slot = this.trashSlot(namespace, filePath);
    await this.dropEmptyFolder(slot);
    if (await this.entry(slot)) {
      HttpError.create(409, `The Trash already holds "${filePath}": restore it or delete it for good first`);
    }
    await this.place(src, slot, filePath, filePath);
    await this.invalidatePreviewCache(namespace, filePath);
    return true;
  }

  async restore(namespace: string, filePath: string): Promise<boolean> {
    const slot = this.trashSlot(namespace, filePath);
    if (!(await this.entry(slot))) return false;
    await this.place(slot, this.resolve(namespace, withoutEndSlash(filePath)), filePath, filePath);
    await this.dropEmptyTrashFolders(namespace, filePath);
    await this.invalidatePreviewCache(namespace, filePath);
    return true;
  }

  async purge(namespace: string, filePath: string): Promise<boolean> {
    try {
      await fs.unlink(this.trashSlot(namespace, filePath));
    } catch (error) {
      if (errorCode(error) === 'ENOENT' || errorCode(error) === 'ENOTDIR') return false;
      throw error;
    }
    await this.dropEmptyTrashFolders(namespace, filePath);
    return true;
  }

  /** The Trash's folders whose last file has left it: a hidden placeholder must not hold their name. */
  private async dropEmptyTrashFolders(namespace: string, filePath: string): Promise<void> {
    const parts = withoutEndSlash(filePath).split('/').slice(0, -1);
    for (; parts.length; parts.pop()) await this.dropEmptyFolder(join(this.basePath, namespace, TRASH, ...parts));
  }

  /** Removes a folder that shows no file. Never recursively: a file arriving meanwhile stays. */
  private async dropEmptyFolder(dir: string): Promise<void> {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) if (entry.isDirectory()) await this.dropEmptyFolder(join(dir, entry.name));
      const left = await fs.readdir(dir);
      if (left.length === 1 && left[0] === FOLDER_PLACEHOLDER) await fs.unlink(join(dir, FOLDER_PLACEHOLDER));
      else if (left.length) return;
      await fs.rmdir(dir);
    } catch {
      // not a folder, or no longer empty
    }
  }

  async listTrash(): Promise<FileInfo[]> {
    const results: FileInfo[] = [];
    try {
      const namespaces = await fs.readdir(this.basePath, { withFileTypes: true });
      for (const ns of namespaces) {
        if (!ns.isDirectory()) continue;
        const trashDir = join(this.basePath, ns.name, '.trash');
        const entries = await this.readDirRecursive(trashDir);
        for (const entry of entries) {
          const rel = entry.full.slice(trashDir.length + 1).replace(/\\/g, '/');
          if (isFolderPlaceholder(rel)) continue;
          try {
            const info = await this.describe(ns.name, rel, entry.full);
            results.push({ ...info, deletedAt: info.updatedAt });
          } catch { /* skip unreadable */ }
        }
      }
    } catch { /* no trash */ }
    return results;
  }

  getCapabilities(): StorageCapabilities {
    return {
      tags: false,
      presign: false,
      trash: true,
      buckets: true,
    };
  }

  async getPreview(namespace: string, filePath: string, options: PreviewOptions): Promise<Uint8Array | null> {
    if (!this.previewConfig?.enabled) return null;

    const info = await this.getInfo(namespace, filePath);
    if (!info || info.category !== FileCategory.IMAGE) return null;

    const previewOptions = this.normalizePreviewOptions(options);
    const cacheKey = this.buildPreviewCacheKey(namespace, filePath, info.updatedAt, previewOptions);
    const cachePath = join(this.previewCacheRoot, cacheKey);

    // Deduplicate entire getPreview operation (including cache read)
    const existing = this.inflight.get(cachePath);
    if (existing) return existing;

    const promise = this.runGetPreview(namespace, filePath, cachePath, previewOptions);
    this.inflight.set(cachePath, promise);
    promise.finally(() => this.inflight.delete(cachePath));
    return promise;
  }

  private normalizePreviewOptions(options: PreviewOptions): PreviewOptions {
    const maxDim = this.previewConfig?.maxDimension ?? 2048;
    return {
      width: parseBoundedInt(options.width, 1, maxDim),
      height: parseBoundedInt(options.height, 1, maxDim),
      quality: parseBoundedInt(options.quality, 1, 100) ?? (this.previewConfig?.defaultQuality ?? 80),
      fit: options.fit ?? 'cover',
      format: options.format ?? 'original',
    };
  }

  private buildPreviewCacheKey(
    namespace: string,
    filePath: string,
    updatedAt: string,
    options: PreviewOptions,
  ): string {
    const hash = createHash('md5').update(`${namespace}/${filePath}`).digest('hex').slice(0, 16);
    const updatedHash = createHash('md5').update(updatedAt).digest('hex').slice(0, 8);
    const w = options.width ?? 0;
    const h = options.height ?? 0;
    const q = options.quality ?? (this.previewConfig?.defaultQuality ?? 80);
    const fit = options.fit ?? 'cover';
    const fmt = options.format ?? 'original';
    const ext = fmt === 'original' ? (extname(filePath).slice(1) || 'bin') : fmt;
    return `${namespace}/${hash}_${updatedHash}_${w}x${h}_q${q}_${fit}_${fmt}.${ext}`;
  }

  private async runGetPreview(
    namespace: string,
    filePath: string,
    cachePath: string,
    options: PreviewOptions,
  ): Promise<Uint8Array | null> {
    // Check cache hit
    try {
      const cached = await fs.readFile(cachePath);
      return new Uint8Array(cached);
    } catch {
      // cache miss — generate
    }

    try {
      let sharpModule: any;
      try {
        sharpModule = await import('sharp');
      } catch {
        return null; // sharp not installed
      }
      const sharp = sharpModule.default ?? sharpModule;

      const srcPath = this.resolve(namespace, filePath);
      const srcData = await fs.readFile(srcPath);
      let pipeline = sharp(srcData);

      const maxDim = this.previewConfig?.maxDimension ?? 2048;
      const width = options.width ? Math.min(Math.max(1, Math.round(options.width)), maxDim) : undefined;
      const height = options.height ? Math.min(Math.max(1, Math.round(options.height)), maxDim) : undefined;
      const quality = options.quality ? Math.min(Math.max(1, Math.round(options.quality)), 100) : (this.previewConfig?.defaultQuality ?? 80);
      const fit = options.fit ?? 'cover';

      if (width || height) {
        pipeline = pipeline.resize(width, height, { fit });
      }

      if (options.format && options.format !== 'original') {
        pipeline = pipeline.toFormat(options.format, { quality });
      } else if (width || height) {
        // Apply default quality for resized originals
        pipeline = pipeline.jpeg({ quality, progressive: true, force: false });
      }

      const buffer = await pipeline.toBuffer();
      await fs.mkdir(dirname(cachePath), { recursive: true });
      await fs.writeFile(cachePath, buffer);
      await this.enforceCacheLimit();
      return new Uint8Array(buffer);
    } catch {
      return null;
    }
  }

  private async invalidatePreviewCache(namespace: string, filePath: string): Promise<void> {
    if (!this.previewConfig?.enabled) return;
    const cacheDir = join(this.previewCacheRoot, namespace);
    const hash = createHash('md5').update(`${namespace}/${filePath}`).digest('hex').slice(0, 16);
    try {
      const entries = await fs.readdir(cacheDir);
      for (const entry of entries) {
        if (entry.startsWith(hash + '_')) {
          await fs.unlink(join(cacheDir, entry)).catch(() => {});
        }
      }
    } catch {
      // cache dir may not exist
    }
  }

  private async invalidateNamespacePreviewCache(namespace: string): Promise<void> {
    if (!this.previewConfig?.enabled) return;
    const cacheDir = join(this.previewCacheRoot, namespace);
    try {
      await fs.rm(cacheDir, { recursive: true, force: true });
    } catch {
      // cache dir may not exist
    }
  }

  private async enforceCacheLimit(): Promise<void> {
    const maxBytes = this.previewConfig?.maxCacheBytes;
    if (!maxBytes || maxBytes <= 0) return;

    const cacheRoot = this.previewCacheRoot;
    const files: { path: string; size: number; mtime: number }[] = [];
    let total = 0;

    try {
      await this.walkCacheDir(cacheRoot, files);
    } catch {
      return;
    }

    for (const f of files) {
      total += f.size;
    }

    if (total <= maxBytes) return;

    // Sort by mtime ascending (oldest first) and delete until under limit
    files.sort((a, b) => a.mtime - b.mtime);
    for (const f of files) {
      if (total <= maxBytes) break;
      try {
        await fs.unlink(f.path);
        total -= f.size;
      } catch {
        // ignore
      }
    }
  }

  private async walkCacheDir(dir: string, out: { path: string; size: number; mtime: number }[]): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) {
        await this.walkCacheDir(full, out);
      } else {
        const stat = await fs.stat(full);
        out.push({ path: full, size: stat.size, mtime: stat.mtimeMs });
      }
    }
  }

  private async readDirRecursive(dir: string): Promise<Array<{ full: string }>> {
    const results: Array<{ full: string }> = [];
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
          results.push(...(await this.readDirRecursive(full)));
        } else {
          results.push({ full });
        }
      }
    } catch {
      // skip
    }
    return results;
  }

  private get bucketsJsonPath(): string {
    return join(this.basePath, '.buckets.json');
  }

  /** The registered buckets. An unreadable list throws: written back as empty, it would lose every label and protection. */
  private async readBuckets(): Promise<BucketConfig[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.bucketsJsonPath, 'utf-8');
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return [];
      throw error;
    }
    return JSON.parse(raw) as BucketConfig[];
  }

  private async writeBuckets(buckets: BucketConfig[]): Promise<void> {
    await this.writeWhole(this.bucketsJsonPath, buckets);
  }

  private async writeWhole(file: string, content: unknown): Promise<void> {
    await fs.mkdir(this.basePath, { recursive: true });
    const partial = `${file}.${randomUUID()}.partial`;
    try {
      await fs.writeFile(partial, JSON.stringify(content, null, 2));
      await fs.rename(partial, file);
    } catch (error) {
      await fs.unlink(partial).catch(() => {});
      throw error;
    }
  }

  private changeBuckets<T>(change: () => Promise<T>): Promise<T> {
    const done = this.bucketChange.then(async () => {
      await this.settleRename();
      return change();
    });
    this.bucketChange = done.catch(() => {});
    return done;
  }

  async listBuckets(): Promise<BucketConfig[]> {
    const buckets = await this.readBuckets().catch(() => [] as BucketConfig[]);
    // Also include directories not yet in registry
    try {
      const entries = await fs.readdir(this.basePath, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        if (entry.name.startsWith('.')) continue;
        if (!buckets.find((b) => b.name === entry.name)) {
          buckets.push({ name: entry.name });
        }
      }
    } catch { /* no basePath yet */ }
    return buckets;
  }

  async createBucket(config: BucketConfig): Promise<void> {
    return this.changeBuckets(async () => {
      const buckets = await this.readBuckets();
      if (buckets.find((b) => b.name === config.name)) {
        throw new Error(`Bucket "${config.name}" already exists`);
      }
      buckets.push(config);
      await fs.mkdir(join(this.basePath, config.name), { recursive: true });
      await this.writeBuckets(buckets);
    });
  }

  /** Registers a bucket not registered yet, and leaves one that is as it is. */
  async ensureBucket(config: BucketConfig): Promise<boolean> {
    return this.changeBuckets(async () => {
      const buckets = await this.readBuckets();
      const known = buckets.some((b) => b.name === config.name);
      await fs.mkdir(join(this.basePath, config.name), { recursive: true });
      if (!known) await this.writeBuckets([...buckets, config]);
      return !known;
    });
  }

  async updateBucket(name: string, patch: Partial<BucketConfig>): Promise<void> {
    if (patch.name !== undefined && patch.name !== name) return this.renameBucket(name, { ...patch, name: patch.name });
    return this.changeBuckets(async () => {
      const buckets = await this.readBuckets();
      const idx = buckets.findIndex((b) => b.name === name);
      if (idx >= 0) buckets[idx] = { ...buckets[idx], ...patch, name };
      // a folder not registered yet becomes a registered bucket
      else if ((await this.entry(join(this.basePath, name)))?.isDirectory()) buckets.push({ ...patch, name });
      else throw new Error(`Bucket "${name}" not found`);
      await this.writeBuckets(buckets);
    });
  }

  private get renamePath(): string {
    return join(this.basePath, '.bucket-rename.json');
  }

  /** The folders, or links to one, as their names are written on the disk. */
  private async bucketFolders(): Promise<Set<string>> {
    try {
      const entries = await fs.readdir(this.basePath, { withFileTypes: true });
      return new Set(entries.filter((entry) => entry.isDirectory() || entry.isSymbolicLink()).map((entry) => entry.name));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return new Set();
      throw error;
    }
  }

  /** Ends a rename that a crash cut short, at the start of the server. */
  async finishInterruptedRename(): Promise<void> {
    await this.changeBuckets(async () => {});
  }

  /** A bucket whose files moved gets its new name in the list. One whose files did not is as before. */
  private async settleRename(): Promise<void> {
    let pending: PendingRename;
    try {
      pending = JSON.parse(await fs.readFile(this.renamePath, 'utf-8'));
    } catch (error) {
      if (errorCode(error) === 'ENOENT') return;
      throw error;
    }
    const { from, settings } = pending;
    const folders = await this.bucketFolders();
    const buckets = await this.readBuckets();
    if (folders.has(settings.name) && !buckets.some((b) => b.name === settings.name)) {
      // A file written under the old name since made that bucket anew: it keeps its settings too.
      await this.writeBuckets([...buckets.filter((b) => b.name !== from || folders.has(from)), settings]);
    }
    await fs.unlink(this.renamePath);
  }

  private async renameFolder(from: string, to: string): Promise<void> {
    for (let tries = 1; ; tries++) {
      try {
        return await fs.rename(join(this.basePath, from), join(this.basePath, to));
      } catch (error) {
        const code = errorCode(error) ?? '';
        if (code === 'EEXIST' || code === 'ENOTEMPTY') refuseTaken(to);
        if (!IN_USE.has(code)) throw error;
        if ((await this.bucketFolders()).has(to)) refuseTaken(to);
        if (tries === 20) HttpError.create(409, `Bucket "${from}" cannot be renamed now (${code}): one of its files may be open`);
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
  }

  private async renameBucket(from: string, patch: BucketConfig): Promise<void> {
    const to = patch.name;
    // The storage's own files begin with a dot, and such a bucket is not listed. Windows drops a last dot or space.
    if (/^\.|[. ]$/.test(to)) HttpError.create(400, 'A bucket name cannot begin with a dot, nor end with a dot or a space');
    await this.changeBuckets(async () => {
      const buckets = await this.readBuckets();
      const known = buckets.find((b) => b.name === from);
      const moves = (await this.bucketFolders()).has(from);
      const source = await this.entry(join(this.basePath, from));
      if (this.isPreviewCacheNamespace(from) || (!known && !moves)) HttpError.create(404, `Bucket "${from}" not found`);
      if (source && !moves) HttpError.create(409, `Bucket "${from}" has no folder of exactly this name`);

      const target = await this.entry(join(this.basePath, to));
      // The same folder in other letter case, where the file system does not tell them apart.
      const recased = !!source && !!target && from.toLowerCase() === to.toLowerCase() && source.ino === target.ino && source.dev === target.dev;
      if ((target && !recased) || buckets.some((b) => b.name === to)) refuseTaken(to);

      const given = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
      const settings = { ...known, ...given, name: to };
      const after = known ? buckets.map((b) => (b === known ? settings : b)) : [...buckets, settings];
      if (!moves) return this.writeBuckets(after);

      await this.writeWhole(this.renamePath, { from, settings } satisfies PendingRename);
      try {
        await this.renameFolder(from, to);
      } catch (error) {
        await fs.unlink(this.renamePath);
        throw error;
      }
      try {
        await this.writeBuckets(after);
      } catch (error) {
        // Back to the name the list has. If that fails too, the note stays, and the next change or start ends the rename.
        const back = await this.renameFolder(to, from).then(() => true, () => false);
        if (back) await fs.unlink(this.renamePath).catch(() => {});
        throw error;
      }
      // One that stays is found settled the next time.
      await fs.unlink(this.renamePath).catch(() => {});
    });
    await this.invalidateNamespacePreviewCache(from);
    await this.invalidateNamespacePreviewCache(to);
  }

  async checkBuckets(): Promise<BucketProblem[]> {
    const folders = await this.bucketFolders();
    return (await this.readBuckets()).filter(({ name }) => !folders.has(name)).map(({ name }) => ({ kind: 'bucket-folder', namespace: name }));
  }

  async deleteBucket(name: string): Promise<void> {
    return this.changeBuckets(async () => {
      const buckets = await this.readBuckets();
      if (buckets.find((b) => b.name === name)?.protected) {
        throw new Error(`Bucket "${name}" is protected and cannot be deleted`);
      }
      // Still listed when its files could not all be removed.
      await fs.rm(join(this.basePath, name), { recursive: true, force: true });
      await this.writeBuckets(buckets.filter((b) => b.name !== name));
    });
  }
}
