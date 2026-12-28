import { encodeAsset, pictureSize, type Asset, type AssetBytes } from '../document/assets';
import { checkBlocks, checkDocument } from '../document/check';
import { directionOf } from '../document/direction';
import { DEFAULT_LIMITS, copyJson, randomId, resolveAsset, type EditorHost } from '../document/host';
import { SCHEMA_VERSION, pageGeometry, type Block, type DocumentPage, type EditorDocument, type ExtensionBlock, type ImageCrop } from '../document/model';
import { KEPT_VARIABLE, blockWords, fingerprint, readKept, type DocxExtensions } from './extensions';
import { BlockWriter, toBlocks, usualLook, type PictureUse, type Ready } from './blocks';
import { DEFAULT_DOCX_LIMITS, DocxError, excerpt, groupNotices, share, stopIfCancelled, work, type DocxLimits, type DocxNotice, type DocxNoticeKind, type Steps, type WorkOptions } from './common';
import { DocumentReader, complexScript, isParagraph, type Entry, type TableEntry, type GapKind, type Note, type PictureLookup } from './reader';
import { withTurn, type Turn } from '../document/plain';
import { themeColors } from './shape';
import { otherSheet, pageOf, pageSections, sheetOfSection } from './page';
import { OWN, USUAL, readLists, readStyles, readTheme, type Styles } from './styles';
import { child, elements, find, onOff, parsePart, type XmlNode } from './xml';
import { listFiles, refuseOther, unpack, type PackedFile } from './zip';

/** A picture of the file once the host has read it: its bytes, or a reference of its own. */
export type PreparedPicture = AssetBytes | string | null;
/** Where a picture goes: how wide it is shown, in millimetres. `crop`: cut from it for good, for a cell's picture keeps nothing out of sight. */
export interface PictureWanted { width: number; crop?: ImageCrop }

export interface ImportOptions extends WorkOptions {
  /** What the document it makes must suit: its limits, the pictures it takes, its ids, its mathematics. */
  host?: EditorHost;
  /**
   * The document the blocks go into. They are then read in its language and
   * for its sheet, and its page, language and defaults stay. None: a document
   * of its own, with the file's.
   */
  into?: Pick<EditorDocument, 'language' | 'page' | 'defaults'>;
  limits?: Partial<DocxLimits>;
  /**
   * A picture made ready to keep: drawn again smaller, or stored by the host.
   * Null leaves it out. None: PNG, JPEG and WebP pictures are kept as they
   * are in the document itself, when they are not too large for it.
   */
  preparePicture?: (picture: Asset, wanted: PictureWanted) => PreparedPicture | Promise<PreparedPicture>;
  /** What is written where something cannot be drawn: « […] ». */
  mark?: (kind: GapKind) => string;
  /** How the application's blocks the editor kept in a file come back when changed in Word, by their type: see `DocxExtension`. */
  extensions?: DocxExtensions;
}
/** A picture the document refers to, by the `src` it has there. */
export type ImportedAsset = Asset & { src: string };
export interface ImportedDocx {
  /** A proposal: nothing is changed until the application puts it, or its blocks, in its own document. */
  document: EditorDocument;
  assets: ImportedAsset[];
  notices: DocxNotice[];
}

const RELATED = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MACRO = /(?:^|\/)vbaProject\.bin$|macroEnabled/iu;
const PICTURE_TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', jpe: 'image/jpeg', jfif: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp' };

/** The relationships of a part: what each id names, in the file or out of it. */
function relationsOf(root: XmlNode | undefined, from: string) {
  return new Map(elements(find(root, 'Relationships')).map((node) => {
    const target = node.attrs.Target ?? '';
    const path = (target.startsWith('/') ? target.slice(1) : `${from.slice(0, from.lastIndexOf('/') + 1)}${target}`).split('/')
      .reduce<string[]>((parts, part) => (part === '..' ? parts.slice(0, -1) : part === '.' ? parts : [...parts, part]), []).join('/');
    return [node.attrs.Id, { type: (node.attrs.Type ?? '').replace('http://purl.oclc.org/ooxml/officeDocument/relationships', RELATED), path, external: node.attrs.TargetMode === 'External' }] as const;
  }));
}
const related = (kind: string) => `${RELATED}/${kind}`;

