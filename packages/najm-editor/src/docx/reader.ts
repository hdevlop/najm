import { LINE_HEIGHT, WORD_LINE, spacingOfHeight } from '../clipboard/look';
import { KEPT_TAG } from './extensions';
import { RTL_LETTER } from '../document/direction';
import type { DocumentLimits } from '../document/host';
import { INDENT_MOST_PT, MOST_TABS, indentFields, type ImageCrop, type ParagraphLayout, type PictureBorder, type TabStop, type TableBlock, type TableLine, type TableLook } from '../document/model';

const TAB_KIND: Readonly<Record<string, TabStop['kind']>> = { left: 'start', start: 'start', center: 'center', right: 'end', end: 'end', decimal: 'decimal', bar: 'bar' };
const TAB_LEADER: Readonly<Record<string, TabStop['leader']>> = { dot: 'dot', hyphen: 'hyphen', underscore: 'underscore', heavy: 'underscore', middleDot: 'middleDot' };
/**
 * Word's tab stops as the editor keeps them, in points by twentieths from
 * the line's start: « left » and « right » are a right-to-left paragraph's
 * start and end, as for its indents. A list's own (`num`) is its marker's,
 * not the paragraph's; past Word's reach or its count, none.
 */
function tabStops(tabs: readonly WordTab[] | undefined): TabStop[] | undefined {
  const stops = (tabs ?? []).flatMap((tab): TabStop[] => {
    const kind = TAB_KIND[tab.val];
    const at = tab.pos / 20;
    if (!kind || Math.abs(at) > INDENT_MOST_PT) return [];
    const leader = tab.leader ? TAB_LEADER[tab.leader] : undefined;
    return [{ at, kind, ...(leader ? { leader } : {}) }];
  }).slice(0, MOST_TABS);
  return stops.length ? stops : undefined;
}
import { EXPONENT, joinMath, scriptCharacters } from '../math/write';
import { yearsAsShown } from '../math/years';
import { TABLE_SIZE, normalWidths } from '../text/grid';
import { cellSides, describeLook, linesAt, type DrawnLook } from '../text/lines';
import { DocxError, excerpt, type DocxNoticeKind, type Steps } from './common';
import { besideOf, borderOf, drawnBoxes, floatSide, footOf, pictureRows, placeOf, styleLength, type DrawnBox, type Sheet, type Side } from './drawings';
import { shapePicture, type ThemeColors } from './shape';
import { cutLines, joinTables, layoutMerges, visualRows, type CellSegment, type InnerTable, type Layout, type LayoutCell, type OuterCell, type PlacedBox } from './layout';
import { equationRuns, equationText, symbolCharacter } from './math';
import { isQuarter, turnedSides, type Turn } from '../document/plain';
import {
  CELL_MM, EMU_MM, LINE_COLOR, OWN, cellMargins, drawnLine, lineOf, fillOf, formatNumber, given, mergedPara, mmOf, namedSize, outlined, paraProps, runProps, styleChain, type Lists, type NumberRef, type ParaProps, type RunProps, type Styles, type WordTab,
} from './styles';
import { NOTHING, all, amount, child, elements, find, onOff, ownText, val, type XmlNode } from './xml';

/**
 * The words, tables and pictures of a Word file, in reading order. What a
 * document cannot hold is noted where it stands, with what it becomes; nothing
 * is guessed: typed numbers, « Classe : » and « (2 pts) » are words.
 */

/** `clear`: a break that only sends what follows under a picture. `math`: an equation, kept apart from the words beside it where they would change it, `parts` its formatting. */
export type Piece = { text: string; props: RunProps; math?: true; clear?: true; parts?: { text: string; props: RunProps }[] };
export type Marker = { bullet: true } | { label: string; value: number; plain: boolean };
export type Paragraph = {
  type: 'paragraph'; pieces: Piece[]; layout: Pick<ParagraphLayout, 'title' | 'align' | 'spacing' | 'lineSpacing' | 'direction' | 'indent' | 'indentStart' | 'indentEnd' | 'firstLine' | 'tabs' | 'pageBreak' | 'keepNext' | 'list'>; marker?: Marker;
  /** Room before and after in points; none between two paragraphs of one `style` when it is `contextual`. */
  room: { before: number; after: number; contextual: boolean; style?: string };
};
/** One of the file's pictures, by number, its width in millimetres and its width over its height as shown, when known. */
type Shown = { picture: number; width: number | null; ratio: number | null; crop?: ImageCrop };
export type CellPictureItem = Shown & { row: number; column: number; align?: Side; below?: true };
export type TableEntry = Pick<TableBlock, 'align' | 'header' | 'placement' | 'widths' | 'heights' | 'merges' | 'borders' | 'shading' | 'look' | 'cellLooks'> & {
  type: 'table';
  /** The paragraphs of each cell. */
  cells: Paragraph[][][];
  /** Word lays its columns out from the right. */
  rightToLeft: boolean; pictures?: CellPictureItem[];
};
/** `float`: where the page shows it, when it floats over or between the words. */
export type PictureEntry = Shown & { type: 'picture'; inset?: { left: number; top: number }; over?: 'front' | 'behind'; align: Side; near: string; wrap?: true; float?: PlacedBox; border?: PictureBorder; /** At the foot of its page. */ foot?: true };
export type Entry = Paragraph | TableEntry | PictureEntry;
/** `column`: where Word's next column begins, until its section is read. */
type Read = Entry | { type: 'column' };
/** `at`: how many of its paragraph's pieces come before a picture in the line; a floating one has none. */
type PendingPicture = Shown & { at?: number; beside?: 'left' | 'right'; floating?: true; float?: PlacedBox; border?: PictureBorder; foot?: Side; /** Over the words of its paragraph, or behind them, in millimetres. */ over?: { layer: 'front' | 'behind'; x: number; y: number } };
/** Words a cell holds, with the pictures over or under them, and where they stand. */
type Cell = { lines: Paragraph[]; pictures: Omit<CellPictureItem, 'row' | 'column'>[]; align?: Side };
const NO_CELL: Cell = { lines: [], pictures: [] };
/** `gap`: the mark left for an empty one. */
type Box = DrawnBox & { gap?: Piece; note?: Note };
/** `entry`: what it is said of, once the file is read. */
export type Note = { kind: DocxNoticeKind; near: string; entry?: Entry };

/** Where the picture a drawing names is: one of the file's, by number, or why there is none. `turn`: how it is shown. */
export type PictureLookup = (id: string, turn?: Turn) => number | 'linkedPicture' | 'pictureFormat' | 'pictureSize' | 'picture';
/** What leaves a mark where it stood, for the person to write it again. */
export type GapKind = 'equation' | 'chart' | 'shapes' | 'object' | 'symbol';
export interface ReadingOptions {
  /** A shape Word draws, made a picture; none where they are not kept. */
  shape?: (drawn: () => Uint8Array) => number;
  colors?: ThemeColors;
  styles: Styles; lists: Lists; pictures: PictureLookup; sheet: Sheet;
  limits: Pick<DocumentLimits, 'tableRows' | 'tableColumns' | 'cellCharacters'>;
  mark: (kind: GapKind) => string;
  /** How many elements are left to read: a file made to be read without end is refused. */
  budget: { left: number };
}

/** A text in a frame longer than this is a page framed, not a framed text: its words are read as any others. */
const FRAME_LINES = 24;
/** In millimetres. A box this narrow marks a place on the page (a number in a star): it is no cell. */
const LABEL_BOX_MM = 14;
/** The least an empty box beside others is wide to write in: a smaller one is a mark like any other. */
const NUMBER_BOX_MM = 8;
/** The least an empty box is to be one to write in. */
const EMPTY_BOX_MM = { width: 40, height: 10 } as const;
/** The words longer than this beside a floating picture are a text, not a name to pair with it; the most a mark in a small box says. */
const PAIR_WORDS = 40;
const MARK_LENGTH = 20;

const PAGE_BREAK = '\f';
const COLUMN_BREAK = '\u000e';
const BREAKS = new Set([PAGE_BREAK, COLUMN_BREAK]);

const RTL_LETTERS = new RegExp(RTL_LETTER.source, 'gu');
const LATIN_LETTERS = /[A-Za-zÀ-ɏ]/gu;
/** Arabic is drawn with what Word says of complex scripts: its own bold, italic, size and font. */
export function complexScript(text: string, props: RunProps) {
  if (props.rtl) return true;
  const right = text.match(RTL_LETTERS)?.length ?? 0;
  return right > 0 && right >= (text.match(LATIN_LETTERS)?.length ?? 0);
}
export const isBold = ({ text, props }: Piece) => Boolean(complexScript(text, props) ? props.boldCs : props.bold);
export const wordsOf = (paragraph: Paragraph) => paragraph.pieces.map((piece) => piece.text).join('');
export const worded = (paragraph: Paragraph) => paragraph.pieces.some((piece) => piece.text.trim());
export const isParagraph = (entry: Read | undefined): entry is Paragraph => entry?.type === 'paragraph';
const NO_ROOM: Paragraph['room'] = { before: 0, after: 0, contextual: false };
const line = (pieces: Piece[], layout: Paragraph['layout'] = {}): Paragraph => ({ type: 'paragraph', pieces, layout, room: NO_ROOM });

/** An equation's piece as the pieces its formatting cuts it into; a space put before it goes with the first. */
const formatted = ({ parts, ...piece }: Piece): Piece[] => {
  if (!parts?.length) return [piece];
  const added = piece.text.slice(0, piece.text.length - parts.reduce((sum, part) => sum + part.text.length, 0));
  return parts.map((part, index) => ({ text: index ? part.text : added + part.text, props: part.props }));
};

/** Words Word raises or lowers, in the editor's mathematics: digits with their own characters, a calculation with « ^ ». A word's end (« 1er ») stays as it is. */
function scripted(text: string, raised: boolean) {
  if (!text.trim()) return text;
  const characters = scriptCharacters(text, raised);
  if (characters) return characters;
  if (!raised) return text;
  if (EXPONENT.test(text) && !/^[A-Za-z]$/u.test(text)) return `^${text}`;
  if (/^[\p{L}\s]+$/u.test(text)) return text;
  return /^[A-Za-z\d\s+\-−×*/=().,]+$/u.test(text) ? `^(${text.trim()})` : text;
}

/** Fonts whose letters draw pictures (ticks, boxes, arrows), not the letters kept; and Word's own signs kept for them. */
const PICTURE_FONT = /^(?:wingdings.*|webdings|marlett|zapf ?dingbats|mt extra|bookshelf symbol.*|ms outlook|segoe mdl2 assets)$/iu;
const SYMBOL_FONT = /^symbol$/iu;
const SIGN = /[\uF000-\uF0FF]/u;

/** Where a paragraph's words stand: the start of one written from the right is at the right. */
const sideOf = ({ align, direction }: Paragraph['layout']): Side => (align === 'center' || align === 'left' || align === 'right' ? align : direction === 'rtl' ? 'right' : 'left');
/** The way its words go when it does not say. */
const wayed = (paragraph: Paragraph): Paragraph['layout'] => (paragraph.layout.direction || !RTL_LETTER.test(/\p{L}/u.exec(wordsOf(paragraph))?.[0] ?? '') ? paragraph.layout : { ...paragraph.layout, direction: 'rtl' });
const cellSide = (paragraph: Paragraph) => sideOf(wayed(paragraph));
const inOrder = (a: { row: number; column: number }, b: { row: number; column: number }) => a.row - b.row || a.column - b.column;

/** A paragraph with a line on its four sides: Word draws one frame around those that follow one another. */
function framedParagraph(node: XmlNode) {
  const pPr = node.name === 'w:p' ? child(node, 'w:pPr') : undefined;
  const borders = child(pPr, 'w:pBdr');
  return Boolean(borders) && !child(pPr, 'w:sectPr') && ['w:top', 'w:left', 'w:bottom', 'w:right'].every((side) => { const edge = child(borders, side); return edge && drawnLine(edge); });
}

