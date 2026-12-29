// Studio reaches every page of a listing, and never calls an ordinary link one that expires.
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { ExplorerView } from '../../src/studio/features/explorer/components/ExplorerView';
import { PresignModal } from '../../src/studio/features/presign/components/PresignModal';
import { SharedLinksView } from '../../src/studio/features/shared';
import { StorageStudioProvider } from '../../src/studio/providers';
import { addSharedLink, clearSharedLinks, getSharedLinks } from '../../src/studio/lib/sharedLinks';

type Answer = { status?: number; body: any };
(globalThis as any).localStorage ??= window.localStorage;
const realFetch = globalThis.fetch;
let asked: Array<{ method: string; path: string; query: Record<string, string>; body: any }>;
let answers: Record<string, (query: Record<string, string>) => Answer | Promise<Answer>>;

beforeEach(() => {
  asked = [];
  answers = {};
  clearSharedLinks();
  globalThis.fetch = (async (input: any, init: any = {}) => {
    const url = new URL(String(input));
    const query = Object.fromEntries(url.searchParams);
    asked.push({ method: init.method ?? 'GET', path: url.pathname, query, body: init.body ? JSON.parse(init.body) : undefined });
    const { status = 200, body } = (await answers[url.pathname]?.(query)) ?? { body: [] };
    return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
  }) as any;
});
afterEach(() => { globalThis.fetch = realFetch; });

const file = (filePath: string, tags: string[] = []) => ({
  namespace: 'docs', filePath, mimeType: 'text/plain', size: 1, category: 'document', createdAt: '2026-01-01', updatedAt: '2026-01-01', tags, url: `/api/docs/files/serve/${filePath}`,
});
const can = (presign: boolean) => () => ({ body: { tags: true, presign, trash: true, buckets: true } });
const wrap = (children: React.ReactNode) => (
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
    <StorageStudioProvider apiBase="http://studio.test" storageApiBase="http://studio.test/api">{children}</StorageStudioProvider>
  </SWRConfig>
);
const explorer = (prefix = '') => <ExplorerView bucket="docs" view="grid" onViewChange={() => {}} prefix={prefix} onPrefixChange={() => {}} />;
const shown = (text: string) => !!screen.queryByText(text);
const reads = (path: string) => asked.filter((each) => each.path === path).map((each) => each.query.cursor ?? 'first');

describe('pages', () => {
  const pages = (query: Record<string, string>): Answer => ({
    body: query.prefix ? { files: [file(`${query.prefix}z.txt`)], folders: [], nextCursor: 'other' }
      : query.cursor === 'two' ? { files: [file('b.txt'), file('c.txt')], folders: ['m/'], nextCursor: 'three' }
        : query.cursor === 'three' ? { files: [file('d.txt')], folders: [], nextCursor: null }
          : { files: [file('a.txt', ['red']), file('b.txt')], folders: ['aa/'], nextCursor: 'two' },
  });

  test('every page can be loaded, and nothing is shown twice', async () => {
    answers['/capabilities'] = can(false);
    answers['/docs/files'] = pages;
    render(wrap(explorer()));
    await screen.findByText('a.txt');
    expect(shown('The first 3 items are loaded. Sorting and selecting act on these.')).toBe(true);
    fireEvent.click(await screen.findByText('Load more'));
    await screen.findByText('c.txt');
    expect(screen.getAllByText('b.txt')).toHaveLength(1);
    expect(shown('The first 5 items are loaded. Sorting and selecting act on these.')).toBe(true);
    fireEvent.click(await screen.findByText('Load more'));
    await screen.findByText('d.txt');
    await waitFor(() => expect(shown('Load more')).toBe(false));
    expect([shown('a.txt'), shown('m'), shown('aa')]).toEqual([true, true, true]);
    expect(reads('/docs/files')).toEqual(['first', 'two', 'three']);
  });

  test('another folder begins at its first page', async () => {
    answers['/capabilities'] = can(false);
    answers['/docs/files'] = pages;
    const { rerender } = render(wrap(explorer()));
    fireEvent.click(await screen.findByText('Load more'));
    await screen.findByText('c.txt');
    asked = [];
    rerender(wrap(explorer('m/')));
    await screen.findByText('z.txt');
    await waitFor(() => expect(shown('c.txt')).toBe(false));
    expect(reads('/docs/files')).toEqual(['first']);
  });

  test('a page that fails keeps the others and can be asked for again', async () => {
    let fails = true;
    answers['/capabilities'] = can(false);
    answers['/docs/files'] = (query) => query.cursor && fails ? { status: 500, body: { message: 'no' } } : pages(query);
    render(wrap(explorer()));
    fireEvent.click(await screen.findByText('Load more'));
    await screen.findByText('The next items could not be loaded.');
    expect(shown('a.txt')).toBe(true);
    fails = false;
    fireEvent.click(screen.getByText('Try again'));
    await screen.findByText('c.txt');
  });

  test('the files of a tag go on too, and closing the tag shows the folder again', async () => {
    answers['/capabilities'] = can(false);
    answers['/docs/files'] = pages;
    answers['/docs/files-by-tag'] = (query) => ({ body: query.cursor ? { files: [file('t2.txt', ['red'])], folders: [], nextCursor: null } : { files: [file('t1.txt', ['red'])], folders: [], nextCursor: 'more' } });
    render(wrap(explorer()));
    fireEvent.click(await screen.findByText('red'));
    await screen.findByText('t1.txt');
    fireEvent.click(await screen.findByText('Load more'));
    await screen.findByText('t2.txt');
    expect(asked.filter((each) => each.path === '/docs/files-by-tag').map((each) => each.query)).toEqual([{ tag: 'red' }, { tag: 'red', cursor: 'more' }]);
    fireEvent.click(screen.getByLabelText('Clear tag filter'));
    await screen.findByText('b.txt');
  });
});

