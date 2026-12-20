import type { TableBlock } from '../document/model';
import { caretAt, flowOf, isPictureSelection, type CellSelection, type DocumentSelection, type PictureSelection } from '../document/selection';
import { textOf } from '../document/text';
import { cellsIn, wholeTable, type CellPlace } from '../text/cells';
import { mergeAt, ownerCell } from '../text/grid';
import { fieldId, fieldPlace, whole, type EditorSession } from './session';
import { atEdgeLine, fieldParagraphs, readDirected, readRange } from './selection';
import { edgeLine } from './sheet';

/** The keys of a table: from a cell to the next, over several, and out of it. */

type Take = (run: () => void) => void;
type Way = { rows: number; columns: number };

const tableOf = (session: EditorSession, blockId: string) => {
  const block = session.document.blocks.find((item) => item.id === blockId);
  return block?.kind === 'table' ? block : null;
};
const lengthIn = (table: TableBlock, { row, column }: CellPlace) => table.rows[row][column].length;

/** Where an arrow goes: in a table that reads from the right, its next column is on the left. */
function wayOf(key: string, sheet: HTMLElement): Way | null {
  const forward = getComputedStyle(sheet).direction === 'rtl' ? 'arrowleft' : 'arrowright';
  if (key === 'arrowup' || key === 'arrowdown') return { rows: key === 'arrowup' ? -1 : 1, columns: 0 };
  return key === 'arrowleft' || key === 'arrowright' ? { rows: 0, columns: key === forward ? 1 : -1 } : null;
}
/** The cell next to one, past all it covers; null at the table's edge. */
function beside(table: TableBlock, cell: CellPlace, { rows, columns }: Way): CellPlace | null {
  const merge = mergeAt(table, cell);
  const to = { row: cell.row + (rows > 0 ? merge?.rows ?? 1 : rows), column: cell.column + (columns > 0 ? merge?.columns ?? 1 : columns) };
  return table.rows[to.row]?.[to.column] === undefined ? null : ownerCell(table, to);
}

/** A key pressed in a cell's words. */
export function cellKey(session: EditorSession, sheet: HTMLElement, field: HTMLElement, id: string, key: string, shift: boolean, take: Take) {
  const { blockId, cell } = fieldPlace(id);
  const table = tableOf(session, blockId);
  const at = readRange(field);
  if (!table || !cell || !at) return;
  const caret = (to: CellPlace, offset: number): DocumentSelection => ({ blockId, cell: to, start: offset, end: offset });

  if (key === 'tab') {
    const cells = cellsIn(table, wholeTable(table));
    const next = cells.findIndex((item) => item.row === cell.row && item.column === cell.column) + (shift ? -1 : 1);
    // Before the first, the key leaves as anywhere on a page.
    if (next < 0) return;
    take(() => {
      if (next < cells.length) { session.focus({ blockId, cell: cells[next], start: 0, end: lengthIn(table, cells[next]) }); return; }
      if (!session.run({ type: 'table', change: { insert: 'row', at: 'after' } }, caret(cell, 0))) return;
      const grown = tableOf(session, blockId);
      if (grown) session.focus(caret(ownerCell(grown, { row: table.rows.length, column: 0 }), 0));
    });
    return;
  }
  if (key === 'escape') {
    const flow = flowOf(session.document, session.options.host);
    take(() => session.focus(caretAt(flow, { index: flow.blocks.indexOf(table), offset: 1 })));
    return;
  }
  const way = wayOf(key, sheet);
  const native = way && readDirected(field);
  if (!way || !native) return;
  const { length } = textOf(fieldParagraphs(field));
  // At an edge of the words, as they are read: an Arabic cell ends on its left.
  const atEnd = way.rows ? way.rows > 0 : key === (native.rightToLeft ? 'arrowleft' : 'arrowright');
  const across = way.rows && !shift ? atEdgeLine(field, at.start, atEnd) : null;
  if (across === null && (shift ? native.focus : at.start) !== (atEnd ? length : 0)) return;
  if (shift) {
    take(() => {
      const merge = mergeAt(table, cell);
      if (!session.stepCells({ blockId, cells: { ...cell, rows: merge?.rows ?? 1, columns: merge?.columns ?? 1 } }, way.rows, way.columns)) session.focus(whole(blockId));
    });
    return;
  }
  if (at.start !== at.end) return;
  /** Up and down, the caret stays as far across the page. */
  const line = (to: HTMLElement | undefined) => (to && across !== null ? edgeLine(to, across, way.rows > 0) : null);
  const next = beside(table, cell, way);
  if (next) { take(() => session.focus(caret(next, line(session.places.get(fieldId(blockId, next))) ?? (way.rows + way.columns > 0 ? 0 : lengthIn(table, next))))); return; }
  if (!way.rows) return;
  // Out of the table, to the words before or after it.
  const fields = Array.from(sheet.querySelectorAll<HTMLElement>('[data-ne-field]'));
  const own = (item: HTMLElement) => fieldPlace(session.fields.get(item) ?? '').blockId === blockId;
  const out = way.rows < 0 ? fields[fields.findIndex(own) - 1] : fields[fields.findLastIndex(own) + 1];
  if (!out) return;
  const offset = line(out) ?? (way.rows < 0 ? textOf(fieldParagraphs(out)).length : 0);
  take(() => session.focus(session.inField(session.fields.get(out)!, { start: offset, end: offset })));
}

/** A key pressed while cells, or a picture in one, are selected. */
export function heldCellKey(session: EditorSession, sheet: HTMLElement, held: CellSelection | PictureSelection, key: string, shift: boolean, take: Take) {
  const { blockId } = held;
  const table = tableOf(session, blockId);
  if (!table) return;
  const way = wayOf(key, sheet);
  if (way && shift && !isPictureSelection(held)) { take(() => { if (!session.stepCells(held, way.rows, way.columns)) session.focus(whole(blockId)); }); return; }
  if (!way && !['escape', 'home', 'end', 'tab'].includes(key)) return;
  const back = key === 'home' || (way !== null && way.rows + way.columns < 0);
  const cells = isPictureSelection(held) ? [held.cell] : cellsIn(table, held.cells);
  const cell = back || key === 'escape' || key === 'tab' ? cells[0] : cells.at(-1)!;
  const offset = back ? 0 : lengthIn(table, cell);
  take(() => session.focus({ blockId, cell, start: offset, end: offset }));
}
