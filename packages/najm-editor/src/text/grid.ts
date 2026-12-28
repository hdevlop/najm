import type { CellLook, CellMerge, CellPicture, TableBlock } from '../document/model';
import { cellText, cellsIn, inside, withCellText, type CellArea, type CellPlace } from './cells';
import { joinTexts } from './edit';
import { turnedLines } from './lines';

/**
 * A table's rows, columns and joined cells, changed with all that is said of
 * them: words, look, colours, widths, heights and pictures. Pure: each gives
 * another table, or null when the table cannot be changed so.
 */

/** Shares of the table in per cent, and millimetres. */
export const TABLE_SIZE = { column: 5, rowMin: 4, rowMax: 250, picture: 4 } as const;
/** What a cell's sides take of its width, in millimetres. */
const CELL_SIDES = 4;

type Axis = 'row' | 'column';
const inOrder = (a: CellPlace, b: CellPlace) => a.row - b.row || a.column - b.column;

export const mergeAt = (table: Pick<TableBlock, 'merges'>, at: CellPlace): CellMerge | undefined => table.merges?.find((merge) => inside(merge, at));

/** The cell whose words stand at a place: the joined one that covers it, else itself; within the table. */
export function ownerCell(table: Pick<TableBlock, 'merges' | 'rows' | 'align'>, { row, column }: CellPlace): CellPlace {
  const at = { row: Math.max(0, Math.min(row, table.rows.length - 1)), column: Math.max(0, Math.min(column, table.align.length - 1)) };
  const merge = mergeAt(table, at);
  return merge ? { row: merge.row, column: merge.column } : at;
}

export function blankTable(id: string, rows: number, columns: number, align: TableBlock['align'][number]): TableBlock {
  return { id, kind: 'table', rows: Array.from({ length: rows }, () => Array<string>(columns).fill('')), align: Array(columns).fill(align), header: rows > 1 };
}

/** Each field only when it says something. */
function tidy(table: TableBlock): TableBlock {
  const next = { ...table };
  for (const key of ['merges', 'shading', 'cellLooks', 'formats', 'pictures'] as const) if (!next[key]?.length) delete next[key];
  if (!next.heights || next.heights.every((height) => height === null)) delete next.heights;
  if (!next.widths || next.widths.every((width) => Math.abs(width - 100 / next.widths!.length) < 0.05)) delete next.widths;
  if (!next.borders || next.borders === 'all') delete next.borders;
  return next;
}

/** Widths in per cent that make 100 together, to the tenth, none under the narrowest a column may be. */
export function normalWidths(widths: readonly number[]): number[] {
  const least = Math.min(TABLE_SIZE.column, 100 / widths.length);
  const narrow = new Set<number>();
  let scaled: number[] = [];
  for (let settled = false; !settled;) {
    const wide = widths.reduce((sum, width, column) => (narrow.has(column) ? sum : sum + width), 0);
    const room = 100 - narrow.size * least;
    scaled = widths.map((width, column) => (narrow.has(column) ? least : (width / wide) * room));
    settled = true;
    scaled.forEach((width, column) => { if (!narrow.has(column) && width < least - 1e-9) { narrow.add(column); settled = false; } });
  }
  scaled = scaled.map((width) => Math.round(width * 10) / 10);
  // What rounding left over goes to the last column, or to the widest when the last has none to give.
  const rest = 100 - scaled.reduce((sum, width) => sum + width, 0);
  const at = scaled.at(-1)! + rest >= least ? scaled.length - 1 : scaled.indexOf(Math.max(...scaled));
  scaled[at] = Math.round((scaled[at] + rest) * 10) / 10;
  return scaled;
}
export const widthsOf = ({ widths, align }: Pick<TableBlock, 'widths' | 'align'>) => widths ?? align.map(() => 100 / align.length);

// ---- Rows and columns -------------------------------------------------------

const sizeOf = { row: 'rows', column: 'columns' } as const;

