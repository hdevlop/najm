import type { CellFormat, CellParagraphLayout, ParagraphLayout, TableBlock, TextBlock } from '../document/model';
import { textOf } from '../document/text';
import { formatText, isCharacterCommand, sharedState, textState, toggledOn, type TextCommand, type TextFragment, type TextState } from './edit';

/**
 * A table's cell as a text, so that its words are formatted, searched and
 * replaced as any others. A soft break ends a paragraph in a cell: both are
 * one unit long, so an offset is the same in either.
 */
export type CellPlace = { row: number; column: number };
/** Cells chosen together, merged ones whole. */
export type CellArea = CellPlace & { rows: number; columns: number };

const isAt = ({ row, column }: CellPlace) => (item: CellPlace) => item.row === row && item.column === column;
const inOrder = (a: CellPlace, b: CellPlace) => a.row - b.row || a.column - b.column;

export function cellText(table: TableBlock, at: CellPlace): TextBlock {
  const format = table.formats?.find(isAt(at));
  return {
    id: table.id, kind: 'text', paragraphs: table.rows[at.row][at.column].split('\n'),
    ...(format?.runs ? { runs: format.runs } : {}), ...(format?.layout ? { layout: format.layout } : {}),
  };
}

/** What a cell keeps of a paragraph: nothing of its page, nor a host's annotations. */
const cellLayout = ({ pageBreak: _break, keepNext: _keep, annotations: _annotations, ...layout }: ParagraphLayout): CellParagraphLayout => layout;

export function withCellText(table: TableBlock, at: CellPlace, text: TextFragment): TableBlock {
  const looks = new Map(text.layout?.map(({ index, ...item }) => [index, cellLayout(item)]));
  const layout: NonNullable<CellFormat['layout']> = [];
  let line = 0;
  text.paragraphs.forEach((paragraph, index) => {
    const own = looks.get(index) ?? {};
    const { list: _list, ...next } = own;
    paragraph.split('\n').forEach((_, soft) => {
      const item = soft ? next : own;
      if (Object.keys(item).length) layout.push({ index: line, ...item });
      line++;
    });
  });
  const others = (table.formats ?? []).filter((item) => !isAt(at)(item));
  const formats = text.runs?.length || layout.length
    ? [...others, { row: at.row, column: at.column, ...(text.runs?.length ? { runs: text.runs } : {}), ...(layout.length ? { layout } : {}) }].sort(inOrder) : others;
  const { formats: _formats, ...rest } = table;
  const words = textOf(text.paragraphs).replaceAll('\u2028', '\n');
  return { ...rest, rows: table.rows.map((cells, row) => (row === at.row ? cells.with(at.column, words) : cells)), ...(formats.length ? { formats } : {}) };
}

export const wholeTable = ({ rows, align }: TableBlock): CellArea => ({ row: 0, column: 0, rows: rows.length, columns: align.length });
export const inside = (area: CellArea, { row, column }: CellPlace) => row >= area.row && row < area.row + area.rows && column >= area.column && column < area.column + area.columns;

/** The area with every merged cell it touches whole. */
export function wholeCells(table: TableBlock, area: CellArea): CellArea {
  let { row, column } = area;
  let [bottom, right] = [row + area.rows, column + area.columns];
  for (let grown = true; grown;) {
    grown = false;
    for (const merge of table.merges ?? []) {
      const [mergeBottom, mergeRight] = [merge.row + merge.rows, merge.column + merge.columns];
      if (merge.row >= bottom || mergeBottom <= row || merge.column >= right || mergeRight <= column) continue;
      if (merge.row >= row && merge.column >= column && mergeBottom <= bottom && mergeRight <= right) continue;
      [row, column, bottom, right] = [Math.min(row, merge.row), Math.min(column, merge.column), Math.max(bottom, mergeBottom), Math.max(right, mergeRight)];
      grown = true;
    }
  }
  return { row, column, rows: bottom - row, columns: right - column };
}

/** The cells of an area that have words of their own: a merged one once, by its first. */
export function cellsIn(table: TableBlock, area: CellArea): CellPlace[] {
  return Array.from({ length: area.rows * area.columns }, (_, index) => ({ row: area.row + Math.floor(index / area.columns), column: area.column + (index % area.columns) }))
    .filter((at) => !table.merges?.some((merge) => inside(merge, at) && !isAt(at)(merge)));
}

/** The share of the table's width a cell has, a merged one all of its columns. */
export function cellWidth(table: TableBlock, at: CellPlace): number {
  const columns = table.merges?.find(isAt(at))?.columns ?? 1;
  const widths = table.widths?.slice(at.column, at.column + columns);
  return widths ? widths.reduce((sum, width) => sum + width, 0) / 100 : columns / table.rows[0].length;
}

const whole = (block: TextBlock) => ({ start: 0, end: textOf(block.paragraphs).length });

export function cellsState(table: TableBlock, area: CellArea): TextState {
  const texts = cellsIn(table, area).map((at) => cellText(table, at));
  const worded = texts.filter((text) => textOf(text.paragraphs).trim());
  return sharedState((worded.length ? worded : texts).map((text) => textState(text, whole(text))))!;
}

/** `on`: whether a toggle goes off everywhere; by default, when every word of the area has it. */
export function formatCells(table: TableBlock, area: CellArea, command: TextCommand, on = 'toggle' in command && toggledOn(cellsState(table, area).style, command.toggle)): TableBlock {
  return cellsIn(table, area).reduce((next, at) => {
    const text = cellText(next, at);
    const range = whole(text);
    if (isCharacterCommand(command) && !('clear' in command) && range.start === range.end) return next;
    // On for some only: on for all, as for a selection of words.
    if ('toggle' in command && toggledOn(textState(text, range).style, command.toggle) !== on) return next;
    return withCellText(next, at, formatText(text, range, command));
  }, table);
}

/** The cells emptied, their pictures too; their colour and place kept. */
export function clearCells(table: TableBlock, area: CellArea): TableBlock {
  const pictures = table.pictures?.filter((item) => !inside(area, item));
  const { pictures: _pictures, ...rest } = table;
  return cellsIn(table, area).reduce((next, at) => (next.rows[at.row][at.column] || next.formats?.some(isAt(at)) ? withCellText(next, at, { paragraphs: [''] }) : next),
    pictures?.length ? { ...rest, pictures } : rest);
}

/** The cells as a table of their own. */
export function sliceCells(table: TableBlock, area: CellArea): TableBlock {
  const own = <T extends CellPlace>(items: readonly T[] | undefined) => items?.filter((item) => inside(area, item)).map((item) => ({ ...item, row: item.row - area.row, column: item.column - area.column }));
  const widths = table.widths?.slice(area.column, area.column + area.columns);
  const total = widths?.reduce((sum, width) => sum + width, 0) ?? 0;
  const lists = { merges: own(table.merges), shading: own(table.shading), cellLooks: own(table.cellLooks), formats: own(table.formats), pictures: own(table.pictures) };
  return {
    id: table.id, kind: 'table', rows: table.rows.slice(area.row, area.row + area.rows).map((cells) => cells.slice(area.column, area.column + area.columns)),
    align: table.align.slice(area.column, area.column + area.columns), header: table.header && area.row === 0,
    ...(widths ? { widths: widths.map((width) => (width / total) * 100) } : {}), ...(table.heights ? { heights: table.heights.slice(area.row, area.row + area.rows) } : {}),
    ...(table.borders ? { borders: table.borders } : {}), ...(table.look ? { look: table.look } : {}), ...Object.fromEntries(Object.entries(lists).filter(([, items]) => items?.length)),
  };
}