/** How many columns a section is written in. */
export function columnsOf(section: XmlNode | undefined) {
  const cols = child(section, 'w:cols');
  return Math.max(1, Number(cols?.attrs['w:num']) || 1, elements(cols).filter((item) => item.name === 'w:col').length);
}

/**
 * A cell's paragraphs as a document keeps them: one for each line (a soft
 * break ends one), the blank ones at its edges left out. A list counts from 1
 * in each cell; any other label is written as Word shows it. `own`: the
 * editor's own file keeps its blank lines, formatted for what will be written
 * there.
 */
function cellParagraphs(paragraphs: readonly Paragraph[], own = false): Paragraph[] {
  const lines: Paragraph[] = [];
  let counted = 0;
  for (const { pieces, layout, marker, room } of paragraphs) {
    const list = !marker ? undefined : 'bullet' in marker ? 'bullet' as const : marker.plain && marker.value === counted + 1 ? 'number' as const : undefined;
    counted = list === 'number' ? counted + 1 : 0;
    const written: Piece[] = marker && 'label' in marker && !list ? [{ text: `${marker.label} `, props: pieces[0]?.props ?? {} }, ...pieces] : pieces;
    let now: Paragraph = { ...line([], { ...layout, ...(list ? { list } : {}) }), room };
    lines.push(now);
    for (const piece of written) {
      piece.text.split('\n').forEach((text, index) => {
        if (index) { now = { ...line([], layout), room }; lines.push(now); }
        if (text) now.pieces.push({ ...piece, text });
      });
    }
  }
  const first = lines.findIndex(worded);
  if (own) return lines;
  return first < 0 ? [] : lines.slice(first, lines.findLastIndex(worded) + 1);
}

const cellTextOf = (cell: Cell) => cell.lines.map(wordsOf).join(' ').replace(/\s+/gu, ' ').trim();
const segmentsText = (segments: readonly CellSegment<Cell>[]): string => segments
  .map((segment) => ('content' in segment ? cellTextOf(segment.content) : segment.table.cells.map((cell) => cellTextOf(cell.content)).filter(Boolean).join(' | '))).filter(Boolean).join(' ');

/**
 * Words and pictures in the order a cell has them: pictures over its words,
 * the words, pictures under them. Cut where words follow the pictures under
 * the ones before; a cell that opens with a picture has each picture go with
 * the words after it, and those after its last words under these.
 */
function cellSegments(group: readonly (Paragraph | PictureEntry)[], own = false): Cell[] {
  const first = group.find((entry) => entry.type === 'picture' || worded(entry));
  if (!first) {
    const lines = own ? cellParagraphs(group.filter(isParagraph), own) : [];
    return lines.length ? [{ lines, align: cellSide(lines[0]), pictures: [] }] : [];
  }
  const last = group.findLastIndex((entry) => entry.type === 'paragraph' && worded(entry));
  type Part = { over: PictureEntry[]; lines: Paragraph[]; under: PictureEntry[] };
  const parts: Part[] = [{ over: [], lines: [], under: [] }];
  group.forEach((entry, index) => {
    let part = parts[parts.length - 1];
    const said = part.lines.some(worded);
    const next = entry.type === 'picture' ? first.type === 'picture' && said && index < last : part.under.length > 0 && worded(entry);
    if (next) parts.push(part = { over: [], lines: [], under: [] });
    if (entry.type === 'paragraph') part.lines.push(entry);
    else (said && !next ? part.under : part.over).push(entry);
  });
  return parts.map(({ over, lines, under }) => {
    const kept = cellParagraphs(lines, own);
    const words = kept.find(worded);
    const shown = ({ picture, width, ratio, crop, align }: PictureEntry) => ({ picture, width, ratio, align, ...(crop ? { crop } : {}) });
    return { lines: kept, align: words ? cellSide(words) : over[0]?.align, pictures: [...over.map(shown), ...under.map((item) => ({ ...shown(item), below: true as const }))] };
  });
}

/** Where a cell's words stand in its height. */
const uprightOf = (tcPr: XmlNode | undefined) => ({ center: 'middle', both: 'middle', bottom: 'bottom' } as const)[val(child(tcPr, 'w:vAlign')) ?? ''] ?? 'top';

/** The entry a table inside a cell was read as, for when it cannot be joined to the one around it. */
const entryOf = new WeakMap<InnerTable<Cell>, TableEntry>();
/** A table read inside a cell, as a layout of its cells: each once, a merged one whole. `turned` says it runs from the right until the table around it is known. */
function innerTable(entry: TableEntry): InnerTable<Cell> {
  const { merges = [], shading = [], pictures = [], align } = entry;
  const key = (row: number, column: number) => row * align.length + column;
  const covered = new Set(merges.flatMap((merge) => Array.from({ length: merge.rows * merge.columns }, (_, index) => key(merge.row + Math.floor(index / merge.columns), merge.column + (index % merge.columns))).slice(1)));
  const merged = new Map(merges.map((merge) => [key(merge.row, merge.column), merge]));
  const fills = new Map(shading.map((item) => [key(item.row, item.column), item.color]));
  const uprights = new Map(entry.cellLooks?.map((item) => [key(item.row, item.column), item.vertical]));
  const cells = entry.cells.flatMap((row, at) => row.flatMap((lines, column) => {
    if (covered.has(key(at, column))) return [];
    const merge = merged.get(key(at, column));
    const fill = fills.get(key(at, column));
    const own = pictures.filter((item) => item.row === at && item.column === column).map(({ row: _row, column: _column, ...picture }) => ({ align: align[column], ...picture }));
    const words = lines.find(worded);
    const content: Cell = { lines, pictures: own, align: words ? cellSide(words) : own[0]?.align };
    return [{ row: at, column, rows: merge?.rows ?? 1, columns: merge?.columns ?? 1, content, ...(fill ? { fill } : {}),
      lines: cellSides({ ...entry, rows: entry.cells }, { row: at, column }), vertical: uprights.get(key(at, column)) ?? entry.look?.vertical ?? 'top' }];
  }));
  const table: InnerTable<Cell> = {
    cells, rows: entry.cells.length, widths: entry.widths ?? align.map(() => 100 / align.length), heights: entry.heights ?? entry.cells.map(() => null),
    ...(entry.borders ? { borders: entry.borders } : {}), turned: entry.rightToLeft,
  };
  entryOf.set(table, entry);
  return table;
}

const pictureEntry = ({ below: _below, align, ...picture }: Cell['pictures'][number], near: string): PictureEntry => ({ type: 'picture', ...picture, align: align ?? 'center', near });
const tallOf = (mm: number) => (mm >= TABLE_SIZE.rowMin ? Math.min(TABLE_SIZE.rowMax, Math.round(mm * 2) / 2) : null);
/** A row's least height as a document's, in millimetres; none under the least one it sets. */
const rowHeight = (trPr: XmlNode | undefined) => tallOf(mmOf(amount(val(child(trPr, 'w:trHeight')), 0) ?? 0));
/** As many columns as a table of Word's has. */
const MOST_COLUMNS = 64;

type Placing = { rightToLeft: boolean; header: boolean; near: string; whole?: boolean };

export class DocumentReader {
  entries: Read[] = [];
  readonly notes: Note[] = [];
  private counters = new Map<string, number[]>();
  /** « At least » said once a file. */
  private atLeast = false;
  private current: Paragraph | null = null;
  /** Text boxes and pictures met in the paragraph being read: they follow it. */
  private boxes: Box[] = [];
  private pending: PendingPicture[] = [];
  /** The shapes drawn in the file that take the room they stand in, by their picture. */
  private readonly shapes = new Set<number>();
  /** The fields it stands in; `shown`: their result, and not what Word makes it from. */
  private fields: { shown: boolean }[] = [];
  /** An equation on its own line was read in the paragraph: where Word places it. */
  private displayMath: Side | null = null;
  /** A page break read: what comes next begins a page. */
  private breakNext = false;
  private readonly floats = new Map<Entry, number>();
  private readonly marks = new Map<Paragraph, { text: string; x: number }[]>();
  private readonly pinned = new Set<PendingPicture>();
  /** The pictures Word keeps at the foot of their page, and at which side. */
  private readonly feet = new Map<Entry, Side>();
  private readonly explicitHeaders = new Set<TableEntry>();
  /** Notes met in the paragraph being read: they are placed by its words once it is read. */
  private open: Note[] = [];
  /** The sections, in order; how many are read, and where the one being read begins. */
  private sections: XmlNode[] = [];
  readonly sectionWords: string[] = [];
  /** What stood in a control the editor marked as a block of the application: the innermost one, as the mark's name after how many came before. */
  readonly kept = new Map<Entry, string>();
  private controls = 0;
  private sectionStart = 0;

  /** `table`: what the style of the table around it says of its words; with it, what is read is a cell. */
  constructor(private readonly options: ReadingOptions, private readonly table: { para: ParaProps; run: RunProps } | null = null) {}

  /** The file was written by the editor. */
  private get own() { return this.options.styles.byId.has(OWN.document); }

  private spend() { if (--this.options.budget.left < 0) throw new DocxError('tooLarge'); }

  /** The words of the last paragraph read. */
  private near() {
    const paragraph = this.entries.findLast((entry): entry is Paragraph => isParagraph(entry) && worded(entry));
    return excerpt(paragraph ? wordsOf(paragraph) : '');
  }

  private note(kind: DocxNoticeKind, near?: string, entry?: Entry): Note {
    const note: Note = { kind, near: near ?? '', ...(entry ? { entry } : {}) };
    if (near === undefined && this.current) this.open.push(note);
    else if (near === undefined) note.near = this.near();
    this.notes.push(note);
    return note;
  }

  /** The whole file, its sections in order; what it yields is how far it is. */
  *read(body: XmlNode, sections: XmlNode[]): Steps<void> {
    this.sections = sections;
    const items = elements(body);
    for (let index = 0; index < items.length;) {
      index = this.next(items, index);
      yield index / items.length;
    }
    this.endSection(sections.at(-1) ?? body);
    this.pairFloats();
    if (!this.own) this.arrangeAnchors();
    this.settleFeet();
    // Word ends a file with a paragraph: after a table it is nothing the person wrote.
    const last = this.entries.at(-1);
    if (!this.own && isParagraph(last) && !worded(last) && !last.layout.pageBreak && this.entries.at(-2)?.type === 'table') this.entries.pop();
  }

  /**
   * A picture Word keeps at the foot of its page stands there when nothing is
   * written after it on that page, its own paragraph apart: it goes after
   * those words, and the blank lines under it go. Any other stays in its place.
   */
  private settleFeet() {
    for (const [entry, side] of this.feet) {
      const at = this.entries.indexOf(entry);
      if (at < 0 || entry.type !== 'picture') continue;
      if (this.own) { Object.assign(entry, { align: side, foot: true }); continue; }
      const next = this.entries.findIndex((item, index) => index > at && isParagraph(item) && Boolean(item.layout.pageBreak));
      const after = this.entries.slice(at + 1, next < 0 ? undefined : next);
      // The words beside it are its own paragraph's.
      const words = entry.wrap && after[0]?.type === 'paragraph' ? after.slice(0, 1).filter((item) => isParagraph(item) && worded(item)) : [];
      if (after.slice(words.length).some((item) => !isParagraph(item) || worded(item) || item.marker)) continue;
      delete entry.wrap;
      delete entry.inset;
      Object.assign(entry, { align: side, foot: true });
      this.entries.splice(at, after.length + 1, ...words, entry);
    }
  }

