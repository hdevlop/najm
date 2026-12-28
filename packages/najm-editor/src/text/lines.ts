import type { CellLook, CellSides, TableBlock, TableLine } from '../document/model';
import type { CellPlace } from './cells';

/**
 * The lines a table draws: which (`borders`), how thick and in what colour
 * (`look`), and what one cell has of its own (`cellLooks`). Where two cells
 * meet, the thicker of their two lines is drawn, as in Word.
 */

/** A line nothing is said of, and one of a placed table's. */
const USUAL: TableLine = { width: 0.75, color: '475569' };
const PLACED_COLOR = '222222';
const SIDES = ['top', 'end', 'bottom', 'start'] as const;
type Side = (typeof SIDES)[number];
type Shape = { rows: { length: number } } & Pick<TableBlock, 'align' | 'borders' | 'merges' | 'look' | 'cellLooks' | 'placement'>;

const same = (a: TableLine | null | undefined, b: TableLine | null | undefined) => (a && b ? a.width === b.width && a.color === b.color : !a && !b);
const stronger = (a: TableLine | null | undefined, b: TableLine | null | undefined) => (a && b ? (b.width > a.width ? b : a) : a ?? b ?? null);

/** Which of a table's lines are drawn, each side at its edge or inside it. */
const drawnIn = (borders: NonNullable<TableBlock['borders']>, side: Side, edge: boolean) => {
  const across = side === 'top' || side === 'bottom';
  return borders === 'all' || (borders === 'outside' ? edge : borders === 'rows' && across);
};
const edgeOf = ({ row, column, rows, columns }: DrawnCell, side: Side, tall: number, wide: number) =>
  (side === 'top' ? row === 0 : side === 'bottom' ? row + rows >= tall : side === 'start' ? column === 0 : column + columns >= wide);

/** The line at each side of a cell, null where none is drawn; a joined cell's, by its first place. */
export function cellSides(table: Shape, { row, column }: CellPlace): Required<CellSides<TableLine | null>> {
  const { look, borders = 'all', placement } = table;
  const merge = table.merges?.find((item) => item.row === row && item.column === column);
  const cell = { row, column, rows: merge?.rows ?? 1, columns: merge?.columns ?? 1 };
  const own = table.cellLooks?.find((item) => item.row === row && item.column === column)?.lines;
  const usual = placement ? { ...USUAL, color: placement.color ?? PLACED_COLOR } : USUAL;
  return Object.fromEntries(SIDES.map((side) => {
    const edge = edgeOf(cell, side, table.rows.length, table.align.length);
    const said = own?.[side];
    return [side, said !== undefined ? said : drawnIn(borders, side, edge) ? (edge ? look?.outside : look?.inside) ?? usual : null];
  })) as Required<CellSides<TableLine | null>>;
}

/** A cell as a file draws it: its place, and the line at each side, null or not said where there is none. */
export type DrawnCell = CellPlace & { rows: number; columns: number; lines?: CellSides<TableLine | null>; vertical?: CellLook['vertical'] };
export type DrawnLook = Pick<TableBlock, 'borders' | 'cellLooks'> & Pick<NonNullable<TableBlock['look']>, 'outside' | 'inside' | 'vertical'>;

function mostCommon<T>(items: readonly T[], key: (item: T) => string): T | undefined {
  const counts = new Map<string, { item: T; count: number }>();
  for (const item of items) { const found = counts.get(key(item)); if (found) found.count += 1; else counts.set(key(item), { item, count: 1 }); }
  return Array.from(counts.values()).reduce<{ item: T; count: number } | undefined>((best, next) => (best && best.count >= next.count ? best : next), undefined)?.item;
}

/**
 * Cells drawn one by one, said as a table says them: what most of them have is
 * the table's, and only what differs is a cell's own.
 */
