import { describe, expect, it } from 'bun:test';
import { strToU8, zipSync } from 'fflate';
import { DEFAULT_DOCX_LIMITS, DocxError, importDocx, type ImportOptions } from '../src/docx';
import { checkDocument } from '../src/document/check';
import { textOf } from '../src/document/text';
import type { Block, EditorDocument, TableBlock, TextBlock } from '../src/document/model';
import { LINES, SPACES, STYLES, drawing, jpeg, kinds, list, opened, p, png, r, running, tbl, tc, tr, wordFile } from './word';

const texts = ({ blocks }: EditorDocument) => blocks.map((block) => (block.kind === 'text' ? block.paragraphs : block.kind));
const only = <K extends Block['kind']>(document: EditorDocument, kind: K) => document.blocks.filter((block): block is Extract<Block, { kind: K }> => block.kind === kind);
const styled = (block: TextBlock) => block.runs?.map(({ start, end, ...style }) => [textOf(block.paragraphs).slice(start, end), style]);
const said = (notices: { kind: string; places: { near: string }[] }[]) => notices.map(({ kind, places }) => [kind, ...places.map((place) => place.near)]);
const why = (bytes: Uint8Array, options?: ImportOptions) => importDocx(bytes, options).then(() => 'read', (error: unknown) => (error instanceof DocxError ? error.reason : String(error)));
const body = (value: string) => strToU8(value);
const PAGE = '<w:r><w:br w:type="page"/></w:r>';