  /** A floating object occupies the blank space at its anchor. Once it is in
   * the flow, count that space only once. Never consume text, lists or breaks. */
  private arrangeAnchors() {
    const blank = (entry: Read | undefined): entry is Paragraph =>
      isParagraph(entry) && !worded(entry) && !entry.marker && !entry.layout.pageBreak;
    const entries = this.entries;
    // The last margin-anchored illustration often stands over the final blank lines.
    // Keep at least one spacer and only reclaim the portion occupied by that picture.
    const last = entries.at(-1);
    if (last?.type === 'picture' && last.wrap && last.width && last.ratio && this.floats.has(last)) {
      let room = last.width / last.ratio * 72 / 25.4;
      let at = entries.length - 2;
      while (at > 0 && blank(entries[at]) && blank(entries[at - 1])) {
        const p = entries[at] as Paragraph;
        room -= p.room.after + p.room.before + (p.layout.lineSpacing && 'pt' in p.layout.lineSpacing ? p.layout.lineSpacing.pt : 14);
        if (room < 0) break;
        entries.splice(at--, 1);
      }
    }
    for (let i = entries.length - 1; i >= 0; i--) {
      const entry = entries[i];
      if (entry.type === 'column') continue;
      const height = this.floats.get(entry);
      if (height && (entry.type !== 'table' || entry.cells.length > 1)) {
        let count = 0;
        let room = height * 72 / 25.4;
        while (blank(entries[i + 1 + count]) && room > 0) {
          const p = entries[i + 1 + count] as Paragraph;
          const size = p.layout.lineSpacing;
          room -= p.room.after + p.room.before + (size && 'pt' in size ? size.pt : 14);
          count++;
        }
        if (count) entries.splice(i + 1, count);
        else if (entry.type === 'picture' && entry.inset) entry.inset.top = 0;
      }
      // A separate answer key anchored over the first columns of an indented grid.
      if (entry.type === 'table' && entry.placement && height && entry.cells.length === 1 && blank(entries[i + 1])) {
        const grid = entries[i + 2];
        if (grid?.type === 'table' && grid.placement && grid.align.length > entry.align.length &&
            Math.abs(grid.placement.left - entry.placement.left) < 3 &&
            entry.align.every((_, column) => Math.abs((grid.widths?.[column] ?? 100 / grid.align.length) * grid.placement!.width -
              (entry.widths?.[column] ?? 100 / entry.align.length) * entry.placement!.width) < 100)) {
          // The labels above this grid are its heading. Its first bold answer is a body row.
          if (!this.explicitHeaders.has(grid)) grid.header = false;
          entry.placement.left = grid.placement.left;
          entry.placement.width = grid.placement.width * (grid.widths?.slice(0, entry.align.length).reduce((a, b) => a + b, 0) ?? 100 * entry.align.length / grid.align.length) / 100;
          entries.splice(i + 1, 1);
        }
      }
      if (!isParagraph(entry)) continue;
      const labels = this.marks.get(entry);
      const next = entries[i + 1];
      if (!labels || !isParagraph(next) || next.layout.pageBreak) continue;
      // Small numbered stars sit on the answer blanks. Keep their numbers
      // as editable red text only when each one has an unambiguous blank.
      const text = wordsOf(next);
      const rtl = next.layout.direction === 'rtl' || /[\u0600-\u06ff]/u.test(text);
      const blanks: number[] = [];
      let offset = 0;
      for (const piece of next.pieces) {
        for (const match of piece.text.matchAll(/\.{4,}/gu)) blanks.push((offset + match.index + match[0].length / 2) / text.length);
        offset += piece.text.length;
      }
      if (blanks.length < labels.length || next.pieces.some(piece => piece.math) || blanks.length > 100) continue;
      const numbered = new Map<number, string>();
      for (const label of labels) {
        const target = rtl ? 1 - label.x : label.x;
        const best = blanks.reduce((closest, x, index) => Math.abs(x - target) < Math.abs(blanks[closest] - target) ? index : closest, 0);
        if (Math.abs(blanks[best] - target) < .18) numbered.set(best, label.text);
      }
      if (numbered.size !== labels.length) continue;
      let at = 0;
      next.pieces = next.pieces.flatMap(piece => piece.text.split(/(\.{4,})/gu).flatMap((text, index) => {
        if (!(index % 2)) return text ? [{ ...piece, text }] : [];
        const number = numbered.get(at++);
        if (!number) return [{ ...piece, text }];
        const mid = Math.ceil(text.length / 2);
        return [{ ...piece, text: text.slice(0, mid) }, { text: number, props: { bold: true, color: 'ff0000', size: 18 } }, { ...piece, text: text.slice(mid) }];
      }));
      entries.splice(i, 1);
    }
  }

  private body(node: XmlNode) {
    const items = elements(node);
    for (let index = 0; index < items.length;) index = this.next(items, index);
  }

  /** The one at `index`, or the framed paragraphs from there, as one; where what follows begins. */
  private next(items: readonly XmlNode[], index: number): number {
    let end = index;
    if (!this.table) while (items[end] && framedParagraph(items[end])) end++;
    if (end === index) { this.block(items[index]); return index + 1; }
    const inside = items.slice(index, end);
    if (paraProps(child(inside[0], 'w:pPr')).pageBreakBefore) this.breakNext = true;
    const fill = fillOf(child(child(inside[0], 'w:pPr'), 'w:shd'));
    if (!this.framed({ name: 'w:tc', attrs: {}, children: inside }, { fill })) {
      for (const item of inside) this.block(item);
      this.note('tableFrame');
    }
    return end;
  }

  private block(node: XmlNode) {
    this.spend();
    switch (node.name) {
      case 'w:p': this.paragraph(node); break;
      case 'w:tbl': this.tableOf(node); break;
      case 'w:sdt': {
        const tag = child(child(node, 'w:sdtPr'), 'w:tag')?.attrs['w:val'];
        const start = this.entries.length;
        this.body(child(node, 'w:sdtContent') ?? NOTHING);
        const mark = tag?.startsWith(KEPT_TAG) ? `${this.controls++}:${tag.slice(KEPT_TAG.length)}` : null;
        if (mark) for (const entry of this.entries.slice(start)) if (entry.type !== 'column' && !this.kept.has(entry)) this.kept.set(entry, mark);
        break;
      }
      case 'w:customXml': case 'w:ins': case 'w:moveTo': case 'w:smartTag': this.body(node); break;
      case 'mc:AlternateContent': this.body(child(node, 'mc:Choice') ?? child(node, 'mc:Fallback') ?? NOTHING); break;
      case 'm:oMathPara': this.paragraph({ name: 'w:p', attrs: {}, children: [node] }); break;
      case 'w:altChunk': this.note('object'); break;
    }
  }

  // ---- Tables ---------------------------------------------------------------

  /** The lines a table draws, its own or its style's, the nearest winning; undefined: every one, or not said. */
  /** What a table, or its style, says of its lines and of its cells' room. */
  private saidOf(tblPr: XmlNode | undefined, part: 'borders' | 'margins') {
    const chain = styleChain(this.options.styles, val(child(tblPr, 'w:tblStyle')));
    return [...chain.map((style) => style[part]), child(tblPr, part === 'borders' ? 'w:tblBorders' : 'w:tblCellMar')];
  }

  /** The line at each side of a cell: its own, said or refused, else its table's. `last`: the lowest of those joined under it. */
  private sidesOf({ row, column, rows, columns }: Omit<LayoutCell<Cell>, 'content'>, { tall, wide, said, first, last }: { tall: number; wide: number; said: (XmlNode | undefined)[]; first?: XmlNode; last?: XmlNode }) {
    /** Its own word for a side, else its table's: the one around it, or the one between its cells. */
    const of = (tcPr: XmlNode | undefined, names: string[], inside?: string) => {
      const around = said.map((node) => elements(node).find((item) => (inside ? item.name === inside : names.includes(item.name)))).findLast((item) => item !== undefined);
      return lineOf(elements(child(tcPr, 'w:tcBorders')).find((item) => names.includes(item.name)) ?? around);
    };
    return {
      top: of(first, ['w:top'], row ? 'w:insideH' : undefined), bottom: of(last, ['w:bottom'], row + rows < tall ? 'w:insideH' : undefined),
      start: of(first, ['w:left', 'w:start'], column ? 'w:insideV' : undefined), end: of(first, ['w:right', 'w:end'], column + columns < wide ? 'w:insideV' : undefined),
    };
  }

  private borders(tblPr: XmlNode | undefined): TableBlock['borders'] {
    const said = [...styleChain(this.options.styles, val(child(tblPr, 'w:tblStyle'))).map((style) => style.borders), child(tblPr, 'w:tblBorders')].filter((node) => node !== undefined);
    // A table that says nothing of its lines has none.
    if (!said.length) return 'none';
    const drawn = (...names: string[]) => {
      const edge = said.map((node) => elements(node).find((item) => names.includes(item.name))).findLast((item) => item !== undefined);
      return edge !== undefined && drawnLine(edge);
    };
    const [left, right] = [drawn('w:left', 'w:start'), drawn('w:right', 'w:end')];
    if (drawn('w:insideV')) return undefined;
    if (drawn('w:insideH')) return left && right ? undefined : 'rows';
    return drawn('w:top') || drawn('w:bottom') || left || right ? 'outside' : 'none';
  }

  private within(node: XmlNode, name: 'w:tr' | 'w:tc'): XmlNode[] {
    return elements(node).flatMap((item) => (item.name === name ? [item] : item.name === 'w:sdt' ? this.within(child(item, 'w:sdtContent') ?? NOTHING, name) : item.name === 'w:customXml' ? this.within(item, name) : []));
  }

  /** What a cell holds, from top to bottom: its words with their pictures, and the tables inside it. Kept apart from the file's until `take`. */
  private readCell(cell: XmlNode, table: ParaStyle = this.table ?? { para: {}, run: {} }) {
    const inner = new DocumentReader(this.options, table);
    // A list goes on counting from one cell to the next, and after the table.
    inner.counters = new Map(Array.from(this.counters, ([id, counts]) => [id, [...counts]]));
    inner.body(cell);
    const segments: CellSegment<Cell>[] = [];
    let group: (Paragraph | PictureEntry)[] = [];
    const close = () => { segments.push(...cellSegments(group, this.own).map((content) => ({ content }))); group = []; };
    for (const entry of inner.entries) {
      if (entry.type === 'table') { close(); segments.push({ table: innerTable(entry) }); }
      else if (entry.type !== 'column') group.push(entry);
    }
    close();
    return { segments, entries: inner.entries, take: () => { this.notes.push(...inner.notes); this.counters = inner.counters; } };
  }

