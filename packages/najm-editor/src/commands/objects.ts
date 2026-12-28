import { copyBlocks, sameJson, type EditorHost } from '../document/host';
import { pageGeometry, type Block, type CellPicture, type EditorDocument, type ImageBlock, type ImageCrop, type PictureBorder, type TableBlock, type TextBlock } from '../document/model';
import { alignPicture, clampRatio, cropPicture, footPicture, fullRatio, insetPicture, overPicture, sizePicture, stepPicture, wrapPicture } from '../document/picture';
import {
  flowOf, isCellSelection, isPictureSelection, isRangeSelection, isTextSelection, rangeIn, settleSelection, valueOf,
  type DocumentSelection, type Flow, type PictureSelection, type TextSelection,
} from '../document/selection';
import { caretStop, textOf } from '../document/text';
import { cellText, cellsIn, clearCells, wholeCells, wholeTable, withCellText, type CellArea, type CellPlace } from '../text/cells';
import { breakInto, formatText, joinTexts, nextStyle, plainText, replaceText, sliceText, textState } from '../text/edit';
import {
  alignColumns, blankTable, canMerge, cellPictureWidth, cellPictures, cellRoom, evenWidths, fillCells, freeCell, headerAllowed, insertLine, mergeAt, mergeCells, ownerCell, removeLine,
  resizeColumn, resizeRow, setBorders, shadeCells, splitCell, widthsOf, withCellPictures,
} from '../text/grid';
import type { DocumentOperation, EditorCommand, RefusalReason } from './commands';
import { putWords, wordsOf, type DocumentContent } from './content';
import { moveParagraphs, placeBlock, placeOf, stepPlace, type BlockPlace } from './move';

/** One change of a table, at the cells selected, or at those named. */
export type TableChange =
  /** As many rows or columns as are selected, empty. */
  | { insert: 'row' | 'column'; at: 'before' | 'after' }
  | { remove: 'row' | 'column' | 'table' }
  | { merge: true } | { split: true }
  /** Whether the first row is a header, repeated on each page. */
  | { header: boolean }
  /** A column wider by that many per cent of the table, what is beside it narrower; or all the same. */
  | { width: number; column?: number } | { width: 'even' }
  /** The least height of the rows, in millimetres; null: as their words need. */
  | { height: number | null; row?: number }
  | { shade: string | null }
  | { borders: NonNullable<TableBlock['borders']> }
  /** The whole columns, over what their paragraphs said. */
  | { align: TableBlock['align'][number] };

/** One change of the picture selected, on the page or in a cell. */
export type PictureChange =
  /** `width`, as below, and `inset`, on the page: its size and its place with it, in the same step. */
  | { replace: { src: string; ratio: number; width?: number; inset?: { left: number; top: number } } }
  /** On the page in per cent of the writing width; in a cell, in millimetres. */
  | { width: number }
  | { step: 1 | -1 }
  | { align: ImageBlock['align'] }
  /** The text after it beside it; from the middle it goes to `side` first. */
  | { wrap: boolean; side?: 'left' | 'right' }
  /** The sides cut, in per cent of the whole picture; null brings it back whole. */
  | { crop: ImageCrop | null }
  /** At the foot of its page, or back under what is before it. */
  | { foot: boolean }
  /** Over the words after it, taking no room; or on its own again. */
  | { over: boolean }
  /** The line around it; null for none. */
  | { border: PictureBorder | null }
  /** In a cell: under its words. */
  | { below: boolean };

/** A table as a bar shows it, with the cells a change is made at. */
export interface TableState {
  blockId: string;
  cells: CellArea;
  rows: number;
  columns: number;
  header: boolean;
  /** Whether its first row can be one. */
  canHeader: boolean;
  canMerge: boolean;
  canSplit: boolean;
  /** Of the last column selected, in per cent. */
  width: number;
  /** Of the first row selected, in millimetres; null: as its words need. */
  height: number | null;
  shade: string | null;
  borders: NonNullable<TableBlock['borders']>;
}
/** A picture as a bar shows it. `cell`: the one it is in, its width then in millimetres. */
export interface PictureState {
  blockId: string;
  cell?: CellPlace;
  src: string;
  width: number;
  ratio: number;
  align: ImageBlock['align'];
  /** It stands exactly where it was put (`inset`), at no side. */
  free?: true;
  /** It stands over the words after it, or behind them. */
  over?: 'front' | 'behind';
  below?: boolean;
  wrap: boolean;
  /** Whether a text follows it, to go beside it. */
  canWrap: boolean;
  crop: ImageCrop | null;
  /** At the foot of its page. */
  foot?: true;
  /** The line around it. */
  border?: PictureBorder;
}

