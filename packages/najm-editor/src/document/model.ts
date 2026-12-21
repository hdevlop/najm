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
  /** Steps in from the line's start, 1 to 6. */
  indent?: number;
  /** Room before and after, in points. */
  before?: number;
  after?: number;
}
export interface ParagraphLayout extends CellParagraphLayout {
  /** The paragraph begins a new page. */
  pageBreak?: true;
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

export interface TableBlock {
  id: string;
  kind: 'table';
  rows: string[][];
  /** One for each column. */
  align: ('left' | 'center' | 'right')[];
  /** The first row is a header, repeated on each page. */
  header: boolean;
  /** Each column's share of the table, in per cent, together 100. None: equal. */
  widths?: number[];
  /** Each row's least height in millimetres; null: as its words need. */
  heights?: (number | null)[];
  /** Never overlapping, nor joining the header row to the rows under it. */
  merges?: CellMerge[];
  borders?: 'all' | 'outside' | 'rows' | 'none';
  shading?: { row: number; column: number; color: string }[];
  formats?: CellFormat[];
  pictures?: CellPicture[];
}

export type ImageCrop = { left: number; top: number; right: number; bottom: number };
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
  /** The text after it runs beside it, at its left or right side. */
  wrap?: true;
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

export const DEFAULT_MARGINS: Readonly<PageMargins> = { top: 25, right: 25, bottom: 25, left: 25 };
const A4 = { width: 210, height: 297 };

/** The sheet as it is held, its margins and the room writing has on it, in millimetres. */
export function pageGeometry({ size, orientation, margins = DEFAULT_MARGINS }: DocumentPage) {
  const upright = size === 'A4' ? A4 : size;
  const [width, height] = orientation === 'landscape' ? [upright.height, upright.width] : [upright.width, upright.height];
  return { width, height, margins, textWidth: width - margins.left - margins.right, textHeight: height - margins.top - margins.bottom };
}
