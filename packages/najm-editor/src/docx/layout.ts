import type { DocumentLimits } from '../document/host';
import type { CellMerge, TableBlock, TableLook } from '../document/model';
import { TABLE_SIZE } from '../text/grid';
import { joinedLines, linesAt, turnedLines, type DrawnCell } from '../text/lines';

/**
 * Word's layouts as tables of a document: a table inside a table joined to the
 * one that holds it, boxes drawn side by side put in a row, in the order the
 * page shows them. Only geometry here: what a cell holds (`C`) is the
 * reader's.
 */
type Borders = NonNullable<TableBlock['borders']>;

/** What stands in one place of a layout: its row, its column, how many it covers. */
export type LayoutCell<C> = { row: number; column: number; rows: number; columns: number; content: C; fill?: string } & Pick<DrawnCell, 'lines' | 'vertical'>;
export type Layout<C> = {
  cells: LayoutCell<C>[];
  rows: number;
  /** Each column's share, together 100. */
  widths: number[];
  heights: (number | null)[];
  borders?: Borders;
  /** The room its cells give their words. */
  padding?: TableLook['padding'];
};

/** A table as it stands inside a cell: its owners' cells, its columns in the direction of the table that holds it, or turned. */
export type InnerTable<C> = Layout<C> & { turned: boolean };
/** What a cell holds, from top to bottom: words (with their pictures), or a table. */
export type CellSegment<C> = { content: C } | { table: InnerTable<C> };
export type OuterCell<C> = Omit<LayoutCell<C>, 'content'> & { segments: CellSegment<C>[] };

/** How far apart, in per cent of the table, two column edges may stand and still be one: a little first, then more. */
const EDGE_TOLERANCE = [1.5, 3, TABLE_SIZE.column] as const;

/**
 * One table in place of a table and those inside its cells: every column edge
 * of any of them is one of its columns', each cell covering those it spans,
 * and a cell shorter than its row goes down to the row's end. Null when that
 * takes more rows or columns than a document's table has.
 */
export function joinTables<C>(outer: Omit<Layout<C>, 'cells'> & { cells: OuterCell<C>[] }, empty: C, limits: Pick<DocumentLimits, 'tableRows' | 'tableColumns'>): Layout<C> | null {
  const edges = [0];
  for (const width of outer.widths) edges.push(edges[edges.length - 1] + width);
  edges[edges.length - 1] = 100;
  const heightOf = (segment: CellSegment<C>) => ('table' in segment ? segment.table.rows : 1);

  // Each outer row as many rows as its tallest cell needs; one going over several rows adds to its last.
  const tall = (cell: OuterCell<C>) => cell.segments.reduce((sum, segment) => sum + heightOf(segment), 0);
  const needed = Array<number>(outer.rows).fill(1);
  for (const cell of outer.cells) if (cell.rows === 1) needed[cell.row] = Math.max(needed[cell.row], tall(cell));
  const roomOf = (cell: OuterCell<C>) => needed.slice(cell.row, cell.row + cell.rows).reduce((sum, rows) => sum + rows, 0);
  for (const cell of outer.cells) {
    const short = tall(cell) - roomOf(cell);
    if (cell.rows > 1 && short > 0) needed[cell.row + cell.rows - 1] += short;
  }
  let rows = 0;
  const starts = needed.map((count) => { rows += count; return rows - count; });
  if (rows > limits.tableRows) return null;

  for (const tolerance of EDGE_TOLERANCE) {
    const lines = [...edges];
    const snap = (at: number) => {
      const near = lines.reduce((best, line) => (Math.abs(line - at) < Math.abs(best - at) ? line : best), lines[0]);
      if (Math.abs(near - at) <= tolerance) return near;
      lines.push(at);
      return at;
    };
    const spans = new Map<InnerTable<C>, number[]>();
    let apart = true;
    for (const cell of outer.cells) {
      const [left, right] = [edges[cell.column], edges[cell.column + cell.columns]];
      for (const segment of cell.segments) {
        if (!('table' in segment)) continue;
        const { table } = segment;
        const own = [left];
        for (const width of table.turned ? [...table.widths].reverse() : table.widths) own.push(own[own.length - 1] + (width / 100) * (right - left));
        own[own.length - 1] = right;
        const snapped = own.map(snap);
        if (snapped.some((line, index) => index > 0 && line <= snapped[index - 1])) apart = false;
        spans.set(table, snapped);
      }
    }
    if (!apart) continue;
    lines.sort((a, b) => a - b);
    if (lines.length - 1 > limits.tableColumns) continue;
    const column = (line: number) => lines.indexOf(line);

    const cells: LayoutCell<C>[] = [];
    const heights: (number | null)[] = Array.from({ length: rows }, () => null);
    outer.heights.forEach((height, row) => { if (needed[row] === 1) heights[starts[row]] = height; });
    for (const cell of outer.cells) {
      const [left, right] = [column(edges[cell.column]), column(edges[cell.column + cell.columns])];
      const room = roomOf(cell);
      let at = starts[cell.row];
      const end = at + room;
      const segments: CellSegment<C>[] = cell.segments.length ? cell.segments : [{ content: empty }];
      segments.forEach((segment, index) => {
        const extra = index === segments.length - 1 ? end - at - heightOf(segment) : 0;
        if ('content' in segment) {
          cells.push({ row: at, column: left, rows: 1 + extra, columns: right - left, content: segment.content, ...(cell.fill ? { fill: cell.fill } : {}), ...(cell.vertical ? { vertical: cell.vertical } : {}),
            ...(cell.lines ? { lines: linesAt(cell.lines, { top: index === 0, bottom: index === segments.length - 1 }) } : {}) });
          at += 1;
          return;
        }
        const { table } = segment;
        const own = spans.get(table)!;
        for (const inner of table.cells) {
          const last = table.widths.length;
          const [from, to] = table.turned ? [last - inner.column - inner.columns, last - inner.column] : [inner.column, inner.column + inner.columns];
          const fill = inner.fill ?? cell.fill;
          // Where it stands at the edge of the cell around it, that cell's line is its own too.
          const around = linesAt(cell.lines, {
            top: index === 0 && inner.row === 0, bottom: index === segments.length - 1 && inner.row + inner.rows === table.rows, start: from === 0, end: to === last,
          });
          const lines = joinedLines(table.turned && inner.lines ? turnedLines(inner.lines) : inner.lines, around);
          cells.push({
            ...(lines ? { lines } : {}), ...(inner.vertical ? { vertical: inner.vertical } : {}),
            row: at + inner.row, rows: inner.rows + (inner.row + inner.rows === table.rows ? extra : 0),
            column: column(own[from]), columns: column(own[to]) - column(own[from]), content: inner.content, ...(fill ? { fill } : {}),
          });
        }
        table.heights.forEach((height, row) => { if (height !== null) heights[at + row] = Math.max(heights[at + row] ?? 0, height); });
        at += table.rows;
      });
    }
    cells.sort((a, b) => a.row - b.row || a.column - b.column);
    return { cells, rows, widths: lines.slice(1).map((line, index) => line - lines[index]), heights, borders: joinedBorders(outer), ...(outer.padding ? { padding: outer.padding } : {}) };
  }
  return null;
}

