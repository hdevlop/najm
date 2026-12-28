/**
 * A document as it is kept and exchanged: plain JSON, its blocks in reading
 * order. Nothing of an editor (selection, history, revision) is in it.
 *
 * Any change to what a field may hold, an added one included, takes a new
 * `SCHEMA_VERSION` and a step in `upgrade.ts`: a package that does not know it
 * then refuses to save over the document instead of losing what it does not see.
 */
export const SCHEMA_VERSION = 1;

/** Data of a host in a document: values JSON keeps as they are, never code. */
export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export interface EditorDocument {
  schemaVersion: typeof SCHEMA_VERSION;
  /** Its main language, as a web page names it: `fr`, `ar-MA`. */
  language: string;
  page: DocumentPage;
  /** What its words are written in where nothing else is said: a font, as a run's, and a size in points. */
  defaults?: { font?: string; pt?: number };
  blocks: Block[];
}

export type PageMargins = { top: number; right: number; bottom: number; left: number };

/** The sheet. Every length in millimetres. */
export interface DocumentPage {
  /** A named size, or the sheet's own, held upright: `landscape` turns it. */
  size: 'A4' | { width: number; height: number };
  orientation: 'portrait' | 'landscape';
  /** Each side as it is on the sheet, whatever the language's direction. None: `DEFAULT_MARGINS`. */
  margins?: PageMargins;
  /** One line running at the top, and at the foot, of the pages. */
  header?: string;
  /** A structured running header. The plain text is the fallback for text-only hosts. */
  headerTable?: TableBlock;
  headerOffset?: number;
  /** Distance from each edge in points. */
  frame?: { inset: number; width: number; color: string; double?: true };
  footer?: string;
  /** « 1 / 3 », « 1 », or none. Absent: « 1 / 3 » in a document of several pages only. */
  numbers?: 'total' | 'number' | 'none';
}

export type Block = TextBlock | TableBlock | ImageBlock | ExtensionBlock;

export const TEXT_SIZES = ['small', 'normal', 'large', 'xlarge', 'xxlarge'] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
/** Word's highlight colours, by its own names. */
export const HIGHLIGHTS = [
  'yellow', 'green', 'cyan', 'magenta', 'lightGray',
  'red', 'blue', 'darkYellow', 'darkGreen', 'darkCyan', 'darkMagenta', 'darkRed', 'darkBlue', 'darkGray', 'black',
] as const;
export type Highlight = (typeof HIGHLIGHTS)[number];

export interface TextStyle {
  bold?: true;
  italic?: true;
  underline?: true;
  /** A line through the words. */
  strike?: true;
  /** Smaller, under or over the line, as « H₂O » or « 1er »: a look of the words, never mathematics. */
  script?: 'sub' | 'super';
  /** A step of the document's own size. */
  size?: TextSize;
  /** An exact size in points, by halves: over `size`. */
  pt?: number;
  /** The name of a font the host offers; one it does not know is kept, and drawn in the document's own. */
  font?: string;
  /** Six hexadecimal digits in lower case. */
  color?: string;
  highlight?: Highlight;
}
/** A style over UTF-16 offsets of the text (`textOf`), the end not included. */
export type TextRun = TextStyle & { start: number; end: number };

/**
 * A line height said exactly, as in Word's paragraph dialog: `lines`, its
 * « Multiple » (1 is Word's single line, 1.5 one and a half, by hundredths);
 * `pt`, its « Exactly », whatever the words' size (by twentieths of a point).
 */
export type LineSpacing = { lines: number } | { pt: number };

