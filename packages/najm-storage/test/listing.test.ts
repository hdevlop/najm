// Every file of a long listing can be reached, page by page, in one order wherever it is kept.
import { describe, expect, test } from 'bun:test';
import { DATABASES, failure, local, serviceOver, sqliteWithTrash } from './support/storage';

type Place = Awaited<ReturnType<typeof local>>;
const PLACES = [['files', local], ...DATABASES] as unknown as ReadonlyArray<readonly [string, () => Promise<Place>]>;

/** Many files at once: one by one, a thousand rows take a database longer than all the rest. */
async function fill(it: Place, paths: string[], namespace = 'docs') {
  const { db, table } = it.provider as any;
  for (let i = 0; i < paths.length; i += 200) {
    const group = paths.slice(i, i + 200);
    if (!db) { await Promise.all(group.map((path) => it.provider.save(namespace, path, Buffer.from('x'), 'text/plain'))); continue; }
    const at = '2026-01-01T00:00:00.000Z';
    await db.insert(table).values(group.map((filePath) => ({
      id: `${namespace}/${filePath}`, namespace, filePath, data: Buffer.from('x'), mimeType: 'text/plain', size: 1, category: 'document', createdAt: at, updatedAt: at,
    })));
  }
}

/** What a listing must show, worked out apart from the code: whole paths in the order of their bytes. */
function expected(paths: string[], prefix = '', delimiter = '') {
  const entries = new Set<string>();
  for (const path of paths) {
    if (!path.startsWith(prefix)) continue;
    const at = delimiter ? path.indexOf(delimiter, prefix.length) : -1;
    if (at >= 0) entries.add(path.slice(0, at + delimiter.length));
    else if (path.split('/').at(-1) !== '.keep') entries.add(path);
  }
  return [...entries].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
}

async function walk(list: (cursor?: string) => Promise<any>, limit: number) {
  const pages: string[][] = [];
  let cursor: string | undefined;
  do {
    const { files, folders, nextCursor } = await list(cursor);
    pages.push([...folders, ...files.map((file: any) => file.filePath)]);
    if (nextCursor) expect(pages.at(-1)!.length).toBe(limit);
    if (nextCursor && nextCursor === cursor) throw new Error('The listing stands still');
    cursor = nextCursor ?? undefined;
    if (pages.length > 5000) throw new Error('The listing does not end');
  } while (cursor);
  return pages;
}
const sorted = (paths: string[]) => [...paths].sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));

const number = (i: number) => String(i).padStart(4, '0');
const MANY = [
  ...Array.from({ length: 1100 }, (_, i) => `big/f${number(i)}.txt`),
  // between the files, and larger than a page
  ...Array.from({ length: 130 }, (_, i) => `big/f0500/deep/${number(i)}.txt`),
  ...Array.from({ length: 60 }, (_, i) => `big/n${number(i)}/one.txt`),
  ...Array.from({ length: 25 }, (_, i) => `empty/e${number(i)}/.keep`),
  // '-' and '.' come before '/', '0' after it; an emoji after every other letter
  'a-b.txt', 'a.txt', 'a/b.txt', 'a0.txt', 'big/.keep', 'Zed.txt', 'été.txt', 'ﬀ.txt', '😀.txt',
];

