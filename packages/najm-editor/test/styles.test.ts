import { describe, expect, it } from 'bun:test';
import { applyCommand, checkDocument, type Block, type DocumentSelection, type EditorCommand, type EditorDocument, type ParagraphStyle, type StylePreset, type TableBlock, type TextBlock } from '../src';
import { withCellText, cellText } from '../src/text/cells';
import { formatText, heldStyle, nextStyle, textState } from '../src/text/edit';
import { frozen, host } from './letter';

const text = (id: string, paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id, kind: 'text', paragraphs, ...more });
const doc = (...blocks: Block[]): EditorDocument => frozen({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks });
function done(document: EditorDocument, selection: DocumentSelection, command: EditorCommand) {
  const result = applyCommand(document, selection, command, host);
  if (result.status !== 'done') throw new Error(`It is ${JSON.stringify(result)}`);
  expect(checkDocument(result.document, host)).toEqual([]);
  return result;
}

/** As a gallery offers them: the editor's two, and two of a host's. */
const STYLES: ParagraphStyle[] = [
  { key: 'normal', preset: { paragraph: { title: undefined } } },
  { key: 'title', preset: { paragraph: { title: true } } },
  { key: 'subtitle', preset: { paragraph: { before: 12, align: 'center' }, style: { bold: true, pt: 13 } }, next: 'instruction' },
  { key: 'instruction', preset: { style: { italic: true } }, next: 'instruction' },
];
const among = STYLES.map((each) => each.preset);
const style = (key: string): StylePreset => STYLES.find((each) => each.key === key)!.preset;
const runsOf = (block: TextBlock) => block.runs?.map(({ start, end, ...look }) => ({ start, end, ...look }));

describe('a style chosen among others', () => {
  it('replaces what a whole paragraph shares, and keeps what only some of its words have', () => {
    // « Lire » italic alone, the whole line red: the red is the paragraph's look, the italic the writer's.
    const block = text('p', ['Lire le texte'], { runs: [{ start: 0, end: 4, italic: true, color: 'c00000' }, { start: 4, end: 13, color: 'c00000' }] });
    const sub = formatText(block, { start: 2, end: 2 }, { preset: style('subtitle'), among });
    expect(sub.layout).toEqual([{ index: 0, before: 12, align: 'center' }]);
    // Red is no style's: it stays. Italic is a style's, but on some words only: they keep it.
    expect(runsOf(sub)).toEqual([{ start: 0, end: 4, italic: true, color: 'c00000', bold: true, pt: 13 }, { start: 4, end: 13, color: 'c00000', bold: true, pt: 13 }]);
    // Back to Normal: what the subtitle set goes, the italic word stays.
    const normal = formatText(sub, { start: 2, end: 2 }, { preset: style('normal'), among });
    expect(normal).toEqual(block);
    // Without the others, as before: only what it names.
    expect(formatText(sub, { start: 2, end: 2 }, { preset: style('normal') })).toEqual({ ...sub, layout: sub.layout });
  });

  it('takes an exact size and a step of size as one format: a size some words have stays', () => {
    const block = text('p', ['Grand et petit'], { runs: [{ start: 0, end: 5, size: 'large' }] });
    const sub = formatText(block, { start: 0, end: 0 }, { preset: style('subtitle'), among });
    expect(runsOf(sub)).toEqual([{ start: 0, end: 5, size: 'large', bold: true }, { start: 5, end: 14, bold: true, pt: 13 }]);
    // The whole line at one size: the style's own replaces it.
    const all = formatText(text('p', ['Tout'], { runs: [{ start: 0, end: 4, size: 'large' }] }), { start: 0, end: 0 }, { preset: style('subtitle'), among });
    expect(runsOf(all)).toEqual([{ start: 0, end: 4, bold: true, pt: 13 }]);
  });

  it('judges each paragraph by its own words, and goes the same way in a cell', () => {
    const block = text('p', ['Un mot', 'Tout'], { runs: [{ start: 0, end: 2, underline: true }, { start: 7, end: 11, italic: true }] });
    const set = formatText(block, { start: 1, end: 9 }, { preset: style('title'), among });
    // The second line's italic is the whole of it: an instruction, which the title replaces.
    expect(runsOf(set)).toEqual([{ start: 0, end: 2, underline: true }]);
    expect(set.layout).toEqual([{ index: 0, title: true }, { index: 1, title: true }]);
    const table: TableBlock = withCellText({ id: 'grid', kind: 'table', rows: [['']], align: ['left'], header: false }, { row: 0, column: 0 }, block);
    const after = done(doc(table), { blockId: 'grid', cell: { row: 0, column: 0 }, start: 1, end: 9 }, { type: 'format', format: { preset: style('title'), among } }).document.blocks[0] as TableBlock;
    expect(cellText(after, { row: 0, column: 0 }).runs).toEqual(set.runs);
  });

  it('is the one the gallery shows: the last that holds, past Normal', () => {
    const sub = formatText(text('p', ['Partie A']), { start: 0, end: 0 }, { preset: style('subtitle'), among });
    const state = textState(sub, { start: 0, end: 8 });
    expect(heldStyle(STYLES, state.paragraph, state.style)?.key).toBe('subtitle');
    expect(heldStyle(STYLES, {}, {})).toBeUndefined();
  });
});

