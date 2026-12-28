import { LINE_HEIGHT } from '../clipboard/look';
import { assetsIn, loadAsset, pictureSize, type Asset, type AssetBytes } from '../document/assets';
import { checkBlocks, checkDocument } from '../document/check';
import { directionOf, listStarts, naturalWay, wayOf } from '../document/direction';
import { copyJson, defined, lockedBlocks, type EditorHost } from '../document/host';
import { pageGeometry, paragraphIndents, type Block, type CellParagraphLayout, type EditorDocument, type ExtensionBlock, type ImageBlock, type ParagraphLayout, type TableBlock, type TextBlock, type TextRun } from '../document/model';
import { cellText } from '../text/cells';
import { textPieces } from '../text/edit';
import { DocxError, excerpt, groupNotices, stopIfCancelled, work, type DocxNotice, type DocxNoticeKind, type Steps, type UnwrittenBlock, type UnwrittenPicture, type WorkOptions } from './common';
import { Writer, type WordParagraph } from './package';
import { KEPT_TAG, KEPT_VARIABLE, blockWords, keptValue, type DocxExtensions } from './extensions';
import { plainPicture, type Turn } from '../document/plain';
import { drawingIn, withDrawing } from '../document/drawing';
import { paragraphRuns, type PictureRun, type Run, type RunStyle } from './runs';
import { CELL_MM, HEADER_SHADE, OWN, POINT_MM, USUAL, given, halfPoints, stepped } from './styles';

export interface ExportOptions extends WorkOptions {
  /** What the document's own blocks, pictures and mathematics are, as for an editor. */
  host?: EditorHost;
  /** What Word shows as the file's title. None: the file has none. */
  title?: string;
  /**
   * Blocks and pictures that cannot be put in the file are left out, and said
   * in `notices`. Without it they stop the export (`DocxError`, `locked` when
   * there are blocks, else `pictures`), with every one of them in its
   * `detail`: a file with something missing is never written unasked.
   *
   * Give back the `detail` the person agreed to rather than `true`: only what
   * it lists is then left out, and anything more (the document changed since)
   * stops the export again with the whole list.
   */
  leaveOut?: boolean | DocxOmissions;
  /** A picture that is neither a PNG nor a JPEG, or a photograph kept on its side, drawn again as one, `width` millimetres wide at most. Null leaves it out. */
  preparePicture?: (picture: Asset, wanted: { width: number }) => AssetBytes | null | Promise<AssetBytes | null>;
  /** What the application's blocks are written as, by their type: see `DocxExtension`. */
  extensions?: DocxExtensions;
}
export interface ExportedDocx { bytes: Uint8Array; notices: DocxNotice[] }
/** What a Word file would be written without, as a `DocxError` lists it. */
export interface DocxOmissions { blocks?: readonly UnwrittenBlock[]; pictures?: readonly UnwrittenPicture[] }

const blockMark = ({ blockId, reason, type, version, content }: UnwrittenBlock) => `${blockId}|${reason}|${type}|${version ?? ''}|${content ?? ''}`;
const pictureMark = ({ blockId, reason, near, asset, cell }: UnwrittenPicture) => `${blockId ?? ''}|${cell ? `${cell.row}:${cell.column}` : ''}|${asset}|${reason}|${near}`;
/** A short print of a text, the same each time (FNV-1a). */
function print(text: string) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
  return (hash >>> 0).toString(16).padStart(8, '0');
}
/** Which picture a source is, short enough to say: one held in the document by its length and print. */
const assetOf = (src: string) => (src.startsWith('data:') ? `data:${src.length}:${print(src)}` : src.length > 240 ? `${src.slice(0, 200)}…${print(src)}` : src);
/** Whether every one of `lost` was listed in `listed`, counted: two alike are two, and one agreed to is not the other. */
function within<T>(lost: readonly T[], listed: readonly T[], mark: (item: T) => string) {
  const left = new Map<string, number>();
  for (const item of listed) left.set(mark(item), (left.get(mark(item)) ?? 0) + 1);
  return lost.every((item) => {
    const count = left.get(mark(item)) ?? 0;
    left.set(mark(item), count - 1);
    return count > 0;
  });
}
/** Whether what would be left out was agreed to: all of it, or each one listed. */
function agreed(leaveOut: ExportOptions['leaveOut'], blocks: readonly UnwrittenBlock[], pictures: readonly UnwrittenPicture[]) {
  if (leaveOut === true) return true;
  if (!leaveOut) return !blocks.length && !pictures.length;
  return within(blocks, leaveOut.blocks ?? [], blockMark) && within(pictures, leaveOut.pictures ?? [], pictureMark);
}