type ReadFile = {
  header?: TableEntry; entries: Entry[]; notes: (Note | { kind: DocxNoticeKind; near: string })[]; page: DocumentPage; rtl: boolean; styles: Styles; pictures: PackedPicture[];
  /** The entries in a control the editor marked, and what the file kept of the editor's, by name. */
  kept: ReadonlyMap<Entry, string>; variables: ReadonlyMap<string, string>;
};
type PackedPicture = { mediaType: string; turn?: Turn } & ({ file: PackedFile } | { drawn: () => Uint8Array });

/** The file read up to its pictures, which are only looked for. */
function* readFile(bytes: Uint8Array, limits: DocxLimits, host: EditorHost, mark: (kind: GapKind) => string, includeHeader: boolean): Steps<ReadFile> {
  if (bytes.byteLength > limits.fileBytes) throw new DocxError('tooLarge');
  refuseOther(bytes);
  const files = listFiles(bytes, limits);
  if (Array.from(files.keys()).some((name) => MACRO.test(name))) throw new DocxError('macro');
  /** A part of the file, read in its share of the work. */
  function* part(name: string | undefined, from: number, to = from): Steps<XmlNode | undefined> {
    const file = name === undefined ? undefined : files.get(name);
    if (!file) return undefined;
    if (file.size > limits.partBytes) throw new DocxError('tooLarge');
    const content = yield* share(unpack(bytes, file), from, from + (to - from) / 4);
    return yield* share(parsePart(content, limits), from + (to - from) / 4, to);
  }
  const types = yield* part('[Content_Types].xml', 0);
  if (types && elements(find(types, 'Types')).some((node) => MACRO.test(node.attrs.ContentType ?? ''))) throw new DocxError('macro');
  // Word names its main part as it likes: « word/document.xml », and online « word/document2.xml ».
  const main = Array.from(relationsOf(yield* part('_rels/.rels', 0), '').values()).find((item) => item.type === related('officeDocument') && !item.external)?.path ?? 'word/document.xml';
  const folder = main.slice(0, main.lastIndexOf('/') + 1);
  const relations = relationsOf(yield* part(`${folder}_rels/${main.slice(folder.length)}.rels`, 0), main);
  const named = (kind: string) => Array.from(relations.values()).find((item) => item.type === related(kind) && !item.external)?.path ?? `${folder}${kind === 'theme' ? 'theme/theme1' : kind}.xml`;
  const body = find(yield* part(main, 0, 0.4), 'w:body');
  if (!body) throw new DocxError('notDocx');
  const theme = yield* part(named('theme'), 0.4);
  const styles = readStyles(yield* part(named('styles'), 0.4), readTheme(theme));
  const lists = readLists(yield* part(named('numbering'), 0.4));

  const pictures: PackedPicture[] = [];
  const known = new Map<string, number | 'pictureFormat' | 'pictureSize' | 'picture'>();
  const lookup = (local: typeof relations): PictureLookup => (id, turn) => {
    const found = local.get(id);
    if (!found) return 'picture';
    if (found.external) return 'linkedPicture';
    const key = JSON.stringify([found.path, turn]);
    let result = known.get(key);
    if (result === undefined) {
      const file = files.get(found.path);
      const mediaType = PICTURE_TYPES[found.path.split('.').pop()?.toLowerCase() ?? ''];
      result = !file ? 'picture' : !mediaType ? 'pictureFormat' : file.size > limits.pictureBytes ? 'pictureSize' : pictures.push({ file, mediaType, ...(turn ? { turn } : {}) }) - 1;
      known.set(key, result);
    }
    return result;
  };
  const sections = pageSections(body);
  const { margins, ...sheet } = sheetOfSection(sections[0]);
  const geometry = pageGeometry({ ...sheet, ...(margins ? { margins } : {}) });
  const budget = { left: limits.elements * 2 };
  const shared = { styles, lists, colors: themeColors(theme), sheet: { width: geometry.textWidth, page: geometry.width, left: geometry.margins.left, height: geometry.textHeight, top: geometry.margins.top }, limits: { ...DEFAULT_LIMITS, ...host.limits }, mark, budget };
  const reader = new DocumentReader({
    shape(drawn) {
      if (pictures.length >= (host.limits?.pictures ?? DEFAULT_LIMITS.pictures)) throw new DocxError('tooLong');
      return pictures.push({ drawn, mediaType: 'image/png' }) - 1;
    },
    ...shared, pictures: lookup(relations),
  });
  yield* share(reader.read(body, sections), 0.4, 0.9);

  const running = new Map<string, XmlNode | undefined>();
  for (const [id, item] of relations) if (!item.external && (item.type === related('header') || item.type === related('footer'))) running.set(id, yield* part(item.path, 0.9));
  const { page, notes } = pageOf(sections, styles, (id) => running.get(id));
  // A header uses its own relationship namespace, even when both parts have an rId1.
  let header: TableEntry | undefined;
  const ref = elements(sections[0]).find(node => node.name === 'w:headerReference' && (node.attrs['w:type'] ?? 'default') === 'default');
  const id = ref?.attrs['r:id'] ?? '';
  const source = find(running.get(id), 'w:hdr');
  const path = relations.get(id)?.path;
  if (includeHeader && source && path && child(source, 'w:tbl') && !find(source, 'w:fldChar') && !find(source, 'w:fldSimple')) {
    const split = path.lastIndexOf('/') + 1;
    const local = relationsOf(yield* part(path.slice(0, split) + '_rels/' + path.slice(split) + '.rels', 0.9), path);
    const head = new DocumentReader({ ...shared, pictures: lookup(local) });
    yield* share(head.read(source, []), 0.9, 0.95);
    const content = head.entries.filter(entry => !isParagraph(entry) || entry.pieces.some(piece => piece.text.trim()));
    if (content.length === 1 && content[0].type === 'table') {
      header = content[0];
      const offset = Number(child(sections[0], 'w:pgMar')?.attrs['w:header']) * 25.4 / 1440;
      if (offset >= 0 && offset <= 100) page.headerOffset = Math.round(offset * 10) / 10;
      const warning = notes.findIndex(note => note.kind === 'running' && note.near === page.header);
      if (warning >= 0) notes.splice(warning, 1);
      reader.notes.push(...head.notes);
    }
  }
  const other = otherSheet(sections);
  const variables = new Map<string, string>();
  for (const item of elements(find(yield* part(named('settings'), 0.95), 'w:docVars'))) {
    const name = item.name === 'w:docVar' ? item.attrs['w:name'] : undefined;
    if (name?.startsWith(KEPT_VARIABLE) && item.attrs['w:val'] !== undefined) variables.set(name.slice(KEPT_VARIABLE.length), item.attrs['w:val']);
  }
  if (other >= 0) notes.unshift({ kind: 'pageMixed', near: reader.sectionWords[other] ?? '' });
  return { header, entries: reader.entries.filter((entry): entry is Entry => entry.type !== 'column'), notes: [...notes, ...reader.notes], page, rtl: onOff(child(sections[0], 'w:bidi')) === true, styles, pictures, kept: reader.kept, variables };
}

