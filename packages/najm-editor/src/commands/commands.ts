import { checkChange, checkDocument, type Problem } from '../document/check';
import { DEFAULT_LIMITS, copyBlocks, copyJson, defined, lockedBlocks, randomId, sameJson, type EditorHost } from '../document/host';
import { pageGeometry, type Block, type DocumentPage, type EditorDocument, type ImageBlock, type Json, type TableBlock, type TextBlock, type TextStyle } from '../document/model';
import {
  caretAt, flowOf, isCellSelection, isGapSelection, isPictureSelection, isRangeSelection, isTextSelection, piecesOf, rangeIn, settleSelection, textAt, valueOf,
  type DocumentSelection, type Flow, type Piece,
} from '../document/selection';
import { caretStop } from '../document/text';
import { cellText, cellWidth, cellsIn, cellsState, clearCells, formatCells, sliceCells, wholeCells, wholeTable, withCellText } from '../text/cells';
import { blankTable, cellPictures } from '../text/grid';
import { breakInto, breakPage, formatText, nextStyle, isCharacterCommand, paragraphsReached, plainText, replaceText, sharedState, sliceText, textState, toggledOn, withoutLayout, type ParagraphStyle, type TextCommand, type TextState } from '../text/edit';
import type { FindOptions } from '../text/find';
import { copyPieces, putBlocks, putWords, removeRange, wordsOf, type Changed, type DocumentContent } from './content';
import { findInDocument, replaceMatches, sameMatch, type FindMatch } from './find';
import { placeBlock, placeOf, type BlockPlace } from './move';
import { changePicture, changeTable, frame, inCell, isInCell, move, newPicture, overCells, placedPicture, putInCells, putPicture, type Outcome, type PictureChange, type TableChange } from './objects';

export type EditorCommand =
  /**
   * Written over the selection, a line feed as a new paragraph. `style`: the
   * words' own, else the one they go on with. `typed`: one key of several,
   * undone with them; `pasted`: they come from a copy.
   */
  | { type: 'insertText'; text: string; style?: TextStyle; typed?: boolean; pasted?: boolean }
  /** Blocks, or words with their look, put over the selection. */
  | { type: 'insertContent'; content: DocumentContent }
  /** The selection taken away; with a caret, the character before it (-1) or after it (1). */
  | { type: 'delete'; direction?: 1 | -1; typed?: boolean }
  | { type: 'format'; format: TextCommand }
  /** Enter: a new paragraph; on an empty item of a list, the list's end. */
  /** `styles`: the ones offered; at the end of a paragraph in one of them, the new paragraph is in the style it names next. */
  | { type: 'breakParagraph'; styles?: readonly ParagraphStyle[] }
  /** What follows the caret begins a new page; at the start of one that does, it no longer does. */
  | { type: 'breakPage' }
  /** Every place the words are found, or `only` that one. */
  | { type: 'replace'; query: string; options?: FindOptions; text: string; only?: FindMatch }
  /** An empty table after what is selected, the caret in its first cell. */
  | { type: 'insertTable'; rows: number; columns: number; header?: boolean }
  /** A picture after what is selected, or in the cell. `ratio`: its width over its height; `width`: in millimetres, the page's at most. `to`: at that place of the page instead, `inset` exactly where it stands there. */
  | { type: 'insertImage'; src: string; ratio: number; width?: number; align?: ImageBlock['align']; to?: BlockPlace; inset?: { left: number; top: number } }
  /** `blockId`: that table, wherever the selection is. */
  | { type: 'table'; change: TableChange; blockId?: string }
  | { type: 'picture'; change: PictureChange }
  /**
   * The paragraphs selected in a frame, Word's « Box » border, as a table of
   * one cell, `shade` its colour (six hexadecimal digits); `on: false`, the
   * words of the frame, or of any table of one cell, back as paragraphs.
   */
  | { type: 'frame'; on: boolean; shade?: string }
  /**
   * The thing selected, or `blockId`, a paragraph or a thing up (-1) or down
   * (1), or to a place; with words selected, their paragraphs up or down.
   * `side`: where a picture goes across the page; `inset`: exactly where it stands there.
   */
  | { type: 'move'; to: 1 | -1 | BlockPlace; blockId?: string; side?: ImageBlock['align']; inset?: { left: number; top: number } }
  /** The sheet's size, sides, running lines and numbers: what is said of them, the rest as it was. `undefined`: the usual. */
  | { type: 'page'; page: Partial<DocumentPage> }
  /** Another document in the place of this one, its page and language with it, the caret at its start: one change, undone as any other. Refused when it would drop a block that must stay. */
  | { type: 'replaceDocument'; document: EditorDocument }
  /**
   * A block of the host's with other data, checked as any: one step to undo.
   * `typing`: changes of one name made soon after one another, as letters in
   * a field of it, are undone together.
   */
  | { type: 'extension'; blockId: string; data: Json; typing?: string };

