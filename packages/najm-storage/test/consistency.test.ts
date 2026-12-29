// The same file is described the same way everywhere: its tags follow it, the
// buckets of the configuration exist, and an image is what its bytes are.
import { afterEach, describe, expect, test } from 'bun:test';
import { promises as fs } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import { eq } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/mysql-core';
import { Server } from 'najm-core';
import { database } from 'najm-database';
import { storage, StorageService } from '../src';
import type { StorageConfig } from '../src';
import { storageSchema as mysqlSchema } from '../src/schema/mysql';
import { DATABASES, failure, local, sqlite, sqliteDatabase, sqliteWithTrash, temporaryFolder } from './support/storage';

const NOW = '2026-01-01T00:00:00.000Z';

for (const [name, open] of DATABASES) {
  describe(`tags on ${name}`, () => {
    const names = async (it: any, path: string) => (await it.service.getFileTags('docs', path)).map((tag: any) => tag.name).sort();
    const counts = async (it: any) => Object.fromEntries((await it.service.listTags('docs')).map((tag: any) => [tag.name, tag.count]));

    test('the shipped constraints are in force', async () => {
      const it = await open();
      await failure(() => it.run(`INSERT INTO storage_file_tags (file_id, tag_id, created_at) VALUES ('none', 'none', '${NOW}')`));
    });

    test('a renamed tag leaves its old name to another tag', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.put('b.txt', 'B');
      const first = await it.service.createTag('docs', ' First ', '#ff0000');
      await it.service.setFileTags('docs', 'a.txt', ['first']);
      await it.service.updateTag('docs', first.id, { name: 'changed' });
      const again = await it.service.createTag('docs', 'first');
      expect(again).toMatchObject({ name: 'first', color: null });
      expect(again.id).not.toBe(first.id);
      expect(await it.service.createTag('docs', 'FIRST')).toEqual(again);

      expect((await it.service.setFileTags('docs', 'b.txt', ['first', 'changed'])).map((tag) => tag.id)).toEqual([again.id, first.id]);
      expect([await names(it, 'a.txt'), await names(it, 'b.txt')]).toEqual([['changed'], ['changed', 'first']]);
      expect(await counts(it)).toEqual({ changed: 2, first: 1 });
      expect((await it.service.listFilesByTag('docs', 'first')).files.map((file) => file.filePath)).toEqual(['b.txt']);
    });

    test('tags with the ids of earlier versions keep working', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.run(`INSERT INTO storage_tags (id, namespace, name, color, created_at) VALUES ('docs:tag:old', 'docs', 'old', '#00ff00', '${NOW}')`);
      await it.service.patchFileTags('docs', ['a.txt'], { add: ['old'] });
      expect(await it.service.getFileTags('docs', 'a.txt')).toEqual([{ id: 'docs:tag:old', namespace: 'docs', name: 'old', color: '#00ff00' }]);
      await it.service.updateTag('docs', 'docs:tag:old', { name: 'new' });
      expect(await names(it, 'a.txt')).toEqual(['new']);
      await it.service.deleteTag('docs', 'docs:tag:old');
      expect([await names(it, 'a.txt'), await counts(it)]).toEqual([[], {}]);
    });

    test('a tag deleted while its file moves is gone from it, and the file moves with the others', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.service.setFileTags('docs', 'a.txt', ['gone', 'kept']);
      const gone = (await it.service.listTags('docs')).find((tag) => tag.name === 'gone')!;
      const { provider } = it;
      const { atomically, tagTable, fileTagTable } = provider;
      provider.atomically = function (work: any) {
        return atomically.call(this, function* (tx: any) {
          const steps = work(tx);
          for (let step = steps.next(); ; ) {
            if (step.done) return step.value;
            const rows: any[] = yield step.value;
            // Another connection's deletion ends just after the move has read the file's tags.
            if (rows.some((row) => row.tagId === gone.id)) {
              yield { write: tx.delete(fileTagTable).where(eq(fileTagTable.tagId, gone.id)) };
              yield { write: tx.delete(tagTable).where(eq(tagTable.id, gone.id)) };
            }
            step = steps.next(rows);
          }
        });
      };
      await it.service.moveFile('docs', 'a.txt', 'b.txt');
      delete provider.atomically;
      expect([await it.read('a.txt'), await it.read('b.txt')]).toEqual([null, 'A']);
      expect([await names(it, 'b.txt'), await counts(it), await it.service.checkBuckets()]).toEqual([['kept'], { kept: 1 }, []]);
    });

    test('a tag that stays keeps the day it was put on', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.service.setFileTags('docs', 'a.txt', ['kept', 'gone']);
      await it.run(`UPDATE storage_file_tags SET created_at = '${NOW}'`);
      await it.service.setFileTags('docs', 'a.txt', ['kept', 'new']);
      await it.service.patchFileTags('docs', ['a.txt'], { add: ['kept', 'more'], remove: ['new', 'unknown'] });
      await it.service.moveFile('docs', 'a.txt', 'b.txt');
      const links = await it.provider.db.select().from(it.provider.fileTagTable);
      expect(links.filter((link: any) => link.createdAt === NOW)).toHaveLength(1);
      expect([await names(it, 'a.txt'), await names(it, 'b.txt')]).toEqual([[], ['kept', 'more']]);
      expect(await counts(it)).toEqual({ kept: 1, gone: 0, new: 0, more: 1 });
    });

    test('a refused change leaves every earlier tag', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.service.setFileTags('docs', 'a.txt', ['one', 'two']);
      const long = 'x'.repeat(41);
      expect((await failure(() => it.service.setFileTags('docs', 'a.txt', ['three', long]))).status).toBe(400);
      expect((await failure(() => it.service.patchFileTags('docs', ['a.txt'], { add: [long], remove: ['one'] }))).status).toBe(400);
      expect((await failure(() => it.service.setFileTags('docs', 'none.txt', ['four']))).status).toBe(404);
      expect((await failure(() => it.service.createTag('docs', '  '))).status).toBe(400);
      expect((await failure(() => it.service.updateTag('docs', 'none', { name: 'x' }))).status).toBe(404);
      expect((await failure(() => it.service.deleteTag('docs', 'none'))).status).toBe(404);
      const [one] = (await it.service.listTags('docs')).filter((tag) => tag.name === 'one');
      expect((await failure(() => it.service.updateTag('docs', one!.id, { name: 'Two' }))).status).toBe(409);
      expect((await failure(() => it.service.deleteTag('other', one!.id))).status).toBe(404);
      expect([await names(it, 'a.txt'), await counts(it)]).toEqual([['one', 'two'], { one: 1, two: 1 }]);
    });

    test('a failure after the old tags were taken off puts them back', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.service.setFileTags('docs', 'a.txt', ['one', 'two']);
      const { db } = it.provider;
      const { transaction } = db;
      // The last insert of each change fails, as a lost connection would.
      db.transaction = (work: any, options: any) => transaction.call(db, (tx: any) => work(new Proxy(tx, {
        get: (target, key) => {
          if (key === 'insert') return (table: any) => {
            if (table === it.provider.fileTagTable) throw new Error('lost');
            return target.insert(table);
          };
          const value = target[key];
          return typeof value === 'function' ? value.bind(target) : value;
        },
      })), options);
      try {
        await failure(() => it.service.setFileTags('docs', 'a.txt', ['three']));
        expect(await it.service.patchFileTags('docs', ['a.txt'], { add: ['three'], remove: ['one'] })).toEqual({ updated: [], failed: ['a.txt'] });
        await failure(() => it.service.moveFile('docs', 'a.txt', 'b.txt'));
      } finally { db.transaction = transaction; }
      expect([await names(it, 'a.txt'), await it.read('a.txt'), await it.read('b.txt'), await counts(it)]).toEqual([['one', 'two'], 'A', null, { one: 1, two: 1 }]);
    });

    test('several files are tagged or reported one by one', async () => {
      const it = await open();
      await it.put('a.txt', 'A');
      await it.put('b.txt', 'B');
      expect(await it.service.patchFileTags('docs', ['a.txt', 'none.txt', '../x', 'b.txt'], { add: ['one'] }))
        .toEqual({ updated: ['a.txt', 'b.txt'], failed: ['none.txt', '../x'] });
      await it.service.delete('docs', 'a.txt');
      expect(await counts(it)).toEqual({ one: 1 });
      await it.service.deleteAll('docs');
      expect([await counts(it), await it.read('b.txt')]).toEqual([{ one: 0 }, null]);
    });
  });
}

