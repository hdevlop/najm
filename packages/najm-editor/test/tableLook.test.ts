import { describe, expect, it } from 'bun:test';
import { strFromU8, unzipSync } from 'fflate';
import { exportDocx, importDocx } from '../src/docx';
import { checkBlocks } from '../src/document/check';
import { createDocument } from '../src/document/document';
import type { TableBlock } from '../src/document/model';
import { insertLine, mergeCells, mirrorTable, removeLine, setBorders, tablePart } from '../src/text/grid';
import { cellSides, describeLook } from '../src/text/lines';
import { lookOf, opened, p, r, tbl, tc, tr } from './word';

const thin = { width: 0.5, color: '000000' };
const thick = { width: 1.5, color: '1f3864' };
const table = (more: Partial<TableBlock> = {}): TableBlock => ({ id: 't', kind: 'table', rows: [['a', 'b'], ['c', 'd'], ['e', 'f']], align: ['left', 'left'], header: false, ...more });
const line = (name: string, size: number, color = 'auto') => `<w:${name} w:val="single" w:sz="${size}" w:space="0" w:color="${color}"/>`;
const none = (...names: string[]) => names.map((name) => `<w:${name} w:val="nil"/>`).join('');
const around = (size: number, color?: string) => ['top', 'left', 'bottom', 'right'].map((name) => line(name, size, color)).join('');
const only = (blocks: readonly { kind: string }[]) => { expect(blocks.map(({ kind }) => kind)).toEqual(['table']); return blocks[0] as TableBlock; };

describe('the lines of a table', () => {
  it('are those of its look, at its edge and inside it, over which a cell has its own', () => {
    const looked = table({ look: { outside: thick, inside: thin }, cellLooks: [{ row: 0, column: 0, lines: { bottom: null, end: thick } }] });
    expect(cellSides(looked, { row: 0, column: 0 })).toEqual({ top: thick, end: thick, bottom: null, start: thick });
    expect(cellSides(looked, { row: 1, column: 1 })).toEqual({ top: thin, end: thick, bottom: thin, start: thin });
    expect(cellSides({ ...looked, borders: 'rows' }, { row: 2, column: 1 })).toEqual({ top: thin, end: null, bottom: thick, start: null });
    expect(cellSides(table(), { row: 0, column: 0 }).top).toEqual({ width: 0.75, color: '475569' });
  });

  it('are said in as few words as they can be: the most common for the table, the others for their cells', () => {
    const cells = [0, 1, 2].flatMap((row) => [0, 1].map((column) => ({
      row, column, rows: 1, columns: 1, vertical: row ? 'top' as const : 'middle' as const,
      lines: { top: row ? row === 1 ? thin : null : thick, bottom: row === 2 ? thick : row === 0 ? thin : null, start: column ? null : thick, end: column ? thick : null },
    })));
    expect(describeLook(cells, 3, 2)).toEqual({
      borders: 'outside', outside: thick,
      cellLooks: [0, 1].flatMap((row) => [0, 1].map((column) => ({ row, column, lines: row ? { top: thin } : { bottom: thin }, ...(row ? {} : { vertical: 'middle' as const }) }))),
    });
    // Every line the same: nothing is left for a cell to say.
    const all = cells.map((cell) => ({ ...cell, vertical: 'bottom' as const, lines: { top: thin, end: thin, bottom: thin, start: thin } }));
    expect(describeLook(all, 3, 2)).toEqual({ outside: thin, inside: thin, vertical: 'bottom' });
  });

  it('follow their cells when rows and columns come, go, join, turn and are cut by a page', () => {
    const looked = table({ look: { inside: thin }, cellLooks: [{ row: 1, column: 0, lines: { start: thick, end: null }, vertical: 'bottom' }] });
    const at = (changed: TableBlock | null) => { expect(checkBlocks([changed!])).toEqual([]); return changed!.cellLooks?.map(({ row, column }) => [row, column]); };
    expect(at(insertLine(looked, 'row', 0))).toEqual([[2, 0]]);
    expect(at(insertLine(looked, 'column', 0))).toEqual([[1, 1]]);
    expect(at(removeLine(looked, 'row', 0))).toEqual([[0, 0]]);
    expect(at(removeLine(looked, 'row', 1))).toBeUndefined();
    expect(mirrorTable(looked).cellLooks).toEqual([{ row: 1, column: 1, lines: { start: null, end: thick }, vertical: 'bottom' }]);
    expect(mirrorTable(mirrorTable(looked))).toEqual(looked);
    expect(mergeCells(looked, { row: 1, column: 0, rows: 1, columns: 2 })!.cellLooks).toEqual([{ row: 1, column: 0, lines: { start: thick }, vertical: 'bottom' }]);
    expect(at(tablePart(looked, 1, null))).toEqual([[0, 0]]);
    // Lines chosen for the whole table are every cell's; where words stand is not a line.
    expect(setBorders(looked, 'outside')).toMatchObject({ borders: 'outside', look: { inside: thin }, cellLooks: [{ row: 1, column: 0, vertical: 'bottom' }] });
  });

  it('are checked: a width and a colour that can be drawn, a cell of the table, once', () => {
    const wrong = (more: object) => checkBlocks([{ ...table(), ...more } as TableBlock]).map(({ code, path }) => `${code} ${path}`);
    expect(wrong({ look: { outside: { width: 0, color: '000000' } } })).toEqual(['value blocks[0].look.outside.width']);
    expect(wrong({ look: { padding: { top: 1, end: 1, bottom: 1 } } })).toHaveLength(1);
    expect(wrong({ cellLooks: [{ row: 3, column: 0 }] })).toEqual(['range blocks[0].cellLooks[0]']);
    expect(wrong({ cellLooks: [{ row: 0, column: 0, vertical: 'top' }, { row: 0, column: 0 }] })).toEqual(['duplicate blocks[0].cellLooks[1]']);
    expect(wrong({ cellLooks: [{ row: 0, column: 0, lines: { top: null, left: null } }] })).toHaveLength(1);
  });
});

