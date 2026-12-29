// A bucket's other name: everything in it follows or nothing changes, and data
// that an earlier version left under the wrong ids is reported and not made worse.
import { afterEach, describe, expect, test } from 'bun:test';
import { promises as fs } from 'fs';
import { join } from 'path';
import sharp from 'sharp';
import { Server } from 'najm-core';
import { database } from 'najm-database';
import { storage, StorageService } from '../src';
import type { StorageConfig } from '../src';
import { LocalStorageProvider } from '../src/providers/LocalStorageProvider';
import { DATABASES, failure, local, serviceOver, sqlite, sqliteDatabase, sqliteWithTrash, temporaryFolder } from './support/storage';

const PLACES = [['local files', local], ...DATABASES] as ReadonlyArray<readonly [string, typeof sqlite]>;
const put = (it: any, bucket: string, path: string, words: string) => it.provider.save(bucket, path, Buffer.from(words), 'text/plain');
const read = async (it: any, bucket: string, path: string) => (await it.provider.get(bucket, path))?.toString() ?? null;

/** All that can be seen of the storage. */
async function seen(it: any) {
  const buckets = (await it.service.listBuckets()).map(({ name, label, maxFileSize, allowedMimeTypes, protected: kept }: any) => ({ name, label, maxFileSize, allowedMimeTypes, kept: !!kept }));
  const names = (await it.service.listNamespaces()).map(({ name, fileCount, totalBytes }: any) => [name, fileCount, totalBytes]);
  const files: any[] = [];
  const tags: any[] = [];
  for (const [name] of [...names].sort()) {
    for (const file of await it.service.list(name)) {
      files.push([name, file.filePath, await read(it, name, file.filePath), file.updatedAt, (await it.service.getFileTags(name, encodeURIComponent(file.filePath))).map((tag: any) => tag.id).sort()]);
    }
    tags.push(...(await it.service.listTags(name)).map((tag: any) => [name, tag.id, tag.name, tag.color, tag.count]));
  }
  const text = (list: any[]) => list.map((each) => JSON.stringify(each)).sort();
  return { buckets: text(buckets), names: text(names), files: text(files), tags: text(tags), trash: await it.trash() };
}

