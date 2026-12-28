import { describe, expect, it } from 'bun:test';
import { unzlibSync } from 'fflate';
import { importDocx } from '../src/docx';
import { drawingOf } from '../src/document/drawing';
import { p, r, SPACES, wordFile } from './word';

/** A shape of today's Word over its paragraph, 40 by 20 mm. */
const MM = 36_000;
const FILL = '<a:solidFill><a:srgbClr val="00b050"/></a:solidFill>';
const EDGE = '<a:ln w="12700"><a:solidFill><a:srgbClr val="c00000"/></a:solidFill></a:ln>';
const shape = (preset: string, { xfrm = '', handles = '', look = FILL + EDGE, style = '', size = [40, 20], inside = '' } = {}) => `<wps:wsp><wps:cNvSpPr/><wps:spPr><a:xfrm ${xfrm}><a:off x="0" y="0"/><a:ext cx="${size[0] * MM}" cy="${size[1] * MM}"/></a:xfrm>`
  + `<a:prstGeom prst="${preset}"><a:avLst>${handles}</a:avLst></a:prstGeom>${look}</wps:spPr>${style}${inside}<wps:bodyPr/></wps:wsp>`;
const over = (body: string, { size = [40, 20], at = [20, 0] } = {}) => p(`<w:r><w:drawing><wp:anchor behindDoc="0"><wp:positionH relativeFrom="column"><wp:posOffset>${at[0] * MM}</wp:posOffset></wp:positionH>`
  + `<wp:positionV relativeFrom="paragraph"><wp:posOffset>${at[1] * MM}</wp:posOffset></wp:positionV><wp:extent cx="${size[0] * MM}" cy="${size[1] * MM}"/><wp:wrapNone/><a:graphic><a:graphicData>${body}</a:graphicData></a:graphic></wp:anchor></w:drawing></w:r>`);
const old = (body: string) => p(`<w:r><w:pict>${body}</w:pict></w:r>`);

