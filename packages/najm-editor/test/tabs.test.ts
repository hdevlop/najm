import { describe, expect, it } from 'bun:test';
import { unzipSync } from 'fflate';
import { applyCommand, EMPTY_HISTORY, MOST_TABS, recordStep, undoStep, type TabStop, type TableBlock, type TextBlock } from '../src';
import { checkDocument } from '../src/document/check';
import { createDocument } from '../src/document/document';
import { exportDocx, importDocx } from '../src/docx';
import { DEFAULT_TAB_PT, nextStop, readStops, tabWidth, writeStops } from '../src/react/tabs';
import { formatText } from '../src/text/edit';
import { host } from './letter';
import { STYLES, opened, p, r } from './word';

const block = (paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id: 'p', kind: 'text', paragraphs, ...more });
const raw = (layout: unknown) => ({ ...createDocument({ language: 'fr', blocks: [] }), blocks: [block(['a\tb'], { layout } as Partial<TextBlock>)] });
const xmlOf = (bytes: Uint8Array) => new TextDecoder().decode(unzipSync(bytes)['word/document.xml']);
const grid: TableBlock = { id: 't', kind: 'table', header: false, rows: [['a\tb', 'c']], align: ['left', 'left'] };

describe('tab stops in the document', () => {
  it('are in order, each at its own place, in points by twentieths, of five kinds, with a leader or none; in cells too', () => {
    const stops: TabStop[] = [{ at: -10, kind: 'bar' }, { at: 36, kind: 'start' }, { at: 99.25, kind: 'decimal', leader: 'dot' }, { at: 212.6, kind: 'center' }, { at: 1584, kind: 'end', leader: 'middleDot' }];
    expect(checkDocument(raw([{ index: 0, tabs: stops }]))).toEqual([]);
    expect(checkDocument(raw([{ index: 0, tabs: Array.from({ length: MOST_TABS }, (_, at) => ({ at: at * 10, kind: 'start' })) }]))).toEqual([]);
    for (const tabs of [
      [{ at: 36, kind: 'left' }], [{ at: 36.01, kind: 'start' }], [{ at: 1600, kind: 'start' }], [{ at: 72, kind: 'start' }, { at: 36, kind: 'end' }],
      [{ at: 36, kind: 'start' }, { at: 36, kind: 'end' }], [{ at: 36, kind: 'start', leader: 'heavy' }], [{ kind: 'start' }], [{ at: 36, kind: 'start', width: 2 }],
      Array.from({ length: MOST_TABS + 1 }, (_, at) => ({ at: at * 10, kind: 'start' })), 'start',
    ]) expect(checkDocument(raw([{ index: 0, tabs }])), JSON.stringify(tabs)).not.toEqual([]);
    const cells = { ...createDocument({ language: 'fr', blocks: [] }), blocks: [{ ...grid, formats: [{ row: 0, column: 0, layout: [{ index: 0, tabs: [{ at: 18, kind: 'center' as const }] }] }] }] };
    expect(checkDocument(cells)).toEqual([]);
  });

  it('are set by a paragraph command, one step, and taken by clearing a paragraph\'s look', () => {
    const tabs: TabStop[] = [{ at: 72, kind: 'end', leader: 'dot' }];
    const set = formatText(block(['un\tdeux', 'trois']), { start: 0, end: 9 }, { paragraph: { tabs } });
    expect(set.layout).toEqual([{ index: 0, tabs }, { index: 1, tabs }]);
    expect(formatText(set, { start: 0, end: 0 }, { clear: true }).layout).toEqual([{ index: 1, tabs }]);
    const document = createDocument({ language: 'fr', blocks: [block(['un\tdeux'])] });
    const result = applyCommand(document, { blockId: 'p', start: 0, end: 0 }, { type: 'format', format: { paragraph: { tabs } } }, host);
    if (result.status !== 'done') throw new Error(result.status);
    expect(checkDocument(result.document)).toEqual([]);
    expect((result.document.blocks[0] as TextBlock).layout).toEqual([{ index: 0, tabs }]);
    const history = recordStep(EMPTY_HISTORY, { document, selection: { blockId: 'p', start: 0, end: 0 } }, { at: 0, after: result.selection, most: 40, within: 1000 });
    expect(undoStep(history, { document: result.document, selection: result.selection })?.step.document).toEqual(document);
  });
});

