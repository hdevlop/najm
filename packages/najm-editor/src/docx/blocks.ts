import { HIGHLIGHT_CSS } from '../clipboard/look';
import { FONT } from '../document/check';
import { naturalWay } from '../document/direction';
import { HIGHLIGHTS, type Block, type CellFormat, type CellPicture, type Highlight, type ImageBlock, type TableBlock, type TextBlock, type TextRun, type TextStyle } from '../document/model';
import { clampRatio, shownShare, insetPicture, sizePicture, PICTURE_SIZE, type PictureRoom } from '../document/picture';
import { mirrorTable } from '../text/grid';
import type { TextFragment } from '../text/edit';
import type { DocxNoticeKind, Steps } from './common';
import { complexScript, isBold, isParagraph, worded, wordsOf, type Entry, type Paragraph, type PictureEntry, type Piece, type TableEntry } from './reader';
import { HEADER_SHADE, USUAL, given, halfPoints, stepped, type Styles } from './styles';

/** What was read of a Word file as the blocks of a document, in its sizes, directions and width. */

/** The font and the size most of the words are written in, for the document to be written in them. */
export type UsualLook = { font?: string; half: number };
const half = ({ text, props }: Piece) => (complexScript(text, props) ? props.sizeCs ?? props.size : props.size) ?? 20;
const fontOf = ({ text, props }: Piece) => { const name = complexScript(text, props) ? props.fontCs ?? props.font : props.font; return name && FONT.test(name) ? name : undefined; };

export function usualLook(entries: readonly Entry[], { defaults }: Styles, own: boolean): UsualLook {
  if (own) return { font: defaults.run.font, half: defaults.run.size ?? USUAL.pt * 2 };
  const count = (paragraphs: readonly Paragraph[]) => {
    const [fonts, sizes] = [new Map<string | undefined, number>(), new Map<number, number>()];
    for (const { pieces, layout } of paragraphs) {
      if (layout.title) continue;
      for (const piece of pieces) {
        const length = piece.text.trim().length;
        if (!length) continue;
        fonts.set(fontOf(piece), (fonts.get(fontOf(piece)) ?? 0) + length);
        sizes.set(half(piece), (sizes.get(half(piece)) ?? 0) + length);
      }
    }
    const most = <T>(counts: Map<T, number>) => Array.from(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    return { font: most(fonts), half: most(sizes) };
  };
  const texts = count(entries.filter(isParagraph));
  const cells = texts.half === undefined ? count(entries.flatMap((entry) => (entry.type === 'table' ? entry.cells.flat(2) : []))) : texts;
  return { font: cells.font, half: cells.half ?? defaults.run.size ?? USUAL.pt * 2 };
}

export interface Placed { usual: UsualLook; own: boolean; rightToLeft: boolean; math: boolean; room: PictureRoom; newId: () => string }
/** A picture ready for a document; null for one that cannot be put in it. */
export type Ready = { src: string; ratio: number; cropped?: boolean } | null;
/** How a picture is wanted: its width in millimetres, and what is cut from it for good in a cell. */
export type PictureUse = { picture: number; width: number; crop?: NonNullable<PictureEntry['crop']> };
/** A picture whose size Word does not say, in millimetres. */
const CELL_PICTURE_MM = 30;
const TEXT_PICTURE_SHARE = 0.5;
/** What a cell's two sides take of it, in millimetres. */
const CELL_SIDES = 4;

const HIGHLIGHT_OF = new Map(HIGHLIGHTS.map((name) => [HIGHLIGHT_CSS[name].slice(1), name]));
const dark = (color: string | undefined) => {
  if (!color) return false;
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16));
  return red * 0.299 + green * 0.587 + blue * 0.114 < 110;
};

export class BlockWriter {
  readonly notes: { kind: DocxNoticeKind; near: string; blockId?: string }[] = [];
  /** Each entry's block. */
  readonly placed = new Map<Entry, string>();
  /** The number of the list item written last: a list goes on from one text to the next, past a table or a picture. */
  private counted = 0;

  constructor(private readonly look: Placed) {}

  /** A run's look, where it is not the one its place gives. `bold`: its place makes it so. */
  private style(piece: Piece, usualHalf: number, bold: boolean, shade?: string): TextStyle {
    const { own, usual } = this.look;
    const { props } = piece;
    const complex = complexScript(piece.text, props);
    const size = half(piece);
    const named = props.named !== undefined && size === stepped(props.named, usualHalf) ? props.named : undefined;
    const font = fontOf(piece);
    const said = props.color && /^[0-9a-f]{6}$/u.test(props.color) ? props.color : undefined;
    // Black is the sheet's own ink, where the file does not mean more by it; on a dark cell Word writes in white.
    const color = said === '000000' && !own ? undefined : said ?? (!own && dark(shade) ? 'ffffff' : undefined);
    const highlight = HIGHLIGHTS.find((name) => name === props.highlight) ?? (props.highlight ? undefined : HIGHLIGHT_OF.get(`${props.shade}`));
    return given({
      bold: !bold && isBold(piece) ? true as const : undefined, italic: (complex ? props.italicCs : props.italic) ? true as const : undefined, underline: props.underline ? true as const : undefined,
      strike: props.strike ? true as const : undefined, script: props.script === 'superscript' ? 'super' as const : props.script === 'subscript' ? 'sub' as const : undefined,
      size: named, pt: named || Math.abs(size - usualHalf) < 1 ? undefined : Math.min(400, Math.max(1, Math.round(size) / 2)),
      font: font === (usual.font ?? font) ? undefined : font, color, highlight: highlight as Highlight | undefined,
    });
  }