const read = async (body: string, parts?: Parameters<typeof wordFile>[1]) => {
  const { document, notices } = await importDocx(wordFile(body + p(r('Fin')), parts));
  const image = document.blocks.find((block) => block.kind === 'image');
  return { document, notices, image: image?.kind === 'image' ? image : null };
};
/** The colour of a picture at a part of its width and height: `rrggbb`, and how much of it covers. */
function seen(src: string, across: number, down: number) {
  const bytes = Uint8Array.from(atob(src.split(',')[1]), (letter) => letter.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  let [width, height] = [0, 0];
  let data = new Uint8Array();
  for (let at = 8; at < bytes.length;) {
    const size = view.getUint32(at);
    const name = String.fromCharCode(...bytes.slice(at + 4, at + 8));
    if (name === 'IHDR') [width, height] = [view.getUint32(at + 8), view.getUint32(at + 12)];
    if (name === 'IDAT') data = unzlibSync(bytes.slice(at + 8, at + 8 + size));
    at += size + 12;
  }
  const from = Math.min(height - 1, Math.floor(down * height)) * (width * 4 + 1) + 1 + Math.min(width - 1, Math.floor(across * width)) * 4;
  return { color: [...data.slice(from, from + 3)].map((part) => part.toString(16).padStart(2, '0')).join(''), cover: Math.round((data[from + 3] / 255) * 100) };
}

describe('Shapes Word draws', () => {
  it('are pictures in their own colours, that the editor can change where it has the shape', async () => {
    const { image, notices, document } = await read(over(shape('ellipse')));
    expect(notices).toEqual([]);
    expect(image).toMatchObject({ over: 'front' });
    expect(document.blocks[1]).toMatchObject({ paragraphs: ['', 'Fin'] });
    expect(drawingOf(image!.src)).toMatchObject({ kind: 'oval', angle: 0, weight: 1, fill: '#00b050', opacity: 100, stroke: '#c00000' });
    expect(seen(image!.src, 0.5, 0.5)).toEqual({ color: '00b050', cover: 100 });
    expect(seen(image!.src, 0.02, 0.05).cover).toBe(0);
  });

  it('take the colours of the theme, lighter or darker, and what their style says', async () => {
    const theme = `<a:theme ${SPACES}><a:themeElements><a:clrScheme name="x"><a:accent1><a:srgbClr val="804020"/></a:accent1></a:clrScheme></a:themeElements></a:theme>`;
    const parts = { files: { 'word/theme/theme1.xml': theme }, relations: { t: { kind: 'theme', target: 'theme/theme1.xml' } } };
    const style = '<wps:style><a:lnRef idx="2"><a:schemeClr val="accent1"/></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef></wps:style>';
    const plain = await read(over(shape('rect', { look: '', style })), parts);
    expect(seen(plain.image!.src, 0.5, 0.5).color).toBe('804020');
    const light = await read(over(shape('rect', { look: '<a:solidFill><a:schemeClr val="accent1"><a:lumMod val="50000"/><a:lumOff val="50000"/></a:schemeClr></a:solidFill>', style })), parts);
    expect(parseInt(seen(light.image!.src, 0.5, 0.5).color.slice(0, 2), 16)).toBeGreaterThan(0xb0);
    const empty = await read(over(shape('rect', { look: '<a:noFill/>', style })), parts);
    expect(seen(empty.image!.src, 0.5, 0.5).cover).toBe(0);
    const half = await read(over(shape('rect', { look: '<a:solidFill><a:srgbClr val="00b050"><a:alpha val="40000"/></a:srgbClr></a:solidFill>' })));
    expect(seen(half.image!.src, 0.5, 0.5)).toEqual({ color: '00b050', cover: 40 });
  });

  it('are turned and mirrored as they are, and keep their size', async () => {
    const corner = async (xfrm: string) => { const { image } = await read(over(shape('rtTriangle', { xfrm }))); return [[0.1, 0.8], [0.9, 0.8], [0.1, 0.2], [0.9, 0.2]].map(([x, y]) => seen(image!.src, x, y).cover > 50); };
    expect(await corner('')).toEqual([true, false, true, false].map((_, index) => index === 0 || index === 2));
    expect(await corner('flipH="1"')).toEqual([false, true, false, true]);
    const { image: upright } = await read(over(shape('rightArrow', { xfrm: 'rot="5400000"' })));
    expect(upright!.ratio).toBeLessThan(0.6);
    // Too narrow for a picture, it has clear room beside it and is no larger.
    const { image: narrow } = await read(over(shape('line', { size: [0, 60], look: EDGE }), { size: [0, 60] }));
    expect((narrow!.width / 100) * 159.2 / narrow!.ratio).toBeCloseTo(60.3, 0);
    expect(seen(narrow!.src, 0.5, 0.5).color).toBe('c00000');
    expect(seen(narrow!.src, 0.1, 0.5).cover).toBe(0);
  });

  it('end in the arrow Word says, or are broken in dashes', async () => {
    const line = (more: string) => over(shape('line', { size: [60, 0], look: EDGE.replace('</a:ln>', `${more}</a:ln>`).replace('12700', '38100') }), { size: [60, 0] });
    const arrow = await read(line('<a:tailEnd type="triangle"/>'));
    expect(drawingOf(arrow.image!.src)).toMatchObject({ kind: 'arrow', angle: 0 });
    // Filled behind its point.
    expect([0.95, 0.5].map((x) => seen(arrow.image!.src, x, 0.28).cover > 50)).toEqual([true, false]);
    const both = await read(line('<a:headEnd type="oval"/><a:tailEnd type="stealth"/>'));
    expect(drawingOf(both.image!.src)).toMatchObject({ kind: 'doubleArrow' });
    const dashes = await read(line('<a:prstDash val="dash"/>'));
    expect(drawingOf(dashes.image!.src)).toBeNull();
    const row = Array.from({ length: 200 }, (_, index) => seen(dashes.image!.src, index / 200, 0.5).cover > 50);
    expect(row.includes(true) && row.includes(false)).toBe(true);
  });

  it('are bubbles whose tail points where it does in Word', async () => {
    const bubble = (x: number, y: number, preset = 'wedgeEllipseCallout') => read(over(shape(preset, { handles: `<a:gd name="adj1" fmla="val ${x}"/><a:gd name="adj2" fmla="val ${y}"/>` })));
    // Under its frame, or beside it: the picture holds the tail too.
    const under = await bubble(-20_833, 100_000);
    expect(under.image!.ratio).toBeCloseTo(40.35 / 30.35, 1);
    expect((await bubble(100_000, 0, 'wedgeRectCallout')).image!.ratio).toBeCloseTo(60.35 / 20.35, 1);
    // Inside its frame, it is not seen.
    expect((await bubble(0, 0)).image!.ratio).toBeCloseTo(40.35 / 20.35, 1);
    const older = await read(old('<v:shape type="#_x0000_t63" adj="1350,32400" style="position:absolute;margin-left:20pt;margin-top:5pt;width:100pt;height:50pt"/>'));
    expect(older.image).toMatchObject({ over: 'front' });
    expect(older.image!.ratio).toBeCloseTo(100 / 75, 1);
  });

  it('are one picture when they are a group, and the older kinds are read as well', async () => {
    const child = (preset: string, x: number) => shape(preset, { size: [10, 10] }).replace('<a:off x="0" y="0"/>', `<a:off x="${x * MM}" y="0"/>`);
    const group = `<wpg:wgp><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${40 * MM}" cy="${10 * MM}"/><a:chOff x="0" y="0"/><a:chExt cx="${40 * MM}" cy="${10 * MM}"/></a:xfrm></wpg:grpSpPr>${child('rect', 0)}${child('ellipse', 30)}</wpg:wgp>`;
    const { image, document } = await read(over(group, { size: [40, 10] }));
    expect(document.blocks.filter((block) => block.kind === 'image')).toHaveLength(1);
    expect([0.1, 0.5, 0.9].map((x) => seen(image!.src, x, 0.5).cover)).toEqual([100, 0, 100]);
    expect(drawingOf(image!.src)).toBeNull();
    const oval = await read(old('<v:oval style="position:absolute;margin-left:10pt;margin-top:4pt;width:60pt;height:30pt" fillcolor="yellow" strokecolor="#c00000" strokeweight="1.5pt"/>'));
    expect(drawingOf(oval.image!.src)).toMatchObject({ kind: 'oval', weight: 2, fill: '#ffff00', stroke: '#c00000' });
    const line = await read(old('<v:line from="10pt,20pt" to="110pt,20pt" style="position:absolute"><v:stroke endarrow="block"/></v:line>'));
    expect(drawingOf(line.image!.src)).toMatchObject({ kind: 'arrow' });
  });

  it('are said, not guessed, when their outline is not known or they hold words', async () => {
    for (const preset of ['gear6', 'cloud']) {
      const { image, notices } = await read(over(shape(preset)));
      expect([image, notices.map(({ kind }) => kind)]).toEqual([null, ['shapes']]);
    }
    const words = await read(over(shape('rect', { inside: `<wps:txbx><w:txbxContent>${p(r('Mot'))}</w:txbxContent></wps:txbx>` })));
    expect(words.image).toBeNull();
    expect(JSON.stringify(words.document.blocks)).toContain('Mot');
  });
});