/** A row or a column, empty, before the one at `at`; a joined cell it falls in grows over it. */
export function insertLine(table: TableBlock, axis: Axis, at: number): TableBlock {
  const opened = <T extends CellPlace>(items: readonly T[] = []) => items.map((item) => (item[axis] >= at ? { ...item, [axis]: item[axis] + 1 } : item));
  const size = sizeOf[axis];
  const next: TableBlock = {
    ...table, shading: opened(table.shading), cellLooks: opened(table.cellLooks), formats: opened(table.formats), pictures: opened(table.pictures),
    merges: (table.merges ?? []).map((merge) => (merge[axis] >= at ? { ...merge, [axis]: merge[axis] + 1 } : merge[axis] + merge[size] > at ? { ...merge, [size]: merge[size] + 1 } : merge)),
  };
  if (axis === 'row') return tidy({ ...next, rows: table.rows.toSpliced(at, 0, table.align.map(() => '')), heights: table.heights?.toSpliced(at, 0, null) });
  // It takes half the width of the one it follows.
  const beside = Math.max(0, at - 1);
  const half = widthsOf(table)[beside] / 2;
  return tidy({
    ...next, rows: table.rows.map((cells) => cells.toSpliced(at, 0, '')), align: table.align.toSpliced(at, 0, table.align[beside]),
    widths: table.widths && normalWidths(table.widths.toSpliced(beside, 1, half, half)),
  });
}

/** A row or a column taken away. A joined cell that goes on past it keeps its words; null for the table's last one. */
export function removeLine(table: TableBlock, axis: Axis, at: number): TableBlock | null {
  if ((axis === 'row' ? table.rows : table.align).length < 2) return null;
  const size = sizeOf[axis];
  const merges = table.merges ?? [];
  /** A joined cell that begins here goes on from its next one. */
  const moved = merges.filter((merge) => merge[axis] === at && merge[size] > 1);
  const after = (cell: CellPlace) => ({ row: cell.row, column: cell.column, [axis]: at + 1 });
  const closed = <T extends CellPlace>(items: readonly T[] = []) => {
    const own = (cell: CellPlace) => (item: T) => item.row === cell.row && item.column === cell.column;
    let kept = [...items];
    for (const merge of moved) kept = [...kept.filter((item) => !own(merge)(item) && !own(after(merge))(item)), ...kept.filter(own(merge)).map((item) => ({ ...item, ...after(merge) }))];
    return kept.filter((item) => item[axis] !== at).map((item) => (item[axis] > at ? { ...item, [axis]: item[axis] - 1 } : item)).sort(inOrder);
  };
  const rows = table.rows.map((cells) => [...cells]);
  for (const merge of moved) { const to = after(merge); rows[to.row][to.column] = rows[merge.row][merge.column]; }
  const left = merges.flatMap((merge) => {
    if (merge[axis] + merge[size] <= at) return [merge];
    if (merge[axis] > at) return [{ ...merge, [axis]: merge[axis] - 1 }];
    return merge[size] > 1 ? [{ ...merge, [size]: merge[size] - 1 }] : [];
  }).filter((merge) => merge.rows * merge.columns > 1);
  const next: TableBlock = { ...table, merges: left, shading: closed(table.shading), cellLooks: closed(table.cellLooks), formats: closed(table.formats), pictures: closed(table.pictures) };
  if (axis === 'column') {
    return tidy({ ...next, rows: rows.map((cells) => cells.toSpliced(at, 1)), align: table.align.toSpliced(at, 1), widths: table.widths && normalWidths(table.widths.toSpliced(at, 1)) });
  }
  // The header gone, the row under it takes its place, unless it is joined to the next: a header stands alone.
  return tidy({ ...next, rows: rows.toSpliced(at, 1), heights: table.heights?.toSpliced(at, 1), header: table.header && !left.some((merge) => merge.row === 0 && merge.rows > 1) });
}

/** The cell of a new row or column to write in: the one beside `at`, or the first that no joined one grew over. */
export function freeCell(table: TableBlock, axis: Axis, line: number, at: CellPlace): CellPlace {
  const other = axis === 'row' ? 'column' : 'row';
  const count = axis === 'row' ? table.align.length : table.rows.length;
  const places = Array.from({ length: count }, (_, index) => ({ [axis]: line, [other]: (at[other] + index) % count }) as CellPlace);
  return places.find((place) => !mergeAt(table, place)) ?? ownerCell(table, places[0]);
}