  /** Preserve the physical grid where Word supplied dimensions. Floating tables
   * use offsets from the page or the column, ordinary ones use indentation. */
  private positionTable(entry: TableEntry, node: XmlNode, props: XmlNode | undefined) {
    const { sheet } = this.options;
    const position = child(props, 'w:tblpPr');
    const margins = child(props, 'w:tblCellMar');
    const indent = child(props, 'w:tblInd');
    if (!position && !margins && !indent) return;
    const grid = elements(child(node, 'w:tblGrid')).filter(item => item.name === 'w:gridCol').map(item => mmOf(Number(item.attrs['w:w'])));
    if (!grid.length || !grid.every(width => width > 0 && Number.isFinite(width))) return;
    const percent = (mm: number) => Math.round(mm / sheet.width * 1000) / 10;
    const total = grid.reduce((sum, width) => sum + width, 0);
    const width = Math.min(100, Math.max(1, percent(total)));
    const offset = mmOf(Number(position?.attrs['w:tblpX'] ?? indent?.attrs['w:w']) || 0) - (position?.attrs['w:horzAnchor'] === 'page' ? sheet.left : 0);
    const side = position?.attrs['w:tblpXSpec'] ?? val(child(props, 'w:jc'));
    const left = side === 'center' ? (100 - width) / 2 : side === 'right' ? 100 - width : Math.min(100 - width, Math.max(0, percent(offset)));
    const padding = mmOf(Number(child(margins, 'w:top')?.attrs['w:w']) || 0);
    const color = child(child(props, 'w:tblBorders'), 'w:top')?.attrs['w:color']?.toLowerCase() ?? '';
    if (position) this.floats.set(entry, entry.heights?.reduce<number>((total, h) => total + (h ?? 6), 0) ?? 6);
    entry.placement = { left, width, padding: Math.min(10, Math.max(0, padding)),
      ...(/^[a-f0-9]{6}$/u.test(color) ? { color } : {}) };

    // A pair of logos flanking a centred title. Give the anchored logo its own column.
    const right = entry.pictures?.find(p => p.column === 1 && p.align === 'right' && !p.below);
    if (this.options.limits.tableColumns >= 3 && grid.length === 2 && entry.cells.length === 1 && entry.align.length === 2 && entry.align[1] === 'center' && !entry.merges &&
        entry.borders === 'none' && entry.pictures?.length === 2 && entry.pictures.some(p => p.column === 0) &&
        entry.cells[0][1].some(worded) && right && grid[0] < total * .34) {
      const share = 100 * grid[0] / total;
      entry.widths = normalWidths([share, 100 - 2 * share, share]);
      entry.align.push('right');
      entry.cells[0].push([]);
      right.column = 2;
    }
  }

  private tableOf(node: XmlNode) {
    const noted = this.notes.length;
    // A row deleted in a tracked change is gone, as its words are.
    const every = this.within(node, 'w:tr');
    const rows = every.filter((row) => !child(child(row, 'w:trPr'), 'w:del'));
    if (!rows.length) return;
    this.breakHere();
    const tblPr = child(node, 'w:tblPr');
    const chain = styleChain(this.options.styles, val(child(tblPr, 'w:tblStyle')));
    const style: ParaStyle = { para: mergedPara(...chain.map((item) => item.para)), run: Object.assign({}, ...chain.map((item) => item.run)) };
    const firstCells = this.within(rows[0], 'w:tc');
    if (!this.own && rows.length === 1 && firstCells.length === 1) { this.frame(firstCells[0], rows[0], tblPr, style); return; }
    if (rows.length < every.length) this.note('tracked', '');
    if (chain.some((item) => item.banded)) this.note('tableStyle', '');

    const cells: OuterCell<Cell>[] = [];
    const heights: (number | null)[] = [];
    /** The last cell read that begins at a column and covers so many. */
    const above = new Map<string, OuterCell<Cell>>();
    const ends = new Map<OuterCell<Cell>, { first?: XmlNode; last?: XmlNode }>();
    let header = false;
    let width = 0;
    rows.forEach((row, index) => {
      const trPr = child(row, 'w:trPr');
      if (index === 0 && onOff(child(trPr, 'w:tblHeader'))) header = true;
      let column = amount(val(child(trPr, 'w:gridBefore')), 0, MOST_COLUMNS) ?? 0;
      heights.push(rowHeight(trPr));
      for (const tc of this.within(row, 'w:tc')) {
        if (column >= MOST_COLUMNS) break;
        const tcPr = child(tc, 'w:tcPr');
        const span = Math.max(1, Math.min(MOST_COLUMNS - column, Math.floor(Number(val(child(tcPr, 'w:gridSpan'))) || 1)));
        const vMerge = child(tcPr, 'w:vMerge');
        // A cell merged with the one above holds nothing of its own: the words stay in the first.
        const below = vMerge !== undefined && (val(vMerge) ?? 'continue') !== 'restart';
        const read = this.readCell(tc, style);
        read.take();
        const key = `${column}:${span}`;
        const over = below ? above.get(key) : undefined;
        if (over && over.row + over.rows === index) { over.rows += 1; ends.get(over)!.last = tcPr; }
        else {
          const fill = fillOf(child(tcPr, 'w:shd'));
          const cell: OuterCell<Cell> = { row: index, column, rows: 1, columns: span, segments: below ? [] : read.segments, ...(fill ? { fill } : {}), vertical: uprightOf(tcPr) };
          cells.push(cell);
          ends.set(cell, { first: tcPr, last: tcPr });
          above.set(key, cell);
        }
        column += span;
      }
      width = Math.max(width, Math.min(MOST_COLUMNS, column + (amount(val(child(trPr, 'w:gridAfter')), 0, MOST_COLUMNS) ?? 0)));
    });
    const near = excerpt(cells.filter((cell) => cell.row === 0).map((cell) => segmentsText(cell.segments)).filter(Boolean).join(' | '));
    if (!width) return;
    const own = this.notes.slice(noted);
    const added = this.entries.length;
    const said = this.saidOf(tblPr, 'borders');
    for (const cell of cells) cell.lines = this.sidesOf(cell, { tall: rows.length, wide: width, said, ...ends.get(cell) });
    this.put(node, { cells, heights, width, borders: this.borders(tblPr), padding: cellMargins(this.saidOf(tblPr, 'margins')) }, { rightToLeft: onOff(child(tblPr, 'w:bidiVisual')) === true, header, near });
    // What a cell left out with no words of its own beside it is placed by the table.
    const placed = this.entries[added];
    if (header && placed?.type === 'table') this.explicitHeaders.add(placed);
    if ((!this.own || child(tblPr, 'w:tblInd')) && !this.table && placed?.type === 'table' && this.entries.length === added + 1) this.positionTable(placed, node, tblPr);
    for (const note of own) {
      if (!note.near) note.near = near;
      if (placed && placed.type !== 'column') note.entry = placed;
    }
  }

  private put(node: XmlNode, { cells, heights, width, borders, padding }: { cells: OuterCell<Cell>[]; heights: (number | null)[]; width: number; borders: TableBlock['borders']; padding: Layout<Cell>['padding'] }, placing: Placing) {
    const { near, rightToLeft } = placing;
    const grid = elements(child(node, 'w:tblGrid')).filter((item) => item.name === 'w:gridCol').map((item) => Number(item.attrs['w:w']));
    const widths = grid.length === width && grid.every((value) => value > 0) ? grid : Array<number>(width).fill(1);
    const total = widths.reduce((sum, value) => sum + value, 0);
    const outer = { cells, rows: heights.length, widths: widths.map((value) => (value / total) * 100), heights, padding, ...(borders ? { borders } : {}) };
    if (cells.every((cell) => cell.segments.length <= 1 && !cell.segments.some((segment) => 'table' in segment))) {
      const layout = { ...outer, cells: cells.map(({ segments: [segment], ...cell }) => ({ ...cell, content: segment && 'content' in segment ? segment.content : NO_CELL })) };
      if (!this.place(layout, placing)) this.asLines(layout, near);
      return;
    }
    // Tables inside this one, or words between pictures: one table with a row or a column for each, or its contents one after the other.
    const inner = cells.flatMap((cell) => cell.segments.flatMap((segment) => ('table' in segment ? [segment.table] : [])));
    for (const table of inner) table.turned = table.turned !== rightToLeft;
    const joined = joinTables(outer, NO_CELL, this.options.limits);
    const added = this.entries.length;
    if (!joined || !this.place(joined, { ...placing, whole: true })) {
      for (const { segments } of cells) {
        for (const segment of segments) {
          if ('content' in segment) this.spread(segment.content);
          else this.entries.push(entryOf.get(segment.table)!);
        }
      }
      this.note('nestedApart', near, this.entryAt(added));
    } else if (inner.length) this.note('nestedTable', near, this.entryAt(added));
  }

  private entryAt(index: number): Entry | undefined { const entry = this.entries[index]; return entry?.type === 'column' ? undefined : entry; }

  /** A table of one cell: a frame around a text, kept with its words when a table holds them; else its words alone. */
  private frame(cell: XmlNode, row: XmlNode, tblPr: XmlNode | undefined, style: ParaStyle) {
    // Inside a cell it is only more of its words.
    if (this.table) { this.body(cell); return; }
    const tcPr = child(cell, 'w:tcPr');
    // A frame Word draws: by its own lines, or its table's. With none, the cell only holds the words together.
    const drawn = elements(child(tcPr, 'w:tcBorders')).some(drawnLine) || this.borders(tblPr) !== 'none';
    const fill = fillOf(child(tcPr, 'w:shd'));
    if ((drawn || fill) && this.framed(cell, { fill, height: rowHeight(child(row, 'w:trPr')), style, vertical: uprightOf(tcPr), padding: cellMargins(this.saidOf(tblPr, 'margins')),
      lines: this.sidesOf({ row: 0, column: 0, rows: 1, columns: 1 }, { tall: 1, wide: 1, said: this.saidOf(tblPr, 'borders'), first: tcPr, last: tcPr }) })) return;
    const start = this.entries.length;
    this.body(cell);
    const first = this.entries.slice(start).find((entry): entry is Paragraph => isParagraph(entry) && worded(entry));
    this.note('tableFrame', excerpt(first ? wordsOf(first) : ''), first);
  }

  /** A text in a frame as a table of one column; false, nothing read, when it is a whole page's or a cell cannot hold it. */
  private framed(cell: XmlNode, { fill, height = null, style, lines: sides, vertical, padding }: { fill?: string; height?: number | null; style?: ParaStyle } & Pick<LayoutCell<Cell>, 'lines' | 'vertical'> & Pick<Layout<Cell>, 'padding'>) {
    const read = this.readCell(cell, style);
    const { segments } = read;
    const text = segmentsText(segments);
    const lines = segments.reduce((sum, segment) => sum + ('content' in segment ? segment.content.lines.length : segment.table.rows), 0);
    // A picture alone is kept as large as it is, not as small as a cell's. An empty frame is one to write in, when it has a height.
    if (!text && (segments.length ? !segments.every((segment) => 'content' in segment && !segment.content.pictures.length) : height === null)) return false;
    if (lines > FRAME_LINES || read.entries.some((entry) => isParagraph(entry) && entry.layout.pageBreak)) return false;
    const outer = { cells: [{ row: 0, column: 0, rows: 1, columns: 1, segments, ...(fill ? { fill } : {}), lines: sides, vertical }], rows: 1, widths: [100], heights: [segments.length > 1 ? null : height], padding };
    const joined = joinTables<Cell>(outer, NO_CELL, this.options.limits);
    if (!joined) return false;
    this.breakHere();
    const added = this.entries.length;
    if (!this.place(joined, { rightToLeft: false, header: false, near: excerpt(text), whole: true })) return false;
    const entry = this.entryAt(added);
    const noted = this.notes.length;
    read.take();
    for (const note of this.notes.slice(noted)) Object.assign(note, { near: note.near || excerpt(text), entry });
    if (segments.some((segment) => 'table' in segment)) this.note('nestedTable', excerpt(text), entry);
    return true;
  }

