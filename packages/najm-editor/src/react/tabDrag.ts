import { INDENT_MOST_PT, type CellParagraphLayout, type TabKind, type TabStop } from '../document/model';
import { MM_PT } from './indentDrag';

/** How far off the ruler, in CSS pixels, a stop is let go of to be taken away: a hand's tremble is not enough. */
export const OFF_RULER = 14;
/** How far a stop is pulled, in CSS pixels, before it moves: a press alone leaves it where it is. */
export const PULLED = 2;

/** The stop after `kind` in Word's selector, round to the first. */
export function nextKind(kind: TabKind, kinds: readonly TabKind[]): TabKind {
  return kinds[(kinds.indexOf(kind) + 1) % kinds.length];
}

/**
 * Where a stop stands, in points by twentieths, for a place `mm` from the
 * writing room's start, kept to `step`: from the start to the room's end, or
 * as far out as it was already, as in another's Word file.
 */
export function stopAt(mm: number, width: number, step = 1, was?: number): number {
  const old = was === undefined ? 0 : was * MM_PT;
  const kept = Math.min(Math.max(width, old), Math.max(Math.min(0, old), Math.round(mm / step) * step));
  return Math.min(INDENT_MOST_PT, Math.max(-INDENT_MOST_PT, Math.round((kept / MM_PT) * 20) / 20));
}

const same = (one: TabStop, other: TabStop) => one.at === other.at && one.kind === other.kind && one.leader === other.leader;
export const sameStop = same;

/** A stop on the ruler; `partly`: only some of the paragraphs selected have it, and it is drawn faint, as in Word. */
export type RulerStop = TabStop & { partly?: true };

/** The stops the ruler shows for the paragraphs selected: every one that any of them has, the first's kind where two differ at one place. */
export function rulerStops(paragraphs: readonly Pick<CellParagraphLayout, 'tabs'>[]): RulerStop[] {
  const stops = new Map<number, TabStop>();
  for (const { tabs = [] } of paragraphs) for (const stop of tabs) if (!stops.has(stop.at)) stops.set(stop.at, stop);
  return [...stops.values()].sort((one, other) => one.at - other.at)
    .map((stop) => (paragraphs.every(({ tabs = [] }) => tabs.some((each) => same(each, stop))) ? stop : { ...stop, partly: true }));
}