for (const [name, open] of PLACES) {
  describe(`a bucket's other name on ${name}`, () => {
    const tagged = name !== 'local files';
    async function filled() {
      const it = await open();
      await it.service.createBucket({ name: 'reports', label: 'Reports', maxFileSize: 5000, allowedMimeTypes: ['text/plain'], protected: true });
      for (const [path, words] of [['a.txt', 'A'], ['2026/été 100%_.txt', 'E'], ['2026/تقرير.txt', 'T'], ['empty/.keep', '']] as const) await put(it, 'reports', path, words);
      await put(it, 'report', 'a.txt', 'one letter less');
      await put(it, 'reports-old', 'a.txt', 'one word more');
      if (tagged) {
        await it.service.createTag('reports', 'first', '#ff0000');
        await it.service.createTag('reports', 'unused');
        await it.service.setFileTags('reports', 'a.txt', ['first', 'second']);
        await it.service.setFileTags('reports', '2026/تقرير.txt', ['first']);
        await it.service.setFileTags('reports-old', 'a.txt', ['first']);
      }
      return it;
    }
    const renamed = (state: Record<string, string[]>, to: string) => Object.fromEntries(Object.entries(state)
      .map(([part, lines]) => [part, lines.map((line) => line.replaceAll('"reports"', JSON.stringify(to))).sort()]));

    test('files, dates, tags, counts and settings follow, and the old name is free', async () => {
      const it = await filled();
      const before = await seen(it);
      await it.service.updateBucket('reports', { name: 'archive' });
      expect(await seen(it)).toEqual(renamed(before, 'archive'));
      expect(it.events.at(-1)).toEqual({ event: 'storage.bucket.renamed', data: { from: 'reports', to: 'archive' } });
      expect(await it.service.checkBuckets()).toEqual([]);
      expect((await it.service.listObjects('archive', { delimiter: '/' })).folders).toEqual(['2026/', 'empty/']);

      await put(it, 'reports', 'a.txt', 'another A');
      if (tagged) await it.service.setFileTags('reports', 'a.txt', ['first']);
      expect([await read(it, 'archive', 'a.txt'), await read(it, 'reports', 'a.txt')]).toEqual(['A', 'another A']);
      if (tagged) {
        expect((await it.service.listFilesByTag('archive', 'first')).files.map((file) => file.filePath)).toEqual(['2026/تقرير.txt', 'a.txt']);
        expect((await it.service.listFilesByTag('reports', 'first')).files.map((file) => file.filePath)).toEqual(['a.txt']);
      }
      expect(await it.service.checkBuckets()).toEqual([]);
      await it.service.deleteAll('reports');
      expect(await read(it, 'archive', 'a.txt')).toBe('A');
    });

    test('settings given with the name are changed with it, and those given as undefined are not', async () => {
      const it = await filled();
      await it.service.updateBucket('reports', { name: 'archive', label: 'Archive', protected: undefined });
      const bucket = (await it.service.listBuckets()).find((each) => each.name === 'archive');
      expect(bucket).toEqual({ name: 'archive', label: 'Archive', maxFileSize: 5000, allowedMimeTypes: ['text/plain'], protected: true });
    });

    test('files that never had a registered bucket become one', async () => {
      const it = await filled();
      await it.service.updateBucket('reports-old', { name: 'older', label: 'Older', protected: true });
      expect((await it.service.listBuckets()).find((each) => each.name === 'older')).toMatchObject({ label: 'Older', protected: true });
      expect([await read(it, 'older', 'a.txt'), await read(it, 'reports-old', 'a.txt')]).toEqual(['one word more', null]);
    });

    test('a bucket with nothing in it is renamed too', async () => {
      const it = await open();
      await it.service.createBucket({ name: 'reports', label: 'Reports' });
      await it.service.updateBucket('reports', { name: 'archive' });
      expect((await it.service.listBuckets()).map((each) => [each.name, each.label])).toEqual([['archive', 'Reports']]);
      expect((await it.service.listNamespaces()).map((each) => each.name)).toEqual(['archive']);
    });

    test('a taken name, a missing bucket and a bad name change nothing', async () => {
      const it = await filled();
      await it.service.createBucket({ name: 'registered' });
      const before = await seen(it);
      const events = it.events.length;
      for (const [from, to, status] of [
        ['reports', 'registered', 409], ['reports', 'reports-old', 409], ['registered', 'reports', 409], ['reports-old', 'report', 409],
        ['none', 'archive', 404], ['reports', '../out', 400], ['reports', '', 400], ['reports', 'a/b', 400],
      ] as const) {
        expect([from, to, (await failure(() => it.service.updateBucket(from, { name: to, label: 'New' }))).status]).toEqual([from, to, status]);
      }
      expect(await seen(it)).toEqual(before);
      expect(it.events.length).toBe(events);
      await it.service.updateBucket('reports', { name: 'reports', label: 'Papers' });
      expect((await it.service.listBuckets()).find((each) => each.name === 'reports')!.label).toBe('Papers');
    });

    test('only the letter case changes, and back', async () => {
      const it = await filled();
      const before = await seen(it);
      await it.service.updateBucket('reports', { name: 'Reports' });
      expect(await seen(it)).toEqual(renamed(before, 'Reports'));
      expect(await it.service.checkBuckets()).toEqual([]);
      await it.service.updateBucket('Reports', { name: 'reports' });
      expect(await seen(it)).toEqual(before);
    });

    test('of two renames at once one wins, and nothing is lost', async () => {
      const it = await filled();
      const done = await Promise.allSettled([it.service.updateBucket('reports', { name: 'one' }), it.service.updateBucket('reports', { name: 'two' })]);
      expect(done.map((each) => each.status).sort()).toEqual(['fulfilled', 'rejected']);
      const kept = done[0]!.status === 'fulfilled' ? 'one' : 'two';
      expect((await it.service.list(kept)).length).toBe(3);
      const both = await Promise.allSettled([it.service.updateBucket(kept, { name: 'same' }), it.service.updateBucket('reports-old', { name: 'same' })]);
      expect(both.map((each) => each.status).sort()).toEqual(['fulfilled', 'rejected']);
      expect([await read(it, 'same', 'a.txt'), await read(it, both[0]!.status === 'fulfilled' ? 'reports-old' : kept, 'a.txt')].sort()).toEqual(['A', 'one word more']);
    });

    test('a bucket of the configuration keeps its name, which the next start would make again', async () => {
      const it = await filled();
      (it.service as any).config.buckets = [{ name: 'reports' }];
      expect((await failure(() => it.service.updateBucket('reports', { name: 'archive' }))).status).toBe(409);
      await it.service.updateBucket('reports', { name: 'reports', label: 'Papers' });
      expect(await read(it, 'reports', 'a.txt')).toBe('A');
    });
  });
}