export type DocumentOperation = 'write' | 'delete' | 'paste' | 'format' | 'replace' | 'insert' | 'table' | 'picture' | 'move' | 'page' | 'import' | 'extension';

/**
 * Why a command changes nothing. `selection`: there is none, or what it stood
 * on is gone; `place`: this cannot be put there; `kept`: a block its host does
 * not let go; `locked`: a block the host does not know; `limit`: more than a
 * document holds; `invalid`: it would not be a document; `stale`: the document
 * changed since what it was about; `empty`: there is nothing to put;
 * `unreadable`: a copy holds only what cannot be read, as a picture another
 * program names by its file.
 */
export type RefusalReason = 'selection' | 'place' | 'kept' | 'locked' | 'limit' | 'invalid' | 'stale' | 'empty' | 'unreadable';
export type Refusal = { reason: RefusalReason; problems: readonly Problem[] };

export type CommandResult =
  | {
    status: 'done'; document: EditorDocument; selection: DocumentSelection; operation: DocumentOperation;
    /** Names writing that may go on: what is typed next, soon and at the same place, is undone with it. */
    typing?: string;
    /** How many places took the new words, and how many had no room for them. */
    replaced?: number; left?: number;
  }
  /** The document is the same; the selection may not be. */
  | { status: 'unchanged'; selection: DocumentSelection }
  | ({ status: 'refused' } & Refusal);

const refused = (reason: RefusalReason, problems: readonly Problem[] = []): CommandResult => ({ status: 'refused', reason, problems });
const chosen = ({ id: blockId }: Block): DocumentSelection => ({ anchor: { blockId, whole: true }, focus: { blockId, whole: true } });

/** Every block a selection reaches, with what is taken of it. */
function reached(flow: Flow, selection: DocumentSelection): Piece[] {
  if (isRangeSelection(selection)) { const range = rangeIn(flow, selection); return range ? piecesOf(flow, range) : []; }
  if (isGapSelection(selection)) return [];
  const block = flow.blocks.find((item) => item.id === selection.blockId);
  return block ? [isTextSelection(selection) ? { block, start: selection.start, end: selection.end } : { block, start: 0, end: 1 }] : [];
}

/** A block the host knows how to change. */
function extensionOf(block: Block, host: EditorHost) {
  const known = block.kind === 'extension' ? defined(host.extensions, block.type) : undefined;
  return block.kind === 'extension' && known?.version === block.version ? { block, known } : null;
}
function removable(block: Block, host: EditorHost) {
  const own = extensionOf(block, host);
  if (!own?.known.removable) return true;
  // A host whose answer fails has not let it go.
  try { return own.known.removable(own.block.data); } catch { return false; }
}

/** What a block the host does not let go must still be after a change: the same block of the same type, by its id. */
function kept(before: readonly Block[], after: readonly Block[], host: EditorHost): number {
  const now = new Map(after.map((block) => [block.id, block]));
  return before.findIndex((block) => {
    const same = now.get(block.id);
    // Gone, or another block in its place under its id: of another type, or of a version the host
    // does not know, which nothing could change again.
    return (!same || same.kind !== block.kind || (block.kind === 'extension' && (same.kind !== 'extension' || same.type !== block.type || !extensionOf(same, host)))) && !removable(block, host);
  });
}

/**
 * The first of the host's blocks that a change leaves somewhere it says it
 * cannot stand: one new or moved, or one that stood well and no longer does
 * for what changed around it. -1 when there is none. One that stood wrong
 * before, as a document came, stops nothing else.
 */
