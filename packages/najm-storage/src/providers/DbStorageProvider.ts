// ============================================================================
// najm-storage - Database Provider (dialect-agnostic via Drizzle)
// ============================================================================

import { eq, and, like, isNull, desc, sql } from 'drizzle-orm';
import { HttpError } from 'najm-core';
import type { IStorageProvider, MoveOptions, FileInfo, StorageSchema, StorageDialect, ListOptions, ListResult, NamespaceInfo, BucketConfig, StorageCapabilities } from '../types';
import { FileCategory, getFileCategoryFromMimeType } from '../fileUtils';

const FOLDER_PLACEHOLDER = '.keep';

function isFolderPlaceholder(filePath: string): boolean {
  return filePath === FOLDER_PLACEHOLDER || filePath.endsWith(`/${FOLDER_PLACEHOLDER}`);
}

/** One statement: a query whose rows are wanted, or a write. */
type Step = { rows?: any; write?: any };
/** Statements in order, each yielded for its rows: see `atomically`. */
type Steps<T> = Generator<Step, T, any[]>;

/** The database undid the whole transaction so that one it crossed could go on. */
function isDeadlock(error: any): boolean {
  for (let each = error; each; each = each.cause) {
    if (each.code === '40P01' || each.code === 'ER_LOCK_DEADLOCK') return true;
  }
  return false;
}

/** Another row took the name between the look and the write. */
function isTakenError(error: any): boolean {
  for (let each = error; each; each = each.cause) {
    if (each.code === '23505' || each.code === 'ER_DUP_ENTRY' || String(each.code ?? '').startsWith('SQLITE_CONSTRAINT_UNIQUE')
      || String(each.code ?? '').startsWith('SQLITE_CONSTRAINT_PRIMARYKEY')) return true;
  }
  return false;
}

function refuseTaken(filePath: string): never {
  return HttpError.create(409, `"${filePath}" already exists`) as never;
}

function refuseTrashed(filePath: string): never {
  return HttpError.create(409, `The Trash holds "${filePath}": restore it or delete it for good first`) as never;
}

export class DbStorageProvider implements IStorageProvider {
  private readonly _table: any;
  private readonly bucketTable: any;
  readonly tagTable: any;
  readonly fileTagTable: any;
  private readonly _dialect: StorageDialect;

  constructor(
    readonly db: any,
    schema: StorageSchema,
    dialect: StorageDialect = 'sqlite',
  ) {
    this._table = schema.storageFiles;
    this.bucketTable = schema.storageBuckets;
    this.tagTable = schema.storageTags;
    this.fileTagTable = schema.storageFileTags;
    this._dialect = dialect;
  }

  get table(): any { return this._table; }
  get dialect(): StorageDialect { return this._dialect; }

  /**
   * Runs the statements in one transaction: all of them happen or none does.
   * They are written once as steps because a synchronous SQLite driver commits
   * when its callback returns, so nothing in it may be awaited, while the
   * other drivers answer with promises.
   */
  private async atomically<T>(work: (tx: any) => Steps<T>): Promise<T> {
    if (this.db.resultKind === 'sync') {
      return this.db.transaction((tx: any) => {
        const steps = work(tx);
        let step = steps.next();
        while (!step.done) {
          const { rows, write } = step.value as Step;
          step = steps.next(rows ? rows.all() : (write.run(), []));
        }
        return step.value as T;
      }, { behavior: 'immediate' });
    }
    for (let tries = 1; ; tries++) {
      try {
        return await this.db.transaction(async (tx: any) => {
          const steps = work(tx);
          let step = steps.next();
          while (!step.done) {
            const { rows, write } = step.value as Step;
            step = steps.next(rows ? await rows : (await write, []));
          }
          return step.value as T;
        });
      } catch (error) {
        // Each deadlock lets another transaction finish, so trying again gets there.
        if (!isDeadlock(error) || tries === 20) throw error;
      }
    }
  }

