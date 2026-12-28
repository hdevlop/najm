import { cellSides, describeLook } from '../src/text/lines';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { importDocx, type ImportOptions } from '../src/docx';
import { naturalWay } from '../src/document/direction';
import { cellText, withCellText } from '../src/text/cells';
import type { Block, EditorDocument, TableBlock, TextBlock, TextRun } from '../src/document/model';

/** Word's own XML, written small, and the files made of it. */
export const SPACES = [
  ['w', 'wordprocessingml/2006/main'], ['r', 'officeDocument/2006/relationships'], ['m', 'officeDocument/2006/math'], ['wp', 'drawingml/2006/wordprocessingDrawing'], ['a', 'drawingml/2006/main'], ['pic', 'drawingml/2006/picture'],
].map(([prefix, name]) => `xmlns:${prefix}="http://schemas.openxmlformats.org/${name}"`).join(' ')
  + ' xmlns:v="urn:schemas-microsoft-com:vml" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"';
const RELATED = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

export const r = (text: string, props = '') => `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
export const p = (runs = '', props = '') => `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${runs}</w:p>`;
export const tc = (body: string, props = '') => `<w:tc>${props ? `<w:tcPr>${props}</w:tcPr>` : ''}${body}</w:tc>`;
export const tr = (cells: string, props = '') => `<w:tr>${props ? `<w:trPr>${props}</w:trPr>` : ''}${cells}</w:tr>`;
export const LINES = `<w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((side) => `<w:${side} w:val="single"/>`).join('')}</w:tblBorders>`;
export const tbl = (rows: string, props = LINES) => `<w:tbl><w:tblPr>${props}</w:tblPr>${rows}</w:tbl>`;
export const list = (id: string, level = 0) => `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`;
/** A picture of the file's, 10 cm by 5; `open`: what its frame says first (where it floats). */
export const drawing = (id: string, { kind = 'inline', open = '', extent = [3_600_000, 1_800_000], crop = '', xfrm = '' }: { kind?: 'inline' | 'anchor'; open?: string; extent?: [number, number]; crop?: string; xfrm?: string } = {}) =>
  `<w:r><w:drawing><wp:${kind}>${open}<wp:extent cx="${extent[0]}" cy="${extent[1]}"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="${id}"/>${crop}</pic:blipFill><pic:spPr>${xfrm}</pic:spPr></pic:pic></a:graphicData></a:graphic></wp:${kind}></w:drawing></w:r>`;

export const NUMBERING = `<w:numbering ${SPACES}>
  <w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/></w:lvl></w:abstractNum>
  <w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum>
  <w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
  <w:num w:numId="3"><w:abstractNumId w:val="0"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="3"/></w:lvlOverride></w:num></w:numbering>`;
export const STYLES = (defaults = '<w:sz w:val="24"/><w:szCs w:val="24"/>', more = '') => `<w:styles ${SPACES}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:cs="Times New Roman"/>${defaults}</w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>${more}</w:styles>`;

export interface WordParts {
  styles?: string; numbering?: string; section?: string;
  /** Other files of the archive, and what the document's relationships name. */
  files?: Record<string, string | Uint8Array>;
  relations?: Record<string, { kind: string; target: string; external?: boolean }>;
  types?: string; main?: string;
}
export function wordFile(body: string, { styles = STYLES(), numbering = NUMBERING, section = '', files = {}, relations = {}, types = '', main = 'word/document.xml' }: WordParts = {}): Uint8Array {
  const part = (value: string | Uint8Array) => (typeof value === 'string' ? strToU8(value) : value);
  const named = main.slice('word/'.length);
  return zipSync({
    '[Content_Types].xml': strToU8(`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/>${types}</Types>`),
    '_rels/.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${RELATED}/officeDocument" Target="${main}"/></Relationships>`),
    [main]: strToU8(`<?xml version="1.0" encoding="UTF-8"?><w:document ${SPACES}><w:body>${body}<w:sectPr>${section}</w:sectPr></w:body></w:document>`),
    [`word/_rels/${named}.rels`]: strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Object.entries(relations).map(([id, { kind, target, external }]) => `<Relationship Id="${id}" Type="${RELATED}/${kind}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`),
    'word/styles.xml': strToU8(styles), 'word/numbering.xml': strToU8(numbering),
    ...Object.fromEntries(Object.entries(files).map(([name, value]) => [name, part(value)])),
  });
}
export const running = (part: 'hdr' | 'ftr', body: string) => `<w:${part} ${SPACES}>${body}</w:${part}>`;

