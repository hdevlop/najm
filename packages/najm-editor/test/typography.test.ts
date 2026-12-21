import { describe, expect, it } from 'bun:test';
import { clipboardText, type TableBlock, type TextBlock } from '../src';
import { checkDocument } from '../src/document/check';
import { createDocument } from '../src/document/document';
import { exportDocx, importDocx } from '../src/docx';
import { cellText, formatCells } from '../src/text/cells';
import { formatText, textState, toggledOn } from '../src/text/edit';

const block = (paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id: 'p', kind: 'text', paragraphs, ...more });

describe('words struck through, under or over the line', () => {
  it('are toggled, under and over replacing one another', () => {
    const text = block(['H2O et 1er']);
    const struck = formatText(text, { start: 0, end: 3 }, { toggle: 'strike' });
    expect(struck.runs).toEqual([{ start: 0, end: 3, strike: true }]);
    expect(formatText(struck, { start: 0, end: 3 }, { toggle: 'strike' }).runs).toBeUndefined();
    const under = formatText(text, { start: 1, end: 2 }, { toggle: 'subscript' });
    expect(under.runs).toEqual([{ start: 1, end: 2, script: 'sub' }]);
    // Over replaces under, and twice is off again.
    const over = formatText(under, { start: 1, end: 2 }, { toggle: 'superscript' });
    expect(over.runs).toEqual([{ start: 1, end: 2, script: 'super' }]);
    expect(formatText(over, { start: 1, end: 2 }, { toggle: 'superscript' }).runs).toBeUndefined();
    // Bold kept beside it.
    const bold = formatText(formatText(text, { start: 8, end: 10 }, { toggle: 'bold' }), { start: 8, end: 10 }, { toggle: 'superscript' });
    expect(bold.runs).toEqual([{ start: 8, end: 10, bold: true, script: 'super' }]);
    expect(toggledOn(textState(bold, { start: 8, end: 10 }).style, 'superscript')).toBe(true);
    expect(toggledOn(textState(bold, { start: 8, end: 10 }).style, 'subscript')).toBe(false);
  });

  it('on for all when on for some: a mixed selection is said as neither', () => {
    const mixed = formatText(block(['ab cd']), { start: 0, end: 2 }, { toggle: 'superscript' });
    expect(toggledOn(textState(mixed, { start: 0, end: 5 }).style, 'superscript')).toBe(false);
    expect(formatText(mixed, { start: 0, end: 5 }, { toggle: 'superscript' }).runs).toEqual([{ start: 0, end: 5, script: 'super' }]);
  });

  it('in a table’s cells, every one of them', () => {
    const table: TableBlock = { id: 't', kind: 'table', header: false, rows: [['m2', 'CO2'], ['a', 'b']], align: ['left', 'left'] };
    const area = { row: 0, column: 0, rows: 1, columns: 2 };
    const runs = (value: TableBlock) => [0, 1].map((column) => cellText(value, { row: 0, column }).runs ?? []);
    const done = formatCells(table, area, { toggle: 'strike' });
    expect(runs(done)).toEqual([[{ start: 0, end: 2, strike: true }], [{ start: 0, end: 3, strike: true }]]);
    expect(runs(formatCells(done, area, { toggle: 'strike' }))).toEqual([[], []]);
    const lowered = formatCells(table, { row: 0, column: 1, rows: 1, columns: 1 }, { toggle: 'subscript' });
    expect(runs(lowered)[1]).toEqual([{ start: 0, end: 3, script: 'sub' }]);
  });

  it('are what a document holds, and nothing else of the kind', () => {
    const document = (runs: unknown) => ({ ...createDocument({ language: 'fr', blocks: [] }), blocks: [block(['x2'], { runs } as Partial<TextBlock>)] });
    expect(checkDocument(document([{ start: 1, end: 2, script: 'super', strike: true }]))).toEqual([]);
    expect(checkDocument(document([{ start: 1, end: 2, script: 'middle' }]))).not.toEqual([]);
    expect(checkDocument(document([{ start: 1, end: 2, strike: false }]))).not.toEqual([]);
  });

  it('are copied as any editor reads them', () => {
    const { html } = clipboardText({ blocks: [block(['H2O non'], { runs: [{ start: 1, end: 2, script: 'sub' }, { start: 4, end: 7, strike: true, underline: true }] })] });
    expect(html).toContain('<sub><span>2</span></sub>');
    expect(html).toContain('text-decoration:underline line-through');
  });

  it('go to Word and back: words keep their look, a raised or lowered number is mathematics', async () => {
    const document = createDocument({ language: 'fr', blocks: [block(['Le 1er Mme barré H2O'], {
      runs: [{ start: 4, end: 6, script: 'super' }, { start: 8, end: 10, script: 'super', italic: true }, { start: 11, end: 16, strike: true }, { start: 18, end: 19, script: 'sub' }],
    })] });
    const { bytes } = await exportDocx(document);
    const back = await importDocx(bytes);
    const [read] = back.document.blocks as TextBlock[];
    expect(read.paragraphs).toEqual(['Le 1er Mme barré H₂O']);
    expect(read.runs).toEqual([{ start: 4, end: 6, script: 'super' }, { start: 8, end: 10, script: 'super', italic: true }, { start: 11, end: 16, strike: true }]);
    expect(back.notices.filter((notice) => notice.kind === 'formatting')).toEqual([]);
  });
});
