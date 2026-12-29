// ============================================================================
// najm-storage - Database Provider (dialect-agnostic via Drizzle)
// ============================================================================

import { randomUUID } from 'crypto';
import { eq, and, inArray, isNull, sql, type SQL } from 'drizzle-orm';
import { HttpError } from 'najm-core';
import type { IStorageProvider, MoveOptions, FileInfo, StorageSchema, StorageDialect, ListOptions, ListResult, NamespaceInfo, BucketConfig, BucketProblem, StorageCapabilities, TagInfo } from '../types';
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

function refuseUnsound(bucket: string): never {
  return HttpError.create(409, `Bucket "${bucket}" has files or tags under the ids of another bucket: checkBuckets() lists them`) as never;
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
    return this.pastDeadlocks(() => this.db.transaction(async (tx: any) => {
      const steps = work(tx);
      let step = steps.next();
      while (!step.done) {
        const { rows, write } = step.value as Step;
        step = steps.next(rows ? await rows : (await write, []));
      }
      return step.value as T;
    }));
  }

  private async pastDeadlocks<T>(work: () => PromiseLike<T>): Promise<T> {
    for (let tries = 1; ; tries++) {
      try {
        return await work();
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
    // The bucket rename of 4.2 left files with the ids of their old bucket. Writing goes by the id, so without
    // a look first a new file of the old bucket would replace the bytes of the renamed one.
    const { id, namespace, filePath } = this.table;
    const [mine] = await this.db.select({ id }).from(this.table)
      .where(and(eq(namespace, values.namespace), eq(filePath, values.filePath))).limit(1);
    if (!mine) {
      const [other] = await this.db.select({ namespace, filePath }).from(this.table).where(eq(id, values.id)).limit(1);
      if (other && (other.namespace !== values.namespace || other.filePath !== values.filePath)) refuseUnsound(values.namespace);
    }
    if (mine) values = { ...values, id: mine.id };
    if (!this.table.deletedAt) {
      await this.pastDeadlocks(() => this.upsertQuery(this.db, values, updateSet));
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

  private *removeTags(tx: any, namespace: string): Steps<void> {
    const tags = eq(this.tagTable.namespace, namespace);
    if (this.fileTagTable) {
      yield { write: tx.delete(this.fileTagTable).where(inArray(this.fileTagTable.tagId, tx.select({ id: this.tagTable.id }).from(this.tagTable).where(tags))) };
    }
    yield { write: tx.delete(this.tagTable).where(tags) };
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

  private *groups<T>(all: T[]): Generator<T[]> {
    for (let i = 0; i < all.length; i += GROUP) yield all.slice(i, i + GROUP);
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
    const set: any = {};
    if (patch.label !== undefined) set.label = patch.label ?? null;
    if (patch.maxFileSize !== undefined) set.maxFileSize = patch.maxFileSize ?? null;
    if (patch.allowedMimeTypes !== undefined) set.allowedMimeTypes = patch.allowedMimeTypes ? JSON.stringify(patch.allowedMimeTypes) : null;
    if (patch.protected !== undefined) set.protected = patch.protected ? 1 : 0;
    if (patch.name !== undefined && patch.name !== name) return this.renameBucket(name, patch.name, set, patch);
    if (!Object.keys(set).length) return;
    await this.db.update(this.bucketTable).set(set).where(eq(this.bucketTable.name, name));
  }

  /** What a rename must find free: a row of the new name, and not the old one in other letter case where a database takes them for one. */
  private *isHeld(tx: any, column: any, to: string, from: string): Steps<boolean> {
    const rows = yield {
      rows: tx.select({ name: column }).from(column.table)
        .where(and(eq(column, to), sql`${this.exact(column)} <> ${this.exactText(from)}`)).limit(1),
    };
    return rows.length > 0;
  }

  /** Ids made from this bucket's name. */
  private idsOf(column: any, bucket: string): SQL {
    const start = `${bucket}/`;
    return sql`(${this.exact(column)} >= ${this.exactText(start)} and ${this.exact(column)} < ${this.exactText(behind(start)!)})`;
  }

  /** MySQL cuts a longer text short when it is not in strict mode. */
  private assertFits(to: string, paths: string[]): void {
    const fits = (column: any, text: string) => typeof column?.length !== 'number' || [...text].length <= column.length;
    const named = [this.bucketTable.name, this.table.namespace, this.tagTable?.namespace].every((column) => fits(column, to));
    if (!named || !paths.every((path) => fits(this.table.id, `${to}/${path}`))) HttpError.create(400, 'The new bucket name is too long');
  }

  /** The bucket's row, its files and their ids, its tags and which file has them: in one transaction. */
  private async renameBucket(from: string, to: string, set: any, patch: Partial<BucketConfig>): Promise<void> {
    const provider = this;
    const { bucketTable, table, tagTable, fileTagTable } = this;
    const change = function* (tx: any): Steps<void> {
      // Held until the end, files before tags as everywhere, so that no tag is put on or taken off meanwhile.
      const held = (query: any) => ({ rows: provider._dialect === 'sqlite' ? query : query.for('update') });
      const [bucket] = yield held(tx.select({ name: bucketTable.name }).from(bucketTable).where(eq(bucketTable.name, from)));
      const files = yield held(tx.select({ id: table.id, namespace: table.namespace, filePath: table.filePath }).from(table).where(eq(table.namespace, from)));
      const tags = tagTable ? yield held(tx.select({ id: tagTable.id }).from(tagTable).where(eq(tagTable.namespace, from))) : [];
      if (!bucket && !files.length) HttpError.create(404, `Bucket "${from}" not found`);
      provider.assertFits(to, files.map((file) => file.filePath));

      for (const column of [bucketTable.name, table.namespace, ...(tagTable ? [tagTable.namespace] : [])]) {
        if (yield* provider.isHeld(tx, column, to, from)) refuseTaken(to);
      }
      if (files.some((file) => file.id !== `${file.namespace}/${file.filePath}`)) refuseUnsound(from);
      if ((yield { rows: tx.select({ id: table.id }).from(table).where(provider.idsOf(table.id, to)).limit(1) }).length) refuseUnsound(from);

      const links: any[] = [];
      if (fileTagTable) {
        const lost = tx.select({ id: fileTagTable.fileId }).from(fileTagTable).leftJoin(table, eq(fileTagTable.fileId, table.id))
          .where(and(isNull(table.id), sql`(${provider.idsOf(fileTagTable.fileId, from)} or ${provider.idsOf(fileTagTable.fileId, to)})`)).limit(1);
        if ((yield { rows: lost }).length) refuseUnsound(from);
        for (const group of provider.groups(files.map((file) => file.id))) {
          links.push(...(yield { rows: tx.select().from(fileTagTable).where(inArray(fileTagTable.fileId, group)) }));
        }
        const known = new Set(tags.map((tag) => tag.id));
        if (links.some((link) => !known.has(link.tagId))) refuseUnsound(from);
      }

      // As for one file: the links go before the ids change and come back after.
      const groups = [...provider.groups(files.map((file) => file.id))];
      if (links.length) for (const group of groups) yield { write: tx.delete(fileTagTable).where(inArray(fileTagTable.fileId, group)) };
      const start = `${to}/`;
      const id = provider._dialect === 'mysql' ? sql`concat(${start}, ${table.filePath})` : sql`${start} || ${table.filePath}`;
      for (const group of groups) yield { write: tx.update(table).set({ id, namespace: to }).where(inArray(table.id, group)) };
      for (const group of provider.groups(tags.map((tag) => tag.id))) yield { write: tx.update(tagTable).set({ namespace: to }).where(inArray(tagTable.id, group)) };
      const ids = new Map(files.map((file) => [file.id, start + file.filePath]));
      for (const group of provider.groups(links)) {
        yield { write: tx.insert(fileTagTable).values(group.map((link) => ({ ...link, fileId: ids.get(link.fileId) }))) };
      }
      yield {
        write: bucket
          ? tx.update(bucketTable).set({ ...set, name: to }).where(eq(bucketTable.name, from))
          : tx.insert(bucketTable).values(provider.bucketRow({ ...patch, name: to })),
      };
    };
    try {
      await this.atomically(change);
    } catch (error) {
      if (isTakenError(error)) refuseTaken(to);
      throw error;
    }
  }

  async checkBuckets(): Promise<BucketProblem[]> {
    const { table, tagTable, fileTagTable } = this;
    const { id, namespace, filePath } = table;
    const expected = this._dialect === 'mysql' ? sql`concat(${namespace}, '/', ${filePath})` : sql`(${namespace} || '/' || ${filePath})`;
    const misnamed: Array<{ id: string; namespace: string; filePath: string }> = await this.db
      .select({ id, namespace, filePath }).from(table).where(sql`${this.exact(id)} <> ${this.exact(expected)}`);
    const holders = new Map<string, { namespace: string; filePath: string }>();
    for (const group of this.groups(misnamed.map((file) => `${file.namespace}/${file.filePath}`))) {
      for (const row of await this.db.select({ id, namespace, filePath }).from(table).where(inArray(id, group))) {
        holders.set(row.id, { namespace: row.namespace, filePath: row.filePath });
      }
    }
    const problems: BucketProblem[] = misnamed.map((file) => {
      const expectedId = `${file.namespace}/${file.filePath}`;
      const heldBy = holders.get(expectedId);
      return { kind: 'file-id', namespace: file.namespace, filePath: file.filePath, id: file.id, expectedId, ...(heldBy ? { heldBy } : {}) };
    });
    if (!tagTable || !fileTagTable) return problems;

    const lost = await this.db.select({ id: fileTagTable.fileId, tagId: fileTagTable.tagId })
      .from(fileTagTable).leftJoin(table, eq(fileTagTable.fileId, id)).where(isNull(id));
    problems.push(...lost.map((link: any) => ({ kind: 'link-file', namespace: null, ...link })));
    const foreign = await this.db.select({ namespace, filePath, id: fileTagTable.fileId, tagId: fileTagTable.tagId })
      .from(fileTagTable).innerJoin(table, eq(fileTagTable.fileId, id)).leftJoin(tagTable, eq(fileTagTable.tagId, tagTable.id))
      .where(sql`(${tagTable.id} is null or ${tagTable.namespace} <> ${namespace})`);
    problems.push(...foreign.map((link: any) => ({ kind: 'link-tag', ...link })));
    return problems;
  }

  async deleteBucket(name: string): Promise<void> {
    if (!this.bucketTable) throw new Error('Bucket table not configured');
    const provider = this;
    await this.atomically(function* (tx): Steps<void> {
      const [existing] = yield { rows: tx.select().from(provider.bucketTable).where(eq(provider.bucketTable.name, name)).limit(1) };
      if (existing?.protected) throw new Error(`Bucket "${name}" is protected and cannot be deleted`);
      yield* provider.removeAll(tx, name);
      // They would come back with a bucket made later under this name, and hold the name against a rename.
      if (provider.tagTable) yield* provider.removeTags(tx, name);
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
        const { tagTable, fileTagTable } = provider;
        let links = fileTagTable ? yield { rows: tx.select().from(fileTagTable).where(eq(fileTagTable.fileId, source.id)) } : [];
        if (links.length) {
          // Held until the end. One deleted since its link was read is not put back.
          const query = tx.select({ id: tagTable.id }).from(tagTable).where(inArray(tagTable.id, links.map((link) => link.tagId))).orderBy(tagTable.id);
          const tags = new Set((yield { rows: provider._dialect === 'sqlite' ? query : query.for('share') }).map((tag) => tag.id));
          links = links.filter((link) => tags.has(link.tagId));
          yield { write: tx.delete(fileTagTable).where(eq(fileTagTable.fileId, source.id)) };
        }
        yield {
          write: tx.update(provider.table)
            .set({ id: newId, filePath: to, updatedAt: new Date().toISOString() })
            .where(eq(provider.table.id, source.id)),
        };
        if (links.length) yield { write: tx.insert(fileTagTable).values(links.map((link) => ({ ...link, fileId: newId }))) };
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
