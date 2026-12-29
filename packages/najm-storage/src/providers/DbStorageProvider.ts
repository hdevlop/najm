// ============================================================================
// najm-storage - Database Provider (dialect-agnostic via Drizzle)
// ============================================================================

import { randomUUID } from 'crypto';
import { eq, and, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { HttpError } from 'najm-core';
import type { IStorageProvider, MoveOptions, FileInfo, StorageSchema, StorageDialect, ListOptions, ListResult, NamespaceInfo, BucketConfig, StorageCapabilities, TagInfo } from '../types';
import { getFileCategoryFromMimeType } from '../fileUtils';
import { behind, isFolderPlaceholder, readListing, type Listing } from '../listing';
import { HEAD_BYTES, resolveMediaType } from '../mediaType';

/** Values of one `in (...)`: databases limit how many a statement may carry. */
const GROUP = 500;

/** One statement: a query whose rows are wanted, or a write. */
type Step = { rows?: any; write?: any };
/** Statements in order, each yielded for its rows: see `atomically`. */
type Steps<T> = Generator<Step, T, any[]>;

/** What changes in a file's tags: all of them, or some taken off and then some put on. Names are normalized. */
export interface FileTagChange {
  set?: string[];
  add?: string[];
  remove?: string[];
}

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

  /** What describes a file, for `toFileInfo`. Of its data the first bytes only, which tell an image's format. */
  get infoColumns() {
    return {
      namespace: this.table.namespace,
      filePath: this.table.filePath,
      mimeType: this.table.mimeType,
      size: this.table.size,
      createdAt: this.table.createdAt,
      updatedAt: this.table.updatedAt,
      head: sql`substr(${this.table.data}, 1, ${sql.raw(String(HEAD_BYTES))})`.as('head'),
    };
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
      .select(this.infoColumns)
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
      .select(this.infoColumns)
      .from(this.table)
      .where(and(...cond));

    return rows
      .filter((row: any) => !isFolderPlaceholder(row.filePath))
      .map((row: any) => this.toFileInfo(row));
  }

  async deleteAll(namespace: string): Promise<void> {
    const provider = this;
    await this.atomically(function* (tx): Steps<void> { yield* provider.removeAll(tx, namespace); });
  }

  private *removeAll(tx: any, namespace: string): Steps<void> {
    const files = eq(this.table.namespace, namespace);
    if (this.fileTagTable) {
      yield { write: tx.delete(this.fileTagTable).where(inArray(this.fileTagTable.fileId, tx.select({ id: this.table.id }).from(this.table).where(files))) };
    }
    yield { write: tx.delete(this.table).where(files) };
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
    const { ids, ...result } = await this.page(namespace, readListing(namespace, options), !options?.includeDeleted);
    if (this.tagTable && this.fileTagTable) {
      const tags = new Map<string, string[]>(ids.map((id) => [id, []]));
      for (const group of this.groups(ids)) {
        const rows = await this.db
          .select({ fileId: this.fileTagTable.fileId, tagName: this.tagTable.name })
          .from(this.fileTagTable)
          .innerJoin(this.tagTable, eq(this.fileTagTable.tagId, this.tagTable.id))
          .where(inArray(this.fileTagTable.fileId, group));
        for (const row of rows) tags.get(row.fileId)?.push(row.tagName);
      }
      result.files.forEach((file, i) => { file.tags = tags.get(ids[i]!)!; });
    }
    return result;
  }

  /** The live files that carry a tag. Its name is normalized. */
  async listTagged(namespace: string, tagName: string, options?: ListOptions): Promise<ListResult> {
    const listing = readListing(namespace, options, tagName);
    const [tag] = await this.db.select({ id: this.tagTable.id }).from(this.tagTable)
      .where(and(eq(this.tagTable.namespace, namespace), eq(this.tagTable.name, tagName))).limit(1);
    if (!tag) return { files: [], folders: [], nextCursor: null };
    const tagged = this.db.select({ id: this.fileTagTable.fileId }).from(this.fileTagTable).where(eq(this.fileTagTable.tagId, tag.id));
    const { ids, ...result } = await this.page(namespace, listing, true, inArray(this.table.id, tagged));
    for (const file of result.files) file.tags = [tagName];
    return result;
  }

  /** A column whose order and equality are those of its bytes, whatever the database's language rules. */
  private exact(column: any): SQL {
    if (this._dialect === 'mysql') return sql`cast(convert(${column} using utf8mb4) as binary)`;
    return this._dialect === 'pg' ? sql`${column} collate "C"` : sql`${column} collate binary`;
  }

  private exactText(text: string): SQL {
    return this._dialect === 'mysql' ? sql`cast(convert(${text} using utf8mb4) as binary)` : sql`${text}`;
  }

  /** `Listing.entryOf`, in SQL. */
  private entry({ prefix, delimiter }: Listing): SQL {
    const path = this.table.filePath;
    const skipped = [...prefix].length;
    const rest = sql`substr(${path}, ${sql.raw(String(skipped + 1))})`;
    const at = this._dialect === 'pg' ? sql`strpos(${rest}, ${delimiter})`
      : this._dialect === 'mysql' ? sql`instr(convert(${rest} using utf8mb4) collate utf8mb4_bin, ${delimiter})`
        : sql`instr(${rest}, ${delimiter})`;
    return sql`case when ${at} > 0 then substr(${path}, 1, ${at} + ${sql.raw(String(skipped + [...delimiter].length - 1))}) else ${path} end`;
  }

  /** The next entries in order, a folder being one of them however many files it holds. */
  private async entries(where: SQL[], listing: Listing, after: string | null, count: number): Promise<Array<{ id: string; entry: string }>> {
    const path = this.exact(this.table.filePath);
    const end = behind(listing.prefix);
    const bounds = [
      ...(listing.prefix ? [sql`${path} >= ${this.exactText(listing.prefix)}`] : []),
      ...(listing.prefix && end !== null ? [sql`${path} < ${this.exactText(end)}`] : []),
      ...(after === null ? [] : [listing.isFolder(after)
        ? sql`${path} >= ${this.exactText(behind(after)!)}`
        : sql`${path} > ${this.exactText(after)}`]),
    ];
    const files = and(...where, ...bounds);
    if (!listing.delimiter) {
      return this.db.select({ id: this.table.id, entry: this.table.filePath }).from(this.table).where(files).orderBy(path).limit(count);
    }
    const shown = this.db.select({ id: sql`${this.table.id}`.as('id'), entry: this.entry(listing).as('entry') }).from(this.table).where(files).as('shown');
    return this.db
      .select({ id: sql<string>`min(${shown.id})`, entry: sql<string>`min(${shown.entry})` })
      .from(shown)
      .groupBy(this.exact(shown.entry))
      .orderBy(this.exact(shown.entry))
      .limit(count);
  }

  private *groups(ids: string[]): Generator<string[]> {
    for (let i = 0; i < ids.length; i += GROUP) yield ids.slice(i, i + GROUP);
  }

  /** One page, with the ids of its files in the same order. */
  private async page(namespace: string, listing: Listing, liveOnly: boolean, more?: SQL): Promise<ListResult & { ids: string[] }> {
    const where = [
      eq(this.table.namespace, namespace),
      ...(liveOnly && this.table.deletedAt ? [isNull(this.table.deletedAt)] : []),
      ...(more ? [more] : []),
    ];
    // One more than the page shows whether another follows. Hidden placeholders are made up for.
    const found: Array<{ id: string; entry: string }> = [];
    for (let after = listing.after; found.length <= listing.limit;) {
      const rows = await this.entries(where, listing, after, listing.limit + 1);
      found.push(...rows.filter(({ entry }) => listing.isFolder(entry) || !isFolderPlaceholder(entry)));
      if (rows.length <= listing.limit) break;
      after = rows.at(-1)!.entry;
    }
    const page = found.slice(0, listing.limit);
    const nextCursor = found.length > page.length ? listing.cursorAfter(page.at(-1)!.entry) : null;

    const infos = new Map<string, FileInfo>();
    for (const group of this.groups(page.filter(({ entry }) => !listing.isFolder(entry)).map(({ id }) => id))) {
      const rows = await this.db.select({ ...this.infoColumns, id: this.table.id }).from(this.table).where(and(...where, inArray(this.table.id, group)));
      for (const row of rows) infos.set(row.id, this.toFileInfo(row));
    }
    // A file deleted since is left out.
    const ids = page.map(({ id }) => id).filter((id) => infos.has(id));
    return { files: ids.map((id) => infos.get(id)!), folders: page.map(({ entry }) => entry).filter(listing.isFolder), nextCursor, ids };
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

  private bucketRow(config: BucketConfig) {
    if (!this.bucketTable) throw new Error('Bucket table not configured');
    return {
      name: config.name,
      label: config.label ?? null,
      maxFileSize: config.maxFileSize ?? null,
      allowedMimeTypes: config.allowedMimeTypes ? JSON.stringify(config.allowedMimeTypes) : null,
      protected: config.protected ? 1 : 0,
    };
  }

  async createBucket(config: BucketConfig): Promise<void> {
    await this.db.insert(this.bucketTable).values(this.bucketRow(config));
  }

  /** Registers a bucket not registered yet, and leaves one that is as it is. */
  async ensureBucket(config: BucketConfig): Promise<boolean> {
    const provider = this;
    const row = this.bucketRow(config);
    return this.atomically(function* (tx): Steps<boolean> {
      const [known] = yield { rows: tx.select({ name: provider.bucketTable.name }).from(provider.bucketTable).where(eq(provider.bucketTable.name, config.name)).limit(1) };
      if (known) return false;
      // Another server starting at the same time may have made it since.
      yield { write: provider.insertIfNew(tx, provider.bucketTable, row, { name: config.name }) };
      return true;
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
    const provider = this;
    await this.atomically(function* (tx): Steps<void> {
      const [existing] = yield { rows: tx.select().from(provider.bucketTable).where(eq(provider.bucketTable.name, name)).limit(1) };
      if (existing?.protected) throw new Error(`Bucket "${name}" is protected and cannot be deleted`);
      yield* provider.removeAll(tx, name);
      yield { write: tx.delete(provider.bucketTable).where(eq(provider.bucketTable.name, name)) };
    });
  }

  // ============================================================================
  // Tags. Names arrive normalized; a tag is known by its namespace and its name,
  // never by an id made from them, so that a renamed tag leaves its old name free.
  // ============================================================================

  /** Inserts a row, or leaves the one that already has its key. `same` is an update that changes nothing, for MySQL. */
  private insertIfNew(tx: any, table: any, row: any, same: any): any {
    const query = tx.insert(table).values(row);
    return this._dialect === 'mysql' ? query.onDuplicateKeyUpdate({ set: same }) : query.onConflictDoNothing();
  }

  /** Reads the latest committed row and keeps it from being deleted until the transaction ends. */
  private *tag(tx: any, where: any, lock: 'share' | 'update' = 'share'): Steps<TagInfo | undefined> {
    const { id, namespace, name, color } = this.tagTable;
    const query = tx.select({ id, namespace, name, color }).from(this.tagTable).where(where).limit(1);
    const [found] = yield { rows: this._dialect === 'sqlite' ? query : query.for(lock) };
    return found;
  }

  private *ensureTag(tx: any, namespace: string, name: string, color: string | null): Steps<TagInfo> {
    const named = and(eq(this.tagTable.namespace, namespace), eq(this.tagTable.name, name));
    const known = yield* this.tag(tx, named);
    if (known) return known;
    yield { write: this.insertIfNew(tx, this.tagTable, { id: randomUUID(), namespace, name, color, createdAt: new Date().toISOString() }, { name }) };
    return (yield* this.tag(tx, named))!;
  }

  async hasTag(namespace: string, name: string): Promise<boolean> {
    const rows = await this.db.select({ id: this.tagTable.id }).from(this.tagTable)
      .where(and(eq(this.tagTable.namespace, namespace), eq(this.tagTable.name, name))).limit(1);
    return rows.length > 0;
  }

  /** The tag of this name: the one there is, or a new one. */
  async createTag(namespace: string, name: string, color: string | null): Promise<TagInfo> {
    const provider = this;
    return this.atomically(function* (tx): Steps<TagInfo> { return yield* provider.ensureTag(tx, namespace, name, color); });
  }

  async updateTag(namespace: string, id: string, patch: { name?: string; color?: string | null }): Promise<TagInfo> {
    const provider = this;
    const mine = and(eq(this.tagTable.id, id), eq(this.tagTable.namespace, namespace));
    try {
      return await this.atomically(function* (tx): Steps<TagInfo> {
        const tag = yield* provider.tag(tx, mine, 'update');
        if (!tag) return HttpError.notFound('Tag not found') as never;
        if (Object.keys(patch).length) yield { write: tx.update(provider.tagTable).set(patch).where(mine) };
        return { ...tag, ...patch };
      });
    } catch (error) {
      if (isTakenError(error)) refuseTaken(patch.name!);
      throw error;
    }
  }

  async deleteTag(namespace: string, id: string): Promise<void> {
    const provider = this;
    const mine = and(eq(this.tagTable.id, id), eq(this.tagTable.namespace, namespace));
    await this.atomically(function* (tx): Steps<void> {
      if (!(yield* provider.tag(tx, mine, 'update'))) HttpError.notFound(`Tag not found: ${id}`);
      yield { write: tx.delete(provider.fileTagTable).where(eq(provider.fileTagTable.tagId, id)) };
      yield { write: tx.delete(provider.tagTable).where(mine) };
    });
  }

  /** Changes the tags of one file, all or nothing. A tag that stays keeps its link and its date. */
  async changeFileTags(namespace: string, filePath: string, change: FileTagChange): Promise<TagInfo[]> {
    const provider = this;
    const { tagTable, fileTagTable } = this;
    return this.atomically(function* (tx): Steps<TagInfo[]> {
      const file = yield* provider.row(tx, namespace, filePath);
      if (!file || file.deletedAt) return HttpError.notFound(`File not found: ${filePath}`) as never;
      const onFile = eq(fileTagTable.fileId, file.id);
      const { id, namespace: owner, name, color } = tagTable;
      const before = (yield {
        rows: tx.select({ id, namespace: owner, name, color }).from(fileTagTable).innerJoin(tagTable, eq(fileTagTable.tagId, id)).where(onFile),
      }) as TagInfo[];

      const removed = new Set(change.remove ?? []);
      const names = new Set([...(change.set ?? before.map((tag) => tag.name).filter((each) => !removed.has(each))), ...(change.add ?? [])]);
      const tags = new Map(before.map((tag) => [tag.name, tag]));
      // In one order for every file, so that two changes never wait for each other's new tags.
      for (const each of [...names].sort()) {
        if (!tags.has(each)) tags.set(each, yield* provider.ensureTag(tx, namespace, each, null));
      }
      const after = new Map([...names].map((each) => tags.get(each)!).map((tag) => [tag.id, tag]));

      const off = before.filter((tag) => !after.has(tag.id));
      if (off.length) yield { write: tx.delete(fileTagTable).where(and(onFile, inArray(fileTagTable.tagId, off.map((tag) => tag.id)))) };
      const createdAt = new Date().toISOString();
      const on = [...after.keys()].filter((tagId) => !before.some((tag) => tag.id === tagId));
      if (on.length) yield { write: tx.insert(fileTagTable).values(on.map((tagId) => ({ fileId: file.id, tagId, createdAt }))) };
      return [...after.values()];
    });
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
      .select({ ...this.infoColumns, deletedAt: this.table.deletedAt })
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

  /** From the `infoColumns` of a row. */
  toFileInfo(row: any): FileInfo {
    const { head } = row;
    const bytes = !head ? null : typeof head === 'string' ? Buffer.from(head, 'latin1') : new Uint8Array(Buffer.from(head));
    const mimeType = resolveMediaType(row.filePath, row.mimeType, bytes);
    return {
      namespace: row.namespace,
      filePath: row.filePath,
      mimeType,
      size: row.size,
      category: getFileCategoryFromMimeType(mimeType),
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }
}
