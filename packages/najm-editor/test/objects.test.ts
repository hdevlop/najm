import { describe, expect, it } from 'bun:test';
import {
  applyCommand, assetsIn, checkDocument, copySelection, decodeAsset, encodeAsset, findInDocument, loadAsset, matchFrom, pictureSize, pictureState, resolveAsset, selectionState, settleSelection, tableState, textOf,
  type Block, type CommandResult, type PictureChange, type DocumentSelection, type EditorCommand, type EditorDocument, type EditorHost, type ImageBlock, type TableBlock, type TableChange, type TextBlock,
} from '../src';
import { frozen, host as known, letter, PICTURE, totalBlock } from './letter';

let count = 0;
const host: EditorHost = { ...known, newId: () => `new${++count}` };
const text = (id: string, paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id, kind: 'text', paragraphs, ...more });
const doc = (...blocks: Block[]): EditorDocument => frozen({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks });
const image: ImageBlock = { id: 'pic', kind: 'image', src: PICTURE, width: 30, ratio: 2, align: 'left' };
const table: TableBlock = { id: 'grid', kind: 'table', rows: [['un', 'deux'], ['trois', '']], align: ['left', 'center'], header: true };
const whole = (blockId: string): DocumentSelection => ({ anchor: { blockId, whole: true }, focus: { blockId, whole: true } });
const inCell = (row: number, column: number, start = 0, end = start): DocumentSelection => ({ blockId: 'grid', cell: { row, column }, start, end });
const cells = (row: number, column: number, rows = 1, columns = 1): DocumentSelection => ({ blockId: 'grid', cells: { row, column, rows, columns } });
function done(document: EditorDocument, selection: DocumentSelection, command: EditorCommand) {
  const result = applyCommand(document, selection, command, host);
  if (result.status !== 'done') throw new Error(`It is ${JSON.stringify(result)}`);
  expect(checkDocument(result.document, host)).toEqual([]);
  expect(settleSelection(result.document, result.selection, host)).toEqual(result.selection);
  return result;
}
const reason = (result: CommandResult) => (result.status === 'refused' ? result.reason : result.status);
const ask = (document: EditorDocument, selection: DocumentSelection, command: EditorCommand) => reason(applyCommand(document, selection, command, host));
const gridOf = ({ document }: { document: EditorDocument }) => document.blocks.find((block) => block.kind === 'table') as TableBlock;
const pictureOf = ({ document }: { document: EditorDocument }) => document.blocks.find((block) => block.kind === 'image') as ImageBlock;
const change = (document: EditorDocument, selection: DocumentSelection, what: TableChange) => gridOf(done(document, selection, { type: 'table', change: what }));

