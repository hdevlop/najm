import { describe, expect, it } from 'bun:test';
import {
  applyCommand, checkDocument, copySelection, countSelection, findInDocument, keepHistory, matchFrom, openHistory, recordStep, selectAll, selectionState, settleSelection, stepSelection, undoStep,
  EMPTY_HISTORY, type Block, type CommandResult, type DocumentSelection, type EditorCommand, type EditorDocument, type EditorHost, type TableBlock, type TextBlock,
} from '../src';
import { frozen, host as known, letter, PICTURE, totalBlock } from './letter';

let count = 0;
const host: EditorHost = { ...known, newId: () => `new${++count}` };
const text = (id: string, paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id, kind: 'text', paragraphs, ...more });
const doc = (...blocks: Block[]): EditorDocument => frozen({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks });
const image: Block = { id: 'pic', kind: 'image', src: PICTURE, width: 30, ratio: 2, align: 'left' };
const table: TableBlock = { id: 'grid', kind: 'table', rows: [['un', 'deux'], ['trois', '']], align: ['left', 'center'], header: true };
const caret = (blockId: string, at: number): DocumentSelection => ({ blockId, start: at, end: at });
const whole = (blockId: string): DocumentSelection => ({ anchor: { blockId, whole: true }, focus: { blockId, whole: true } });
const range = (a: [string, number], b: [string, number]): DocumentSelection => ({ anchor: { blockId: a[0], offset: a[1] }, focus: { blockId: b[0], offset: b[1] } });
/** The result of a command that goes through, its document found right. */
function done(document: EditorDocument, selection: DocumentSelection, command: EditorCommand, by = host) {
  const result = applyCommand(document, selection, command, by);
  if (result.status !== 'done') throw new Error(`It is ${JSON.stringify(result)}`);
  expect(checkDocument(result.document, by)).toEqual([]);
  expect(settleSelection(result.document, result.selection, by)).toEqual(result.selection);
  return result;
}
const reason = (result: CommandResult) => (result.status === 'refused' ? result.reason : result.status);
const words = ({ document }: { document: EditorDocument }) => document.blocks.map((block) => (block.kind === 'text' ? block.paragraphs.join('¶') : block.kind));

describe('a selection over several blocks', () => {
  // From a French paragraph to an Arabic one, with a table between them.
  const bilingual = doc(text('fr', ['Bonjour à tous'], { runs: [{ start: 0, end: 7, bold: true }] }), table, text('ar', ['مرحبا بكم', 'شكرا'], { layout: [{ index: 0, direction: 'rtl' }] }));

  it('is written over as one change, in either direction', () => {
    for (const selection of [range(['fr', 7], ['ar', 5]), range(['ar', 5], ['fr', 7])]) {
      const result = done(bilingual, selection, { type: 'insertText', text: ', ' });
      expect(words(result)).toEqual(['Bonjour,  بكم¶شكرا']);
      expect(result.selection).toEqual(caret('fr', 9));
      expect(result.operation).toBe('write');
    }
  });

  it('is deleted, copied and formatted, each block its part', () => {
    const selection = range(['fr', 8], ['ar', 5]);
    expect(words(done(bilingual, selection, { type: 'delete' }))).toEqual(['Bonjour  بكم¶شكرا']);
    expect(countSelection(bilingual, selection)).toEqual({ paragraphs: 2, tables: 1, pictures: 0, others: 0 });
    const { content } = copySelection(bilingual, selection)!;
    expect(content.cut).toEqual({ start: true, end: true });
    expect(words({ document: { ...bilingual, blocks: content.blocks } })).toEqual(['à tous', 'table', 'مرحبا']);
    const bold = done(bilingual, selection, { type: 'format', format: { toggle: 'bold' } });
    expect((bold.document.blocks[0] as TextBlock).runs).toEqual([{ start: 0, end: 7, bold: true }, { start: 8, end: 14, bold: true }]);
    expect(selectionState(bold.document, selection)!.style).toEqual({ bold: true });
    expect(bold.selection).toEqual(selection);
    // Off everywhere, as it was on everywhere.
    expect(done(bold.document, selection, { type: 'format', format: { toggle: 'bold' } }).document).toEqual(bilingual);
  });

  it('goes a step further by a character, a paragraph or a thing, and lets go the same way', () => {
    const from = { anchor: { blockId: 'fr', offset: 14 }, focus: { blockId: 'fr', offset: 14 } };
    const on = stepSelection(bilingual, from, 'character', 1);
    expect(on.focus).toEqual({ blockId: 'grid', whole: true });
    const further = stepSelection(bilingual, on, 'block', 1);
    expect(further.focus).toEqual({ blockId: 'ar', offset: 9 });
    expect(stepSelection(bilingual, { ...further, focus: { blockId: 'ar', offset: 0 } }, 'character', -1).focus).toEqual({ blockId: 'grid', offset: 0 });
    expect(selectAll(bilingual)).toEqual({ anchor: { blockId: 'fr', offset: 0 }, focus: { blockId: 'ar', offset: 14 } });
    expect(selectAll(doc())).toBeNull();
  });

  it('brought back to where it began is a caret', () => {
    expect(words(done(bilingual, range(['fr', 14], ['fr', 14]), { type: 'insertText', text: '!' }))[0]).toBe('Bonjour à tous!');
  });
});