/** What becomes of a command: the next blocks, the same document with another selection, or why not. */
export type Outcome = { blocks: Block[]; selection: DocumentSelection; operation: DocumentOperation; typing?: string } | { selection: DocumentSelection } | RefusalReason;
export interface Context { document: EditorDocument; flow: Flow; host: EditorHost; newId: () => string }

/**
 * Paragraphs in a frame, Word's « Box » border: a table of one cell around
 * them, as a framed paragraph is read from Word, its colour the cell's. Those
 * the selection touches go in whole, with their look; a soft break there ends
 * a paragraph, as in any cell. Refused where a paragraph begins a page or
 * holds a host's annotations, which a cell does not keep. `on: false`: the
 * words of such a frame back among the others, as they are written there.
 */
export function frame({ document, flow, newId }: Context, selection: DocumentSelection, { on, shade }: { on: boolean; shade?: string }): Outcome {
  if (!on) {
    const found = tableAt(flow, selection);
    if (!found || found.table.rows.length !== 1 || found.table.align.length !== 1 || found.table.pictures?.length) return 'place';
    const { index, table } = found;
    const text = { ...cellText(table, { row: 0, column: 0 }), id: newId() };
    const length = table.rows[0][0].length;
    const where = isTextSelection(selection) ? { start: selection.start, end: selection.end } : { start: 0, end: length };
    return { blocks: flow.blocks.with(index, text), selection: { blockId: text.id, ...where }, operation: 'table' };
  }
  if (!isTextSelection(selection) || selection.cell) return 'place';
  const index = flow.blocks.findIndex((block) => block.id === selection.blockId);
  const block = flow.blocks[index];
  if (block?.kind !== 'text') return 'place';
  const value = textOf(block.paragraphs);
  const { start, end } = selection;
  // From the start of the first paragraph touched to the end of the last; one only begun at the selection's end is not.
  const from = value.lastIndexOf('\n', start - 1) + 1;
  const stop = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const to = value.indexOf('\n', stop) < 0 ? value.length : value.indexOf('\n', stop);
  const [first, last] = [value.slice(0, from).split('\n').length - 1, value.slice(0, to).split('\n').length - 1];
  if (block.layout?.some((item) => item.index >= first && item.index <= last && (item.pageBreak || item.annotations))) return 'place';
  const id = newId();
  const rightToLeft = /^(?:ar|fa|he|ps|ur)\b/iu.test(document.language);
  const framed = withCellText({ ...blankTable(id, 1, 1, rightToLeft ? 'right' : 'left'), header: false, borders: 'outside' }, { row: 0, column: 0 }, sliceText(block, { start: from, end: to }));
  const head = from > 0 ? { ...sliceText(block, { start: 0, end: from - 1 }), id: block.id } : null;
  const tail = to < value.length ? { ...sliceText(block, { start: to + 1, end: value.length }), id: head ? newId() : block.id } : null;
  const table: TableBlock = shade ? { ...framed, shading: [{ row: 0, column: 0, color: shade }] } : framed;
  const inside = (offset: number) => Math.min(offset, to) - from;
  return {
    blocks: flow.blocks.toSpliced(index, 1, ...[head, table, tail].filter((item): item is TextBlock | TableBlock => item !== null)),
    selection: { blockId: id, cell: { row: 0, column: 0 }, start: inside(start), end: inside(end) }, operation: 'table',
  };
}

/** A picture put in a cell, or made a step larger there; and the tallest it may be. In millimetres. */
const CELL_PICTURE = { width: 30, step: 5, height: 120 } as const;
const roomOf = ({ page }: EditorDocument) => pageGeometry(page);
const tallest = (document: EditorDocument) => Math.min(CELL_PICTURE.height, roomOf(document).textHeight);

// ---- In a cell --------------------------------------------------------------

type InCell = (TextSelection & { cell: CellPlace }) | PictureSelection;
export const isInCell = (selection: DocumentSelection | null): selection is InCell => isPictureSelection(selection) || (isTextSelection(selection) && Boolean(selection.cell));