describe('a table of a Word file', () => {
  it('keeps its lines, thick around and thin inside, its margins, and has no grey Word did not give', async () => {
    const props = `<w:tblBorders>${around(8, '8EA9C1')}${line('insideH', 4, '8EA9C1')}${line('insideV', 4, '8EA9C1')}</w:tblBorders><w:tblCellMar><w:top w:w="60" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="60" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tblCellMar>`;
    const row = (words: string[], more = '') => tr(words.map((word) => tc(p(r(word)), '<w:vAlign w:val="center"/>')).join(''), more);
    const { document } = await opened(tbl(row(['Opérations', 'Solution'], '<w:tblHeader/>') + row(['1', '2']), props));
    const read = only(document.blocks);
    expect(read.borders).toBeUndefined();
    expect(read.look).toEqual({ outside: { width: 1, color: '8ea9c1' }, inside: { width: 0.5, color: '8ea9c1' }, vertical: 'middle', padding: { top: 1.06, end: 2.47, bottom: 1.06, start: 2.47 } });
    expect([read.header, read.cellLooks, read.shading, read.placement?.middle]).toEqual([true, undefined, undefined, undefined]);
  });

  it('keeps what one cell has: a line of its own, one it refuses, and where its words stand', async () => {
    const cell = (word: string, props: string) => tc(p(r(word)), props);
    const props = `<w:tblBorders>${around(4)}${line('insideH', 4)}${line('insideV', 4)}</w:tblBorders>`;
    const { document } = await opened(tbl(
      tr(cell('a', `<w:tcBorders>${line('top', 24, 'FF0000')}</w:tcBorders>`) + cell('b', ''))
      + tr(cell('c', `<w:tcBorders>${none('right')}</w:tcBorders><w:vAlign w:val="bottom"/>`) + cell('d', `<w:tcBorders>${none('left')}</w:tcBorders>`))
      + tr(cell('e', '') + cell('f', '')), props));
    const read = only(document.blocks);
    expect(read.look).toMatchObject({ outside: thin, inside: thin });
    expect(read.cellLooks).toEqual([
      { row: 0, column: 0, lines: { top: { width: 3, color: 'ff0000' } } },
      { row: 1, column: 0, lines: { end: null }, vertical: 'bottom' }, { row: 1, column: 1, lines: { start: null } },
    ]);
  });

  it('goes to Word and comes back as it was, joined cells too, from the left and from the right', async () => {
    for (const language of ['fr', 'ar']) {
      const document = createDocument({ language, blocks: [table({
        merges: [{ row: 1, column: 0, rows: 2, columns: 1 }], rows: [['a', 'b'], ['c', 'd'], ['', 'f']],
        look: { outside: thick, inside: thin, padding: { top: 0.6, end: 2, bottom: 1, start: 3 }, vertical: 'middle' },
        cellLooks: [{ row: 0, column: 0, lines: { start: null }, vertical: 'top' }, { row: 1, column: 0, lines: { bottom: null, end: thick } }],
      })] });
      const { bytes } = await exportDocx(document);
      expect(lookOf((await importDocx(bytes)).document)).toEqual(lookOf(document));
      const xml = strFromU8(unzipSync(bytes)['word/document.xml']);
      expect(xml).toContain('<w:left w:val="single" w:sz="12" w:space="0" w:color="1f3864"/>');
      expect(xml.match(/<w:vAlign w:val="center"\/>/gu)).toHaveLength(5);
    }
    // One that says nothing of its look says nothing of it once read back.
    const plain = only((await importDocx((await exportDocx(createDocument({ language: 'fr', blocks: [table()] }))).bytes)).document.blocks);
    expect([plain.look, plain.cellLooks, plain.borders]).toEqual([undefined, undefined, undefined]);
  });
});