/** The language most of its words are in, as the file names it. */
function languageOfFile({ entries, rtl, styles: { language, languageCs } }: ReadFile, own: boolean): string {
  let [right, left] = [0, 0];
  const count = (paragraphs: Extract<Entry, { type: 'paragraph' }>[]) => {
    for (const { pieces } of paragraphs) for (const { text, props } of pieces) if (complexScript(text, props)) right += text.length; else left += text.length;
  };
  count(entries.filter(isParagraph));
  for (const entry of entries) if (entry.type === 'table') count(entry.cells.flat(2));
  const said = (value: string | undefined) => (value && /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u.test(value) ? value : undefined);
  // The editor's own files say it, whatever their words.
  if (own ? rtl : right > left) return said(languageCs) ?? 'ar';
  return said(language) ?? 'und';
}

/**
 * The blocks of the application the editor kept in the file, back whole when
 * their words are as they were written; when not, read again by their
 * handler, or left as the words Word has now, and said. A kept block of a
 * type this host does not know comes back too, kept as it is.
 */
function restoreKept(blocks: readonly Block[], marks: ReadonlyMap<Block, string>, variables: ReadonlyMap<string, string>, { host, extensions, newId, notes }: {
  host: EditorHost; extensions: DocxExtensions; newId: () => string; notes: { kind: DocxNoticeKind; near: string; blockId?: string }[];
}): Block[] {
  if (!marks.size) return [...blocks];
  const result: Block[] = [];
  for (let index = 0; index < blocks.length;) {
    const mark = marks.get(blocks[index]);
    if (mark === undefined) { result.push(blocks[index++]); continue; }
    let end = index;
    while (end < blocks.length && marks.get(blocks[end]) === mark) end++;
    const group = blocks.slice(index, end);
    index = end;
    const words = blockWords(group);
    const saved = readKept(variables.get(mark.slice(mark.indexOf(':') + 1)));
    const handler = saved && Object.hasOwn(extensions, saved.type) ? extensions[saved.type] : undefined;
    let data = saved && fingerprint(words) === saved.words ? saved.data : undefined;
    if (saved && data === undefined && handler?.read) {
      try { data = handler.read(copyJson(saved.data), copyJson(group)) ?? undefined; } catch { data = undefined; }
      if (data !== undefined) notes.push({ kind: 'extensionRead', near: words || saved.type });
    }
    const block: ExtensionBlock | null = saved && data !== undefined ? { id: newId(), kind: 'extension', type: saved.type, version: saved.version, data: copyJson(data) } : null;
    // What the file says is checked as any block: one this host does not know is kept as it is.
    if (block && !checkBlocks([block], host).some((problem) => problem.code !== 'locked')) result.push(block);
    else { result.push(...group); notes.push({ kind: 'extensionChanged', near: words || saved?.type || '' }); }
  }
  return result;
}