describe('what stands on a block', () => {
  it('is kept by its id, within its words, and gone with it', () => {
    const document = doc(text('a', ['abc']), image);
    expect(settleSelection(document, { blockId: 'a', start: 2, end: 90 })).toEqual({ blockId: 'a', start: 2, end: 3 });
    expect(settleSelection(document, caret('gone', 0))).toBeNull();
    expect(settleSelection(document, caret('pic', 0))).toBeNull();
    expect(settleSelection(document, range(['a', 0], ['gone', 0]))).toBeNull();
    // Beside a text, its edge; beside none, the place itself.
    expect(settleSelection(document, { before: 'pic' })).toEqual(caret('a', 3));
    expect(settleSelection(document, { before: null })).toEqual({ before: null });
    expect(settleSelection(doc(table), { blockId: 'grid', cells: { row: 1, column: 1, rows: 1, columns: 2 } })).toBeNull();
    expect(reason(applyCommand(document, caret('gone', 0), { type: 'insertText', text: 'x' }))).toBe('selection');
    expect(reason(applyCommand(document, null, { type: 'delete' }))).toBe('selection');
  });
});

describe('a caret', () => {
  it('writes, and names what may go on', () => {
    const document = doc(text('a', ['ab']));
    const typed = done(document, caret('a', 1), { type: 'insertText', text: 'x', typed: true });
    expect([words(typed), typed.selection, typed.typing]).toEqual([['axb'], caret('a', 2), 'write:a']);
    expect(done(document, caret('a', 1), { type: 'insertText', text: 'x\ny', style: { bold: true } }).document.blocks).toEqual([text('a', ['ax', 'yb'], { runs: [{ start: 1, end: 4, bold: true }] })]);
  });

  it('begins a text where there is none', () => {
    const result = done(doc(image, table), { before: 'grid' }, { type: 'insertText', text: 'Entre' });
    expect(words(result)).toEqual(['image', 'Entre', 'table']);
    const { blockId } = result.selection as { blockId: string };
    expect(result.selection).toEqual(caret(blockId, 5));
    expect(words(done(doc(), { before: null }, { type: 'breakPage' }))).toEqual(['']);
  });

  it('deletes a whole character, joins texts, and chooses a thing before deleting it', () => {
    const document = doc(text('a', ['كِتَاب']), image, text('b', ['un']), text('c', ['deux']));
    expect(words(done(document, caret('a', 2), { type: 'delete', direction: -1 }))[0]).toBe('تَاب');
    expect(words(done(document, caret('c', 0), { type: 'delete', direction: -1 }))).toEqual(['كِتَاب', 'image', 'undeux']);
    expect(words(done(document, caret('b', 2), { type: 'delete', direction: 1 }))).toEqual(['كِتَاب', 'image', 'undeux']);
    const there = applyCommand(document, caret('b', 0), { type: 'delete', direction: -1 }, host);
    expect(there).toEqual({ status: 'unchanged', selection: whole('pic') });
    expect(words(done(document, whole('pic'), { type: 'delete' }))).toEqual(['كِتَاب¶un', 'deux']);
    // An empty text beside a thing goes first; at the document's end, nothing.
    expect(words(done(doc(image, text('e', [''])), caret('e', 0), { type: 'delete', direction: -1 }))).toEqual(['image']);
    expect(applyCommand(document, caret('a', 0), { type: 'delete', direction: -1 }, host).status).toBe('unchanged');
  });

  it('ends a list on its empty item', () => {
    const list = doc(text('a', ['un', ''], { layout: [{ index: 0, list: 'bullet' }, { index: 1, list: 'bullet' }] }));
    expect((done(list, caret('a', 3), { type: 'breakParagraph' }).document.blocks[0] as TextBlock).layout).toEqual([{ index: 0, list: 'bullet' }]);
    expect(words(done(list, caret('a', 2), { type: 'breakParagraph' }))).toEqual(['un¶¶']);
  });
});