describe('Enter at the end of a paragraph in a style', () => {
  const title = () => doc(text('p', ['Devoir', 'Suite'], { runs: [{ start: 0, end: 6, color: '1f4e79' }], layout: [{ index: 0, title: true, direction: 'rtl', align: 'center' }] }));
  const enter = (document: EditorDocument, at: DocumentSelection, styles?: readonly ParagraphStyle[]) => done(document, at, { type: 'breakParagraph', styles });

  it('goes on in Normal after a title; in its middle or at its start, a title on both sides', () => {
    const end = enter(title(), { blockId: 'p', start: 6, end: 6 }, STYLES);
    // What the writer set, the direction and the centring, goes on; the heading does not.
    expect((end.document.blocks[0] as TextBlock).layout).toEqual([{ index: 0, title: true, direction: 'rtl', align: 'center' }, { index: 1, direction: 'rtl', align: 'center' }]);
    expect(end.selection).toEqual({ blockId: 'p', start: 7, end: 7 });
    for (const at of [0, 3]) {
      const cut = enter(title(), { blockId: 'p', start: at, end: at }, STYLES);
      expect((cut.document.blocks[0] as TextBlock).layout?.slice(0, 2)).toEqual([{ index: 0, title: true, direction: 'rtl', align: 'center' }, { index: 1, title: true, direction: 'rtl', align: 'center' }]);
    }
    // No styles said: a title is still followed by plain words.
    expect((enter(title(), { blockId: 'p', start: 6, end: 6 }).document.blocks[0] as TextBlock).layout?.[1]).toEqual({ index: 1, direction: 'rtl', align: 'center' });
  });

  it('goes on in the style it names next, and keeps one that names itself', () => {
    const sub = doc(formatText(text('p', ['Partie A']), { start: 0, end: 0 }, { preset: style('subtitle'), among }));
    const after = enter(sub, { blockId: 'p', start: 8, end: 8 }, STYLES).document.blocks[0] as TextBlock;
    // The subtitle's spacing and centring are its own: the instruction after it has neither.
    expect(after.paragraphs).toEqual(['Partie A', '']);
    expect(after.layout).toEqual([{ index: 0, before: 12, align: 'center' }]);
    expect(nextStyle(after, 8, STYLES)?.key).toBe('instruction');
    const instruction = doc(formatText(text('p', ['Lire']), { start: 0, end: 0 }, { preset: style('instruction'), among }));
    expect(nextStyle(instruction.blocks[0] as TextBlock, 4, STYLES)).toBeUndefined();
    // Not at the end: none.
    expect(nextStyle(sub.blocks[0] as TextBlock, 3, STYLES)).toBeUndefined();
  });

  it('in a cell too', () => {
    const table: TableBlock = withCellText({ id: 'grid', kind: 'table', rows: [['']], align: ['left'], header: false }, { row: 0, column: 0 },
      formatText(text('c', ['Partie A']), { start: 0, end: 0 }, { preset: style('subtitle'), among }));
    const after = enter(doc(table), { blockId: 'grid', cell: { row: 0, column: 0 }, start: 8, end: 8 }, STYLES).document.blocks[0] as TableBlock;
    expect(cellText(after, { row: 0, column: 0 }).layout).toEqual([{ index: 0, before: 12, align: 'center' }]);
  });
});
