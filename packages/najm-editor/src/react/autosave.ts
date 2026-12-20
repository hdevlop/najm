import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed';
export interface Autosave {
  /** `saved`: everything is; `failed`: the last try was refused or lost, and the edits are still here. */
  status: SaveStatus;
  /** Something is not saved yet: to say before the page is left. */
  dirty: boolean;
  /** What the last try failed with. */
  error: unknown;
  /** Saves now what is not saved: a failed save again, or before leaving. True once everything is saved. */
  flush: () => Promise<boolean>;
}

/**
 * Saves a document as it is written: once the writing stops for `delay`, and
 * every `maxWait` at the latest while it goes on. One save at a time, always
 * of the newest document: an answer that comes late says its own document is
 * saved, never what was written since. A failed save keeps the edits and waits
 * for the next one, or for `flush`.
 *
 * `save` gives the document to the server and fails when it is not kept. What
 * the first value is, is taken as saved.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, { delay = 500, maxWait = 3000, enabled = true }: { delay?: number; maxWait?: number; enabled?: boolean } = {}): Autosave {
  const [shown, setShown] = useState<{ status: SaveStatus; error: unknown }>({ status: 'saved', error: undefined });
  const now = useRef({
    value, save, delay, maxWait, saved: value, mounted: true, all: false,
    /** When the oldest edit not sent yet was made. */
    since: 0,
    running: null as Promise<boolean> | null, timer: undefined as ReturnType<typeof setTimeout> | undefined,
    run: (_all: boolean): Promise<boolean> => Promise.resolve(true),
  });
  Object.assign(now.current, { save, delay, maxWait });
  const tell = useCallback((status: SaveStatus, error?: unknown) => { if (now.current.mounted) setShown((was) => (was.status === status && was.error === error ? was : { status, error })); }, []);

  const plan = useCallback(() => {
    const state = now.current;
    state.since ||= Date.now();
    tell('dirty');
    clearTimeout(state.timer);
    state.timer = setTimeout(() => void state.run(false), Math.max(0, Math.min(state.delay, state.since + state.maxWait - Date.now())));
  }, [tell]);
  /** `all`: until nothing is left to save; else one save, and what was written meanwhile waits for its own pause. */
  now.current.run = (all) => {
    const state = now.current;
    clearTimeout(state.timer);
    state.all ||= all;
    if (state.running) return state.running;
    const saving = async () => {
      while (state.value !== state.saved) {
        const sent = state.value;
        state.since = 0;
        tell('saving');
        try { await state.save(sent); } catch (error) { tell('failed', error); return false; }
        state.saved = sent;
        if (state.value !== sent && !state.all) { plan(); return false; }
      }
      tell('saved');
      return true;
    };
    state.running = saving().finally(() => { state.running = null; state.all = false; });
    return state.running;
  };
  const flush = useCallback(() => now.current.run(true), []);

  useEffect(() => {
    const state = now.current;
    state.value = value;
    if (state.running || !enabled) return;
    if (value !== state.saved) { plan(); return; }
    // Undone back to what is saved.
    clearTimeout(state.timer);
    state.since = 0;
    tell('saved');
  }, [value, enabled, plan, tell]);

  // Gone with something unsaved: it is sent all the same.
  useEffect(() => {
    const state = now.current;
    state.mounted = true;
    return () => { state.mounted = false; if (enabled) void flush(); };
  }, [flush, enabled]);

  const { error } = shown;
  // An edit just given is not saved, before anything else has run.
  const status = shown.status === 'saved' && enabled && value !== now.current.saved ? 'dirty' : shown.status;
  return useMemo(() => ({ status, error, dirty: status !== 'saved', flush }), [status, error, flush]);
}
