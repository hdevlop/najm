// What a delete, a move, a copy and the Trash may never do: lose bytes nobody asked to lose.
// Real files in a temporary folder, SQLite with its foreign keys on, and PostgreSQL in memory.
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as sqliteDrizzle } from 'drizzle-orm/bun-sqlite';
import { drizzle as pgDrizzle } from 'drizzle-orm/pglite';
import { sqliteTable, text, integer, blob, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LocalStorageProvider } from '../src/providers/LocalStorageProvider';
import { DbStorageProvider } from '../src/providers/DbStorageProvider';
import { StorageService } from '../src/StorageService';
import { StorageStudioController } from '../src/StorageStudioController';
import { StorageValidator } from '../src/StorageValidator';
import { storageSchema as sqliteSchema } from '../src/schema/sqlite';
import { storageSchema as pgSchema } from '../src/schema/pg';

type Failure = { status?: number; message: string };
/** The error of a call that must fail. Not `expect().rejects`, which freezes Bun on Windows. */
async function failure(run: () => Promise<unknown>): Promise<Failure> {
  try { await run(); } catch (error) { return error as Failure; }
  throw new Error('Expected a refusal');
}

const folders: string[] = [];
const closing: Array<() => unknown> = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true });
});

function serviceOver(provider: any) {
  const service = new StorageService() as any;
  const validator = new StorageValidator() as any;
  const events: Array<{ event: string; data: any }> = [];
  validator.config = {};
  Object.assign(service, { provider, validator, config: {}, log: { debug() {}, info() {}, error() {} } });
  Object.defineProperty(service, 'events', { value: { emit: (event: string, data: any) => events.push({ event, data }), on() {} } });
  const audit: any[] = [];
  const studio = new StorageStudioController(service, { write: async (entry: any) => { audit.push(entry); } } as any) as any;
  return {
    provider, service: service as StorageService, studio, events, audit,
    put: (path: string, words: string) => provider.save('docs', path, Buffer.from(words), 'text/plain'),
    read: async (path: string) => (await provider.get('docs', path))?.toString() ?? null,
    trash: async () => (await provider.listTrash()).map((file: any) => file.filePath).sort(),
  };
}

async function local() {
  const folder = await fs.mkdtemp(join(tmpdir(), 'najm-storage-safety-'));
  folders.push(folder);
  // One level down, so that what would escape the storage folder is still in a folder of this test.
  const storage = join(folder, 'storage');
  return { ...serviceOver(new LocalStorageProvider(storage)), folder: storage };
}

const TABLES = (blobType: string, trash: boolean) => `
  CREATE TABLE storage_files (id TEXT PRIMARY KEY, namespace TEXT NOT NULL, file_path TEXT NOT NULL, data ${blobType} NOT NULL,
    mime_type TEXT NOT NULL, size INTEGER NOT NULL, category TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL${trash ? ', deleted_at TEXT' : ''});
  CREATE UNIQUE INDEX storage_ns_path_idx ON storage_files(namespace, file_path);
  CREATE TABLE storage_buckets (name TEXT PRIMARY KEY, label TEXT, max_file_size INTEGER, allowed_mime_types TEXT, protected INTEGER DEFAULT 0,
    created_at TEXT, updated_at TEXT);
  CREATE TABLE storage_tags (id TEXT PRIMARY KEY, namespace TEXT NOT NULL, name TEXT NOT NULL, color TEXT, created_at TEXT NOT NULL);
  CREATE UNIQUE INDEX storage_tags_ns_name_idx ON storage_tags(namespace, name);
  CREATE TABLE storage_file_tags (file_id TEXT NOT NULL REFERENCES storage_files(id) ON DELETE CASCADE,
    tag_id TEXT NOT NULL REFERENCES storage_tags(id) ON DELETE CASCADE, created_at TEXT NOT NULL);
  CREATE UNIQUE INDEX storage_file_tags_pk ON storage_file_tags(file_id, tag_id);`;

/** The bundled schema, whose files have no Trash. */
async function sqlite() {
  const raw = new Database(':memory:');
  raw.run('PRAGMA foreign_keys = ON');
  raw.run(TABLES('BLOB', false));
  closing.push(() => raw.close());
  return { ...serviceOver(new DbStorageProvider(sqliteDrizzle(raw), sqliteSchema, 'sqlite')), raw };
}