  /** A layout put as a table. False, nothing put, when a document's cannot hold it. `whole`: its merges are not left out to make it fit. */
  private place(layout: Layout<Cell>, { rightToLeft, header: said, near, whole }: Placing): boolean {
    const { tableRows, tableColumns, cellCharacters: limit } = this.options.limits;
    let { cells, rows, heights, borders } = layout;
    const width = layout.widths.length;
    if (width > tableColumns) return false;
    const length = (lines: readonly Paragraph[]) => lines.reduce((sum, item) => sum + wordsOf(item).trimEnd().length + 1, -1);

    // A cell as wide as the table with more words than one holds goes on in rows under it.
    for (let next = 0; next < cells.length; next++) {
      const cell = cells[next];
      const { lines, pictures } = cell.content;
      if (cell.rows !== 1 || cell.columns !== width || length(lines) <= limit) continue;
      const pieces = cutLines(lines, (item) => wordsOf(item).trimEnd().length, limit);
      if (!pieces) return false;
      const at = cell.row;
      const added = pieces.length - 1;
      cells = cells.flatMap((item) => (item === cell ? pieces.map((piece, index) => ({
        ...item, row: at + index, ...(item.lines ? { lines: linesAt(item.lines, { top: index === 0, bottom: index === added }) } : {}), content: { ...item.content, lines: piece, pictures: pictures.filter((picture) => (picture.below ? index === added : index === 0)) },
      })) : [item.row > at ? { ...item, row: item.row + added } : item]));
      rows += added;
      next += added;
      heights = heights.toSpliced(at, 1, ...pieces.map(() => null));
      if ((borders ?? 'all') === 'all' && width === 1) borders = 'outside';
    }
    if (rows > tableRows || cells.some((cell) => length(cell.content.lines) > limit)) return false;

    const kept: Paragraph[][][] = Array.from({ length: rows }, () => Array.from({ length: width }, () => []));
    const taken = new Set<number>();
    let apart = true;
    for (const cell of cells) {
      for (let row = cell.row; row < cell.row + cell.rows; row++) {
        for (let column = cell.column; column < cell.column + cell.columns; column++) {
          const key = row * width + column;
          if (taken.has(key) || row >= rows || column >= width) apart = false;
          taken.add(key);
        }
      }
      if (kept[cell.row]?.[cell.column]) kept[cell.row][cell.column] = cell.content.lines;
    }
    const merges = apart ? layoutMerges({ cells }) : [];
    if (whole && !apart) return false;

    const firstRow = cells.filter((cell) => cell.row === 0);
    const bold = (lines: readonly Paragraph[]) => lines.filter(worded).every((item) => item.layout.title || item.pieces.every((piece) => !piece.text.trim() || isBold(piece)));
    // Not said to be a heading: bold words alone make it one, a picture among them does not.
    const headed = firstRow.filter((cell) => cell.content.lines.some(worded));
    const named = said || (!this.own && rows > 1 && headed.length > 0 && !firstRow.some((cell) => cell.content.pictures.length) && headed.every((cell) => bold(cell.content.lines)));
    // A heading joined down to the rows under it cannot repeat on each page: it is kept joined, as Word showed it.
    const header = named && !merges.some((merge) => merge.row === 0 && merge.rows > 1);
    const align = this.columnSides(cells, width, header);
    const normal = width > 1 && layout.widths.some((value) => Math.abs(value - 100 / width) > (this.own ? 0.06 : 1)) ? normalWidths(layout.widths) : undefined;
    const { outside, inside, vertical, cellLooks, ...lined } = cells.every((cell) => cell.lines) ? describeLook(cells, rows, width) : { borders } as DrawnLook;
    // Around one cell, « outside » and « all » are the same lines: the file says which it was.
    borders = lined.borders ?? (cells.length === 1 && borders === 'outside' ? borders : undefined);
    const look = this.lookOf({ outside, inside, vertical, padding: layout.padding });
    const shading = cells.flatMap(({ row, column, fill }) => (fill ? [{ row, column, color: fill }] : [])).sort(inOrder);
    const pictures = cells.flatMap(({ row, column, content }) => content.pictures.map(({ align: side, ...picture }): CellPictureItem => ({ row, column, ...picture, ...(side && side !== align[column] ? { align: side } : {}) }))).sort(inOrder);
    const entry: TableEntry = {
      // Columns a little off from equal are equal columns.
      type: 'table', cells: kept, align, header, rightToLeft, ...(normal ? { widths: normal } : {}), ...(heights.some((value) => value !== null) ? { heights } : {}),
      ...(merges.length ? { merges } : {}), ...(borders ? { borders } : {}), ...(look ? { look } : {}), ...(apart && cellLooks ? { cellLooks } : {}), ...(shading.length ? { shading } : {}), ...(pictures.length ? { pictures } : {}),
    };
    this.entries.push(entry);
    if (!apart) this.note('mergedCells', near, entry);
    return true;
  }

  /** How a table is drawn; the editor's own usual look, in its own file, is not said. */
  private lookOf({ outside, inside, vertical, padding }: TableLook): TableLook | undefined {
    const usual = (line: TableLine | undefined) => this.own && line?.width === 0.75 && line.color === LINE_COLOR;
    const look: TableLook = {
      ...(outside && !usual(outside) ? { outside } : {}), ...(inside && !usual(inside) ? { inside } : {}), ...(vertical ? { vertical } : {}),
      ...(padding && !(this.own && Object.values(padding).every((side) => Math.abs(side - CELL_MM) < 0.02)) ? { padding } : {}),
    };
    return Object.keys(look).length ? look : undefined;
  }

  /** Each column's alignment: the one most of its cells have, those with something in them first; the header row's when the others say nothing. */
  private columnSides(cells: Layout<Cell>['cells'], width: number, header: boolean): Side[] {
    const columns = Array.from({ length: width }, () => ({ full: new Map<Side, number>(), blank: new Map<Side, number>(), head: undefined as Side | undefined }));
    for (const { row, column, content: { align, lines, pictures } } of cells) {
      if (!align) continue;
      if (header && row === 0) { columns[column].head = align; continue; }
      const counts = pictures.length || lines.some(worded) ? columns[column].full : columns[column].blank;
      counts.set(align, (counts.get(align) ?? 0) + 1);
    }
    const most = (counts: Map<Side, number>) => Array.from(counts).sort((a, b) => b[1] - a[1])[0]?.[0];
    return columns.map(({ full, blank, head }) => most(full) ?? most(blank) ?? head ?? 'left');
  }

  /** Too wide or too wordy for a table: a row to a line, its cells apart by a tab, as Word copies one; its pictures after it. */
  private asLines({ cells, rows }: Layout<Cell>, near: string) {
    const added = this.entries.length;
    const byRow: Layout<Cell>['cells'][] = Array.from({ length: rows }, () => []);
    for (const cell of cells) byRow[cell.row]?.push(cell);
    for (const row of byRow) {
      const text = row.map((cell) => cell.content.lines.map((item) => wordsOf(item).trimEnd()).join(' ').replace(/\n/gu, ' ')).join('\t');
      if (text.trim()) this.entries.push(line([{ text, props: {} }]));
    }
    for (const cell of cells) for (const picture of cell.content.pictures) this.entries.push(pictureEntry(picture, near));
    this.note('tableAsText', near, this.entryAt(added));
  }

  /** What a cell held, on its own: its words, its pictures over or under them. */
  private spread({ lines, pictures }: Cell) {
    const near = excerpt(lines.map(wordsOf).join(' '));
    const shown = (below: boolean) => pictures.filter((picture) => Boolean(picture.below) === below).map((picture) => pictureEntry(picture, near));
    this.entries.push(...shown(false), ...lines, ...shown(true));
  }

  /** Words and pictures Word shows side by side, as a row; false when a table cannot hold it. */
  private row(cells: readonly Cell[], { widths, rightToLeft, borders, height = null }: { widths: readonly number[]; rightToLeft: boolean; borders?: 'none'; height?: number | null }) {
    const total = widths.reduce((sum, width) => sum + width, 0);
    return this.place({
      cells: cells.map((content, column) => ({ row: 0, column, rows: 1, columns: 1, content })), rows: 1,
      widths: widths.map((width) => (width / total) * 100), heights: [height], ...(borders ? { borders } : {}),
    }, { rightToLeft, header: false, near: excerpt(cells.map(cellTextOf).join(' ')), whole: true });
  }

  // ---- Paragraphs -----------------------------------------------------------

  /**
   * A paragraph's indents as Word says them, in twips, never rounded to a
   * step: its start and end on their sides in its direction (`w:left` and
   * `w:right` are a right-to-left paragraph's right and left), its first
   * line from its start. A list's start is from where its first level
   * stands, and its first line from where its level puts its marker.
   */
  private indents(para: ParaProps, direct: ParaProps, inherited: ParaProps) {
    const levels = para.num && para.num.id !== '0' ? this.options.lists.get(para.num.id) : undefined;
    const level = levels?.get(para.num!.level);
    const first = ({ firstLine = 0, hanging = 0 }: ParaProps) => firstLine - hanging;
    const [start, firstLine] = levels
      ? [(direct.left ?? level?.left ?? inherited.left ?? 0) - (levels.get(0)?.left ?? 720), direct.hanging === undefined ? 0 : first(direct) - (level?.first ?? first(inherited))]
      : [para.left ?? 0, first(para)];
    return indentFields({ start: start / 20, end: (para.right ?? 0) / 20, firstLine: firstLine / 20 });
  }

  /**
   * The paragraph's line height as Word says it, never rounded to one of the
   * editor's steps: a step where it is one (the editor's own files write
   * them), else Word's lines or points. None for the usual one.
   */
  private spacing(para: ParaProps, direct: ParaProps): Pick<Paragraph['layout'], 'spacing' | 'lineSpacing'> {
    const said = direct.line !== undefined || direct.exact !== undefined;
    if (this.own && !said) return {};
    if (para.exact !== undefined) {
      if (para.atLeast && !this.atLeast) { this.atLeast = true; this.note('lineAtLeast'); }
      return { lineSpacing: { pt: Math.min(400, Math.max(1, Math.round(para.exact * 20) / 20)) } };
    }
    // Word's single line, where the file says nothing.
    const height = para.line ?? WORD_LINE;
    // A table's cells are drawn at their own height, and the document's at its usual: what is that is not said.
    if (!said && Math.abs(height - (this.table ? 1.4 : LINE_HEIGHT.normal)) < 0.005) return {};
    return spacingOfHeight(height);
  }

