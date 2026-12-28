import { describe, expect, it } from 'bun:test';
import { importDocx, exportDocx } from '../src/docx';
import { drawingOf } from '../src/document/drawing';
import { checkDocument } from '../src/document/check';
import { drawing, p, png, r, SPACES, tbl, tc, tr, wordFile } from './word';

const line = (extra = '') => p(`<w:r><w:drawing><wp:anchor>
  <wp:positionH relativeFrom="column"><wp:posOffset>360000</wp:posOffset></wp:positionH>
  <wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV>
  <wp:extent cx="2880000" cy="1440000"/><wp:wrapNone/><a:graphic><a:graphicData><wps:wsp>
  <wps:spPr><a:xfrm flipH="1"><a:ext cx="2880000" cy="1440000"/></a:xfrm><a:prstGeom prst="line"/>
  <a:ln w="19050"><a:solidFill><a:srgbClr val="4577cc"/></a:solidFill>${extra}</a:ln></wps:spPr>
  </wps:wsp></a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`);
const grid = (widths: number[]) => '<w:tblGrid>' + widths.map(width => `<w:gridCol w:w="${width}"/>`).join('') + '</w:tblGrid>';
const header = tbl(grid([2200, 6500]) + tr(tc(p(drawing('rId1'))) + tc(p(r('Titre')))), '<w:tblCellMar><w:top w:w="40"/></w:tblCellMar>');
const borders = ['top', 'left', 'bottom', 'right'].map(side => `<w:${side} w:val="double" w:space="24" w:sz="24"/>`).join('');