/** The lines of the one table: those of a table drawn inside; else the outside one's, whose lines would cut what is inside. */
function joinedBorders<C>(outer: Pick<Layout<C>, 'widths' | 'borders'> & { cells: OuterCell<C>[] }): Borders | undefined {
  const inside = outer.cells.flatMap((cell) => cell.segments.flatMap((segment) => ('table' in segment ? [segment.table.borders ?? 'all'] : [])));
  if (inside.some((borders) => borders === 'all' || borders === 'rows')) return undefined;
  return outer.widths.length === 1 && outer.borders !== 'none' ? 'outside' : outer.borders;
}

/**
 * What a layout's cells cover, as a table's merges say it: those of more than
 * one row or column.
 */
export const layoutMerges = <C>(layout: Pick<Layout<C>, 'cells'>): CellMerge[] => layout.cells
  .flatMap(({ row, column, rows, columns }) => (rows * columns > 1 ? [{ row, column, rows, columns }] : []))
  .sort((a, b) => a.row - b.row || a.column - b.column);

/** Lines of words cut into pieces of `most` characters, whole paragraphs each; null when one paragraph alone is too long. */
export function cutLines<L>(lines: readonly L[], length: (line: L) => number, most: number): L[][] | null {
  const pieces: L[][] = [];
  let room = -1;
  for (const line of lines) {
    const long = length(line);
    if (long > most) return null;
    const piece = pieces.at(-1);
    if (piece && long + 1 <= room) { piece.push(line); room -= long + 1; }
    else { pieces.push([line]); room = most - long; }
  }
  return pieces;
}

// ---- Boxes and pictures placed on the page ----------------------------------

/** Where something floats, in millimetres from where its paragraph stands, as far as Word says. */
export type PlacedBox = { x: number; y: number; width: number; height: number };

/** Boxes in the rows the page shows them in: beside one another when each stands at least half as high as the other, from left to right. */
export function visualRows<T>(items: readonly T[], place: (item: T) => PlacedBox | null): T[][] {
  const rows: T[][] = [];
  const placed = items.flatMap((item) => { const box = place(item); return box ? [{ item, box }] : []; }).sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  let row: typeof placed = [];
  const close = () => { if (row.length) rows.push(row.sort((a, b) => a.box.x - b.box.x).map(({ item }) => item)); row = []; };
  for (const next of placed) {
    const beside = row.length > 0 && row.every(({ box }) => {
      const shared = Math.min(box.y + box.height, next.box.y + next.box.height) - Math.max(box.y, next.box.y);
      const across = Math.min(box.x + box.width, next.box.x + next.box.width) - Math.max(box.x, next.box.x);
      return shared >= Math.min(box.height, next.box.height) / 2 && across <= Math.min(box.width, next.box.width) / 4;
    });
    if (!beside) close();
    row.push(next);
  }
  close();
  // What Word gives no place to stands alone, after the others.
  for (const item of items) if (!place(item)) rows.push([item]);
  return rows;
}