describe.each(PLACES)('a listing kept in %s', (_name, open) => {
  test('walks more than a thousand files, each once, whatever the page size', async () => {
    const it = await open();
    await fill(it, MANY);
    for (const [prefix, delimiter, limit] of [
      ['', '', 1000], ['', '/', 3], ['big/', '/', 100], ['big/', '/', undefined], ['big/f0500/', '', 13], ['empty/', '/', 25], ['empty/', '', 5], ['big/f05', '/', 7],
    ] as const) {
      const all = expected(MANY, prefix, delimiter);
      const pages = await walk((cursor) => it.service.listObjects('docs', { prefix, delimiter, limit, cursor }), limit ?? 1000);
      expect(sorted(pages.flat())).toEqual(all);
      // pages follow each other in that order, and none comes after the last entry
      expect(pages.map((page) => sorted(page))).toEqual(Array.from({ length: Math.max(1, Math.ceil(all.length / (limit ?? 1000))) }, (_, i) => all.slice(i * (limit ?? 1000), (i + 1) * (limit ?? 1000))));
    }
    const first = await it.service.listObjects('docs', { prefix: 'a' });
    expect(first.files.map((file) => file.filePath)).toEqual(['a-b.txt', 'a.txt', 'a/b.txt', 'a0.txt']);
    expect(first.nextCursor).toBeNull();
  }, 60_000);

  test('a prefix is taken letter for letter', async () => {
    const it = await open();
    await fill(it, ['a_b/x.txt', 'aXb/x.txt', 'a%b/x.txt', '100%/x.txt', '1000/x.txt']);
    const of = async (prefix: string) => (await it.service.listObjects('docs', { prefix })).files.map((file) => file.filePath);
    expect(await of('a_b/')).toEqual(['a_b/x.txt']);
    expect(await of('a%')).toEqual(['a%b/x.txt']);
    expect(await of('100%')).toEqual(['100%/x.txt']);
    expect(await of('A_B/')).toEqual([]);
    expect((await it.service.listObjects('docs', { prefix: 'a', delimiter: '/' })).folders).toEqual(['a%b/', 'aXb/', 'a_b/']);
  });

  test('what changes between two pages neither repeats nor hides the others', async () => {
    const it = await open();
    await fill(it, ['b.txt', 'c.txt', 'd.txt', 'f/1.txt', 'g.txt']);
    const page = (cursor?: string | null, limit = 2) => it.service.listObjects('docs', { delimiter: '/', limit, cursor: cursor ?? undefined });
    const first = await page();
    await it.provider.delete('docs', 'c.txt');
    await fill(it, ['a.txt', 'cc.txt']);
    const second = await page(first.nextCursor);
    expect(second.files.map((file) => file.filePath)).toEqual(['cc.txt', 'd.txt']);
    const third = await page(second.nextCursor, 1);
    expect(third).toMatchObject({ files: [], folders: ['f/'] });
    await fill(it, ['f/2.txt']);
    const last = await page(third.nextCursor);
    expect([last.folders, last.files.map((file) => file.filePath), last.nextCursor]).toEqual([[], ['g.txt'], null]);
  });

  test('a cursor belongs to its listing', async () => {
    const it = await open();
    await fill(it, ['a/1.txt', 'a/2.txt', 'a/3.txt']);
    await fill(it, ['a/1.txt', 'a/2.txt', 'a/3.txt'], 'other');
    const cursor = (await it.service.listObjects('docs', { prefix: 'a/', limit: 1 })).nextCursor!;
    for (const [namespace, options] of [
      ['docs', { prefix: 'a/', cursor: 'nonsense' }], ['docs', { prefix: 'a/', cursor: Buffer.from('null').toString('base64url') }],
      ['docs', { prefix: 'a', cursor }], ['docs', { prefix: 'a/', delimiter: '/', cursor }], ['other', { prefix: 'a/', cursor }],
    ] as const) expect(await failure(() => it.service.listObjects(namespace, options))).toMatchObject({ status: 400 });
    expect(await failure(() => it.service.listObjects('docs', { prefix: 'a\0' }))).toMatchObject({ status: 400 });
    // no cursor and an empty one are the first page; a page size that is none is the usual one
    expect((await it.service.listObjects('docs', { prefix: 'a/', cursor: '' })).files).toHaveLength(3);
    expect((await it.service.listObjects('docs', { prefix: 'a/', limit: NaN })).files).toHaveLength(3);
    expect((await it.service.listObjects('docs', { prefix: 'a/', limit: 0 })).files).toHaveLength(1);
  });

  test('Studio passes the cursor on, and gives each file its address', async () => {
    const it = await open();
    await fill(it, ['a.txt', 'b.txt', 'c d.txt']);
    const ask = (query: any) => it.studio.listObjects('docs', { req: { query: () => query } });
    const first = await ask({ limit: '2', delimiter: '/' });
    const second = await ask({ limit: '2', delimiter: '/', cursor: first.nextCursor });
    expect(second.files.map((file: any) => [file.filePath, file.url])).toEqual([['c d.txt', '/docs/files/serve/c%20d.txt']]);
    expect((await ask({ limit: 'many' })).files).toHaveLength(3);
  });
});

