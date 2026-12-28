import { describe, expect, test } from 'bun:test';
import { TAB_KINDS, applyCommand, type EditorDocument, type TabStop, type TableBlock, type TextBlock } from '../src';
import { checkDocument } from '../src/document/check';
import { createDocument } from '../src/document/document';
import { exportDocx, importDocx } from '../src/docx';
import { nextKind, rulerStops, stopAt } from '../src/react/tabDrag';
import { formatText } from '../src/text/edit';

const block = (layout?: TextBlock['layout']): TextBlock => ({ id: 'p', kind: 'text', paragraphs: ['un\tdeux', 'trois\tquatre', 'cinq'], ...(layout ? { layout } : {}) });
const stop = (at: number, kind: TabStop['kind'] = 'start', leader?: TabStop['leader']): TabStop => ({ at, kind, ...(leader ? { leader } : {}) });
const whole = { start: 0, end: 'un\tdeux\ntrois'.length };

describe('a tab stop placed, moved or taken away on several paragraphs', () => {
  test('placed on each, in order, over one at its place; each keeps its others', () => {
    const was = block([{ index: 0, tabs: [stop(36), stop(200, 'end', 'dot')] }, { index: 1, align: 'center' }, { index: 2, tabs: [stop(50)] }]);
    expect(formatText(was, whole, { tabStop: { to: stop(100, 'decimal') } }).layout).toEqual([
      { index: 0, tabs: [stop(36), stop(100, 'decimal'), stop(200, 'end', 'dot')] }, { index: 1, align: 'center', tabs: [stop(100, 'decimal')] }, { index: 2, tabs: [stop(50)] },
    ]);
    expect(formatText(was, { start: 0, end: 0 }, { tabStop: { to: stop(200, 'center') } }).layout?.[0].tabs).toEqual([stop(36), stop(200, 'center')]);
  });

  test('moved past another, it stands in its order; taken away, nothing is said where none is left', () => {
    const was = block([{ index: 0, tabs: [stop(36, 'center'), stop(100)] }, { index: 1, tabs: [stop(36, 'center')] }]);
    expect(formatText(was, whole, { tabStop: { from: 36, to: stop(150, 'center') } }).layout).toEqual([{ index: 0, tabs: [stop(100), stop(150, 'center')] }, { index: 1, tabs: [stop(150, 'center')] }]);
    expect(formatText(was, whole, { tabStop: { from: 36 } }).layout).toEqual([{ index: 0, tabs: [stop(100)] }]);
  });

  test('moving a shared position preserves each paragraph’s kind and leader', () => {
    const was = block([{ index: 0, tabs: [stop(144)] }, { index: 1, tabs: [stop(144, 'decimal', 'dot'), stop(250)] }]);
    expect(formatText(was, whole, { tabStop: { from: 144, to: stop(180) } }).layout).toEqual([
      { index: 0, tabs: [stop(180)] }, { index: 1, tabs: [stop(180, 'decimal', 'dot'), stop(250)] },
    ]);
  });

  test('in a table\'s cells too; one too many or out of reach is refused, one that is not there changes nothing', () => {
    const grid: TableBlock = { id: 't', kind: 'table', header: false, rows: [['a\tb', 'c']], align: ['left', 'left'] };
    const document: EditorDocument = createDocument({ language: 'fr', blocks: [block([{ index: 0, tabs: Array.from({ length: 64 }, (_, at) => stop(at + 1)) }]), grid] });
    const run = (selection: Parameters<typeof applyCommand>[1], tabStop: { from?: number; to?: TabStop }) => applyCommand(document, selection, { type: 'format', format: { tabStop } });
    const cell = run({ blockId: 't', cell: { row: 0, column: 0 }, start: 0, end: 0 }, { to: stop(40) });
    if (cell.status !== 'done') throw new Error(cell.status);
    expect((cell.document.blocks[1] as TableBlock).formats).toEqual([{ row: 0, column: 0, layout: [{ index: 0, tabs: [stop(40)] }] }]);
    expect(checkDocument(cell.document)).toEqual([]);
    const caret = { blockId: 'p', start: 0, end: 0 };
    expect(run(caret, { to: stop(300) }).status).toBe('refused');
    expect(run({ ...caret, start: 9, end: 9 }, { to: stop(1600) }).status).toBe('refused');
    expect(run(caret, { from: 500 }).status).toBe('unchanged');
  });

  test('every kind the ruler places comes back from Word at its place, French or Arabic', async () => {
    for (const language of ['fr', 'ar']) {
      let words = block();
      TAB_KINDS.forEach((kind, index) => { words = formatText(words, whole, { tabStop: { to: { at: stopAt(17 * (index + 1), 160), kind } } }); });
      const { document } = await importDocx((await exportDocx(createDocument({ language, blocks: [words] }))).bytes);
      const read = (document.blocks[0] as TextBlock).layout!;
      expect(read[0].tabs).toEqual(words.layout![0].tabs!);
      expect(read[1].tabs).toEqual(words.layout![1].tabs!);
    }
  });
});

describe('tab stops on the ruler', () => {
  test('the selector goes through Word\'s kinds and round', () => {
    const seen = TAB_KINDS.map((_, index) => TAB_KINDS.slice(0, index).reduce((kind) => nextKind(kind, TAB_KINDS), 'start' as TabStop['kind']));
    expect(seen).toEqual([...TAB_KINDS]);
    expect(nextKind('bar', TAB_KINDS)).toBe('start');
  });

  test('a place is kept to the millimetre, or the tenth, in the writing room; one already out of it goes no further out', () => {
    expect(stopAt(50.4, 160)).toBe(Math.round((50 / 25.4) * 72 * 20) / 20);
    expect(stopAt(50.44, 160, 0.1)).toBe(Math.round((50.4 / 25.4) * 72 * 20) / 20);
    expect(stopAt(-5, 160)).toBe(0);
    expect(stopAt(500, 160)).toBe(Math.round((160 / 25.4) * 72 * 20) / 20);
    expect(stopAt(500, 160, 1, 720)).toBe(720);
    expect(stopAt(-50, 160, 1, -36)).toBe(-36);
  });

  test('every stop of the paragraphs selected, the ones not on all said so', () => {
    expect(rulerStops([{ tabs: [stop(36), stop(100, 'end')] }, { tabs: [stop(36), stop(72)] }])).toEqual([stop(36), { ...stop(72), partly: true }, { ...stop(100, 'end'), partly: true }]);
    expect(rulerStops([{ tabs: [stop(36, 'center')] }, { tabs: [stop(36)] }])).toEqual([{ ...stop(36, 'center'), partly: true }]);
    expect(rulerStops([{ tabs: [stop(36)] }, {}])).toEqual([{ ...stop(36), partly: true }]);
    expect(rulerStops([{}])).toEqual([]);
  });
});