  /** The row of one path, live or trashed, held until the transaction ends. */
  private *row(tx: any, namespace: string, filePath: string): Steps<{ id: string; deletedAt?: string | null } | undefined> {
    const query = tx
      .select({ id: this.table.id, ...(this.table.deletedAt ? { deletedAt: this.table.deletedAt } : {}) })
      .from(this.table)
      .where(and(eq(this.table.namespace, namespace), eq(this.table.filePath, filePath)))
      .limit(1);
    const [found] = yield { rows: this._dialect === 'sqlite' ? query : query.for('update') };
    return found;
  }

  private *remove(tx: any, id: string): Steps<void> {
    if (this.fileTagTable) yield { write: tx.delete(this.fileTagTable).where(eq(this.fileTagTable.fileId, id)) };
    yield { write: tx.delete(this.table).where(eq(this.table.id, id)) };
  }

  private upsertQuery(tx: any, values: any, updateSet: any): any {
    const query = tx.insert(this.table).values(values);
    return this._dialect === 'mysql'
      ? query.onDuplicateKeyUpdate({ set: updateSet })
      : query.onConflictDoUpdate({ target: this.table.id, set: updateSet });
  }

  /** One row per path: writing where a trashed file is would replace its bytes and hide the new ones. */
  private async upsert(values: any, updateSet: any): Promise<void> {
    if (!this.table.deletedAt) {
      await this.upsertQuery(this.db, values, updateSet);
      return;
    }
    const provider = this;
    await this.atomically(function* (tx): Steps<void> {
      const target = yield* provider.row(tx, values.namespace, values.filePath);
      if (target?.deletedAt) refuseTrashed(values.filePath);
      yield { write: provider.upsertQuery(tx, values, updateSet) };
    });
  }

  async get(namespace: string, filePath: string): Promise<Buffer | null> {
    const cond = [eq(this.table.namespace, namespace), eq(this.table.filePath, filePath)];
    if (this.table.deletedAt) cond.push(isNull(this.table.deletedAt));

    const [row] = await this.db
      .select({ data: this.table.data })
      .from(this.table)
      .where(and(...cond))
      .limit(1);

    if (!row) return null;
    return Buffer.isBuffer(row.data) ? row.data : Buffer.from(row.data);
  }

  async save(namespace: string, filePath: string, data: Buffer, mimeType: string): Promise<void> {
    const id = `${namespace}/${filePath}`;
    const now = new Date().toISOString();
    const category: string = getFileCategoryFromMimeType(mimeType);

    await this.upsert(
      { id, namespace, filePath, data, mimeType, size: data.length, category, createdAt: now, updatedAt: now },
      { data, mimeType, size: data.length, category, updatedAt: now },
    );
  }

  async delete(namespace: string, filePath: string): Promise<boolean> {
    const provider = this;
    return this.atomically(function* (tx): Steps<boolean> {
      const found = yield* provider.row(tx, namespace, filePath);
      if (!found || found.deletedAt) return false;
      yield* provider.remove(tx, found.id);
      return true;
    });
  }

  async getInfo(namespace: string, filePath: string): Promise<FileInfo | null> {
    const cond = [eq(this.table.namespace, namespace), eq(this.table.filePath, filePath)];
    if (this.table.deletedAt) cond.push(isNull(this.table.deletedAt));

    const [row] = await this.db
      .select({
        namespace: this.table.namespace,
        filePath: this.table.filePath,
        mimeType: this.table.mimeType,
        size: this.table.size,
        category: this.table.category,
        createdAt: this.table.createdAt,
        updatedAt: this.table.updatedAt,
      })
      .from(this.table)
      .where(and(...cond))
      .limit(1);

    if (!row) return null;
    return this.toFileInfo(row);
  }

  async list(namespace: string): Promise<FileInfo[]> {
    const cond = [eq(this.table.namespace, namespace)];
    if (this.table.deletedAt) cond.push(isNull(this.table.deletedAt));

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
      .from(this.table)
      .where(and(...cond));

    return rows
      .filter((row: any) => !isFolderPlaceholder(row.filePath))
      .map((row: any) => this.toFileInfo(row));
  }

