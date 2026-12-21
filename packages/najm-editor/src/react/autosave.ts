import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export type SaveStatus = 'saved' | 'dirty' | 'saving' | 'failed';
export interface Autosave<T = unknown> {
  /** `saved`: everything is; `failed`: the last try was refused or lost, and the edits are still here. */
  status: SaveStatus;
  /** Something is not saved yet: to say before the page is left. */
  dirty: boolean;
  /** What the last try failed with. */
  error: unknown;
  /** Saves now what is not saved: a failed save again, or before leaving. True once everything is saved. */
  flush: () => Promise<boolean>;
  /**
   * The document as it was last written on this page, when the value given on
   * opening it again is not it: an older copy from the server, read before
   * this page's saves arrived. Show it in place of that copy. It is saved, or
   * still being saved, all the same; once the value given is something else,
   * that is what is saved.
   */
  draft: T | undefined;
}
export interface AutosaveOptions {
  /** How long the writing stops before a save. */
  delay?: number;
  /** How long writing that goes on waits for a save at most. */
  maxWait?: number;
  /** False: nothing is saved by itself, and an edit is `dirty` until `flush`. What was shown when it turns false is sent first. */
  enabled?: boolean;
  /**
   * Which document it is. When it changes, the hook is about another one: what
   * the last one had not saved is sent with that one's own `save`, never with the
   * next one's. Give it whenever the same component goes from one document to
   * another, or is drawn anew for each: a document left with something unsaved
   * or on its way is taken up again where it was, its failures included.
   */
  key?: unknown;
}

/** One document's saving: its value, what of it is saved, and its own `save`. */
type Session<T> = {
  key: unknown; value: T; saved: T; save: (value: T) => Promise<unknown>;
  enabled: boolean; delay: number; maxWait: number;
  /** When the oldest edit not sent yet was made. */
  since: number;
  /** Until nothing is left: what is written meanwhile is sent too, while saving by itself is on. */
  all: boolean;
  /** The hook showing this document now, told of its saving; none once it is left. */
  owner: ((status: SaveStatus, error: unknown) => void) | null;
  status: SaveStatus; error: unknown;
  /** What the host gave when it took this document up again: what it opened, not an edit. */
  opened: { value: T } | null;
  /**
   * What was shown when the document was left, saving turned off or `flush` was called: sent even
   * while saving by itself is off, and nothing written after it, which waits for the next `flush`.
   */
  owed: { value: T; stamp: number } | null;
  running: Promise<boolean> | null; timer: ReturnType<typeof setTimeout> | undefined;
  /** When its value was given: a save of an older one is not sent after a newer one. */
  stamp: number;
};

type Lane = { tail: Promise<void> };
/**
 * The one thing kept outside a hook, on purpose: a document's saving, by its
 * `key`, shared by every hook given that key, one drawn anew for it included.
 * It holds only keys, values on their way and promises, and only in a browser:
 * it is filled by effects, which never run on a server.
 */
const byKey = {
  /** Each document with something unsaved, on its way, or shown: one at a time. */
  sessions: new Map<unknown, Session<unknown>>(),
  /** The saves of one document, one after the other. */
  lanes: new Map<unknown, Lane>(),
  /** The newest value of each document sent, by when it was given: anything older that comes after is not sent. */
  newest: new Map<unknown, number>(),
  clock: 0,
};

function tell<T>(session: Session<T>, status: SaveStatus, error?: unknown) {
  session.status = status;
  session.error = error;
  session.owner?.(status, error);
}
/** A document no hook shows and nothing is left of to save is forgotten. */
function release<T>(session: Session<T>) {
  if (!session.owner && !session.running && session.value === session.saved && byKey.sessions.get(session.key) === (session as Session<unknown>)) byKey.sessions.delete(session.key);
}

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
 * after a newer one. With `key`, a document left with something unsaved, or
 * drawn anew, is taken up again as it was: the save on its way goes on, a
 * failure is said to the hook showing it now, and a value given on opening it
 * that is older than what was written here is not saved over it (see `draft`).
 * Another tab is ordered by the server only, as by a revision it checks.
 */
