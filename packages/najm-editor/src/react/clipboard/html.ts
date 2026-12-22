import { WORD_LINE, hexColor, pastedColor, pastedHighlight, spacingOfHeight } from '../../clipboard/look';
import type { DocumentContent } from '../../commands/content';
import { indentFields, paragraphIndents, type Block, type CellMerge, type CellParagraphLayout, type ImageBlock, type TableBlock, type TextRun, type TextStyle } from '../../document/model';
import { textOf } from '../../document/text';
import { withCellText, type CellPlace } from '../../text/cells';
import { plainText, sliceText, type TextFragment } from '../../text/edit';
import { pastedPictures, type PastedPicture } from './pictures';

/**
 * What a paste loses, to agree to first. `table`: a table inside another, or
 * one with a caption, comes as words; `objects`: pictures or objects that
 * cannot be read are left out; `simplified`: some of the look is; `textOnly`:
 * the words come without any of it.
 */
export type PasteNotice = 'table' | 'objects' | 'simplified' | 'textOnly';

/** What other programs copied, as a document holds it. */
export interface ReadPaste {
  content: DocumentContent | null;
  /** The pictures of its blocks, their `src` empty until each is read: the block, and which of its cells' pictures. */
  pictures: { blockId: string; inCell?: number; picture: PastedPicture }[];
  notices: PasteNotice[];
}
export interface PasteTarget {
  /** The room writing has on the page, in millimetres. */
  textWidth: number;
  /** Whether the document reads from the right: its tables' first column is there. */
  rightToLeft: boolean;
  /** Most rows and columns a table can have, and paragraphs a text. */
  tableRows: number; tableColumns: number; paragraphs: number;
}

/** Names a copy made by an editor of this package. */
export const COPY_MARK = 'data-najm-editor';
/** More than this is not read: the words alone are taken. */
const MOST_HTML = 30_000_000;

const BLOCKS = /^(?:p|div|section|article|blockquote|pre|h[1-6]|li|ol|ul|tr|figure|figcaption|address|header|footer|center)$/;
const SKIPPED = /^(?:v:shapetype|script|style|link|meta|title|base|head|xml|template|noscript|source|track|param|input|button|select|textarea)$/;
const OBJECTS = /^(?:img|picture|svg|canvas|video|audio|object|embed|iframe|math|v:.*|o:oleobject|m:omath)$/;
const FONT = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u;
const GENERIC = /^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|inherit|initial|unset)$/iu;