// ---- Joined cells -----------------------------------------------------------

/** Whether cells can be one: two or more, and not the header with the rows under it. */
export const canMerge = (table: TableBlock, { row, rows, columns }: CellArea) => rows * columns > 1 && !(table.header && row === 0 && rows > 1);

/** What the cells had of their own, joined: the first one's place for its words, and the lines around them all. */
function joinedLook(table: TableBlock, area: CellArea): CellLook[] {
  const looks = table.cellLooks ?? [];
  const at = (row: number, column: number) => looks.find((item) => item.row === row && item.column === column);
  const [first, last] = [at(area.row, area.column), { row: area.row + area.rows - 1, column: area.column + area.columns - 1 }];
  const lines = {
    ...pickSide(first?.lines, 'top'), ...pickSide(at(area.row, last.column)?.lines, 'end'),
    ...pickSide(at(last.row, area.column)?.lines, 'bottom'), ...pickSide(first?.lines, 'start'),
  };
  const own = { ...(Object.keys(lines).length ? { lines } : {}), ...(first?.vertical ? { vertical: first.vertical } : {}) };
  return [...looks.filter((item) => !inside(area, item)), ...(Object.keys(own).length ? [{ row: area.row, column: area.column, ...own }] : [])].sort(inOrder);
}
const pickSide = (lines: CellLook['lines'], side: 'top' | 'end' | 'bottom' | 'start') => (lines?.[side] === undefined ? {} : { [side]: lines[side] });

/** The cells as one, as Word joins them: their words in reading order, a paragraph each, with their look, and their pictures. */
export function mergeCells(table: TableBlock, area: CellArea): TableBlock | null {
  if (!canMerge(table, area)) return null;
  const { row, column } = area;
  const written = cellsIn(table, area).filter((at) => table.rows[at.row][at.column].trim()).map((at) => cellText(table, at));
  const others = <T extends CellPlace>(items: readonly T[] = []) => items.filter((item) => !inside(area, item));
  const merged: TableBlock = {
    ...table, rows: table.rows.map((cells, at) => cells.map((words, across) => (inside(area, { row: at, column: across }) ? '' : words))),
    merges: [...others(table.merges), { row, column, rows: area.rows, columns: area.columns }].sort(inOrder), formats: others(table.formats),
    // Its first cell's colour.
    shading: (table.shading ?? []).filter((item) => !inside(area, item) || (item.row === row && item.column === column)),
    cellLooks: joinedLook(table, area),
    pictures: table.pictures?.map((item) => (inside(area, item) ? { ...item, row, column } : item)).sort(inOrder),
  };
  return tidy(written.length ? withCellText(merged, area, written.reduce(joinTexts)) : merged);
}

/** A joined cell back into its cells, its words staying in the first. */
export function splitCell(table: TableBlock, at: CellPlace): TableBlock | null {
  const merge = mergeAt(table, at);
  return merge ? tidy({ ...table, merges: table.merges!.filter((item) => item !== merge) }) : null;
}

// ---- Sizes and look ---------------------------------------------------------

/** A column wider by `by` per cent of the table, the one after it (the one before, for the last) narrower by as much. */
export function resizeColumn(table: TableBlock, column: number, by: number): TableBlock | null {
  const widths = [...widthsOf(table)];
  if (widths.length < 2 || widths[column] === undefined) return null;
  const least = Math.min(TABLE_SIZE.column, ...widths);
  const other = column < widths.length - 1 ? column + 1 : column - 1;
  const change = Math.max(least - widths[column], Math.min(widths[other] - least, by));
  if (Math.abs(change) < 0.05) return null;
  widths[column] += change;
  widths[other] -= change;
  return tidy({ ...table, widths: normalWidths(widths) });
}