/**
 * A Word file (`.docx`) as a document, read here and sent nowhere: its
 * paragraphs, tables, pictures and page, with what it loses or changes said in
 * `notices`. Nothing outside the file is fetched. Fails with a `DocxError`, or
 * with the signal's reason once cancelled.
 */
export async function importDocx(file: Uint8Array | ArrayBuffer, { host = {}, into, limits: given, preparePicture, mark = () => '[…]', extensions = {}, ...options }: ImportOptions = {}): Promise<ImportedDocx> {
  const bytes = file instanceof Uint8Array ? file : new Uint8Array(file);
  const limits: DocxLimits = { ...DEFAULT_DOCX_LIMITS, ...given };
  const { signal } = options;
  const read = await work(readFile(bytes, limits, host, mark, !into), options, 0, 0.5);
  const { styles, pictures } = read;
  const entries = !into && read.header ? [...read.entries, read.header] : read.entries;
  const notes: { kind: DocxNoticeKind; near: string; blockId?: string }[] = [];

  const own = styles.byId.has(OWN.document);
  const usual = usualLook(read.entries, styles, own);
  const language = into?.language ?? languageOfFile(read, own);
  const page = into?.page ?? read.page;
  const look = { usual, own, rightToLeft: directionOf(language) === 'rtl', math: host.math !== false, room: pageGeometry(page), newId: host.newId ?? randomId };

  // What the pictures are wanted for, each once at each size; then the blocks, with the pictures there are.
  const uses = new Map<string, PictureUse & { near: string }>();
  const keyOf = ({ picture, width, crop }: PictureUse) => JSON.stringify([picture, Math.ceil(width / 20), crop]);
  if (pictures.length) {
    await work(toBlocks(entries, new BlockWriter({ ...look, newId: () => 'b' }), (use, near) => {
      const key = keyOf(use);
      const known = uses.get(key);
      uses.set(key, { ...use, near, width: Math.max(use.width, known?.width ?? 0) });
      return null;
    }), options, 0.5, 0.55);
  }
  const assets = new Map<string, ImportedAsset>();
  const ready = new Map<string, Ready>();
  const refused = new Map<string, DocxNoticeKind>();
  let drawn = 0;
  for (const [key, use] of uses) {
    stopIfCancelled(signal);
    const found = await prepared(use);
    if (typeof found === 'string') refused.set(key, found); else ready.set(key, found);
    options.onProgress?.(0.55 + (0.35 * ++drawn) / uses.size);
  }
  stopIfCancelled(signal);

  async function prepared(use: PictureUse & { near: string }): Promise<NonNullable<Ready> | DocxNoticeKind> {
    const packed = pictures[use.picture];
    const { mediaType, turn } = packed;
    let content: Uint8Array;
    try { content = 'drawn' in packed ? packed.drawn() : await work(unpack(bytes, packed.file), { signal }); } catch (error) { if (error instanceof DocxError) return 'picture'; throw error; }
    if (content.length > limits.pictureBytes) return 'pictureSize';
    const turned = withTurn(content, turn);
    if (turned) content = turned; else notes.push({ kind: 'turnedPicture', near: use.near });
    const size = pictureSize(content);
    if (!size) return 'picture';
    if (Math.max(size.width, size.height) > limits.pictureSide || size.width * size.height > limits.picturePixels) return 'pictureSize';
    const asset: Asset = { mediaType, bytes: content, ...size };
    const made = preparePicture ? await preparePicture(asset, { width: use.width, ...(use.crop ? { crop: use.crop } : {}) }) : /^image\/(?:png|jpeg|webp)$/u.test(mediaType) ? asset : null;
    if (!made) return preparePicture ? 'picture' : 'pictureFormat';
    const src = typeof made === 'string' ? made : encodeAsset(made);
    if (src.length > (host.limits?.assetCharacters ?? DEFAULT_LIMITS.assetCharacters)) return 'pictureSize';
    if (resolveAsset(src, host) === null) return 'pictureFormat';
    const shown = (typeof made === 'string' ? null : pictureSize(made.bytes)) ?? size;
    if (!assets.has(src)) assets.set(src, typeof made === 'string' ? { ...asset, src } : { ...made, ...shown, src });
    return { src, ratio: shown.width / shown.height, ...(use.crop && preparePicture ? { cropped: true } : {}) };
  }

  const writer = new BlockWriter(look);
  const marks = new Map<Block, string>();
  const made = await work(toBlocks(entries, writer, (use, near) => {
    const key = keyOf(use);
    const why = refused.get(key);
    if (why) notes.push({ kind: why, near });
    return ready.get(key) ?? null;
  }, { of: read.kept, blocks: marks }), options, 0.9, 0.98);
  if (!into && read.header) {
    const header = made.pop();
    if (header?.kind === 'table') page.headerTable = header;
  }
  const blocks = restoreKept(made, marks, read.variables, { host, extensions, newId: look.newId, notes });
  if (!blocks.some((block) => block.kind !== 'text' || block.paragraphs.some((paragraph) => paragraph.trim()))) throw new DocxError('empty');

  const defaults = into ? into.defaults : {
    ...(usual.font && usual.font !== USUAL.font ? { font: usual.font } : {}), ...(usual.half === USUAL.pt * 2 ? {} : { pt: usual.half / 2 }),
  };
  const document: EditorDocument = { schemaVersion: SCHEMA_VERSION, language, page, ...(defaults && Object.keys(defaults).length ? { defaults } : {}), blocks };
  const problems = checkDocument(document, host);
  if (problems.length) throw new DocxError(problems.some((problem) => problem.code === 'limit') ? 'tooLong' : 'invalid', { problems });
  const said = read.notes.map(({ kind, near, ...note }) => { const blockId = 'entry' in note && note.entry ? writer.placed.get(note.entry) : undefined; return { kind, near: excerpt(near), ...(blockId === undefined ? {} : { blockId }) }; });
  const notices = groupNotices([...said, ...writer.notes.map((note) => ({ ...note, near: excerpt(note.near) })), ...notes.map((note) => ({ ...note, near: excerpt(note.near) }))]);
  const used = new Set(blocks.flatMap((block) => (block.kind === 'image' ? [block.src] : block.kind === 'table' ? block.pictures?.map((picture) => picture.src) ?? [] : [])));
  if (!into) for (const picture of page.headerTable?.pictures ?? []) used.add(picture.src);
  options.onProgress?.(1);
  return { document, assets: Array.from(assets.values()).filter((asset) => used.has(asset.src)), notices };
}