describe('cells', () => {
  const cells = (row: number, column: number, rows = 1, columns = 1): DocumentSelection => ({ blockId: 'grid', cells: { row, column, rows, columns } });

  it('are written over, emptied and formatted together', () => {
    const written = done(doc(table), cells(0, 0, 2, 1), { type: 'insertText', text: 'x' });
    expect((written.document.blocks[0] as TableBlock).rows).toEqual([['x', 'deux'], ['', '']]);
    expect((done(doc(table), cells(0, 0, 1, 2), { type: 'delete' }).document.blocks[0] as TableBlock).rows).toEqual([['', ''], ['trois', '']]);
    const bold = done(doc(table), cells(1, 0), { type: 'format', format: { toggle: 'italic' } });
    expect((bold.document.blocks[0] as TableBlock).formats).toEqual([{ row: 1, column: 0, runs: [{ start: 0, end: 5, italic: true }] }]);
    expect(reason(applyCommand(doc(table), cells(1, 1), { type: 'delete' }, host))).toBe('unchanged');
  });

  it('are copied as a table, and put over as many others', () => {
    const { content } = copySelection(doc(table), cells(0, 1, 2, 1))!;
    expect((content.blocks[0] as TableBlock).rows).toEqual([['deux'], ['']]);
    expect((done(doc(table), cells(0, 0), { type: 'insertContent', content }).document.blocks[0] as TableBlock).rows).toEqual([['deux', 'deux'], ['', '']]);
    expect(reason(applyCommand(doc(table), cells(1, 0), { type: 'insertContent', content }, host))).toBe('place');
    const pasted = done(doc(table), cells(1, 1), { type: 'insertContent', content: { blocks: [text('x', ['quatre'])], cut: { start: true, end: true } } });
    expect((pasted.document.blocks[0] as TableBlock).rows[1]).toEqual(['trois', 'quatre']);
  });
});

describe('content put in', () => {
  const copied = (document: EditorDocument, selection: DocumentSelection) => copySelection(document, selection, host)!.content;

  it('has ids of its own, and goes on with the words it is put in', () => {
    const document = doc(text('a', ['Un deux']), image, text('b', ['trois quatre']));
    const content = copied(document, range(['a', 3], ['b', 5]));
    const result = done(document, caret('b', 6), { type: 'insertContent', content });
    expect(words(result)).toEqual(['Un deux', 'image', 'trois deux', 'image', 'troisquatre']);
    expect(new Set(result.document.blocks.map((block) => block.id)).size).toBe(5);
    expect((result.selection as { start: number }).start).toBe(5);
    expect(result.document.blocks[3].id).not.toBe('pic');
  });

  it('takes the place of a selection in one change, or of nothing when it cannot', () => {
    const document = doc(text('a', ['Un deux']), table, text('b', ['fin']));
    const result = done(document, range(['a', 2], ['b', 0]), { type: 'insertContent', content: { blocks: [image] } });
    expect(words(result)).toEqual(['Un', 'image', 'fin']);
    const small: EditorHost = { ...host, limits: { characters: 12 } };
    const refused = applyCommand(doc(text('a', ['Un deux'])), caret('a', 0), { type: 'insertContent', content: { blocks: [text('x', ['beaucoup trop'])] } }, small);
    expect(refused).toMatchObject({ status: 'refused', reason: 'limit', problems: [{ code: 'limit' }] });
    expect(reason(applyCommand(document, caret('a', 0), { type: 'insertContent', content: { blocks: [] } }, host))).toBe('empty');
  });

  it('of words leaves behind what a host said of their paragraph', () => {
    const document = letter();
    const { blocks: [own] } = copied(document, { blockId: 'p1', start: 20, end: 40 });
    expect(JSON.stringify(own)).not.toContain('invoice.due');
    expect((own as TextBlock).layout![0]).toMatchObject({ list: 'number', indent: 2 });
  });
});

