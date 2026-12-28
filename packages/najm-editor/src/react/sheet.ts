import type { FindMatch } from '../commands/find';
import type { EditorHost } from '../document/host';
import type { EditorDocument } from '../document/model';
import { flowOf, isCellSelection, isPictureSelection, isRangeSelection, lengthOf, piecesOf, rangeIn, type DocumentPoint, type DocumentSelection, type Flow, type PictureSelection } from '../document/selection';
import type { CellPlace } from '../text/cells';
import { readRange } from './selection';

/**
 * A selection over several blocks, and the words found, on the sheet: the
 * place under the pointer and their colours. Nothing is added to what is drawn
 * but a mark on what is taken whole.
 */

export const blockOf = (sheet: HTMLElement, id: string) => sheet.querySelector<HTMLElement>(`:scope > [data-block="${CSS.escape(id)}"]`);
const distance = (at: number, from: number, to: number) => (at < from ? from - at : at > to ? at - to : 0);

function caretRange(document: Document, x: number, y: number): AbstractRange | undefined {
  const position = document.caretPositionFromPoint?.(x, y);
  if (!position) return document.caretRangeFromPoint?.(x, y) ?? undefined;
  const range = document.createRange();
  range.setStart(position.offsetNode, position.offset);
  return range;
}

/** The offset in a text's words nearest a point of the screen; null where the browser has none. */
export function offsetNear(element: HTMLElement, x: number, y: number): number | null {
  const box = element.getBoundingClientRect();
  const range = caretRange(element.ownerDocument, Math.min(Math.max(x, box.left + 1), box.right - 1), Math.min(Math.max(y, box.top + 1), box.bottom - 1));
  return (range && readRange(element, range)?.start) ?? null;
}

/** The same on the first line of a text, or its last, that far across the page; null when it is out of sight. */
export function edgeLine(element: HTMLElement, x: number, first: boolean): number | null {
  const lines = element.querySelectorAll<HTMLElement>('[data-paragraph]');
  const line = lines[first ? 0 : lines.length - 1]?.getBoundingClientRect();
  return line ? offsetNear(element, x, first ? line.top + 4 : line.bottom - 4) : null;
}

/** The place at a point of the screen: in the text there, on the thing there, else beside the nearest one. `picture`: which of the cell's. */
export function pointAt(sheet: HTMLElement, flow: Flow, x: number, y: number): { point: DocumentPoint; cell?: CellPlace; picture?: number } | null {
  const known = new Map(flow.blocks.map((block) => [block.id, block]));
  const hit = sheet.ownerDocument.elementFromPoint(x, y);
  let element = hit?.closest<HTMLElement>('[data-block]') ?? null;
  if (!element || !sheet.contains(element)) {
    element = null;
    let nearest = { down: Infinity, across: Infinity };
    for (const block of sheet.querySelectorAll<HTMLElement>(':scope > [data-block]:not([data-over])')) {
      const box = block.getBoundingClientRect();
      const now = { down: distance(y, box.top, box.bottom), across: distance(x, box.left, box.right) };
      if (now.down < nearest.down || (now.down === nearest.down && now.across < nearest.across)) { nearest = now; element = block; }
    }
  }
  const block = element && known.get(element.dataset.block!);
  if (!element || !block) return null;
  const box = element.getBoundingClientRect();
  const { id: blockId } = block;
  const end = lengthOf(flow, block);
  // One over the words has no room of its own to be above or under.
  if (element.dataset.over !== undefined) return { point: { blockId, whole: true } };
  if (y < box.top) return { point: { blockId, offset: 0 } };
  if (y > box.bottom) return { point: { blockId, offset: end } };
  if (!flow.text(block)) {
    const cell = hit?.closest<HTMLElement>('[data-cell]')?.dataset.cell?.split(':').map(Number);
    const picture = hit?.closest<HTMLElement>('[data-picture]')?.dataset.picture;
    return { point: { blockId, whole: true }, ...(cell ? { cell: { row: cell[0], column: cell[1] } } : {}), ...(picture ? { picture: Number(picture) } : {}) };
  }
  return { point: { blockId, offset: offsetNear(element, x, y) ?? (y < (box.top + box.bottom) / 2 ? 0 : end) } };
}