describe.each(DATABASES)('the files of a tag in %s', (_name, open) => {
  test('are walked to the last one', async () => {
    const it = await open();
    const tagged = Array.from({ length: 1250 }, (_, i) => `t/${number(i)}.txt`);
    await fill(it as any, [...tagged, 'plain.txt', 'other.txt']);
    const { id } = await it.service.createTag('docs', 'Red');
    const { db, fileTagTable } = it.provider as any;
    const createdAt = '2026-01-01T00:00:00.000Z';
    for (let i = 0; i < tagged.length; i += 250) {
      await db.insert(fileTagTable).values(tagged.slice(i, i + 250).map((path) => ({ fileId: `docs/${path}`, tagId: id, createdAt })));
    }
    await it.service.setFileTags('docs', 'other.txt', ['blue']);

    const pages = await walk((cursor) => it.service.listFilesByTag('docs', 'red', { limit: 500, cursor }), 500);
    expect(pages.map((page) => page.length)).toEqual([500, 500, 250]);
    expect(pages.flat()).toEqual(tagged);
    const usual = await it.service.listFilesByTag('docs', ' RED ');
    expect([usual.files.length, usual.files[0]!.tags]).toEqual([1000, ['red']]);
    expect(await failure(() => it.service.listFilesByTag('docs', 'blue', { cursor: usual.nextCursor! }))).toMatchObject({ status: 400 });
    expect(await failure(() => it.service.listObjects('docs', { cursor: usual.nextCursor! }))).toMatchObject({ status: 400 });

    const context = (query: any) => ({ req: { query: () => query } });
    const last = await it.studio.listFilesByTag('docs', 'red', context({ cursor: usual.nextCursor }));
    expect([last.files.length, last.nextCursor, last.files.at(-1).url]).toEqual([250, null, '/docs/files/serve/t/1249.txt']);
  }, 60_000);
});

test('a trashed file is in no page, and an own provider without listings of its own gets them', async () => {
  const it = await sqliteWithTrash();
  for (const path of ['a.txt', 'b.txt', 'c/1.txt', 'c/2.txt', 'd.txt']) await it.put(path, 'x');
  await it.provider.softDelete('docs', 'b.txt');
  const list = (service: any) => walk((cursor) => service.listObjects('docs', { delimiter: '/', limit: 2, cursor }), 2);
  expect((await list(it.service)).map(sorted)).toEqual([['a.txt', 'c/'], ['d.txt']]);

  const own = serviceOver({ list: (namespace: string) => it.provider.list(namespace) });
  expect((await list(own.service)).map(sorted)).toEqual([['a.txt', 'c/'], ['d.txt']]);
});

describe('expiring links', () => {
  test.each([['files', local], ...DATABASES] as any)('a storage in %s refuses them rather than give an ordinary one', async (_name: any, open: any) => {
    const it = await open();
    await it.put('a.txt', 'x');
    expect(await it.service.getCapabilities()).toMatchObject({ presign: false });
    expect(await failure(() => it.service.presign('docs', 'a.txt', 'GET', 60))).toMatchObject({ status: 409 });
    expect(await failure(() => it.studio.presign('docs', { path: 'a.txt' }))).toMatchObject({ status: 409 });
  });

  test('a provider that makes them is told the method and the lifetime', async () => {
    const asked: any[] = [];
    const presign = async (...call: any[]) => { asked.push(call); return 'https://signed.test/a'; };
    const it = serviceOver({ presign });
    expect(await it.service.getCapabilities()).toMatchObject({ presign: true });
    expect(await it.studio.presign('docs', { path: 'x/a.txt', method: 'PUT', ttlSeconds: 90 })).toEqual({ url: 'https://signed.test/a' });
    await it.studio.presign('docs', { path: 'a.txt' });
    expect(asked).toEqual([['docs', 'x/a.txt', 'PUT', 90], ['docs', 'a.txt', 'GET', 300]]);

    const off = serviceOver({ presign, getCapabilities: () => ({ tags: false, presign: false, trash: false, buckets: false }) });
    expect(await failure(() => off.service.presign('docs', 'a.txt', 'GET', 60))).toMatchObject({ status: 409 });
  });
});