  /** Paragraphs' words and formatting. `cell`: they are in a table's cell, its heading, over its colour. */
  private written(paragraphs: readonly Paragraph[], cell?: { heading: boolean; shade?: string; align: TableBlock['align'][number] }): TextFragment {
    const { own, rightToLeft, math, usual } = this.look;
    const sizes = halfPoints(usual.half / 2);
    const texts: string[] = [];
    const runs: TextRun[] = [];
    const layout: NonNullable<TextBlock['layout']> = [];
    let offset = 0;
    paragraphs.forEach((paragraph, index) => {
      const { marker, room } = paragraph;
      let { title, align, spacing, lineSpacing, direction, indent, indentStart, indentEnd, firstLine, tabs, pageBreak, keepNext, list } = paragraph.layout;
      let value = '';
      if (marker && !cell) {
        if ('bullet' in marker) list = 'bullet';
        // A list numbered « 1. », « 2. » one after another is numbered by the editor; any other label is written as Word shows it.
        else if (marker.plain && marker.value === this.counted + 1) list = 'number';
        else { value = `${marker.label} `; this.notes.push({ kind: 'numbering', near: value + wordsOf(paragraph) }); }
      }
      if (!cell) this.counted = list === 'number' ? this.counted + 1 : 0;
      const usualHalf = title ? Math.round((cell ? sizes.cell : sizes.text) * (sizes.title / sizes.text)) : cell ? sizes.cell : sizes.text;
      const push = (length: number, style: TextStyle) => {
        const start = offset + value.length;
        const last = runs.at(-1);
        if (!Object.keys(style).length) return;
        const same = last?.end === start && JSON.stringify({ ...last, start: 0, end: 0 }) === JSON.stringify({ start: 0, end: 0, ...style });
        if (same) last.end = start + length; else runs.push({ start, end: start + length, ...style });
      };
      for (const piece of paragraph.pieces) {
        push(piece.text.length, this.style(piece, usualHalf, Boolean(title || cell?.heading), cell?.shade));
        value += piece.text;
      }
      // Spaces left at a line's end show nothing.
      const text = own ? value : value.replace(/[ \u00a0]+$/u, '');
      const end = offset + text.length;
      while (runs.length && runs[runs.length - 1].end > end) { const last = runs.pop()!; if (last.start < end) { runs.push({ ...last, end }); break; } }

      // What its words alone would give is not said.
      const natural = naturalWay(text, math, rightToLeft);
      if (direction === natural) direction = undefined;
      if (cell && align === cell.align) align = undefined;
      else if (cell && !align && cell.align !== ((direction ?? natural) === 'rtl' ? 'right' : 'left')) align = (direction ?? natural) === 'rtl' ? 'right' : 'left';
      const beside = (at: number) => room.contextual && paragraphs[at]?.room.contextual && paragraphs[at].room.style === room.style;
      const [before, after] = [beside(index - 1) ? 0 : room.before, beside(index + 1) ? 0 : room.after].map((points) => Math.min(400, points) || undefined);
      const props = given({ title, align, spacing, lineSpacing, direction, list, indent, indentStart, indentEnd, firstLine, tabs, before, after, pageBreak, ...(cell ? {} : { keepNext }) });
      if (Object.keys(props).length) layout.push({ index: texts.length, ...props });
      texts.push(text);
      offset = end + 1;
    });
    return { paragraphs: texts.length ? texts : [''], ...(runs.length ? { runs } : {}), ...(layout.length ? { layout } : {}) };
  }

  text(paragraphs: readonly Paragraph[]): TextBlock {
    const id = this.look.newId();
    for (const paragraph of paragraphs) this.placed.set(paragraph, id);
    const from = this.notes.length;
    const block: TextBlock = { id, kind: 'text', ...this.written(paragraphs) };
    for (const note of this.notes.slice(from)) note.blockId = id;
    return block;
  }