type Placed = { index: number; /** Width over height, as it is shown. */ ratio: number };
/** Between a picture and the words beside it, in millimetres. */
const BESIDE_MM = 4;

/** A paragraph's indents in Word's twips, those it has: twentieths of the points it says. */
function indentTwips(layout: CellParagraphLayout): Pick<WordParagraph, 'indent' | 'end' | 'first'> {
  const { start, end, firstLine } = paragraphIndents(layout);
  const twentieths = (pt: number) => Math.round(pt * 20) || undefined;
  return given({ indent: twentieths(start), end: twentieths(end), first: twentieths(firstLine) });
}

class DocumentWriter {
  readonly notes: { kind: DocxNoticeKind; near: string; blockId?: string; asset?: string; cell?: { row: number; column: number } }[] = [];
  private readonly rtl: boolean;
  private readonly math: boolean;
  private readonly room: ReturnType<typeof pageGeometry>;
  private readonly sizes: ReturnType<typeof halfPoints>;
  private bullets: Record<'text' | 'cell', WordParagraph['list'] | null> = { text: null, cell: null };

  constructor(
    private readonly document: EditorDocument, private readonly host: EditorHost, private readonly writer: Writer, private readonly pictures: ReadonlyMap<string, Placed>,
    /** What the application gave for its blocks, by their id, and which of them it keeps. */
    private readonly written: ReadonlyMap<string, readonly Block[]>, private readonly keeping: ReadonlySet<string>,
  ) {
    this.rtl = directionOf(document.language) === 'rtl';
    this.math = host.math !== false;
    this.room = pageGeometry(document.page);
    this.sizes = halfPoints(document.defaults?.pt ?? USUAL.pt);
  }

  *write(): Steps<void> {
    const { blocks, page } = this.document;
    if (page.headerTable) this.writer.header(() => this.table(page.headerTable!));
    const starts = listStarts(blocks);
    for (let index = 0; index < blocks.length; index++) {
      yield index / blocks.length;
      index = this.block(blocks, starts, index);
    }
  }

