import { lockedBlocks, type EditorHost } from './host';
import type { Block, EditorDocument, TextBlock } from './model';
import { cellText, type CellArea, type CellPlace } from '../text/cells';
import { cellPictures, ownerCell } from '../text/grid';
import { caretStop, textOf } from './text';

/** The caret, or words of one text: offsets in it (`textOf`). `cell`: the text is that cell's, in a table. */
export type TextSelection = { blockId: string; start: number; end: number; cell?: CellPlace };
/** A picture in a cell, by its place among the cell's. */
export type PictureSelection = { blockId: string; cell: CellPlace; picture: number };
/** The caret where a text would begin: beside no text, before that block or, with null, at the end. */
export type GapSelection = { before: string | null };
/** A place among the blocks: a character of a text; before (0) or after (1) any other block; or that block whole. */
export type DocumentPoint = { blockId: string; offset: number; whole?: undefined } | { blockId: string; whole: true; offset?: undefined };
/** From where it began to where it was brought, in either order: over several blocks, or one taken whole. */
export type RangeSelection = { anchor: DocumentPoint; focus: DocumentPoint };
/** Cells of a table, as a rectangle; a merged cell it touches is whole in it. */
export type CellSelection = { blockId: string; cells: CellArea };
/** Never a page or a place on screen: it stays right when the document is laid out anew. */
export type DocumentSelection = TextSelection | GapSelection | RangeSelection | CellSelection | PictureSelection;

export const isTextSelection = (selection: DocumentSelection | null | undefined): selection is TextSelection => Boolean(selection && 'start' in selection);
export const isGapSelection = (selection: DocumentSelection | null | undefined): selection is GapSelection => Boolean(selection && 'before' in selection);
export const isRangeSelection = (selection: DocumentSelection | null | undefined): selection is RangeSelection => Boolean(selection && 'anchor' in selection);
export const isCellSelection = (selection: DocumentSelection | null | undefined): selection is CellSelection => Boolean(selection && 'cells' in selection);
export const isPictureSelection = (selection: DocumentSelection | null | undefined): selection is PictureSelection => Boolean(selection && 'picture' in selection);

/** The blocks as a selection sees them: a text it can enter, or a thing taken whole. A text the host does not know all of is one. */
export interface Flow {
  blocks: readonly Block[];
  text: (block: Block | undefined) => TextBlock | null;
}
export function flowOf({ blocks }: Pick<EditorDocument, 'blocks'>, host: EditorHost): Flow {
  const locked = new Set(lockedBlocks({ blocks }, host).map((block) => block.blockId));
  return { blocks, text: (block) => (block?.kind === 'text' && !locked.has(block.id) ? block : null) };
}

export type Place = { index: number; offset: number };
/** A range in reading order. */
export type FlowRange = { from: Place; to: Place };
/** What a range takes of a block; of a text, its characters from `start` to `end`. */
export type Piece = { block: Block; start: number; end: number };

/** The text a selection is in: a block's, or a cell's. */
export function textAt(flow: Flow, { blockId, cell }: Pick<TextSelection, 'blockId' | 'cell'>): TextBlock | null {
  const block = flow.blocks.find((item) => item.id === blockId);
  if (!cell) return flow.text(block);
  return block?.kind === 'table' && block.rows[cell.row]?.[cell.column] !== undefined ? cellText(block, cell) : null;
}

export const valueOf = (text: TextBlock) => textOf(text.paragraphs);
export const lengthOf = ({ text }: Flow, block: Block) => { const words = text(block); return words ? valueOf(words).length : 1; };

/** The range in these blocks; null when something it stood on is gone. */
export function rangeIn(flow: Flow, { anchor, focus }: RangeSelection): FlowRange | null {
  const place = (point: DocumentPoint) => {
    const index = flow.blocks.findIndex((block) => block.id === point.blockId);
    return index < 0 ? null : { index, at: point.whole ? 0.5 : Math.max(0, Math.min(point.offset, lengthOf(flow, flow.blocks[index]))), whole: Boolean(point.whole) };
  };
  const [a, b] = [place(anchor), place(focus)];
  if (!a || !b) return null;
  const [first, last] = a.index < b.index || (a.index === b.index && a.at <= b.at) ? [a, b] : [b, a];
  return { from: { index: first.index, offset: first.whole ? 0 : first.at }, to: { index: last.index, offset: last.whole ? lengthOf(flow, flow.blocks[last.index]) : last.at } };
}

export function piecesOf(flow: Flow, { from, to }: FlowRange): Piece[] {
  return flow.blocks.slice(from.index, to.index + 1).flatMap((block, at) => {
    const index = from.index + at;
    const start = index === from.index ? from.offset : 0;
    const end = index === to.index ? to.offset : lengthOf(flow, block);
    // An empty text between two others goes with them.
    return end > start || (flow.text(block) && index > from.index && index < to.index) ? [{ block, start, end }] : [];
  });
}