test('a trashed file is not counted in its tags until it is restored', async () => {
  const it = await sqliteWithTrash();
  await it.put('a.txt', 'A');
  await it.service.setFileTags('docs', 'a.txt', ['one']);
  await it.service.softDeleteFile('docs', 'a.txt');
  expect((await it.service.listTags('docs'))[0]!.count).toBe(0);
  expect((await failure(() => it.service.setFileTags('docs', 'a.txt', []))).status).toBe(404);
  await it.service.restoreFile('docs', 'a.txt');
  expect((await it.service.listTags('docs'))[0]!.count).toBe(1);
});

test('every key of the MySQL tables fits in utf8mb4', () => {
  // InnoDB takes 3072 bytes a key, and a letter is counted as four.
  for (const table of Object.values(mysqlSchema)) {
    const { indexes, columns } = getTableConfig(table);
    const bytes = (column: any) => (column.length ?? 1) * 4;
    for (const index of indexes) expect([index.config.name, index.config.columns.reduce((sum, column) => sum + bytes(column), 0) <= 3072]).toEqual([index.config.name, true]);
    for (const column of columns.filter((each) => each.primary)) expect(bytes(column)).toBeLessThanOrEqual(3072);
  }
});

describe('the buckets of the configuration', () => {
  const servers: Server[] = [];
  afterEach(async () => { for (const server of servers.splice(0)) await server.stop(); });
  async function boot(config: StorageConfig, db?: any) {
    const server = new Server({ isolated: true, silent: true });
    if (db) server.use(database({ default: db }));
    servers.push(server);
    await server.use(storage({ routes: false, ...config })).init();
    return server.container.resolve(StorageService) as Promise<StorageService>;
  }
  const buckets: StorageConfig['buckets'] = ['photos', { name: 'papers', label: 'Papers', protected: true }];
  const seen = async (service: StorageService) => (await service.listBuckets()).map(({ name, label, protected: kept }) => [name, label, !!kept]).sort();

  test('exist from the first start, and a restart changes nothing', async () => {
    const folder = await temporaryFolder();
    const { db } = sqliteDatabase();
    for (const [config, connection] of [[{ basePath: folder }, undefined], [{ provider: 'database' }, db]] as Array<[StorageConfig, any]>) {
      let service = await boot({ ...config, buckets }, connection);
      expect(await seen(service)).toEqual([['papers', 'Papers', true], ['photos', undefined, false]]);
      expect((await service.listNamespaces()).map(({ name, fileCount }) => [name, fileCount]).sort()).toEqual([['papers', 0], ['photos', 0]]);
      await service.updateBucket('papers', { label: 'Renamed by hand' });
      for (let restart = 0; restart < 2; restart++) {
        service = await boot({ ...config, buckets }, connection);
        expect(await seen(service)).toEqual([['papers', 'Renamed by hand', true], ['photos', undefined, false]]);
      }
      await failure(() => service.deleteBucket('papers'));
    }
  });

  test('a folder already there is registered as configured, with its files', async () => {
    const folder = await temporaryFolder();
    await fs.mkdir(join(folder, 'papers'));
    await fs.writeFile(join(folder, 'papers', 'a.txt'), 'A');
    const service = await boot({ basePath: folder, buckets });
    expect(await seen(service)).toEqual([['papers', 'Papers', true], ['photos', undefined, false]]);
    expect((await service.get('papers', 'a.txt'))?.toString()).toBe('A');
  });

  test('what cannot be made stops the start', async () => {
    const folder = await temporaryFolder();
    await failure(() => boot({ basePath: folder, buckets: ['../outside'] }));
    await fs.writeFile(join(folder, '.buckets.json'), '[{"name":');
    await failure(() => boot({ basePath: folder, buckets }));
    expect(await fs.readFile(join(folder, '.buckets.json'), 'utf8')).toBe('[{"name":');
    const { raw, db } = sqliteDatabase();
    raw.run('DROP TABLE storage_buckets');
    await failure(() => boot({ provider: 'database', buckets }, db));
  });
});

