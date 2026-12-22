import { indentFields, type CellParagraphLayout, type ParagraphIndents } from '../document/model';

/** Millimetres in a point. */
export const MM_PT = 25.4 / 72;
/** What writing keeps between a paragraph's indents, in millimetres. */
const LEAST_LINE = 10;

/**
 * The markers of Word's ruler for a paragraph's indents: where its first
 * line begins (`first`), where its other lines do while the first stays
 * (`hanging`), both together (`both`), and where its lines end (`end`).
 */
export type IndentMarker = 'first' | 'hanging' | 'both' | 'end';

/** A paragraph's writing room, in millimetres: how wide, and the margins at its start and its end, in its direction. */
export type IndentRoom = { width: number; startMargin: number; endMargin: number };

const round = (mm: number) => Math.round(mm * 100) / 100;
const clamp = (value: number, least: number, most: number) => Math.min(most, Math.max(least, value));

/**
 * Where each marker stands, in millimetres from its side of the writing
 * room: the first line's, the other lines' (the hanging marker's and the
 * square's) from the start, the end's from the end.
 */
export function markerPlaces({ start, end, firstLine }: ParagraphIndents) {
  return { first: (start + firstLine) * MM_PT, start: start * MM_PT, end: end * MM_PT };
}

/**
 * The indents once `marker` is moved `moved` millimetres towards the
 * paragraph's end, its place kept to `step`, from where it began, as in Word:
 * the first line alone; the hanging marker the other lines, the first line
 * staying where it is; the square both; the end its own. Never past the
 * sheet's edge, nor so far in that less than a centimetre is left to write.
 */
export function draggedIndents(marker: IndentMarker, was: ParagraphIndents, moved: number, room: IndentRoom, step = 1): ParagraphIndents {
  const at = markerPlaces(was);
  const snap = (mm: number) => round(Math.round(mm / step) * step);
  const startMost = room.width - at.end - LEAST_LINE;
  if (marker === 'end') {
    const end = clamp(snap(at.end - moved), -room.endMargin, room.width - Math.max(at.start, at.first) - LEAST_LINE);
    return { ...was, end: end / MM_PT };
  }
  if (marker === 'first') {
    const first = clamp(snap(at.first + moved), -room.startMargin, startMost);
    return { ...was, firstLine: (first - at.start) / MM_PT };
  }
  if (marker === 'hanging') {
    const start = clamp(snap(at.start + moved), -room.startMargin, startMost);
    return { ...was, start: start / MM_PT, firstLine: (at.first - start) / MM_PT };
  }
  // The square: the first line goes with the others, both kept on the sheet.
  const lowest = Math.min(at.start, at.first);
  const highest = Math.max(at.start, at.first);
  const by = clamp(snap(at.start + moved) - at.start, -room.startMargin - lowest, startMost - highest);
  return { ...was, start: (at.start + by) / MM_PT };
}

/**
 * What a dragged marker changes, as a paragraph's fields: only what it
 * moves, so several paragraphs keep the rest of their own.
 */
export function indentChange(marker: IndentMarker, next: ParagraphIndents): Pick<CellParagraphLayout, 'indent' | 'indentStart' | 'indentEnd' | 'firstLine'> {
  const fields = indentFields(next);
  if (marker === 'end') return { indentEnd: fields.indentEnd };
  if (marker === 'first') return { firstLine: fields.firstLine };
  const start = { indent: fields.indent, indentStart: fields.indentStart };
  return marker === 'both' ? start : { ...start, firstLine: fields.firstLine };
}

/** Whether two paragraphs' indents are drawn the same, to the twentieth of a point. */
export const sameIndents = (one: ParagraphIndents, other: ParagraphIndents) => {
  const fields = [indentFields(one), indentFields(other)];
  return (['indent', 'indentStart', 'indentEnd', 'firstLine'] as const).every((key) => fields[0][key] === fields[1][key]);
};