describe('the words of a Word file', () => {
  it('keeps them, their order, blank lines and typed numbers; nothing in them is guessed', async () => {
    const { document, notices } = await opened([
      p(r('Société Exemple')), p(r('Classe : 2e étage, porte B')), p(), p(r('1. Nos conditions (2 pts)')), p(r('Réponse : oui ……………')), p(r('Veuillez agréer nos salutations.'), '<w:jc w:val="center"/>'),
    ].join(''));
    expect(texts(document)).toEqual([['Société Exemple', 'Classe : 2e étage, porte B', '', '1. Nos conditions (2 pts)', 'Réponse : oui ……………', 'Veuillez agréer nos salutations.']]);
    expect(only(document, 'text')[0].layout).toEqual([...[0, 1, 2, 3, 4].map((index) => ({ index, lineSpacing: { lines: 1 } })), { index: 5, align: 'center', lineSpacing: { lines: 1 } }]);
    expect(notices).toEqual([]);
    expect(checkDocument(document)).toEqual([]);
  });

  it('keeps headings, looks and sizes other than the file’s usual one, and its usual font as the document’s', async () => {
    const styles = STYLES('<w:sz w:val="22"/><w:szCs w:val="22"/>').replaceAll('Times New Roman', 'Calibri');
    const { document } = await opened([
      p(r('Objet de la lettre'), '<w:pStyle w:val="Titre1"/>'), p(r('Un texte ordinaire assez long pour être celui du corps.')),
      p(r('gras', '<w:b/>') + r(' souligné', '<w:u w:val="single"/>') + r(' Petit', '<w:sz w:val="16"/>') + r(' rouge', '<w:color w:val="C00000"/>') + r(' surligné', '<w:highlight w:val="yellow"/>') + r(' Arial', '<w:rFonts w:ascii="Arial" w:hAnsi="Arial"/>') + r(' noir', '<w:color w:val="000000"/>')),
      p(r('مرحبا', '<w:rtl/><w:b/>') + r(' بكم', '<w:rtl/><w:bCs/>')),
    ].join(''), { styles });
    expect(document.defaults).toEqual({ font: 'Calibri', pt: 11 });
    const [block] = only(document, 'text');
    expect(block.layout?.[0]).toEqual({ index: 0, title: true, lineSpacing: { lines: 1 } });
    // A title at 16 pt beside words of 11 is larger than the editor draws one; Arabic has its own bold.
    expect(styled(block)).toEqual([
      ['Objet de la lettre', { pt: 16 }], ['gras', { bold: true }], [' souligné', { underline: true }], [' Petit', { pt: 8 }], [' rouge', { color: 'c00000' }], [' surligné', { highlight: 'yellow' }], [' Arial', { font: 'Arial' }], [' بكم', { bold: true }],
    ]);
  });

  it('reads Word’s left and right as the start and the end of a paragraph from the right', async () => {
    const { document } = await opened([
      p(r('مرحبا'), '<w:bidi/><w:jc w:val="left"/>'), p(r('شكرا'), '<w:bidi/><w:jc w:val="right"/>'), p(r('Total'), '<w:jc w:val="right"/>'), p(r('Total'), '<w:bidi/>'),
    ].join(''));
    expect(document.language).toBe('und');
    expect(only(document, 'text')[0].layout?.map(({ lineSpacing: _spacing, index: _index, ...layout }) => layout)).toEqual([{}, { align: 'left' }, { align: 'right' }, { direction: 'rtl' }]);
  });

  it('numbers « 1. », « 2. » itself, and writes any other label as Word shows it', async () => {
    const { document, notices } = await opened(p(r('Un'), list('1')) + p(r('petit a'), list('1', 1)) + p(r('petit b'), list('1', 1)) + p(r('Deux'), list('1')) + p(r('point'), list('2')) + p(r('reprise'), list('3')));
    const [block] = only(document, 'text');
    expect(block.paragraphs).toEqual(['Un', 'a) petit a', 'b) petit b', '2. Deux', 'point', '3. reprise']);
    expect(block.layout?.filter((layout) => layout.list).map(({ index, list: kind }) => [index, kind])).toEqual([[0, 'number'], [4, 'bullet']]);
    expect(said(notices)).toEqual([['numbering', 'a) petit a', 'b) petit b', '2. Deux', '3. reprise']]);
  });

  it('keeps soft breaks and tabs; leaves deleted and hidden words and what a field is made from', async () => {
    const field = (type: string) => `<w:r><w:fldChar w:fldCharType="${type}"/></w:r>`;
    const { document, notices } = await opened(p(
      r('Nom :') + '<w:r><w:tab/></w:r>' + r('Service') + '<w:r><w:br/></w:r>' + r('Date') + '<w:del><w:r><w:delText>supprimé</w:delText></w:r></w:del>' + r('caché', '<w:vanish/>')
      + `${field('begin')}<w:r><w:instrText> IF </w:instrText></w:r>${field('begin')}<w:r><w:instrText> PAGE </w:instrText></w:r>${field('separate')}${r('9')}${field('end')}${field('separate')}${r(' 1')}${field('end')}`
      + `<w:hyperlink r:id="rId9">${r(' le site')}</w:hyperlink>`,
    ));
    expect(texts(document)).toEqual([['Nom :\tService\nDate 1 le site']]);
    expect(kinds({ notices })).toEqual(['link', 'tracked']);
  });

  it('reads indents, the room around paragraphs, their style’s too, and the height of lines', async () => {
    const styles = STYLES(undefined, '<w:style w:type="paragraph" w:styleId="Corps"><w:name w:val="Body"/><w:pPr><w:spacing w:after="160" w:line="259" w:lineRule="auto"/><w:contextualSpacing/></w:pPr></w:style>');
    const { document } = await opened([
      p(r('a'), '<w:pStyle w:val="Corps"/>'), p(r('b'), '<w:pStyle w:val="Corps"/>'), p(r('c'), '<w:spacing w:before="240" w:line="480" w:lineRule="auto"/><w:ind w:left="1440"/>'), p(r('d'), '<w:spacing w:line="312" w:lineRule="auto"/><w:ind w:left="720" w:hanging="720"/>'),
    ].join(''), { styles });
    expect(only(document, 'text')[0].layout).toEqual([{ index: 0, lineSpacing: { lines: 1.08 } }, { index: 1, lineSpacing: { lines: 1.08 }, after: 8 }, { index: 2, lineSpacing: { lines: 2 }, indent: 2, before: 12 }, { index: 3, lineSpacing: { lines: 1.3 }, indent: 1, firstLine: -36 }]);
  });

  it('begins a page where Word does', async () => {
    const { document } = await opened(p(r('un') + PAGE + r('deux')) + p(r('trois') + PAGE) + tbl(tr(tc(p(r('A'))) + tc(p(r('B') + PAGE)))) + p(r('quatre'), '<w:pageBreakBefore/>'));
    expect(texts(document)).toEqual([['un', 'deux', 'trois', ''], 'table', ['quatre']]);
    expect(only(document, 'text').map((block) => block.layout?.filter((layout) => layout.pageBreak).map((layout) => layout.index))).toEqual([[1, 3], [0]]);
  });

  it('writes equations as its own mathematics, and marks those it cannot draw', async () => {
    const run = (text: string) => `<m:r><m:t>${text}</m:t></m:r>`;
    const fraction = `<m:oMath><m:f><m:num>${run('x+1')}</m:num><m:den>${run('3')}</m:den></m:f></m:oMath>`;
    const { document, notices } = await opened(p(r('soit 2') + fraction) + p(`<m:oMath><m:nary><m:e>${run('i')}</m:e></m:nary></m:oMath>`), undefined, { mark: (kind) => `[${kind}]` });
    expect(texts(document)).toEqual([['soit 2 (x+1)/3', '[equation]']]);
    expect(notices.map(({ kind, severity, action, count }) => [kind, severity, action, count])).toEqual([['mathConverted', 'info', 'check', 1], ['equation', 'loss', 'rewrite', 1]]);
    expect(notices[1].places).toEqual([{ near: '[equation]', blockId: document.blocks[0].id }]);
  });
});