function misplaced(before: EditorDocument, after: EditorDocument, host: EditorHost): number {
  const was = new Map(before.blocks.map((block, index) => [block.id, index]));
  // A host whose answer fails has not let it stand there.
  const stands = (document: EditorDocument, index: number, place: (document: EditorDocument, index: number) => boolean) => { try { return place(document, index); } catch { return false; } };
  return after.blocks.findIndex((block, index) => {
    const own = extensionOf(block, host);
    if (!own?.known.place || stands(after, index, own.known.place)) return false;
    const at = was.get(block.id);
    const old = at === undefined ? undefined : before.blocks[at];
    return old?.kind !== 'extension' || old.type !== own.block.type || stands(before, at!, own.known.place);
  });
}

/**
 * A command on a document and a selection in it. Both are values, never
 * changed: the document given is the revision it is about, and the result
 * holds the next one with the selection it leaves. All or nothing: a change
 * the document or its host does not take is refused, with why.
 */
export function applyCommand(document: EditorDocument, at: DocumentSelection | null, command: EditorCommand, host: EditorHost = {}): CommandResult {
  const newId = host.newId ?? randomId;
  const flow = flowOf(document, host);
  const { blocks } = document;

  const done = (next: readonly Block[], selection: DocumentSelection, operation: DocumentOperation, more: { typing?: string; replaced?: number; left?: number } = {}, base = document): CommandResult => {
    const after: EditorDocument = { ...base, blocks: [...next] };
    const index = kept(blocks, next, host);
    if (index >= 0) return refused('kept', [{ path: `blocks[${index}]`, blockId: blocks[index].id, code: 'locked', message: 'is kept by its application' }]);
    const placing = misplaced(document, after, host);
    if (placing >= 0) return refused('place', [{ path: `blocks[${placing}]`, blockId: next[placing].id, code: 'value', message: 'cannot stand there, its application says' }]);
    const problems = checkChange(document, after, host);
    if (problems.length) return refused(problems[0].code === 'limit' || problems[0].code === 'locked' ? problems[0].code : 'invalid', problems);
    return { status: 'done', document: after, selection, operation, ...more };
  };
  const placed = ({ blocks: next, place }: Changed, operation: DocumentOperation, typing?: string) => {
    const caret = caretAt({ ...flow, blocks: next }, place);
    return done(next, caret, operation, typing && isTextSelection(caret) ? { typing: `${typing}:${caret.blockId}` } : {});
  };

  if (command.type === 'replaceDocument') {
    const { document: other } = command;
    // Read whole before it is looked into: it comes from outside.
    const problems = checkDocument(other, host);
    if (problems.length) return refused(problems[0].code === 'limit' ? 'limit' : 'invalid', problems);
    return done(other.blocks, caretAt(flowOf(other, host), { index: 0, offset: 0 }), 'import', {}, other);
  }
  if (command.type === 'extension') {
    const index = blocks.findIndex((block) => block.id === command.blockId);
    const block = blocks[index];
    if (block?.kind !== 'extension') return refused('selection');
    if (!extensionOf(block, host)) return refused('locked');
    const where = settleSelection(document, at, host) ?? chosen(block);
    if (sameJson(block.data, command.data)) return { status: 'unchanged', selection: where };
    return done(blocks.with(index, { ...block, data: copyJson(command.data) }), where, 'extension', command.typing ? { typing: `extension:${block.id}:${command.typing}` } : {});
  }
  if (command.type === 'replace') {
    const { query, options, only } = command;
    const found = findInDocument(document, query, options, host);
    // Looked for again in the document as it is: offsets found in another one are another text's.
    const matches = only ? found.filter((match) => sameMatch(match, only)) : found;
    if (!matches.length) return refused(only ? 'stale' : 'empty');
    const text = command.text.replace(/[\r\n\t\0\u2028\u2029]+/gu, ' ');
    const { blocks: next, replaced, left } = replaceMatches(blocks, matches, text, host.limits?.cellCharacters ?? DEFAULT_LIMITS.cellCharacters);
    if (!replaced) return refused('limit');
    const [{ blockId, cell, start }] = matches;
    const after = start + text.length;
    const there: DocumentSelection = cell ? { blockId, cell, start: after, end: after } : { blockId, start: after, end: after };
    return done(next, (only ? null : settleSelection({ ...document, blocks: next }, at, host)) ?? there, 'replace', { replaced, left });
  }

  // The sheet is nowhere in the words: with nothing selected, the caret is at their start.
  const selection = settleSelection(document, at, host) ?? (command.type === 'page' ? caretAt(flow, { index: 0, offset: 0 }) : null);
  if (!selection) return refused('selection');
  const unchanged: CommandResult = { status: 'unchanged', selection };
  const context = { document, flow, host, newId };
  const become = (outcome: Outcome): CommandResult => {
    if (typeof outcome === 'string') return refused(outcome);
    if (!('blocks' in outcome)) return { status: 'unchanged', selection: outcome.selection };
    const { blocks: next, selection: where, operation, typing } = outcome;
    return done(next, where, operation, typing ? { typing } : {});
  };
  switch (command.type) {
    case 'page': {
      const line = (text: string | undefined) => text?.replace(/[\r\n\t\0\u2028\u2029]+/gu, ' ').trim() || undefined;
      const said = { ...command.page, ...('header' in command.page ? { header: line(command.page.header) } : {}), ...('footer' in command.page ? { footer: line(command.page.footer) } : {}) };
      const page = Object.fromEntries(Object.entries({ ...document.page, ...said }).filter(([, value]) => value !== undefined)) as unknown as DocumentPage;
      if (page.header !== document.page.header && !('headerTable' in command.page)) {
        delete page.headerTable;
        delete page.headerOffset;
      }
      return sameJson(page, document.page) ? unchanged : done(blocks, selection, 'page', {}, { ...document, page });
    }
    case 'table': return become(changeTable(context, selection, command.change, command.blockId));
    case 'picture': return become(changePicture(context, selection, command.change));
    case 'frame': return become(frame(context, selection, command));
    case 'move': return become(move(context, selection, command));
    case 'insertTable': case 'insertImage': {
      if (command.type === 'insertImage' && command.to) {
        const place = placeOf(flow, command.to);
        if (!place) return refused('place');
        const image = placedPicture(newPicture(document, newId(), command), { side: command.align, inset: command.inset }, pageGeometry(document.page));
        const next = [...blocks, image];
        return done(placeBlock({ ...flow, blocks: next }, blocks.length, place, newId) ?? next, chosen(image), 'insert');
      }
      const inTable = isInCell(selection) || isCellSelection(selection);
      if (command.type === 'insertImage' && inTable) return become(putPicture(context, selection, command));
      if (inTable) return refused('place');
      if (command.type === 'insertTable' && !(command.rows >= 1 && command.columns >= 1 && Number.isInteger(command.rows) && Number.isInteger(command.columns))) return refused('invalid');
      // Beside what is selected, never over it.
      const range = isRangeSelection(selection) ? rangeIn(flow, selection) : null;
      const caret: DocumentSelection = range ? caretAt(flow, range.to) : isTextSelection(selection) ? { ...selection, start: selection.end } : selection;
      const rightToLeft = /^(?:ar|fa|he|ps|ur)\b/iu.test(document.language);
      const block = command.type === 'insertImage' ? newPicture(document, 'new', command) : blankTable('new', command.rows, command.columns, rightToLeft ? 'right' : 'left');
      if (block.kind === 'image' && command.type === 'insertImage' && command.align) block.align = command.align;
      if (block.kind === 'table' && command.type === 'insertTable' && command.header !== undefined) block.header = command.header;
      const result = applyCommand(document, caret, { type: 'insertContent', content: { blocks: [block] } }, host);
      if (result.status !== 'done') return result;
      const before = new Set(blocks.map((item) => item.id));
      const { id } = result.document.blocks.find((item) => item.kind === block.kind && !before.has(item.id))!;
      return { ...result, operation: 'insert', selection: block.kind === 'image' ? chosen({ ...block, id }) : { blockId: id, cell: { row: 0, column: 0 }, start: 0, end: 0 } };
    }
  }
  if (isInCell(selection)) return become(inCell(context, selection, command));
  const index = isRangeSelection(selection) || isGapSelection(selection) ? -1 : blocks.findIndex((block) => block.id === selection.blockId);
  const text = isTextSelection(selection) ? flow.text(blocks[index]) : null;
  const gap = !isGapSelection(selection) ? -1 : selection.before === null ? blocks.length : blocks.findIndex((block) => block.id === selection.before);
  const range = isRangeSelection(selection) ? rangeIn(flow, selection) : null;
  // Brought back to where it began: a caret.
  if (range && !piecesOf(flow, range).length) return applyCommand(document, caretAt(flow, range.from), command, host);

  switch (command.type) {
    case 'insertText': {
      const words = plainText(command.text);
      const typing = command.typed && !words.includes('\n') ? 'write' : undefined;
      const operation = command.pasted ? 'paste' : 'write';
      if (!words) return applyCommand(document, selection, { type: 'delete' }, host);
      if (range) return placed(removeRange(flow, range, newId, words, command.style), operation, typing);
      if (text && isTextSelection(selection)) {
        return placed({ blocks: blocks.with(index, replaceText(text, selection, words, command.style)), place: { index, offset: selection.start + words.length } }, operation, typing);
      }
      if (gap >= 0) {
        const block = replaceText({ id: newId(), kind: 'text', paragraphs: [''] }, { start: 0, end: 0 }, words, command.style);
        return placed({ blocks: blocks.toSpliced(gap, 0, block), place: { index: gap, offset: words.length } }, operation, typing);
      }
      const table = blocks[index];
      if (!isCellSelection(selection) || table.kind !== 'table') return refused('selection');
      const { first, style, cleared } = overCells(table, selection.cells);
      const written = withCellText(cleared, first, replaceText(cellText(cleared, first), { start: 0, end: 0 }, words, command.style ?? style));
      const caret = { blockId: table.id, cell: first, start: words.length, end: words.length };
      return done(blocks.with(index, written), caret, operation, typing ? { typing: `${typing}:${table.id}:${first.row}:${first.column}` } : {});
    }

    case 'insertContent': {
      const { blocks: copies, left } = copyBlocks(command.content.blocks, host);
      if (left.length) return refused('locked');
      if (!copies.length) return refused('empty');
      const content: DocumentContent = { ...command.content, blocks: copies };
      const words = wordsOf(content);
      if (isCellSelection(selection)) {
        const table = blocks[index];
        if (table.kind !== 'table') return refused('selection');
        const { first, cleared } = overCells(table, selection.cells);
        const put = putInCells(document, cleared, { blockId: table.id, cell: first, start: 0, end: 0 }, content);
        return put ? done(blocks.with(index, put.table), put.selection, 'paste') : refused('place');
      }
      // What was selected goes first, as a part of the same change.
      const opened = range && removeRange(flow, range, newId);
      const list: Flow = opened ? { ...flow, blocks: opened.blocks } : flow;
      const caret = opened ? caretAt(list, opened.place) : selection;
      if (isGapSelection(caret)) {
        const before = caret.before === null ? list.blocks.length : list.blocks.findIndex((block) => block.id === caret.before);
        return placed(putBlocks(list, { index: before }, content, newId), 'paste');
      }
      if (!isTextSelection(caret)) return refused('selection');
      const place = list.blocks.findIndex((block) => block.id === caret.blockId);
      const target = list.text(list.blocks[place]);
      if (!target || !words) return placed(putBlocks(list, { index: place, range: caret }, content, newId), 'paste');
      const put = putWords(target, caret, words);
      return placed({ blocks: list.blocks.with(place, put.text), place: { index: place, offset: put.caret } }, 'paste');
    }

    case 'delete': {
      const typing = command.typed ? 'delete' : undefined;
      if (range) return placed(removeRange(flow, range, newId), 'delete');
      if (isCellSelection(selection)) {
        const table = blocks[index];
        if (table.kind !== 'table') return refused('selection');
        const next = clearCells(table, wholeCells(table, selection.cells));
        return sameJson(next, table) ? unchanged : done(blocks.with(index, next), selection, 'delete');
      }
      const { direction } = command;
      if (!text || !isTextSelection(selection)) {
        const beside = direction && blocks[direction < 0 ? gap - 1 : gap];
        return beside ? { status: 'unchanged', selection: chosen(beside) } : unchanged;
      }
      let { start, end } = selection;
      const value = valueOf(text);
      if (start === end && direction) [start, end] = direction < 0 ? [caretStop(value, start, -1), end] : [start, caretStop(value, end, 1)];
      if (start !== end) return placed({ blocks: blocks.with(index, replaceText(text, { start, end }, '')), place: { index, offset: start } }, 'delete', typing);
      const beside = direction && blocks[index + direction];
      if (!beside) return unchanged;
      // At the edge of a text: it is joined to the next one, or the thing there is chosen, for the same key to delete.
      if (flow.text(beside)) {
        const one = direction < 0 ? index - 1 : index;
        return placed(removeRange(flow, { from: { index: one, offset: valueOf(flow.text(blocks[one])!).length }, to: { index: one + 1, offset: 0 } }, newId), 'delete', typing);
      }
      if (!value && !text.layout?.length) return placed({ blocks: blocks.toSpliced(index, 1), place: direction < 0 ? { index: index - 1, offset: 1 } : { index, offset: 0 } }, 'delete');
      return { status: 'unchanged', selection: chosen(beside) };
    }

    case 'format': {
      const { format } = command;
      if (gap >= 0) {
        // Where a text would begin: it begins with that paragraph's look. A character's waits for the words.
        if (isCharacterCommand(format)) return unchanged;
        const block = formatText({ id: newId(), kind: 'text', paragraphs: [''] }, { start: 0, end: 0 }, format);
        return block.layout ? placed({ blocks: blocks.toSpliced(gap, 0, block), place: { index: gap, offset: 0 } }, 'format') : unchanged;
      }
      const now = selectionState(document, selection, host);
      const on = 'toggle' in format && Boolean(now && toggledOn(now.style, format.toggle));
      const many = isRangeSelection(selection);
      const changed = new Map<Block, Block>();
      for (const { block, start, end } of reached(flow, selection)) {
        const words = flow.text(block);
        const own = extensionOf(block, host);
        if (words) {
          if (many && isCharacterCommand(format) && !('clear' in format) && !valueOf(words).slice(start, end).trim()) continue;
          // On for some only: on for all, as for a selection of words.
          if (many && 'toggle' in format && toggledOn(textState(words, { start, end }).style, format.toggle) !== on) continue;
          changed.set(block, formatText(words, { start, end }, format));
        } else if (block.kind === 'table') {
          changed.set(block, formatCells(block, isCellSelection(selection) ? wholeCells(block, selection.cells) : wholeTable(block), format, on));
        } else if (own?.known.format) {
          let data: Json;
          try { data = own.known.format(own.block.data, format); } catch { continue; }
          changed.set(block, { ...own.block, data });
        }
      }
      const next = blocks.map((block) => { const other = changed.get(block); return other && !sameJson(other, block) ? other : block; });
      return next.some((block, place) => block !== blocks[place]) ? done(next, selection, 'format') : unchanged;
    }

    case 'breakParagraph': {
      if (text && isTextSelection(selection) && selection.start === selection.end) {
        const value = valueOf(text);
        const { start } = selection;
        const empty = (!start || value[start - 1] === '\n') && (start === value.length || value[start] === '\n');
        if (empty && textState(text, selection).paragraph.list) return applyCommand(document, selection, { type: 'format', format: { paragraph: { list: undefined } } }, host);
        const next = command.styles && nextStyle(text, start, command.styles);
        if (next) return placed({ blocks: blocks.with(index, breakInto(text, start, next, command.styles!)), place: { index, offset: start + 1 } }, 'write');
      }
      return applyCommand(document, selection, { type: 'insertText', text: '\n' }, host);
    }

    case 'breakPage': {
      if (text && isTextSelection(selection)) {
        const { block, caret } = breakPage(text, selection);
        return placed({ blocks: blocks.with(index, block), place: { index, offset: caret } }, 'format');
      }
      if (gap < 0) return refused('place');
      const block = formatText({ id: newId(), kind: 'text', paragraphs: [''] }, { start: 0, end: 0 }, { paragraph: { pageBreak: true } });
      return placed({ blocks: blocks.toSpliced(gap, 0, block), place: { index: gap, offset: 0 } }, 'format');
    }
  }
}