/** The words of a text, or of a cell, from `start` to `end` as they are drawn. */
function wordsIn(element: Element, start: number, end: number): Range | null {
  const spans = Array.from(element.querySelectorAll<HTMLElement>('span[data-offset]')).flatMap((span) => {
    const node = span.firstChild;
    const at = Number(span.dataset.offset);
    return node instanceof Text && at < end && at + node.length > start ? [{ node, at }] : [];
  });
  const [first, last] = [spans[0], spans.at(-1)];
  if (!first || !last) return null;
  const range = element.ownerDocument.createRange();
  range.setStart(first.node, Math.max(0, start - first.at));
  range.setEnd(last.node, Math.min(last.node.length, end - last.at));
  return range;
}

type Colour = 'ne-range' | 'ne-found' | 'ne-found-now';
const coloured = () => typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight !== 'undefined';
/**
 * Colours words with the browser's own highlights, by a name all the editors
 * of a page share: each adds its words and takes away its own. Gives how.
 */
function colour(name: Colour, ranges: readonly Range[]): () => void {
  if (!ranges.length) return () => {};
  const shared = CSS.highlights.get(name) ?? new Highlight();
  if (name === 'ne-found-now') shared.priority = 1;
  CSS.highlights.set(name, shared);
  for (const range of ranges) shared.add(range);
  return () => { for (const range of ranges) shared.delete(range); };
}
function mark(name: 'data-selected' | 'data-found', elements: readonly Element[]): () => void {
  for (const element of elements) element.setAttribute(name, '');
  return () => { for (const element of elements) element.removeAttribute(name); };
}

export const cellOn = (sheet: HTMLElement, blockId: string, { row, column }: CellPlace) => blockOf(sheet, blockId)?.querySelector<HTMLTableCellElement>(`[data-cell="${row}:${column}"]`) ?? null;
export const pictureOn = (sheet: HTMLElement, { blockId, cell, picture }: PictureSelection) => cellOn(sheet, blockId, cell)?.querySelector<HTMLElement>(`[data-picture="${picture}"]`) ?? null;
/** How many rows of the table a cell covers: a page that turns in it adds none. */
export const rowsOf = (cell: HTMLElement) => Number(cell.dataset.rows ?? 1);
const cellsOf = (element: HTMLElement) => Array.from(element.querySelectorAll<HTMLElement>('[data-cell]'));

/** Shows a range or cells on the sheet; what a field shows itself is left to it. Gives how to take it away. */
export function paintSelection(sheet: HTMLElement, document: EditorDocument, host: EditorHost, selection: DocumentSelection | null): () => void {
  if (isCellSelection(selection)) {
    const { row, column, rows, columns } = selection.cells;
    const table = blockOf(sheet, selection.blockId);
    return mark('data-selected', table ? cellsOf(table).filter((cell) => {
      const [top, left] = cell.dataset.cell!.split(':').map(Number);
      const { colSpan } = cell as HTMLTableCellElement;
      return top < row + rows && top + rowsOf(cell) > row && left < column + columns && left + colSpan > column;
    }) : []);
  }
  if (isPictureSelection(selection)) {
    const picture = pictureOn(sheet, selection);
    return mark('data-selected', picture ? [picture] : []);
  }
  if (!isRangeSelection(selection)) return () => {};
  const flow = flowOf(document, host);
  const range = rangeIn(flow, selection);
  const words: Range[] = [];
  const things: Element[] = [];
  for (const { block, start, end } of range ? piecesOf(flow, range) : []) {
    const element = blockOf(sheet, block.id);
    if (!element) continue;
    const own = flow.text(block) && coloured() ? wordsIn(element, start, end) : null;
    if (own) words.push(own);
    else if (!flow.text(block) || !coloured()) things.push(element);
  }
  const undo = [colour('ne-range', words), mark('data-selected', things)];
  return () => undo.forEach((run) => run());
}