describe('tables', () => {
  it('keeps cells, their looks, columns, rows, joins and colours', async () => {
    const { document, notices } = await opened(tbl(
      tr(tc(p(r('Article', '<w:b/>')), '<w:gridSpan w:val="2"/>') + tc(p(r('Prix', '<w:b/>'))), '<w:tblHeader/>')
      + tr(tc(p(r('Papier')) + p(r('A4')), '<w:vMerge w:val="restart"/>') + tc(p(r('blanc'), '<w:jc w:val="center"/>'), '<w:shd w:val="clear" w:fill="FFF2CC"/>') + tc(p(r('12', '<w:i/>'), '<w:jc w:val="right"/>')), '<w:trHeight w:val="680"/>')
      + tr(tc(p(), '<w:vMerge/>') + tc(p(r('crème'), '<w:jc w:val="center"/>')) + tc(p(r('14'), '<w:jc w:val="right"/>'))),
      `${LINES}`,
    ).replace('</w:tblPr>', '</w:tblPr><w:tblGrid><w:gridCol w:w="2000"/><w:gridCol w:w="5000"/><w:gridCol w:w="3000"/></w:tblGrid>'));
    const [table] = only(document, 'table');
    expect(table).toMatchObject({
      rows: [['Article', '', 'Prix'], ['Papier\nA4', 'blanc', '12'], ['', 'crème', '14']], align: ['left', 'center', 'right'], header: true, widths: [20, 50, 30], heights: [null, 12, null],
      merges: [{ row: 0, column: 0, rows: 1, columns: 2 }, { row: 1, column: 0, rows: 2, columns: 1 }], shading: [{ row: 1, column: 1, color: 'fff2cc' }],
    });
    expect(notices).toEqual([]);
  });

  it('joins a table to the one around it, keeps a framed text, and writes as lines what no table holds', async () => {
    const nested = await opened(tbl(tr(tc(p(r('a'))) + tc(tbl(tr(tc(p(r('1'))) + tc(p(r('2'))))) + p()))));
    expect(only(nested.document, 'table')[0].rows).toEqual([['a', '1', '2']]);
    expect(said(nested.notices)).toEqual([['nestedTable', 'a | 1 | 2']]);

    const framed = await opened(tbl(tr(tc(p(r('Attention', '<w:b/>')) + p(r('Fragile'))))));
    expect(only(framed.document, 'table')[0]).toMatchObject({ rows: [['Attention\nFragile']], header: false });
    const four = ['top', 'left', 'bottom', 'right'].map((side) => `<w:${side} w:val="single"/>`).join('');
    expect(only((await opened(p(r('Encadré'), `<w:pBdr>${four}</w:pBdr>`) + p(r('suite'), `<w:pBdr>${four}</w:pBdr>`))).document, 'table')[0].rows).toEqual([['Encadré\nsuite']]);

    const wide = await opened(tbl(tr(Array.from({ length: 40 }, (_, index) => tc(p(r(String(index))))).join(''))));
    expect(texts(wide.document)).toEqual([[Array.from({ length: 40 }, (_, index) => index).join('\t')]]);
    expect(kinds(wide)).toEqual(['tableAsText']);
  });

  it('turns columns to the way the document goes', async () => {
    const turned = tbl(tr(tc(p(r('أ'), '<w:bidi/>')) + tc(p(r('ب'), '<w:bidi/>'))) + tr(tc(p(r('1'))) + tc(p(r('2')))), `<w:bidiVisual/>${LINES}`);
    const page = { size: 'A4', orientation: 'portrait' } as const;
    const rows = async (language: string) => (only((await opened(turned, undefined, { into: { language, page } })).document, 'table')[0] as TableBlock).rows;
    expect(await rows('ar')).toEqual([['أ', 'ب'], ['1', '2']]);
    expect(await rows('fr')).toEqual([['ب', 'أ'], ['2', '1']]);
  });

  it('is not kept busy by cells that say they are thousands wide', async () => {
    const huge = '<w:gridSpan w:val="2000000000"/>';
    const before = performance.now();
    const read = await opened(tbl(tr(tc(p(r('a')), huge) + tc(p(r('b')), huge), '<w:gridBefore w:val="2000000000"/><w:gridAfter w:val="2000000000"/>') + tr(tc(p(r('c'))), '<w:gridAfter w:val="99999999"/>')) + p(r('fin')));
    expect(texts(read.document).at(-1)).toContain('fin');
    expect(performance.now() - before).toBeLessThan(1000);
  });
});

