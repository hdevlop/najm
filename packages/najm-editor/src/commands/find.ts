import { lockedBlocks, type EditorHost } from '../document/host';
import type { Block, EditorDocument, TableBlock, TextBlock } from '../document/model';
import { isCellSelection, isGapSelection, isPictureSelection, isRangeSelection, valueOf, type DocumentSelection } from '../document/selection';
import { cellText, cellsIn, wholeTable, withCellText, type CellPlace } from '../text/cells';
import { replaceText, type TextRange } from '../text/edit';
import { findInText, type FindOptions } from '../text/find';

/** Words found: in a text, or in a cell of a table. */
export type FindMatch = TextRange & { blockId: string; cell?: CellPlace };

/** Everywhere the words are, in reading order. A text the host does not know all of is not searched: nothing there could be replaced. */
export function findInDocument(document: EditorDocument, query: string, options: FindOptions = {}, host: EditorHost = {}): FindMatch[] {
  const locked = new Set(lockedBlocks(document, host).map((block) => block.blockId));
  const among = (text: TextBlock, cell?: CellPlace) => findInText(valueOf(text), query, options).map((range): FindMatch => ({ blockId: text.id, ...(cell ? { cell } : {}), ...range }));
  return document.blocks.flatMap((block) => {
    if (block.kind === 'text') return locked.has(block.id) ? [] : among(block);
    return block.kind === 'table' ? cellsIn(block, wholeTable(block)).flatMap((cell) => among(cellText(block, cell), cell)) : [];
  });
}

/** The first match from the selection on, round to the first; -1 with none. */
export function matchFrom({ blocks }: EditorDocument, matches: readonly FindMatch[], selection: DocumentSelection | null): number {
  if (!matches.length || !selection) return matches.length ? 0 : -1;
  const orders = new Map(blocks.map((block, index) => [block.id, index]));
  const order = (id: string | null) => (id === null ? blocks.length : orders.get(id) ?? 0);
  const cells = (cell: CellPlace | undefined) => (cell ? cell.row * 1e6 + cell.column : 0);
  const start: { order: number; at: number; cell?: CellPlace } = isGapSelection(selection) ? { order: order(selection.before), at: 0 }
    : isRangeSelection(selection) ? [selection.anchor, selection.focus].map((point) => ({ order: order(point.blockId), at: point.offset ?? 0 })).sort((a, b) => a.order - b.order || a.at - b.at)[0]
      : { order: order(selection.blockId), at: isCellSelection(selection) || isPictureSelection(selection) ? 0 : selection.start, cell: isCellSelection(selection) ? selection.cells : selection.cell };
  return Math.max(0, matches.findIndex((match) => {
    const by = order(match.blockId) - start.order || cells(match.cell) - cells(start.cell);
    return by > 0 || (by === 0 && match.start >= start.at);
  }));
}

const sameCell = (a?: CellPlace, b?: CellPlace) => a?.row === b?.row && a?.column === b?.column;
export const sameMatch = (a: FindMatch, b: FindMatch) => a.blockId === b.blockId && a.start === b.start && a.end === b.end && sameCell(a.cell, b.cell);

/** Every match replaced, its words keeping their look. `left`: how many a cell had no room for. */
export function replaceMatches(blocks: readonly Block[], matches: readonly FindMatch[], text: string, cellCharacters: number): { blocks: Block[]; replaced: number; left: number } {
  const groups = new Map<string, FindMatch[]>();
  for (const match of matches) {
    const own = groups.get(match.blockId);
    if (own) own.push(match); else groups.set(match.blockId, [match]);
  }
  let replaced = 0;
  // The last first: each of the others stays in its place.
  const inText = (block: TextBlock, own: readonly FindMatch[], most = Infinity) => own.reduceRight((next, match) => {
    if (valueOf(next).length - (match.end - match.start) + text.length > most) return next;
    replaced++;
    return replaceText(next, match, text);
  }, block);
  const inTable = (table: TableBlock, own: readonly FindMatch[]) => cellsIn(table, wholeTable(table)).reduce((next, cell) => {
    const here = own.filter((match) => sameCell(match.cell, cell));
    if (!here.length) return next;
    const before = cellText(next, cell);
    const after = inText(before, here, cellCharacters);
    return after === before ? next : withCellText(next, cell, after);
  }, table);
  const next = blocks.map((block) => {
    const own = groups.get(block.id);
    if (!own) return block;
    return block.kind === 'text' ? inText(block, own) : block.kind === 'table' ? inTable(block, own) : block;
  });
  return { blocks: next, replaced, left: matches.length - replaced };
}
