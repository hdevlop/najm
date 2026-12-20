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
export interface AutosaveOptions {
  /** How long the writing stops before a save. */
  delay?: number;
  /** How long writing that goes on waits for a save at most. */
  maxWait?: number;
  /** False: nothing is saved by itself. What was left unsaved when it turns false is sent first. */
  enabled?: boolean;
  /**
   * Which document it is. When it changes, the hook is about another one: what
   * the last one had not saved is sent with that one's own `save`, never with the
   * next one's, and the new value is taken as saved. Give it whenever the same
   * component goes from one document to another.
   */
  key?: unknown;
}

/** One document's saving: its value, what of it is saved, and its own `save`. */
type Session<T> = {
  key: unknown; value: T; saved: T; save: (value: T) => Promise<unknown>;
  enabled: boolean; delay: number; maxWait: number;
  /** When the oldest edit not sent yet was made. */
  since: number;
  /** Until nothing is left (`all`), and also while saving by itself is off (`asked`). */
  all: boolean; asked: boolean;
  /** Another document is shown now: what this one has is saved, and nothing more comes to it. */
  gone: boolean;
  running: Promise<boolean> | null; timer: ReturnType<typeof setTimeout> | undefined;
};

/**
 * Saves a document as it is written: once the writing stops for `delay`, and
 * every `maxWait` at the latest while it goes on. One save at a time, always
 * of the newest document: an answer that comes late says its own document is
 * saved, never what was written since. A failed save keeps the edits and waits
 * for the next one, or for `flush`.
 *
 * `save` gives the document to the server and fails when it is not kept. What
 * the first value is, is taken as saved. An edit goes with the `save` given
 * with it, and with `key`, to its own document only.
 *
 * The saves of one document go one after the other, in the order they were
 * sent, even across a visit to another one: the last one sent is the last one
 * to arrive. That holds within this hook only. Another tab, or another
 * component saving the same document, is ordered by the server, as by a
 * revision it checks.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, { delay = 500, maxWait = 3000, enabled = true, key }: AutosaveOptions = {}): Autosave {
  const [shown, setShown] = useState<{ key: unknown; status: SaveStatus; error: unknown }>({ key, status: 'saved', error: undefined });
  const live = useRef(true);
  const start = (): Session<T> => ({ key, value, saved: value, save, enabled, delay, maxWait, since: 0, all: false, asked: false, gone: false, running: null, timer: undefined });
  const current = useRef<Session<T> | null>(null);
  current.current ??= start();
  /** By document: the save sent last, which the next one waits for, whichever session sent it. */
  const queue = useRef(new Map<unknown, Promise<void>>());
  const tell = useCallback((session: Session<T>, status: SaveStatus, error?: unknown) => {
    if (live.current && session === current.current) setShown((was) => (was.key === session.key && was.status === status && was.error === error ? was : { key: session.key, status, error }));
  }, []);

  const engine = useMemo(() => {
    const plan = (session: Session<T>) => {
      tell(session, 'dirty');
      if (session.gone || !session.enabled) return;
      session.since ||= Date.now();
      clearTimeout(session.timer);
      session.timer = setTimeout(() => void run(session, false, false), Math.max(0, Math.min(session.delay, session.since + session.maxWait - Date.now())));
    };
    /** `all`: until nothing is left to save; else one save, and what was written meanwhile waits for its own pause. */
    const run = (session: Session<T>, all: boolean, asked: boolean): Promise<boolean> => {
      clearTimeout(session.timer);
      session.all ||= all;
      session.asked ||= asked;
      if (session.running) return session.running;
      const saving = async () => {
        while (session.value !== session.saved) {
          // The value and the save given in the same draw: one document's.
          const { value: sent, save: send } = session;
          session.since = 0;
          tell(session, 'saving');
          const before = queue.current.get(session.key) ?? Promise.resolve();
          const sending = before.then(() => send(sent));
          const after = sending.then(() => {}, () => {});
          queue.current.set(session.key, after);
          try { await sending; } catch (error) { tell(session, 'failed', error); return false; } finally {
            if (queue.current.get(session.key) === after) queue.current.delete(session.key);
          }
          session.saved = sent;
          if (session.value !== sent && (!session.all || (!session.enabled && !session.asked))) { plan(session); return false; }
        }
        tell(session, 'saved');
        return true;
      };
      session.running = saving().finally(() => { session.running = null; session.all = false; session.asked = false; });
      return session.running;
    };
    return { plan, run };
  }, [tell]);
  const flush = useCallback(() => engine.run(current.current!, true, true), [engine]);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  // Another document: it starts saved, from this draw's value.
  useEffect(() => {
    const was = current.current!;
    if (Object.is(was.key, key)) return;
    was.gone = true;
    clearTimeout(was.timer);
    current.current = start();
    tell(current.current, 'saved');
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Left with something unsaved: for another document, with saving turned off, or gone. It is sent
  // all the same, with its own `save`: every cleanup runs before the next draw's values are taken.
  useEffect(() => {
    // After the switch above: the session of this draw's document.
    const session = current.current!;
    return () => { if (session.enabled && session.value !== session.saved) void engine.run(session, true, false); };
  }, [key, enabled, engine]);
  // What this draw gives, kept for the next save.
  useEffect(() => { Object.assign(current.current!, { save, delay, maxWait, enabled }); });
  useEffect(() => {
    const session = current.current!;
    session.value = value;
    if (!enabled) { clearTimeout(session.timer); return; }
    if (session.running) return;
    if (value !== session.saved) { engine.plan(session); return; }
    // Undone back to what is saved.
    clearTimeout(session.timer);
    session.since = 0;
    tell(session, 'saved');
  }, [value, enabled, key, engine, tell]);

  const session = current.current;
  const same = Object.is(session.key, key) && Object.is(shown.key, key);
  const was = same ? shown : { status: 'saved' as const, error: undefined };
  // A new document is saved as it comes; an edit just given is not, before anything else has run.
  const status: SaveStatus = was.status === 'saved' && enabled && Object.is(session.key, key) && value !== session.saved ? 'dirty' : was.status;
  const { error } = was;
  return useMemo(() => ({ status, error, dirty: status !== 'saved', flush }), [status, error, flush]);
}
