// ============================================================================
// najm-storage - Types
// ============================================================================

import type { FileCategory } from './fileUtils';
import type { StorageValidator } from './StorageValidator';

export type StorageBackend = 'local' | 'database';
export type StorageDialect = 'sqlite' | 'pg' | 'mysql';
export type StorageRouteGuard = ClassDecorator & MethodDecorator;

export interface BucketConfig {
  name: string;
  label?: string;
  maxFileSize?: number;
  allowedMimeTypes?: string[];
  protected?: boolean;
}

export interface PreviewOptions {
  width?: number;
  height?: number;
  quality?: number;
  format?: 'jpeg' | 'png' | 'webp' | 'original';
  fit?: 'cover' | 'contain' | 'inside' | 'outside';
}

export interface PreviewConfig {
  enabled?: boolean;
  cacheDir?: string;
  defaultQuality?: number;
  maxDimension?: number;
  maxCacheBytes?: number;
}

export interface StorageConfig {
  /** Storage backend: 'local' (filesystem) or 'database' (drizzle via @DB()). Default: 'local' */
  provider?: StorageBackend;
  /**
   * Register the generic storage REST controller (default: true).
   * Set to false when the application owns its HTTP delivery routes and uses
   * najm-storage only through StorageService or STORAGE_SERVICE.
   */
  routes?: boolean;
  /** Register MCP tools for file operations (default: false) */
  mcp?: boolean;
  /** Guards for serving files. Required whenever HTTP routes or MCP tools are enabled. */
  guards?: StorageRouteGuard[];
  /** Guards for listing, metadata, uploads, deletion, Studio, and MCP tools. Defaults to guards. */
  manageGuards?: StorageRouteGuard[];
  /**
   * A subclass of `StorageValidator` that replaces it for every upload, for
   * application rules such as per-namespace categories. It is registered as a
   * service and resolved wherever `StorageValidator` is injected.
   */
  validator?: new (...args: any[]) => StorageValidator;
  /** Enable the MCP server-path upload tool inside these roots; production needs explicit approval. */
  mcpUploadFromPath?: { allowedRoots: string[]; allowInProduction?: boolean };
  /** Required when provider is 'database' — auto-selects schema */
  dialect?: StorageDialect;
  /** Explicit drizzle schema override (advanced use — takes priority over dialect) */
  schema?: StorageSchema;
  /** Named database connection from najm-database (default: 'default') */
  database?: string;
  /** Local provider only — base directory for file storage (default: 'storage') */
  basePath?: string;
  /** Max file size in bytes (default: 10 MB) */
  maxFileSize?: number;
  /** Restrict uploads to these categories only */
  allowedCategories?: FileCategory[];
  /** Extensions always blocked regardless of category */
  blockedExtensions?: string[];
  /** Listen to 'namespace:deleted' events and cascade-delete files (default: true) */
  enableCascadeDelete?: boolean;
  /**
   * `Cache-Control` sent with every served file and preview. Default
   * `'private, no-store'`: neither a shared cache nor the browser keeps a copy,
   * which is what files served behind guards need. Public assets opt in, for
   * example `'public, max-age=31536000, immutable'`; a function decides per file.
   */
  cacheControl?: string | ((file: { namespace: string; filePath: string }) => string);
  /**
   * @deprecated Use `cacheControl`. When set and `cacheControl` is not, files
   * and previews are sent with `public, max-age=<cacheMaxAge>`, as before 4.2.
   */
  cacheMaxAge?: number;
  /**
   * URL prefix prepended to serve paths returned by getServePath() and processFile().
   * Set to '/api' if your storage controller is mounted under /api.
   * Default: ''
   */
  servePrefix?: string;
  /**
   * Register admin Studio API at /storage-studio.
   * Requires the database plugin for audit/activity metadata.
   * Default: false
   */
  studio?: boolean;
  /**
   * Fixed buckets that are auto-created on boot and always visible.
   * Can be a list of names or full BucketConfig objects. A bucket that already
   * exists keeps its own label and settings; one that cannot be made stops the
   * start of the server.
   */
  buckets?: (string | BucketConfig)[];
  /** Preview/thumbnail generation options (requires sharp for local provider) */
  preview?: PreviewConfig;
}

// ============================================================================
// DX Types — higher-level helpers
// ============================================================================

/**
 * Options for processFile() — the smart file handler that accepts
 * File | string | null/undefined and resolves to a stored path.
 */
export interface ProcessFileOptions {
  /**
   * Explicit file path to save under within the namespace.
   * If omitted, derived from the File name (e.g. 'avatar.png').
   */
  filePath?: string;
  /**
   * Fallback path to return when input is null/undefined and no file was uploaded.
   * Takes priority over all other fallbacks.
   */
  fallback?: string;
}

export interface FileInfo {
  namespace: string;
  filePath: string;
  mimeType: string;
  size: number;
  category: FileCategory;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string | null;
  tags?: string[];
}

export interface FileAnalysis {
  fileName: string;
  extension: string;
  mimeType: string;
  size: number;
  category: FileCategory;
  type: string;
}

export interface ValidateUploadOptions {
  maxSize?: number;
  allowedCategories?: FileCategory[];
  skipSecurity?: boolean;
}

export interface StorageFileDto {
  namespace: string;
  path: string;
  mimeType: string;
  size: number;
  category: FileCategory;
  createdAt: string;
  updatedAt: string;
}

export interface MoveOptions {
  /** Replace the file already at the destination. Without it a taken name is refused. */
  overwrite?: boolean;
}