export function describeLook(cells: readonly DrawnCell[], rows: number, columns: number): DrawnLook {
  // Each unit of line between two places, by what is drawn on either side of it.
  const units = new Map<string, TableLine | null>();
  const along = ({ row, column, rows: tall, columns: wide }: DrawnCell, side: Side) => (side === 'top' || side === 'bottom'
    ? Array.from({ length: wide }, (_, index) => `h${side === 'top' ? row : row + tall}:${column + index}`)
    : Array.from({ length: tall }, (_, index) => `v${row + index}:${side === 'start' ? column : column + wide}`));
  for (const cell of cells) for (const side of SIDES) for (const unit of along(cell, side)) units.set(unit, stronger(units.get(unit), cell.lines?.[side]));
  const drawn = cells.map((cell) => ({
    cell,
    sides: SIDES.map((side) => {
      const [first, ...others] = along(cell, side).map((unit) => units.get(unit) ?? null);
      return { side, edge: edgeOf(cell, side, rows, columns), units: others.length + 1, line: others.every((line) => same(line, first)) ? first : cell.lines?.[side] ?? null };
    }),
  }));
  const all = drawn.flatMap(({ sides }) => sides);
  const across = (side: Side) => side === 'top' || side === 'bottom';
  /** Whether most of these lines are there. */
  const most = (picked: typeof all) => picked.reduce((sum, { line, units: count }) => sum + (line ? count : -count), 0) > 0;
  const [ends, sides, between, beside] = [[true, true], [true, false], [false, true], [false, false]].map(([edge, flat]) => most(all.filter((item) => item.edge === edge && across(item.side) === flat)));
  const borders: NonNullable<TableBlock['borders']> = beside || (sides && (between || (ends && all.every((item) => item.edge)))) ? 'all' : between ? 'rows' : ends || sides ? 'outside' : 'none';
  const common = (edge: boolean) => mostCommon(all.flatMap((item) => (item.edge === edge && item.line && drawnIn(borders, item.side, edge) ? Array<TableLine>(item.units).fill(item.line) : [])), ({ width, color }) => `${width} ${color}`);
  const [outside, inside] = [common(true), common(false)];
  const vertical = mostCommon(cells, (cell) => cell.vertical ?? 'top')?.vertical ?? 'top';
  const cellLooks = drawn.flatMap(({ cell, sides: own }): CellLook[] => {
    const lines = Object.fromEntries(own.flatMap(({ side, edge, line }) => (same(line, drawnIn(borders, side, edge) ? (edge ? outside : inside) : null) ? [] : [[side, line]]))) as CellSides<TableLine | null>;
    const upright = cell.vertical ?? 'top';
    const [lined, placed] = [Object.keys(lines).length > 0, upright !== vertical];
    return lined || placed ? [{ row: cell.row, column: cell.column, ...(lined ? { lines } : {}), ...(placed ? { vertical: upright } : {}) }] : [];
  }).sort((a, b) => a.row - b.row || a.column - b.column);
  return {
    ...(borders === 'all' ? {} : { borders }), ...(outside ? { outside } : {}), ...(inside ? { inside } : {}),
    ...(vertical === 'top' ? {} : { vertical }), ...(cellLooks.length ? { cellLooks } : {}),
  };
}

/** The lines of a part of a cell cut in several, one over the other or side by side: only those at the cell's own edges, `sides`. */
export const linesAt = (lines: CellSides<TableLine | null> | undefined, sides: Partial<Record<Side, boolean>>): CellSides<TableLine | null> | undefined =>
  lines && (Object.fromEntries(SIDES.map((side) => [side, sides[side] === false ? null : lines[side] ?? null])) as CellSides<TableLine | null>);
/** A cell inside another's: at the edges they share, the thicker line. */
export const joinedLines = (inner: CellSides<TableLine | null> | undefined, outer: CellSides<TableLine | null> | undefined): CellSides<TableLine | null> | undefined =>
  (inner || outer) && (Object.fromEntries(SIDES.map((side) => [side, stronger(inner?.[side], outer?.[side])])) as CellSides<TableLine | null>);
/** The two sides of a line's direction in each other's place. */
export const turnedLines = <T>({ start, end, ...lines }: CellSides<T>): CellSides<T> => ({ ...lines, ...(end === undefined ? {} : { start: end }), ...(start === undefined ? {} : { end: start }) });