/** Coloured at once, around the current one: a letter found thousands of times is not worth a slow page. */
const MOST = 400;

/** Shows the words found, the current ones apart. `now`: what shows these, to bring into view. */
export function paintFound(sheet: HTMLElement, matches: readonly FindMatch[], current: number): { now: Range | Element | null; clear: () => void } {
  const placeOf = (match: FindMatch) => {
    const element = blockOf(sheet, match.blockId);
    const { cell } = match;
    return cell ? cellOn(sheet, match.blockId, cell) : element;
  };
  const rangeOf = (match: FindMatch) => { const element = placeOf(match); return element && wordsIn(element, match.start, match.end); };
  const here = matches[current];
  if (!here) return { now: null, clear: () => {} };
  const now = rangeOf(here);
  const from = Math.max(0, Math.min(current - MOST / 2, matches.length - MOST));
  const others = coloured() ? matches.slice(from, from + MOST).flatMap((match) => (match === here ? [] : rangeOf(match) ?? [])) : [];
  const element = placeOf(here);
  const undo = [colour('ne-found', others), coloured() && now ? colour('ne-found-now', [now]) : mark('data-found', element ? [element] : [])];
  return { now: now ?? element, clear: () => undo.forEach((run) => run()) };
}

/** What shows a place of the document. */
function shownAt(sheet: HTMLElement, { blockId, offset }: DocumentPoint): Range | HTMLElement | null {
  const element = blockOf(sheet, blockId);
  return element && offset !== undefined ? wordsIn(element, Math.max(0, offset - 1), Math.max(1, offset)) ?? element : element;
}

/** Whether the line at a place reads from the right. */
export function readsFromRight(sheet: HTMLElement, point: DocumentPoint) {
  const shown = shownAt(sheet, point);
  const element = shown instanceof Range ? shown.startContainer.parentElement : shown;
  return getComputedStyle(element?.closest('[data-paragraph]') ?? sheet).direction === 'rtl';
}

/** What scrolls the sheet; the page itself when nothing else does. */
export function scrollerOf(sheet: HTMLElement): Element {
  for (let at = sheet.parentElement; at && at !== sheet.ownerDocument.body; at = at.parentElement) if (/auto|scroll/u.test(getComputedStyle(at).overflowY)) return at;
  return sheet.ownerDocument.scrollingElement ?? sheet.ownerDocument.documentElement;
}
/** The part of the screen what scrolls shows the sheet in. */
export function viewOf(scroller: Element) {
  const { defaultView: view } = scroller.ownerDocument;
  const tall = view?.innerHeight ?? 0;
  if (scroller === scroller.ownerDocument.scrollingElement) return { top: 0, bottom: tall };
  const box = scroller.getBoundingClientRect();
  return { top: Math.max(0, box.top), bottom: Math.min(tall, box.bottom) };
}

/** Brings something of the sheet into view, no more than needed. `cover`: what stands over the top of the view. */
export function showOn(sheet: HTMLElement, shown: Range | Element | null, cover = 0) {
  const box = shown?.getBoundingClientRect();
  if (!box) return;
  const scroller = scrollerOf(sheet);
  const { top, bottom } = viewOf(scroller);
  const [over, under] = [box.top - top - cover - 12, box.bottom - bottom + 12];
  if (over < 0) scroller.scrollBy({ top: over });
  else if (under > 0) scroller.scrollBy({ top: Math.min(under, over) });
}
export const showPoint = (sheet: HTMLElement, point: DocumentPoint) => showOn(sheet, shownAt(sheet, point));