/** Words, or pictures, put in the cells of a table, which they begin at `at`; null for what a cell cannot hold. */
export function putInCells(document: EditorDocument, table: TableBlock, at: TextSelection & { cell: CellPlace }, content: DocumentContent): { table: TableBlock; selection: DocumentSelection } | null {
  const { blocks } = content;
  const { cell, blockId } = at;
  const [only] = blocks;
  if (blocks.length === 1 && only.kind === 'table') {
    const filled = fillCells(table, cell, only);
    const area = { ...cell, rows: only.rows.length, columns: only.align.length };
    return filled && { table: filled, selection: { blockId, cells: wholeCells(filled, area) } };
  }
  if (blocks.every((block) => block.kind === 'image')) {
    if (blocks.some((block) => block.crop)) return null;
    const { textWidth } = roomOf(document);
    const room = cellRoom(table, cell, textWidth);
    const own = cellPictures(table, cell);
    const added = blocks.map(({ src, width, ratio }): OwnPicture => ({ src, ratio, width: cellPictureWidth((width / 100) * textWidth, ratio, room, tallest(document)) }));
    const pictures = inLines([...own, ...added]);
    return { table: withCellPictures(table, cell, pictures), selection: { blockId, cell, picture: pictures.indexOf(added.at(-1)!) } };
  }
  // What a host says of a paragraph has no place in a cell: the words do not go there without it.
  if (!blocks.every((block): block is TextBlock => block.kind === 'text' && !block.layout?.some((item) => item.annotations))) return null;
  const put = putWords(cellText(table, cell), at, wordsOf(content) ?? blocks.reduce(joinTexts));
  return { table: withCellText(table, cell, put.text), selection: { blockId, cell, start: put.caret, end: put.caret } };
}
type OwnPicture = Omit<CellPicture, 'row' | 'column'>;
/** Those over the words, then those under them, as they are read. */
const inLines = (pictures: readonly OwnPicture[]) => [...pictures.filter((item) => !item.below), ...pictures.filter((item) => item.below)];

/** A command on the words of one cell, or on a picture in it. */
export function inCell({ document, flow, host }: Context, selection: InCell, command: EditorCommand): Outcome {
  const index = flow.blocks.findIndex((block) => block.id === selection.blockId);
  const table = flow.blocks[index];
  if (table?.kind !== 'table') return 'selection';
  const { blockId, cell } = selection;
  const text = cellText(table, cell);
  const value = valueOf(text);
  const pictures = cellPictures(table, cell);
  const changed = (next: TableBlock, at: DocumentSelection, operation: DocumentOperation, typing?: string): Outcome =>
    ({ blocks: flow.blocks.with(index, next), selection: at, operation, ...(typing ? { typing: `${typing}:${blockId}:${cell.row}:${cell.column}` } : {}) });
  const caret = (at: number, end = at): TextSelection & { cell: CellPlace } => ({ blockId, cell, start: at, end });
  const written = (next: TextBlock, at: number, operation: DocumentOperation, typing?: string) => changed(withCellText(table, cell, next), caret(at), operation, typing);

  if (isPictureSelection(selection)) {
    const { picture } = selection;
    switch (command.type) {
      case 'delete': return changed(withCellPictures(table, cell, pictures.toSpliced(picture, 1)), caret(pictures[picture].below ? value.length : 0), 'delete');
      case 'format': {
        // The pictures of one line go together.
        const align = 'paragraph' in command.format ? command.format.paragraph.align : undefined;
        if (!align || align === 'justify') return { selection };
        const below = Boolean(pictures[picture].below);
        const next = withCellPictures(table, cell, pictures.map((item) => (Boolean(item.below) === below ? { ...item, align } : item)));
        return sameJson(next, table) ? { selection } : changed(next, selection, 'format');
      }
      // Words go where words are: a key does not take the picture away.
      default: return inCell({ document, flow, host, newId: () => '' }, caret(value.length), command);
    }
  }

  const { start, end } = selection;
  switch (command.type) {
    case 'insertText': {
      const words = plainText(command.text);
      if (!words) return start === end ? { selection } : written(replaceText(text, selection, ''), start, 'delete');
      return written(replaceText(text, selection, words, command.style), start + words.length, command.pasted ? 'paste' : 'write', command.typed && !words.includes('\n') ? 'write' : undefined);
    }
    case 'insertContent': {
      const { blocks, left } = copyBlocks(command.content.blocks, host);
      if (left.length) return 'locked';
      if (!blocks.length) return 'empty';
      const put = putInCells(document, table, caret(start, end), { ...command.content, blocks });
      return put ? changed(put.table, put.selection, 'paste') : 'place';
    }
    case 'delete': {
      const { direction, typed } = command;
      if (start !== end) return written(replaceText(text, selection, ''), start, 'delete', typed ? 'delete' : undefined);
      if (!direction) return { selection };
      const to = caretStop(value, start, direction);
      if (to !== start) return written(replaceText(text, { start: Math.min(start, to), end: Math.max(start, to) }, ''), Math.min(start, to), 'delete', typed ? 'delete' : undefined);
      // The picture beside the words is chosen, for the same key to delete.
      const picture = direction < 0 ? pictures.findLastIndex((item) => !item.below) : pictures.findIndex((item) => item.below);
      return { selection: picture < 0 ? selection : { blockId, cell, picture } };
    }
    case 'format': {
      const next = withCellText(table, cell, formatText(text, selection, command.format));
      return sameJson(next, table) ? { selection } : changed(next, selection, 'format');
    }
    case 'breakParagraph': {
      const empty = start === end && (!start || value[start - 1] === '\n') && (start === value.length || value[start] === '\n');
      if (empty && textState(text, selection).paragraph.list) return written(formatText(text, selection, { paragraph: { list: undefined } }), start, 'format');
      const next = start === end && command.styles ? nextStyle(text, start, command.styles) : undefined;
      if (next) return written(breakInto(text, start, next, command.styles!), start + 1, 'write');
      return written(replaceText(text, selection, '\n'), start + 1, 'write');
    }
    default: return 'place';
  }
}

