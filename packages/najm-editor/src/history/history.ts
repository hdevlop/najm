import type { EditorDocument } from '../document/model';

/** Where a document is being written: offsets in the text of a block (`textOf`). */
export type TextSelection = { blockId: string; start: number; end: number };
/** A document and the selection that goes with it. What did not change is shared between steps, pictures included. */
export type HistoryStep = { document: EditorDocument; selection: TextSelection | null };

export interface DocumentHistory {
  past: readonly HistoryStep[];
  future: readonly HistoryStep[];
  /** The writing still going on: what is typed next, soon and at the same place, is undone with it. */
  open?: { name: string; at: number; selection: TextSelection | null };
}
export const EMPTY_HISTORY: DocumentHistory = { past: [], future: [] };

export const sameSelection = (a: TextSelection | null, b: TextSelection | null) => a === b || Boolean(a && b && a.blockId === b.blockId && a.start === b.start && a.end === b.end);

/**
 * A change made from `before`. `typing` names writing that may go on; `at`, in
 * milliseconds, is when. `after`: the selection it leaves.
 */
export function recordStep(history: DocumentHistory, before: HistoryStep, { typing, at, after, most, within }: {
  typing?: string; at: number; after: TextSelection | null; most: number; within: number;
}): DocumentHistory {
  const { open } = history;
  const goesOn = typing !== undefined && open?.name === typing && at - open.at <= within && sameSelection(open.selection, before.selection);
  const past = goesOn && history.past.length ? history.past : [...history.past, before].slice(-most);
  return { past, future: [], ...(typing === undefined ? {} : { open: { name: typing, at, selection: after } }) };
}

/** The step to go back to, and the history once there; null at the start. */
export function undoStep({ past, future }: DocumentHistory, now: HistoryStep): { history: DocumentHistory; step: HistoryStep } | null {
  const step = past.at(-1);
  return step ? { step, history: { past: past.slice(0, -1), future: [now, ...future] } } : null;
}
export function redoStep({ past, future }: DocumentHistory, now: HistoryStep): { history: DocumentHistory; step: HistoryStep } | null {
  const [step, ...rest] = future;
  return step ? { step, history: { past: [...past, now], future: rest } } : null;
}