describe('a block of the host', () => {
  const total = known.extensions!['invoice.total'];
  const by = (more: Partial<typeof total>): EditorHost => ({ ...host, extensions: { 'invoice.total': { ...total, ...more } } });
  const document = doc(text('a', ['Total :']), totalBlock, text('b', ['Fin']));

  it('is kept when the host does not let it go', () => {
    const kept = by({ removable: () => false });
    const result = applyCommand(document, range(['a', 0], ['b', 3]), { type: 'delete' }, kept);
    expect(result).toMatchObject({ status: 'refused', reason: 'kept', problems: [{ blockId: 'total' }] });
    expect(reason(applyCommand(document, whole('total'), { type: 'insertText', text: 'x' }, by({ removable: () => { throw new Error('unsure'); } })))).toBe('kept');
    expect(words(done(document, whole('total'), { type: 'delete' }, by({ removable: () => true })))).toEqual(['Total :¶Fin']);
  });

  it('takes a formatting its own way, or none', () => {
    const all = range(['a', 0], ['b', 3]);
    const bold = done(document, all, { type: 'format', format: { toggle: 'bold' } }, by({ format: (data) => ({ ...(data as object), currency: 'EUR' }) }));
    expect(bold.document.blocks[1]).toMatchObject({ data: { currency: 'EUR' } });
    expect(done(document, all, { type: 'format', format: { toggle: 'bold' } }).document.blocks[1]).toEqual(totalBlock);
    // What it makes wrong is refused with the rest.
    expect(reason(applyCommand(document, all, { type: 'format', format: { toggle: 'bold' } }, by({ format: () => ({ rows: 1 }) })))).toBe('invalid');
  });

  it('it does not know is not deleted, written in or copied', () => {
    const all = range(['a', 0], ['b', 3]);
    expect(reason(applyCommand(document, all, { type: 'delete' }, {}))).toBe('locked');
    expect(copySelection(document, all, {})).toMatchObject({ left: 1, content: { blocks: [{ id: 'a' }, { id: 'b' }] } });
    const marked = doc(text('a', ['Dû'], { layout: [{ index: 0, annotations: { 'invoice.due': '2026-12-31' } }] }));
    expect(reason(applyCommand(marked, caret('a', 0), { type: 'insertText', text: 'x' }, {}))).toBe('selection');
  });
});

describe('words looked for', () => {
  const document = doc(text('a', ['Le mot, le mot.']), { ...table, rows: [['mot', ''], ['', 'النَّص']] }, text('b', ['MOT']));

  it('are found in texts and cells, from the caret on', () => {
    const found = findInDocument(document, 'mot');
    expect(found.map(({ blockId, cell, start }) => [blockId, cell?.row, start])).toEqual([['a', undefined, 3], ['a', undefined, 11], ['grid', 0, 0], ['b', undefined, 0]]);
    expect([caret('a', 4), whole('grid'), caret('b', 3), null].map((selection) => matchFrom(document, found, selection))).toEqual([1, 2, 0, 0]);
    expect(findInDocument(document, 'mot', { matchCase: true })).toHaveLength(3);
    expect(findInDocument(document, 'النص')).toHaveLength(1);
    expect(matchFrom(document, [], null)).toBe(-1);
  });

  it('are replaced one or all, the one only where it still is', () => {
    const [, second] = findInDocument(document, 'mot');
    const one = done(document, caret('a', 0), { type: 'replace', query: 'mot', text: 'nom', only: second });
    expect([words(one)[0], one.selection]).toEqual(['Le mot, le nom.', caret('a', 14)]);
    expect(reason(applyCommand(one.document, null, { type: 'replace', query: 'mot', text: 'x', only: second }, host))).toBe('stale');
    const all = done(document, caret('a', 15), { type: 'replace', query: 'mot', text: 'un\nlong mot' });
    expect([words(all), all.replaced, all.left]).toEqual([['Le un long mot, le un long mot.', 'table', 'un long mot'], 4, 0]);
    expect(reason(applyCommand(document, null, { type: 'replace', query: 'absent', text: 'x' }, host))).toBe('empty');
    const tight: EditorHost = { ...host, limits: { cellCharacters: 6 } };
    expect(done(document, null as never, { type: 'replace', query: 'mot', text: 'long mot' }, tight)).toMatchObject({ replaced: 3, left: 1 });
  });
});