// ---- Tables -----------------------------------------------------------------

/** The table a selection is in, with the cells of it: one, several, or all of a table taken whole. */
function tableAt(flow: Flow, selection: DocumentSelection | null): { index: number; table: TableBlock; area: CellArea; at: CellPlace } | null {
  if (!selection) return null;
  if (isRangeSelection(selection)) {
    const index = oneThing(flow, selection);
    const table = flow.blocks[index];
    return table?.kind === 'table' ? { index, table, area: wholeTable(table), at: { row: 0, column: 0 } } : null;
  }
  if (!('blockId' in selection)) return null;
  const index = flow.blocks.findIndex((block) => block.id === selection.blockId);
  const table = flow.blocks[index];
  if (table?.kind !== 'table') return null;
  const chosen = isCellSelection(selection) ? selection.cells : isInCell(selection) ? { ...selection.cell, rows: 1, columns: 1 } : null;
  if (!chosen) return null;
  const area = wholeCells(table, chosen);
  return { index, table, area, at: ownerCell(table, area) };
}
/** Where the only block of a selection is, when that is a thing taken whole; -1. */
function oneThing(flow: Flow, selection: DocumentSelection) {
  const range = isRangeSelection(selection) ? rangeIn(flow, selection) : null;
  return range && range.from.index === range.to.index && range.from.offset < range.to.offset && !flow.text(flow.blocks[range.from.index]) ? range.from.index : -1;
}