  private paragraph(node: XmlNode) {
    const { styles, sheet } = this.options;
    const pPr = child(node, 'w:pPr');
    const direct = paraProps(pPr);
    const styleId = val(child(pPr, 'w:pStyle')) ?? styles.paragraphDefault;
    const chain = styleChain(styles, styleId);
    const inherited: ParaProps = mergedPara(styles.defaults.para, this.table?.para, ...chain.map((style) => style.para));
    const para: ParaProps = mergedPara(inherited, direct);
    const runBase: RunProps = Object.assign({}, styles.defaults.run, this.table?.run, ...chain.map((style) => style.run));
    const { own } = this;

    const layout: Paragraph['layout'] = {};
    if (chain.some((style) => style.title) || outlined(pPr)) layout.title = true;
    if (para.bidi) layout.direction = 'rtl';
    // In the editor's own file one that says nothing goes from the left; in others it is left to its words, for few say it.
    else if (para.bidi === false || own) layout.direction = 'ltr';
    // Word's « left » and « right » are the start and the end of a paragraph written from the right.
    const { jc } = para;
    if (jc === 'center') layout.align = 'center';
    else if (jc === 'both' || jc === 'distribute' || jc?.endsWith('Kashida')) layout.align = 'justify';
    else if (jc === 'right' || jc === 'end') layout.align = para.bidi ? 'left' : 'right';
    else if ((jc === 'left' || jc === 'start') && own) layout.align = para.bidi ? 'right' : 'left';
    Object.assign(layout, this.spacing(para, direct));
    Object.assign(layout, given(this.indents(para, direct, inherited)));
    const tabs = tabStops(para.tabs);
    if (tabs) layout.tabs = tabs;
    // In the editor's own file its title's style says it of every title.
    if (!this.table && (own ? direct : para).keepNext) layout.keepNext = true;
    const points = (twip: number | undefined) => Math.round((twip ?? 0) / 10) / 2;

    const paragraph: Paragraph = { type: 'paragraph', pieces: [], layout, room: { before: points(para.before), after: points(para.after), contextual: Boolean(para.contextual), style: styleId } };
    const hiddenMark = runProps(child(pPr, 'w:rPr'), styles.theme).hidden;
    this.current = paragraph;
    this.boxes = [];
    this.pending = [];
    this.open = [];
    this.fields = [];
    this.displayMath = null;
    this.inline(node, runBase);
    const section = this.table ? undefined : child(pPr, 'w:sectPr');
    const hasText = worded(paragraph);
    // An empty line the editor put between two tables.
    const over = this.pending.filter((item) => item.over);
    // Over the words, it is tied to its paragraph and takes no room: the blank lines it stands over stay, and a page break with them.
    const lay = (near: string) => {
      for (const { over: place, picture, width, ratio, crop, border } of over) {
        this.entries.push({ type: 'picture', picture, width, ratio, ...(crop ? { crop } : {}), ...(border ? { border } : {}), near, align: 'left', inset: { left: (place!.x / sheet.width) * 100, top: place!.y }, over: place!.layer });
      }
    };
    // Or the one that holds what stands over a table.
    if (own && styleId === OWN.gap && !hasText && this.pending.length === over.length && !this.boxes.length) { this.current = null; this.pending = []; lay(this.near()); return; }
    if (hasText && para.other && !framedParagraph(node)) this.note('formatting');
    const row = this.boxRows(paragraph, para.bidi === true);
    // An equation on its own line is centred, as Word shows it, where the paragraph sets no alignment of its own.
    if (this.displayMath === 'center' && !layout.align && jc === undefined) layout.align = 'center';
    // One picture has the paragraph's words beside it, and goes before them; any other comes after, and is said.
    const [beside, ...more] = this.pending.filter((item) => item.beside);
    for (const _ of more) this.note('floatingPicture');
    let pictures = this.pending.filter((item) => item !== beside && !item.over);
    this.pending = [];
    // Pictures side by side, with no words among them: a row of them.
    const sideBySide = own || paragraph.pieces.some((piece) => piece.text.trim() || BREAKS.has(piece.text)) ? [] : pictureRows(pictures, para.bidi === true, sheet);
    pictures = pictures.filter((item) => !sideBySide.some((found) => found.pictures.includes(item)));
    for (const item of pictures) if (item.floating && !item.beside && !item.foot) this.note('floatingPicture');
    this.current = null;
    if (paragraph.pieces.at(-1)?.clear) paragraph.pieces.pop();
    const shown = yearsAsShown(paragraph.pieces.map(({ text, props, math }) => ({ text, turned: Boolean(props.rtl) && !math })));
    let from = 0;
    for (const piece of paragraph.pieces) { piece.text = shown.slice(from, from + piece.text.length); from += piece.text.length; }
    this.keepApart(paragraph);

    // A page break cuts the paragraph: what follows it begins a page. A picture among the words cuts it too, standing
    // between them on its own line (it is said); one at the end, or floating, comes after the words.
    type Chunk = { pieces: Piece[]; pageBreak?: true; column?: true };
    const parts: (Chunk | { picture: PendingPicture })[] = [];
    let chunk: Chunk = { pieces: [] };
    const later: PendingPicture[] = [];
    const wordsAfter = (from: number) => {
      const after = paragraph.pieces.slice(from).find((piece) => BREAKS.has(piece.text) || piece.text.trim());
      return after !== undefined && !BREAKS.has(after.text);
    };
    const placeAt = (at: number) => {
      for (const picture of pictures.filter((item) => item.at === at)) {
        if (!wordsAfter(at)) { later.push(picture); continue; }
        if (chunk.pieces.some((piece) => piece.text.trim())) this.note('inlinePicture', excerpt(chunk.pieces.map((piece) => piece.text).join('')), paragraph);
        parts.push(chunk, { picture });
        chunk = { pieces: [] };
      }
    };
    const placed = new Set(pictures.map((item) => item.at));
    paragraph.pieces.forEach((piece, index) => {
      if (placed.has(index)) placeAt(index);
      if (!BREAKS.has(piece.text)) { chunk.pieces.push(piece); return; }
      parts.push(chunk);
      chunk = piece.text === PAGE_BREAK ? { pieces: [], pageBreak: true } : { pieces: [], column: true };
    });
    placeAt(paragraph.pieces.length);
    parts.push(chunk);
    later.push(...pictures.filter((item) => item.at === undefined));

    const text = parts.flatMap((part) => ('pieces' in part ? [part.pieces.map((piece) => piece.text).join('')] : [])).join(' ');
    const near = excerpt(text);
    for (const note of this.open) Object.assign(note, { near: near || this.near(), entry: paragraph });
    this.open = [];
    // A paragraph Word hides (its mark and all its words) is not shown; one that holds pictures alone is where they stand;
    // one that only ends where a page or a section does, neither. Its number goes to its first words.
    const hidden = Boolean(hiddenMark) && !text;
    const marker = para.num && para.num.id !== '0' && !hidden ? this.number(para.num) : undefined;
    if (marker) paragraph.marker = marker;
    if (para.pageBreakBefore && !this.table && !hidden) this.breakNext = true;
    const said = (part: (typeof parts)[number]) => 'pieces' in part && part.pieces.some((piece) => piece.text.trim());
    const lead = Math.max(0, parts.findIndex(said));
    const picture = (item: PendingPicture) => {
      const { at: _at, beside: side, floating: _floating, float, foot, over: _over, ...shown } = item;
      this.breakHere();
      const placed: PictureEntry = { type: 'picture', ...shown, near, ...(item === beside && side ? { align: side, wrap: true as const } : { align: float ? floatSide(float, sheet) : side ?? sideOf(layout), ...(float ? { float } : {}) }) };
      this.entries.push(placed);
      if (this.pinned.has(item)) this.floats.set(placed, 0);
      if (foot) this.feet.set(placed, foot);
      if (float && this.shapes.has(item.picture)) {
        placed.inset = { left: Math.max(0, Math.min(100, float.x / sheet.width * 100)), top: 0 };
        this.floats.set(placed, float.height);
      }
    };
    lay(near);
    if (beside) picture(beside);
    const alone = !pictures.length && (!beside || own) && !sideBySide.length && !row.length && !section && parts.length === 1;
    parts.forEach((part, index) => {
      if (!('pieces' in part)) { picture(part.picture); return; }
      if (part.pageBreak) this.breakNext = true;
      if (part.column) this.entries.push({ type: 'column' });
      if (hidden) return;
      if (index === lead) {
        paragraph.pieces = part.pieces;
        if (said(part) || marker || alone) this.add(paragraph);
      } else if (said(part)) this.add({ type: 'paragraph', pieces: part.pieces, layout: { ...layout }, room: paragraph.room });
    });
    later.forEach(picture);
    for (const found of sideBySide) {
      this.breakHere();
      const cells = found.pictures.map(({ picture: number, width, ratio, crop }): Cell => ({ lines: [], align: 'center', pictures: [{ picture: number, width, ratio, ...(crop ? { crop } : {}) }] }));
      if (!this.row(cells, { widths: found.pictures.map((item) => item.width ?? sheet.width / found.pictures.length), rightToLeft: found.rightToLeft, borders: 'none' })) found.pictures.forEach(picture);
    }
    this.putBoxes(row, para.bidi === true);
    if (section) this.endSection(section);
  }

  /** An equation beside words or another equation keeps its meaning: « 2 » then the equation « 1/3 » is not 21/3. */
  private keepApart({ pieces }: Paragraph) {
    if (!pieces.some((piece) => piece.math)) return;
    let before = '';
    pieces.forEach((piece, index) => {
      if (piece.math) {
        if (joinMath(before, piece.text) !== before + piece.text) piece.text = ' ' + piece.text;
        const next = pieces[index + 1];
        const after = next?.text.slice(0, 200) ?? '';
        if (next && !next.math && !BREAKS.has(next.text) && joinMath(before + piece.text, after) !== before + piece.text + after) next.text = ' ' + next.text;
      }
      // What stands far behind no longer changes it.
      before = (before + piece.text).slice(-200);
    });
  }

  /** A paragraph read: after a page break, it begins the page. */
  private add(paragraph: Paragraph) {
    paragraph.pieces = paragraph.pieces.flatMap(formatted);
    if (this.breakNext) { paragraph.layout = { ...paragraph.layout, pageBreak: true }; this.breakNext = false; }
    this.entries.push(paragraph);
  }

  /** A table or a picture after a page break: an empty line holds the break, the page beginning with it. */
  private breakHere() {
    if (!this.breakNext) return;
    this.breakNext = false;
    this.entries.push(line([], { pageBreak: true }));
  }

  /** The paragraph's boxes in the rows the page shows them in. An empty one that goes in a row, or that is made to write in, is kept: its mark goes. */
  private boxRows(paragraph: Paragraph, bidi: boolean): Box[][] {
    const rows = visualRows(this.boxes, (box) => box.place);
    this.boxes = [];
    const label = (box: Box) => Boolean(box.place && box.place.width < (box.filled ? LABEL_BOX_MM : NUMBER_BOX_MM));
    return rows.flatMap((row) => {
      const [{ framed, place }] = row;
      const keeps = row.length > 1 ? !row.some(label) && (row.some((box) => box.filled) || row.every((box) => box.framed && box.place!.height >= TABLE_SIZE.rowMin))
        : Boolean(framed && place && place.width >= EMPTY_BOX_MM.width && place.height >= EMPTY_BOX_MM.height);
      const kept = keeps ? row : row.filter((box) => box.filled);
      for (const box of kept) {
        if (!box.gap) continue;
        paragraph.pieces = paragraph.pieces.filter((piece) => piece !== box.gap);
        this.notes.splice(this.notes.indexOf(box.note!), 1);
        this.open = this.open.filter((note) => note !== box.note);
      }
      // Marks on the page (« 1 », « 2 »), in the order they are read.
      return kept.length ? [row.length > 1 && row.every(label) && bidi ? [...kept].reverse() : kept] : [];
    });
  }

  /** The boxes after their paragraph: side by side, a row of cells; as wide as half a page, a frame; any other, its words. */
  private putBoxes(rows: readonly Box[][], bidi: boolean) {
    for (const row of rows) {
      const [box] = row;
      if (row.length > 1 && !row.some((item) => item.filled && item.place && item.place.width < LABEL_BOX_MM)) {
        const read = row.map((item) => this.readCell(item.node));
        const cells = read.map(({ segments }) => (segments.length === 0 ? NO_CELL : segments.length === 1 && 'content' in segments[0] ? { ...segments[0].content, align: 'center' as const } : null));
        this.breakHere();
        const height = Math.max(...row.map((item) => (item.filled ? 0 : item.place!.height)));
        const added = this.entries.length;
        if (cells.every((cell) => cell !== null) && this.row(cells, { widths: row.map((item) => item.place!.width), rightToLeft: false, ...(row.some((item) => item.framed) ? {} : { borders: 'none' }), height: tallOf(height) })) {
          for (const item of read) item.take();
          const placed = this.entries[added];
          const boxes = box.preset === '#_x0000_t63' ? 'bubble' : box.preset === '#_x0000_t176' ? 'round' : undefined;
          if (placed?.type === 'table' && boxes && row.every(item => item.preset === box.preset)) {
            placed.placement = { left: 0, width: 100, padding: 0, boxes };
            placed.heights = [tallOf(Math.max(...row.map(item => item.place!.height)))];
            for (const p of placed.cells.flat(2)) { p.room = NO_ROOM; p.layout.align = 'center'; }
          }
          this.note('boxTable', excerpt(cells.map((cell) => cellTextOf(cell!)).join(' ')) || undefined, this.entryAt(added));
          continue;
        }
      }
      if (row.length === 1 && box.framed && box.place && (box.filled ? box.place.width >= this.options.sheet.width * 0.45 : true)) {
        const added = this.entries.length;
        if (this.framed(box.node, { height: box.filled ? null : tallOf(box.place.height) })) { this.note('boxTable', undefined, this.entryAt(added)); continue; }
      }
      const start = this.entries.length;
      for (const item of row) {
        if (!item.filled) continue;
        this.note('textBox');
        this.body(item.node);
      }
      // Marks side by side (« 1 », « 2 », « 3 ») stay on one line.
      const marks = this.entries.slice(start);
      if (row.length > 1 && marks.every((entry): entry is Paragraph => isParagraph(entry) && wordsOf(entry).trim().length <= MARK_LENGTH)) {
        const all = marks.filter(worded);
        if (all.length) {
          const group = line(all.flatMap((entry, index) => (index ? [{ text: '    ', props: {} }, ...entry.pieces] : entry.pieces)), bidi ? { direction: 'rtl' } : {});
          this.entries.splice(start, marks.length, group);
          const numbers = all.map(p => wordsOf(p).trim().replace(/^(\d)\.{5,}\1$/u, '$1'));
          if (row.every(item => item.preset === '#_x0000_t58') && numbers.every((number, index) => number === String(index + 1))) this.marks.set(group, numbers.map((text, i) => {
            const box = row[i].place!;
            return { text, x: (box.x + box.width / 2) / this.options.sheet.width };
          }));
        }
      }
    }
  }

