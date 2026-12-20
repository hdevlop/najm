import { INDENT_MM, LINE_HEIGHT } from '../clipboard/look';
import { assetsIn, loadAsset, pictureSize, type Asset, type AssetBytes } from '../document/assets';
import { checkDocument } from '../document/check';
import { directionOf, listStarts, naturalWay, wayOf } from '../document/direction';
import { defined, lockedBlocks, type EditorHost } from '../document/host';
import { pageGeometry, type Block, type EditorDocument, type ImageBlock, type ParagraphLayout, type TableBlock, type TextBlock, type TextRun } from '../document/model';
import { cellText } from '../text/cells';
import { textPieces } from '../text/edit';
import { DocxError, excerpt, groupNotices, stopIfCancelled, work, type DocxNotice, type DocxNoticeKind, type Steps, type UnwrittenBlock, type WorkOptions } from './common';
import { Writer, type WordParagraph } from './package';
import { plainPicture, type Turn } from '../document/plain';
import { paragraphRuns, type PictureRun, type Run, type RunStyle } from './runs';
import { CELL_MM, HEADER_SHADE, OWN, POINT_MM, USUAL, halfPoints, stepped, twips } from './styles';

export interface ExportOptions extends WorkOptions {
  /** What the document's own blocks, pictures and mathematics are, as for an editor. */
  host?: EditorHost;
  /** What Word shows as the file's title. None: the file has none. */
  title?: string;
  /**
   * Blocks that cannot be put in the file are left out, and said in `notices`.
   * Without it they stop the export (`DocxError`, `locked`): a file with
   * something missing is never written unasked.
   */
  leaveOut?: boolean;
  /** A picture that is neither a PNG nor a JPEG, or a photograph kept on its side, drawn again as one, `width` millimetres wide at most. Null leaves it out. */
  preparePicture?: (picture: Asset, wanted: { width: number }) => AssetBytes | null | Promise<AssetBytes | null>;
}
export interface ExportedDocx { bytes: Uint8Array; notices: DocxNotice[] }

type Placed = { index: number; /** Width over height, as it is shown. */ ratio: number };
/** Between a picture and the words beside it, in millimetres. */
const BESIDE_MM = 4;

class DocumentWriter {
  readonly notes: { kind: DocxNoticeKind; near: string; blockId?: string }[] = [];
  private readonly rtl: boolean;
  private readonly math: boolean;
  private readonly room: ReturnType<typeof pageGeometry>;
  private readonly sizes: ReturnType<typeof halfPoints>;
  private bullets: Record<'text' | 'cell', { id: number; left: number } | null> = { text: null, cell: null };

  constructor(private readonly document: EditorDocument, private readonly host: EditorHost, private readonly writer: Writer, private readonly pictures: ReadonlyMap<string, Placed>) {
    this.rtl = directionOf(document.language) === 'rtl';
    this.math = host.math !== false;
    this.room = pageGeometry(document.page);
    this.sizes = halfPoints(document.defaults?.pt ?? USUAL.pt);
  }

  *write(): Steps<void> {
    const { blocks } = this.document;
    const starts = listStarts(blocks);
    for (let index = 0; index < blocks.length; index++) {
      yield index / blocks.length;
      const block = blocks[index];
      if (block.kind === 'text') this.text(block, starts[index]);
      else if (block.kind === 'table') {
        this.table(block);
        // Word joins two tables that touch, and ends a file with a paragraph.
        if (!blocks[index + 1] || blocks[index + 1].kind === 'table') this.writer.gap();
      } else if (block.kind === 'extension') this.extension(block);
      else {
        // The words that run beside a picture are the next text's: it is anchored in their first paragraph.
        const next = blocks[index + 1];
        const beside = block.wrap && next?.kind === 'text' && !next.layout?.some((layout) => layout.index === 0 && layout.pageBreak) ? next : undefined;
        const picture = this.picture(block);
        if (beside && picture) { this.text(beside, starts[++index], picture); this.notes.push({ kind: 'wrappedPicture', near: beside.paragraphs.join(' '), blockId: block.id }); } else if (picture) this.writer.paragraph({ runs: [picture], rtl: false, align: block.align, line: 'single', after: CELL_MM / POINT_MM });
      }
    }
  }