export const opened = (body: string, parts?: WordParts, options?: ImportOptions) => importDocx(wordFile(body, parts), options);
export const kinds = ({ notices }: { notices: { kind: string }[] }) => notices.map((notice) => notice.kind);
/** Every file of an archive, as text. */
export const contents = (bytes: Uint8Array) => Object.fromEntries(Object.entries(unzipSync(bytes)).map(([name, file]) => [name, /\.(?:xml|rels)$/u.test(name) ? strFromU8(file) : strFromU8(file, true)]));

const crc = (bytes: Uint8Array) => { let value = -1; for (const byte of bytes) { value ^= byte; for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0); } return (value ^ -1) >>> 0; };
const chunk = (kind: string, data: Uint8Array) => {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(strToU8(kind), 4); out.set(data, 8);
  view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
  return out;
};
/** A PNG's first bytes say its size: enough for what reads no pixels. `said`: words kept in it. */
export function png(width: number, height: number, said = ''): Uint8Array {
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, width); view.setUint32(4, height); head.set([8, 2], 8);
  return Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, ...chunk('IHDR', head), ...(said ? chunk('tEXt', strToU8(`Author\0${said}`)) : []), ...chunk('IDAT', Uint8Array.of(0x78, 0x9c, 3, 0, 0, 0, 0, 1)), ...chunk('IEND', new Uint8Array())]);
}
/** A JPEG's first bytes, as a camera writes them: how it was held, and what it says of itself. */
export function jpeg(width: number, height: number, { orientation = 0, said = '' } = {}): Uint8Array {
  const exif = [...strToU8('Exif\0\0'), 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, orientation, 0, 0, 0, 0, 0, 0, ...strToU8(said)];
  return Uint8Array.from([
    0xff, 0xd8, 0xff, 0xe0, 0, 16, ...strToU8('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0,
    ...(orientation || said ? [0xff, 0xe1, 0, exif.length + 2, ...exif, 0xff, 0xfe, 0, said.length + 2, ...strToU8(said)] : []),
    0xff, 0xc0, 0, 11, 8, height >> 8, height & 255, width >> 8, width & 255, 1, 1, 0x11, 0, 0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 1, 2, 3, 0xff, 0xd9,
  ]);
}

// ---- What a document looks like, however it is said -------------------------

function plainText(block: TextBlock, document: EditorDocument, cell?: { align: string; heading: boolean }) {
  const layouts = new Map(block.layout?.map(({ index, ...layout }) => [index, layout]));
  const rtl = document.language.startsWith('ar');
  let offset = 0;
  return block.paragraphs.map((words, index) => {
    const { annotations: _annotations, direction, align, before, after, ...layout } = layouts.get(index) ?? {};
    const start = offset;
    offset += words.length + 1;
    const way = direction ?? naturalWay(words, true, rtl);
    const looks: string[] = Array.from({ length: words.length }, () => '');
    for (const { start: from, end, bold, size, pt, font, color, ...run } of (block.runs ?? []) as TextRun[]) {
      const look = JSON.stringify([
        Boolean(bold) && !layout.title && !cell?.heading, run.italic, run.underline, run.highlight, color,
        pt ?? (size && size !== 'normal' ? size : undefined), font === (document.defaults?.font ?? 'Times New Roman') ? undefined : font, run.strike,
      ].map((value) => value ?? null));
      for (let at = Math.max(from, start); at < Math.min(end, start + words.length); at++) looks[at - start] = look;
    }
    const plain = JSON.stringify([false, null, null, null, null, null, null, null]);
    // What the editor's mathematics adds of its own takes the look of what is beside it.
    return { words, ...layout, way, align: align ?? cell?.align ?? null, before: before || 0, after: after || 0, looks: looks.map((look, at) => (/[\s^_/()√∛∜]/u.test(words[at]) ? '' : look === plain ? '' : look)) };
  });
}
const near = (value: number) => Math.round(value * 5) / 5;
/** A document as it looks: what is said twice, or says nothing, is not in it; texts that follow one another are one. */
/** A table's lines as the page shows them, said one way; the room its cells give their words, and where these stand. */
function drawnOf(table: TableBlock) {
  const covered = (row: number, column: number) => table.merges?.some((merge) => row >= merge.row && row < merge.row + merge.rows && column >= merge.column && column < merge.column + merge.columns && (row > merge.row || column > merge.column));
  const cells = table.rows.flatMap((cellsOf, row) => cellsOf.flatMap((_, column) => (covered(row, column) ? [] : [{
    row, column, rows: 1, columns: 1, ...table.merges?.find((merge) => merge.row === row && merge.column === column), lines: cellSides(table, { row, column }),
    vertical: table.cellLooks?.find((item) => item.row === row && item.column === column)?.vertical ?? table.look?.vertical ?? 'top' as const,
  }])));
  return { ...describeLook(cells, table.rows.length, table.align.length), padding: Object.values({ top: 1.5, end: 1.5, bottom: 1.5, start: 1.5, ...table.look?.padding }).map(near) };
}

export function lookOf(document: EditorDocument) {
  const blocks: unknown[] = [];
  let texts: unknown[] | null = null;
  for (const block of document.blocks as Block[]) {
    if (block.kind === 'text') { if (texts) texts.push(...plainText(block, document)); else blocks.push(texts = plainText(block, document)); continue; }
    texts = null;
    if (block.kind === 'table') {
      const cells = block.rows.map((row, at) => row.map((_, column) => plainText(cellText(block, { row: at, column }), document, { align: block.align[column], heading: block.header && at === 0 })));
      // A cell joined to another holds nothing; one with a picture alone says nothing of words it does not have.
      const covered = (at: number, column: number) => block.merges?.some((merge) => at >= merge.row && at < merge.row + merge.rows && column >= merge.column && column < merge.column + merge.columns && (at !== merge.row || column !== merge.column));
      blocks.push({
        cells: cells.map((row, at) => row.map((cell, column) => (covered(at, column) || (!block.rows[at][column] && block.pictures?.some((picture) => picture.row === at && picture.column === column)) ? null : cell))), header: block.header, borders: block.borders ?? 'all', merges: block.merges ?? [],
        widths: (block.widths ?? block.align.map(() => 100 / block.align.length)).map(near), heights: block.heights ?? block.rows.map(() => null),
        shading: (block.shading ?? []).filter((item) => !(block.header && !block.look && item.row === 0 && item.color === 'f1f5f9')), drawn: drawnOf(block),
        pictures: [...(block.pictures ?? [])].sort((a, b) => a.row - b.row || a.column - b.column || Number(a.below ?? false) - Number(b.below ?? false)).map(({ width, ratio, align, below, ...picture }) => ({ ...picture, below: Boolean(below && block.rows[picture.row][picture.column]), width: near(width), ratio: near(ratio), align: align ?? block.align[picture.column] })),
      });
    } else if (block.kind === 'image') { const { id: _id, ratio, width, ...image } = block; blocks.push({ ...image, ratio: near(ratio), width: near(width) }); } else blocks.push(block);
  }
  return { language: document.language, page: document.page, defaults: document.defaults ?? null, blocks };
}

// ---- Documents by chance, the same each time --------------------------------

export function chance(seed: number) {
  let state = seed;
  const next = () => { state = (state * 1_103_515_245 + 12_345) % 2_147_483_648; return state / 2_147_483_648; };
  const below = (most: number) => Math.floor(next() * most);
  const one = <T>(items: readonly T[]) => items[below(items.length)];
  return { next, below, one, maybe: (share = 0.3) => next() < share };
}
const WORDS = [
  'Objet de la réunion', 'Le montant est de 1 200,50 DH', 'مرحبا بكم في الشركة', 'الطلب رقم 12 من فضلكم', 'Classe : 2e étage (2 pts)', '3/4 + (x+1)/5', 'soit x^2 + y_1 = 10', 'Total\tTVA', 'une ligne\nsuite de la ligne', '', '', 'المبلغ ABC بالدرهم',
  'm² et H₂O', '<b>&amp; "guillemets"', 'احسب 3/4 ثم x^2', '√16 et ∛(a+b)', 'C', '…',
];
export function anyDocument(seed: number, src: { png: string; jpeg: string }): EditorDocument {
  const { below, one, maybe } = chance(seed);
  const language = one(['fr', 'ar-MA', 'en-GB', 'ar']);
  let ids = 0;
  const id = () => `b${++ids}`;
  const text = (cell: boolean) => {
    const paragraphs = Array.from({ length: 1 + below(cell ? 2 : 5) }, () => one(WORDS)).map((words) => (cell ? words.replace('\n', ' ') : words));
    const runs: TextRun[] = [];
    let offset = 0;
    for (const words of paragraphs) {
      // A look over whole words; over mathematics, over all of it.
      if (words && maybe(0.5)) {
        const cut = /[/^_√∛]/u.test(words) ? 0 : words.indexOf(' ') + 1;
        const style = { ...(maybe() ? { bold: true as const } : {}), ...(maybe() ? { italic: true as const } : {}), ...(maybe() ? { underline: true as const } : {}), ...(maybe() ? { color: one(['c00000', '000000', '0070c0']) } : {}), ...(maybe() ? { highlight: one(['yellow', 'lightGray'] as const) } : {}), ...(maybe() ? { font: one(['Arial', 'Amiri Quran']) } : {}), ...(maybe() ? { pt: one([7.5, 20, 33]) } : maybe() ? { size: one(['small', 'large', 'xxlarge'] as const) } : {}), ...(maybe(0.2) ? { strike: true as const } : {}) };
        if (Object.keys(style).length) runs.push({ start: offset + cut, end: offset + words.length, ...style });
      }
      offset += words.length + 1;
    }
    const layout = paragraphs.flatMap((_, index) => {
      const said = {
        ...(maybe(0.15) ? { title: true as const } : {}), ...(maybe() ? { align: one(['left', 'center', 'right', 'justify'] as const) } : {}), ...(maybe(0.2) ? { spacing: one(['compact', 'normal', 'airy'] as const) } : maybe(0.15) ? { lineSpacing: one([{ lines: 1 }, { lines: 1.15 }, { lines: 1.5 }, { lines: 2.5 }, { pt: 14 }, { pt: 20.55 }]) } : {}), ...(maybe(0.15) ? { direction: one(['ltr', 'rtl'] as const) } : {}),
        ...(maybe() ? { list: one(['bullet', 'number'] as const) } : {}), ...(maybe(0.2) ? { indent: 1 + below(6) } : maybe(0.15) ? { indentStart: one([18, 35.45, -14.2, 250]) } : {}),
        ...(maybe(0.15) ? { indentEnd: one([18, 28.35, -7.05]) } : {}), ...(maybe(0.15) ? { firstLine: one([21.25, -18, -36, 7.05]) } : {}),
        ...(maybe(0.15) ? { tabs: one([[{ at: 36, kind: 'start' as const }], [{ at: 70.9, kind: 'center' as const }, { at: 425.2, kind: 'end' as const, leader: 'dot' as const }], [{ at: -10, kind: 'bar' as const }, { at: 99.25, kind: 'decimal' as const, leader: one(['hyphen', 'underscore', 'middleDot'] as const) }]]) } : {}), ...(maybe(0.2) ? { before: below(40) / 2, after: below(40) / 2 } : {}), ...(!cell && maybe(0.1) ? { pageBreak: true as const } : {}),
      };
      return Object.keys(said).length ? [{ index, ...said }] : [];
    });
    return { paragraphs, ...(runs.length ? { runs } : {}), ...(layout.length ? { layout } : {}) };
  };
  const table = (): TableBlock => {
    const [rows, columns] = [2 + below(3), 1 + below(4)];
    const merges = columns > 2 && maybe(0.6) ? [{ row: 1, column: 1, ...one([{ rows: 1, columns: 2 }, { rows: rows - 1, columns: 1 }, { rows: rows - 1, columns: 2 }]) }].filter((merge) => merge.rows * merge.columns > 1) : [];
    const covered = (row: number, column: number) => merges.some((merge) => row >= merge.row && row < merge.row + merge.rows && column >= merge.column && column < merge.column + merge.columns && (row !== merge.row || column !== merge.column));
    let block: TableBlock = { id: id(), kind: 'table', rows: Array.from({ length: rows }, () => Array.from({ length: columns }, () => '')), align: Array.from({ length: columns }, () => one(['left', 'center', 'right'] as const)), header: maybe(0.5) };
    for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) if (!covered(row, column) && maybe(0.8)) block = withCellText(block, { row, column }, text(true));
    const widths = columns === 3 && maybe() ? { widths: [20, 35.5, 44.5] } : {};
    return {
      ...block, ...widths, ...(maybe() ? { heights: block.rows.map(() => (maybe() ? 12.5 : null)) } : {}), ...(merges.length ? { merges } : {}), ...(maybe() ? { borders: one(['none', 'outside', 'rows'] as const) } : {}),
      ...(maybe() ? { shading: [{ row: rows - 1, column: 0, color: one(['fff2cc', '1f2937']) }] } : {}), ...(maybe(0.4) ? { pictures: [{ row: 0, column: 0, src: src.png, width: 12, ratio: 2, ...(maybe() ? { align: 'center' as const } : {}) }] } : {}),
    };
  };
  /** A look for one table in three, by its own chance: the documents made before it are the same. */
  const looks = chance(seed + 7_919);
  const drawn = (block: TableBlock): TableBlock => {
    if (!looks.maybe()) return block;
    const line = () => ({ width: looks.one([0.5, 1, 1.5, 3]), color: looks.one(['000000', '8ea9c1']) });
    const first = { row: 0, column: 0, lines: { [looks.one(['top', 'end', 'bottom', 'start'] as const)]: looks.maybe() ? null : line() }, ...(looks.maybe() ? { vertical: 'bottom' as const } : {}) };
    return { ...block, look: { outside: line(), inside: line(), padding: { top: 0.2, end: 2, bottom: 0.4, start: 1 }, ...(looks.maybe() ? { vertical: 'middle' as const } : {}) }, ...(looks.maybe() ? { cellLooks: [first] } : {}) };
  };
  const blocks: Block[] = [];
  for (let count = 1 + below(7); count--;) {
    const kind = below(6);
    if (kind < 3) blocks.push({ id: id(), kind: 'text', ...text(false) });
    else if (kind < 5) blocks.push(drawn(table()));
    else {
      const crop = maybe() ? { crop: { left: 10, top: 0, right: 15, bottom: 20 } } : {};
      blocks.push({ id: id(), kind: 'image', src: maybe(0.5) ? src.png : src.jpeg, width: 20 + below(30), ratio: one([0.8, 2]), align: one(['left', 'center', 'right'] as const), ...crop });
      // Beside words that begin no page: else it stands alone, and says nothing more.
      const picture = blocks[blocks.length - 1];
      if (picture.kind === 'image' && picture.align !== 'center' && maybe(0.6)) {
        picture.wrap = true;
        const words = text(false);
        blocks.push({ id: id(), kind: 'text', ...words, ...(words.layout ? { layout: words.layout.map(({ pageBreak, ...layout }) => ({ ...layout, ...(pageBreak && layout.index ? { pageBreak } : {}) })) } : {}) });
      }
    }
  }
  // Pictures over the words, or a table, by a chance of their own as well.
  const above = chance(seed + 104_729);
  for (let index = blocks.length - 1; index >= 0; index--) {
    const before = blocks[index - 1];
    if (blocks[index].kind === 'image' || (before?.kind === 'image' && before.wrap) || !above.maybe(0.15)) continue;
    blocks.splice(index, 0, ...Array.from({ length: 1 + above.below(2) }, (): Block => ({
      id: id(), kind: 'image', src: src.png, width: 20, ratio: 2, align: 'left', inset: { left: above.one([0, 12.5, 80]), top: above.one([-3.5, 0, 14.2]) }, over: above.one(['front', 'behind'] as const),
    })));
  }
  return {
    schemaVersion: 1, language,
    page: {
      size: one(['A4', { width: 215.9, height: 279.4 }]), orientation: one(['portrait', 'landscape']), ...(maybe(0.5) ? { margins: { top: 20, right: 18, bottom: 20.5, left: 12.7 } } : {}),
      ...(maybe(0.5) ? { header: one(['Société Exemple', 'شركة المثال 2026']) } : {}), ...(maybe(0.5) ? { footer: one(['Siège : 12 rue X', 'العنوان']) } : {}), ...(maybe(0.6) ? { numbers: one(['total', 'number', 'none'] as const) } : {}),
    },
    ...(maybe() ? { defaults: { font: one(['Arial', 'Calibri']), pt: one([11, 11.5, 14]) } } : {}), blocks,
  };
}