/** What a bar shows of a selection: the look its words share. Null where it has none. */
export function selectionState(document: EditorDocument, at: DocumentSelection | null, host: EditorHost = {}): TextState | null {
  const selection = settleSelection(document, at, host);
  if (!selection) return null;
  if (isGapSelection(selection)) return { style: {}, paragraph: {} };
  const flow = flowOf(document, host);
  if (isPictureSelection(selection)) return null;
  if (isTextSelection(selection) && selection.cell) { const text = textAt(flow, selection); return text && textState(text, selection); }
  const pieces = reached(flow, selection);
  const worded = ({ block, start, end }: Piece) => {
    const words = flow.text(block);
    return words ? /\S/u.test(valueOf(words).slice(start, end)) : block.kind === 'table' && block.rows.some((cells) => cells.some((cell) => cell.trim()));
  };
  const read = isRangeSelection(selection) && pieces.some(worded) ? pieces.filter(worded) : pieces;
  return sharedState(read.flatMap(({ block, start, end }) => {
    const words = flow.text(block);
    if (words) return [textState(words, { start, end })];
    return block.kind === 'table' ? [cellsState(block, isCellSelection(selection) ? wholeCells(block, selection.cells) : wholeTable(block))] : [];
  }));
}

/** A paragraph a command would reach: the text it is in, its place there, and for a cell's the share of the writing width it has. */
export type ReachedParagraph = { block: TextBlock; index: number; share?: number; borders?: TableBlock['borders'] };