  async deleteAll(namespace: string): Promise<void> {
    if (this.fileTagTable) {
      const rows = await this.db
        .select({ id: this.table.id })
        .from(this.table)
        .where(eq(this.table.namespace, namespace));
      for (const row of rows) {
        await this.db.delete(this.fileTagTable).where(eq(this.fileTagTable.fileId, row.id));
      }
    }
    await this.db.delete(this.table).where(eq(this.table.namespace, namespace));
  }

  async copy(sourceNs: string, targetNs: string): Promise<void> {
    const cond = [eq(this.table.namespace, sourceNs)];
    if (this.table.deletedAt) cond.push(isNull(this.table.deletedAt));

    const rows = await this.db
      .select()
      .from(this.table)
      .where(and(...cond));

    const now = new Date().toISOString();

    await Promise.all(rows.map((row: any) => {
      const newId = `${targetNs}/${row.filePath}`;
      return this.upsert(
        { ...row, id: newId, namespace: targetNs, createdAt: now, updatedAt: now },
        { data: row.data, mimeType: row.mimeType, size: row.size, category: row.category, updatedAt: now },
      );
    }));
  }

  async listObjects(namespace: string, options?: ListOptions): Promise<ListResult> {
    const { prefix = '', delimiter, limit = 1000, includeDeleted } = options ?? {};
    const cond = [eq(this._table.namespace, namespace)];
    if (!includeDeleted && this._table.deletedAt) cond.push(isNull(this._table.deletedAt));
    if (prefix) cond.push(like(this._table.filePath, `${prefix}%`));

    const rows = await this.db
      .select({
        namespace: this._table.namespace,
        filePath: this._table.filePath,
        mimeType: this._table.mimeType,
        size: this._table.size,
        category: this._table.category,
        createdAt: this._table.createdAt,
        updatedAt: this._table.updatedAt,
      })
      .from(this._table)
      .where(and(...cond))
      .limit(limit + 1);

    const files: FileInfo[] = [];
    const folderSet = new Set<string>();

    for (const row of rows) {
      const rel = row.filePath;
      if (delimiter) {
        const rest = rel.slice(prefix.length);
        const idx = rest.indexOf(delimiter);
        if (idx >= 0) {
          folderSet.add(prefix + rest.slice(0, idx + delimiter.length));
          continue;
        }
      }
      if (isFolderPlaceholder(rel)) continue;
      files.push(this.toFileInfo(row));
      if (files.length >= limit) break;
    }

    if (this.tagTable && this.fileTagTable && files.length > 0) {
      const fileIds = files.map((f) => `${namespace}/${f.filePath}`);
      const tagRows = await this.db
        .select({
          fileId: this.fileTagTable.fileId,
          tagName: this.tagTable.name,
        })
        .from(this.fileTagTable)
        .innerJoin(this.tagTable, sql`${this.fileTagTable.tagId} = ${this.tagTable.id}`)
        .where(sql`${this.fileTagTable.fileId} IN (${sql.join(fileIds.map((id) => sql`${id}`), sql`, `)})`);

      const tagMap = new Map<string, string[]>();
      for (const tr of tagRows) {
        const arr = tagMap.get(tr.fileId) ?? [];
        arr.push(tr.tagName);
        tagMap.set(tr.fileId, arr);
      }

      for (const file of files) {
        file.tags = tagMap.get(`${namespace}/${file.filePath}`) ?? [];
      }
    }

    return { files, folders: Array.from(folderSet).sort() };
  }

  async listNamespaces(): Promise<NamespaceInfo[]> {
    const cond = this.table.deletedAt ? [isNull(this.table.deletedAt)] : [];

    const fileRows = await this.db
      .select({
        namespace: this.table.namespace,
        count: sql<number>`count(*)`.as('count'),
        totalBytes: sql<number>`coalesce(sum(${this.table.size}), 0)`.as('totalBytes'),
      })
      .from(this.table)
      .where(and(...cond))
      .groupBy(this.table.namespace);

    const fileMap = new Map<string, { count: number; bytes: number }>(
      fileRows.map((r: any) => [String(r.namespace), { count: Number(r.count), bytes: Number(r.totalBytes) }]),
    );

    const bucketRows = this.bucketTable
      ? await this.db.select({ name: this.bucketTable.name }).from(this.bucketTable)
      : [];

    const allNames = new Set([...fileMap.keys(), ...bucketRows.map((r: any) => r.name)]);

    return Array.from(allNames).map((name) => ({
      name,
      fileCount: fileMap.get(name)?.count ?? 0,
      totalBytes: fileMap.get(name)?.bytes ?? 0,
    }));
  }