describe('a document in the place of another', () => {
  const other: EditorDocument = { schemaVersion: 1, language: 'ar', page: { size: 'A4', orientation: 'landscape', header: 'رأس' }, defaults: { pt: 14 }, blocks: [text('nouveau', ['مرحبا'])] };

  it('brings its page and language, in one change that is undone as one', () => {
    const before = doc(text('p', ['avant']), table);
    const result = done(before, whole('grid'), { type: 'replaceDocument', document: other });
    expect(result).toMatchObject({ document: other, operation: 'import', selection: caret('nouveau', 0) });
    const history = recordStep(EMPTY_HISTORY, { document: before, selection: whole('grid') }, { at: 0, after: result.selection, most: 40, within: 1000 });
    expect(undoStep(history, { document: result.document, selection: result.selection })?.step).toEqual({ document: before, selection: whole('grid') });
    // With nothing selected too; and what it had as its own goes.
    const back = applyCommand(result.document, null, { type: 'replaceDocument', document: before }, host);
    expect(back.status === 'done' && back.document).toEqual(before);
  });

  it('is refused when it is none, or a block that must stay would go', () => {
    const refusal = (document: EditorDocument, next: unknown, by = host) => reason(applyCommand(document, null, { type: 'replaceDocument', document: next as EditorDocument }, by));
    expect(refusal(doc(text('p', ['a'])), { ...other, blocks: [text('x', ['a']), text('x', ['b'])] })).toBe('invalid');
    expect(refusal(doc(text('p', ['a'])), null)).toBe('invalid');
    expect(refusal(doc(text('p', ['a'])), other, { limits: { characters: 2 } })).toBe('limit');
    expect(refusal(doc(text('p', ['a']), totalBlock), other, {})).toBe('locked');
    expect(refusal(doc(text('p', ['a']), totalBlock), other, { ...host, extensions: { 'invoice.total': { ...known.extensions!['invoice.total'], removable: () => false } } })).toBe('kept');
    expect(refusal(doc(text('p', ['a']), totalBlock), other)).toBe('done');
  });
});

