import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { toast } from 'sonner';
import { getKeepBothPath, getPasteTarget, useExplorerClipboard } from '../../src/studio/features/explorer/hooks/useExplorerClipboard';
import { useExplorerDialogs } from '../../src/studio/features/explorer/hooks/useExplorerDialogs';
import { ExplorerView } from '../../src/studio/features/explorer/components/ExplorerView';
import { TrashView } from '../../src/studio/features/trash/components/TrashView';
import { StorageStudioProvider } from '../../src/studio/providers';

/** Moves that are refused, by source path. */
function fakeMutations(refused: Record<string, string> = {}) {
  const calls: any[] = [];
  const run = (kind: string) => async (from: string, to: string, options?: any) => {
    calls.push([kind, from, to, ...(options ? [options.overwrite] : [])]);
    if (refused[from]) throw new Error(refused[from]);
  };
  return {
    calls,
    move: run('move'),
    copy: run('copy'),
    refresh: () => { calls.push(['refresh']); },
    deleteMany: async (paths: string[], permanent?: boolean) => {
      calls.push(['delete', paths, !!permanent]);
      const failed = paths.filter((path) => refused[path]);
      return { deleted: paths.filter((path) => !refused[path]), failed, errors: failed.map((path) => ({ path, message: refused[path] })) };
    },
  };
}

const strict = { wrapper: ({ children }: any) => <React.StrictMode>{children}</React.StrictMode> };

function dialogs(mutations: any, permanentDelete = false) {
  const selections: string[][] = [];
  const onSelectionChange = (paths: string[]) => { selections.push(paths); };
  const hook = renderHook((props: { permanentDelete: boolean }) =>
    useExplorerDialogs({ prefix: 'docs/', mutations, onSelectionChange, ...props }), { ...strict, initialProps: { permanentDelete } });
  return { ...hook, selections };
}

describe('explorer dialogs', () => {
  test('a rename asks the server once, and a refusal stays in the dialog', async () => {
    const mutations = fakeMutations({ 'docs/taken/': 'already exists' });
    const { result } = dialogs(mutations);
    act(() => result.current.rename.open('docs/a.txt'));
    act(() => result.current.rename.change({ value: 'b.txt' }));
    await act(() => result.current.rename.submit());
    expect(mutations.calls).toEqual([['move', 'docs/a.txt', 'docs/b.txt'], ['refresh']]);
    expect(result.current.rename.state).toBeNull();

    act(() => result.current.rename.open('docs/taken/'));
    expect(result.current.rename.state!.value).toBe('taken');
    act(() => result.current.rename.change({ value: 'other' }));
    await act(() => result.current.rename.submit());
    expect(mutations.calls.at(-1)).toEqual(['move', 'docs/taken/', 'docs/other/']);
    expect(result.current.rename.state).toMatchObject({ busy: false, error: 'already exists' });
  });

  test('a move keeps folder names, and what was refused stays selected with its reason', async () => {
    const mutations = fakeMutations({ 'docs/b.txt': 'already exists' });
    const { result, selections } = dialogs(mutations);
    act(() => result.current.move.open(['docs/a.txt', 'docs/b.txt', 'docs/photos/']));
    act(() => result.current.move.change({ dest: '/archive' }));
    await act(() => result.current.move.submit());
    expect(mutations.calls).toEqual([
      ['move', 'docs/a.txt', 'archive/a.txt'],
      ['move', 'docs/b.txt', 'archive/b.txt'],
      ['move', 'docs/photos/', 'archive/photos/'],
      ['refresh'],
    ]);
    expect(selections).toEqual([['docs/b.txt']]);
    expect(result.current.move.state).toMatchObject({
      paths: ['docs/b.txt'], reasons: { 'docs/b.txt': 'already exists' }, busy: false, error: '1 of 3 items could not be moved.',
    });
  });

  test('a partial deletion stays open with the files that are left', async () => {
    const mutations = fakeMutations({ 'docs/b.txt': 'in use' });
    const { result, selections } = dialogs(mutations);
    act(() => result.current.delete.open(['docs/a.txt', 'docs/b.txt']));
    await act(() => result.current.delete.submit());
    expect(mutations.calls).toEqual([['delete', ['docs/a.txt', 'docs/b.txt'], false]]);
    expect(selections).toEqual([['docs/b.txt']]);
    expect(result.current.delete.state).toMatchObject({ paths: ['docs/b.txt'], reasons: { 'docs/b.txt': 'in use' }, busy: false });
  });

  test('a dialog opened as a move to the Trash never becomes a permanent deletion', async () => {
    const mutations = fakeMutations();
    const { result, rerender } = dialogs(mutations);
    act(() => result.current.delete.open(['docs/a.txt']));
    rerender({ permanentDelete: true });
    await act(() => result.current.delete.submit());
    expect(mutations.calls).toEqual([['delete', ['docs/a.txt'], false]]);

    act(() => result.current.delete.open(['docs/b.txt']));
    expect(result.current.delete.state!.permanent).toBe(true);
    await act(() => result.current.delete.submit());
    expect(mutations.calls.at(-1)).toEqual(['delete', ['docs/b.txt'], true]);
  });
});