  async listBuckets(): Promise<BucketConfig[]> {
    if (!this.bucketTable) return [];
    const rows = await this.db.select().from(this.bucketTable);
    return rows.map((r: any) => ({
      name: r.name,
      label: r.label ?? undefined,
      maxFileSize: r.maxFileSize ?? undefined,
      allowedMimeTypes: r.allowedMimeTypes ? JSON.parse(r.allowedMimeTypes) : undefined,
      protected: r.protected ? true : false,
    }));
  }

  async createBucket(config: BucketConfig): Promise<void> {
    if (!this.bucketTable) throw new Error('Bucket table not configured');
    await this.db.insert(this.bucketTable).values({
      name: config.name,
      label: config.label ?? null,
      maxFileSize: config.maxFileSize ?? null,
      allowedMimeTypes: config.allowedMimeTypes ? JSON.stringify(config.allowedMimeTypes) : null,
      protected: config.protected ? 1 : 0,
    });
  }

  async updateBucket(name: string, patch: Partial<BucketConfig>): Promise<void> {
    if (!this.bucketTable) throw new Error('Bucket table not configured');
    if (patch.name !== undefined && patch.name !== name) HttpError.create(409, 'Renaming a bucket is not supported');
    const set: any = {};
    if (patch.label !== undefined) set.label = patch.label ?? null;
    if (patch.maxFileSize !== undefined) set.maxFileSize = patch.maxFileSize ?? null;
    if (patch.allowedMimeTypes !== undefined) set.allowedMimeTypes = patch.allowedMimeTypes ? JSON.stringify(patch.allowedMimeTypes) : null;
    if (patch.protected !== undefined) set.protected = patch.protected ? 1 : 0;
    if (!Object.keys(set).length) return;
    await this.db.update(this.bucketTable).set(set).where(eq(this.bucketTable.name, name));
  }

  async deleteBucket(name: string): Promise<void> {
    if (!this.bucketTable) throw new Error('Bucket table not configured');
    const [existing] = await this.db.select().from(this.bucketTable).where(eq(this.bucketTable.name, name)).limit(1);
    if (existing?.protected) throw new Error(`Bucket "${name}" is protected and cannot be deleted`);
    if (this.fileTagTable) {
      const rows = await this.db.select({ id: this.table.id }).from(this.table).where(eq(this.table.namespace, name));
      for (const row of rows) {
        await this.db.delete(this.fileTagTable).where(eq(this.fileTagTable.fileId, row.id));
      }
    }
    await this.db.delete(this.bucketTable).where(eq(this.bucketTable.name, name));
    await this.db.delete(this.table).where(eq(this.table.namespace, name));
  }

  async move(namespace: string, from: string, to: string, options: MoveOptions = {}): Promise<void> {
    if (from === to) return;
    const provider = this;
    const newId = `${namespace}/${to}`;
    try {
      await this.atomically(function* (tx): Steps<void> {
        const source = yield* provider.row(tx, namespace, from);
        if (!source || source.deletedAt) return HttpError.create(404, `File not found: ${from}`) as never;
        const target = yield* provider.row(tx, namespace, to);
        if (target?.deletedAt) refuseTrashed(to);
        if (target && !options.overwrite) refuseTaken(to);
        if (target) yield* provider.remove(tx, target.id);

        // A tag points at the file's id, which changes: its links go before the change and come back after.
        const links = provider.fileTagTable
          ? yield { rows: tx.select().from(provider.fileTagTable).where(eq(provider.fileTagTable.fileId, source.id)) }
          : [];
        if (links.length) yield { write: tx.delete(provider.fileTagTable).where(eq(provider.fileTagTable.fileId, source.id)) };
        yield {
          write: tx.update(provider.table)
            .set({ id: newId, filePath: to, updatedAt: new Date().toISOString() })
            .where(eq(provider.table.id, source.id)),
        };
        if (links.length) yield { write: tx.insert(provider.fileTagTable).values(links.map((link) => ({ ...link, fileId: newId }))) };
      });
    } catch (error) {
      if (isTakenError(error)) refuseTaken(to);
      throw error;
    }
  }