const pg = new PGlite();
let pgReady = false;
async function postgres() {
  if (!pgReady) { await pg.exec(TABLES('BYTEA', false)); pgReady = true; }
  await pg.exec('TRUNCATE storage_files, storage_buckets, storage_tags, storage_file_tags CASCADE');
  return serviceOver(new DbStorageProvider(pgDrizzle(pg), pgSchema, 'pg'));
}
afterAll(async () => { await pg.close(); });

/** An application's own schema, with a Trash. */
const trashFiles = sqliteTable('storage_files', {
  id: text('id').primaryKey(), namespace: text('namespace').notNull(), filePath: text('file_path').notNull(),
  data: blob('data', { mode: 'buffer' }).notNull(), mimeType: text('mime_type').notNull(), size: integer('size').notNull(),
  category: text('category').notNull(), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(), deletedAt: text('deleted_at'),
}, (t) => ({ uniqueIdx: uniqueIndex('storage_ns_path_idx').on(t.namespace, t.filePath) }));
async function sqliteWithTrash() {
  const raw = new Database(':memory:');
  raw.run('PRAGMA foreign_keys = ON');
  raw.run(TABLES('BLOB', true));
  closing.push(() => raw.close());
  return serviceOver(new DbStorageProvider(sqliteDrizzle(raw), { ...sqliteSchema, storageFiles: trashFiles }, 'sqlite'));
}

const request = (query: Record<string, string> = {}, path = '') => ({ req: { query: (key?: string) => (key ? query[key] : query), param: () => path, path } });

