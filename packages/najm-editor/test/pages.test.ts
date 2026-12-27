import { describe, expect, it } from 'bun:test';
import {
  applyCommand, checkDocument, dealPages, pageNumber, pageRoom,
  type DocumentPage, type DocumentSelection, type EditorDocument, type PageBlock, type PageRow, type TableBlock,
} from '../src';
import { tablePart } from '../src/text/grid';
import { frozen, host, letter } from './letter';

const PAGE: DocumentPage = { size: 'A4', orientation: 'portrait' };
/** Blocks one under the other, so many units tall each. */
function flow(...blocks: (Partial<PageBlock> & { key: string; height: number; lines?: readonly (number | (Partial<PageRow> & { height: number }))[] })[]): PageBlock[] {
  let y = 0;
  return blocks.map(({ height, lines, ...block }) => {
    const top = y;
    let at = top + (block.lead ?? 0);
    const rows = lines?.map((line) => {
      const { height: tall, ...more } = typeof line === 'number' ? { height: line } : line;
      at += tall;
      return { top: at - tall, bottom: at, ...more };
    });
    y = rows ? Math.max(at, top + height) : top + height;
    return { top, bottom: y, ...block, ...(rows ? { rows } : {}) };
  });
}
const lines = (count: number, height = 10) => Array.from({ length: count }, () => height);
/** The pages in short: « a 0-5 ». */
const short = (blocks: PageBlock[], body = 101, first?: number) => dealPages(blocks, { body, ...(first ? { first } : {}) }).pages.map((page) => page.map(({ key, from, to }) => (from || to !== null ? `${key} ${from}-${to ?? ''}` : key)).join(', '));