  private near(block: Block): string {
    return block.kind === 'text' ? block.paragraphs.join(' ') : block.kind === 'table' ? block.rows.flat().join(' ') : '';
  }

  /** A picture as it is placed, what is cut from it kept out of sight; null, and said, when there is none to write. */
  private picture({ src, width, ratio, crop, wrap, align, id }: ImageBlock): PictureRun | null {
    const found = this.pictures.get(src);
    if (!found) { this.lost(src, id, ''); return null; }
    const shown = (width / 100) * this.room.textWidth;
    return { picture: found.index, width: shown, height: shown / ratio, ...(crop ? { crop } : {}), ...(wrap && align !== 'center' ? { wrap: align } : {}) };
  }
  readonly missing = new Map<string, DocxNoticeKind>();
  private lost(src: string, blockId: string, near: string) { this.notes.push({ kind: this.missing.get(src) ?? 'picture', near, blockId }); }

  /** A text's paragraphs; `beside`: the picture they run beside. */
  private text(block: TextBlock, counted: number, beside?: PictureRun) {
    const paragraphs = this.paragraphs(block, counted);
    if (block.layout?.some(({ annotations }) => annotations && Object.keys(annotations).length)) this.notes.push({ kind: 'annotation', near: this.near(block), blockId: block.id });
    if (beside) {
      paragraphs[0].runs.unshift({ ...beside, wrap: beside.wrap });
      // Words too few to pass the picture: what follows still begins under it. Their lines are counted roughly, for Word lays them out.
      const line = (this.sizes.text / 2) * POINT_MM;
      const room = this.room.textWidth - beside.width - BESIDE_MM;
      const lines = block.paragraphs.join('\n').split('\n').reduce((sum, words) => sum + Math.max(1, Math.ceil((words.length * line * 0.45) / room)), 0);
      if (lines * line * LINE_HEIGHT.normal < beside.height) paragraphs[paragraphs.length - 1].runs.push({ clear: true });
    }
    for (const paragraph of paragraphs) this.writer.paragraph(paragraph);
  }

  /** Words in their paragraphs, with their look. `cell`: those of a table's cell, over its column's. */
  private paragraphs(block: Pick<TextBlock, 'paragraphs' | 'runs' | 'layout'>, counted: number, cell?: { align: TableBlock['align'][number]; heading: boolean }): WordParagraph[] {
    const layouts = new Map<number, Partial<ParagraphLayout>>(block.layout?.map(({ index, ...layout }) => [index, layout]));
    const place = cell ? 'cell' : 'text';
    const all = textPieces(block, { start: 0, end: block.paragraphs.reduce((sum, paragraph) => sum + paragraph.length + 1, 0) });
    let next = 0;
    let first = 0;
    let number = counted;
    let list: WordParagraph['list'];
    return block.paragraphs.map((paragraph, index) => {
      const layout = layouts.get(index) ?? {};
      const start = next;
      next += paragraph.length + 1;
      while (all[first] && all[first].end <= start) first++;
      const pieces: TextRun[] = [];
      for (let at = first; all[at] && all[at].start < next - 1; at++) pieces.push({ ...all[at], start: Math.max(0, all[at].start - start), end: Math.min(paragraph.length, all[at].end - start) });

      if (layout.list === 'number') { list = number && list ? list : this.writer.list(false, number + 1, Boolean(cell)); number++; } else { number = 0; list = undefined; }
      const marked = layout.list === 'bullet' ? this.bullets[place] ??= this.writer.list(true, 1, Boolean(cell)) : list;
      const usual = this.usualHalf(Boolean(layout.title), place);
      const way = layout.direction ?? naturalWay(paragraph, this.math, this.rtl);
      const rtl = way === 'rtl';
      const bold = Boolean(layout.title || cell?.heading);
      const styleOf = (piece: TextRun | undefined): RunStyle => {
        const { pt, size, font, color, highlight } = piece ?? {};
        const step = size && size !== 'normal' ? size : undefined;
        return {
          ...(pt ? { half: Math.round(pt * 2) } : step ? { half: stepped(step, usual), named: step } : {}), ...(piece?.bold || bold ? { bold: true } : {}), ...(piece?.italic ? { italic: true } : {}), ...(piece?.underline ? { underline: true } : {}),
          ...(font ? { font } : {}), ...(color ? { color } : {}), ...(highlight ? { highlight } : {}),
        };
      };
      const align = layout.align ?? cell?.align;
      return {
        runs: paragraphRuns(paragraph, pieces, styleOf, { rtl, math: this.math }), rtl, ...(align ? { align } : {}),
        ...(cell ? { style: layout.title ? OWN.cellTitle : OWN.cell } : layout.title ? { style: OWN.title } : {}),
        ...(layout.pageBreak ? { pageBreakBefore: true } : {}), ...(layout.spacing ? { line: LINE_HEIGHT[layout.spacing] } : {}), ...(marked ? { list: marked } : {}),
        ...(layout.indent ? { indent: layout.indent * twips(INDENT_MM) } : {}), ...(layout.before === undefined ? {} : { before: layout.before }), ...(layout.after === undefined ? {} : { after: layout.after }),
      };
    });
  }