describe('the words of a cell', () => {
  it('are written, formatted and deleted as a text’s', () => {
    const typed = done(doc(table), inCell(0, 1, 4), { type: 'insertText', text: ' مرحبا', typed: true });
    expect(gridOf(typed).rows[0][1]).toBe('deux مرحبا');
    expect(typed.selection).toEqual(inCell(0, 1, 10));
    expect(typed.typing).toBe('write:grid:0:1');
    const bold = done(typed.document, inCell(0, 1, 0, 4), { type: 'format', format: { toggle: 'bold' } });
    expect(gridOf(bold).formats).toEqual([{ row: 0, column: 1, runs: [{ start: 0, end: 4, bold: true }] }]);
    expect(selectionState(bold.document, inCell(0, 1, 0, 4))!.style).toEqual({ bold: true });
    expect(gridOf(done(bold.document, inCell(0, 1, 4), { type: 'delete', direction: -1 })).rows[0][1]).toBe('deu مرحبا');
    // A paragraph of its own, as a page's: the same offsets.
    const broken = done(doc(table), inCell(1, 0, 2), { type: 'breakParagraph' });
    expect(gridOf(broken).rows[1][0]).toBe('tr\nois');
    expect(broken.selection).toEqual(inCell(1, 0, 3));
  });

  it('stay within it: nothing at its edge is joined or taken', () => {
    expect(ask(doc(table), inCell(1, 0, 0), { type: 'delete', direction: -1 })).toBe('unchanged');
    expect(ask(doc(table), inCell(1, 0, 5), { type: 'delete', direction: 1 })).toBe('unchanged');
    expect(ask(doc(table), inCell(1, 0, 5), { type: 'breakPage' })).toBe('place');
    expect(ask(doc(table), inCell(1, 0, 5), { type: 'insertTable', rows: 2, columns: 2 })).toBe('place');
  });

  it('end a list on an empty item', () => {
    const listed = done(doc(table), inCell(1, 1), { type: 'format', format: { paragraph: { list: 'bullet' } } });
    expect(gridOf(listed).formats).toEqual([{ row: 1, column: 1, layout: [{ index: 0, list: 'bullet' }] }]);
    expect(gridOf(done(listed.document, inCell(1, 1), { type: 'breakParagraph' })).formats).toBeUndefined();
  });

  it('take pasted words, cells and pictures; what a host said of a paragraph does not go there', () => {
    const put = (content: Block[], at = inCell(1, 0, 2)) => ({ type: 'insertContent', content: { blocks: content }, at }) as const;
    const run = ({ at, ...command }: ReturnType<typeof put>) => done(doc(table), at, command);
    expect(gridOf(run(put([text('a', ['x', 'y'])]))).rows[1][0]).toBe('trx\nyois');
    expect(gridOf(run(put([{ ...table, id: 'other', rows: [['A', 'B']], header: false }], inCell(1, 0)))).rows).toEqual([['un', 'deux'], ['A', 'B']]);
    const pictured = run(put([image]));
    expect(gridOf(pictured).pictures).toEqual([{ row: 1, column: 0, src: PICTURE, ratio: 2, width: 48 }]);
    expect(pictured.selection).toEqual({ blockId: 'grid', cell: { row: 1, column: 0 }, picture: 0 });
    expect(ask(doc(table), inCell(1, 1), { type: 'insertContent', content: { blocks: [table] } })).toBe('place');
    expect(ask(doc(table), inCell(1, 0), { type: 'insertContent', content: { blocks: [text('a', ['Payer'], { layout: [{ index: 0, annotations: { 'invoice.due': '2026-01-01' } }] })] } })).toBe('place');
    expect(ask(doc(table), inCell(1, 0), { type: 'insertContent', content: { blocks: [totalBlock] } })).toBe('place');
  });

  it('are copied as words, and a picture as one of the page', () => {
    const { content } = copySelection(doc(table), inCell(1, 0, 1, 3), host)!;
    expect(content).toEqual({ blocks: [{ id: 'grid', kind: 'text', paragraphs: ['ro'] }], cut: { start: true, end: true } });
    const own = doc({ ...table, pictures: [{ row: 1, column: 1, src: PICTURE, width: 40, ratio: 2 }] });
    expect(copySelection(own, { blockId: 'grid', cell: { row: 1, column: 1 }, picture: 0 }, host)!.content.blocks).toEqual([{ id: 'picture', kind: 'image', src: PICTURE, width: 25, ratio: 2, align: 'center' }]);
  });

  it('are found from the caret on, cell by cell', () => {
    const matches = findInDocument(doc({ ...table, rows: [['a', 'a a'], ['a', '']] }), 'a');
    expect(matchFrom(doc(table), matches, inCell(0, 1, 1))).toBe(2);
    expect(matchFrom(doc(table), matches, cells(1, 0))).toBe(3);
    const replaced = done(doc({ ...table, rows: [['a', 'a a'], ['a', '']] }), inCell(0, 1, 1), { type: 'replace', query: 'a', text: 'bb', only: matches[2] });
    expect(replaced.selection).toEqual(inCell(0, 1, 4));
  });

  it('are the joined cell’s once it is joined', () => {
    const merged = doc({ ...table, rows: [['un', ''], ['trois', '']], merges: [{ row: 0, column: 0, rows: 1, columns: 2 }] });
    expect(settleSelection(merged, inCell(0, 1, 9), host)).toEqual(inCell(0, 0, 2));
    expect(settleSelection(merged, inCell(5, 1), host)).toBeNull();
    expect(settleSelection(merged, { blockId: 'grid', cell: { row: 1, column: 0 }, picture: 0 }, host)).toEqual(inCell(1, 0, 5));
  });
});