describe('pictures', () => {
  const files = { 'word/media/a.png': png(400, 200), 'word/media/b.jpg': jpeg(300, 300), 'word/media/c.emf': new Uint8Array([1, 2, 3]), 'word/media/huge.png': png(20_000, 100), 'word/media/bad.png': body('nothing') };
  const image = (target: string, external = false) => ({ kind: 'image', target, external });
  const relations = { a: image('media/a.png'), b: image('media/b.jpg'), emf: image('media/c.emf'), far: image('https://example.org/a.png', true), huge: image('media/huge.png'), bad: image('media/bad.png'), none: image('media/none.png') };
  const parts = { files, relations, section: '<w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1417" w:right="1417" w:bottom="1417" w:left="1417"/>' };
  const beside = '<wp:positionH relativeFrom="column"><wp:align>right</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:wrapSquare wrapText="bothSides"/>';

  it('stand where they did, at their size, cut and beside the words as there', async () => {
    const { document, assets, notices } = await opened([
      p(r('Voir le plan') + drawing('a')), p(drawing('b', { extent: [1_800_000, 1_800_000] }), '<w:jc w:val="center"/>'), p(drawing('a', { kind: 'anchor', open: beside, extent: [1_800_000, 900_000] }) + r('à côté')),
      p(drawing('a', { crop: '<a:srcRect l="10000"/>', extent: [3_600_000, 900_000] })), tbl(tr(tc(p(drawing('a', { extent: [720_000, 360_000] }))) + tc(p(r('x'))))),
    ].join(''), parts);
    expect(document.blocks.map((block) => (block.kind === 'image' ? [Math.round(block.width), block.ratio, block.align, block.wrap ?? false, block.crop?.left ?? 0] : block.kind === 'text' ? block.paragraphs : block.kind === 'table' && block.pictures?.map(({ width, ratio }) => [width, ratio])))).toEqual([
      ['Voir le plan'], [63, 2, 'left', false, 0], [31, 1, 'center', false, 0], [31, 2, 'right', true, 0], ['à côté'], [63, 4, 'left', false, 10], [[20, 2]],
    ]);
    expect(assets.map(({ mediaType, width, height, src }) => [mediaType, width, height, src.slice(0, 15)])).toEqual([['image/png', 400, 200, 'data:image/png;'], ['image/jpeg', 300, 300, 'data:image/jpeg']]);
    expect(notices).toEqual([]);
  });

  it('stay at the foot of their page when Word keeps them there and nothing follows, with their frame', async () => {
    const low = (down: string, across = '<wp:posOffset>3219450</wp:posOffset>') => drawing('a', {
      kind: 'anchor', extent: [1_800_000, 900_000],
      open: `<wp:positionH relativeFrom="margin">${across}</wp:positionH><wp:positionV relativeFrom="margin">${down}</wp:positionV><wp:wrapSquare wrapText="bothSides"/>`,
      xfrm: '<a:ln w="38100"><a:solidFill><a:srgbClr val="1F2937"/></a:solidFill></a:ln><a:effectLst><a:outerShdw/></a:effectLst>',
    });
    const at = (mm: number) => `<wp:posOffset>${mm * 36_000}</wp:posOffset>`;
    const shape = async (body: string) => (await opened(body, parts)).document.blocks.map((block) => (block.kind === 'image' ? [block.align, block.foot ?? false, block.wrap ?? false, block.border] : block.kind === 'text' ? block.paragraphs.join('|') : block.kind));
    const border = { width: 3, color: '1f2937', shadow: true as const };
    // The writing is 247 mm high: a picture of 25 mm at 220 ends at its last line.
    expect(await shape(p(r('Fin')) + p(low(at(220))) + p())).toEqual(['Fin', ['right', true, false, border]]);
    // Held by the last words, it goes under them; before a page break, it ends its page.
    expect(await shape(p(low('<wp:align>bottom</wp:align>', '<wp:align>center</wp:align>') + r('Fin')))).toEqual(['Fin', ['center', true, false, border]]);
    expect(await shape(p(r('Un')) + p(low(at(220))) + p(r('Deux'), '<w:pageBreakBefore/>'))).toEqual(['Un', ['right', true, false, border], 'Deux']);
    // Higher on the page, or with words after its own: where it was, with words beside it.
    expect(await shape(p(low(at(60)) + r('Fin')))).toEqual([['right', false, true, border], 'Fin']);
    expect(await shape(p(low(at(220)) + r('Un')) + p(r('Deux')))).toEqual([['right', false, true, border], 'Un|Deux']);
  });

  it('are left out, and said, when they cannot be shown; nothing is fetched for them', async () => {
    const { fetch } = globalThis;
    const asked: unknown[] = [];
    globalThis.fetch = ((...args: unknown[]) => { asked.push(args); throw new Error('asked'); }) as unknown as typeof fetch;
    try {
      const { document, notices } = await opened(p(r('Fin') + ['far', 'emf', 'huge', 'bad', 'none', 'unknown'].map((id) => drawing(id)).join('')), parts);
      expect(texts(document)).toEqual([['Fin']]);
      expect(notices.map(({ kind, count, severity, action, places }) => [kind, count, severity, action, places[0].near])).toEqual([
        ['picture', 3, 'loss', 'insertPicture', 'Fin'], ['linkedPicture', 1, 'loss', 'insertPicture', 'Fin'], ['pictureFormat', 1, 'loss', 'insertPicture', 'Fin'], ['pictureSize', 1, 'loss', 'insertPicture', 'Fin'],
      ]);
      expect(asked).toEqual([]);
    } finally { globalThis.fetch = fetch; }
  });

  it('are made ready by the application, once for each use, and kept by its own references', async () => {
    const wanted: unknown[] = [];
    const host = { resolveAsset: (src: string) => (src.startsWith('asset:') ? src : null) };
    const file = p(drawing('a')) + p(drawing('a')) + tbl(tr(tc(p(drawing('a', { crop: '<a:srcRect t="50000"/>', extent: [720_000, 180_000] }))) + tc(p(r('x'))))) + p(drawing('b'));
    const { document, assets, notices } = await opened(file, parts, { host, preparePicture: ({ mediaType, width }, use) => { wanted.push([mediaType, width, Math.round(use.width), use.crop]); return mediaType === 'image/png' ? `asset:${wanted.length}` : null; } });
    expect(wanted).toEqual([['image/png', 400, 100, undefined], ['image/png', 400, 20, { left: 0, top: 50, right: 0, bottom: 0 }], ['image/jpeg', 300, 100, undefined]]);
    expect(assets.map((asset) => [asset.src, asset.width])).toEqual([['asset:1', 400], ['asset:2', 400]]);
    expect(only(document, 'image').map((block) => block.src)).toEqual(['asset:1', 'asset:1']);
    expect(only(document, 'table')[0].pictures).toEqual([{ row: 0, column: 0, src: 'asset:2', width: 20, ratio: 4 }]);
    expect(kinds({ notices })).toEqual(['picture']);
    // One whose reference the application does not take itself is left out too.
    expect(kinds(await opened(p(r('x') + drawing('a')), parts, { host, preparePicture: () => 'https://elsewhere' }))).toEqual(['pictureFormat']);
  });
});