for (const [name, open] of DATABASES) {
  describe(`stored identities on ${name}`, () => {
    test('a failure at any statement leaves everything as it was', async () => {
      const it = await open();
      await it.service.createBucket({ name: 'reports', label: 'Reports' });
      for (const path of ['a.txt', 'b.txt']) await put(it, 'reports', path, path);
      await it.service.setFileTags('reports', 'a.txt', ['first', 'second']);
      const before = await seen(it);
      const { provider } = it;
      const atomically = provider.atomically;
      let writes = 0;
      const failingAt = (at: number) => function (this: any, work: any) {
        return atomically.call(this, function* (tx: any) {
          const steps = work(tx);
          let step = steps.next();
          for (writes = 0; !step.done;) {
            if (step.value.write && ++writes === at) throw new Error('stopped here');
            step = steps.next(yield step.value);
          }
          return step.value;
        });
      };
      for (let at = 1; at <= 5; at++) {
        provider.atomically = failingAt(at);
        const { message } = await failure(() => it.service.updateBucket('reports', { name: 'archive' }));
        provider.atomically = atomically;
        expect(message).toBe('stopped here');
        expect(await seen(it)).toEqual(before);
      }
      provider.atomically = failingAt(0);
      await it.service.updateBucket('reports', { name: 'archive' });
      expect(writes).toBe(5);
    });

    test('more files and tags than one statement carries', async () => {
      const it = await open();
      await Promise.all(Array.from({ length: 1201 }, (_, i) => i).map((i) => put(it, 'reports', `f${i}.txt`, String(i))));
      await it.service.patchFileTags('reports', Array.from({ length: 520 }, (_, i) => `f${i}.txt`), { add: ['first'] });
      await it.service.updateBucket('reports', { name: 'archive' });
      expect((await it.service.list('archive')).length).toBe(1201);
      expect((await it.service.listTags('archive')).map((tag) => [tag.name, tag.count])).toEqual([['first', 520]]);
      expect([await read(it, 'archive', 'f1200.txt'), (await it.service.list('reports')).length, await it.service.checkBuckets()]).toEqual(['1200', 0, []]);
    }, 60_000);

    /** What the rename of 4.2.0 left: the files' names changed, their ids and tags did not. */
    async function renamedBy42() {
      const it = await open();
      await put(it, 'reports', 'a.txt', 'A');
      await put(it, 'reports', 'b.txt', 'B');
      await it.service.createTag('reports', 'first', '#ff0000');
      await it.service.setFileTags('reports', 'a.txt', ['first']);
      await it.run("UPDATE storage_files SET namespace = 'archive' WHERE namespace = 'reports'");
      await it.run("INSERT INTO storage_buckets (name) VALUES ('archive')");
      return it;
    }

    test('a rename of 4.2 is reported, neither bucket is renamed, and no write reaches the wrong file', async () => {
      const it = await renamedBy42();
      const [tag] = await it.service.listTags('reports');
      expect((await it.service.checkBuckets()).sort((a, b) => `${a.kind}${a.id}`.localeCompare(`${b.kind}${b.id}`))).toEqual([
        { kind: 'file-id', namespace: 'archive', filePath: 'a.txt', id: 'reports/a.txt', expectedId: 'archive/a.txt' },
        { kind: 'file-id', namespace: 'archive', filePath: 'b.txt', id: 'reports/b.txt', expectedId: 'archive/b.txt' },
        { kind: 'link-tag', namespace: 'archive', filePath: 'a.txt', id: 'reports/a.txt', tagId: tag!.id },
      ]);
      const before = await seen(it);
      expect((await failure(() => it.service.updateBucket('archive', { name: 'other' }))).status).toBe(409);
      expect((await failure(() => put(it, 'reports', 'a.txt', 'NEW'))).status).toBe(409);
      expect((await failure(() => it.service.copyFile('archive', 'a.txt', 'a.txt/x').then(() => put(it, 'reports', 'a.txt', 'NEW')))).status).toBe(409);
      await it.service.delete('archive', 'a.txt/x');
      expect(await seen(it)).toEqual(before);
      // The bucket's own files stay writable, under the ids they have.
      await put(it, 'archive', 'a.txt', 'A2');
      expect([await read(it, 'archive', 'a.txt'), (await it.service.list('archive')).length]).toEqual(['A2', 2]);
    });

    test('the repair of the README puts it right, tags and colours included', async () => {
      const it = await renamedBy42();
      const { service } = it;
      const problems = await service.checkBuckets();
      for (const { kind, namespace, filePath, heldBy } of problems) {
        if (kind !== 'file-id' || heldBy) continue;
        await service.moveFile(namespace!, filePath!, `${filePath}.repair`);
        await service.moveFile(namespace!, `${filePath}.repair`, filePath!);
      }
      for (const { kind, namespace, filePath } of problems) {
        if (kind !== 'link-tag') continue;
        const tags = await service.getFileTags(namespace!, filePath!);
        for (const { name: tag, color } of tags) await service.createTag(namespace!, tag, color ?? undefined);
        await service.setFileTags(namespace!, filePath!, []);
        await service.setFileTags(namespace!, filePath!, tags.map((tag) => tag.name));
      }
      expect(await service.checkBuckets()).toEqual([]);
      expect((await service.listTags('archive')).map((tag) => [tag.name, tag.color, tag.count])).toEqual([['first', '#ff0000', 1]]);
      await service.updateBucket('archive', { name: 'other' });
      expect([await read(it, 'other', 'a.txt'), await read(it, 'other', 'b.txt')]).toEqual(['A', 'B']);
      await put(it, 'reports', 'a.txt', 'NEW');
      expect(await read(it, 'other', 'a.txt')).toBe('A');
    });

    test('two files that claim one id are both named, and neither is touched', async () => {
      const it = await open();
      await put(it, 'other', 'x.txt', 'X');
      await it.run("UPDATE storage_files SET id = 'reports/a.txt'");
      await it.run("INSERT INTO storage_files SELECT 'odd', 'reports', 'a.txt', data, mime_type, size, category, created_at, updated_at FROM storage_files");
      expect((await it.service.checkBuckets()).find((each) => each.id === 'odd')).toEqual({
        kind: 'file-id', namespace: 'reports', filePath: 'a.txt', id: 'odd', expectedId: 'reports/a.txt', heldBy: { namespace: 'other', filePath: 'x.txt' },
      });
      await put(it, 'clean', 'c.txt', 'C');
      // Its new ids would be next to one that is another bucket's.
      expect((await failure(() => it.service.updateBucket('clean', { name: 'reports' }))).status).toBe(409);
      await it.service.updateBucket('clean', { name: 'fine' });
      expect((await it.service.list('other')).length + (await it.service.list('reports')).length).toBe(2);
    });

    test('deleting a bucket takes its tags, and frees its name', async () => {
      const it = await open();
      await it.service.createBucket({ name: 'archive' });
      await it.service.createTag('archive', 'old');
      await put(it, 'reports', 'a.txt', 'A');
      await it.service.setFileTags('reports', 'a.txt', ['old']);
      expect((await failure(() => it.service.updateBucket('reports', { name: 'archive' }))).status).toBe(409);
      await it.service.deleteBucket('archive');
      expect(await it.service.listTags('archive')).toEqual([]);
      await it.service.updateBucket('reports', { name: 'archive' });
      expect((await it.service.listTags('archive')).map((tag) => [tag.name, tag.count])).toEqual([['old', 1]]);
    });

    test('files written while the bucket is renamed are all there after', async () => {
      const it = await open();
      for (let i = 0; i < 40; i++) await put(it, 'reports', `f${i}.txt`, String(i));
      const work = [it.service.updateBucket('reports', { name: 'archive' })];
      const results = Promise.allSettled([
        ...work,
        ...Array.from({ length: 20 }, (_, i) => put(it, 'reports', `new${i}.txt`, String(i))),
        ...Array.from({ length: 20 }, (_, i) => it.service.patchFileTags('reports', [`f${i}.txt`], { add: ['late'] })),
      ]);
      expect((await results).filter((each) => each.status === 'rejected')).toEqual([]);
      const all = [...await it.service.list('archive'), ...await it.service.list('reports')].map((file) => file.filePath);
      expect(all.length).toBe(60);
      expect(new Set(all).size).toBe(60);
      expect(await it.service.checkBuckets()).toEqual([]);
    }, 30_000);
  });
}

