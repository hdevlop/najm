import { describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { unzipSync } from 'fflate';
import {
  applyCommand, clipboardText, indentFields, paragraphIndents, recordStep, undoStep,
  EMPTY_HISTORY, INDENT_STEP_PT, type DocumentSelection, type EditorDocument, type TableBlock, type TextBlock,
} from '../src';
import { checkDocument } from '../src/document/check';
import { createDocument } from '../src/document/document';
import { exportDocx, importDocx } from '../src/docx';
import { selectedParagraphs } from '../src/commands/commands';
import { TextContent } from '../src/react/TextContent';
import { cellText, formatCells } from '../src/text/cells';
import { formatText, textState } from '../src/text/edit';
import { host } from './letter';
import { SPACES, STYLES, list, opened, p, r, tbl, tc, tr } from './word';

const block = (paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id: 'p', kind: 'text', paragraphs, ...more });
const raw = (layout: unknown) => ({ ...createDocument({ language: 'fr', blocks: [] }), blocks: [block(['a'], { layout } as Partial<TextBlock>)] });
const xmlOf = (bytes: Uint8Array) => new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
const grid: TableBlock = { id: 't', kind: 'table', header: false, rows: [['a', 'b']], align: ['left', 'left'] };

describe('indents said exactly', () => {
  it('are points by twentieths, as far as Word goes, beside the steps an older document has, in cells too', () => {
    for (const layout of [{ indentStart: 18 }, { indentStart: -14.2 }, { indentEnd: 28.35 }, { firstLine: -36 }, { firstLine: 7.05, indentStart: 1584 }, { indent: 2, indentStart: 18 }, { indentEnd: -1584 }]) {
      expect(checkDocument(raw([{ index: 0, ...layout }])), JSON.stringify(layout)).toEqual([]);
    }
    for (const layout of [{ indentStart: 18.01 }, { indentEnd: 1584.05 }, { firstLine: -2000 }, { indentStart: '18pt' }, { firstLine: Number.NaN }]) {
      expect(checkDocument(raw([{ index: 0, ...layout }])), JSON.stringify(layout)).not.toEqual([]);
    }
    // An older document: steps only, unchanged and valid.
    expect(checkDocument(raw([{ index: 0, indent: 3, list: 'bullet' }]))).toEqual([]);
    const cells = { ...createDocument({ language: 'fr', blocks: [] }), blocks: [{ ...grid, formats: [{ row: 0, column: 0, layout: [{ index: 0, indentStart: 9.5, firstLine: -9.5, indentEnd: 4 }] }] }] };
    expect(checkDocument(cells)).toEqual([]);
  });

  it('are drawn as said: the length over the step, a whole step as a step, zero as nothing', () => {
    expect(paragraphIndents({})).toEqual({ start: 0, end: 0, firstLine: 0 });
    expect(paragraphIndents({ indent: 2 })).toEqual({ start: 72, end: 0, firstLine: 0 });
    // Precedence: `indentStart`, where said, is the start; `indent` then says nothing.
    expect(paragraphIndents({ indent: 2, indentStart: 18, indentEnd: 9, firstLine: -18 })).toEqual({ start: 18, end: 9, firstLine: -18 });
    expect(INDENT_STEP_PT).toBe(36);
    expect(indentFields({ start: 108, end: 0, firstLine: 0 })).toEqual({ indent: 3, indentStart: undefined, indentEnd: undefined, firstLine: undefined });
    expect(indentFields({ start: 35.4499, end: -0.01, firstLine: 252 })).toEqual({ indent: undefined, indentStart: 35.45, indentEnd: undefined, firstLine: 252 });
    // Seven steps is past the steps: a length; and past Word's most, Word's most.
    expect(indentFields({ start: 252, end: 5000, firstLine: -5000 })).toEqual({ indent: undefined, indentStart: 252, indentEnd: 1584, firstLine: -1584 });
  });

  it('are drawn on the paragraph’s sides, the first line as its indent, a list’s as its marker’s place', () => {
    const html = renderToStaticMarkup(createElement(TextContent, {
      content: block(['un', 'deux', 'trois', 'quatre'], { layout: [{ index: 0, indent: 2 }, { index: 1, indentStart: 18, indentEnd: 9, firstLine: -18, direction: 'rtl' }, { index: 2, list: 'bullet', indentStart: 54, firstLine: -9 }] }),
    }));
    expect(html).toContain('margin-inline-start:72pt');
    expect(html).toContain('dir="rtl" style="margin-inline-start:18pt;margin-inline-end:9pt;text-indent:-18pt"');
    expect(html).toContain('margin-inline-start:54pt;--ne-first:-9pt"');
    expect(html).not.toContain('text-indent:-9pt');
  });

  it('are set by one command on every paragraph reached, a step’s length as the step, the others kept', () => {
    const start = block(['a', 'b', 'c'], { layout: [{ index: 0, indent: 2, align: 'center' }, { index: 1, indentEnd: 9 }] });
    const set = formatText(start, { start: 0, end: 3 }, { paragraph: { indentStart: 20, firstLine: -20 } });
    expect(set.layout).toEqual([{ index: 0, align: 'center', indentStart: 20, firstLine: -20 }, { index: 1, indentEnd: 9, indentStart: 20, firstLine: -20 }]);
    // A length that is a whole step is the step; zero is nothing; a step said takes the length away.
    expect(formatText(set, { start: 0, end: 1 }, { paragraph: { indentStart: 72, firstLine: 0 } }).layout?.[0]).toEqual({ index: 0, align: 'center', indent: 2 });
    expect(formatText(set, { start: 0, end: 1 }, { paragraph: { indent: 1 } }).layout?.[0]).toEqual({ index: 0, align: 'center', indent: 1, firstLine: -20 });
    expect(formatText(set, { start: 0, end: 3 }, { paragraph: { indentStart: undefined, indentEnd: undefined, firstLine: undefined } }).layout).toEqual([{ index: 0, align: 'center' }]);
    // Clearing a paragraph's look takes them all.
    expect(formatText(set, { start: 0, end: 3 }, { clear: true }).layout).toBeUndefined();
    // The state says them, for a ruler to show.
    expect(textState(set, { start: 2, end: 2 }).paragraph).toEqual({ indentEnd: 9, indentStart: 20, firstLine: -20 });
  });

  it('are said as Word’s paragraph dialog says them, each paragraph keeping what is not said', () => {
    const start = block(['a', 'b', 'c'], { layout: [{ index: 0, indent: 2, align: 'center' }, { index: 1, indentStart: 40, firstLine: -18, indentEnd: 9 }] });
    const all = { start: 0, end: 5 };
    const set = (indents: { outer?: number; firstLine?: number }, paragraph = {}) => formatText(start, all, { paragraph, indents }).layout;
    // Where the furthest line out begins: a hanging paragraph's others stay as far in from it.
    expect(set({ outer: 0 })).toEqual([{ index: 0, align: 'center' }, { index: 1, indentStart: 18, firstLine: -18, indentEnd: 9 }]);
    // Hanging: the first line stays, the others go in.
    expect(set({ firstLine: -36 })).toEqual([{ index: 0, indent: 3, align: 'center', firstLine: -36 }, { index: 1, indentStart: 58, firstLine: -36, indentEnd: 9 }, { index: 2, indent: 1, firstLine: -36 }]);
    // None: they all begin where the first did.
    expect(set({ firstLine: 0 })).toEqual([{ index: 0, indent: 2, align: 'center' }, { index: 1, indentStart: 22, indentEnd: 9 }]);
    // With the other side and the room around, in one command.
    expect(set({ outer: -10, firstLine: 20 }, { indentEnd: undefined, before: 6 })).toEqual([0, 1, 2].map((index) => ({ index, ...(index ? {} : { align: 'center' as const }), before: 6, indentStart: -10, firstLine: 20 })));
    // Nothing said, nothing changed.
    expect(set({})).toEqual(start.layout);
  });

  it('go to the next whole step with the indent buttons, as in Word, and stop at the first and the last', () => {
    const at = (layout: TextBlock['layout'], by: -1 | 1) => formatText(block(['a'], { layout }), { start: 0, end: 0 }, { indent: by }).layout;
    expect(at([{ index: 0, indentStart: 20, firstLine: -10 }], 1)).toEqual([{ index: 0, indent: 1, firstLine: -10 }]);
    expect(at([{ index: 0, indentStart: 50 }], -1)).toEqual([{ index: 0, indent: 1 }]);
    expect(at([{ index: 0, indentStart: 20 }], -1)).toBeUndefined();
    expect(at([{ index: 0, indentStart: -20 }], 1)).toBeUndefined();
    expect(at([{ index: 0, indentStart: -20 }], -1)).toEqual([{ index: 0, indentStart: -20 }]);
    expect(at([{ index: 0, indentStart: 250 }], 1)).toEqual([{ index: 0, indentStart: 250 }]);
    expect(at([{ index: 0, indentStart: 250 }], -1)).toEqual([{ index: 0, indent: 6 }]);
    expect(at([{ index: 0, indent: 6 }], 1)).toEqual([{ index: 0, indent: 6 }]);
    expect(at(undefined, 1)).toEqual([{ index: 0, indent: 1 }]);
  });

  it('are one change, undone as one, in words and in cells', () => {
    const document: EditorDocument = createDocument({ language: 'fr', blocks: [block(['un', 'deux']), grid] });
    const cases: [DocumentSelection, (after: EditorDocument) => unknown][] = [
      [{ blockId: 'p', start: 1, end: 6 }, (after) => (after.blocks[0] as TextBlock).layout],
      [{ blockId: 't', cells: { row: 0, column: 0, rows: 1, columns: 2 } }, (after) => [0, 1].flatMap((column) => cellText(after.blocks[1] as TableBlock, { row: 0, column }).layout ?? [])],
    ];
    const indents = { indentStart: 18, indentEnd: 9, firstLine: -18 };
    for (const [selection, layoutOf] of cases) {
      const result = applyCommand(document, selection, { type: 'format', format: { paragraph: indents } }, host);
      if (result.status !== 'done') throw new Error(result.status);
      expect(checkDocument(result.document)).toEqual([]);
      // Two paragraphs, or two cells of one each.
      expect(layoutOf(result.document)).toEqual('cells' in selection ? [{ index: 0, ...indents }, { index: 0, ...indents }] : [{ index: 0, ...indents }, { index: 1, ...indents }]);
      const history = recordStep(EMPTY_HISTORY, { document, selection }, { at: 0, after: result.selection, most: 40, within: 1000 });
      expect(undoStep(history, { document: result.document, selection: result.selection })?.step.document).toEqual(document);
    }
    // In cells, as in words.
    const cells = formatCells(grid, { row: 0, column: 0, rows: 1, columns: 2 }, { paragraph: { firstLine: 14.2 } });
    expect([0, 1].map((column) => cellText(cells, { row: 0, column }).layout)).toEqual([[{ index: 0, firstLine: 14.2 }], [{ index: 0, firstLine: 14.2 }]]);
  });

  it('know every paragraph a dialog would change, a cell’s with the share of the width it has', () => {
    const table: TableBlock = { ...grid, rows: [['a', 'b', ''], ['d\ne', 'f', 'g']], align: ['left', 'left', 'left'], widths: [50, 30, 20], merges: [{ row: 0, column: 1, rows: 1, columns: 2 }] };
    const document = createDocument({ language: 'fr', blocks: [block(['un', 'deux', 'trois']), table] });
    const read = (selection: DocumentSelection | null) => selectedParagraphs(document, selection, host).map(({ block: { paragraphs }, index, share }) => [paragraphs[index], share]);
    expect(read({ blockId: 'p', start: 1, end: 6 })).toEqual([['un', undefined], ['deux', undefined]]);
    // Up to the start of a paragraph is not in it, as for a command.
    expect(read({ blockId: 'p', start: 0, end: 3 })).toEqual([['un', undefined]]);
    expect(read({ blockId: 't', cell: { row: 1, column: 0 }, start: 2, end: 2 })).toEqual([['e', 0.5]]);
    expect(read({ blockId: 't', cells: { row: 0, column: 0, rows: 2, columns: 2 } })).toEqual([['a', 0.5], ['b', 0.5], ['d', 0.5], ['e', 0.5], ['f', 0.3], ['g', 0.2]]);
    expect(read(null)).toEqual([]);
  });

  it('are copied as any editor reads them', () => {
    const { html } = clipboardText({ blocks: [block(['a', 'b', 'c'], { layout: [{ index: 0, indentStart: 18, indentEnd: 9, firstLine: -18 }, { index: 1, indent: 1 }, { index: 2, list: 'number', indentStart: 18 }] })] });
    expect(html).toContain('margin-inline-start:18pt;margin-inline-end:9pt;text-indent:-18pt');
    expect(html).toContain('margin-inline-start:36pt');
    // A list's item is set in by its list.
    expect(html).toMatch(/<li dir="auto">/u);
  });
});