/** Every paragraph a `format` of paragraphs would change, in order. */
export function selectedParagraphs(document: EditorDocument, at: DocumentSelection | null, host: EditorHost = {}): ReachedParagraph[] {
  const selection = settleSelection(document, at, host);
  if (!selection || isGapSelection(selection) || isPictureSelection(selection)) return [];
  const flow = flowOf(document, host);
  const every = (block: TextBlock, range = { start: 0, end: valueOf(block).length }, share?: number, borders?: TableBlock['borders']) =>
    paragraphsReached(block, range).map((index) => ({ block, index, ...(share ? { share, borders } : {}) }));
  if (isTextSelection(selection) && selection.cell) {
    const table = flow.blocks.find((block) => block.id === selection.blockId);
    const text = textAt(flow, selection);
    return text && table?.kind === 'table' ? every(text, selection, cellWidth(table, selection.cell), table.borders) : [];
  }
  return reached(flow, selection).flatMap(({ block, start, end }) => {
    const words = flow.text(block);
    if (words) return every(words, { start, end });
    if (block.kind !== 'table') return [];
    return cellsIn(block, isCellSelection(selection) ? wholeCells(block, selection.cells) : wholeTable(block)).flatMap((place) => every(cellText(block, place), undefined, cellWidth(block, place), block.borders));
  });
}