export function useAutosave<T>(value: T, save: (value: T) => Promise<unknown>, { delay = 500, maxWait = 3000, enabled = true, key }: AutosaveOptions = {}): Autosave<T> {
  const [shown, setShown] = useState<{ key: unknown; status: SaveStatus; error: unknown }>({ key, status: 'saved', error: undefined });
  const live = useRef(true);
  const start = (): Session<T> => ({ key, value, saved: value, save, enabled, delay, maxWait, since: 0, all: false, owner: null, status: 'saved', error: undefined, opened: null, owed: null, running: null, timer: undefined, stamp: ++byKey.clock });
  const current = useRef<Session<T> | null>(null);
  current.current ??= start();
  /** Without a `key`, the lane of this hook's own. */
  const own = useRef<{ lane: Lane; newest: number }>({ lane: { tail: Promise.resolve() }, newest: 0 });

  const engine = useMemo(() => {
    const plan = (session: Session<T>) => {
      tell(session, 'dirty');
      if (!session.owner || !session.enabled) return;
      session.since ||= Date.now();
      clearTimeout(session.timer);
      session.timer = setTimeout(() => void run(session, false), Math.max(0, Math.min(session.delay, session.since + session.maxWait - Date.now())));
    };
    /** `all`: until nothing is left to save; else one save, and what was written meanwhile waits for its own pause. */
    const run = (session: Session<T>, all: boolean): Promise<boolean> => {
      clearTimeout(session.timer);
      session.all ||= all;
      if (session.running) return session.running;
      const saving = async () => {
        for (;;) {
          // Saving by itself off: only what is owed, as it was shown when it turned off or `flush` was called.
          const held = !session.enabled;
          const next = held ? session.owed : { value: session.value, stamp: session.stamp };
          if (!next || next.value === session.saved) break;
          // The value and the save given in the same draw: one document's.
          const { value: sent, stamp } = next;
          const { save: send, key: name } = session;
          session.since = 0;
          tell(session, 'saving');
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
          // What was owed is sent, or something as new: nothing more is owed.
          if (session.owed && stamp >= session.owed.stamp) session.owed = null;
          if (!held && session.value !== sent && !session.all) { plan(session); return false; }
        }
        session.owed = null;
        // Saving by itself off, with edits made since: they wait for it, or for `flush`.
        if (session.value !== session.saved) { tell(session, 'dirty'); return false; }
        tell(session, 'saved');
        return true;
      };
      session.running = saving().finally(() => {
        session.running = null; session.all = false;
        release(session);
      });
      return session.running;
    };
    return { plan, run };
  }, []);
  const flush = useCallback(() => {
    const session = current.current!;
    // What is shown now: with saving by itself off, what is written after waits for the next `flush`.
    if (session.value !== session.saved) session.owed = { value: session.value, stamp: session.stamp };
    return engine.run(session, true);
  }, [engine]);

  useEffect(() => {
    live.current = true;
    return () => { live.current = false; };
  }, []);
  // The document of this draw: another one starts saved, from this draw's value, unless it was
  // left (or drawn anew) with something unsaved or on its way: then it goes on as it was, and the
  // value given now is what was opened, not an edit.
  useEffect(() => {
    let session = current.current!;
    if (!Object.is(session.key, key)) session = start();
    if (key !== undefined) {
      const kept = byKey.sessions.get(key) as Session<T> | undefined;
      // Shown by another hook at the same time: each its own, ordered by the lane.
      if (kept && kept !== session && !kept.owner) {
        kept.opened = kept.value === value ? null : { value };
        session = kept;
      } else if (!kept) byKey.sessions.set(key, session as Session<unknown>);
    }
    current.current = session;
    const owner = (status: SaveStatus, error: unknown) => {
      if (live.current) setShown((was) => (Object.is(was.key, session.key) && was.status === status && was.error === error ? was : { key: session.key, status, error }));
    };
    session.owner = owner;
    owner(session.status, session.error);
    return () => {
      if (session.owner === owner) session.owner = null;
      clearTimeout(session.timer);
      release(session);
    };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Left with something unsaved: for another document, with saving turned off, or gone. It is sent
  // all the same, with its own `save`: every cleanup runs before the next draw's values are taken.
  useEffect(() => {
    // After the switch above: the session of this draw's document.
    const session = current.current!;
    // A save on its way counts too: what is shown now may be back to what was saved before it, by an undo.
    return () => {
      if (!session.enabled || (!session.running && session.value === session.saved)) return;
      session.owed = { value: session.value, stamp: session.stamp };
      void engine.run(session, true);
    };
  }, [key, enabled, engine]);
  // What this draw gives, kept for the next save.
  useEffect(() => { Object.assign(current.current!, { save, delay, maxWait, enabled }); });
  useEffect(() => {
    const session = current.current!;
    // The value it was opened with again: what was written here stays what is saved.
    if (session.opened) {
      if (session.opened.value === value) return;
      session.opened = null;
    }
    if (session.value !== value) session.stamp = ++byKey.clock;
    session.value = value;
    if (!enabled) {
      // Nothing is saved by itself, and what is not saved is said: the page may not be left without it.
      clearTimeout(session.timer);
      if (!session.running) tell(session, value === session.saved ? 'saved' : 'dirty');
      return;
    }
    if (session.running) return;
    if (value !== session.saved) { engine.plan(session); return; }
    // Undone back to what is saved.
    clearTimeout(session.timer);
    session.since = 0;
    tell(session, 'saved');
  }, [value, enabled, key, engine]);

  const session = current.current;
  const ours = Object.is(session.key, key);
  const same = ours && Object.is(shown.key, key);
  const was = same ? shown : { status: 'saved' as const, error: undefined };
  const opened = ours && session.opened !== null && session.opened.value === value;
  // A new document is saved as it comes; an edit just given is not, before anything else has run.
  const status: SaveStatus = was.status === 'saved' && ours && !opened && value !== session.saved ? 'dirty' : was.status;
  const { error } = was;
  const draft = opened ? session.value : undefined;
  return useMemo(() => ({ status, error, dirty: status !== 'saved', flush, draft }), [status, error, flush, draft]);
}