export function changeTable({ flow }: Context, selection: DocumentSelection, change: TableChange, named?: string): Outcome {
  const here = tableAt(flow, selection);
  const found = named === undefined || here?.table.id === named ? here : tableAt(flow, { anchor: { blockId: named, whole: true }, focus: { blockId: named, whole: true } });
  if (!found) return 'place';
  const { index, table, area, at } = found;
  const { id: blockId } = table;
  const caretIn = (next: TableBlock, place: CellPlace): DocumentSelection => {
    const cell = ownerCell(next, place);
    const { length } = next.rows[cell.row][cell.column];
    return { blockId, cell, start: length, end: length };
  };
  const done = (next: TableBlock | null, where: DocumentSelection = selection): Outcome =>
    (!next ? 'place' : sameJson(next, table) ? { selection: where } : { blocks: flow.blocks.with(index, next), selection: where, operation: 'table' });
  const several = (count: number, start: TableBlock, step: (next: TableBlock, turn: number) => TableBlock | null) => {
    let next: TableBlock | null = start;
    for (let turn = 0; next && turn < count; turn++) next = step(next, turn);
    return next;
  };

  if ('insert' in change) {
    const { insert: axis } = change;
    const size = axis === 'row' ? area.rows : area.columns;
    // One cell joined over several is one: one row beside it, not as many as it covers.
    const count = isCellSelection(selection) ? size : 1;
    const line = area[axis] + (change.at === 'after' ? size : 0);
    const next = several(count, table, (now) => insertLine(now, axis, line))!;
    return done(next, caretIn(next, freeCell(next, axis, line, at)));
  }
  if ('remove' in change) {
    const { remove: axis } = change;
    const all = axis === 'table' || (isCellSelection(selection) && (axis === 'row' ? area.rows === table.rows.length : area.columns === table.align.length));
    if (all || (axis === 'row' ? table.rows : table.align).length < 2) {
      const blocks = flow.blocks.toSpliced(index, 1);
      const [before, after] = [flow.text(blocks[index - 1]), flow.text(blocks[index])];
      if (!before || !after) return { blocks, selection: after ? { blockId: after.id, start: 0, end: 0 } : before ? { blockId: before.id, start: valueOf(before).length, end: valueOf(before).length } : { before: blocks[index]?.id ?? null }, operation: 'table' };
      const offset = valueOf(before).length + 1;
      return { blocks: blocks.toSpliced(index - 1, 2, joinTexts(before, after)), selection: { blockId: before.id, start: offset, end: offset }, operation: 'table' };
    }
    const count = isCellSelection(selection) ? (axis === 'row' ? area.rows : area.columns) : 1;
    const next = several(count, table, (now) => removeLine(now, axis, area[axis]));
    return done(next, next ? caretIn(next, at) : selection);
  }
  if ('merge' in change) { const next = canMerge(table, area) ? mergeCells(table, area) : null; return done(next, next ? caretIn(next, area) : selection); }
  if ('split' in change) {
    const split = cellsIn(table, area).reduce<TableBlock>((next, cell) => splitCell(next, cell) ?? next, table);
    return split === table ? 'place' : done(split, isCellSelection(selection) ? selection : caretIn(split, at));
  }
  if ('header' in change) return change.header && !headerAllowed(table) ? 'place' : done({ ...table, header: change.header });
  if ('width' in change) {
    if (change.width === 'even') return done(evenWidths(table));
    const column = change.column ?? area.column + area.columns - 1;
    return done(resizeColumn(table, column, change.width) ?? (column < table.align.length ? table : null));
  }
  if ('height' in change) {
    const rows = change.row === undefined ? Array.from({ length: area.rows }, (_, row) => area.row + row) : [change.row];
    return done(rows.every((row) => row >= 0 && row < table.rows.length) ? rows.reduce((next, row) => resizeRow(next, row, change.height), table) : null);
  }
  if ('shade' in change) return done(shadeCells(table, area, change.shade));
  if ('borders' in change) return done(setBorders(table, change.borders));
  return done(alignColumns(table, area, change.align));
}

export function tableState(document: EditorDocument, at: DocumentSelection | null, host: EditorHost = {}): TableState | null {
  const found = tableAt(flowOf(document, host), settleSelection(document, at, host));
  if (!found) return null;
  const { table, area, at: cell } = found;
  return {
    blockId: table.id, cells: area, rows: table.rows.length, columns: table.align.length, header: table.header, canHeader: headerAllowed(table),
    canMerge: canMerge(table, area) && !(mergeAt(table, cell) && sameJson(wholeCells(table, { ...cell, rows: 1, columns: 1 }), area)), canSplit: cellsIn(table, area).some((place) => mergeAt(table, place)),
    width: widthsOf(table)[area.column + area.columns - 1], height: table.heights?.[area.row] ?? null,
    shade: table.shading?.find((item) => item.row === cell.row && item.column === cell.column)?.color ?? null, borders: table.borders ?? 'all',
  };
}

// ---- Pictures ---------------------------------------------------------------

type FoundPicture = { index: number; image: ImageBlock } | { index: number; table: TableBlock; cell: CellPlace; picture: number; own: CellPicture };
function pictureAt(flow: Flow, selection: DocumentSelection | null): FoundPicture | null {
  if (!selection) return null;
  if (isPictureSelection(selection)) {
    const index = flow.blocks.findIndex((block) => block.id === selection.blockId);
    const table = flow.blocks[index];
    const own = table?.kind === 'table' ? cellPictures(table, selection.cell)[selection.picture] : undefined;
    return table?.kind === 'table' && own ? { index, table, cell: selection.cell, picture: selection.picture, own } : null;
  }
  const index = oneThing(flow, selection);
  const image = flow.blocks[index];
  return image?.kind === 'image' ? { index, image } : null;
}