describe('explorer clipboard', () => {
  test('a folder keeps its name where it is pasted', () => {
    expect(getPasteTarget('docs/photos/', 'archive/')).toEqual({ name: 'photos', target: 'archive/photos/' });
    expect(getKeepBothPath('archive/photos.old/', new Set(['archive/photos.old - Copy/']))).toBe('archive/photos.old - Copy (2)/');
  });

  test('a paste that fails midway keeps only what was not moved, and shows the folder as it is', async () => {
    const error = spyOn(toast, 'error').mockImplementation((() => '') as any);
    const mutations = fakeMutations({ 'b.txt': 'already exists' });
    const { result } = renderHook(() => useExplorerClipboard(mutations as any, 'to/', []), strict);
    act(() => result.current.cut(['a.txt', 'b.txt', 'c.txt']));
    await act(() => result.current.paste());
    expect(mutations.calls).toEqual([['move', 'a.txt', 'to/a.txt', false], ['move', 'b.txt', 'to/b.txt', false], ['refresh']]);
    expect(result.current.clipboard).toEqual({ mode: 'cut', paths: ['b.txt', 'c.txt'] });
    expect(error).toHaveBeenCalledWith('already exists');
    error.mockRestore();
  });

  test('cancelling a conflict keeps the rest; replacing says so to the server', async () => {
    const mutations = fakeMutations();
    const { result } = renderHook(() => useExplorerClipboard(mutations as any, 'to/', ['to/b.txt']), strict);
    act(() => result.current.cut(['a.txt', 'b.txt']));
    let pasting!: Promise<void>;
    act(() => { pasting = result.current.paste(); });
    await waitFor(() => expect(result.current.conflict?.target).toBe('to/b.txt'));
    await act(async () => { result.current.resolveConflict('cancel'); await pasting; });
    expect(result.current.clipboard).toEqual({ mode: 'cut', paths: ['b.txt'] });
    expect(mutations.calls.at(-1)).toEqual(['refresh']);

    act(() => { pasting = result.current.paste(); });
    await waitFor(() => expect(result.current.conflict).not.toBeNull());
    await act(async () => { result.current.resolveConflict('replace'); await pasting; });
    expect(mutations.calls.slice(-2)).toEqual([['move', 'b.txt', 'to/b.txt', true], ['refresh']]);
    expect(result.current.clipboard).toBeNull();
  });
});

