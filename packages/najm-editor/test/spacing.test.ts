import { describe, expect, it } from 'bun:test';
import { unzipSync } from 'fflate';
import { clipboardText, type TableBlock, type TextBlock } from '../src';
import { lineHeightOf, spacingOfHeight } from '../src/clipboard/look';
import { checkDocument } from '../src/document/check';
import { createDocument } from '../src/document/document';
import { exportDocx, importDocx } from '../src/docx';
import { cellText, formatCells } from '../src/text/cells';
import { formatText } from '../src/text/edit';
import { opened, p, r } from './word';

const block = (paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id: 'p', kind: 'text', paragraphs, ...more });
const raw = (layout: unknown) => ({ ...createDocument({ language: 'fr', blocks: [] }), blocks: [block(['a'], { layout } as Partial<TextBlock>)] });
const xmlOf = (bytes: Uint8Array) => new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);

describe('a line height said exactly', () => {
  it('is Word’s lines by hundredths or points by twentieths, and an older document stays right', () => {
    for (const lineSpacing of [{ lines: 1 }, { lines: 1.15 }, { lines: 0.5 }, { lines: 5 }, { pt: 14 }, { pt: 20.55 }]) expect(checkDocument(raw([{ index: 0, lineSpacing }]))).toEqual([]);
    for (const lineSpacing of [{ lines: 1.155 }, { lines: 6 }, { pt: 0.5 }, { pt: 14.01 }, { lines: 1, pt: 2 }, {}, { em: 2 }]) expect(checkDocument(raw([{ index: 0, lineSpacing }])), JSON.stringify(lineSpacing)).not.toEqual([]);
    expect(checkDocument(raw([{ index: 0, spacing: 'airy', before: 6, after: 12 }]))).toEqual([]);
  });

  it('is drawn over a step said too; a step alone as before', () => {
    expect(lineHeightOf({ spacing: 'airy', lineSpacing: { lines: 1.5 } })).toBe(1.725);
    expect(lineHeightOf({ lineSpacing: { pt: 18 } })).toBe('18pt');
    expect(lineHeightOf({ spacing: 'airy' })).toBe(2);
    expect(lineHeightOf({})).toBeUndefined();
    // Read back as a step where it is one, else as Word's lines, never rounded to a step.
    expect([spacingOfHeight(1.5), spacingOfHeight(1.725), spacingOfHeight(1.15), spacingOfHeight(1.4)]).toEqual([{ spacing: 'normal' }, { lineSpacing: { lines: 1.5 } }, { lineSpacing: { lines: 1 } }, { lineSpacing: { lines: 1.22 } }]);
  });

  it('is said one way: a step takes the exact height away and the other way round, both in one step, in cells too', () => {
    const exact = formatText(block(['a', 'b'], { layout: [{ index: 0, spacing: 'airy', before: 6 }] }), { start: 0, end: 3 }, { paragraph: { lineSpacing: { pt: 18 } } });
    expect(exact.layout).toEqual([{ index: 0, before: 6, lineSpacing: { pt: 18 } }, { index: 1, lineSpacing: { pt: 18 } }]);
    expect(formatText(exact, { start: 0, end: 1 }, { paragraph: { spacing: 'compact' } }).layout).toEqual([{ index: 0, before: 6, spacing: 'compact' }, { index: 1, lineSpacing: { pt: 18 } }]);
    // Automatic: neither.
    expect(formatText(exact, { start: 0, end: 3 }, { paragraph: { spacing: undefined, lineSpacing: undefined } }).layout).toEqual([{ index: 0, before: 6 }]);
    // Clearing the paragraph takes it away with its other looks.
    expect(formatText(exact, { start: 0, end: 3 }, { clear: true }).layout).toBeUndefined();
    const table: TableBlock = { id: 't', kind: 'table', header: false, rows: [['a', 'b']], align: ['left', 'left'] };
    const cells = formatCells(table, { row: 0, column: 0, rows: 1, columns: 2 }, { paragraph: { lineSpacing: { lines: 2 }, after: 4 } });
    expect([0, 1].map((column) => cellText(cells, { row: 0, column }).layout)).toEqual([[{ index: 0, lineSpacing: { lines: 2 }, after: 4 }], [{ index: 0, lineSpacing: { lines: 2 }, after: 4 }]]);
  });

  it('is copied as any editor reads it', () => {
    const { html } = clipboardText({ blocks: [block(['a', 'b'], { layout: [{ index: 0, lineSpacing: { lines: 1.5 } }, { index: 1, lineSpacing: { pt: 18 } }] })] });
    expect(html).toContain('line-height:1.725');
    expect(html).toContain('line-height:18pt');
  });

  it('goes to Word as Word says it and comes back the same, a step as a step', async () => {
    const document = createDocument({ language: 'fr', blocks: [block(['un', 'deux', 'trois', 'quatre'], { layout: [{ index: 0, lineSpacing: { lines: 1.5 } }, { index: 1, lineSpacing: { pt: 18 }, before: 6, after: 3 }, { index: 2, spacing: 'airy' }, { index: 3, lineSpacing: { lines: 1.08 } }] })] });
    const { bytes } = await exportDocx(document);
    const xml = xmlOf(bytes);
    expect(xml).toContain('w:line="360" w:lineRule="auto"');
    expect(xml).toContain('w:before="120" w:after="60" w:line="360" w:lineRule="exact"');
    expect(xml).toContain('w:line="259" w:lineRule="auto"');
    const back = await importDocx(bytes);
    expect((back.document.blocks[0] as TextBlock).layout).toEqual((document.blocks[0] as TextBlock).layout);
    expect(back.notices).toEqual([]);
  });

  it('is read from another’s Word file exactly: its lines, its points, « at least » said once as « exactly »', async () => {
    const { document, notices } = await opened([
      p(r('simple')), p(r('un et demi'), '<w:spacing w:line="360" w:lineRule="auto"/>'), p(r('exact'), '<w:spacing w:line="370" w:lineRule="exact"/>'),
      p(r('au moins'), '<w:spacing w:line="300" w:lineRule="atLeast"/>'), p(r('encore'), '<w:spacing w:line="300" w:lineRule="atLeast"/>'),
    ].join(''));
    expect((document.blocks[0] as TextBlock).layout?.map(({ lineSpacing }) => lineSpacing)).toEqual([{ lines: 1 }, { lines: 1.5 }, { pt: 18.5 }, { pt: 15 }, { pt: 15 }]);
    expect(notices.filter((notice) => notice.kind === 'lineAtLeast')).toHaveLength(1);
  });
});
