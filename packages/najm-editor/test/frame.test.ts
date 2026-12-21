import { describe, expect, it } from 'bun:test';
import { applyCommand, checkDocument, settleSelection, type Block, type DocumentSelection, type EditorCommand, type EditorDocument, type EditorHost, type TableBlock, type TextBlock } from '../src';
import { exportDocx, importDocx } from '../src/docx';
import { frozen, host as known } from './letter';

let count = 0;
const host: EditorHost = { ...known, newId: () => `new${++count}` };
const text = (id: string, paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id, kind: 'text', paragraphs, ...more });
const doc = (...blocks: Block[]): EditorDocument => frozen({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks });
function done(document: EditorDocument, selection: DocumentSelection, command: EditorCommand) {
  const result = applyCommand(document, selection, command, host);
  if (result.status !== 'done') throw new Error(`It is ${JSON.stringify(result)}`);
  expect(checkDocument(result.document, host)).toEqual([]);
  expect(settleSelection(result.document, result.selection, host)).toEqual(result.selection);
  return result;
}
const reason = (document: EditorDocument, selection: DocumentSelection, command: EditorCommand) => {
  const result = applyCommand(document, selection, command, host);
  return result.status === 'refused' ? result.reason : result.status;
};

const consigne = text('p', ['Exercice 1', 'Lis le texte.', 'Réponds aux questions\nen phrases.', 'Fin'], {
  runs: [{ start: 0, end: 10, bold: true }, { start: 14, end: 18, italic: true }],
  layout: [{ index: 0, title: true }, { index: 2, align: 'center', lineSpacing: { lines: 1.5 } }],
});

describe('a frame around paragraphs', () => {
  it('takes the paragraphs touched whole, with their look, the caret where it was', () => {
    count = 0;
    // From inside « Lis » to inside « Réponds »: both paragraphs, whole.
    const { document, selection, operation } = done(doc(consigne), { blockId: 'p', start: 13, end: 27 }, { type: 'frame', on: true });
    expect(operation).toBe('table');
    const [head, box, tail] = document.blocks as [TextBlock, TableBlock, TextBlock];
    expect(head).toEqual(text('p', ['Exercice 1'], { runs: [{ start: 0, end: 10, bold: true }], layout: [{ index: 0, title: true }] }));
    // A soft break ends a paragraph in a cell, which keeps the look of the one it was in.
    expect(box).toEqual({
      id: 'new1', kind: 'table', rows: [['Lis le texte.\nRéponds aux questions\nen phrases.']], align: ['left'], header: false, borders: 'outside',
      formats: [{ row: 0, column: 0, runs: [{ start: 3, end: 7, italic: true }], layout: [{ index: 1, align: 'center', lineSpacing: { lines: 1.5 } }, { index: 2, align: 'center', lineSpacing: { lines: 1.5 } }] }],
    });
    expect(tail).toEqual(text('new2', ['Fin']));
    expect(selection).toEqual({ blockId: 'new1', cell: { row: 0, column: 0 }, start: 2, end: 16 });
    // One only begun at the selection's end stays out.
    expect((done(doc(consigne), { blockId: 'p', start: 13, end: 25 }, { type: 'frame', on: true }).document.blocks[1] as TableBlock).rows).toEqual([['Lis le texte.']]);
  });

  it('is one cell of the colour asked for, and reads from the right in an Arabic document', () => {
    count = 0;
    const all = done(doc(text('p', ['Un', 'Deux'])), { blockId: 'p', start: 0, end: 3 }, { type: 'frame', on: true, shade: 'f2f2f2' });
    expect(all.document.blocks).toEqual([{ id: 'new1', kind: 'table', rows: [['Un']], align: ['left'], header: false, borders: 'outside', shading: [{ row: 0, column: 0, color: 'f2f2f2' }] }, text('p', ['Deux'])]);
    // Arabic: the cell reads from the right.
    const arabic = done({ ...doc(text('p', ['مرحبا'])), language: 'ar' }, { blockId: 'p', start: 2, end: 2 }, { type: 'frame', on: true });
    expect((arabic.document.blocks[0] as TableBlock).align).toEqual(['right']);
  });

  it('is refused where a cell would lose something, or the selection is not in words', () => {
    const breaking = doc(text('p', ['a', 'b'], { layout: [{ index: 1, pageBreak: true }] }));
    expect(reason(breaking, { blockId: 'p', start: 0, end: 3 }, { type: 'frame', on: true })).toBe('place');
    expect(reason(breaking, { blockId: 'p', start: 0, end: 0 }, { type: 'frame', on: true })).toBe('done');
    const noted = doc(text('p', ['a'], { layout: [{ index: 0, annotations: { 'invoice.due': '2026-12-31' } }] }));
    expect(reason(noted, { blockId: 'p', start: 0, end: 0 }, { type: 'frame', on: true })).toBe('place');
    const grid: TableBlock = { id: 'g', kind: 'table', rows: [['a', 'b']], align: ['left', 'left'], header: false };
    expect(reason(doc(grid), { blockId: 'g', cell: { row: 0, column: 0 }, start: 0, end: 0 }, { type: 'frame', on: true })).toBe('place');
    // A table of more than one cell is no frame.
    expect(reason(doc(grid), { blockId: 'g', cell: { row: 0, column: 0 }, start: 0, end: 0 }, { type: 'frame', on: false })).toBe('place');
  });

  it('gives its words back as paragraphs, as they are written there', () => {
    count = 0;
    const framed = done(doc(consigne), { blockId: 'p', start: 13, end: 27 }, { type: 'frame', on: true });
    const back = done(framed.document, framed.selection, { type: 'frame', on: false });
    expect(back.document.blocks[1]).toEqual(text('new3', ['Lis le texte.', 'Réponds aux questions', 'en phrases.'], {
      runs: [{ start: 3, end: 7, italic: true }], layout: [{ index: 1, align: 'center', lineSpacing: { lines: 1.5 } }, { index: 2, align: 'center', lineSpacing: { lines: 1.5 } }],
    }));
    expect(back.selection).toEqual({ blockId: 'new3', start: 2, end: 16 });
    // The whole table selected: all its words.
    const whole = done(framed.document, { anchor: { blockId: 'new1', whole: true }, focus: { blockId: 'new1', whole: true } }, { type: 'frame', on: false });
    expect(whole.selection).toEqual({ blockId: 'new4', start: 0, end: 47 });
  });

  it('goes to Word as a framed cell and comes back as one, its colour with it', async () => {
    count = 0;
    const { document } = done(doc(consigne), { blockId: 'p', start: 13, end: 13 }, { type: 'frame', on: true, shade: 'fff2cc' });
    const back = await importDocx((await exportDocx(document)).bytes);
    const box = back.document.blocks.find((block): block is TableBlock => block.kind === 'table')!;
    expect([box.rows, box.borders, box.shading]).toEqual([[['Lis le texte.']], 'outside', [{ row: 0, column: 0, color: 'fff2cc' }]]);
  });
});