export interface CellParagraphLayout {
  title?: true;
  align?: 'left' | 'center' | 'right' | 'justify';
  /** One of the editor's line heights. `lineSpacing`, where it is said too, is the one drawn. */
  spacing?: 'compact' | 'normal' | 'airy';
  lineSpacing?: LineSpacing;
  direction?: 'ltr' | 'rtl';
  list?: 'bullet' | 'number';
  /** Steps in from the line's start, 1 to 6, each `INDENT_STEP_PT`. `indentStart`, where it is said too, is the one drawn. */
  indent?: number;
  /**
   * Word's indents, said exactly: in points by twentieths (Word's own unit,
   * its twips), each from its side of the writing width in the paragraph's
   * direction. `indentStart` from the line's start (the left of a French
   * line, the right of an Arabic one), `indentEnd` from its end; below zero,
   * into the margin. From -1584 to 1584, as in Word. A whole step of `indent`
   * is said as `indent`: the commands and Word's files give it that way.
   */
  indentStart?: number;
  indentEnd?: number;
  /**
   * Where the first line begins, from `indentStart`: further in, or below
   * zero out of it, Word's « Hanging ». In a list, its marker moves so, and
   * its words begin where the other lines do, as in Word.
   */
  firstLine?: number;
  /**
   * Word's tab stops, in order, each at its own place: in points by
   * twentieths (Word's twips) from the writing room's start in the
   * paragraph's direction, as `indentStart` is, not from the indent; from
   * -1584 to 1584, `MOST_TABS` at most. Past the last, a tab goes on to the
   * document's default stops.
   */
  tabs?: TabStop[];
  /** Room before and after, in points. */
  before?: number;
  after?: number;
}
export interface ParagraphLayout extends CellParagraphLayout {
  /** The paragraph begins a new page. */
  pageBreak?: true;
  /**
   * Word's « Keep with next »: never the last thing of a page, nor cut by its
   * end, an instruction with what it is about. Several one after another go
   * together with what follows the last; more than a page holds are cut all the
   * same.
   */
  keepNext?: true;
  /** What a host adds to the paragraph, by namespaced name: `{ 'invoice.due': '2026-12-31' }`. */
  annotations?: { [type: string]: Json };
}

export interface TextBlock {
  id: string;
  kind: 'text';
  /** One string a paragraph. A line feed inside one is a soft break. */
  paragraphs: string[];
  /** In order, never overlapping. */
  runs?: TextRun[];
  /** Only the paragraphs that have one, in order. */
  layout?: (ParagraphLayout & { index: number })[];
}

/** The first cell owns the words and pictures of the cells joined to it; the cells it covers hold none. */
export type CellMerge = { row: number; column: number; rows: number; columns: number };
/** Offsets are those of the cell's text, where each line feed ends a paragraph. */
export type CellFormat = { row: number; column: number; runs?: TextRun[]; layout?: (CellParagraphLayout & { index: number })[] };
export type CellPicture = {
  row: number;
  column: number;
  src: string;
  /** In millimetres, its cell's width at most. */
  width: number;
  /** Its width over its height. */
  ratio: number;
  align?: 'left' | 'center' | 'right';
  /** Under the cell's words, not over them. */
  below?: true;
};

/** A table's line: its thickness in points and its colour, six hexadecimal digits in lower case. */
export type TableLine = { width: number; color: string };
/** What is at each side of a cell; `start` is where its columns begin: the left, or the right of a page read from there. */
export type CellSides<T> = { top?: T; end?: T; bottom?: T; start?: T };
/** How a table is drawn, as Word says it. With one, its header has no grey of its own. */
export type TableLook = {
  /** The lines around it, and those between its cells: how `borders` are drawn. */
  outside?: TableLine; inside?: TableLine;
  /** Between a cell's lines and its words, in millimetres. */
  padding?: Required<CellSides<number>>;
  /** Where a cell's words stand in its height; none: at the top. */
  vertical?: 'middle' | 'bottom';
};
/** What one cell has over its table's: a line at a side (null: none there), and where its words stand. */
export type CellLook = { row: number; column: number; lines?: CellSides<TableLine | null>; vertical?: 'top' | 'middle' | 'bottom' };

export interface TableBlock {
  id: string;
  kind: 'table';
  rows: string[][];
  /** One for each column. */
  align: ('left' | 'center' | 'right')[];
  /** The first row is a header, repeated on each page. */
  header: boolean;
  /** Each column's share of the table, in per cent, together 100. None: equal. */
  /** Physical left edge and width in percent of the writing area, cell padding in mm. */
  placement?: { left: number; width: number; padding: number; color?: string; boxes?: 'round' | 'bubble'; middle?: true };
  widths?: number[];
  /** Each row's least height in millimetres; null: as its words need. */
  heights?: (number | null)[];
  /** Never overlapping, nor joining the header row to the rows under it. */
  merges?: CellMerge[];
  borders?: 'all' | 'outside' | 'rows' | 'none';
  shading?: { row: number; column: number; color: string }[];
  look?: TableLook;
  /** In reading order, each cell once. */
  cellLooks?: CellLook[];
  formats?: CellFormat[];
  pictures?: CellPicture[];
}