/** The caret at a place of the list: in the text there, at the edge of the one beside it, else in the gap. */
export function caretAt(flow: Flow, { index, offset }: Place): TextSelection | GapSelection {
  const inside = ({ id: blockId }: Block, at: number): TextSelection => ({ blockId, start: at, end: at });
  const here = flow.text(flow.blocks[index]);
  if (here) return inside(here, Math.min(offset, valueOf(here).length));
  const next = index + (offset > 0 ? 1 : 0);
  const after = flow.text(flow.blocks[next]);
  if (after) return inside(after, 0);
  const before = flow.text(flow.blocks[next - 1]);
  if (before) return inside(before, valueOf(before).length);
  return { before: flow.blocks[next]?.id ?? null };
}

/** The selection as this document can hold it: kept within its texts, and null when what it stood on is gone. */
export function settleSelection(document: EditorDocument, selection: DocumentSelection | null, host: EditorHost = {}): DocumentSelection | null {
  if (!selection) return null;
  const flow = flowOf(document, host);
  if (isGapSelection(selection)) {
    const index = selection.before === null ? flow.blocks.length : flow.blocks.findIndex((block) => block.id === selection.before);
    return index < 0 ? null : index < flow.blocks.length ? caretAt(flow, { index, offset: 0 }) : caretAt(flow, { index: index - 1, offset: Infinity });
  }
  if (isRangeSelection(selection)) return rangeIn(flow, selection) ? selection : null;
  const block = flow.blocks.find((item) => item.id === selection.blockId);
  if (isCellSelection(selection)) {
    const { row, column, rows, columns } = selection.cells;
    return block?.kind === 'table' && row >= 0 && column >= 0 && rows > 0 && columns > 0 && row + rows <= block.rows.length && column + columns <= block.align.length ? selection : null;
  }
  let { cell } = selection;
  if (cell) {
    if (block?.kind !== 'table' || block.rows[cell.row]?.[cell.column] === undefined) return null;
    // Joined to others since: the one that has its words.
    const owner = ownerCell(block, cell);
    if (owner.row !== cell.row || owner.column !== cell.column) cell = owner;
    if (isPictureSelection(selection)) {
      if (cellPictures(block, cell)[selection.picture]) return cell === selection.cell ? selection : { ...selection, cell };
      const at = block.rows[cell.row][cell.column].length;
      return { blockId: block.id, cell, start: at, end: at };
    }
  }
  if (isPictureSelection(selection)) return null;
  const text = textAt(flow, { blockId: selection.blockId, cell });
  if (!text) return null;
  const { length } = valueOf(text);
  const within = (at: number) => Math.max(0, Math.min(at, length));
  const [start, end] = [within(selection.start), within(selection.end)];
  return start === selection.start && end === selection.end && cell === selection.cell ? selection : { ...selection, ...(cell ? { cell } : {}), start: Math.min(start, end), end };
}

/** Everything the document holds; null when that is nothing. */
export function selectAll(document: EditorDocument, host: EditorHost = {}): RangeSelection | null {
  const flow = flowOf(document, host);
  const [first, last] = [flow.blocks[0], flow.blocks.at(-1)];
  return first && last ? { anchor: { blockId: first.id, offset: 0 }, focus: { blockId: last.id, offset: lengthOf(flow, last) } } : null;
}

/** The end being moved taken one step: a character, or a paragraph or a whole thing (`block`). */
export function stepSelection(document: EditorDocument, { anchor, focus }: RangeSelection, by: 'character' | 'block', direction: 1 | -1, host: EditorHost = {}): RangeSelection {
  const flow = flowOf(document, host);
  const index = flow.blocks.findIndex((block) => block.id === focus.blockId);
  const to = (next: DocumentPoint): RangeSelection => ({ anchor, focus: next });
  if (index < 0) return { anchor, focus };
  const { id } = flow.blocks[index];
  const edge = (value: string, at: number) => (by === 'block' ? paragraphEdge(value, at, direction) : caretStop(value, at, direction));
  const text = flow.text(flow.blocks[index]);
  if (text && !focus.whole) {
    const value = valueOf(text);
    const at = Math.min(focus.offset, value.length);
    if (direction > 0 ? at < value.length : at > 0) return to({ blockId: id, offset: edge(value, at) });
  }
  const from = flow.blocks.findIndex((block) => block.id === anchor.blockId);
  // Back towards where it began, it lets go of one thing at a time; on from there, it takes one.
  const letsGo = (at: number) => (direction > 0 ? at < from : at > from);
  const past = direction > 0 ? 1 : 0;
  if (!text && (focus.whole ? letsGo(index) : focus.offset !== past)) return to({ blockId: id, offset: past });
  const next = flow.blocks[index + direction];
  if (!next) return { anchor, focus };
  const words = flow.text(next);
  if (!words) return to(letsGo(index + direction) ? { blockId: next.id, offset: past } : { blockId: next.id, whole: true });
  const value = valueOf(words);
  // Its edge selects nothing more: every step shows.
  return to({ blockId: next.id, offset: edge(value, direction > 0 ? 0 : value.length) });
}
function paragraphEdge(value: string, at: number, direction: 1 | -1) {
  if (direction < 0) return at > 1 ? value.lastIndexOf('\n', at - 2) + 1 : 0;
  const end = value.indexOf('\n', value[at] === '\n' ? at + 1 : at);
  return end < 0 ? value.length : end;
}
