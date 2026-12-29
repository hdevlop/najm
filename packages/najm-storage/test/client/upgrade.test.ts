// A browser store that already holds records gains what the application declares since, and loses nothing.
import { indexedDB, IDBKeyRange } from 'fake-indexeddb';
import { afterEach, expect, test } from 'bun:test';

Object.assign(globalThis, { indexedDB, IDBKeyRange });

import { createClientStorage, type ClientStorage } from '../../src/client';

const opened: Array<{ close(): unknown }> = [];
afterEach(async () => { for (const each of opened.splice(0)) await each.close(); });
let count = 0;
const name = () => `upgrade-${++count}`;
function storage(db: string, stores?: any[]): ClientStorage {
  const made = createClientStorage({ db, stores });
  opened.push(made);
  return made;
}
/** A connection of other code, which does not step aside for an upgrade. */
async function stubborn(db: string): Promise<IDBDatabase> {
  const connection = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(db);
    request.onsuccess = () => resolve(request.result as any);
    request.onerror = () => reject(request.error);
  });
  opened.push(connection);
  return connection;
}
async function failure(run: () => Promise<unknown>): Promise<Error> {
  try { await run(); } catch (error) { return error as Error; }
  throw new Error('Expected a failure');
}
const people = [{ id: '1', city: 'Fes', mail: 'a@x' }, { id: '2', city: 'Rabat', mail: 'b@x' }, { id: '3', city: 'Fes', mail: 'b@x' }];
async function filled(db: string) {
  const first = storage(db, [{ name: 'people' }, { name: 'untouched' }]);
  for (const each of people) await first.data.put('people', each);
  await first.data.put('untouched', { id: 'u', kept: true });
  await first.files.save('docs', 'a.txt', new Blob(['words'], { type: 'text/plain' }));
  return first;
}
async function intact(it: ClientStorage) {
  expect(await it.data.getAll('people')).toEqual(people);
  expect(await (await it.files.get('docs', 'a.txt'))!.text()).toBe('words');
}
const byCity = { name: 'people', indexes: [{ name: 'city', keyPath: 'city' }] };
const inFes = (it: ClientStorage) => it.data.query('people', { index: 'city', range: { eq: 'Fes' } } as any).then((all: any[]) => all.map((each) => each.id));

test('a store that holds records gains an index declared later', async () => {
  const db = name();
  await (await filled(db)).close();
  const next = storage(db, [byCity]);
  expect(await inFes(next)).toEqual(['1', '3']);
  await intact(next);
  await next.close();
  // the store this version no longer declares is still there
  expect(await storage(db, [{ name: 'untouched' }]).data.get<any>('untouched', 'u')).toEqual({ id: 'u', kept: true });
});

test('two connections upgrade in turn, and each goes on', async () => {
  const db = name();
  const old = await filled(db);
  const city = storage(db, [byCity]);
  expect(await inFes(city)).toEqual(['1', '3']);
  // its connection stepped aside, so it opens another
  await intact(old);
  const mail = storage(db, [{ name: 'people', indexes: [{ name: 'mail', keyPath: 'mail' }] }]);
  expect(await mail.data.query('people', { index: 'mail', range: { eq: 'a@x' } } as any)).toHaveLength(1);
  expect(await inFes(city)).toEqual(['1', '3']);
  await intact(old);

  // both at once, on a new database
  const both = name();
  const [a, b] = [storage(both, [byCity]), storage(both, [{ name: 'people', indexes: [{ name: 'mail', keyPath: 'mail' }] }, { name: 'more' }])];
  await Promise.all([a.data.put('people', people[0]), b.data.put('people', people[1]), b.data.put('more', { id: 'm' })]);
  expect(await inFes(a)).toEqual(['1']);
  expect(await b.data.getAll('people')).toHaveLength(2);
});

test('an upgrade blocked by another tab is said, and a later request goes on', async () => {
  const db = name();
  await (await filled(db)).close();
  const other = await stubborn(db);
  const next = storage(db, [byCity]);
  expect((await failure(() => next.data.getAll('people'))).name).toBe('BlockedError');
  expect((await failure(() => next.data.getAll('people'))).name).toBe('BlockedError');
  other.close();
  expect(await inFes(next)).toEqual(['1', '3']);
  await intact(next);
}, 20_000);

test('a unique index that the records do not allow is refused, with every record kept', async () => {
  const db = name();
  await (await filled(db)).close();
  const next = storage(db, [{ name: 'people', indexes: [{ name: 'mail', keyPath: 'mail', unique: true }] }]);
  const refused = await failure(() => next.data.getAll('people'));
  expect(refused.message).toContain('"mail"');
  expect(refused.message).toContain('"people"');
  const before = storage(db, [{ name: 'people' }]);
  await intact(before);
  // once the records allow it, the same storage goes on
  await before.data.delete('people', '3');
  expect(await next.data.getAll('people')).toEqual(people.slice(0, 2));
});

test('an index or a store declared otherwise than it is is named, not replaced', async () => {
  const db = name();
  await (await filled(db)).close();
  await storage(db, [byCity]).data.getAll('people');
  const index = await failure(() => storage(db, [{ name: 'people', indexes: [{ name: 'city', keyPath: 'town' }] }]).data.getAll('people'));
  expect(index.message).toContain('"city"');
  const store = await failure(() => storage(db, [{ name: 'people', keyPath: 'mail' }]).data.getAll('people'));
  expect(store.message).toContain('"people"');
  const now = storage(db, [byCity]);
  expect(await inFes(now)).toEqual(['1', '3']);
  await intact(now);
});

test('a failed open is not kept, and closing an old connection leaves the new one', async () => {
  const db = name();
  const it = await filled(db);
  const real = indexedDB.open;
  await it.close();
  (indexedDB as any).open = () => { throw new Error('no disk'); };
  try {
    expect((await failure(() => it.data.getAll('people'))).message).toBe('no disk');
  } finally {
    (indexedDB as any).open = real;
  }
  await intact(it);
  await it.close();
  await Promise.all([intact(it), it.close()].map((each) => each.catch(() => {})));
  await intact(it);
});