describe('screens', () => {
  const realFetch = globalThis.fetch;
  const file = { namespace: 'docs', filePath: 'a.txt', mimeType: 'text/plain', size: 1, category: 'doc', createdAt: '2026-01-01', updatedAt: '2026-01-01', deletedAt: '2026-01-02' };
  let requests: Array<{ method: string; path: string; body: any }>;
  let answers: Record<string, () => { status?: number; body: any } | Promise<{ status?: number; body: any }>>;

  beforeEach(() => {
    requests = [];
    answers = {};
    globalThis.fetch = (async (url: any, init: any = {}) => {
      const path = String(url).replace('http://studio.test', '').split('?')[0];
      requests.push({ method: init.method ?? 'GET', path, body: init.body ? JSON.parse(init.body) : undefined });
      const { status = 200, body } = (await answers[path]?.()) ?? { body: [] };
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    }) as any;
  });
  afterEach(() => { globalThis.fetch = realFetch; });

  const posted = (path: string) => requests.filter((each) => each.path === path).map((each) => each.body);
  const capabilities = (trash: boolean) => () => ({ body: { tags: false, presign: false, trash, buckets: true } });
  const show = (screenToShow: React.ReactNode) => render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <StorageStudioProvider apiBase="http://studio.test" storageApiBase="http://studio.test">{screenToShow}</StorageStudioProvider>
    </SWRConfig>,
  );

  test('the Trash removes its own copy, and a refusal is shown with the dialog still open', async () => {
    const error = spyOn(toast, 'error').mockImplementation((() => '') as any);
    answers['/capabilities'] = capabilities(true);
    answers['/trash'] = () => ({ body: [file] });
    answers['/trash/restore'] = () => ({ status: 409, body: { message: '"a.txt" already exists' } });
    answers['/trash/purge'] = () => ({ status: 409, body: { message: 'refused' } });
    show(<TrashView />);

    fireEvent.click(await screen.findByText('Restore'));
    await waitFor(() => expect(error).toHaveBeenCalledWith('"a.txt" already exists'));
    fireEvent.click(await screen.findByLabelText('Delete forever'));
    fireEvent.click(await screen.findByText('Yes, delete'));
    await waitFor(() => expect(error).toHaveBeenCalledWith('refused'));
    expect(!!screen.queryByText('Delete file permanently?')).toBe(true);

    answers['/trash/purge'] = () => ({ body: { purged: true } });
    fireEvent.click(await screen.findByText('Yes, delete'));
    await waitFor(() => expect(!!screen.queryByText('Delete file permanently?')).toBe(false));
    expect(posted('/trash/purge')).toEqual([{ namespace: 'docs', path: 'a.txt' }, { namespace: 'docs', path: 'a.txt' }]);
    expect(requests.some((each) => each.method === 'DELETE')).toBe(false);
    error.mockRestore();
  });

  const explorer = () => show(<ExplorerView bucket="docs" view="grid" onViewChange={() => {}} prefix="" onPrefixChange={() => {}} />);
  const objects = () => ({ body: { files: [file], folders: [] } });
  const deleteSelected = async () => {
    fireEvent.click(await screen.findByLabelText('Select a.txt'));
    fireEvent.click(await screen.findByRole('button', { name: /^Delete$/ }));
  };

  test('without a Trash, deleting says it is permanent and no Trash is offered', async () => {
    answers['/capabilities'] = capabilities(false);
    answers['/docs/files'] = objects;
    answers['/docs/files/batch-delete'] = () => ({ body: { deleted: ['a.txt'], failed: [], errors: [] } });
    explorer();
    await deleteSelected();
    fireEvent.click(await screen.findByText('Delete permanently'));
    await waitFor(() => expect(posted('/docs/files/batch-delete')).toEqual([{ paths: ['a.txt'], hard: true }]));
    expect(!!screen.queryByLabelText('Open trash')).toBe(false);
  });

  test('before the server said whether it has a Trash, nothing permanent is asked for', async () => {
    let answer!: (value: any) => void;
    answers['/capabilities'] = () => new Promise((resolve) => { answer = resolve; });
    answers['/docs/files'] = objects;
    answers['/docs/files/batch-delete'] = () => ({ body: { deleted: [], failed: ['a.txt'], errors: [{ path: 'a.txt', message: 'in use' }] } });
    explorer();
    await deleteSelected();
    await act(async () => { answer(capabilities(false)()); });
    expect(!!screen.queryByText('Delete permanently')).toBe(false);
    const buttons = await screen.findAllByRole('button', { name: /^Delete$/ });
    fireEvent.click(buttons.at(-1)!);
    await screen.findByText('in use');
    expect(posted('/docs/files/batch-delete')).toEqual([{ paths: ['a.txt'] }]);
  });
});