export function changePicture({ document, flow }: Context, selection: DocumentSelection, change: PictureChange): Outcome {
  const found = pictureAt(flow, selection);
  if (!found) return 'place';
  const room = roomOf(document);
  const done = (next: Block | null, where = selection): Outcome =>
    (!next ? 'place' : sameJson(next, flow.blocks[found.index]) ? { selection: where } : { blocks: flow.blocks.with(found.index, next), selection: where, operation: 'picture' });
  if ('image' in found) {
    // One that stands freely stays on the page at any size.
    const sized = (next: ImageBlock) => done(next.inset ? insetPicture(next, next.inset, room) : next);
    const { image } = found;
    if ('replace' in change) {
      const { crop: _crop, ...original } = image;
      const { src, ratio, width = image.width, inset } = change.replace;
      const next: ImageBlock = { ...original, src, ratio: clampRatio(ratio), ...(inset ? { inset } : {}) };
      return sized({ ...next, width: sizePicture(next, width, room) });
    }
    if ('width' in change) return sized({ ...image, width: sizePicture(image, change.width, room) });
    if ('step' in change) return sized(stepPicture(image, change.step, room));
    if ('align' in change) {
      const { inset: _inset, over: _over, ...plain } = image;
      return done(alignPicture(plain, change.align, room));
    }
    if ('crop' in change) return done(cropPicture(image, change.crop, room));
    if ('foot' in change) return done(footPicture(image, change.foot, room));
    if ('over' in change) return done(overPicture(image, change.over, room));
    if ('border' in change) {
      const { border: _border, ...plain } = image;
      return done(change.border ? { ...plain, border: change.border } : plain);
    }
    if ('wrap' in change) {
      const { inset: _inset, ...plain } = image;
      return change.wrap && flow.blocks[found.index + 1]?.kind !== 'text' ? 'place' : done(wrapPicture(change.wrap ? plain : image, change.wrap, change.side ?? 'left', room));
    }
    return 'place';
  }
  const { table, cell, picture, own } = found;
  const pictures: readonly OwnPicture[] = cellPictures(table, cell);
  if ('replace' in change) {
    const { ratio, src, width: asked = own.width } = change.replace;
    const width = cellPictureWidth(asked, ratio, cellRoom(table, cell, room.textWidth), tallest(document));
    return done(withCellPictures(table, cell, pictures.with(picture, { ...own, src, ratio, width })));
  }
  const width = 'width' in change ? change.width : 'step' in change ? own.width + change.step * CELL_PICTURE.step : null;
  if (width !== null) return done(withCellPictures(table, cell, pictures.with(picture, { ...own, width: cellPictureWidth(width, own.ratio, cellRoom(table, cell, room.textWidth), tallest(document)) })));
  if ('align' in change) return done(withCellPictures(table, cell, pictures.map((item) => (Boolean(item.below) === Boolean(own.below) ? { ...item, align: change.align } : item))));
  if (!('below' in change)) return 'place';
  const { below: _below, ...over } = own;
  const moved: OwnPicture = change.below ? { ...over, below: true as const } : over;
  const next = inLines(pictures.with(picture, moved));
  return done(withCellPictures(table, cell, next), { blockId: table.id, cell, picture: next.indexOf(moved) });
}

export function pictureState(document: EditorDocument, at: DocumentSelection | null, host: EditorHost = {}): PictureState | null {
  const flow = flowOf(document, host);
  const found = pictureAt(flow, settleSelection(document, at, host));
  if (!found) return null;
  if ('image' in found) {
    const { id: blockId, src, width, ratio, align, wrap, crop, inset, over, foot, border } = found.image;
    return { blockId, src, width, ratio, align, ...(inset && !wrap ? { free: true as const } : {}), wrap: Boolean(wrap), canWrap: flow.blocks[found.index + 1]?.kind === 'text', crop: crop ?? null, ...(foot && !wrap ? { foot } : {}), ...(over ? { over } : {}), ...(border ? { border } : {}) };
  }
  const { table, cell, own } = found;
  return { blockId: table.id, cell, src: own.src, width: own.width, ratio: own.ratio, align: own.align ?? table.align[cell.column], below: Boolean(own.below), wrap: false, canWrap: false, crop: null };
}