/** How many of each thing a selection takes, to say it. */
export function countSelection(document: EditorDocument, selection: DocumentSelection, host: EditorHost = {}) {
  const counts = { paragraphs: 0, tables: 0, pictures: 0, others: 0 };
  const flow = flowOf(document, host);
  for (const { block, start, end } of reached(flow, selection)) {
    const words = flow.text(block);
    if (words) counts.paragraphs += valueOf(words).slice(start, end).split('\n').filter((line) => line.trim()).length;
    else counts[block.kind === 'table' ? 'tables' : block.kind === 'image' ? 'pictures' : 'others']++;
  }
  return counts;
}

/**
 * What a selection holds, to be put elsewhere. Words of one text leave behind
 * what a host said of their paragraph. `left`: how many blocks the host does
 * not know, which cannot be copied. Null when nothing is selected.
 */
export function copySelection(document: EditorDocument, at: DocumentSelection | null, host: EditorHost = {}): { content: DocumentContent; left: number } | null {
  const selection = settleSelection(document, at, host);
  if (!selection || isGapSelection(selection)) return null;
  const flow = flowOf(document, host);
  if (isRangeSelection(selection)) {
    const range = rangeIn(flow, selection);
    const content = range && copyPieces(flow, range);
    if (!content) return null;
    const locked = new Set(lockedBlocks(content, host).map((block) => block.blockId));
    return { content: { ...content, blocks: content.blocks.filter((block) => !locked.has(block.id)) }, left: locked.size };
  }
  const block = flow.blocks.find((item) => item.id === selection.blockId);
  if (isCellSelection(selection)) return block?.kind === 'table' ? { content: { blocks: [sliceCells(block, wholeCells(block, selection.cells))] }, left: 0 } : null;
  if (isPictureSelection(selection)) {
    const own = block?.kind === 'table' ? cellPictures(block, selection.cell)[selection.picture] : undefined;
    if (!own) return null;
    const { textWidth } = pageGeometry(document.page);
    const image: ImageBlock = { id: 'picture', kind: 'image', src: own.src, ratio: own.ratio, width: Math.min(100, Math.max(0.1, (own.width * 100) / textWidth)), align: own.align ?? 'center' };
    return { content: { blocks: [image] }, left: 0 };
  }
  const text = textAt(flow, selection);
  if (!text || selection.start === selection.end) return null;
  const words = sliceText(text, selection);
  const bare = words.paragraphs.reduce((next, _, index) => withoutLayout(next, index, ['annotations', 'pageBreak']), words);
  return { content: { blocks: [bare], cut: { start: true, end: true } }, left: 0 };
}