describe('media types', async () => {
  const picture = () => sharp({ create: { width: 40, height: 30, channels: 3, background: '#336699' } });
  const jpeg = await picture().jpeg().toBuffer();
  const png = await picture().png().toBuffer();
  const webp = await picture().webp().toBuffer();
  const formats = { 'image/jpeg': jpeg, 'image/png': png, 'image/webp': webp, 'image/gif': await picture().gif().toBuffer(), 'image/tiff': await picture().tiff().toBuffer(), 'image/avif': await picture().avif().toBuffer() };
  const type = (response: Response | null) => response?.headers.get('Content-Type');

  for (const [name, open] of [['local files', local], ...DATABASES] as const) {
    test(`an image is served and listed as what it is on ${name}`, async () => {
      const it = await open();
      const url = await it.service.processFile('docs', new File([jpeg], 'me.jpg', { type: 'image/jpeg' }), { filePath: 'a1_avatar.png' });
      expect(url).toBe('/docs/files/serve/a1_avatar.png');
      const served = await it.service.serveFile('docs', 'a1_avatar.png');
      expect([type(served), served.headers.get('Cache-Control'), served.headers.get('Content-Length')]).toEqual(['image/jpeg', 'private, no-store', String(jpeg.length)]);
      expect(Buffer.from(await served.arrayBuffer()).equals(jpeg)).toBe(true);
      expect(await it.service.getInfo('docs', 'a1_avatar.png')).toMatchObject({ mimeType: 'image/jpeg', category: 'IMAGE', size: jpeg.length });

      for (const [mime, bytes] of Object.entries(formats)) {
        const file = `x-${mime.slice(6)}.png`;
        // Declared by its name, as a browser does.
        expect((await it.service.uploadFile('docs', file, new Uint8Array(bytes).buffer, 'image/png')).mimeType).toBe(mime);
        expect(type(await it.service.serveFile('docs', file))).toBe(mime);
      }
      const listed = async (files: any[]) => Object.fromEntries(files.map((file) => [file.filePath, file.mimeType]));
      const expected = { 'a1_avatar.png': 'image/jpeg', ...Object.fromEntries(Object.keys(formats).map((mime) => [`x-${mime.slice(6)}.png`, mime])) };
      expect(await listed(await it.service.list('docs'))).toEqual(expected);
      expect(await listed((await it.service.listObjects('docs')).files)).toEqual(expected);
      expect(it.events.filter((each) => each.event === 'storage.saved').map((each) => each.data.mimeType)).toEqual(['image/jpeg', ...Object.keys(formats)]);
    });

    test(`files kept by an earlier version are described from their bytes on ${name}`, async () => {
      const it = await open();
      // The provider alone stores what it is told, as before.
      await it.provider.save('docs', 'old.png', jpeg, 'image/png');
      await it.provider.save('docs', 'photo', webp, 'application/octet-stream');
      await it.provider.save('docs', 'broken.png', Buffer.from('not an image'), 'image/png');
      await it.provider.save('docs', 'cut.jpg', jpeg.subarray(0, 2), 'image/jpeg');
      await it.provider.save('docs', 'empty', Buffer.alloc(0), 'application/octet-stream');
      await it.provider.save('docs', 'unknown', Buffer.from('BMW is not a bitmap'), 'application/octet-stream');
      await it.provider.save('docs', 'words.txt', Buffer.from('GIF89a is how a GIF begins'), 'text/plain');
      const expected = { 'old.png': 'image/jpeg', photo: 'image/webp', 'broken.png': 'image/png', 'cut.jpg': 'image/jpeg', empty: 'application/octet-stream', unknown: 'application/octet-stream', 'words.txt': 'text/plain' };
      expect(Object.fromEntries((await it.service.list('docs')).map((file) => [file.filePath, file.mimeType]))).toEqual(expected);
      for (const [path, mime] of Object.entries(expected)) {
        expect([path, (await it.service.getInfo('docs', path))!.mimeType, type(await it.service.serveFile('docs', path))]).toEqual([path, mime, mime]);
      }
      expect((await it.service.getInfo('docs', 'photo'))!.category as string).toBe('IMAGE');
    });
  }

  test('the type given at the upload is kept for a name that says nothing, unless a browser would run it', async () => {
    const it = await sqlite();
    for (const [path, mime, kept] of [['report', 'application/pdf', 'application/pdf'], ['voice', 'audio/mp4', 'audio/mp4'],
      ['page', 'text/html', 'application/octet-stream'], ['drawing', 'image/svg+xml', 'application/octet-stream'], ['xhtml', 'application/xhtml+xml', 'application/octet-stream'],
      ['word', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document']] as const) {
      await it.service.save('docs', path, Buffer.from('data'), mime);
      expect([path, type(await it.service.serveFile('docs', path)), (await it.service.getInfo('docs', path))!.mimeType]).toEqual([path, kept, kept]);
    }
    await it.service.save('docs', 'style.css', Buffer.from('<script>'), 'text/html');
    expect(type(await it.service.serveFile('docs', 'style.css'))).toBe('text/css');
  });

  test('the checks at the upload are the same as before', async () => {
    const it = await local({ allowedCategories: ['IMAGE'] });
    expect((await failure(() => it.service.save('docs', 'a.txt', jpeg, 'text/plain'))).status).toBe(400);
    expect((await failure(() => it.service.save('docs', 'a.png', jpeg, 'application/pdf'))).status).toBe(400);
    expect((await failure(() => it.service.save('docs', 'a', jpeg, 'application/octet-stream'))).status).toBe(400);
    expect((await failure(() => it.service.save('docs', 'a.exe', jpeg, 'image/jpeg'))).status).toBe(400);
    expect(await it.service.list('docs')).toEqual([]);
  });

  test('a preview says the format it is in', async () => {
    const it = await local({ preview: { enabled: true, cacheDir: '.previews' } });
    await it.service.save('docs', 'a.png', jpeg, 'image/png');
    await it.service.save('docs', 'b.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><rect width="9" height="9"/></svg>'), 'image/svg+xml');
    const preview = async (path: string, options: any) => {
      const response = await it.service.servePreview('docs', path, options);
      return [type(response), (await sharp(Buffer.from(await response!.arrayBuffer())).metadata()).format];
    };
    for (let time = 0; time < 2; time++) {
      expect(await preview('a.png', { width: 10 })).toEqual(['image/jpeg', 'jpeg']);
      expect(await preview('a.png', { width: 10, format: 'webp' })).toEqual(['image/webp', 'webp']);
      expect(await preview('b.svg', { width: 10 })).toEqual(['image/png', 'png']);
    }
    expect(type(await it.service.serveFile('docs', 'b.svg'))).toBe('image/svg+xml');
  });
});