describe('what goes on each page', () => {
  it('cuts words between two lines, and keeps anything else whole', () => {
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: lines(25) }))).toEqual(['a 0-10', 'a 10-20', 'a 20-']);
    expect(short(flow({ key: 'a', height: 60 }, { key: 'b', height: 60 }, { key: 'c', height: 40 }))).toEqual(['a', 'b, c']);
    // A table that fits a page goes whole to the next; one that fits none is cut between its rows, its header on each.
    expect(short(flow({ key: 'a', height: 50 }, { key: 't', height: 0, lines: lines(8) }))).toEqual(['a', 't']);
    expect(short(flow({ key: 't', height: 0, lead: 20, lines: lines(20) }))).toEqual(['t 0-8', 't 8-16', 't 16-']);
    expect(short([])).toEqual([]);
  });

  it('takes the first page’s own height, and begins a new one where it is asked', () => {
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: lines(16) }), 101, 51)).toEqual(['a 0-5', 'a 5-15', 'a 15-']);
    expect(short(flow({ key: 'a', height: 20 }, { key: 'b', height: 20, breakBefore: true }))).toEqual(['a', 'b']);
    expect(short(flow({ key: 'a', height: 20, breakBefore: true }))).toEqual(['a']);
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [10, 10, { height: 10, breakBefore: true }, 10] }))).toEqual(['a 0-2', 'a 2-']);
  });

  it('keeps a heading with what it heads, a picture with its words, and joined rows together', () => {
    expect(short(flow({ key: 'a', height: 80 }, { key: 'h', height: 15, keepNext: true }, { key: 'b', height: 30 }))).toEqual(['a', 'h, b']);
    expect(short(flow({ key: 'a', height: 95 }, { key: 'p', height: 0, beside: true }, { key: 'b', height: 0, flows: true, lines: lines(3) }))).toEqual(['a', 'p, b']);
    const joined = [...lines(8), { height: 10 }, { height: 10, join: true }, { height: 10, join: true }, 10];
    expect(short(flow({ key: 't', height: 0, lines: joined }))).toEqual(['t 0-8', 't 8-']);
    // Joined rows no page holds are cut all the same.
    expect(short(flow({ key: 't', height: 0, lines: [10, ...Array.from({ length: 14 }, () => ({ height: 10, join: true }))] }))).toEqual(['t 0-10', 't 10-']);
  });

  it('keeps a paragraph with the next, and those one after another with what follows them', () => {
    const kept = (count: number) => Array.from({ length: count }, () => ({ height: 10, keepNext: true }));
    // In the same words, to the first line that is not kept.
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [...lines(8), ...kept(2), 10, 10] }))).toEqual(['a 0-8', 'a 8-']);
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [...lines(7), ...kept(2), 10, 10] }))).toEqual(['a 0-10', 'a 10-']);
    // With a picture, a table or the next words' first line, and through a block all kept.
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [...lines(5), ...kept(2)] }, { key: 'p', height: 40 }))).toEqual(['a 0-5', 'a 5-, p']);
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [...lines(8), ...kept(1)] }, { key: 'b', height: 0, flows: true, lines: kept(1) }, { key: 'c', height: 0, flows: true, lines: lines(3) }))).toEqual(['a 0-8', 'a 8-, b, c']);
    expect(short(flow({ key: 'a', height: 80 }, { key: 'b', height: 0, flows: true, lines: kept(2) }, { key: 't', height: 0, lines: lines(3) }))).toEqual(['a', 'b, t']);
    // A heading and a picture beside them go along.
    expect(short(flow({ key: 'a', height: 70 }, { key: 'h', height: 10, keepNext: true }, { key: 'b', height: 0, flows: true, lines: kept(2) }, { key: 'p', height: 30 }))).toEqual(['a', 'h, b, p']);
    expect(short(flow({ key: 'a', height: 80 }, { key: 'i', height: 0, beside: true }, { key: 'b', height: 0, flows: true, lines: kept(2) }, { key: 'p', height: 30 }))).toEqual(['a', 'i, b, p']);
    // More than a page holds are cut where it ends; a page break is one all the same, and the last words of all have nothing to go with.
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [10, ...kept(12), 10] }))).toEqual(['a 0-10', 'a 10-']);
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [10, ...kept(1), { height: 10, breakBefore: true }] }))).toEqual(['a 0-2', 'a 2-']);
    expect(short(flow({ key: 'a', height: 0, flows: true, lines: [...lines(9), ...kept(1)] }))).toEqual(['a']);
  });

  it('never ends a page with a line kept with the next that a page could hold with it', () => {
    let seed = 11;
    const random = (most: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * most); };
    for (let turn = 0; turn < 3000; turn++) {
      const blocks = flow(...Array.from({ length: 1 + random(6) }, (_, index) => (random(4)
        ? { key: `b${index}`, height: 0, flows: true, lines: Array.from({ length: 1 + random(12) }, () => ({ height: 4 + random(12), keepNext: random(3) === 0 })) }
        : { key: `b${index}`, height: 5 + random(70) })));
      const all = blocks.flatMap((block) => (block.rows?.map((row, index) => ({ key: block.key, index, ...row })) ?? [{ key: block.key, index: 0, top: block.top, bottom: block.bottom, keepNext: false }]));
      const { pages } = dealPages(blocks, { body: 101 });
      const starts = pages.map(([{ key, from }]) => all.findIndex((row) => row.key === key && row.index === from));
      starts.forEach((start, page) => {
        if (!page || !all[start - 1].keepNext) return;
        let head = start - 1;
        while (head > 0 && all[head - 1].keepNext) head -= 1;
        let end = start;
        while (end < all.length - 1 && all[end].keepNext) end += 1;
        expect(all[end].bottom - all[head].top).toBeGreaterThan(100);
      });
    }
  });

  it('says what no page has the room for, and leaves nothing out', () => {
    const dealt = dealPages(flow({ key: 'a', height: 20 }, { key: 'p', height: 130 }, { key: 't', height: 0, lines: [10, 140, 10] }), { body: 101 });
    expect(dealt.tooTall.map(({ key, row, page }) => [key, row, page])).toEqual([['p', null, 1], ['t', 1, 3]]);
    expect(dealt.pages.flat().map(({ key, from }) => [key, from])).toEqual([['a', 0], ['p', 0], ['t', 0], ['t', 1], ['t', 2]]);
  });

  it('shows each line once and in order, whatever the blocks', () => {
    let seed = 7;
    const random = (below: number) => { seed = (seed * 48271) % 2147483647; return seed % below; };
    for (let turn = 0; turn < 3000; turn++) {
      const blocks = flow(...Array.from({ length: 1 + random(6) }, (_, index) => ({
        key: `b${index}`, height: 5 + random(60), flows: random(2) === 0, lead: 0, after: random(4), keepNext: random(5) === 0, breakBefore: random(6) === 0,
        ...(random(3) ? { lines: Array.from({ length: 1 + random(20) }, (_, row) => ({ height: 4 + random(random(12) ? 12 : 130), join: row > 0 && random(5) === 0, breakBefore: row > 0 && random(12) === 0, keepNext: random(6) === 0 })) } : {}),
      })));
      const { pages } = dealPages(blocks, { body: 101, first: 60 + random(41) });
      expect(pages.every((page) => page.length > 0)).toBe(true);
      const found = blocks.map(({ key }) => pages.flat().filter((part) => part.key === key));
      expect(pages.flat().map((part) => part.key)).toEqual(found.flat().map((part) => part.key));
      for (const parts of found) {
        expect([parts[0].from, parts.at(-1)!.to]).toEqual([0, null]);
        parts.slice(1).forEach((part, index) => expect(part.from).toBe(parts[index].to!));
      }
    }
  });
});