  // ---- Sections -------------------------------------------------------------

  /**
   * A section ends here: its columns, when Word says where each begins, stand
   * side by side in a table without lines; the next one begins a page unless
   * it goes on in this one.
   */
  private endSection(section: XmlNode) {
    const start = this.sectionStart;
    const own = this.entries.slice(start);
    const first = own.find((entry): entry is Paragraph | TableEntry => (isParagraph(entry) ? worded(entry) : entry.type === 'table' && entry.cells.some((row) => row.some((cell) => cell.some(worded)))));
    const near = excerpt(!first ? '' : isParagraph(first) ? wordsOf(first) : first.cells.flat(2).map(wordsOf).join(' '));
    this.sectionWords.push(near);
    if (columnsOf(section) > 1 && own.length) {
      this.entries.splice(start, own.length, ...own.filter((entry) => entry.type !== 'column'));
      const beside = this.besideColumns(own, onOff(child(section, 'w:bidi')) === true, start);
      this.note(beside ? 'columnsTable' : 'pageColumns', near, beside ?? first);
    }
    this.sectionStart = this.entries.length;
    const next = this.sections[this.sectionWords.length];
    const type = val(child(next, 'w:type'));
    if (next && type !== 'continuous' && type !== 'nextColumn') this.breakNext = true;
  }

  /** The section's columns as a table's, a row to each paragraph; null when Word does not say where they begin, or a table cannot hold them. */
  private besideColumns(own: readonly Read[], rightToLeft: boolean, start: number): TableEntry | null {
    const columns: (Paragraph | PictureEntry)[][] = [[]];
    for (const entry of own) {
      if (entry.type === 'column') columns.push([]);
      else if (entry.type === 'table') return null;
      else columns[columns.length - 1].push(entry);
    }
    if (columns.length < 2) return null;
    const read = columns.map((entries) => cellSegments(entries).flatMap((cell): Cell[] => {
      const lines = cell.lines.filter(worded);
      if (lines.length < 2) return [{ ...cell, lines }];
      return lines.map((item, index) => ({ lines: [item], align: cellSide(item), pictures: cell.pictures.filter((picture) => (picture.below ? index === lines.length - 1 : index === 0)) }));
    }));
    const rows = Math.max(...read.map((cells) => cells.length));
    const added = this.entries.length;
    if (!this.place({
      cells: Array.from({ length: rows }, (_, row) => read.map((cells, column) => ({ row, column, rows: 1, columns: 1, content: cells[row] ?? NO_CELL }))).flat(),
      rows, widths: columns.map(() => 100 / columns.length), heights: Array<null>(rows).fill(null), borders: 'none',
    }, { rightToLeft, header: false, near: '', whole: true })) return null;
    const [table] = this.entries.splice(added, 1) as [TableEntry];
    // Bold words at the top of a column are no heading of a table.
    if (table.header) table.header = false;
    // The page its first paragraph began, the table begins.
    this.entries.splice(start, this.entries.length - start, ...(own.find(isParagraph)?.layout.pageBreak ? [line([], { pageBreak: true })] : []), table);
    return table;
  }

  /**
   * Pictures floating beside a list of short words, one to each (« Each object
   * and its name »): pairs in a table without lines, the words at their side of
   * the page. After them they would no longer say which is whose.
   */
  private pairFloats() {
    const { width: room } = this.options.sheet;
    const kind = (entry: Read): 'picture' | 'words' | 'blank' | null => {
      if (entry.type === 'picture') return entry.float && (entry.width ?? room) <= room / 2 ? 'picture' : null;
      if (!isParagraph(entry) || entry.marker || entry.layout.pageBreak || entry.layout.title) return null;
      const words = wordsOf(entry).trim();
      return !words ? 'blank' : words.length <= PAIR_WORDS ? 'words' : null;
    };
    if (!this.entries.some((entry) => entry.type === 'picture' && entry.float)) return;
    for (let from = 0; from < this.entries.length; from++) {
      // The longest run of pictures and words that take turns, blank lines aside.
      const turns: number[] = [];
      for (let to = from; to < this.entries.length; to++) {
        const now = kind(this.entries[to]);
        if (now === null || (now === 'blank' && !turns.length)) break;
        if (now === 'blank') continue;
        if (turns.length && kind(this.entries[turns[turns.length - 1]]) === now) break;
        turns.push(to);
      }
      // One more of the words than of the pictures: the first says what the list is.
      if (turns.length % 2 && kind(this.entries[turns[0]]) === 'words') turns.shift();
      else if (turns.length % 2) turns.pop();
      if (turns.length < 4) continue;
      const entries = turns.map((index) => this.entries[index]);
      const pictures = entries.filter((entry): entry is PictureEntry => entry.type === 'picture');
      const middle = (entry: PictureEntry) => entry.float!.x + entry.float!.width / 2;
      if (pictures.some((entry) => Math.abs(middle(entry) - middle(pictures[0])) > room / 9)) continue;
      const words = entries.filter(isParagraph);
      // The words keep their side of the page, the pictures take the other.
      const side = cellSide(words[0]);
      const left = side === 'center' ? middle(pictures[0]) < room / 2 : side === 'right';
      const added = this.entries.length;
      const near = excerpt(words.map(wordsOf).join(' '));
      const placed = this.place({
        cells: words.flatMap((paragraph, row) => {
          const { picture, width, ratio, crop } = pictures[row];
          const cells: Cell[] = [{ lines: [], align: 'center', pictures: [{ picture, width, ratio, ...(crop ? { crop } : {}) }] }, { lines: cellParagraphs([paragraph]), align: cellSide(paragraph), pictures: [] }];
          return (left ? cells : cells.reverse()).map((content, column) => ({ row, column, rows: 1, columns: 1, content }));
        }),
        rows: words.length, widths: [50, 50], heights: words.map(() => null), borders: 'none',
      }, { rightToLeft: false, header: false, near, whole: true });
      if (!placed) continue;
      const [table] = this.entries.splice(added, 1) as [TableEntry];
      this.entries.splice(turns[0], turns[turns.length - 1] - turns[0] + 1, table);
      // They are no longer pictures put after their paragraph.
      for (const entry of pictures) {
        const at = this.notes.findLastIndex((note) => note.kind === 'floatingPicture' && (entry.near === note.near || !entry.near));
        if (at >= 0) this.notes.splice(at, 1);
      }
      this.note('floatingBeside', near, table);
      from = turns[0];
    }
  }

  private number(ref: NumberRef): Marker | undefined {
    const levels = this.options.lists.get(ref.id);
    const level = levels?.get(ref.level);
    if (!levels || !level) return undefined;
    if (level.format === 'bullet') return { bullet: true };
    const counts = this.counters.get(ref.id) ?? [];
    counts[ref.level] = counts[ref.level] === undefined ? level.start : counts[ref.level] + 1;
    counts.length = ref.level + 1;
    this.counters.set(ref.id, counts);
    const label = level.text.replace(/%(\d)/gu, (_, digit: string) => {
      const index = Number(digit) - 1;
      const of = levels.get(index);
      return of ? formatNumber(index === ref.level ? level.format : of.format, counts[index] ?? of.start) : '';
    }).trim();
    if (!label) return undefined;
    return { label, value: counts[ref.level], plain: level.format === 'decimal' && level.text === `%${ref.level + 1}.` };
  }

  // ---- In a line ------------------------------------------------------------

  /** In what Word makes a field's result from, and not in its result. */
  private get inField() { return this.fields.some((field) => !field.shown); }
  private push(text: string, props: RunProps, more: Partial<Piece> = {}) { if (!this.inField) this.current?.pieces.push({ text, props, ...more }); }

  private inline(node: XmlNode, base: RunProps) {
    for (const item of elements(node)) {
      this.spend();
      switch (item.name) {
        case 'w:r': this.run(item, base); break;
        // Tracked changes are read as accepted: what was added stays, what was deleted goes.
        case 'w:ins': case 'w:moveTo': this.note('tracked'); this.inline(item, base); break;
        case 'w:del': case 'w:moveFrom': this.note('tracked'); break;
        case 'w:hyperlink': if (item.attrs['r:id']) this.note('link'); this.inline(item, base); break;
        case 'w:smartTag': case 'w:customXml': case 'w:fldSimple': case 'w:bdo': case 'w:dir': this.inline(item, base); break;
        case 'w:sdt': this.inline(child(item, 'w:sdtContent') ?? NOTHING, base); break;
        case 'mc:AlternateContent': this.inline(child(item, 'mc:Choice') ?? child(item, 'mc:Fallback') ?? NOTHING, base); break;
        case 'm:oMath': this.equation(item, base); break;
        case 'm:oMathPara': {
          // An equation on its own line: centred, as Word shows it, unless its paragraph says otherwise.
          const jc = child(child(item, 'm:oMathParaPr'), 'm:jc')?.attrs['m:val'];
          this.displayMath = jc === 'left' || jc === 'right' ? jc : 'center';
          for (const math of elements(item)) if (math.name === 'm:oMath') this.equation(math, base);
          break;
        }
      }
    }
  }

  /** A Word equation in the editor's mathematics where it can be, else a mark, said where it stands. */
  private equation(node: XmlNode, base: RunProps) {
    const text = equationText(node);
    if (text === null) { this.gap('equation'); return; }
    const parts = equationRuns(node, text).map((part) => {
      const { hidden: _hidden, script: _script, ...props } = this.runStyle(child(part.run, 'w:rPr'), base);
      const style = child(child(part.run, 'm:rPr'), 'm:sty')?.attrs['m:val'];
      // Word slants an equation unless told otherwise: that is the person's italic only in the editor's own file,
      // which says it of every run (Word leaves out the usual one when it saves).
      const italic = this.own ? !style || style === 'i' || style === 'bi' : base.italic;
      Object.assign(props, { italic, italicCs: italic });
      if (style === 'b' || style === 'bi') Object.assign(props, { bold: true, boldCs: true });
      // Its letters are drawn in Word's own mathematical font, which is no choice of the person's.
      if (/ math$/iu.test(props.font ?? '')) Object.assign(props, { font: base.font, fontCs: base.fontCs });
      return { text: part.text, props };
    });
    this.push(text, base, { math: true, parts });
    this.note('mathConverted');
  }

  /** Something a document cannot draw: said, and marked where it stands. */
  private gap(kind: GapKind): Piece | null {
    if (this.inField) return null;
    this.note(kind);
    const piece: Piece = { text: this.options.mark(kind), props: {} };
    this.current?.pieces.push(piece);
    return piece;
  }