describe('Word page furniture and floating drawings', () => {
  it('uses the header relationship scope and carries its logo and page border back to Word', async () => {
    const file = wordFile(p(r('Text')), {
      relations: { rId1: { kind: 'header', target: 'header1.xml' } },
      section: `<w:headerReference w:type="default" r:id="rId1"/><w:pgMar w:header="720"/><w:pgBorders w:offsetFrom="page">${borders}</w:pgBorders>`,
      files: {
        'word/header1.xml': `<w:hdr ${SPACES}>${header}<w:p/></w:hdr>`,
        'word/_rels/header1.xml.rels': '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>',
        'word/media/logo.png': png(300, 150),
      },
    });
    const first = await importDocx(file);
    for (const opened of [first, await importDocx((await exportDocx(first.document)).bytes)]) {
      const { document: doc, assets } = opened;
      expect(doc.page.headerTable?.rows).toEqual([['', 'Titre']]);
      expect(doc.page.headerTable?.pictures?.[0].src).toBe(assets[0].src);
      expect(doc.page.headerOffset).toBe(12.7);
      expect(doc.page.frame).toEqual({ inset: 24, width: 3, double: true, color: '000000' });
      expect(doc.blocks).toHaveLength(1);
      expect(checkDocument(doc, { limits: { pictures: 0 } }).some(problem => problem.code === 'limit')).toBe(true);
    }
    const inserted = await importDocx(file, { into: { page: { size: 'A4', orientation: 'portrait' }, language: 'fr' } });
    expect(inserted.assets).toHaveLength(0);
    expect(inserted.document.page.headerTable).toBeUndefined();
  });
  it('lays a flipped connector over its paragraph, editable, with the blank lines it stands over, and reads its arrow', async () => {
    const file = wordFile(line() + p() + p(r('(d)')));
    const { document: doc } = await importDocx(file);
    const image = doc.blocks[0];
    if (image.kind !== 'image') throw Error('Missing line');
    expect(drawingOf(image.src)).toMatchObject({ kind: 'line', angle: 153, weight: 2, stroke: '#4577cc' });
    const stroke = 2 * 25.4 / 96;
    expect(image.ratio).toBeCloseTo((80 + stroke) / (40 + stroke), 5);
    expect(image).toMatchObject({ over: 'front', inset: { top: -0.3 } });
    expect(image.inset?.left).toBeCloseTo((10 - stroke / 2) / 159.2 * 100, 1);
    // Its label stays as many lines under it as in Word.
    expect(doc.blocks[1]).toMatchObject({ paragraphs: ['', '', '(d)'] });
    const arrow = await importDocx(wordFile(line('<a:headEnd type="triangle"/>')));
    expect(arrow.notices).toEqual([]);
    expect(arrow.document.blocks[0].kind === 'image' && drawingOf(arrow.document.blocks[0].src)).toMatchObject({ kind: 'arrow', angle: 333 });
    // Over its words or behind them, it comes back from the editor's own file where it stood.
    const behind = await importDocx(wordFile(line().replace('<wp:anchor>', '<wp:anchor behindDoc="1">').replace('>0</wp:posOffset>', '>-360000</wp:posOffset>') + p(r('Words'))));
    expect(behind.document.blocks[0]).toMatchObject({ over: 'behind', inset: { top: -10.3 } });
    const back = await importDocx((await exportDocx(behind.document)).bytes);
    const kept = ({ document: { blocks } }: typeof behind) => blocks.map(({ id: _id, ...block }) => (block.kind === 'image' ? { ...block, src: '', ratio: Number(block.ratio.toFixed(4)) } : block));
    expect(kept(back)).toEqual(kept(behind));
  });
  it('pads a horizontal line, as far under the top of its paragraph as Word puts it', async () => {
    const anchored = line().replaceAll('cy="1440000"', 'cy="0"').replace('>0</wp:posOffset>', '>180000</wp:posOffset>');
    const { document: doc } = await importDocx(wordFile(anchored + p() + p(r('Line'))));
    expect(doc.blocks[0]).toMatchObject({ kind: 'image', ratio: 20, over: 'front', inset: { top: 2.9 } });
    expect(doc.blocks[1]).toMatchObject({ paragraphs: ['', '', 'Line'] });
    const { document: tight } = await importDocx(wordFile(anchored + p(r('No gap'))));
    expect(tight.blocks.slice(1)).toMatchObject([{ paragraphs: ['', 'No gap'] }]);
    // One that has its own room in the text keeps it.
    const { document: inline } = await importDocx(wordFile(line().replace('<wp:wrapNone/>', '<wp:wrapTopAndBottom/>') + p(r('After'))));
    expect(inline.blocks[0]).not.toHaveProperty('over');
  });
  it('positions small numbered stars on blanks and preserves ambiguous text boxes', async () => {
    const star = (value: string, x: number) => `<w:r><w:pict><v:shape type="#_x0000_t58" style="position:absolute;margin-left:${x}pt;margin-top:10pt;width:18pt;height:20pt"><v:textbox><w:txbxContent>${p(r(value))}</w:txbxContent></v:textbox></v:shape></w:pict></w:r>`;
    const body = p(star('1', 120) + star('2', 355) + r('Fill in'));
    const read = async (words: string) => (await importDocx(wordFile(body + p(r(words))))).document.blocks[0];
    expect(await read('..........  ..........')).toMatchObject({ paragraphs: ['Fill in', '.....1.....  .....2.....'] });
    expect(await read('No blanks')).toMatchObject({ paragraphs: ['Fill in', '1    2', 'No blanks'] });
  });
  it('aligns a floating answer key with the first columns without repeating the first answer', async () => {
    const cell = (value: string) => tc(p(r(value, '<w:b/>')));
    const key = tbl(grid([900, 900]) + tr(cell('Yes') + cell('No')), '<w:tblpPr w:tblpX="500"/>');
    const row = tr(cell('') + cell('') + cell('Item'));
    const body = tbl(grid([900, 900, 4000]) + row + row, '<w:tblInd w:w="500" w:type="dxa"/>');
    const { document: doc } = await importDocx(wordFile(key + p() + body));
    const [a, b] = doc.blocks;
    if (a.kind !== 'table' || b.kind !== 'table') throw Error('Expected adjacent tables');
    expect(b.header).toBe(false);
    expect(a.placement!.left).toBe(b.placement!.left);
    expect(a.placement!.width).toBeCloseTo(b.placement!.width * 1800 / 5800, 1);
  });
});