  /** The block at `index`, and the next when it runs beside it: the index of the last one written. */
  private block(blocks: readonly Block[], starts: ReturnType<typeof listStarts>, index: number): number {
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
      if (block.over && block.inset) {
        // Anchored in the first paragraph of the words it stands over, with any other over them; or in one of its own.
        if (picture) this.over.push({ ...picture, over: { layer: block.over, x: (block.inset.left / 100) * this.room.textWidth, y: block.inset.top } });
        if (next?.kind !== 'text' && !(next?.kind === 'image' && next.over) && this.over.length) this.writer.paragraph({ runs: this.over.splice(0), rtl: false, align: 'left', style: OWN.gap, exact: 1 });
        return index;
      }
      if (beside && picture) { this.text(beside, starts[++index], picture); this.notes.push({ kind: 'wrappedPicture', near: beside.paragraphs.join(' '), blockId: block.id }); } else if (picture) this.writer.paragraph({
        runs: [picture], rtl: false, align: block.inset ? 'left' : block.align, line: 'single', after: CELL_MM / POINT_MM,
        // Where it stands freely: Word's indent, in its twips, and the room over it.
        ...(block.inset ? { indent: Math.round((block.inset.left / 100) * this.room.textWidth * (1440 / 25.4)), before: block.inset.top / POINT_MM } : {}),
      });
    }
    return index;
  }

  private near(block: Block): string {
    return block.kind === 'text' ? block.paragraphs.join(' ') : block.kind === 'table' ? block.rows.flat().join(' ') : '';
  }

  /** A picture as it is placed, what is cut from it kept out of sight; null, and said, when there is none to write. */
  private picture({ src, width, ratio, crop, wrap, align, id, foot, border }: ImageBlock): PictureRun | null {
    const found = this.pictures.get(src);
    if (!found) { this.lost(src, id, ''); return null; }
    const shown = (width / 100) * this.room.textWidth;
    return { picture: found.index, width: shown, height: shown / ratio, ...(crop ? { crop } : {}), ...(wrap && align !== 'center' ? { wrap: align } : foot ? { foot: align } : {}), ...(border ? { border } : {}) };
  }
  readonly missing = new Map<string, DocxNoticeKind>();
  private lost(src: string, blockId: string, near: string, cell?: { row: number; column: number }) { this.notes.push({ kind: this.missing.get(src) ?? 'picture', near, blockId, asset: assetOf(src), ...(cell ? { cell } : {}) }); }

  /** The pictures over the words that come next. */
  private readonly over: PictureRun[] = [];
  /** A text's paragraphs; `beside`: the picture they run beside. */
  private text(block: TextBlock, counted: number, beside?: PictureRun) {
    const paragraphs = this.paragraphs(block, counted);
    if (block.layout?.some(({ annotations }) => annotations && Object.keys(annotations).length)) this.notes.push({ kind: 'annotation', near: this.near(block), blockId: block.id });
    paragraphs[0].runs.unshift(...this.over.splice(0));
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
        const { pt, size, font, color, highlight, strike, script } = piece ?? {};
        const step = size && size !== 'normal' ? size : undefined;
        return {
          ...(pt ? { half: Math.round(pt * 2) } : step ? { half: stepped(step, usual), named: step } : {}), ...(piece?.bold || bold ? { bold: true } : {}), ...(piece?.italic ? { italic: true } : {}), ...(piece?.underline ? { underline: true } : {}),
          ...(font ? { font } : {}), ...(color ? { color } : {}), ...(highlight ? { highlight } : {}),
          ...(strike ? { strike: true } : {}), ...(script ? { vertAlign: script === 'super' ? 'superscript' as const : 'subscript' as const } : {}),
        };
      };
      const align = layout.align ?? cell?.align;
      return {
        runs: paragraphRuns(paragraph, pieces, styleOf, { rtl, math: this.math }), rtl, ...(align ? { align } : {}),
        ...(cell ? { style: layout.title ? OWN.cellTitle : OWN.cell } : layout.title ? { style: OWN.title } : {}),
        ...(layout.pageBreak ? { pageBreakBefore: true } : {}), ...(layout.keepNext ? { keepNext: true } : {}), ...(layout.lineSpacing ? ('pt' in layout.lineSpacing ? { exact: layout.lineSpacing.pt } : { lines: layout.lineSpacing.lines }) : layout.spacing ? { line: LINE_HEIGHT[layout.spacing] } : {}), ...(marked ? { list: marked } : {}),
        ...indentTwips(layout), ...(layout.tabs ? { tabs: layout.tabs } : {}), ...(layout.before === undefined ? {} : { before: layout.before }), ...(layout.after === undefined ? {} : { after: layout.after }),
      };
    });
  }

  private usualHalf(title: boolean, place: 'text' | 'cell') {
    const { text, cell, title: heading } = this.sizes;
    return title ? Math.round((place === 'cell' ? cell : text) * (heading / text)) : place === 'cell' ? cell : text;
  }

  private table(table: TableBlock) {
    const wide = this.room.textWidth * (table.placement?.width ?? 100) / 100;
    const widths = table.align.map((_, column) => (wide * (table.widths?.[column] ?? 100 / table.align.length)) / 100);
    const merged = new Map(table.merges?.flatMap((merge) => Array.from({ length: merge.rows * merge.columns }, (_, index) => [`${merge.row + Math.floor(index / merge.columns)}:${merge.column + (index % merge.columns)}`, merge] as const)));
    const shades = new Map(table.shading?.map((item) => [`${item.row}:${item.column}`, item.color]));
    const looks = new Map(table.cellLooks?.map((item) => [`${item.row}:${item.column}`, item]));
    const formats = new Set(table.formats?.map((item) => `${item.row}:${item.column}`));
    const rows = table.rows.map((row, at) => row.flatMap((words, column) => {
      const merge = merged.get(`${at}:${column}`);
      // Cells joined across are one cell of the row; joined down, the words are in the first, the rows under it going on.
      if (merge && merge.column !== column) return [];
      const heading = table.header && at === 0;
      const top = merge ?? { row: at, column };
      const shading = shades.get(`${top.row}:${top.column}`) ?? (heading && !table.look ? HEADER_SHADE : undefined);
      const span = merge?.columns ?? 1;
      const width = widths.slice(column, column + span).reduce((sum, value) => sum + value, 0);
      const align = table.align[column];
      const pictures = (below: boolean): WordParagraph[] => {
        const shown = table.pictures?.filter((picture) => picture.row === at && picture.column === column && Boolean(picture.below) === below) ?? [];
        const runs = shown.flatMap((picture): Run[] => {
          const found = this.pictures.get(picture.src);
          if (!found) { this.lost(picture.src, table.id, words, { row: picture.row, column: picture.column }); return []; }
          const wide = Math.min(picture.width, Math.max(1, width - 2 * CELL_MM));
          return [{ picture: found.index, width: wide, height: wide / picture.ratio }];
        });
        return runs.length ? [{ runs, rtl: false, align: shown[0].align ?? align, style: OWN.cell, line: 'single' }] : [];
      };
      const [over, under] = [pictures(false), pictures(true)];
      // Without words, only a cell made ready for those to come keeps a line for them.
      const text = words || formats.has(`${at}:${column}`) || !(over.length + under.length) ? this.paragraphs(cellText(table, { row: at, column }), 0, { align, heading }) : [];
      const { lines, vertical } = looks.get(`${top.row}:${top.column}`) ?? {};
      return [{
        paragraphs: [...over, ...text, ...under], width, span, ...(shading ? { shading } : {}), ...(vertical ? { vertical } : {}),
        // Of a cell joined down, each row has its sides, its first the line over it and its last the one under it.
        ...(lines ? { lines: { ...lines, ...(at > top.row ? { top: null } : {}), ...(merge && at < merge.row + merge.rows - 1 ? { bottom: null } : {}) } } : {}),
        ...(merge && merge.rows > 1 ? { vMerge: merge.row === at ? 'restart' as const : 'continue' as const } : {}),
      }];
    }));
    this.writer.table({ rows, widths, placement: table.placement, look: table.look, room: this.room.textWidth, heights: table.heights, borders: table.borders ?? 'all', header: table.header, rtl: this.rtl });
  }

  /** A block of the application, as the content it gives for Word, or else as its words; kept whole in the file when it asks. */
  private extension(block: ExtensionBlock) {
    const known = defined(this.host.extensions, block.type);
    const given = this.written.get(block.id);
    const words = given || known?.version !== block.version ? undefined : known.text?.(block.data);
    if (!given && words === undefined) { this.notes.push({ kind: 'leftOut', near: block.type, blockId: block.id }); return; }
    const content: readonly Block[] = given ?? (words ? [{ id: block.id, kind: 'text', paragraphs: words.replace(/\r\n?|[\u2028\u2029]/gu, '\n').split('\n') }] : []);
    const near = blockWords(content);
    this.notes.push({ kind: given ? 'extensionWritten' : 'extension', near: near || block.type, blockId: block.id });
    const write = () => {
      if (given) {
        const starts = listStarts(given);
        for (let index = 0; index < given.length; index++) index = this.block(given, starts, index);
        return;
      }
      const { breakBefore, keepNext } = known?.layout?.(block.data) ?? {};
      const paragraphs = content.length ? this.paragraphs(content[0] as TextBlock, 0) : [];
      paragraphs.forEach((paragraph, index) => this.writer.paragraph({ ...paragraph, ...(breakBefore && !index ? { pageBreakBefore: true } : {}), ...(keepNext ? { keepNext: true } : {}) }));
    };
    if (!this.keeping.has(block.id)) { write(); return; }
    this.notes.push({ kind: 'kept', near: near || block.type, blockId: block.id });
    this.writer.kept({ name: block.type, tag: `${KEPT_TAG}${block.id}`, variable: `${KEPT_VARIABLE}${block.id}`, value: keptValue(block, near) }, write);
  }
}