test('links to files that are gone are reported, and not given to a renamed file', async () => {
  const it = await sqlite();
  await it.run('PRAGMA foreign_keys = OFF');
  await put(it, 'reports', 'a.txt', 'A');
  await it.service.setFileTags('reports', 'a.txt', ['first']);
  const [tag] = await it.service.listTags('reports');
  await it.run(`INSERT INTO storage_file_tags (file_id, tag_id, created_at) VALUES ('archive/a.txt', '${tag!.id}', 'x')`);
  expect(await it.service.checkBuckets()).toEqual([{ kind: 'link-file', namespace: null, id: 'archive/a.txt', tagId: tag!.id }]);
  expect((await failure(() => it.service.updateBucket('reports', { name: 'archive' }))).status).toBe(409);
  await it.service.updateBucket('reports', { name: 'other' });
  expect((await it.service.listTags('other')).map((each) => each.count)).toEqual([1]);
});

test('the Trash of a database follows its bucket, and holds a name', async () => {
  const it = await sqliteWithTrash();
  await put(it, 'reports', 'a.txt', 'A');
  await put(it, 'archive', 'b.txt', 'B');
  await it.service.softDeleteFile('reports', 'a.txt');
  await it.service.softDeleteFile('archive', 'b.txt');
  expect((await failure(() => it.service.updateBucket('reports', { name: 'archive' }))).status).toBe(409);
  await it.service.updateBucket('reports', { name: 'other' });
  expect((await it.service.listTrash()).map((file) => [file.namespace, file.filePath]).sort()).toEqual([['archive', 'b.txt'], ['other', 'a.txt']]);
  expect(await it.service.restoreFile('other', 'a.txt')).toBe(true);
  expect(await read(it, 'other', 'a.txt')).toBe('A');
});