describe('the Trash on local files', () => {
  test('a normal delete never reaches the trashed copy of the same name', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    expect(await it.service.softDeleteFile('docs', 'a.txt')).toBe(true);
    expect(await it.service.delete('docs', 'a.txt')).toBe(false);
    expect((await failure(() => it.service.deleteFile('docs', 'a.txt'))).status).toBe(404);
    expect(await it.trash()).toEqual(['a.txt']);
    // Nor by naming the Trash's own folder.
    expect(await it.service.delete('docs', '.trash/a.txt')).toBe(false);
    expect((await failure(() => it.service.moveFile('docs', '.trash/a.txt', 'b.txt'))).status).toBe(400);
    expect((await failure(() => it.service.save('docs', '.trash/a.txt', Buffer.from('X'), 'text/plain'))).status).toBe(400);
    expect(await it.service.restoreFile('docs', 'a.txt')).toBe(true);
    expect(await it.read('a.txt')).toBe('A');
  });

  test('purging the trashed copy leaves the live file of the same name', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    await it.service.softDeleteFile('docs', 'a.txt');
    await it.put('a.txt', 'B');
    expect(await it.studio.purge({ namespace: 'docs', path: 'a.txt' })).toEqual({ purged: true });
    expect(await it.read('a.txt')).toBe('B');
    expect(await it.trash()).toEqual([]);
    expect((await failure(() => it.studio.purge({ namespace: 'docs', path: 'a.txt' }))).status).toBe(404);
    expect(it.audit.map((entry) => entry.action)).toEqual(['purge']);
  });

  test('restoring over a live file is refused, and both versions stay', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    await it.service.softDeleteFile('docs', 'a.txt');
    await it.put('a.txt', 'B');
    expect((await failure(() => it.studio.restore({ namespace: 'docs', path: 'a.txt' }))).status).toBe(409);
    expect(await it.read('a.txt')).toBe('B');
    await it.service.delete('docs', 'a.txt');
    expect(await it.studio.restore({ namespace: 'docs', path: 'a.txt' })).toEqual({ restored: true });
    expect(await it.read('a.txt')).toBe('A');
    expect((await failure(() => it.studio.restore({ namespace: 'docs', path: 'a.txt' }))).status).toBe(404);
  });

  test('a second version is not trashed over the first', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    await it.service.softDeleteFile('docs', 'a.txt');
    await it.put('a.txt', 'B');
    expect((await failure(() => it.service.softDeleteFile('docs', 'a.txt'))).status).toBe(409);
    expect(await it.read('a.txt')).toBe('B');
    await it.service.delete('docs', 'a.txt');
    await it.service.restoreFile('docs', 'a.txt');
    expect(await it.read('a.txt')).toBe('A');
  });

  test('an older Studio asking for ?hard=true is refused when it could mean either copy', async () => {
    const it = await local();
    const remove = (query: Record<string, string>) => it.studio.deleteStudioFile(request(query, 'a.txt'), 'docs');
    await it.put('a.txt', 'A');
    await remove({});
    await it.put('a.txt', 'B');
    expect((await failure(() => remove({ hard: 'true' }))).status).toBe(409);
    expect(await it.read('a.txt')).toBe('B');
    expect(await it.trash()).toEqual(['a.txt']);
    await it.service.delete('docs', 'a.txt');
    // Only the trashed copy is left: what the older Trash screen means.
    expect(await remove({ hard: 'true' })).toEqual({ success: true });
    expect(await it.trash()).toEqual([]);
    await it.put('a.txt', 'C');
    expect(await remove({ hard: 'true' })).toEqual({ success: true });
    expect(await it.read('a.txt')).toBe(null);
    expect(it.audit.map((entry) => entry.action)).toEqual(['delete', 'purge', 'hard-delete']);
  });

  test('a batch moves to the Trash or fails, file by file: it never deletes instead', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    await it.put('b.txt', 'old B');
    await it.service.softDeleteFile('docs', 'b.txt');
    await it.put('b.txt', 'new B');
    const result = await it.studio.batchDelete('docs', { paths: ['a.txt', 'missing.txt', 'b.txt'] });
    expect(result.deleted).toEqual(['a.txt']);
    expect(result.failed).toEqual(['missing.txt', 'b.txt']);
    expect(result.errors.map((error: any) => error.path)).toEqual(['missing.txt', 'b.txt']);
    expect(result.errors.every((error: any) => error.message.length > 0)).toBe(true);
    expect(await it.read('b.txt')).toBe('new B');
    expect(await it.trash()).toEqual(['a.txt', 'b.txt']);
    expect(it.audit.map((entry) => [entry.action, entry.path])).toEqual([['delete', 'a.txt']]);
  });

  test('a disk error while trashing leaves the file where it is', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    // A file stands where the Trash's folder should be.
    await fs.writeFile(join(it.folder, 'docs', '.trash'), 'in the way');
    await failure(() => it.studio.deleteStudioFile(request({}, 'a.txt'), 'docs'));
    const result = await it.service.batchDelete('docs', ['a.txt']);
    expect(result.failed).toEqual(['a.txt']);
    expect(await it.read('a.txt')).toBe('A');
    expect(it.audit).toEqual([]);
  });

  test('a folder goes to the Trash with its files, and again once they were restored', async () => {
    const it = await local();
    await it.service.createFolder('docs', 'photos');
    await it.put('photos/a.txt', 'A');
    expect((await it.service.batchDelete('docs', ['photos/'])).deleted).toEqual(['photos/']);
    expect(await it.trash()).toEqual(['photos/a.txt']);
    await it.service.restoreFile('docs', 'photos/a.txt');
    expect(await it.read('photos/a.txt')).toBe('A');
    // The folder's hidden placeholder must not hold its place in the Trash for ever.
    expect((await it.service.batchDelete('docs', ['photos/'])).failed).toEqual([]);
    expect(await it.trash()).toEqual(['photos/a.txt']);
  });

  test('a name that only begins like the Trash is an ordinary file', async () => {
    const it = await local();
    await it.put('.trash-notes.txt', 'mine');
    expect((await it.service.list('docs')).map((file) => file.filePath)).toEqual(['.trash-notes.txt']);
    expect(await it.service.delete('docs', '.trash-notes.txt')).toBe(true);
  });
});

describe('storage without a Trash', () => {
  for (const [name, open] of [['SQLite', sqlite], ['PostgreSQL', postgres]] as const) {
    test(`${name}: what expects a Trash is refused before anything is deleted`, async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      expect((await it.service.getCapabilities()).trash).toBe(false);
      expect((await failure(() => it.studio.batchDelete('docs', { paths: ['a.txt'] }))).status).toBe(409);
      expect((await failure(() => it.studio.deleteStudioFile(request({}, 'a.txt'), 'docs'))).status).toBe(409);
      expect((await failure(() => it.studio.purge({ namespace: 'docs', path: 'a.txt' }))).status).toBe(409);
      expect(await it.read('a.txt')).toBe('A');
      expect(it.audit).toEqual([]);
      const result = await it.studio.batchDelete('docs', { paths: ['a.txt', 'missing.txt'], hard: true });
      expect([result.deleted, result.failed]).toEqual([['a.txt'], ['missing.txt']]);
      expect(await it.read('a.txt')).toBe(null);
      expect(it.audit.map((entry) => entry.action)).toEqual(['hard-delete']);
    });
  }
});