  table(entry: TableEntry, ready: (use: PictureUse) => Ready): TableBlock {
    const { cells, align, header, widths, heights, merges, borders, shading, look: drawn, cellLooks, pictures = [] } = entry;
    const { newId, rightToLeft, room } = this.look;
    const id = newId();
    this.placed.set(entry, id);
    const shades = new Map(shading?.map((item) => [`${item.row}:${item.column}`, item.color]));
    const formats: CellFormat[] = [];
    const rows = cells.map((row, at) => row.map((paragraphs, column) => {
      if (!paragraphs.length) return '';
      const { paragraphs: lines, ...look } = this.written(paragraphs, { heading: header && at === 0, shade: shades.get(`${at}:${column}`), align: align[column] });
      if (look.runs || look.layout) formats.push({ row: at, column, ...look });
      return lines.join('\n');
    }));
    // The editor draws a heading row in that colour by itself.
    const colors = shading?.filter((item) => drawn || !(header && item.row === 0 && item.color === HEADER_SHADE)) ?? [];
    const joined = new Map(merges?.map((merge) => [`${merge.row}:${merge.column}`, merge]));
    const shown = pictures.flatMap(({ row, column, picture, width, ratio, crop, align: side, below }): CellPicture[] => {
      const span = joined.get(`${row}:${column}`)?.columns ?? 1;
      const wide = (widths ?? align.map(() => 100 / align.length)).slice(column, column + span).reduce((sum, share) => sum + share, 0) * room.textWidth / 100 - CELL_SIDES;
      const asked = Math.max(1, Math.min(width ?? CELL_PICTURE_MM, wide, room.textHeight * (ratio ?? 1)));
      const found = ready({ picture, width: asked, ...(crop ? { crop } : {}) });
      if (!found) return [];
      const whole = crop && !found.cropped;
      if (whole) this.notes.push({ kind: 'croppedPicture', near: rows[row][column].split('\n')[0], blockId: id });
      return [{ row, column, src: found.src, width: Math.round(asked * 10) / 10, ratio: clampRatio(whole ? found.ratio : ratio ?? found.ratio), ...(side ? { align: side } : {}), ...(below ? { below } : {}) }];
    });
    const table: TableBlock = {
      id, kind: 'table', rows, align, header, ...(entry.placement ? { placement: entry.placement } : {}), ...(widths ? { widths } : {}), ...(heights ? { heights } : {}), ...(merges ? { merges } : {}), ...(borders ? { borders } : {}), ...(drawn ? { look: drawn } : {}), ...(cellLooks ? { cellLooks } : {}), ...(formats.length ? { formats } : {}),
      ...(colors.length ? { shading: colors } : {}), ...(shown.length ? { pictures: shown } : {}),
    };
    return entry.rightToLeft === rightToLeft ? table : mirrorTable(table);
  }

  image(entry: PictureEntry, ready: (use: PictureUse) => Ready): ImageBlock | null {
    const { width, ratio, align, crop, wrap, near } = entry;
    const { room, newId } = this.look;
    const asked = width ?? room.textWidth * TEXT_PICTURE_SHARE;
    const found = ready({ picture: entry.picture, width: asked / shownShare(crop).across });
    if (!found) return null;
    const shown = shownShare(crop);
    const shape = { ratio: clampRatio(ratio ?? (found.ratio * shown.across) / shown.down), ...(crop ? { crop } : {}) };
    const share = (asked / room.textWidth) * 100;
    const beside = wrap && align !== 'center' && sizePicture(shape, share, room) <= PICTURE_SIZE.beside;
    // Too wide to leave the words room beside it.
    const id = newId();
    this.placed.set(entry, id);
    if (wrap && !beside) this.notes.push({ kind: 'floatingPicture', near, blockId: id });
    const placed = { ...shape, ...(beside ? { wrap: true as const } : {}) };
    if (entry.over && entry.inset) {
      const next = { id, kind: 'image' as const, src: found.src, width: sizePicture(shape, share, room), align, over: entry.over, ...(entry.border ? { border: entry.border } : {}), ...shape };
      return insetPicture(next, entry.inset, room);
    }
    return { id, kind: 'image', src: found.src, ...(entry.inset === undefined ? {} : { inset: entry.inset }), ...(entry.foot ? { foot: true as const } : {}), ...(entry.border ? { border: entry.border } : {}), width: sizePicture(placed, share, room), align, ...placed };
  }
}

/** The entries as blocks: paragraphs one after the other are one text. `ready` gives each picture. */
/** `kept`: the mark of the entries a control of the editor held, and the same of the blocks made of them; a text never runs across one's edge. */
export function* toBlocks(entries: readonly Entry[], writer: BlockWriter, ready: (use: PictureUse, near: string) => Ready, kept?: { of: ReadonlyMap<Entry, string>; blocks: Map<Block, string> }): Steps<Block[]> {
  const blocks: Block[] = [];
  let group: Paragraph[] = [];
  let mark: string | undefined;
  const marked = (block: Block) => { if (mark !== undefined) kept?.blocks.set(block, mark); return block; };
  const close = () => { if (group.length) blocks.push(marked(writer.text(group))); group = []; };
  let done = 0;
  for (const entry of entries) {
    yield done++ / entries.length;
    const now = kept?.of.get(entry);
    if (now !== mark) { close(); mark = now; }
    if (entry.type === 'paragraph') { group.push(entry); continue; }
    close();
    if (entry.type === 'table') {
      const near = entry.cells.flat(2).find(worded);
      blocks.push(marked(writer.table(entry, (use) => ready(use, near ? wordsOf(near) : ''))));
    } else {
      const block = writer.image(entry, (use) => ready(use, entry.near));
      if (block) blocks.push(marked(block));
    }
  }
  close();
  return blocks;
}
