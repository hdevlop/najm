import { describe, expect, it } from 'bun:test';
import { clipboardText, type Block, type TextBlock } from '../src';
import { hexColor, pastedColor, pastedHighlight } from '../src/clipboard/look';
import { hexBytes, rtfPictures } from '../src/clipboard/rtf';
import { host, letter, PICTURE } from './letter';

const text = (paragraphs: string[], more: Partial<TextBlock> = {}): Block => ({ id: 'p', kind: 'text', paragraphs, ...more });

describe('what a copy says elsewhere', () => {
  it('is the words as typed, and their look as any editor reads it', () => {
    const { plain, html } = clipboardText({ blocks: [text(['Titre & <b>', 'un\ndeux', 'مرحبا 3/4'], {
      runs: [{ start: 12, end: 14, bold: true, size: 'large', color: 'c00000' }], layout: [{ index: 0, title: true, align: 'center' }, { index: 1, list: 'number' }, { index: 2, direction: 'rtl', indent: 2 }],
    })] });
    expect(plain).toBe('Titre & <b>\nun\ndeux\nمرحبا 3/4');
    expect(html).toContain('<h2 dir="auto" style="text-align:center"><span>Titre &amp; &lt;b&gt;</span></h2><ol><li dir="auto">');
    expect(html).toContain('<span style="font-weight:bold;font-size:13.5pt;color:#c00000">un</span>');
    expect(html).toContain('<p dir="rtl" style="margin-inline-start:25.4mm">');
  });

  it('has a table’s cells, merged ones and pictures, a host’s words and never its payload', () => {
    const own = { ...host, extensions: { 'invoice.total': { ...host.extensions!['invoice.total'], text: () => 'Total <134,50>' } } };
    const { plain, html } = clipboardText({ blocks: letter().blocks }, own);
    expect(html.match(/<t[dh][ >]/gu)).toHaveLength(7);
    expect(html).toContain('<th rowspan="1" colspan="2"');
    expect(html).toContain('Total &lt;134,50&gt;');
    expect(html).not.toContain('12550');
    expect(clipboardText({ blocks: letter().blocks }, host).html).not.toContain('12550');
    expect(plain).toContain('Article\t\tالكمية\nPapier A4\tblanc\t2');
    // Half the picture's width is cut away: the whole of it comes at the same scale.
    const [cut] = [clipboardText({ blocks: [{ id: 'i', kind: 'image', src: PICTURE, width: 50, ratio: 2, align: 'left', crop: { left: 25, top: 0, right: 25, bottom: 0 } }] }, {}, { width: 100 })];
    expect(cut.html).toContain('style="width:100mm;height:25mm"');
  });
});

describe('what Word puts on the clipboard', () => {
  it('its pictures, by their number, size and cut', () => {
    const rtf = String.raw`{\rtf1 {\pict{\*\picprop\shplid1030{\sp{\sn shapeType}}}\picscalex50\picscaley100\picwgoal2000\pichgoal1000\piccropl500\pngblip\bliptag12{\*\blipuid 00ff}`
      + `\r\n89504e47\r\n0D0A}{\\pict\\wmetafile8 0102030405060708}}`;
    const [picture, ...others] = rtfPictures(rtf);
    expect(others).toEqual([]);
    expect(picture).toMatchObject({ id: 'i1030', mediaType: 'image/png', crop: { left: 25, top: 0, right: 0, bottom: 0 }, ratio: 0.75 });
    expect([...hexBytes(rtf, picture)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);
  });

  it('its colours, those a white sheet can show', () => {
    expect([hexColor('rgb(192, 0, 0)'), hexColor('Navy'), hexColor('constructor'), hexColor('rgba(1, 2, 3, 0)')]).toEqual(['c00000', '000080', undefined, undefined]);
    expect([pastedColor('rgb(32, 33, 36)'), pastedColor('red'), pastedColor('white'), pastedColor('var(--x)')]).toEqual([null, 'ff0000', undefined, undefined]);
    expect([pastedHighlight('yellow'), pastedHighlight('white'), pastedHighlight('rgb(1, 2, 3)')]).toEqual(['yellow', null, undefined]);
  });
});