describe('a table', () => {
  it('is put after what is selected, never over it', () => {
    const at = done(doc(text('a', ['Un deux'])), { blockId: 'a', start: 0, end: 3 }, { type: 'insertTable', rows: 2, columns: 3 });
    expect(at.document.blocks.map((block) => (block.kind === 'text' ? block.paragraphs.join() : block.kind))).toEqual(['Un ', 'table', 'deux']);
    expect(gridOf(at)).toMatchObject({ rows: [['', '', ''], ['', '', '']], align: ['left', 'left', 'left'], header: true });
    expect(at.selection).toEqual({ blockId: gridOf(at).id, cell: { row: 0, column: 0 }, start: 0, end: 0 });
    expect(at.operation).toBe('insert');
    expect(done(doc(image), whole('pic'), { type: 'insertTable', rows: 1, columns: 1, header: false }).document.blocks.map((block) => block.kind)).toEqual(['image', 'table']);
    expect(gridOf(done({ ...doc(image), language: 'ar-MA' }, whole('pic'), { type: 'insertTable', rows: 1, columns: 1 })).align).toEqual(['right']);
    expect(ask(doc(image), whole('pic'), { type: 'insertTable', rows: 0, columns: 2 })).toBe('invalid');
    expect(ask(doc(image), whole('pic'), { type: 'insertTable', rows: 2, columns: 31 })).toBe('limit');
  });

  it('gets and loses as many rows and columns as are selected', () => {
    const three = doc({ ...table, rows: [['a', 'b'], ['c', 'd'], ['e', 'f']], widths: [60, 40] });
    expect(change(three, cells(1, 0, 2, 1), { insert: 'row', at: 'before' }).rows).toEqual([['a', 'b'], ['', ''], ['', ''], ['c', 'd'], ['e', 'f']]);
    const wide = change(three, inCell(1, 0), { insert: 'column', at: 'after' });
    expect(wide.rows[1]).toEqual(['c', '', 'd']);
    expect(wide.widths).toEqual([30, 30, 40]);
    expect(change(three, cells(1, 0, 2, 2), { remove: 'row' }).rows).toEqual([['a', 'b']]);
    expect(done(three, inCell(1, 0, 1), { type: 'table', change: { insert: 'row', at: 'after' } }).selection).toEqual(inCell(2, 0));
    // All of it: the table itself, the words beside it one text again.
    const gone = done(doc(text('a', ['un']), ...three.blocks, text('b', ['deux'])), cells(0, 0, 3, 1), { type: 'table', change: { remove: 'row' } });
    expect(gone.document.blocks).toEqual([text('a', ['un', 'deux'])]);
    expect(gone.selection).toEqual({ blockId: 'a', start: 3, end: 3 });
    expect(done(doc(table), inCell(0, 0), { type: 'table', change: { remove: 'table' } }).selection).toEqual({ before: null });
  });

  it('joins cells with all they hold, and gives them back', () => {
    const source = doc({ ...table, rows: [['un', 'deux'], ['trois', 'أربعة']], formats: [{ row: 1, column: 1, runs: [{ start: 0, end: 5, bold: true }] }], pictures: [{ row: 1, column: 1, src: PICTURE, width: 10, ratio: 1 }] });
    const merged = done(source, cells(1, 0, 1, 2), { type: 'table', change: { merge: true } });
    expect(gridOf(merged)).toMatchObject({ rows: [['un', 'deux'], ['trois\nأربعة', '']], merges: [{ row: 1, column: 0, rows: 1, columns: 2 }], formats: [{ row: 1, column: 0, runs: [{ start: 6, end: 11, bold: true }] }], pictures: [{ row: 1, column: 0 }] });
    expect(tableState(merged.document, merged.selection, host)).toMatchObject({ canMerge: false, canSplit: true });
    expect(gridOf(done(merged.document, merged.selection, { type: 'table', change: { split: true } })).merges).toBeUndefined();
    // A header stands alone, and a table whose first row goes on cannot have one.
    expect(ask(source, cells(0, 0, 2, 1), { type: 'table', change: { merge: true } })).toBe('place');
    const joined = change(doc({ ...table, header: false }), cells(0, 0, 2, 1), { merge: true });
    expect(ask(doc(joined), inCell(0, 0), { type: 'table', change: { header: true } })).toBe('place');
    expect(ask(doc(table), inCell(0, 0), { type: 'table', change: { split: true } })).toBe('place');
  });

  it('has its sizes, colours and borders, and says them', () => {
    let now = doc(table);
    for (const what of [{ width: 12.5 }, { height: 14.2 }, { shade: 'fef3c7' }, { borders: 'rows' }] as TableChange[]) now = done(now, inCell(1, 0), { type: 'table', change: what }).document;
    expect(tableState(now, inCell(1, 0), host)).toMatchObject({ width: 62.5, height: 14, shade: 'fef3c7', borders: 'rows', rows: 2, columns: 2, header: true, canHeader: true, canMerge: false });
    for (const what of [{ width: 'even' }, { height: null }, { shade: null }, { borders: 'all' }] as TableChange[]) now = done(now, inCell(1, 0), { type: 'table', change: what }).document;
    expect(now.blocks).toEqual([table]);
    expect(change(doc(table), whole('grid'), { align: 'right' }).align).toEqual(['right', 'right']);
    expect(ask(doc(table), inCell(1, 0), { type: 'table', change: { shade: 'red' } })).toBe('invalid');
    expect(ask(doc(table), inCell(1, 0), { type: 'table', change: { width: 5, column: 9 } })).toBe('place');
    expect(ask(doc(text('a', ['x'])), { blockId: 'a', start: 0, end: 0 }, { type: 'table', change: { merge: true } })).toBe('place');
  });
});