describe('an application schema with a Trash', () => {
  test('a trashed file is reached by restoring and purging only', async () => {
    const it = await sqliteWithTrash();
    await it.put('a.txt', 'A');
    expect(await it.service.softDeleteFile('docs', 'a.txt')).toBe(true);
    const trashedAt = (await it.provider.listTrash())[0].deletedAt;
    expect(await it.service.softDeleteFile('docs', 'a.txt')).toBe(false);
    expect((await it.provider.listTrash())[0].deletedAt).toBe(trashedAt);
    expect(await it.service.delete('docs', 'a.txt')).toBe(false);
    // One row per path: writing here would replace the trashed bytes and hide the new ones.
    for (const write of [
      () => it.put('a.txt', 'B'),
      async () => { await it.put('b.txt', 'B'); await it.service.moveFile('docs', 'b.txt', 'a.txt', { overwrite: true }); },
      () => it.service.copyFile('docs', 'b.txt', 'a.txt', { overwrite: true }),
    ]) expect((await failure(write)).status).toBe(409);
    expect(await it.read('b.txt')).toBe('B');
    expect(await it.service.restoreFile('docs', 'a.txt')).toBe(true);
    expect(await it.read('a.txt')).toBe('A');
    expect(await it.service.restoreFile('docs', 'a.txt')).toBe(false);
    // A live file is not purged.
    expect((await failure(() => it.studio.purge({ namespace: 'docs', path: 'a.txt' }))).status).toBe(404);
    await it.service.softDeleteFile('docs', 'a.txt');
    expect(await it.studio.purge({ namespace: 'docs', path: 'a.txt' })).toEqual({ purged: true });
    expect(await it.trash()).toEqual([]);
  });
});

for (const [name, open] of [['local files', local], ['SQLite', sqlite], ['PostgreSQL', postgres]] as const) {
  describe(`moving and copying on ${name}`, () => {
    test('a taken name is refused unless replacing is asked for', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.put('b.txt', 'B');
      for (const options of [undefined, {}, { overwrite: false }]) {
        expect((await failure(() => it.service.moveFile('docs', 'a.txt', 'b.txt', options))).status).toBe(409);
        expect((await failure(() => it.service.copyFile('docs', 'a.txt', 'b.txt', options))).status).toBe(409);
      }
      expect([await it.read('a.txt'), await it.read('b.txt')]).toEqual(['A', 'B']);
      expect(it.events).toEqual([]);
      await it.service.copyFile('docs', 'a.txt', 'b.txt', { overwrite: true });
      expect([await it.read('a.txt'), await it.read('b.txt')]).toEqual(['A', 'A']);
      await it.put('b.txt', 'B');
      await it.service.moveFile('docs', 'a.txt', 'b.txt', { overwrite: true });
      expect([await it.read('a.txt'), await it.read('b.txt')]).toEqual([null, 'A']);
      expect((await it.service.list('docs')).map((file) => file.filePath)).toEqual(['b.txt']);
      expect(it.events.map((entry) => entry.event)).toEqual(['storage.copied', 'storage.moved']);
    });

    test('a missing source never costs the destination', async () => {
      const it = await open();
      await it.put('b.txt', 'B');
      for (const overwrite of [undefined, false, true]) {
        expect((await failure(() => it.service.moveFile('docs', 'gone.txt', 'b.txt', { overwrite }))).status).toBe(404);
        expect((await failure(() => it.service.copyFile('docs', 'gone.txt', 'b.txt', { overwrite }))).status).toBe(404);
        expect((await failure(() => it.service.moveFile('docs', 'gone.txt', 'new/c.txt', { overwrite }))).status).toBe(404);
      }
      expect(await it.read('b.txt')).toBe('B');
      expect(it.events).toEqual([]);
    });

    test('a file moved or copied onto itself stays as it is', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      for (const overwrite of [undefined, false, true]) {
        await it.service.moveFile('docs', 'a.txt', '/a.txt', { overwrite });
        await it.service.copyFile('docs', 'a.txt', 'a.txt', { overwrite });
      }
      expect(await it.read('a.txt')).toBe('A');
      expect(it.events).toEqual([]);
    });

    test('of several moves to one name only one succeeds, and no bytes are lost', async () => {
      const it = await open();
      const names = ['a', 'b', 'c', 'd', 'e'];
      for (const each of names) await it.put(`${each}.txt`, each);
      const done = await Promise.allSettled(names.map((each) => it.service.moveFile('docs', `${each}.txt`, 'one.txt')));
      expect(done.filter((each) => each.status === 'fulfilled')).toHaveLength(1);
      for (const each of done) if (each.status === 'rejected') expect(each.reason.status).toBe(409);
      const left = await Promise.all([...names.map((each) => `${each}.txt`), 'one.txt'].map((path) => it.read(path)));
      expect(left.filter(Boolean).sort()).toEqual(names);
    });
  });
}