  private usualHalf(title: boolean, place: 'text' | 'cell') {
    const { text, cell, title: heading } = this.sizes;
    return title ? Math.round((place === 'cell' ? cell : text) * (heading / text)) : place === 'cell' ? cell : text;
  }

  private table(table: TableBlock) {
    const widths = table.align.map((_, column) => (this.room.textWidth * (table.widths?.[column] ?? 100 / table.align.length)) / 100);
    const merged = new Map(table.merges?.flatMap((merge) => Array.from({ length: merge.rows * merge.columns }, (_, index) => [`${merge.row + Math.floor(index / merge.columns)}:${merge.column + (index % merge.columns)}`, merge] as const)));
    const shades = new Map(table.shading?.map((item) => [`${item.row}:${item.column}`, item.color]));
    const formats = new Set(table.formats?.map((item) => `${item.row}:${item.column}`));
    const rows = table.rows.map((row, at) => row.flatMap((words, column) => {
      const merge = merged.get(`${at}:${column}`);
      // Cells joined across are one cell of the row; joined down, the words are in the first, the rows under it going on.
      if (merge && merge.column !== column) return [];
      const heading = table.header && at === 0;
      const top = merge ?? { row: at, column };
      const shading = shades.get(`${top.row}:${top.column}`) ?? (heading ? HEADER_SHADE : undefined);
      const span = merge?.columns ?? 1;
      const width = widths.slice(column, column + span).reduce((sum, value) => sum + value, 0);
      const align = table.align[column];
      const pictures = (below: boolean): WordParagraph[] => {
        const shown = table.pictures?.filter((picture) => picture.row === at && picture.column === column && Boolean(picture.below) === below) ?? [];
        const runs = shown.flatMap((picture): Run[] => {
          const found = this.pictures.get(picture.src);
          if (!found) { this.lost(picture.src, table.id, words); return []; }
          const wide = Math.min(picture.width, width - 2 * CELL_MM);
          return [{ picture: found.index, width: wide, height: wide / picture.ratio }];
        });
        return runs.length ? [{ runs, rtl: false, align: shown[0].align ?? align, style: OWN.cell, line: 'single' }] : [];
      };
      const [over, under] = [pictures(false), pictures(true)];
      // Without words, only a cell made ready for those to come keeps a line for them.
      const text = words || formats.has(`${at}:${column}`) || !(over.length + under.length) ? this.paragraphs(cellText(table, { row: at, column }), 0, { align, heading }) : [];
      return [{ paragraphs: [...over, ...text, ...under], width, span, ...(shading ? { shading } : {}), ...(merge && merge.rows > 1 ? { vMerge: merge.row === at ? 'restart' as const : 'continue' as const } : {}) }];
    }));
    this.writer.table({ rows, widths, heights: table.heights, borders: table.borders ?? 'all', header: table.header, rtl: this.rtl });
  }

  /** A block of the application, as the words it gives. */
  private extension(block: Extract<Block, { kind: 'extension' }>) {
    const known = defined(this.host.extensions, block.type);
    const words = known?.version === block.version ? known.text?.(block.data) : undefined;
    if (words === undefined) { this.notes.push({ kind: 'leftOut', near: block.type, blockId: block.id }); return; }
    this.notes.push({ kind: 'extension', near: words || block.type, blockId: block.id });
    if (!words) return;
    const { breakBefore, keepNext } = known?.layout?.(block.data) ?? {};
    const paragraphs = this.paragraphs({ paragraphs: words.replace(/\r\n?|[\u2028\u2029]/gu, '\n').split('\n') }, 0);
    paragraphs.forEach((paragraph, index) => this.writer.paragraph({ ...paragraph, ...(breakBefore && !index ? { pageBreakBefore: true } : {}), ...(keepNext ? { keepNext: true } : {}) }));
  }
}