describe('the sheet', () => {
  it('leaves the writing what its margins and its running lines do not take', () => {
    expect(pageRoom(PAGE)).toMatchObject({ width: 210, height: 297, textWidth: 160, top: 25, firstTop: 25, bottom: 25, firstBody: 247, body: 247 });
    expect(pageRoom({ ...PAGE, orientation: 'landscape' })).toMatchObject({ width: 297, height: 210, body: 160 });
    // A running line taller than its margin moves the writing, on the pages it is on.
    const page: DocumentPage = { ...PAGE, margins: { top: 10, right: 10, bottom: 5, left: 10 }, header: 'Société', footer: 'Page' };
    expect(pageRoom(page, { head: 8, foot: 4 })).toMatchObject({ top: 17, firstTop: 17, bottom: 13, firstBody: 267, body: 267 });
    expect(pageRoom(page, { head: 8, foot: 4, firstHeader: false })).toMatchObject({ top: 17, firstTop: 10, firstBody: 274, body: 267 });
    expect(pageRoom({ ...page, header: undefined, footer: undefined })).toMatchObject({ top: 10, bottom: 11 });
    expect(pageRoom({ ...page, header: undefined, footer: undefined, numbers: 'none' }).bottom).toBe(5);
  });

  it('numbers its pages as the document says', () => {
    expect([pageNumber({}, 0, 1), pageNumber({}, 1, 3), pageNumber({ numbers: 'total' }, 0, 1), pageNumber({ numbers: 'number' }, 1, 3), pageNumber({ numbers: 'none' }, 1, 3)]).toEqual([null, '2 / 3', '1 / 1', '2', null]);
  });
});

describe('a page’s share of a table', () => {
  const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';
  const table: TableBlock = {
    id: 'g', kind: 'table', header: true, align: ['left', 'left'], rows: [['A', 'B'], ['1', 'long'], ['2', ''], ['3', ''], ['4', 'x']], heights: [null, 10, null, 12, null],
    merges: [{ row: 1, column: 1, rows: 3, columns: 1 }], shading: [{ row: 0, column: 0, color: 'd9eaf7' }, { row: 1, column: 1, color: 'fff2cc' }, { row: 4, column: 0, color: 'fff2cc' }],
    formats: [{ row: 4, column: 1, runs: [{ start: 0, end: 1, bold: true }] }], pictures: [{ row: 3, column: 0, src: PICTURE, width: 10, ratio: 1 }],
  };
  it('is the table itself when nothing is cut, and has its header on each page', () => {
    expect(tablePart(table, 0, null)).toBe(table);
    expect(tablePart(table, 1, null)).toBe(table);
    expect(tablePart(table, 0, 3).rows).toEqual([['A', 'B'], ['1', 'long'], ['2', '']]);
    expect(tablePart(table, 5, 5).rows).toEqual([['A', 'B']]);
    expect(tablePart({ ...table, header: false }, 4, null).rows).toEqual([['4', 'x']]);
  });

  it('cuts a joined cell, and takes what is in its rows with them', () => {
    const [first, rest] = [tablePart(table, 0, 3), tablePart(table, 3, null)];
    expect(first.merges).toEqual([{ row: 1, column: 1, rows: 2, columns: 1 }]);
    expect(first.pictures).toBeUndefined();
    expect(rest.rows).toEqual([['A', 'B'], ['3', ''], ['4', 'x']]);
    expect(rest.merges).toBeUndefined();
    expect(rest.heights).toEqual([null, 12, null]);
    // Its colour goes on, and its words do not come twice.
    expect(rest.shading).toEqual([{ row: 0, column: 0, color: 'd9eaf7' }, { row: 2, column: 0, color: 'fff2cc' }, { row: 1, column: 1, color: 'fff2cc' }]);
    expect(rest.pictures).toEqual([{ row: 1, column: 0, src: PICTURE, width: 10, ratio: 1 }]);
    expect(rest.formats).toEqual([{ row: 2, column: 1, runs: [{ start: 0, end: 1, bold: true }] }]);
    for (const part of [first, rest]) expect(checkDocument({ schemaVersion: 1, language: 'fr', page: PAGE, blocks: [part] })).toEqual([]);
  });
});

describe('how the pages are', () => {
  const at: DocumentSelection = { blockId: 'p1', start: 2, end: 5 };
  const set = (document: EditorDocument, page: Partial<DocumentPage>, selection: DocumentSelection | null = at) => applyCommand(document, selection, { type: 'page', page }, host);

  it('changes what is said of them, the words and the selection as they were, as one change', () => {
    const before = frozen(letter());
    const result = set(before, { orientation: 'landscape', header: '  Rapport\nannuel ', footer: '', numbers: undefined });
    if (result.status !== 'done') throw new Error(JSON.stringify(result));
    expect(result.document.page).toEqual({ size: 'A4', orientation: 'landscape', margins: before.page.margins, header: 'Rapport annuel' });
    expect([result.document.blocks, result.selection, result.operation]).toEqual([before.blocks, at, 'page']);
    expect(checkDocument(result.document, host)).toEqual([]);
  });

  it('needs nothing selected, says when nothing changes, and refuses margins with no room', () => {
    const document = letter();
    expect(set(document, { numbers: 'none' }, null)).toMatchObject({ status: 'done', selection: { before: 'logo' } });
    expect(set(document, { orientation: 'portrait' }).status).toBe('unchanged');
    expect(set(document, { margins: { top: 10, right: 120, bottom: 10, left: 120 } }).status).toBe('refused');
    expect(set(document, { size: { width: 5, height: 5 } }).status).toBe('refused');
  });
});