/** A row's least height in millimetres, by halves; null: as its words need. */
export function resizeRow(table: TableBlock, row: number, height: number | null): TableBlock {
  const heights = table.heights ?? table.rows.map(() => null);
  return tidy({ ...table, heights: heights.with(row, height === null ? null : Math.round(Math.min(TABLE_SIZE.rowMax, Math.max(TABLE_SIZE.rowMin, height)) * 2) / 2) });
}

export function shadeCells(table: TableBlock, area: CellArea, color: string | null): TableBlock {
  const kept = (table.shading ?? []).filter((item) => !inside(area, item));
  return tidy({ ...table, shading: [...kept, ...(color ? cellsIn(table, area).map((at) => ({ ...at, color })) : [])].sort(inOrder) });
}

/** Columns set to a side, over what their paragraphs and pictures had of their own. */
export function alignColumns(table: TableBlock, { column, columns }: CellArea, side: TableBlock['align'][number]): TableBlock {
  const own = (at: number) => at >= column && at < column + columns;
  return tidy({
    ...table, align: table.align.map((now, at) => (own(at) ? side : now)),
    pictures: table.pictures?.map(({ align, ...item }) => (align && !own(item.column) ? { ...item, align } : item)),
    formats: table.formats?.flatMap((item) => {
      if (!own(item.column) || !item.layout) return [item];
      const { layout, ...rest } = item;
      const left = layout.map(({ align: _align, ...line }) => line).filter((line) => Object.keys(line).length > 1);
      return left.length ? [{ ...rest, layout: left }] : rest.runs ? [rest] : [];
    }),
  });
}

/** Which lines are drawn, over those its cells had of their own. */
export const setBorders = (table: TableBlock, borders: NonNullable<TableBlock['borders']>) =>
  tidy({ ...table, borders, cellLooks: table.cellLooks?.flatMap(({ lines: _lines, ...item }) => (item.vertical ? [item] : [])) });
export const evenWidths = ({ widths: _widths, ...table }: TableBlock): TableBlock => table;
/** Whether the first row can be a header: no joined cell takes it with the rows under it. */
export const headerAllowed = (table: TableBlock) => table.header || !table.merges?.some((merge) => merge.row === 0 && merge.rows > 1);

// ---- Pictures in cells ------------------------------------------------------

export const cellPictures = (table: Pick<TableBlock, 'pictures'>, { row, column }: CellPlace) => table.pictures?.filter((item) => item.row === row && item.column === column) ?? [];

export function withCellPictures(table: TableBlock, { row, column }: CellPlace, pictures: readonly Omit<CellPicture, 'row' | 'column'>[]): TableBlock {
  const others = (table.pictures ?? []).filter((item) => item.row !== row || item.column !== column);
  return tidy({ ...table, pictures: [...others, ...pictures.map((item) => ({ ...item, row, column }))].sort(inOrder) });
}

/** The width a cell gives its pictures in a writing `textWidth` millimetres wide. */
export function cellRoom(table: Pick<TableBlock, 'widths' | 'align' | 'merges'>, at: CellPlace, textWidth: number) {
  const columns = mergeAt(table, at)?.columns ?? 1;
  return (widthsOf(table).slice(at.column, at.column + columns).reduce((sum, width) => sum + width, 0) * textWidth) / 100 - CELL_SIDES;
}

/** A width a cell's picture may have, by half millimetres: in its cell, and no taller than `height`. */
export const cellPictureWidth = (width: number, ratio: number, room: number, height: number) => Math.max(TABLE_SIZE.picture, Math.floor(Math.min(width, room, height * ratio) * 2) / 2);

