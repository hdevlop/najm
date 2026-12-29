// Storage over every place it can be kept, with the tables of the shipped schemas:
// real files, SQLite with its foreign keys on, PostgreSQL in memory and, when
// STORAGE_TEST_MYSQL_URL names an empty database (and `mysql2` is installed), MySQL.
import { afterAll, afterEach } from 'bun:test';
import { Database } from 'bun:sqlite';
import { PGlite } from '@electric-sql/pglite';
import { drizzle as sqliteDrizzle } from 'drizzle-orm/bun-sqlite';
import { drizzle as pgDrizzle } from 'drizzle-orm/pglite';
import { sqliteTable, text, integer, blob, uniqueIndex } from 'drizzle-orm/sqlite-core';
import * as kit from 'drizzle-kit/api';
import { promises as fs } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { LocalStorageProvider } from '../../src/providers/LocalStorageProvider';
import { DbStorageProvider } from '../../src/providers/DbStorageProvider';
import { StorageService } from '../../src/StorageService';
import { StorageStudioController } from '../../src/StorageStudioController';
import { StorageValidator } from '../../src/StorageValidator';
import * as sqliteTables from '../../src/schema/sqlite';
import * as pgTables from '../../src/schema/pg';
import * as mysqlTables from '../../src/schema/mysql';

export type Failure = { status?: number; message: string };
/** The error of a call that must fail. Not `expect().rejects`, which freezes Bun on Windows. */
export async function failure(run: () => unknown): Promise<Failure> {
  try { await run(); } catch (error) { return error as Failure; }
  throw new Error('Expected a refusal');
}

/** What drizzle-kit creates for the tables of a schema. */
export const TABLES = {
  sqlite: await kit.generateSQLiteMigration(await kit.generateSQLiteDrizzleJson({}), await kit.generateSQLiteDrizzleJson(sqliteTables)),
  pg: await kit.generateMigration(kit.generateDrizzleJson({}), kit.generateDrizzleJson(pgTables)),
  mysql: await kit.generateMySQLMigration(await kit.generateMySQLDrizzleJson({}), await kit.generateMySQLDrizzleJson(mysqlTables)),
};

const folders: string[] = [];
const closing: Array<() => unknown> = [];
afterEach(async () => {
  for (const close of closing.splice(0)) await close();
  for (const folder of folders.splice(0)) await fs.rm(folder, { recursive: true, force: true });
});

export function serviceOver(provider: any, config: any = {}) {
  const service = new StorageService() as any;
  const validator = new StorageValidator() as any;
  const events: Array<{ event: string; data: any }> = [];
  validator.config = config;
  Object.assign(service, { provider, validator, config, log: { debug() {}, info() {}, error() {} } });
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

export async function temporaryFolder() {
  const folder = await fs.mkdtemp(join(tmpdir(), 'najm-storage-test-'));
  folders.push(folder);
  return folder;
}

export async function local(config: any = {}) {
  // One level down, so that what would escape the storage folder is still in a folder of this test.
  const folder = join(await temporaryFolder(), 'storage');
  return { ...serviceOver(new LocalStorageProvider(folder, config.preview), config), folder };
}

export function sqliteDatabase() {
  const raw = new Database(':memory:');
  raw.run('PRAGMA foreign_keys = ON');
  for (const statement of TABLES.sqlite) raw.run(statement);
  closing.push(() => raw.close());
  return { raw, db: sqliteDrizzle(raw) };
}

/** The bundled schema, whose files have no Trash. */
export async function sqlite() {
  const { raw, db } = sqliteDatabase();
  return { ...serviceOver(new DbStorageProvider(db, sqliteTables.storageSchema, 'sqlite')), run: async (statement: string) => raw.run(statement) };
}

let pg: PGlite | undefined;
export async function postgres() {
  if (!pg) {
    pg = new PGlite();
    for (const statement of TABLES.pg) await pg.exec(statement);
  }
  await pg.exec('TRUNCATE storage_files, storage_buckets, storage_tags, storage_file_tags CASCADE');
  return { ...serviceOver(new DbStorageProvider(pgDrizzle(pg), pgTables.storageSchema, 'pg')), run: (statement: string) => pg!.exec(statement) };
}

// Before the tests, whose time limit a real server's first tables can pass.
let mysql: any;
if (process.env.STORAGE_TEST_MYSQL_URL) {
  mysql = (await import('mysql2' as string)).createPool({ uri: process.env.STORAGE_TEST_MYSQL_URL, connectionLimit: 5 }).promise();
  for (const statement of TABLES.mysql) await mysql.query(statement);
}
export async function mysqlServer() {
  for (const table of ['storage_file_tags', 'storage_tags', 'storage_files', 'storage_buckets']) await mysql.query(`DELETE FROM ${table}`);
  const { drizzle } = await import('drizzle-orm/mysql2');
  return { ...serviceOver(new DbStorageProvider(drizzle(mysql), mysqlTables.storageSchema, 'mysql')), run: (statement: string) => mysql.query(statement) };
}
afterAll(async () => {
  await pg?.close();
  await mysql?.end();
  pg = mysql = undefined;
});

export const DATABASES = [
  ['SQLite', sqlite], ['PostgreSQL', postgres],
  ...(process.env.STORAGE_TEST_MYSQL_URL ? [['MySQL', mysqlServer] as const] : []),
] as ReadonlyArray<readonly [string, typeof sqlite]>;

/** An application's own schema, with a Trash. */
const trashFiles = sqliteTable('storage_files', {
  id: text('id').primaryKey(), namespace: text('namespace').notNull(), filePath: text('file_path').notNull(),
  data: blob('data', { mode: 'buffer' }).notNull(), mimeType: text('mime_type').notNull(), size: integer('size').notNull(),
  category: text('category').notNull(), createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(), deletedAt: text('deleted_at'),
}, (t) => ({ uniqueIdx: uniqueIndex('storage_ns_path_idx').on(t.namespace, t.filePath) }));
export async function sqliteWithTrash() {
  const { raw, db } = sqliteDatabase();
  raw.run('ALTER TABLE storage_files ADD COLUMN deleted_at TEXT');
  return serviceOver(new DbStorageProvider(db, { ...sqliteTables.storageSchema, storageFiles: trashFiles }, 'sqlite'));
}