describe('links', () => {
  const modal = () => <PresignModal file={file('a b.txt')} onClose={() => {}} />;
  const menuOf = async (name: string) => { fireEvent.contextMenu(await screen.findByText(name)); };

  test('without expiring links the file\'s own address is offered, and not kept as one that expires', async () => {
    answers['/capabilities'] = can(false);
    answers['/docs/files'] = () => ({ body: { files: [file('a.txt')], folders: [], nextCursor: null } });
    render(wrap(explorer()));
    await menuOf('a.txt');
    expect(shown('Share')).toBe(false);
    fireEvent.click(await screen.findByText('Get link'));
    await screen.findByText('http://studio.test/api/docs/files/serve/a.txt');
    expect(!!screen.queryByText(/does not expire/)).toBe(true);
    expect([shown('Generate URL'), shown('TTL (seconds)')]).toEqual([false, false]);
    expect(getSharedLinks()).toEqual([]);
    expect(asked.some((each) => each.path.endsWith('/presign'))).toBe(false);
  });

  test('with them, the lifetime chosen is the one asked for and kept', async () => {
    answers['/capabilities'] = can(true);
    answers['/docs/files/presign'] = () => ({ body: { url: 'https://signed.test/a' } });
    render(wrap(modal()));
    fireEvent.change(await screen.findByRole('slider'), { target: { value: '600' } });
    fireEvent.click(screen.getByText('Generate URL'));
    await screen.findByText('https://signed.test/a');
    expect(asked.find((each) => each.path === '/docs/files/presign')!.body).toEqual({ path: 'a b.txt', method: 'GET', ttlSeconds: 600 });
    expect(getSharedLinks()).toMatchObject([{ url: 'https://signed.test/a', ttlSeconds: 600 }]);
  });

  test('before the storage said what it can do, no lifetime is offered', async () => {
    let answer!: (value: Answer) => void;
    answers['/capabilities'] = () => new Promise((resolve) => { answer = resolve; });
    render(wrap(modal()));
    await waitFor(() => expect(!!answer).toBe(true));
    expect([shown('Generate URL'), !!screen.queryByText(/does not expire/)]).toEqual([false, false]);
    await act(async () => { answer(can(true)()); });
    await screen.findByText('Generate URL');
  });

  test('the history says when a link expires, and that an ordinary one never does', async () => {
    // One link at a time: without a layout, the table shows one row.
    const history = async (presign: boolean, ttlSeconds: number, words: string) => {
      clearSharedLinks();
      addSharedLink({ id: '1', url: 'https://signed.test/a', namespace: 'docs', filePath: 'a.txt', createdAt: new Date(Date.now() - 120_000).toISOString(), ttlSeconds });
      answers['/capabilities'] = can(presign);
      const { unmount } = render(wrap(<SharedLinksView />));
      await screen.findByText(words);
      unmount();
    };
    await history(true, 720, 'in 10 min');
    await history(true, 60, 'Expired');
    await history(false, 720, 'Does not expire');
  });
});

test('opening a menu or a dialog does not draw the files again', async () => {
  answers['/capabilities'] = can(false);
  answers['/docs/files'] = () => ({ body: { files: [file('a.txt'), file('b.txt')], folders: [], nextCursor: null } });
  render(wrap(explorer()));
  const card = (await screen.findByLabelText('Select b.txt')) as any;
  // the same element, not one made anew
  const kept = () => screen.getByLabelText('Select b.txt') === card;
  fireEvent.contextMenu(screen.getByText('a.txt'));
  fireEvent.click(await screen.findByText('Get link'));
  await screen.findByText('Link to this file');
  expect(kept()).toBe(true);
  fireEvent.click(screen.getByLabelText('Close'));
  fireEvent.click(screen.getByLabelText('Select a.txt'));
  await screen.findByRole('button', { name: /^Delete$/ });
  expect(kept()).toBe(true);
});