describe('a block of the host’s', () => {
  const rows = (cents: number) => ({ currency: 'MAD', rows: [{ id: 'r1', label: 'Papier', cents }] });
  const placed = { ...known.extensions!['invoice.total'], place: (document: EditorDocument, index: number) => index === document.blocks.length - 1 };
  const placing: EditorHost = { ...host, extensions: { 'invoice.total': placed } };

  it('takes other data as one change, checked, and typed changes as one step', () => {
    const before = doc(text('p', ['a']), totalBlock);
    const result = done(before, caret('p', 0), { type: 'extension', blockId: 'total', data: rows(100), typing: 'cents' });
    expect(result).toMatchObject({ operation: 'extension', typing: 'extension:total:cents', selection: caret('p', 0) });
    expect(result.document.blocks[1]).toEqual({ ...totalBlock, data: rows(100) });
    // Nothing selected: the block is.
    expect(done(before, null as never, { type: 'extension', blockId: 'total', data: rows(5) }).selection).toEqual(whole('total'));
    const refusal = (blockId: string, data: unknown, by = host) => reason(applyCommand(before, null, { type: 'extension', blockId, data: data as never }, by));
    expect(refusal('total', { currency: 'dirham', rows: [] })).toBe('invalid');
    expect(refusal('p', rows(1))).toBe('selection');
    expect(refusal('total', rows(1), {})).toBe('locked');
    expect(refusal('total', totalBlock.data)).toBe('unchanged');
  });

  it('stands only where its host lets it, put or moved there', () => {
    const before = doc(text('p', ['a']), text('q', ['b']));
    const put = (at: DocumentSelection) => applyCommand(before, at, { type: 'insertContent', content: { blocks: [totalBlock] } }, placing);
    expect(reason(put(caret('p', 1)))).toBe('place');
    expect(reason(put(caret('q', 1)))).toBe('done');
    const end = doc(text('p', ['a']), text('q', ['b']), totalBlock);
    expect(reason(applyCommand(end, whole('total'), { type: 'move', to: -1 }, placing))).toBe('place');
    // Words written before it move it nowhere.
    expect(reason(applyCommand(end, caret('p', 1), { type: 'breakParagraph' }, placing))).toBe('done');
    expect(reason(applyCommand(end, caret('p', 1), { type: 'insertText', text: 'x' }, { ...placing, extensions: { 'invoice.total': { ...placed, place: () => { throw new Error('no'); } } } }))).toBe('done');
    expect(reason(put.call(null, caret('q', 1)))).toBe('done');
  });

  it('is not left where it cannot stand by what is put around it', () => {
    const end = doc(text('p', ['a']), totalBlock);
    const after: EditorCommand = { type: 'insertContent', content: { blocks: [text('n', ['after'])] } };
    // At the end, under it: it would no longer be last.
    expect(reason(applyCommand(end, { before: null }, after, placing))).toBe('place');
    expect(reason(applyCommand(end, { before: 'total' }, after, placing))).toBe('done');
    // A document that came with it elsewhere stops nothing.
    const wrong = doc(totalBlock, text('p', ['a']));
    expect(reason(applyCommand(wrong, caret('p', 1), { type: 'insertText', text: 'x' }, placing))).toBe('done');
  });

  it('that must stay is not replaced by another block under its id', () => {
    const kept: EditorHost = { ...host, extensions: { 'invoice.total': { ...known.extensions!['invoice.total'], removable: () => false } } };
    const before = doc(text('p', ['a']), totalBlock);
    const other = (block: Block) => ({ ...before, blocks: [text('p', ['a']), block] });
    const replace = (next: EditorDocument) => reason(applyCommand(before, null, { type: 'replaceDocument', document: next }, kept));
    expect(replace(other(text('total', ['Total : 0'])))).toBe('kept');
    // The same type, of a version its host does not know: nothing could change it again.
    expect(replace(other({ ...totalBlock, version: 9 }))).toBe('kept');
    expect(replace(other({ ...totalBlock, data: { currency: 'MAD', rows: [] } }))).toBe('done');
  });
});

describe('kept steps', () => {
  const key = { scope: { app: 'letters', account: '7', owner: '7', document: 'd1' }, revision: 'r5' };
  const steps = () => {
    let now = { document: letter(), selection: caret('p1', 0) as DocumentSelection | null };
    let history = EMPTY_HISTORY;
    for (const word of ['a', 'b', 'c']) {
      const result = applyCommand(now.document, now.selection, { type: 'insertText', text: word }, host);
      if (result.status !== 'done') throw new Error(reason(result));
      history = recordStep(history, now, { at: 0, after: result.selection, most: 40, within: 1000 });
      now = { document: result.document, selection: result.selection };
    }
    return history;
  };

  it('come back for the same document and save, each picture written once', () => {
    const history = steps();
    const kept = keepHistory(history, key);
    expect(kept.split(PICTURE)).toHaveLength(2);
    const back = openHistory(kept, key, host)!;
    expect(back).toEqual({ past: history.past, future: [] });
    // What a step did not change is one object in all of them, as it was.
    expect(back.past[0].document.blocks[3]).toBe(back.past[2].document.blocks[3]);
  });

  it('are not another’s, nor of another save, and never half read', () => {
    const kept = keepHistory(steps(), key);
    for (const name of Object.keys(key.scope)) expect(openHistory(kept, { ...key, scope: { ...key.scope, [name]: 'other' } }, host)).toBeNull();
    expect(openHistory(kept, { ...key, revision: 'r6' }, host)).toBeNull();
    for (const wrong of [null, '', '{', '{}', 'null', kept.replace('"format":1', '"format":2'), kept.replace('"schemaVersion":1', '"schemaVersion":2'), kept.replace('"ratio":2', '"ratio":"2"')]) expect(openHistory(wrong, key, host)).toBeNull();
    expect(openHistory(keepHistory(EMPTY_HISTORY, key), key, host)).toBeNull();
  });
});