test('a transaction the database undid to end a deadlock is tried again; another error is not', async () => {
  const it = await postgres();
  await it.put('a.txt', 'A');
  const { transaction } = it.provider.db;
  const undone = (code: string, times: number) => {
    let tries = 0;
    it.provider.db.transaction = (work: any) => (++tries <= times
      ? Promise.reject(Object.assign(new Error('Failed query'), { cause: { code } }))
      : transaction.call(it.provider.db, work));
    return () => tries;
  };
  try {
    const deadlocked = undone('40P01', 2);
    await it.service.moveFile('docs', 'a.txt', 'b.txt');
    expect(deadlocked()).toBe(3);
    const broken = undone('57014', 1);
    await failure(() => it.service.moveFile('docs', 'b.txt', 'c.txt'));
    expect(broken()).toBe(1);
  } finally { it.provider.db.transaction = transaction; }
  expect([await it.read('a.txt'), await it.read('b.txt')]).toEqual([null, 'A']);
});

describe('moves only a file system has', () => {
  test('a change of letter case renames the file', async () => {
    const it = await local();
    await it.put('Report.txt', 'A');
    await it.service.moveFile('docs', 'Report.txt', 'report.txt');
    expect((await it.service.list('docs')).map((file) => file.filePath)).toEqual(['report.txt']);
    expect(await it.read('report.txt')).toBe('A');
  });

  test('a folder is renamed whole, and never onto another or into itself', async () => {
    const it = await local();
    await it.put('photos/a.txt', 'A');
    await it.put('other/b.txt', 'B');
    await it.put('file.txt', 'F');
    for (const overwrite of [undefined, true]) {
      expect((await failure(() => it.service.moveFile('docs', 'photos/', 'other/', { overwrite }))).status).toBe(409);
      expect((await failure(() => it.service.moveFile('docs', 'photos/', 'file.txt', { overwrite }))).status).toBe(409);
      expect((await failure(() => it.service.moveFile('docs', 'file.txt', 'other', { overwrite }))).status).toBe(409);
      expect((await failure(() => it.service.moveFile('docs', 'photos/', 'photos/deep/', { overwrite }))).status).toBe(400);
    }
    expect([await it.read('photos/a.txt'), await it.read('other/b.txt'), await it.read('file.txt')]).toEqual(['A', 'B', 'F']);
    await it.service.moveFile('docs', 'photos/', 'albums/2026/');
    expect(await it.read('albums/2026/a.txt')).toBe('A');
    expect(await it.read('photos/a.txt')).toBe(null);
  });

  test('without hard links the move is still exclusive, and leaves nothing half-written', async () => {
    const it = await local();
    const link = fs.link;
    (fs as any).link = async () => { throw Object.assign(new Error('not supported'), { code: 'ENOTSUP' }); };
    try {
      await it.put('a.txt', 'A');
      await it.put('b.txt', 'B');
      expect((await failure(() => it.service.moveFile('docs', 'a.txt', 'b.txt'))).status).toBe(409);
      await it.service.moveFile('docs', 'a.txt', 'c.txt');
      expect([await it.read('a.txt'), await it.read('b.txt'), await it.read('c.txt')]).toEqual([null, 'B', 'A']);
    } finally { (fs as any).link = link; }
  });

  test('a replacement that fails midway keeps both files', async () => {
    const it = await local();
    await it.put('a.txt', 'A');
    await it.put('b.txt', 'B');
    const rename = fs.rename;
    (fs as any).rename = async () => { throw Object.assign(new Error('disk'), { code: 'EIO' }); };
    try {
      await failure(() => it.service.moveFile('docs', 'a.txt', 'b.txt', { overwrite: true }));
      await failure(() => it.service.copyFile('docs', 'a.txt', 'b.txt', { overwrite: true }));
    } finally { (fs as any).rename = rename; }
    expect([await it.read('a.txt'), await it.read('b.txt')]).toEqual(['A', 'B']);
    expect((await fs.readdir(join(it.folder, 'docs'))).sort()).toEqual(['a.txt', 'b.txt']);
    expect(it.events).toEqual([]);
  });
});