/** The blocks no file can hold: unknown to the host, of another version, or with no words to give. */
function unwritten({ blocks }: EditorDocument, host: EditorHost): UnwrittenBlock[] {
  const locked = lockedBlocks({ blocks }, host);
  const known = new Set(locked.map((item) => item.blockId));
  return [...locked, ...blocks.flatMap((block): UnwrittenBlock[] => (block.kind === 'extension' && !known.has(block.id) && !defined(host.extensions, block.type)?.text ? [{ blockId: block.id, type: block.type, reason: 'unwritten' }] : []))];
}

/**
 * A document as a Word file (`.docx`), written here and sent nowhere. Only
 * what the document holds is in it: its words, tables, pictures without what
 * a camera or a program says in them, and its page. `notices` say what Word
 * has otherwise. Fails with a `DocxError`, or with the signal's reason once
 * cancelled.
 */
export async function exportDocx(document: EditorDocument, { host = {}, title, leaveOut, preparePicture, ...options }: ExportOptions = {}): Promise<ExportedDocx> {
  const { signal, onProgress } = options;
  stopIfCancelled(signal);
  const problems = checkDocument(document, host);
  if (problems.length) throw new DocxError('invalid', { problems });
  const blocks = leaveOut ? [] : unwritten(document, host);
  if (blocks.length) throw new DocxError('locked', { blocks });

  const page = document.page;
  const { textWidth } = pageGeometry(page);
  const writer = new Writer({ font: document.defaults?.font ?? USUAL.font, pt: document.defaults?.pt ?? USUAL.pt });
  const pictures = new Map<string, Placed>();
  const body = new DocumentWriter(document, host, writer, pictures);
  // Each picture once, at the widest it is shown.
  const wanted = new Map<string, number>();
  const want = (src: string, width: number) => wanted.set(src, Math.max(width, wanted.get(src) ?? 0));
  for (const block of document.blocks) {
    if (block.kind === 'image') want(block.src, ((block.width / 100) * textWidth * 100) / (100 - (block.crop ? block.crop.left + block.crop.right : 0)));
    else if (block.kind === 'table') for (const picture of block.pictures ?? []) want(picture.src, picture.width);
    else for (const src of assetsIn(block)) want(src, textWidth);
  }
  let done = 0;
  for (const [src, width] of wanted) {
    stopIfCancelled(signal);
    const found = await read(src, width);
    if (typeof found === 'string') body.missing.set(src, found);
    else pictures.set(src, { index: writer.picture({ type: found.type, bytes: found.bytes, ...(found.turn ? { turn: found.turn } : {}) }), ratio: found.ratio });
    onProgress?.((0.5 * ++done) / wanted.size);
  }
  stopIfCancelled(signal);

  async function read(src: string, width: number): Promise<{ type: 'png' | 'jpeg'; bytes: Uint8Array; turn?: Turn; ratio: number } | DocxNoticeKind> {
    let asset: Asset;
    try { asset = await loadAsset(src, host); } catch { return 'picture'; }
    let plain = plainPicture(asset.bytes);
    if ((!plain || plain.turn) && preparePicture) {
      const made = await preparePicture(asset, { width });
      plain = made && plainPicture(made.bytes);
    }
    const size = plain && pictureSize(plain.bytes);
    return plain && size ? { ...plain, ratio: size.width / size.height } : 'pictureFormat';
  }

  await work(body.write(), options, 0.5, 0.95);
  stopIfCancelled(signal);
  const rtl = directionOf(document.language) === 'rtl';
  const bytes = writer.build({ page, language: document.language, rtl, headerRtl: wayOf(page.header ?? '', false) === 'rtl', ...(title ? { title } : {}), firstHeader: host.firstPageHeader !== false });
  onProgress?.(1);
  return { bytes, notices: groupNotices(body.notes.map((note) => ({ ...note, near: excerpt(note.near) }))) };
}