describe('a picture', () => {
  it('is put on the page, no taller than it, and chosen', () => {
    const put = done(doc(text('a', ['Un'])), { blockId: 'a', start: 2, end: 2 }, { type: 'insertImage', src: PICTURE, ratio: 0.5, width: 900 });
    // A4 with margins of 25 mm: 160 by 247 mm.
    expect(pictureOf(put)).toMatchObject({ width: 77, ratio: 0.5, align: 'center' });
    expect(put.selection).toEqual(whole(pictureOf(put).id));
    expect(pictureOf(done(doc(image), whole('pic'), { type: 'insertImage', src: PICTURE, ratio: 2, width: 40 }))).toEqual(image);
    expect(ask(doc(image), whole('pic'), { type: 'insertImage', src: 'blob:https://x/1', ratio: 1 })).toBe('invalid');
  });

  it('is sized, turned to a side, put beside words and cut, what stays keeping its size', () => {
    const page = doc(image, text('a', ['À côté']));
    const run = (document: EditorDocument, what: Extract<EditorCommand, { type: 'picture' }>['change']) => done(document, whole('pic'), { type: 'picture', change: what });
    expect(pictureOf(run(page, { step: 1 })).width).toBe(40);
    const wrapped = run(run(page, { width: 90 }).document, { wrap: true });
    expect(pictureOf(wrapped)).toMatchObject({ width: 60, wrap: true, align: 'left' });
    expect(pictureOf(run(wrapped.document, { align: 'center' }))).toEqual({ ...image, width: 60, align: 'center' });
    const cut = run(page, { crop: { left: 50, top: 0, right: 0, bottom: 0 } });
    expect(pictureOf(cut)).toMatchObject({ width: 15, ratio: 1 });
    expect(pictureOf(run(cut.document, { crop: null }))).toEqual(image);
    expect(ask(page, whole('pic'), { type: 'picture', change: { crop: { left: 60, top: 0, right: 38, bottom: 0 } } })).toBe('place');
    expect(ask(doc(image), whole('pic'), { type: 'picture', change: { wrap: true } })).toBe('place');
    expect(pictureState(page, whole('pic'), host)).toMatchObject({ canWrap: true, wrap: false, crop: null, width: 30 });
  });

  it('stands over the words after it, until it is on its own again', () => {
    const image: ImageBlock = { id: 'pic', kind: 'image', src: PICTURE, width: 40, ratio: 2, align: 'center' };
    const page = doc(image, text('t', ['Un', 'Deux']));
    const run = (document: EditorDocument, picture: PictureChange) => done(document, whole('pic'), { type: 'picture', change: picture });
    const seen = ({ document }: { document: EditorDocument }) => document.blocks[0];
    const over = run(page, { over: true });
    expect(seen(over)).toEqual({ ...image, over: 'front', inset: { left: 30, top: 0 } });
    expect(pictureState(over.document, whole('pic'), host)).toMatchObject({ over: 'front', wrap: false });
    // Moved over the words before, sized, and its place kept.
    const moved = done(over.document, whole('pic'), { type: 'move', blockId: 'pic', to: { before: 't' }, inset: { left: 5, top: -12 } });
    expect(seen(run(moved.document, { width: 20 }))).toMatchObject({ over: 'front', width: 20, inset: { left: 5, top: -12 } });
    // Beside the words, at the foot of the page or alone, it is over nothing.
    expect(seen(run(over.document, { wrap: true }))).not.toHaveProperty('over');
    expect(seen(run(over.document, { foot: true }))).toEqual({ ...image, foot: true });
    expect(seen(run(over.document, { over: false }))).toEqual(image);
    const wrong = (extra: object) => checkDocument({ ...page, blocks: [{ ...image, ...extra } as ImageBlock] }).map((problem) => problem.path);
    expect(wrong({ over: 'front', inset: { left: 0, top: -5 } })).toEqual([]);
    expect(wrong({ over: 'front' })).toEqual(['blocks[0].over']);
    expect(wrong({ over: 'front', foot: true, inset: { left: 0, top: 0 } })).toContain('blocks[0].over');
    expect(wrong({ inset: { left: 0, top: -5 } })).toEqual(['blocks[0].inset.top']);
  });
  it('stands at the foot of its page and has a frame, until it is put elsewhere', () => {
    const page = doc(text('a', ['Avant']), { ...image, inset: { left: 10, top: 5 } }, text('b', ['Après']));
    const run = (document: EditorDocument, what: Extract<EditorCommand, { type: 'picture' }>['change']) => done(document, whole('pic'), { type: 'picture', change: what });
    const low = run(page, { foot: true });
    expect(pictureOf(low)).toEqual({ ...image, foot: true });
    expect(pictureState(low.document, whole('pic'), host)).toMatchObject({ foot: true, wrap: false });
    // Another side or size leaves it there; words beside it, or another place, do not.
    expect(pictureOf(run(run(low.document, { align: 'right' }).document, { width: 50 }))).toEqual({ ...image, foot: true, align: 'right', width: 50 });
    expect(pictureOf(run(low.document, { wrap: true }))).toEqual({ ...image, wrap: true });
    expect(pictureOf(run(run(low.document, { wrap: true }).document, { foot: true }))).toEqual({ ...image, foot: true });
    expect(pictureOf(done(low.document, whole('pic'), { type: 'move', blockId: 'pic', to: { before: 'a' }, side: 'center' }))).toEqual({ ...image, align: 'center' });
    expect(pictureOf(run(low.document, { foot: false }))).toEqual(image);
    const border = { width: 3, color: '1f2937', shadow: true as const };
    const framed = run(low.document, { border });
    expect(pictureOf(framed)).toEqual({ ...image, foot: true, border });
    expect(pictureOf(run(framed.document, { border: null }))).toEqual({ ...image, foot: true });
    const wrong = (more: object) => checkDocument({ ...page, blocks: [{ ...image, ...more }] } as never, host).map(({ path }) => path);
    expect(wrong({ wrap: true, foot: true })).toEqual(['blocks[0].foot']);
    expect(wrong({ border: { width: 0, color: '000000' } })).toEqual(['blocks[0].border.width']);
  });

  it('stands over or under a cell’s words', () => {
    const first = done(doc(table), inCell(1, 0, 0), { type: 'insertImage', src: PICTURE, ratio: 2, width: 12 });
    const both = done(first.document, inCell(1, 0, 5), { type: 'insertImage', src: PICTURE, ratio: 1 });
    expect(gridOf(both).pictures).toEqual([{ row: 1, column: 0, src: PICTURE, ratio: 2, width: 12 }, { row: 1, column: 0, src: PICTURE, ratio: 1, width: 30, below: true }]);
    const under = both.selection;
    expect(under).toEqual({ blockId: 'grid', cell: { row: 1, column: 0 }, picture: 1 });
    expect(gridOf(done(both.document, under, { type: 'picture', change: { width: 500 } })).pictures![1].width).toBe(76);
    expect(gridOf(done(both.document, under, { type: 'picture', change: { below: false } })).pictures!.map((item) => item.below)).toEqual([undefined, undefined]);
    // From the words, the key that deletes chooses the picture first; then it goes, the words staying.
    const chosen = applyCommand(both.document, inCell(1, 0, 5), { type: 'delete', direction: 1 }, host);
    expect(chosen).toEqual({ status: 'unchanged', selection: under });
    const gone = done(both.document, under, { type: 'delete' });
    expect(gridOf(gone)).toMatchObject({ rows: table.rows, pictures: [{ width: 12 }] });
    expect(gridOf(done(both.document, under, { type: 'insertText', text: '!' })).rows[1][0]).toBe('trois!');
    expect(ask(both.document, under, { type: 'picture', change: { crop: null } })).toBe('place');
  });
});