describe('indents in Word (w:ind)', () => {
  const NUMBERED = `<w:numbering ${SPACES}><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num></w:numbering>`;

  it('are written on the paragraph’s sides: left and right a right-to-left paragraph’s start and end, as Word reads them', async () => {
    const layout = [{ index: 0, indentStart: 72, indentEnd: 36, firstLine: -18 }, { index: 1, firstLine: 21.25 }, { index: 2, indent: 2 }];
    const [fr, ar] = await Promise.all(['fr', 'ar'].map(async (language) => xmlOf((await exportDocx(createDocument({ language, blocks: [block(language === 'fr' ? ['un', 'deux', 'trois'] : ['واحد', 'اثنان', 'ثلاثة'], { layout })] }))).bytes)));
    for (const xml of [fr, ar]) {
      expect(xml).toContain('<w:ind w:left="1440" w:right="720" w:hanging="360"/>');
      expect(xml).toContain('<w:ind w:firstLine="425"/>');
      expect(xml).toContain('<w:ind w:left="1440"/>');
    }
    // The same attributes, in a paragraph Word reads from the right (checked in Word itself: its line moves from the right).
    expect(ar.match(/<w:bidi\/><w:ind/gu)).toHaveLength(3);
  });

  it('are read exactly from another’s file, never rounded to a step: its start, end, first line, hanging over first line, its style’s', async () => {
    const styles = STYLES(undefined, '<w:style w:type="paragraph" w:styleId="Retrait"><w:name w:val="Retrait"/><w:pPr><w:ind w:left="567" w:firstLine="284"/></w:pPr></w:style>');
    const { document, notices } = await opened([
      p(r('a'), '<w:ind w:left="709"/>'), p(r('b'), '<w:ind w:start="1440" w:end="567" w:hanging="360"/>'), p(r('c'), '<w:ind w:firstLine="425"/>'),
      p(r('d'), '<w:ind w:left="720" w:firstLine="200" w:hanging="360"/>'), p(r('e'), '<w:pStyle w:val="Retrait"/>'), p(r('f'), '<w:pStyle w:val="Retrait"/><w:ind w:hanging="284"/>'),
      p(r('g'), '<w:bidi/><w:ind w:left="1440" w:right="283"/>'), p(r('h'), '<w:ind w:left="-284"/>'), p(r('i'), '<w:ind w:left="2160"/>'),
    ].join(''), { styles });
    expect((document.blocks[0] as TextBlock).layout?.map(({ index: _index, lineSpacing: _spacing, direction: _direction, ...layout }) => layout)).toEqual([
      { indentStart: 35.45 }, { indent: 2, indentEnd: 28.35, firstLine: -18 }, { firstLine: 21.25 }, { indent: 1, firstLine: -18 }, { indentStart: 28.35, firstLine: 14.2 },
      { indentStart: 28.35, firstLine: -14.2 }, { indent: 2, indentEnd: 14.15 }, { indentStart: -14.2 }, { indent: 3 },
    ]);
    // A first line is no longer formatting left out.
    expect(notices.filter((notice) => notice.kind === 'formatting')).toEqual([]);
  });

  it('of a list are from where its level stands, its first line from where it puts its marker', async () => {
    const { document } = await opened([
      p(r('un'), list('1')), p(r('deux'), `${list('1')}<w:ind w:left="1080"/>`), p(r('trois'), `${list('1')}<w:ind w:left="720" w:hanging="180"/>`), p(r('quatre'), `${list('1')}<w:ind w:left="720" w:firstLine="0"/>`),
    ].join(''), { numbering: NUMBERED });
    expect((document.blocks[0] as TextBlock).layout?.map(({ index: _index, lineSpacing: _spacing, ...layout }) => layout)).toEqual([
      { list: 'number' }, { list: 'number', indentStart: 18 }, { list: 'number', firstLine: 9 }, { list: 'number', firstLine: 18 },
    ]);
  });

  it('come back the same from Word, in words, lists and cells, from either direction', async () => {
    const said = [{ indentStart: 18, firstLine: -18 }, { indentEnd: 28.35 }, { indent: 2, firstLine: 21.25 }, { list: 'bullet' as const, indentStart: -7.05, firstLine: 9 }, { list: 'number' as const, firstLine: -36, indentEnd: 7.05 }];
    for (const language of ['fr', 'ar']) {
      const layout = said.map((item, index) => ({ index, ...item }));
      const document = createDocument({
        language, blocks: [
          block(['un', 'deux', 'trois', 'quatre', 'cinq'], { layout }),
          { ...grid, id: 'g', formats: [{ row: 0, column: 1, layout: [{ index: 0, indentStart: 9.5, indentEnd: 4, firstLine: -9.5 }] }] },
        ],
      });
      const first = await importDocx((await exportDocx(document)).bytes);
      const again = await importDocx((await exportDocx(first.document)).bytes);
      for (const back of [first.document, again.document]) {
        expect((back.blocks[0] as TextBlock).layout?.map(({ lineSpacing: _spacing, direction: _direction, ...item }) => item)).toEqual(layout);
        expect(cellText(back.blocks[1] as TableBlock, { row: 0, column: 1 }).layout?.map(({ lineSpacing: _spacing, direction: _direction, align: _align, ...item }) => item)).toEqual([{ index: 0, indentStart: 9.5, indentEnd: 4, firstLine: -9.5 }]);
      }
      expect(first.notices).toEqual([]);
    }
  });

  it('a table’s cell from Word keeps its own', async () => {
    const { document } = await opened(tbl(tr(tc(p(r('x'), '<w:ind w:left="284" w:hanging="284"/>')))));
    const table = document.blocks.find((item) => item.kind === 'table') as TableBlock;
    expect(cellText(table, { row: 0, column: 0 }).layout?.map(({ index: _index, lineSpacing: _spacing, ...item }) => item)).toEqual([{ indentStart: 14.2, firstLine: -14.2 }]);
  });
});
