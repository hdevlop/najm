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
  /** When its value was given: a save of an older one is not sent after a newer one. */
  stamp: number;
};

type Lane = { tail: Promise<void> };
/**
 * The one thing kept outside a hook, on purpose: a document's saves are put in
 * order between every hook given its `key`, one remounted for it included. It
 * holds only keys and promises, and only in a browser: effects never run on a
 * server.
 */
const byKey = {
  /** The saves of one document, one after the other. */
  lanes: new Map<unknown, Lane>(),
  /** The newest value of each document sent, by when it was given: anything older that comes after is not sent. */
  newest: new Map<unknown, number>(),
  clock: 0,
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
 * The saves of one document go one after the other, and never an older value
 * after a newer one: one left with a save on its way and come back to goes on
 * with that save, and with `key` the same holds between every hook on the page,
 * one remounted for each document included. Another tab is ordered by the
 * server only, as by a revision it checks.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, { delay = 500, maxWait = 3000, enabled = true, key }: AutosaveOptions = {}): Autosave {
  const [shown, setShown] = useState<{ key: unknown; status: SaveStatus; error: unknown }>({ key, status: 'saved', error: undefined });
  const live = useRef(true);
  const start = (): Session<T> => ({ key, value, saved: value, save, enabled, delay, maxWait, since: 0, all: false, asked: false, gone: false, running: null, timer: undefined, stamp: ++byKey.clock });
  const current = useRef<Session<T> | null>(null);
  current.current ??= start();
  /** Without a `key`, the lane of this hook's own. */
  const own = useRef<{ lane: Lane; newest: number }>({ lane: { tail: Promise.resolve() }, newest: 0 });
  /** Documents left with something on its way, by key: come back to, they go on with it. */
  const parked = useRef(new Map<unknown, Session<T>>());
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
          const { key: name, stamp } = session;
          const keyed = name !== undefined;
          const lane = keyed ? byKey.lanes.get(name) ?? { tail: Promise.resolve() } : own.current.lane;
          const sending = lane.tail.then(() => {
            // A newer value of the same document went first: this one is behind it, not sent.
            if (stamp < (keyed ? byKey.newest.get(name) ?? 0 : own.current.newest)) return;
            if (keyed) byKey.newest.set(name, stamp); else own.current.newest = stamp;
            return send(sent);
          });
          const after = lane.tail = sending.then(() => {}, () => {});
          if (keyed) byKey.lanes.set(name, lane);
          try { await sending; } catch (error) { tell(session, 'failed', error); return false; } finally {
            if (keyed && lane.tail === after) byKey.lanes.delete(name);
          }
          session.saved = sent;
          if (session.value !== sent && (!session.all || (!session.enabled && !session.asked))) { plan(session); return false; }
        }
        tell(session, 'saved');
        return true;
      };
      session.running = saving().finally(() => {
        session.running = null; session.all = false; session.asked = false;
        if (session.gone && parked.current.get(session.key) === session && session.value === session.saved) parked.current.delete(session.key);
      });
      return session.running;
    };
    return { plan, run };
  }, [tell]);
  const flush = useCallback(() => engine.run(current.current!, true, true), [engine]);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  // Another document: it starts saved, from this draw's value, unless it was left with something on
  // its way: then it goes on with that, and nothing of it is sent twice or out of turn.
  useEffect(() => {
    const was = current.current!;
    if (Object.is(was.key, key)) return;
    was.gone = true;
    clearTimeout(was.timer);
    if (was.running || was.value !== was.saved) parked.current.set(was.key, was);
    const back = parked.current.get(key);
    if (back) { parked.current.delete(key); back.gone = false; current.current = back; }
    else current.current = start();
    tell(current.current, current.current.running ? 'saving' : current.current.value === current.current.saved ? 'saved' : 'dirty');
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
    if (session.value !== value) session.stamp = ++byKey.clock;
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