describe('a bucket is a folder', () => {
  const list = async (folder: string) => JSON.parse(await fs.readFile(join(folder, '.buckets.json'), 'utf8')).map((bucket: any) => [bucket.name, bucket.label]);
  const visible = async (folder: string) => (await fs.readdir(folder)).sort();
  async function reports() {
    const it = await local();
    await it.service.createBucket({ name: 'reports', label: 'Reports' });
    await put(it, 'reports', 'a.txt', 'A');
    return it;
  }
  const again = (folder: string) => serviceOver(new LocalStorageProvider(folder));

  test('its Trash and previews follow it', async () => {
    const it = await local({ preview: { enabled: true } });
    const picture = (background: string) => sharp({ create: { width: 40, height: 30, channels: 3, background } }).png().toBuffer();
    await it.provider.save('reports', 'p.png', await picture('#ff0000'), 'image/png');
    await put(it, 'reports', 'gone/a.txt', 'A');
    await it.service.softDeleteFile('reports', 'gone/a.txt');
    await it.provider.getPreview('reports', 'p.png', { width: 10 });
    expect(await visible(join(it.folder, '.thumbnails'))).toEqual(['reports']);
    await it.service.updateBucket('reports', { name: 'archive' });
    expect(await visible(join(it.folder, '.thumbnails'))).toEqual([]);
    expect((await it.provider.getPreview('archive', 'p.png', { width: 10 }))!.length).toBeGreaterThan(0);
    expect(await it.service.restoreFile('archive', 'gone/a.txt')).toBe(true);
    expect(await read(it, 'archive', 'gone/a.txt')).toBe('A');
  });

  test('when the list cannot be written after the files moved, they move back', async () => {
    const it = await reports();
    const rename = fs.rename;
    (fs as any).rename = async (from: string, to: string) => {
      if (to.endsWith('.buckets.json')) throw Object.assign(new Error('disk'), { code: 'EIO' });
      return rename(from, to);
    };
    try { expect((await failure(() => it.service.updateBucket('reports', { name: 'archive' }))).message).toBe('disk'); } finally { (fs as any).rename = rename; }
    expect(await visible(it.folder)).toEqual(['.buckets.json', 'reports']);
    expect([await list(it.folder), await read(it, 'reports', 'a.txt')]).toEqual([[['reports', 'Reports']], 'A']);
    await it.service.updateBucket('reports', { name: 'archive' });
    expect([await visible(it.folder), await list(it.folder)]).toEqual([['.buckets.json', 'archive'], [['archive', 'Reports']]]);
  });

  test('a folder that cannot move is refused, with nothing changed', async () => {
    const it = await reports();
    const rename = fs.rename;
    (fs as any).rename = async (from: string, to: string) => {
      if (to.endsWith('archive')) throw Object.assign(new Error('open'), { code: 'EPERM' });
      return rename(from, to);
    };
    try { expect((await failure(() => it.service.updateBucket('reports', { name: 'archive' }))).status).toBe(409); } finally { (fs as any).rename = rename; }
    expect([await visible(it.folder), await list(it.folder)]).toEqual([['.buckets.json', 'reports'], [['reports', 'Reports']]]);
  });

  test('a file being read at that moment only delays it', async () => {
    const it = await reports();
    const open = await fs.open(join(it.folder, 'reports', 'a.txt'));
    setTimeout(() => void open.close(), 250);
    await it.service.updateBucket('reports', { name: 'archive' });
    expect(await read(it, 'archive', 'a.txt')).toBe('A');
  });

  test('a crash before, during and after the move ends in one whole bucket', async () => {
    const pending = JSON.stringify({ from: 'reports', settings: { name: 'archive', label: 'Reports' } });
    for (const [moved, listed, after] of [[false, false, 'reports'], [true, false, 'archive'], [true, true, 'archive']] as const) {
      const { folder } = await reports();
      await fs.writeFile(join(folder, '.bucket-rename.json'), pending);
      if (moved) await fs.rename(join(folder, 'reports'), join(folder, 'archive'));
      if (listed) await fs.writeFile(join(folder, '.buckets.json'), JSON.stringify([{ name: 'archive', label: 'Reports' }]));
      const it = again(folder);
      await it.provider.finishInterruptedRename();
      expect([await visible(folder), await list(folder)]).toEqual([['.buckets.json', after], [[after, 'Reports']]]);
      expect(await read(it, after, 'a.txt')).toBe('A');
    }
  });

  test('a file written under the old name after a crash keeps both', async () => {
    const { folder } = await reports();
    await fs.writeFile(join(folder, '.bucket-rename.json'), JSON.stringify({ from: 'reports', settings: { name: 'archive', label: 'Reports' } }));
    await fs.rename(join(folder, 'reports'), join(folder, 'archive'));
    const it = again(folder);
    await put(it, 'reports', 'a.txt', 'later');
    await it.service.createBucket({ name: 'next' });
    expect((await list(folder)).sort()).toEqual([['archive', 'Reports'], ['next', undefined], ['reports', 'Reports']].map((each) => each[1] === undefined ? [each[0], undefined] : each));
    expect([await read(it, 'archive', 'a.txt'), await read(it, 'reports', 'a.txt')]).toEqual(['A', 'later']);
  });

  test('a folder nobody registered holds its name, even empty, and so does a file', async () => {
    const it = await reports();
    await fs.mkdir(join(it.folder, 'empty'));
    await fs.writeFile(join(it.folder, 'file'), 'F');
    for (const to of ['empty', 'file']) expect((await failure(() => it.service.updateBucket('reports', { name: to }))).status).toBe(409);
    for (const to of ['.hidden', '.thumbnails', '.buckets.json', 'archive.', 'archive ']) {
      expect((await failure(() => it.service.updateBucket('reports', { name: to }))).status).toBe(400);
    }
    expect((await failure(() => it.service.updateBucket('file', { name: 'archive' }))).status).toBe(404);
    expect(await visible(it.folder)).toEqual(['.buckets.json', 'empty', 'file', 'reports']);
  });

  test('a registered bucket without a folder is reported', async () => {
    const it = await reports();
    await it.service.deleteAll('reports');
    expect(await it.service.checkBuckets()).toEqual([{ kind: 'bucket-folder', namespace: 'reports' }]);
  });

  test('the repair of the README puts both renames of 4.2 right, and never deletes the files', async () => {
    // A listed bucket: the folder moved and the list kept the old name. One not listed: the reverse.
    for (const [listed, folder] of [['reports', 'archive'], ['archive', 'reports']] as const) {
      const it = await local();
      const { service: storage } = it;
      await put(it, folder, 'a.txt', 'A');
      await fs.writeFile(join(it.folder, '.buckets.json'), JSON.stringify([{ name: listed, label: 'Reports', protected: true }]));
      const repair = async (listed: string, folder: string, name: string) => {
        const problems = await storage.checkBuckets();
        if (!problems.some((each) => each.kind === 'bucket-folder' && each.namespace === listed)) {
          throw new Error(`"${listed}" has a folder: deleting it would delete its files`);
        }
        const settings = (await storage.listBuckets()).find((bucket) => bucket.name === listed)!;
        await storage.updateBucket(listed, { protected: false });
        await storage.deleteBucket(listed);
        await storage.updateBucket(folder, { ...settings, name });
      };
      await failure(() => repair(folder, listed, 'archive'));
      expect(await read(it, folder, 'a.txt')).toBe('A');
      await repair(listed, folder, 'archive');
      expect(await storage.listBuckets()).toEqual([{ name: 'archive', label: 'Reports', protected: true }]);
      expect([await read(it, 'archive', 'a.txt'), await storage.checkBuckets(), await visible(it.folder)]).toEqual(['A', [], ['.buckets.json', 'archive']]);
    }
  });
});

