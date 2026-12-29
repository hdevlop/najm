import { useCallback, useState } from 'react';
import type { NewFolderState, RenameState, MoveState, DeleteState } from '../types';
import type { ExplorerMutations } from './useExplorerMutations';
import { baseName, pathInFolder } from '../../../lib/path';

const initialNewFolder: NewFolderState = { open: false, name: '', busy: false, error: null };

interface Options {
  prefix: string;
  mutations: ExplorerMutations;
  /** The storage has no Trash: deleting is for good. */
  permanentDelete: boolean;
  /** Called after a move or a delete with the items left where they were. */
  onSelectionChange: (paths: string[]) => void;
}

function notDone(left: number, total: number, done: string): string {
  return `${left} of ${total} item${total === 1 ? '' : 's'} could not be ${done}.`;
}

/**
 * Owns the four dialog states (new folder, rename, move, delete) and exposes
 * an `open` + `change` + `submit` + `close` triplet per dialog. Submit calls
 * the matching mutation and closes on success.
 */
export function useExplorerDialogs({ prefix, mutations, permanentDelete, onSelectionChange }: Options) {
  const [newFolder, setNewFolder] = useState<NewFolderState>(initialNewFolder);
  const [rename, setRename] = useState<RenameState | null>(null);
  const [move, setMove] = useState<MoveState | null>(null);
  const [del, setDel] = useState<DeleteState | null>(null);

  // ----- new folder -----
  const openNewFolder    = useCallback(() => setNewFolder({ open: true, name: '', busy: false, error: null }), []);
  const closeNewFolder   = useCallback(() => setNewFolder((s) => ({ ...s, open: false })), []);
  const changeNewFolder  = useCallback((patch: Partial<NewFolderState>) => setNewFolder((s) => ({ ...s, ...patch })), []);
  const submitNewFolder  = useCallback(async () => {
    const name = newFolder.name.trim();
    if (!name) return setNewFolder((s) => ({ ...s, error: 'Name is required.' }));
    if (name.includes('/') || name.includes('\\')) return setNewFolder((s) => ({ ...s, error: 'Name cannot contain slashes.' }));
    setNewFolder((s) => ({ ...s, busy: true, error: null }));
    try {
      await mutations.createFolder(`${prefix ?? ''}${name}`);
      setNewFolder(initialNewFolder);
    } catch (e: any) {
      setNewFolder((s) => ({ ...s, busy: false, error: e?.message ?? 'Failed to create folder' }));
    }
  }, [newFolder.name, prefix, mutations]);

  // ----- rename -----
  const openRename   = useCallback((path: string) => {
    setRename({ path, value: baseName(path), busy: false, error: null });
  }, []);
  const closeRename  = useCallback(() => setRename(null), []);
  const changeRename = useCallback((patch: Partial<RenameState>) => setRename((s) => (s ? { ...s, ...patch } : s)), []);
  const submitRename = useCallback(async () => {
    if (!rename || rename.busy) return;
    const newName = rename.value.trim();
    const oldName = baseName(rename.path);
    if (!newName) return setRename({ ...rename, error: 'Name is required.' });
    if (newName === oldName) return setRename(null);
    if (/[/\\]/.test(newName)) return setRename({ ...rename, error: 'Name cannot contain slashes.' });
    setRename({ ...rename, busy: true, error: null });
    try {
      const parent = rename.path.replace(/\/+$/, '').slice(0, -oldName.length);
      await mutations.move(rename.path, `${parent}${newName}${rename.path.endsWith('/') ? '/' : ''}`);
      mutations.refresh();
      setRename(null);
    } catch (e: any) {
      setRename((s) => (s ? { ...s, busy: false, error: e?.message ?? 'Rename failed' } : s));
    }
  }, [rename, mutations]);

  // ----- move -----
  const openMove   = useCallback((paths: string[]) => setMove({ paths, dest: prefix ?? '', busy: false, error: null }), [prefix]);
  const closeMove  = useCallback(() => setMove(null), []);
  const changeMove = useCallback((patch: Partial<MoveState>) => setMove((s) => (s ? { ...s, ...patch } : s)), []);
  const submitMove = useCallback(async () => {
    if (!move || move.busy) return;
    const dest = move.dest.trim().replace(/^\/+/, '');
    const folder = dest && !dest.endsWith('/') ? `${dest}/` : dest;
    setMove({ ...move, busy: true, error: null, reasons: undefined });
    const reasons: Record<string, string> = {};
    for (const src of move.paths) {
      try {
        await mutations.move(src, pathInFolder(folder, src));
      } catch (e: any) {
        reasons[src] = e?.message ?? 'Move failed';
      }
    }
    const left = Object.keys(reasons);
    mutations.refresh();
    onSelectionChange(left);
    setMove(left.length
      ? { ...move, paths: left, reasons, busy: false, error: notDone(left.length, move.paths.length, 'moved') }
      : null);
  }, [move, mutations, onSelectionChange]);

  // ----- delete -----
  const openDelete   = useCallback((paths: string[]) => {
    if (!paths.length) return;
    setDel({ paths, permanent: permanentDelete, busy: false, error: null });
  }, [permanentDelete]);
  const closeDelete  = useCallback(() => setDel(null), []);
  const submitDelete = useCallback(async () => {
    if (!del || del.busy) return;
    setDel({ ...del, busy: true, error: null, reasons: undefined });
    try {
      const { failed, errors } = await mutations.deleteMany(del.paths, del.permanent);
      onSelectionChange(failed);
      setDel(failed.length ? {
        ...del,
        paths: failed,
        reasons: Object.fromEntries(errors.map(({ path, message }) => [path, message])),
        busy: false,
        error: notDone(failed.length, del.paths.length, 'deleted'),
      } : null);
    } catch (e: any) {
      setDel((s) => (s ? { ...s, busy: false, error: e?.message ?? 'Delete failed' } : s));
    }
  }, [del, mutations, onSelectionChange]);

  return {
    newFolder: { state: newFolder, open: openNewFolder, close: closeNewFolder, change: changeNewFolder, submit: submitNewFolder },
    rename:    { state: rename,    open: openRename,    close: closeRename,    change: changeRename,    submit: submitRename },
    move:      { state: move,      open: openMove,      close: closeMove,      change: changeMove,      submit: submitMove },
    delete:    { state: del,       open: openDelete,    close: closeDelete,                              submit: submitDelete },
  };
}

export type ExplorerDialogs = ReturnType<typeof useExplorerDialogs>;