export interface BatchDeleteResult {
  deleted: string[];
  failed: string[];
  /** Why each of `failed` was left where it is. */
  errors: Array<{ path: string; message: string }>;
}

/**
 * Something stored that does not agree with the bucket it is in, as the bucket
 * rename of 4.2 and earlier left it.
 */
export interface BucketProblem {
  /**
   * `file-id`: the id is not `namespace/path`. `link-file`: a tag is on a file
   * that does not exist. `link-tag`: a file carries a tag its bucket does not
   * have. `bucket-folder`: a registered bucket has no folder of its name, which
   * is also how a bucket looks after `deleteAll`.
   */
  kind: 'file-id' | 'link-file' | 'link-tag' | 'bucket-folder';
  /** Of the file or bucket. Null when the file does not exist. */
  namespace: string | null;
  filePath?: string;
  /** The id as stored: of the file, or for a link of the file it names. */
  id?: string;
  /** The id the file should have. */
  expectedId?: string;
  /** Another file that has the expected id. Which of the two is right cannot be told from here. */
  heldBy?: { namespace: string; filePath: string };
  tagId?: string;
}

/**
 * What a provider must keep to: no operation loses a file nobody asked to lose.
 * A refusal (status 409, or 404 for a missing source) leaves every file as it was.
 */
export interface IStorageProvider {
  get(namespace: string, filePath: string): Promise<Buffer | null>;
  getInfo(namespace: string, filePath: string): Promise<FileInfo | null>;
  save(namespace: string, filePath: string, data: Buffer, mimeType: string): Promise<void>;
  /** Deletes the live file, for good. Never a trashed copy of the same name: that is `purge`. */
  delete(namespace: string, filePath: string): Promise<boolean>;
  list(namespace: string): Promise<FileInfo[]>;
  deleteAll(namespace: string): Promise<void>;
  copy(sourceNs: string, targetNs: string): Promise<void>;
  /**
   * One page, in a fixed order. `cursor` is a `nextCursor` it gave before for the same options.
   * Without this method the pages are cut from `list`, which is then read whole for each.
   */
  listObjects?(namespace: string, options?: ListOptions): Promise<ListResult>;
  listNamespaces?(): Promise<NamespaceInfo[]>;
  listTrash?(): Promise<FileInfo[]>;
  /** Refuses a taken destination unless `overwrite`, which replaces it in one step: a failure keeps both files. */
  move?(namespace: string, from: string, to: string, options?: MoveOptions): Promise<void>;
  copyFile?(namespace: string, from: string, to: string, options?: MoveOptions): Promise<void>;
  /** False when there is no live file. Refuses when the Trash holds one of the same name. */
  softDelete?(namespace: string, filePath: string): Promise<boolean>;
  /** False when the Trash has no such file. Refuses when a live file took its place. */
  restore?(namespace: string, filePath: string): Promise<boolean>;
  /** Deletes the trashed copy, for good, and never the live file. False when the Trash has none. */
  purge?(namespace: string, filePath: string): Promise<boolean>;
  /** Only for an address that does stop working after `ttlSeconds`. */
  presign?(namespace: string, filePath: string, method: string, ttlSeconds: number): Promise<string>;
  getPreview?(namespace: string, filePath: string, options: PreviewOptions): Promise<Uint8Array | null>;
  // Bucket management
  listBuckets?(): Promise<BucketConfig[]>;
  createBucket?(config: BucketConfig): Promise<void>;
  /** Makes a bucket of the configuration if there is none of its name, and never changes one. True when it made it. */
  ensureBucket?(config: BucketConfig): Promise<boolean>;
  /**
   * Changes a bucket's settings. Another `name` renames it with all it holds
   * (files, Trash, tags) or changes nothing: a taken name is refused.
   */
  updateBucket?(name: string, config: Partial<BucketConfig>): Promise<void>;
  /** Lists what does not agree with its bucket. Changes nothing. */
  checkBuckets?(): Promise<BucketProblem[]>;
  deleteBucket?(name: string): Promise<void>;
  getCapabilities?(): StorageCapabilities;
}

export interface ListOptions {
  /** Only paths that begin with it, letter for letter. */
  prefix?: string;
  /** What lies behind the next one after the prefix is shown as one folder. Usually `/`. */
  delimiter?: string;
  /** The `nextCursor` of the page before, for the same prefix and delimiter. */
  cursor?: string;
  /** Files and folders of one page. Default 1000. */
  limit?: number;
  includeDeleted?: boolean;
}

export interface ListResult {
  files: FileInfo[];
  folders?: string[];
  /** Continues the listing. Null on the last page. */
  nextCursor?: string | null;
}

export interface NamespaceInfo {
  name: string;
  fileCount: number;
  totalBytes: number;
  isPrivate?: boolean;
}

export interface AuditEntry {
  id: number;
  actor: string;
  action: string;
  namespace: string;
  path?: string;
  meta?: Record<string, unknown>;
  ts: string;
}

export interface UsageCategory {
  category: string;
  count: number;
  bytes: number;
}

export interface UsageSummary {
  totalBytes: number;
  totalCount: number;
  categories: UsageCategory[];
}

export interface StorageSchema {
  storageFiles: any;
  storageBuckets?: any;
  storageTags?: any;
  storageFileTags?: any;
  auditLog?: any;
}

export interface TagInfo {
  id: string;
  namespace: string;
  name: string;
  color?: string | null;
  count?: number;
}

export interface StorageCapabilities {
  tags: boolean;
  presign: boolean;
  trash: boolean;
  buckets: boolean;
}