describe('after a restart', () => {
  const servers: Server[] = [];
  afterEach(async () => { for (const server of servers.splice(0)) await server.stop(); });
  async function boot(config: StorageConfig, db?: any) {
    const server = new Server({ isolated: true, silent: true });
    if (db) server.use(database({ default: db }));
    servers.push(server);
    await server.use(storage({ routes: false, ...config })).init();
    return server.container.resolve(StorageService) as Promise<StorageService>;
  }

  test('both names hold their own files, and an interrupted rename is ended by the start', async () => {
    const folder = await temporaryFolder();
    const { db } = sqliteDatabase();
    for (const [config, connection] of [[{ basePath: folder }, undefined], [{ provider: 'database' }, db]] as Array<[StorageConfig, any]>) {
      let service = await boot(config, connection);
      await service.save('reports', 'a.txt', Buffer.from('A'), 'text/plain');
      await service.updateBucket('reports', { name: 'archive', label: 'Archive' });
      await service.save('reports', 'a.txt', Buffer.from('B'), 'text/plain');
      service = await boot({ ...config, buckets: ['reports'] }, connection);
      expect([(await service.get('archive', 'a.txt'))?.toString(), (await service.get('reports', 'a.txt'))?.toString()]).toEqual(['A', 'B']);
      expect((await service.listBuckets()).map((each) => [each.name, each.label]).sort()).toEqual([['archive', 'Archive'], ['reports', undefined]]);
    }
    await fs.rename(join(folder, 'archive'), join(folder, 'moved'));
    await fs.writeFile(join(folder, '.bucket-rename.json'), JSON.stringify({ from: 'archive', settings: { name: 'moved', label: 'Archive' } }));
    const service = await boot({ basePath: folder });
    expect((await service.listBuckets()).map((each) => [each.name, each.label]).sort()).toEqual([['moved', 'Archive'], ['reports', undefined]]);
  });
});