describe('tab stops in Word (w:tabs)', () => {
  it('are written before the direction, Word\'s « left » and « right » a paragraph\'s start and end in either direction', async () => {
    const tabs: TabStop[] = [{ at: -10, kind: 'bar' }, { at: 36, kind: 'start' }, { at: 99.25, kind: 'decimal', leader: 'hyphen' }, { at: 425.2, kind: 'end', leader: 'dot' }];
    const said = '<w:tabs><w:tab w:val="bar" w:pos="-200"/><w:tab w:val="left" w:pos="720"/><w:tab w:val="decimal" w:leader="hyphen" w:pos="1985"/><w:tab w:val="right" w:leader="dot" w:pos="8504"/></w:tabs>';
    const [fr, ar] = await Promise.all(['fr', 'ar'].map(async (language) => xmlOf((await exportDocx(createDocument({ language, blocks: [block([language === 'fr' ? 'un\tdeux' : 'واحد\tاثنان'], { layout: [{ index: 0, tabs }] })] }))).bytes)));
    expect(fr).toContain(said);
    expect(ar).toContain(`${said}<w:bidi/>`);
  });

  it('are read from another\'s file: its style\'s added to its own, a cleared one taken away, a list\'s own left to the list, the leaders Word has', async () => {
    const styles = STYLES(undefined, '<w:style w:type="paragraph" w:styleId="Tabs"><w:name w:val="Tabs"/><w:pPr><w:tabs><w:tab w:val="center" w:pos="4536"/><w:tab w:val="right" w:leader="dot" w:pos="9072"/></w:tabs></w:pPr></w:style>');
    const { document, notices } = await opened([
      p(r('a\tb'), '<w:pStyle w:val="Tabs"/>'),
      p(r('c\td'), '<w:pStyle w:val="Tabs"/><w:tabs><w:tab w:val="clear" w:pos="4536"/><w:tab w:val="start" w:leader="heavy" w:pos="1134"/></w:tabs>'),
      p(r('e\tf'), '<w:bidi/><w:tabs><w:tab w:val="end" w:pos="2268"/><w:tab w:val="num" w:pos="360"/><w:tab w:val="decimal" w:leader="middleDot" w:pos="3402"/></w:tabs>'),
      p(r('g'), '<w:tabs><w:tab w:val="clear" w:pos="720"/></w:tabs>'),
    ].join(''), { styles });
    const tabsAt = (index: number) => (document.blocks[0] as TextBlock).layout?.find((item) => item.index === index)?.tabs ?? null;
    expect([0, 1, 2, 3].map(tabsAt)).toEqual([
      [{ at: 226.8, kind: 'center' }, { at: 453.6, kind: 'end', leader: 'dot' }],
      [{ at: 56.7, kind: 'start', leader: 'underscore' }, { at: 453.6, kind: 'end', leader: 'dot' }],
      [{ at: 113.4, kind: 'end' }, { at: 170.1, kind: 'decimal', leader: 'middleDot' }],
      null,
    ]);
    // Kept, and drawn at their places: nothing to say of them.
    expect(notices.filter((notice) => notice.kind === 'tabs')).toEqual([]);
  });

  it('come back the same from Word, in words and cells, from either direction', async () => {
    const tabs: TabStop[] = [{ at: 18, kind: 'center' }, { at: 70.9, kind: 'end', leader: 'underscore' }];
    for (const language of ['fr', 'ar']) {
      const document = createDocument({ language, blocks: [block(['un\tdeux', 'trois'], { layout: [{ index: 0, tabs }] }), { ...grid, formats: [{ row: 0, column: 0, layout: [{ index: 0, tabs }] }] }] });
      expect(checkDocument(document)).toEqual([]);
      const back = (await importDocx((await exportDocx(document)).bytes)).document;
      expect((back.blocks[0] as TextBlock).layout?.find((item) => item.index === 0)?.tabs, language).toEqual(tabs);
      const table = back.blocks.find((item) => item.kind === 'table') as TableBlock;
      expect(table.formats?.find((item) => item.row === 0 && item.column === 0)?.layout?.[0]?.tabs, `${language} cell`).toEqual(tabs);
    }
  });
});

describe('a tab goes to its stop', () => {
  const stops: TabStop[] = [{ at: 18, kind: 'bar' }, { at: 72, kind: 'start' }, { at: 200, kind: 'decimal', leader: 'dot' }];
  it('the next of its paragraph’s, a bar no stop, one it stands on passed; past them, Word’s default ones', () => {
    expect(nextStop(0, stops)).toEqual({ at: 72, kind: 'start' });
    expect(nextStop(72, stops)).toEqual({ at: 200, kind: 'decimal', leader: 'dot' });
    expect([200, 215.9, 216, 250].map((at) => nextStop(at, stops).at)).toEqual([216, 216, 252, 252]);
    expect(nextStop(10, []).at).toBe(DEFAULT_TAB_PT);
  });
  it('as wide as leaves what follows from its stop, around it, up to it, or its decimal sign on it; never less than nothing', () => {
    const following = { width: 30, toDecimal: 12 };
    expect(tabWidth(20, { at: 100, kind: 'start' }, following)).toBe(80);
    expect(tabWidth(20, { at: 100, kind: 'center' }, following)).toBe(65);
    expect(tabWidth(20, { at: 100, kind: 'end' }, following)).toBe(50);
    expect(tabWidth(20, { at: 100, kind: 'decimal' }, following)).toBe(68);
    // No sign: up to the stop, as `end`.
    expect(tabWidth(20, { at: 100, kind: 'decimal' }, { width: 30, toDecimal: null })).toBe(50);
    expect(tabWidth(90, { at: 100, kind: 'end' }, following)).toBe(0);
    // A stop past the line's end: up to it, what follows ending there.
    expect(tabWidth(20, { at: 500, kind: 'start' }, following, 450)).toBe(430);
    expect(tabWidth(20, { at: 500, kind: 'end' }, following, 450)).toBe(400);
  });
  it('said on a paragraph and read back the same', () => {
    expect(readStops(writeStops(stops))).toEqual(stops);
    expect(readStops('')).toEqual([]);
  });
});