  async copyFile(namespace: string, from: string, to: string, options: MoveOptions = {}): Promise<void> {
    if (from === to) return;
    const provider = this;
    try {
      await this.atomically(function* (tx): Steps<void> {
        const source = yield* provider.row(tx, namespace, from);
        if (!source || source.deletedAt) return HttpError.create(404, `File not found: ${from}`) as never;
        const target = yield* provider.row(tx, namespace, to);
        if (target?.deletedAt) refuseTrashed(to);
        if (target && !options.overwrite) refuseTaken(to);

        const [file] = yield { rows: tx.select().from(provider.table).where(eq(provider.table.id, source.id)).limit(1) };
        const now = new Date().toISOString();
        const copy = { ...file, id: `${namespace}/${to}`, filePath: to, createdAt: now, updatedAt: now };
        yield {
          write: target
            ? tx.update(provider.table)
              .set({ data: file.data, mimeType: file.mimeType, size: file.size, category: file.category, updatedAt: now })
              .where(eq(provider.table.id, target.id))
            : tx.insert(provider.table).values(copy),
        };
      });
    } catch (error) {
      if (isTakenError(error)) refuseTaken(to);
      throw error;
    }
  }

  /** Moves a file between live and trashed. False when it is not where it should leave from. */
  private async setDeletedAt(namespace: string, filePath: string, deletedAt: string | null): Promise<boolean> {
    if (!this.table.deletedAt) return false;
    const provider = this;
    return this.atomically(function* (tx): Steps<boolean> {
      const found = yield* provider.row(tx, namespace, filePath);
      if (!found || !!found.deletedAt === !!deletedAt) return false;
      yield { write: tx.update(provider.table).set({ deletedAt }).where(eq(provider.table.id, found.id)) };
      return true;
    });
  }

  async softDelete(namespace: string, filePath: string): Promise<boolean> {
    return this.setDeletedAt(namespace, filePath, new Date().toISOString());
  }

  async restore(namespace: string, filePath: string): Promise<boolean> {
    return this.setDeletedAt(namespace, filePath, null);
  }

  async purge(namespace: string, filePath: string): Promise<boolean> {
    const provider = this;
    return this.atomically(function* (tx): Steps<boolean> {
      const found = yield* provider.row(tx, namespace, filePath);
      if (!found?.deletedAt) return false;
      yield* provider.remove(tx, found.id);
      return true;
    });
  }

  async listTrash(): Promise<FileInfo[]> {
    if (!this.table.deletedAt) return [];
    const rows = await this.db
      .select({
        namespace: this.table.namespace,
        filePath: this.table.filePath,
        mimeType: this.table.mimeType,
        size: this.table.size,
        category: this.table.category,
        createdAt: this.table.createdAt,
        updatedAt: this.table.updatedAt,
        deletedAt: this.table.deletedAt,
      })
      .from(this.table)
      .where(sql`${this.table.deletedAt} IS NOT NULL`);

    return rows.map((row: any) => ({
      ...this.toFileInfo(row),
      deletedAt: row.deletedAt,
    }));
  }

  getCapabilities(): StorageCapabilities {
    return {
      tags: !!this.tagTable && !!this.fileTagTable,
      presign: false,
      trash: !!this._table.deletedAt,
      buckets: !!this.bucketTable,
    };
  }

  private toFileInfo(row: any): FileInfo {
    return {
      namespace: row.namespace,
      filePath: row.filePath,
      mimeType: row.mimeType,
      size: row.size,
      category: (row.category as FileCategory) ?? FileCategory.UNKNOWN,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