/** The picture a file gives, as a block: at its own size, no larger than the page holds. `width`: in millimetres. */
export function newPicture(document: EditorDocument, id: string, { src, ratio, width }: { src: string; ratio: number; width?: number }): ImageBlock {
  const room = roomOf(document);
  const image: ImageBlock = { id, kind: 'image', src, ratio: clampRatio(ratio), width: 100, align: 'center' };
  return { ...image, width: sizePicture(image, width === undefined ? 100 : (width * 100) / room.textWidth, room) };
}
/** The same in a cell, small enough to leave its words their room. */
export function putPicture({ document, flow }: Context, selection: DocumentSelection, { src, ratio, width = CELL_PICTURE.width }: { src: string; ratio: number; width?: number }): Outcome {
  const found = tableAt(flow, selection);
  if (!found) return 'place';
  const { index, table, at: cell } = found;
  const shape = clampRatio(ratio);
  const below = isPictureSelection(selection) ? Boolean(cellPictures(table, cell)[selection.picture].below) : isTextSelection(selection) && selection.start > 0;
  const added: OwnPicture = { src, ratio: shape, width: cellPictureWidth(Math.min(width, CELL_PICTURE.width), shape, cellRoom(table, cell, roomOf(document).textWidth), tallest(document)), ...(below ? { below: true as const } : {}) };
  const pictures = inLines([...cellPictures(table, cell), added]);
  return { blocks: flow.blocks.with(index, withCellPictures(table, cell, pictures)), selection: { blockId: table.id, cell, picture: pictures.indexOf(added) }, operation: 'insert' };
}

/** What a crop is made on: the picture's whole shape, whatever is cut now. */
export const wholeShape = ({ ratio, crop }: Pick<PictureState, 'ratio' | 'crop'>) => fullRatio({ ratio, ...(crop ? { crop } : {}) });

// ---- Moved ------------------------------------------------------------------

/** A picture at a side, or exactly where it is put; the same one when neither says otherwise. */
export function placedPicture(image: ImageBlock, { side, inset }: { side?: ImageBlock['align']; inset?: { left: number; top: number } }, room: ReturnType<typeof roomOf>): ImageBlock {
  if (!side && !inset) return image;
  const { inset: _inset, foot: _foot, over, ...rest } = image;
  const plain: ImageBlock = over && inset ? { ...rest, over } : rest;
  const aligned = side ? alignPicture(plain, side, room) : plain;
  const next = inset ? insetPicture(aligned, inset, room) : aligned;
  return sameJson(next, image) ? image : next;
}

/** A thing, or the paragraphs the selection is in, to another place. `side`: where a picture goes across the page; `inset`: exactly where it stands there. */
export function move({ document, flow, newId }: Context, selection: DocumentSelection, { to, blockId, side, inset }: { to: 1 | -1 | BlockPlace; blockId?: string; side?: ImageBlock['align']; inset?: { left: number; top: number } }): Outcome {
  const table = tableAt(flow, selection);
  const index = blockId === undefined ? table?.index ?? oneThing(flow, selection) : flow.blocks.findIndex((block) => block.id === blockId);
  if (index < 0) {
    if (blockId !== undefined || !isTextSelection(selection) || typeof to !== 'number') return blockId === undefined ? 'place' : 'selection';
    const at = flow.blocks.findIndex((block) => block.id === selection.blockId);
    const moved = moveParagraphs(flow, at, selection, to, newId);
    return moved ? { blocks: moved.blocks, selection: { blockId: moved.blocks[moved.at.index].id, start: moved.at.start, end: moved.at.end }, operation: 'move' } : { selection };
  }
  const block = flow.blocks[index];
  if (flow.text(block)) return 'place';
  const place = typeof to === 'number' ? stepPlace(flow, index, to) : placeOf(flow, to);
  if (!place) return typeof to === 'number' ? { selection } : 'place';
  const moved = placeBlock(flow, index, place, newId);
  const turned = block.kind === 'image' ? placedPicture(block, { side, inset }, roomOf(document)) : block;
  if (!moved && turned === block) return { selection };
  return { blocks: (moved ?? [...flow.blocks]).map((item) => (item.id === block.id ? turned : item)), selection, operation: 'move' };
}

/** Cells written over by words: the first takes them, the others are emptied. */
export function overCells(table: TableBlock, cells: CellArea) {
  const area = wholeCells(table, cells);
  const [first] = cellsIn(table, area);
  const { style } = textState(cellText(table, first), { start: 0, end: 0 });
  return { area, first, style, cleared: clearCells(table, area) };
}