describe('a thing moved', () => {
  const page = doc(text('a', ['un', 'deux', 'trois']), table, text('b', ['quatre']), totalBlock);

  it('goes between paragraphs, and back, every id and word the same', () => {
    const up = done(page, inCell(0, 0), { type: 'move', to: -1 });
    expect(up.document.blocks.map((block) => (block.kind === 'text' ? `${block.id}:${block.paragraphs.join()}` : block.id))).toEqual(['a:un,deux', 'grid', 'b:trois,quatre', 'total']);
    expect(up.selection).toEqual(inCell(0, 0));
    expect(done(up.document, whole('grid'), { type: 'move', to: 1 }).document.blocks).toEqual(page.blocks);
    const placed = done(page, whole('total'), { type: 'move', to: { before: 'a', offset: 3 } });
    expect(placed.document.blocks.map((block) => block.id).filter((id) => ['a', 'grid', 'b', 'total'].includes(id))).toEqual(['a', 'total', 'grid', 'b']);
    expect(placed.document.blocks.find((block) => block.id === 'total')).toEqual(totalBlock);
    expect(ask(page, whole('total'), { type: 'move', to: 1 })).toBe('unchanged');
    expect(ask(page, whole('total'), { type: 'move', to: { before: 'a', offset: 1 } })).toBe('place');
    expect(ask(page, whole('total'), { type: 'move', to: 1, blockId: 'gone' })).toBe('selection');
  });

  it('takes a picture to a side as it goes', () => {
    const moved = done(doc(image, text('a', ['un', 'deux'])), whole('pic'), { type: 'move', to: { before: null }, side: 'right' });
    expect(moved.document.blocks).toEqual([text('a', ['un', 'deux']), { ...image, align: 'right' }]);
  });

  it('is a paragraph too, over the thing beside it', () => {
    const down = done(page, { blockId: 'a', start: 9, end: 9 }, { type: 'move', to: 1 });
    expect(down.document.blocks.slice(0, 3)).toEqual([text('a', ['un', 'deux']), table, text('b', ['trois', 'quatre'])]);
    expect(down.selection).toEqual({ blockId: 'b', start: 1, end: 1 });
    expect(done(down.document, down.selection, { type: 'move', to: -1 }).document.blocks).toEqual(page.blocks);
    // Selected with its break, it has none once it is the last.
    expect(done(page, { blockId: 'a', start: 3, end: 8 }, { type: 'move', to: 1 }).selection).toEqual({ blockId: 'a', start: 9, end: 13 });
    // An empty first line is one to move too.
    expect(done(doc(text('a', ['', 'un'])), { blockId: 'a', start: 0, end: 0 }, { type: 'move', to: 1 }).document.blocks).toEqual([text('a', ['un', ''])]);
  });
});