for (const [name, open] of [['SQLite', sqlite], ['PostgreSQL', postgres]] as const) {
  describe(`tags through a move on ${name}`, () => {
    test('the moved file keeps its tags, and a replaced file’s go with it', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.put('b.txt', 'B');
      await it.service.setFileTags('docs', 'a.txt', ['first', 'second']);
      await it.service.setFileTags('docs', 'b.txt', ['third']);
      const named = async (path: string) => (await it.service.getFileTags('docs', path)).map((tag) => tag.name).sort();
      expect((await failure(() => it.service.moveFile('docs', 'a.txt', 'b.txt'))).status).toBe(409);
      expect([await named('a.txt'), await named('b.txt')]).toEqual([['first', 'second'], ['third']]);
      await it.service.moveFile('docs', 'a.txt', 'b.txt', { overwrite: true });
      expect([await named('a.txt'), await named('b.txt')]).toEqual([[], ['first', 'second']]);
      expect((await it.service.listFilesByTag('docs', 'first')).files.map((file) => file.filePath)).toEqual(['b.txt']);
      expect((await it.service.listFilesByTag('docs', 'third')).files).toEqual([]);
    });
  });
}

describe('buckets', () => {
  test('a rename is refused before anything changes, on files and in the database', async () => {
    for (const it of [await local(), await sqlite(), await postgres()]) {
      await it.service.createBucket({ name: 'docs', label: 'Documents', protected: true });
      await it.put('a.txt', 'A');
      expect((await failure(() => it.service.updateBucket('docs', { name: 'archive', label: 'Archive' }))).status).toBe(409);
      expect((await it.service.listBuckets()).map(({ name, label, protected: kept }) => ({ name, label, kept }))).toEqual([{ name: 'docs', label: 'Documents', kept: true }]);
      expect(await it.read('a.txt')).toBe('A');
      await it.service.updateBucket('docs', { name: 'docs', label: 'Papers' });
      expect((await it.service.listBuckets())[0]!.label).toBe('Papers');
    }
  });

  test('deleting a bucket stays inside the storage folder', async () => {
    const it = await local();
    const beside = join(it.folder, '..', 'beside');
    await fs.mkdir(beside);
    await fs.writeFile(join(beside, 'keep.txt'), 'keep');
    await it.put('a.txt', 'A');
    for (const name of ['../beside', '..', '.', ' ', '']) {
      expect((await failure(() => it.service.deleteBucket(name))).status).toBe(400);
      expect((await failure(() => it.service.deleteAll(name))).status).toBe(400);
    }
    expect(await it.read('a.txt')).toBe('A');
    expect(await fs.readFile(join(beside, 'keep.txt'), 'utf8')).toBe('keep');
  });

  test('changes made together are all kept, and an unreadable list is not replaced by an empty one', async () => {
    const it = await local();
    await Promise.all(['a', 'b', 'c', 'd'].map((name) => it.service.createBucket({ name, protected: true })));
    expect((await it.service.listBuckets()).filter((bucket) => bucket.protected).map((bucket) => bucket.name).sort()).toEqual(['a', 'b', 'c', 'd']);
    const list = join(it.folder, '.buckets.json');
    await fs.writeFile(list, '[{"name":"a","prot');
    await failure(() => it.service.createBucket({ name: 'e' }));
    await failure(() => it.service.deleteBucket('a'));
    expect(await fs.readFile(list, 'utf8')).toBe('[{"name":"a","prot');
    expect((await fs.stat(join(it.folder, 'a'))).isDirectory()).toBe(true);
  });
});