describe('the page', () => {
  const header = running('hdr', p(r('Société') + '<w:r><w:tab/></w:r>' + r('Exemple')) + p(r('Rabat')));
  const footer = running('ftr', p(r('Siège | Page ') + '<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>' + r(' sur ') + '<w:fldSimple w:instr=" NUMPAGES "><w:r><w:t>3</w:t></w:r></w:fldSimple>'));
  const parts = {
    files: { 'word/header1.xml': header, 'word/footer1.xml': footer }, relations: { h: { kind: 'header', target: 'header1.xml' }, f: { kind: 'footer', target: 'footer1.xml' } },
    section: '<w:headerReference w:type="default" r:id="h"/><w:footerReference w:type="default" r:id="f"/><w:pgSz w:w="15840" w:h="12240" w:orient="landscape"/><w:pgMar w:top="720" w:right="1080" w:bottom="720" w:left="1440" w:gutter="0"/>',
  };
  it('keeps its size, side, margins, running lines and numbers', async () => {
    const { document, notices } = await opened(p(r('mot')), parts);
    expect(document.page).toEqual({ size: { width: 215.9, height: 279.4 }, orientation: 'landscape', margins: { top: 12.7, right: 19.1, bottom: 12.7, left: 25.4 }, header: 'Société Exemple – Rabat', footer: 'Siège', numbers: 'total' });
    expect(said(notices)).toEqual([['running', 'Société Exemple – Rabat']]);
    expect((await opened(p(r('mot')))).document.page).toEqual({ size: 'A4', orientation: 'portrait', numbers: 'none' });
  });

  it('is the one document’s when the words go into it', async () => {
    const into = { language: 'ar-MA', page: { size: 'A4', orientation: 'portrait' } as const, defaults: { pt: 14 } };
    const { document } = await opened(p(r('mot')), parts, { into });
    expect(document).toMatchObject(into);
  });

  it('is the first section’s, the others and columns said', async () => {
    const turned = '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr>';
    const { document, notices } = await opened(p(r('debout')) + p('', turned) + p(r('couché')), { section: '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:cols w:num="2"/>' });
    expect(document.page.orientation).toBe('portrait');
    expect(texts(document)).toEqual([['debout', 'couché']]);
    expect(only(document, 'text')[0].layout?.[1]).toMatchObject({ index: 1, pageBreak: true });
    expect(said(notices)).toEqual([['pageMixed', 'couché'], ['pageColumns', 'couché']]);
  });
});