/** The blocks no file can hold: unknown to the host, of another version, or with neither content nor words to give. */
function unwritten({ blocks }: EditorDocument, host: EditorHost, written: ReadonlyMap<string, readonly Block[]>): UnwrittenBlock[] {
  const locked = lockedBlocks({ blocks }, host);
  const known = new Set(locked.map((item) => item.blockId));
  const byId = new Map(blocks.map((block) => [block.id, block]));
  /** What it is, besides its id. */
  const which = (id: string) => { const block = byId.get(id); return block?.kind === 'extension' ? { version: block.version, content: print(JSON.stringify(block.data)) } : {}; };
  return [
    ...locked.map((item): UnwrittenBlock => ({ ...item, ...which(item.blockId) })),
    ...blocks.flatMap((block): UnwrittenBlock[] => (block.kind === 'extension' && !known.has(block.id) && !written.has(block.id) && !defined(host.extensions, block.type)?.text ? [{ blockId: block.id, type: block.type, reason: 'unwritten', ...which(block.id) }] : [])),
  ];
}

/**
 * What the application gives for each of its blocks it knows, when it is text,
 * tables and pictures a document may hold. What fails, or is not that, is
 * left to the block's words.
 */
function writtenBlocks({ blocks }: EditorDocument, host: EditorHost, extensions: DocxExtensions): Map<string, readonly Block[]> {
  const written = new Map<string, readonly Block[]>();
  const locked = new Set(lockedBlocks({ blocks }, host).map((item) => item.blockId));
  for (const block of blocks) {
    const write = block.kind === 'extension' && !locked.has(block.id) ? Object.hasOwn(extensions, block.type) && extensions[block.type].write : undefined;
    if (!write || block.kind !== 'extension') continue;
    let given: unknown;
    try { given = write(copyJson(block.data), copyJson(block)); } catch { continue; }
    if (!Array.isArray(given) || !given.length || given.some((item: Block) => item?.kind === 'extension') || checkBlocks(given, host).length) continue;
    written.set(block.id, copyJson(given as Block[]));
  }
  return written;
}