export type ImageCrop = { left: number; top: number; right: number; bottom: number };
export type PictureBorder = { width: number; color: string; shadow?: true };
export interface ImageBlock {
  id: string;
  kind: 'image';
  /** A reference the host resolves; by itself the package takes pictures in `data:` URLs only. */
  src: string;
  /** In per cent of the writing width. */
  width: number;
  /** Width over height of the part shown. */
  ratio: number;
  align: 'left' | 'center' | 'right';
  /** Where it stands freely, over what `align` says: from the writing's left side in per cent of its width, and under the block before it in millimetres. */
  inset?: { left: number; top: number };
  /**
   * Over the words after it, or behind them, taking no room of its own: `inset` says where, `top` then from the top of
   * the block after it, over which it can begin (below zero). Not with words beside it, nor at the foot of its page.
   */
  over?: 'front' | 'behind';
  /** At the foot of its page, with what follows it there. Not with words beside it. */
  foot?: true;
  /** The text after it runs beside it, at its left or right side. */
  wrap?: true;
  /** A line around it, half of it over its edge, its `width` in points. `shadow`: a soft one behind it, to the right and under. */
  border?: PictureBorder;
  /** Cut from each side, in per cent of the whole picture, which `src` keeps. */
  crop?: ImageCrop;
}

/** A block of the host's own. One its host does not know is kept exactly as it is. */
export interface ExtensionBlock {
  id: string;
  kind: 'extension';
  /** Namespaced: `invoice.total`. */
  type: string;
  /** The payload's own version, apart from the document's. */
  version: number;
  data: Json;
}

/**
 * How the words after a tab stand on its stop, as Word's: from it on
 * (`start`, Word's « left » in a French line, « right » in an Arabic one),
 * around it (`center`), up to it (`end`), their decimal sign on it
 * (`decimal`); or a line drawn down there, no stop for a tab (`bar`).
 */
export const TAB_KINDS = ['start', 'center', 'end', 'decimal', 'bar'] as const;
export type TabKind = (typeof TAB_KINDS)[number];
/** What fills the room a tab leaves before its stop: dots, hyphens, a line, middle dots. None, nothing. */
export const TAB_LEADERS = ['dot', 'hyphen', 'underscore', 'middleDot'] as const;
export type TabLeader = (typeof TAB_LEADERS)[number];
export type TabStop = { at: number; kind: TabKind; leader?: TabLeader };
/** The most stops a paragraph keeps, as Word. */
export const MOST_TABS = 64;

/** One step of `indent`, Word's 1.27 cm, in points. */
export const INDENT_STEP_PT = 36;
/** The most an indent length may say, in points, as Word's 55.88 cm. */
export const INDENT_MOST_PT = 1584;

/** A paragraph's indents as it is drawn, in points: `indentStart` over `indent`, none said zero. */
export type ParagraphIndents = { start: number; end: number; firstLine: number };
export function paragraphIndents({ indent, indentStart, indentEnd, firstLine }: Pick<CellParagraphLayout, 'indent' | 'indentStart' | 'indentEnd' | 'firstLine'>): ParagraphIndents {
  return { start: indentStart ?? (indent ?? 0) * INDENT_STEP_PT, end: indentEnd ?? 0, firstLine: firstLine ?? 0 };
}

/**
 * The fields that say indents of these lengths, in points, each kept to
 * twentieths and to ±`INDENT_MOST_PT`: a whole step from 1 to 6 as `indent`,
 * zero as nothing. Every field is there, undefined where it says nothing, so
 * the result replaces what a paragraph had.
 */
export function indentFields({ start, end, firstLine }: ParagraphIndents): Pick<CellParagraphLayout, 'indent' | 'indentStart' | 'indentEnd' | 'firstLine'> {
  const exact = (pt: number) => (Number.isFinite(pt) ? Math.min(INDENT_MOST_PT, Math.max(-INDENT_MOST_PT, Math.round(pt * 20) / 20)) || undefined : undefined);
  const from = exact(start);
  const steps = from === undefined ? 0 : from / INDENT_STEP_PT;
  const step = Number.isInteger(steps) && steps >= 1 && steps <= 6;
  return { indent: step ? steps : undefined, indentStart: step ? undefined : from, indentEnd: exact(end), firstLine: exact(firstLine) };
}

export const DEFAULT_MARGINS: Readonly<PageMargins> = { top: 25, right: 25, bottom: 25, left: 25 };
const A4 = { width: 210, height: 297 };

/** The sheet as it is held, its margins and the room writing has on it, in millimetres. */
export function pageGeometry({ size, orientation, margins = DEFAULT_MARGINS }: DocumentPage) {
  const upright = size === 'A4' ? A4 : size;
  const [width, height] = orientation === 'landscape' ? [upright.height, upright.width] : [upright.width, upright.height];
  return { width, height, margins, textWidth: width - margins.left - margins.right, textHeight: height - margins.top - margins.bottom };
}