  private runStyle(rPr: XmlNode | undefined, base: RunProps): RunProps {
    const { styles } = this.options;
    const id = val(child(rPr, 'w:rStyle'));
    const named = this.own ? namedSize(id) : undefined;
    return Object.assign({}, base, ...styleChain(styles, id).map((style) => style.run), runProps(rPr, styles.theme), named ? { named } : {});
  }

  private words(written: string, props: RunProps) {
    // What XML cannot say plainly, and Word shows as a space.
    const text = written.replace(/[\r\n\u0085\u2028\u2029]+/gu, ' ').replace(/[\u0000-\u0008\u000b-\u001f]/gu, '');
    if (!text || this.inField) return;
    const drawn = complexScript(text, props) ? props.fontCs ?? props.font : props.font;
    const { font: _font, fontCs: _fontCs, ...plain } = props;
    const symbol = Boolean(props.font && SYMBOL_FONT.test(props.font));
    const pictured = !symbol && Boolean(drawn && PICTURE_FONT.test(drawn));
    if (symbol || pictured || SIGN.test(text)) {
      // A font of pictures draws a sign where the text holds an ordinary letter: it is not taken for the letter. Signs side by side are one mark.
      let kept = '';
      let marked = false;
      for (const character of text) {
        const mapped = symbol ? symbolCharacter(character.codePointAt(0)!) : /\s/u.test(character) || (!pictured && !SIGN.test(character)) ? character : null;
        if (mapped !== null) { kept += mapped; marked = false; continue; }
        if (marked) continue;
        if (kept) this.push(kept, plain);
        kept = '';
        marked = true;
        this.gap('symbol');
      }
      if (kept) this.push(kept, symbol || pictured ? plain : props);
      return;
    }
    if (props.other && text.trim()) this.note('formatting');
    // Digits and calculations raised or lowered are mathematics; other words keep their look, under or over the line.
    const shown = props.script ? scripted(text, props.script === 'superscript') : text;
    this.push(shown, shown === text ? props : { ...props, script: undefined });
  }

  private run(node: XmlNode, base: RunProps) {
    const props = this.runStyle(child(node, 'w:rPr'), base);
    if (props.hidden) return;
    for (const item of elements(node)) {
      switch (item.name) {
        case 'w:t': this.words(ownText(item), props); break;
        case 'w:tab': case 'w:ptab': this.push('\t', props); break;
        case 'w:br':
          // A page break in a cell is not kept; elsewhere it cuts the paragraph.
          if (item.attrs['w:type'] === 'page') { if (this.table) this.note('pageBreak'); else this.push(PAGE_BREAK, props); }
          else if (item.attrs['w:type'] === 'column') { if (!this.table && columnsOf(this.sections[this.sectionWords.length]) > 1) this.push(COLUMN_BREAK, props); else this.push('\n', props); }
          else this.push('\n', props, /^(?:all|left|right)$/u.test(item.attrs['w:clear'] ?? '') ? { clear: true } : {});
          break;
        case 'w:cr': this.push('\n', props); break;
        case 'w:noBreakHyphen': this.push('‑', props); break;
        case 'w:sym': {
          const mapped = SYMBOL_FONT.test(item.attrs['w:font'] ?? '') ? symbolCharacter(parseInt(item.attrs['w:char'] ?? '', 16)) : null;
          if (mapped) { const { font: _font, fontCs: _fontCs, ...plain } = props; this.push(mapped, plain); } else this.gap('symbol');
          break;
        }
        case 'w:fldChar': {
          const type = item.attrs['w:fldCharType'];
          if (type === 'begin') this.fields.push({ shown: false });
          else if (type === 'separate') { const field = this.fields.at(-1); if (field) field.shown = true; }
          else if (type === 'end') this.fields.pop();
          break;
        }
        case 'w:instrText': if (/^\s*HYPERLINK\s+(?!\\l)/iu.test(ownText(item))) this.note('link'); break;
        case 'w:footnoteReference': case 'w:endnoteReference': this.note('footnote'); break;
        case 'w:commentReference': this.note('comment'); break;
        case 'w:drawing': case 'w:pict': case 'w:object': this.drawing(item, props); break;
        case 'mc:AlternateContent': this.run({ ...node, children: [child(node, 'w:rPr') ?? NOTHING, ...elements(child(item, 'mc:Choice') ?? child(item, 'mc:Fallback'))] }, base); break;
      }
    }
  }

  /** How Word turns a picture: by quarters, mirrored or not. A slant is said, and left out. */
  private turn(xfrm: XmlNode | undefined): Turn | undefined {
    const on = (name: string) => /^(?:1|true|on)$/iu.test(xfrm?.attrs[name] ?? '');
    const said = (((amount(xfrm?.attrs.rot, -1e9, 1e9) ?? 0) / 60_000) % 360 + 360) % 360;
    const quarters = Math.round(said / 90);
    if (Math.abs(said - quarters * 90) > 2) this.note('turnedPicture');
    // Upside down is mirrored and turned by half.
    const degrees = ((Math.abs(said - quarters * 90) > 2 ? 0 : quarters * 90) + (on('flipV') ? 180 : 0)) % 360 as Turn['degrees'];
    const mirrored = on('flipH') !== on('flipV');
    return degrees || mirrored ? { degrees, mirrored } : undefined;
  }

  /** A picture, a chart or a shape: a picture follows its paragraph, a text box's words too, the rest leaves its mark. */
  private drawing(node: XmlNode, props: RunProps) {
    const { sheet, pictures } = this.options;
    const boxes: Box[] = drawnBoxes(node, this.boxes.length, sheet);
    if (boxes.length) {
      // An empty box has no words to keep: it leaves its mark, unless its paragraph's boxes make a row, or it is large enough to write in (`boxRows`).
      for (const box of boxes) {
        if (box.filled || !box.place || !this.current || (this.table && !box.framed)) continue;
        const gap = this.gap('shapes');
        if (gap) Object.assign(box, { gap, note: this.notes[this.notes.length - 1] });
      }
      if (boxes.some((box) => !box.filled && !box.gap)) this.gap('shapes');
      this.boxes.push(...boxes.filter((box) => box.filled || box.gap));
      return;
    }
    const blip = find(node, 'a:blip');
    const vml = find(node, 'v:imagedata');
    // Word's older drawing canvas: its shapes' words are read where it stands; what is only drawn there has no picture to stand in.
    const canvas = find(node, 'lc:lockedCanvas');
    if (canvas) {
      const said = (item: XmlNode) => all(item, 'a:t').map(ownText).join('');
      const lines = all(canvas, 'a:p').map(said).filter((item) => item.trim());
      lines.forEach((item, index) => { if (index) this.push('\n', props); this.words(item, props); });
      if (lines.length) this.note('textBox');
      if (!lines.length || all(canvas, 'a:cxnSp').length || all(canvas, 'a:pic').length || all(canvas, 'a:sp').some((shape) => !said(shape).trim())) this.gap('shapes');
      return;
    }
    if (find(node, 'c:chart')) { this.gap('chart'); return; }
    if (find(node, 'dgm:relIds')) { this.gap('shapes'); return; }
    if (node.name === 'w:object') {
      // An object of another program (an Equation Editor or MathType equation): its picture stands in, when it can be shown.
      const equation = /^(?:equation|mathtype)|dsmt/iu.test(find(node, 'o:OLEObject')?.attrs.ProgID ?? '');
      const id = vml?.attrs['r:id'];
      if (typeof (id ? pictures(id) : undefined) !== 'number') { this.gap(equation ? 'equation' : 'object'); return; }
      this.note(equation ? 'equationPicture' : 'objectPicture');
    } else if (find(node, 'wps:wsp') || find(node, 'wpc:wpc') || all(node, 'a:blip').length > 1
      || (!vml && ['v:shape', 'v:line', 'v:group', 'v:rect', 'v:oval', 'v:roundrect', 'v:polyline', 'v:arc', 'v:curve'].some((name) => find(node, name)))) {
      const drawn = this.options.shape && !this.inField ? shapePicture(node, sheet, this.options.colors) : null;
      if (drawn) {
        const { width, height, x, y, over } = drawn;
        const picture = this.options.shape!(drawn.bytes);
        const shown = { picture, width, ratio: width / height };
        if (over && !this.table && x !== null && y !== null) { this.pending.push({ ...shown, floating: true, over: { layer: over, x, y } }); return; }
        this.shapes.add(picture);
        this.pending.push({ ...shown, ...(drawn.floating ? { floating: true as const } : {}), ...(x === null ? {} : { float: { x, y: y ?? 0, width, height } }) });
        return;
      }
      this.gap('shapes');
      return;
    } else if (!blip && !vml) { this.gap('object'); return; }
    if (this.inField) return;
    const id = blip?.attrs['r:embed'] ?? vml?.attrs['r:id'];
    if (!id) { this.note(blip?.attrs['r:link'] ? 'linkedPicture' : 'picture'); return; }
    const turn = this.turn(child(find(node, 'pic:spPr'), 'a:xfrm'));
    const found = pictures(id, turn);
    if (typeof found === 'string') { this.note(found); return; }

    const extent = find(node, 'wp:extent');
    const style = find(node, 'v:shape')?.attrs.style ?? '';
    const kept = extent ? [extent.attrs.cx, extent.attrs.cy].map((value) => (Number(value) || 0) * EMU_MM) : [styleLength(style, 'width') ?? 0, styleLength(style, 'height') ?? 0];
    const [across, down] = isQuarter(turn) ? [kept[1], kept[0]] : kept;
    const width = across > 0 ? across : null;
    let ratio = across > 0 && down > 0 ? across / down : null;
    // A picture cut in Word is cut as much here; one cut to almost nothing comes whole, its shape then its own.
    const cut = find(node, 'a:srcRect');
    const side = (name: string) => Math.max(0, Math.round((Number(cut?.attrs[name]) || 0) / 100) / 10);
    let crop: ImageCrop | undefined = turnedSides({ left: side('l'), top: side('t'), right: side('r'), bottom: side('b') }, turn);
    if (!Object.values(crop).some((value) => value > 0)) crop = undefined;
    else if (crop.left + crop.right > 95 || crop.top + crop.bottom > 95) { this.note('croppedPicture'); ratio = null; crop = undefined; }
    const anchor = find(node, 'wp:anchor');
    const beside = anchor && besideOf(anchor, width ?? 0, sheet);
    const floating = Boolean(anchor) || /position\s*:\s*absolute/iu.test(style);
    const float = floating && !beside ? placeOf(anchor, width, ratio, sheet) : null;
    const foot = anchor && !this.table && width && ratio ? footOf(anchor, width, width / ratio, sheet) : undefined;
    const border = borderOf(node);
    // Where the editor itself put it over the words.
    const tied = this.own && float && !this.table && child(anchor, 'wp:wrapNone') && child(anchor, 'wp:positionV')?.attrs.relativeFrom === 'paragraph';
    const pending: PendingPicture = {
      ...(tied ? { over: { layer: onOff({ name: '', attrs: { 'w:val': anchor!.attrs.behindDoc ?? '0' }, children: [] }) ? 'behind' as const : 'front' as const, x: float.x, y: float.y } } : {}),
      picture: found, width, ratio, ...(crop ? { crop } : {}), ...(beside ? { beside } : {}), ...(floating ? { floating: true as const } : {}), ...(float ? { float } : {}), ...(foot ? { foot } : {}), ...(border ? { border } : {}),
      ...(floating || !this.current ? {} : { at: this.current.pieces.length }),
    };
    if (beside && child(anchor, 'wp:positionV')?.attrs.relativeFrom === 'margin' && Number(ownText(find(child(anchor, 'wp:positionV'), 'wp:posOffset'))) > 0) this.pinned.add(pending);
    this.pending.push(pending);
  }
}
type ParaStyle = { para: ParaProps; run: RunProps };