/**
 * A document as a Word file (`.docx`), written here and sent nowhere. Only
 * what the document holds is in it: its words, tables, pictures without what
 * a camera or a program says in them, and its page. `notices` say what Word
 * has otherwise. Fails with a `DocxError`, or with the signal's reason once
 * cancelled.
 */
export async function exportDocx(document: EditorDocument, { host = {}, title, leaveOut, preparePicture, extensions = {}, ...options }: ExportOptions = {}): Promise<ExportedDocx> {
  const { signal, onProgress } = options;
  stopIfCancelled(signal);
  const problems = checkDocument(document, host);
  if (problems.length) throw new DocxError('invalid', { problems });
  const written = writtenBlocks(document, host, extensions);
  // Everything that would be missing is found before anything is asked: blocks, then pictures.
  const blocks = unwritten(document, host, written);

  const page = document.page;
  const { textWidth } = pageGeometry(page);
  const writer = new Writer({ font: document.defaults?.font ?? USUAL.font, pt: document.defaults?.pt ?? USUAL.pt });
  const pictures = new Map<string, Placed>();
  const keeping = new Set(document.blocks.flatMap((block) => (block.kind === 'extension' && Object.hasOwn(extensions, block.type) && extensions[block.type].keep && !lockedBlocks({ blocks: [block] }, host).length ? [block.id] : [])));
  const body = new DocumentWriter(document, host, writer, pictures, written, keeping);
  // Each picture once, at the widest it is shown.
  const wanted = new Map<string, number>();
  const want = (src: string, width: number) => wanted.set(src, Math.max(width, wanted.get(src) ?? 0));
  for (const picture of page.headerTable?.pictures ?? []) want(picture.src, picture.width);
  for (const block of [...document.blocks, ...Array.from(written.values()).flat()]) {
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
    // Keep only the validated shape description. Never carry arbitrary PNG metadata into Word.
    if (plain?.type === 'png') {
      const drawing = drawingIn(asset.bytes);
      if (drawing) plain = { type: 'png', bytes: withDrawing(plain.bytes, drawing) };
    }
    if ((!plain || plain.turn) && preparePicture) {
      const made = await preparePicture(asset, { width });
      plain = made && plainPicture(made.bytes);
    }
    const size = plain && pictureSize(plain.bytes);
    return plain && size ? { ...plain, ratio: size.width / size.height } : 'pictureFormat';
  }

  await work(body.write(), options, 0.5, 0.95);
  stopIfCancelled(signal);
  const lost = body.notes.flatMap(({ kind, blockId, near, asset, cell }): UnwrittenPicture[] => (kind === 'picture' || kind === 'pictureFormat' ? [{ ...(blockId ? { blockId } : {}), near: excerpt(near), reason: kind, asset: asset ?? '', ...(cell ? { cell } : {}) }] : []));
  if (!agreed(leaveOut, blocks, lost)) throw new DocxError(blocks.length ? 'locked' : 'pictures', { blocks, pictures: lost });
  const rtl = directionOf(document.language) === 'rtl';
  const bytes = writer.build({ page, language: document.language, rtl, headerRtl: wayOf(page.header ?? '', false) === 'rtl', ...(title ? { title } : {}), firstHeader: host.firstPageHeader !== false });
  onProgress?.(1);
  return { bytes, notices: groupNotices(body.notes.map(({ asset: _asset, cell: _cell, ...note }) => ({ ...note, near: excerpt(note.near) }))) };
}