describe('the file itself', () => {
  it('is read wherever its main part is, strict or not, whatever its prefixes', async () => {
    expect(texts((await opened(p(r('mot')), { main: 'word/document2.xml' })).document)).toEqual([['mot']]);
    const strict = zipSync({ 'word/document.xml': body('<x:document xmlns:x="http://purl.oclc.org/ooxml/wordprocessingml/main"><x:body><x:p><x:r><x:t>mot</x:t></x:r></x:p></x:body></x:document>') });
    expect(texts((await importDocx(strict)).document)).toEqual([['mot']]);
    // As an application gives it: a buffer, or a view of a larger one.
    const bytes = wordFile(p(r('mot')));
    const held = new Uint8Array(bytes.length + 20); held.set(bytes, 10);
    expect(texts((await importDocx(held.subarray(10, 10 + bytes.length))).document)).toEqual([['mot']]);
    expect(texts((await importDocx(bytes.slice().buffer)).document)).toEqual([['mot']]);
  });

  it('is refused, saying why, when it is another kind or cannot be trusted', async () => {
    const ole = (name: string) => Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(64).fill(0), ...Array.from(name).flatMap((letter) => [letter.charCodeAt(0), 0])]);
    expect(await why(ole('WordDocument'))).toBe('legacy');
    expect(await why(ole('EncryptedPackage'))).toBe('encrypted');
    expect(await why(ole('Workbook'))).toBe('notDocx');
    expect(await why(body('pas un zip'))).toBe('notDocx');
    expect(await why(new Uint8Array())).toBe('notDocx');
    expect(await why(zipSync({ 'other.txt': body('x') }))).toBe('notDocx');
    expect(await why(wordFile(p(r('x')), { files: { 'word/vbaProject.bin': 'macro' } }))).toBe('macro');
    expect(await why(wordFile(p(r('x')), { types: '<Override PartName="/word/document.xml" ContentType="application/vnd.ms-word.document.macroEnabled.main+xml"/>' }))).toBe('macro');
    expect(await why(wordFile(p() + p(r('   '))))).toBe('empty');
    expect(await why(zipSync({ 'word/document.xml': body('<!DOCTYPE x [<!ENTITY a "b">]><w:document/>') }))).toBe('damaged');
    expect(await why(wordFile('<w:p><w:r>'))).toBe('damaged');
    // Cut short, or changed on the way: nothing of it is read.
    const whole = wordFile(p(r('mot '.repeat(400))));
    expect(await why(whole.subarray(0, whole.length - 30))).toBe('damaged');
    const names = new TextDecoder('latin1').decode(whole);
    const changed = whole.slice();
    changed[names.indexOf('word/document.xml') + 40] ^= 0x55;
    expect(await why(changed)).toBe('damaged');
    const locked = whole.slice();
    const entry = names.lastIndexOf('PK\x01\x02');
    locked[entry + 8] |= 1;
    expect(await why(locked)).toBe('encrypted');
    expect(new DocxError('legacy').message).toContain('.docx');
  });

  it('is refused before it is unpacked when it would be too large, and stopped when it is too deep', async () => {
    const bomb = wordFile(p(r('x')), { files: { 'word/media/a.png': new Uint8Array(30_000_000), 'word/media/b.png': new Uint8Array(30_000_000) } });
    expect(bomb.length).toBeLessThan(200_000);
    const before = performance.now();
    expect(await why(bomb, { limits: { totalBytes: 50_000_000 } })).toBe('tooLarge');
    expect(performance.now() - before).toBeLessThan(200);
    expect(await why(wordFile(p(r('x'))), { limits: { fileBytes: 100 } })).toBe('tooLarge');
    expect(await why(wordFile(p(r('x'))), { limits: { entries: 3 } })).toBe('tooLarge');
    expect(await why(wordFile(p(r('x'))), { limits: { partBytes: 300 } })).toBe('tooLarge');
    expect(await why(wordFile('<w:sdt><w:sdtContent>'.repeat(300) + p(r('x')) + '</w:sdtContent></w:sdt>'.repeat(300)))).toBe('tooLarge');
    expect(await why(wordFile(p(r('x')).repeat(50)), { limits: { elements: 100 } })).toBe('tooLarge');
    expect(await why(wordFile(p(r('ligne')).repeat(20)), { host: { limits: { paragraphs: 10 } } })).toBe('tooLong');
    expect(DEFAULT_DOCX_LIMITS.depth).toBe(200);
  });

  it('reads a school year of a right-to-left run as Word shows it, and leaves every other number as written', async () => {
    const [bidi, rtl] = ['<w:bidi/>', '<w:rtl/>'];
    const line = (text: string) => p(r(text, rtl), bidi);
    const lines = ['السنة الدراسية : 2027/2026', '2027/2026', 'الموسم 2027/2026 القسم 6', '2027/2026 + 1', 'في 12/05/2026', 'احسب 3/4', 'السنة الدراسية : 2026/2027'];
    const cut = p(r('السنة الدراسية : 20', rtl) + r('27', rtl) + r('/2026', rtl), bidi);
    const apart = p(r('السنة الدراسية : ', rtl) + r('2027/2026'), bidi);
    const header = `<w:hdr ${SPACES}>${p(r('الموسم الدراسي 2027/2026', rtl), bidi)}</w:hdr>`;
    const { document } = await importDocx(wordFile(lines.map(line).join('') + cut + apart + p(r('Année scolaire : 2027/2026')) + tbl(tr(tc(line('السنة الدراسية : 2027/2026')))), {
      files: { 'word/header1.xml': header }, relations: { h: { kind: 'header', target: 'header1.xml' } }, section: '<w:headerReference w:type="default" r:id="h"/>',
    }));
    expect(only(document, 'text').flatMap(({ paragraphs }) => paragraphs)).toEqual([
      'السنة الدراسية : 2026/2027', '2026/2027', 'الموسم 2026/2027 القسم 6', '2027/2026 + 1', 'في 12/05/2026', 'احسب 3/4', 'السنة الدراسية : 2026/2027',
      'السنة الدراسية : 2026/2027', 'السنة الدراسية : 2027/2026', 'Année scolaire : 2027/2026',
    ]);
    expect(only(document, 'table')[0].rows).toEqual([['السنة الدراسية : 2026/2027']]);
    expect(document.page.header).toBe('الموسم الدراسي 2026/2027');
  });

  it('is not read again and again by frames inside frames', async () => {
    let inner = p(r('x'));
    for (let depth = 0; depth < 40; depth++) inner = tbl(tr(tc(inner + p())));
    const before = performance.now();
    expect(['read', 'tooLarge']).toContain(await why(wordFile(inner + p(r('fin')))));
    expect(performance.now() - before).toBeLessThan(5000);
  });

  it('says how far it is, and stops when asked, with nothing kept', async () => {
    const long = wordFile(p(r('Une ligne de plus, assez longue pour prendre du temps.')).repeat(4000));
    const steps: number[] = [];
    const { document } = await importDocx(long, { onProgress: (done) => steps.push(done) });
    expect(only(document, 'text')[0].paragraphs).toHaveLength(4000);
    expect(steps.at(-1)).toBe(1);
    expect(steps).toEqual(steps.toSorted((a, b) => a - b));
    const stop = new AbortController();
    const reason = new Error('changed my mind');
    let seen = 0;
    // The page has its turn while it reads: a button can be pressed.
    setTimeout(() => stop.abort(reason), 20);
    await expect(importDocx(long, { signal: stop.signal, onProgress: () => { seen++; } })).rejects.toBe(reason);
    expect(seen).toBeLessThan(steps.length);
    await expect(importDocx(long, { signal: { aborted: true } })).rejects.toMatchObject({ name: 'AbortError' });
  });
});