/** Another table's cells put over this one's, from `at` on; null when they go past it, or either has joined cells there. */
export function fillCells(table: TableBlock, at: CellPlace, source: TableBlock): TableBlock | null {
  const area: CellArea = { ...at, rows: source.rows.length, columns: source.align.length };
  const joined = table.merges?.some((merge) => merge.row < at.row + area.rows && at.row < merge.row + merge.rows && merge.column < at.column + area.columns && at.column < merge.column + merge.columns);
  // One cell takes one, however large it is.
  const single = area.rows * area.columns === 1;
  if ((source.merges && !single) || (joined && !single) || at.row + area.rows > table.rows.length || at.column + area.columns > table.align.length) return null;
  const shown = <T extends CellPlace>(mine: readonly T[] = [], theirs: readonly T[] = []) =>
    [...mine.filter((item) => !inside(area, item)), ...theirs.map((item) => ({ ...item, row: item.row + at.row, column: item.column + at.column }))].sort(inOrder);
  return tidy({
    ...table, rows: table.rows.map((cells, row) => cells.map((words, column) => (inside(area, { row, column }) ? source.rows[row - at.row][column - at.column] : words))),
    formats: shown(table.formats, source.formats), shading: shown(table.shading, source.shading), cellLooks: shown(table.cellLooks, source.cellLooks), pictures: shown(table.pictures, source.pictures),
  });
}

/** The columns in the other order, as a page that reads from the right lays them out. */
export function mirrorTable(table: TableBlock): TableBlock {
  const last = table.align.length - 1;
  const rows = table.rows.map((cells) => cells.toReversed());
  const merges = table.merges?.map((merge) => {
    const column = last - (merge.column + merge.columns - 1);
    // Its words stand in its first cell, on its new first side.
    if (merge.columns > 1) { rows[merge.row][column] = table.rows[merge.row][merge.column]; rows[merge.row][last - merge.column] = ''; }
    return { ...merge, column };
  }).sort(inOrder);
  const turned = <T extends CellPlace>(items?: readonly T[]) => items?.map((item) => ({ ...item, column: last - item.column - ((table.merges?.find((merge) => merge.row === item.row && merge.column === item.column)?.columns ?? 1) - 1) })).sort(inOrder);
  return tidy({ ...table, rows, merges, align: table.align.toReversed(), widths: table.widths?.toReversed(), shading: turned(table.shading), cellLooks: turned(table.cellLooks)?.map((item) => (item.lines ? { ...item, lines: turnedLines(item.lines) } : item)), formats: turned(table.formats), pictures: turned(table.pictures) });
}

/**
 * What a page shows of a table: its rows `from` up to `to` (null: the last),
 * its header above them. A joined cell the page cuts goes on as an empty one.
 */
export function tablePart(table: TableBlock, from: number, to: number | null): TableBlock {
  const head = table.header ? 1 : 0;
  const start = Math.max(from, head);
  const end = to ?? table.rows.length;
  if (start <= head && end >= table.rows.length) return table;
  const line = (row: number) => (row < head ? row : row >= start && row < end ? row - start + head : -1);
  const shown = <T>(list: readonly T[]) => list.filter((_, row) => line(row) >= 0);
  const moved = <T extends { row: number }>(list: readonly T[] | undefined) => list?.flatMap((item) => (line(item.row) < 0 ? [] : [{ ...item, row: line(item.row) }]));
  const { rows, heights, merges, shading, cellLooks, formats, pictures, ...same } = table;
  return tidy({
    ...same, rows: shown(rows), ...(heights ? { heights: shown(heights) } : {}),
    merges: merges?.flatMap((merge) => {
      if (merge.row < head) return [merge];
      const [first, last] = [Math.max(merge.row, start), Math.min(merge.row + merge.rows, end)];
      return last <= first || (last - first) * merge.columns < 2 ? [] : [{ ...merge, row: line(first), rows: last - first }];
    }),
    // What colours a joined cell goes on colouring it.
    shading: [...(moved(shading) ?? []), ...(shading ?? []).flatMap(({ row, column, color }) => {
      const merge = merges?.find((item) => item.row === row && item.column === column);
      return merge && row >= head && row < start && row + merge.rows > start && start < end ? [{ row: head, column, color }] : [];
    })],
    cellLooks: [...(moved(cellLooks) ?? []), ...(cellLooks ?? []).flatMap((look) => {
      const merge = merges?.find((item) => item.row === look.row && item.column === look.column);
      return merge && look.row >= head && look.row < start && look.row + merge.rows > start && start < end ? [{ ...look, row: head }] : [];
    })],
    formats: moved(formats), pictures: moved(pictures),
  });
}