const firstFont = (family: string) => family.split(',')[0].replace(/["']/gu, '').trim();
/**
 * The fonts a Word document writes in by default, Latin and Arabic. Word puts
 * them on some lines by name (the last one, copied in part), where they are no
 * more the writer's choice than on the lines without.
 */
function usualFonts(html: string): string[] {
  const normal = /p\.MsoNormal[^{]*\{([^}]*)\}/iu.exec(html)?.[1] ?? '';
  return [...normal.matchAll(/(?:^|[\s;])(?:mso-bidi-)?font-family\s*:\s*([^;]+)/giu)].map((found) => firstFont(found[1]).toLowerCase());
}

/** Where words come from: Word's fonts and sizes were chosen, except its usual ones; this editor's all were; a web page's are the page's own. */
type Source = { kind: 'word' | 'own' | 'web'; usual: string[] };

function styleOf(el: HTMLElement, parent: TextStyle, { kind, usual }: Source): TextStyle {
  const style = { ...parent };
  const { fontWeight, fontStyle, textDecorationLine, fontSize, fontFamily, color, backgroundColor } = el.style;
  if (/^(?:b|strong)$/.test(el.localName)) style.bold = true;
  if (/^(?:i|em)$/.test(el.localName)) style.italic = true;
  if (el.localName === 'u') style.underline = true;
  if (/^(?:s|strike|del)$/.test(el.localName)) style.strike = true;
  if (el.localName === 'sub' || el.localName === 'sup') style.script = el.localName === 'sub' ? 'sub' : 'super';
  const { verticalAlign } = el.style;
  if (verticalAlign === 'sub' || verticalAlign === 'super') style.script = verticalAlign;
  else if (verticalAlign === 'baseline') style.script = undefined;
  if (fontWeight) style.bold = fontWeight === 'bold' || Number(fontWeight) >= 600 ? true : undefined;
  if (fontStyle) style.italic = /italic|oblique/.test(fontStyle) ? true : undefined;
  if (textDecorationLine) {
    style.underline = textDecorationLine.includes('underline') ? true : undefined;
    style.strike = textDecorationLine.includes('line-through') ? true : undefined;
  }
  if (/^\d+(?:\.\d+)?(?:px|pt)$/.test(fontSize)) {
    const pt = parseFloat(fontSize) * (fontSize.endsWith('px') ? 0.75 : 1);
    const plain = kind !== 'own' && pt >= 10 && pt < 13;
    if (kind === 'web') style.size = plain ? undefined : pt < 10 ? 'small' : pt < 15 ? 'large' : pt < 17 ? 'xlarge' : 'xxlarge';
    else {
      style.size = undefined;
      style.pt = plain ? undefined : Math.min(400, Math.max(1, Math.round(pt * 2) / 2));
    }
  }
  if (color) style.color = pastedColor(color) ?? undefined;
  if (backgroundColor) style.highlight = pastedHighlight(backgroundColor) ?? undefined;
  if (el.localName === 'mark' && !backgroundColor) style.highlight = 'yellow';
  if (kind !== 'web' && fontFamily) {
    const font = firstFont(fontFamily);
    style.font = FONT.test(font) && !GENERIC.test(font) && !usual.includes(font.toLowerCase()) ? font : undefined;
  }
  return style;
}

/** A CSS length in points. */
function points(value: string): number | undefined {
  const said = /^(-?\d+(?:\.\d+)?|-?\.\d+)(pt|cm|in|mm|px)$/u.exec(value);
  return said ? Number(said[1]) * { pt: 1, cm: 72 / 2.54, in: 72, mm: 72 / 25.4, px: 0.75 }[said[2] as 'pt'] : undefined;
}

function layoutOf(el: HTMLElement, parent: CellParagraphLayout, kind: Source['kind']): CellParagraphLayout {
  const layout = { ...parent };
  const dir = el.style.direction || el.dir;
  if (dir === 'ltr' || dir === 'rtl') layout.direction = dir;
  const align = el.style.textAlign || el.getAttribute('align')?.toLowerCase();
  if (align === 'left' || align === 'center' || align === 'right' || align === 'justify') layout.align = align;
  if (el.localName === 'center') layout.align = 'center';
  if (/^h[1-6]$/.test(el.localName) || /\bMso(?:Title|Heading\d+)\b/i.test(el.className)) layout.title = true;
  // Indents as said, never rounded to a step: a whole step where it is one. A web page's margins are its own look.
  if (kind !== 'web' && !/mso-list/iu.test(el.getAttribute('style') ?? '') && /^(?:p|h[1-6])$/.test(el.localName)) {
    const rtl = layout.direction === 'rtl';
    const [start, end, firstLine] = [el.style.marginInlineStart || (rtl ? el.style.marginRight : el.style.marginLeft), el.style.marginInlineEnd || (rtl ? el.style.marginLeft : el.style.marginRight), el.style.textIndent].map(points);
    if (start !== undefined || end !== undefined || firstLine !== undefined) {
      const now = paragraphIndents(layout);
      Object.assign(layout, indentFields({ start: start ?? now.start, end: end ?? now.end, firstLine: firstLine ?? now.firstLine }));
      for (const key of ['indent', 'indentStart', 'indentEnd', 'firstLine'] as const) if (layout[key] === undefined) delete layout[key];
    }
  }
  // As said, never rounded to a step: one of the editor's steps where it is one, else Word's lines or points.
  const height = el.style.lineHeight;
  const exact = /^(\d+(?:\.\d+)?)(pt|px)$/u.exec(height);
  if (/^\d+(?:\.\d+)?%?$/.test(height)) {
    const ratio = parseFloat(height) / (height.endsWith('%') ? 100 : 1);
    // Word says its own lines (« 150% » for one and a half), others a share of the words' size.
    const { spacing, lineSpacing } = spacingOfHeight(kind === 'word' ? ratio * WORD_LINE : ratio);
    if (spacing) { layout.spacing = spacing; delete layout.lineSpacing; } else if (lineSpacing) { layout.lineSpacing = lineSpacing; delete layout.spacing; }
  } else if (exact) {
    const pt = Number(exact[1]) * (exact[2] === 'px' ? 0.75 : 1);
    if (pt >= 1 && pt <= 400) { layout.lineSpacing = { pt: Math.round(pt * 20) / 20 }; delete layout.spacing; }
  }
  return layout;
}

type Side = ImageBlock['align'];
type Row = { text: string; runs: TextRun[]; layout: CellParagraphLayout; marker?: string; wordList?: boolean };
type List = { bullet: boolean; next: number; step: number };
type Placed = { picture: PastedPicture; align: Side };
type Table = { start: number; rows: number; block: TableBlock; pictures: PastedPicture[] };

const STYLES = ['bold', 'italic', 'underline', 'strike', 'script', 'size', 'pt', 'font', 'color', 'highlight'] as const;
function addRun(runs: TextRun[], start: number, end: number, style: TextStyle) {
  const own = Object.fromEntries(STYLES.flatMap((key) => (style[key] === undefined ? [] : [[key, style[key]]]))) as TextStyle;
  if (end <= start || !Object.keys(own).length) return;
  const last = runs.at(-1);
  if (last?.end === start && STYLES.every((key) => last[key] === own[key])) runs[runs.length - 1] = { ...last, end };
  else runs.push({ ...own, start, end });
}

/** Lines as a text, their list numbers as a list where they follow one another, else as words. */
function textFrom(rows: readonly Row[]) {
  const paragraphs: string[] = [];
  const runs: TextRun[] = [];
  const layout: NonNullable<TextFragment['layout']> = [];
  const readable: string[] = [];
  let number = 0;
  let offset = 0;
  for (const { text, layout: own, marker, runs: spans } of rows) {
    const look = { ...own };
    let prefix = '';
    if (marker && /^[•·▪◦●○\uf0b7\uf0a7-]$/.test(marker)) look.list = 'bullet';
    else if (marker === `${number + 1}.`) look.list = 'number';
    else if (marker) prefix = `${marker} `;
    number = look.list === 'number' ? number + 1 : 0;
    readable.push((marker ? `${marker} ` : '') + text);
    if (Object.keys(look).length) layout.push({ index: paragraphs.length, ...look });
    paragraphs.push(prefix + text);
    offset += prefix.length;
    for (const run of spans) addRun(runs, offset + run.start, offset + run.end, run);
    offset += text.length + 1;
  }
  const fragment: TextFragment = { paragraphs, ...(runs.length ? { runs } : {}), ...(layout.length ? { layout } : {}) };
  return { fragment, readable };
}

/** A cell's lines as its words, without the blank room around them, and only the look the cell does not have by itself. */
function cellFrom(rows: readonly Row[], align: Side, heading: boolean): TextFragment {
  const { fragment } = textFrom(rows);
  const value = textOf(fragment.paragraphs);
  if (!value.trim()) return { paragraphs: [''] };
  const { paragraphs, runs, layout } = sliceText({ id: '', kind: 'text', ...fragment }, { start: value.length - value.trimStart().length, end: value.trimEnd().length });
  const kept: TextRun[] = [];
  for (const run of runs ?? []) addRun(kept, run.start, run.end, heading ? { ...run, bold: undefined } : run);
  const own = (layout ?? []).flatMap(({ index, align: side, direction, ...look }) => {
    // Word writes both on every line of an Arabic table, where a cell's words go their own way already.
    const first = /\p{L}/u.exec(paragraphs[index])?.[0];
    const natural = !first || (/[\p{Script=Arabic}\p{Script=Hebrew}]/u.test(first) ? 'rtl' : 'ltr') === direction;
    const item = { index, ...look, ...(side && side !== align ? { align: side } : {}), ...(direction && !natural ? { direction } : {}) };
    return Object.keys(item).length > 1 ? [item] : [];
  });
  return { paragraphs, ...(kept.length ? { runs: kept } : {}), ...(own.length ? { layout: own } : {}) };
}

/** The cells of a table with the room each takes; null for one too large, or that a document cannot draw as one. */
function gridOf(table: HTMLTableElement, most: PasteTarget) {
  const rows = Array.from(table.rows);
  if (!rows.length || rows.length > most.tableRows || table.caption || table.querySelector('table')) return null;
  const taken = new Set<string>();
  const cells: (CellMerge & { cell: HTMLTableCellElement })[] = [];
  let width = 0;
  for (const [row, line] of rows.entries()) {
    let column = 0;
    for (const cell of line.cells) {
      while (taken.has(`${row}:${column}`)) column++;
      const [down, across] = [Math.min(cell.rowSpan || rows.length, rows.length - row), cell.colSpan];
      if (column + across > most.tableColumns) return null;
      for (let at = 0; at < down * across; at++) taken.add(`${row + Math.floor(at / across)}:${column + (at % across)}`);
      cells.push({ row, column, rows: down, columns: across, cell });
      column += across;
      width = Math.max(width, column);
    }
  }
  return width ? { rows, cells, width } : null;
}

/**
 * What HTML from another program holds, as a document's blocks. Only its text
 * and the look a document has are read, in a document of its own that runs and
 * loads nothing: no node, style, address or script of it is put on the page.
 * `data`: what the clipboard gives beside it.
 */
export function readHtml({ html, plain: given, rtf, files }: { html: string; plain: string; rtf: string; files: boolean }, target: PasteTarget): ReadPaste {
  const plain = plainText(given).replaceAll('\v', '\u2028');
  const wordsAlone = (...notices: PasteNotice[]): ReadPaste => ({
    content: plain.trim() ? { blocks: [{ id: 'words', kind: 'text', paragraphs: plain.split('\n').map((line) => line.replaceAll('\u2028', '\n')) }], cut: { start: true, end: true } } : null, pictures: [], notices,
  });
  if (!html) return wordsAlone(...(files ? ['objects' as const] : []));
  if (html.length > MOST_HTML) return wordsAlone('textOnly');

  const template = document.implementation.createHTMLDocument('').createElement('template');
  template.innerHTML = html;
  const own = template.content.querySelector(`[${COPY_MARK}]`) !== null;
  const word = !own && /schemas-microsoft-com:office|\bclass="?Mso/iu.test(html);
  const source: Source = { kind: own ? 'own' : word ? 'word' : 'web', usual: word ? usualFonts(html) : [] };
  const readable = pastedPictures(template.content, html, rtf, target.textWidth);

  const rows: Row[] = [];
  const tables: Table[] = [];
  const pictures: (Placed & { start: number })[] = [];
  /** Pictures in a table's cells: in the cells of one read as a table (`below` the words before them), else after it. */
  const inCells: (Placed & { below: boolean })[] = [];
  let current: Row | undefined;
  let tableDepth = 0;
  /** Where the cell being read began among the rows. */
  let cellStart = 0;
  let space = false;
  // The style of the text a waiting space came from: Word writes "par <u>ordre</u>",
  // and the space before "ordre" is not underlined.
  let spaceStyle: TextStyle = {};
  const lost = { objects: files && !template.content.querySelector('img, v\\:shape'), table: false, simplified: false, depth: false };

  const line = (layout: CellParagraphLayout) => {
    if (!current) rows.push(current = { text: '', runs: [], layout: { ...layout } });
    return current;
  };
  const flush = () => { current = undefined; space = false; };
  const put = (text: string, layout: CellParagraphLayout, style: TextStyle) => {
    const at = line(layout);
    const start = at.text.length;
    at.text += text;
    addRun(at.runs, start, at.text.length, style);
  };
  function add(value: string, layout: CellParagraphLayout, style: TextStyle, preserve: boolean) {
    const clean = value.replace(/[\r\u0000\u2029]/gu, '');
    if (preserve) { if (clean) put(clean, layout, style); return; }
    const text = clean.replace(/[ \n\t\f]+/g, ' ');
    const lead = text.startsWith(' ');
    const trail = text.length > 1 && text.endsWith(' ');
    const words = text.slice(lead ? 1 : 0, trail ? -1 : undefined);
    if (!words) {
      if (lead && !space) { space = true; spaceStyle = style; }
      return;
    }
    const atStart = !current?.text || current.text.endsWith('\n');
    if ((space || lead) && !atStart) put(' ', layout, space ? spaceStyle : style);
    put(words, layout, style);
    space = trail;
    spaceStyle = style;
  }
  function placePicture(picture: PastedPicture, { align: side, direction }: CellParagraphLayout) {
    const align = picture.beside ?? (side === 'left' || side === 'center' || side === 'right' ? side : direction === 'rtl' ? 'right' : 'left');
    if (tableDepth) { inCells.push({ picture, align, below: rows.slice(cellStart).some((item) => item.text.trim()) }); return; }
    // One among the words cuts them there; a floating one leaves its paragraph whole, before it.
    if (!picture.floating) flush();
    pictures.push({ start: current ? rows.length - 1 : rows.length, picture, align });
  }
  const afterTable = () => {
    if (!tableDepth) pictures.push(...inCells.splice(0).map(({ picture, align }) => ({ start: rows.length, picture, align })));
  };

  function readTable(table: HTMLTableElement, depth: number): boolean {
    const grid = gridOf(table, target);
    if (!grid) return false;
    flush();
    const [first] = grid.rows;
    const turned = (table.closest('[dir]')?.getAttribute('dir')?.toLowerCase() === 'rtl') !== target.rightToLeft;
    const columnOf = (column: number, columns = 1) => (turned ? grid.width - column - columns : column);
    const align = Array.from({ length: grid.width }, (): Side => (target.rightToLeft ? 'right' : 'left'));
    for (const { row, column, columns, cell } of grid.cells) {
      const side = cell.style.textAlign || cell.querySelector('p')?.style.textAlign || cell.align;
      if (row === 0 && (side === 'left' || side === 'center' || side === 'right')) align.fill(side, columnOf(column, columns), columnOf(column, columns) + columns);
    }
    const header = (!!table.tHead || !!first.querySelector('th, b, strong') || first.style.fontWeight === 'bold') && !grid.cells.some((cell) => cell.row === 0 && cell.rows > 1);
    const start = rows.length;
    const own: PastedPicture[] = [];
    let block: TableBlock = { id: `table${tables.length}`, kind: 'table', header, align, rows: grid.rows.map(() => align.map(() => '')) };
    const merges: CellMerge[] = [];
    const shading: NonNullable<TableBlock['shading']> = [];
    const placed: NonNullable<TableBlock['pictures']> = [];
    tableDepth += 1;
    for (const { cell, ...area } of grid.cells) {
      const at: CellPlace = { row: area.row, column: columnOf(area.column, area.columns) };
      const before = inCells.length;
      cellStart = rows.length;
      for (const child of cell.childNodes) walk(child, {}, styleOf(cell, {}, source), undefined, false, depth + 1);
      flush();
      for (const { picture, align: side, below } of inCells.splice(before)) {
        placed.push({ ...at, src: '', width: 0, ratio: 1, ...(side !== align[at.column] ? { align: side } : {}), ...(below ? { below: true as const } : {}) });
        own.push(picture);
      }
      block = withCellText(block, at, cellFrom(rows.splice(cellStart), align[at.column], header && at.row === 0));
      if (area.rows * area.columns > 1) merges.push({ ...at, rows: area.rows, columns: area.columns });
      const color = cell.style.backgroundColor && pastedHighlight(cell.style.backgroundColor) !== null ? hexColor(cell.style.backgroundColor) : undefined;
      if (color) shading.push({ ...at, color });
    }
    tableDepth -= 1;
    const inOrder = (a: CellPlace, b: CellPlace) => a.row - b.row || a.column - b.column;
    block = { ...block, ...(merges.length ? { merges: merges.sort(inOrder) } : {}), ...(shading.length ? { shading: shading.sort(inOrder) } : {}), ...(placed.length ? { pictures: placed } : {}) };
    tables.push({ start, rows: grid.rows.length, block, pictures: own });
    for (const cells of block.rows) rows.push({ text: cells.join('\t'), layout: {}, runs: [] });
    afterTable();
    return true;
  }

  function walk(node: Node, layout: CellParagraphLayout, style: TextStyle, list: List | undefined, preserve: boolean, depth: number) {
    if (depth > 100) { lost.depth = true; return; }
    if (node.nodeType === Node.TEXT_NODE) { add(node.textContent ?? '', layout, style, preserve); return; }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    const tag = el.localName;
    if (SKIPPED.test(tag) || el.hidden || el.getAttribute('aria-hidden') === 'true') return;
    if (OBJECTS.test(tag)) {
      const found = readable.get(el);
      if (found) placePicture(found, layout); else lost.objects = true;
      return;
    }
    const css = el.getAttribute('style') ?? '';
    if (!el.style || el.style.display === 'none' || el.style.visibility === 'hidden' || /mso-hide\s*:\s*all/i.test(css)) return;
    if (tag === 'table') {
      if (readTable(el as HTMLTableElement, depth)) return;
      lost.table = true;
    }
    if (/mso-list\s*:\s*ignore/i.test(css)) { line(layout).marker = el.textContent?.trim(); return; }
    if (tag === 'br') { add('\n', layout, style, true); space = false; return; }
    if ((tag === 'td' || tag === 'th') && el.previousElementSibling && current) add('\t', layout, {}, true);
    if (tag === 'o:p' && !el.textContent?.trim()) return;
    if ((el.style.color && pastedColor(el.style.color) === undefined) || (el.style.backgroundColor && pastedHighlight(el.style.backgroundColor) === undefined)) lost.simplified = true;

    const block = BLOCKS.test(tag);
    if (block) flush();
    const first = rows.length;
    const placed = pictures.length + inCells.length;
    const look = block ? layoutOf(el, layout, source.kind) : layout;
    const inline = styleOf(el, style, source);
    const kept = preserve || tag === 'pre' || el.style.whiteSpace.startsWith('pre') || /mso-spacerun\s*:\s*yes/i.test(css);
    let items = list;
    let marker: string | undefined;
    if (tag === 'ul' || tag === 'ol') {
      if (list) lost.simplified = true;
      const reversed = el.hasAttribute('reversed');
      const start = el.hasAttribute('start') ? (el as HTMLOListElement).start : reversed ? el.children.length : 1;
      items = { bullet: tag === 'ul', next: start, step: reversed ? -1 : 1 };
      if (tag === 'ol' && el.hasAttribute('type') && el.getAttribute('type') !== '1') lost.simplified = true;
    } else if (tag === 'li' && list) {
      if (el.hasAttribute('value')) list.next = (el as HTMLLIElement).value;
      marker = list.bullet ? '•' : `${list.next}.`;
      list.next += list.step;
    }
    if (tag === 'table') { tableDepth += 1; cellStart = rows.length; }
    for (const child of el.childNodes) walk(child, look, inline, items, kept, depth + 1);
    if (tag === 'table') { tableDepth -= 1; flush(); afterTable(); }
    if (!block) return;
    // An empty line, but not one that held a picture alone.
    if (first === rows.length && placed === pictures.length + inCells.length && /^(?:p|li|h[1-6])$/.test(tag)) line(look);
    const own = rows[first];
    if (own && marker) own.marker = marker;
    if (own && /mso-list\s*:\s*l\d+/i.test(css)) own.wordList = true;
    if (own?.text === '\n' && el.children.length === 1 && (el.firstElementChild?.localName === 'br' || el.firstElementChild?.innerHTML === '<br>')) { own.text = ''; own.runs = []; }
    flush();
  }
  for (const node of template.content.childNodes) walk(node, {}, {}, undefined, false, 0);
  if (lost.depth || rows.length > target.paragraphs) return wordsAlone('textOnly');

  // Some browsers strip the list numbers Word writes apart. Found again in the
  // plain words, and only before a list line's own: never guessed from « 1. ».
  const lines = plain.trimEnd().split('\n');
  for (const [index, item] of rows.entries()) {
    if (!item.wordList || item.marker) continue;
    const [there, body] = [lines[index]?.trim(), item.text.trim()];
    const marker = there && body && there.endsWith(body) ? there.slice(0, -body.length).trim() : '';
    if (marker && !/\s/.test(marker)) item.marker = marker;
    else if (!/^\s*\d+[.)]\s/.test(item.text)) lost.simplified = true;
  }

  const notices = (['table', 'objects', 'simplified'] as const).filter((name) => lost[name]);
  const mixed = pictures.length > 0 || tables.length > 0;
  const { fragment, readable: said } = textFrom(rows);
  if (!mixed) {
    if (!fragment.paragraphs.some((words) => words.trim())) return wordsAlone(...notices, ...(plain.trim() ? ['textOnly' as const] : []));
    // Words the HTML hides or leaves out: what the clipboard shows is right.
    const bare = (text: string) => text.replace(/[\s\u200e\u200f\u202a-\u202e]/gu, '');
    const [seen, shown] = [bare(said.join('')), bare(plain)];
    if (seen && shown.length > seen.length && shown.includes(seen)) return wordsAlone('textOnly');
    return { content: { blocks: [{ id: 'words', kind: 'text', ...fragment }], cut: { start: true, end: true } }, pictures: [], notices };
  }

  const blocks: Block[] = [];
  const waiting: ReadPaste['pictures'] = [];
  let from = 0;
  // The blank lines beside a table or a picture are left out: the blocks have room between them.
  const words = (to: number) => {
    const part = rows.slice(from, to);
    const start = part.findIndex((item) => item.text.trim());
    if (start >= 0) blocks.push({ id: `words${blocks.length}`, kind: 'text', ...textFrom(part.slice(start, part.findLastIndex((item) => item.text.trim()) + 1)).fragment });
  };
  const cuts = [...pictures, ...tables].sort((a, b) => a.start - b.start || Number('block' in a) - Number('block' in b));
  for (const cut of cuts) {
    words(cut.start);
    from = cut.start;
    if ('block' in cut) {
      blocks.push(cut.block);
      cut.pictures.forEach((picture, inCell) => waiting.push({ blockId: cut.block.id, inCell, picture }));
      from += cut.rows;
      continue;
    }
    const blockId = `picture${blocks.length}`;
    const { picture, align } = cut;
    blocks.push({ id: blockId, kind: 'image', src: '', width: 100, ratio: 1, align, ...(picture.crop ? { crop: picture.crop } : {}), ...(picture.beside ? { wrap: true as const } : {}) });
    waiting.push({ blockId, picture });
  }
  words(rows.length);
  return { content: { blocks }, pictures: waiting, notices };
}