describe('a picture’s bytes', () => {
  const dots: Record<string, [string, number, number]> = {
    png: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEklEQVR4nGP4z8DwHxkzEBYAAI9cD/H7oVgpAAAAAElFTkSuQmCC', 3, 2],
    gif: ['data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 1, 1],
    webp: ['data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=', 1, 1],
  };
  it('are read from its address, with its size', async () => {
    for (const [type, [src, width, height]] of Object.entries(dots)) {
      const asset = await loadAsset(src);
      expect(asset).toMatchObject({ mediaType: `image/${type}`, width, height });
      expect(Buffer.from(asset.bytes).toString('base64')).toBe(src.split(',')[1]);
      expect(encodeAsset(asset)).toBe(src);
    }
    // A photograph held on its side says it in its header.
    const jpeg = (orientation: number) => Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0, 34, ...Buffer.from('Exif\0\0II*\0'), 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0, 0xff, 0xc0, 0, 11, 8, 0, 30, 0, 40, 1, 1, 0x11, 0, 0xff, 0xd9]);
    expect(pictureSize(jpeg(1))).toEqual({ width: 40, height: 30 });
    expect(pictureSize(jpeg(6))).toEqual({ width: 30, height: 40 });
    expect(pictureSize(Uint8Array.from([1, 2, 3]))).toBeNull();
    expect(decodeAsset('https://example.com/a.png')).toBeNull();
  });

  it('come from the host for its own references, and fail when it has none', async () => {
    const bytes = decodeAsset(dots.png[0])!;
    const store: EditorHost = { resolveAsset: (src) => (src.startsWith('asset:') ? `/files/${src}` : null), loadAsset: async (src) => (src === 'asset:1' ? bytes : null) };
    expect(await loadAsset('asset:1', store)).toMatchObject({ width: 3, height: 2 });
    expect(loadAsset('asset:2', store)).rejects.toThrow();
    expect(loadAsset('asset:1')).rejects.toThrow();
    expect(loadAsset(PICTURE)).rejects.toThrow();
    // Whatever a host resolves, what ends with the page is no reference.
    for (const src of ['blob:https://x/1', 'file:///C:/a.png', 'FILE:a']) expect(resolveAsset(src, { resolveAsset: (given) => given })).toBeNull();
    expect(letter().blocks.flatMap(assetsIn)).toEqual([PICTURE, PICTURE, PICTURE]);
  });
});

it('any commands one after the other leave a document that is right, with every word accounted for', () => {
  let seed = 11;
  const pick = <T>(list: readonly T[]) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return list[(seed >> 8) % list.length]; };
  const n = (most: number) => pick(Array.from({ length: most }, (_, index) => index));
  const letters = (document: EditorDocument) => document.blocks.flatMap((block) => (block.kind === 'text' ? [textOf(block.paragraphs)] : block.kind === 'table' ? block.rows.flat() : [])).join('').replace(/\s/gu, '').split('').sort().join('');
  const keeps = (command: EditorCommand) => command.type === 'move' || command.type === 'picture' || command.type === 'insertTable' || command.type === 'insertImage' || (command.type === 'table' && !('remove' in command.change));
  const tally: Record<string, number> = {};
  for (let round = 0; round < 150; round++) {
    let document = letter();
    let selection: DocumentSelection | null = null;
    for (let step = 0; step < 25; step++) {
      const block: Block = pick(document.blocks);
      const at = block.kind === 'table' ? { row: n(block.rows.length), column: n(block.align.length) } : null;
      const own: DocumentSelection | null = at ? pick<DocumentSelection>([{ blockId: block.id, cell: at, start: n(4), end: 4 + n(3) }, { blockId: block.id, cell: at, picture: n(2) }, { blockId: block.id, cells: { ...at, rows: 1 + n(2), columns: 1 + n(2) } }, whole(block.id)])
        : block.kind === 'text' ? { blockId: block.id, start: n(8), end: 8 + n(8) } : whole(block.id);
      const target = pick(document.blocks);
      const command = pick<EditorCommand>([
        { type: 'table', change: pick<TableChange>([{ insert: pick(['row', 'column']), at: pick(['before', 'after']) }, { remove: pick(['row', 'column']) }, { merge: true }, { split: true }, { header: pick([true, false]) }, { width: n(40) - 20 }, { width: 'even' }, { height: n(60) }, { shade: 'dbeafe' }, { align: 'center' }]) },
        { type: 'picture', change: pick([{ step: pick([1, -1]) }, { align: pick(['left', 'center', 'right']) }, { wrap: pick([true, false]) }, { crop: pick([null, { left: n(50), top: n(50), right: 0, bottom: n(40) }]) }, { below: pick([true, false]) }] as const) },
        { type: 'move', to: pick([1, -1]) }, { type: 'move', to: { before: target.id, ...(target.kind === 'text' ? { offset: pick([0, (target.paragraphs[0].length + 1)]) } : {}) }, side: pick([undefined, 'left', 'center']) },
        { type: 'insertImage', src: PICTURE, ratio: (1 + n(9)) / 3 }, { type: 'insertTable', rows: 1 + n(2), columns: 1 + n(2) }, { type: 'insertText', text: pick(['x', 'ب']) }, { type: 'delete', direction: pick([1, -1]) },
        { type: 'insertContent', content: copySelection(document, own, host)?.content ?? { blocks: [] } }, { type: 'format', format: { paragraph: { align: 'right' } } },
      ]);
      selection = settleSelection(document, pick([own, selection ?? own]), host);
      if (!selection) continue;
      const result: CommandResult = applyCommand(frozen(document), selection, command, host);
      const key = `${command.type} ${reason(result)}`;
      tally[key] = (tally[key] ?? 0) + 1;
      if (result.status === 'refused') { if (result.reason === 'invalid') throw new Error(JSON.stringify([command, selection, result.problems, document])); continue; }
      expect(settleSelection(result.status === 'done' ? result.document : document, result.selection, host)).toEqual(result.selection);
      selection = result.selection;
      if (result.status !== 'done') continue;
      const problems = checkDocument(result.document, host);
      if (problems.length) throw new Error(JSON.stringify([command, problems]));
      if (keeps(command)) expect(letters(result.document)).toBe(letters(document));
      document = result.document;
    }
  }
  for (const type of ['table', 'picture', 'move', 'insertImage', 'insertTable', 'insertText', 'delete', 'insertContent']) expect(tally[`${type} done`]).toBeGreaterThan(20);
});
