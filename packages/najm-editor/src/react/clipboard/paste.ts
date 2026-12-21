import { clipboardText, type ClipboardText } from '../../clipboard/write';
import { copySelection } from '../../commands/commands';
import type { DocumentContent } from '../../commands/content';
import { assetsIn } from '../../document/assets';
import { DEFAULT_LIMITS } from '../../document/host';
import { pageGeometry, type Block, type EditorDocument, type ImageBlock } from '../../document/model';
import type { DocumentSelection } from '../../document/selection';
import { sameSelection } from '../../history/history';
import { plainText } from '../../text/edit';
import { directionOf } from '../../document/direction';
import type { EditorSession } from '../session';
import { lookOf, withDestinationLook } from './merge';
import { COPY_MARK, readHtml, type PasteNotice, type ReadPaste } from './html';
import { PIXEL_MM, embeddedPicture, preparePicture, type PastedPicture } from './pictures';

// ---------------------------------------------------------------------------
// Copied
// ---------------------------------------------------------------------------

/**
 * The last copy made by an editor of this page, whole: a host's blocks, a
 * picture's own file. The clipboard holds its name with what other programs
 * read, and it is found by that name only, with the words it was copied with,
 * for half an hour. Anyone can write to a clipboard: what one says is never
 * taken for a document.
 */
type Copy = { name: string; words: string; content: DocumentContent; at: number };
const COPIES = new Map<'last', Copy>();
const KEPT_MS = 30 * 60_000;
/** Words alone: programs change the spaces and line breaks between them. */
const bare = (text: string) => text.replace(/\s+/gu, '');

function keepCopy(content: DocumentContent, { plain, html }: ClipboardText): string {
  const name = Array.from(crypto.getRandomValues(new Uint32Array(4)), (part) => part.toString(36)).join('');
  COPIES.set('last', { name, words: bare(plain), content, at: Date.now() });
  return `<div ${COPY_MARK}="${name}">${html}</div>`;
}
function copyNamed(html: string, plain: string): DocumentContent | null {
  const name = new RegExp(`${COPY_MARK}="([a-z0-9]+)"`, 'u').exec(html)?.[1];
  const copy = COPIES.get('last');
  return name && copy?.name === name && copy.words === bare(plain) && Date.now() - copy.at < KEPT_MS ? copy.content : null;
}

/** Puts what is selected on the clipboard. False when that is nothing. */
export function copyOut({ document, options: { host } }: EditorSession, data: DataTransfer, at: DocumentSelection | null): boolean {
  const copied = copySelection(document, at, host);
  if (!copied?.content.blocks.length) return false;
  const text = clipboardText(copied.content, host, { pt: document.defaults?.pt, width: pageGeometry(document.page).textWidth });
  data.setData('text/plain', text.plain);
  data.setData('text/html', keepCopy(copied.content, text));
  return true;
}

// ---------------------------------------------------------------------------
// Pasted
// ---------------------------------------------------------------------------

export type PasteOptions = {
  /** Keeps a picture in the host's own store and gives the `src` the document refers to it by. None: in the document itself. */
  storePicture?: (picture: Blob) => Promise<string>;
  /** Told of a picture it stored that nothing holds any more: not the document, a step that can be undone or redone, nor the last copy. */
  releasePicture?: (src: string) => void;
  /** Asked before a paste that loses something. None: the editor asks. */
  confirmPaste?: (notices: readonly PasteNotice[]) => boolean | Promise<boolean>;
};
const MM = { min: 1, max: 1000 };
const ratioOf = (ratio: number) => Math.min(20, Math.max(0.05, ratio));

/**
 * What is pasted in one editor. A selection is written over once all that
 * takes its place is read, agreed to and checked; until then, and when any of
 * it fails, the document and its steps are as they were.
 */
export class Paster {
  /** What the editor is asking about, for its own dialog. */
  asking: { notices: readonly PasteNotice[]; answer: (yes: boolean) => void } | null = null;
  /** Ctrl+Shift+V: the words alone, whatever else is there. */
  plain = false;
  /** « Use the destination's formatting »: the words keep their emphasis and take the caret's font, size and colour. Once. */
  merge = false;
  /** What the host stored for this editor, until it is told that nothing holds it. */
  private readonly stored = new Set<string>();
  private going: { document: EditorDocument; generation: number; stopped: boolean } | null = null;

  constructor(private readonly session: EditorSession, public options: PasteOptions, private readonly render: () => void) {}

  /** A paste still being read or asked about is given up. */
  cancel() {
    if (!this.going) return;
    this.going.stopped = true;
    this.going = null;
    this.asking?.answer(false);
  }

  /** After each draw. */
  changed() {
    this.release();
    // The document changed under it: what was to be replaced is no longer what was chosen.
    if (!this.going || (this.going.document === this.session.document && this.going.generation === this.session.generation)) return;
    this.cancel();
    this.session.refuse({ reason: 'stale', problems: [] });
  }

  private release() {
    const { stored, session } = this;
    if (!stored.size || this.going) return;
    const history = session.getHistory();
    const copy = COPIES.get('last');
    const held = new Set([session.document, ...history.past.map((step) => step.document), ...history.future.map((step) => step.document), ...(copy && Date.now() - copy.at < KEPT_MS ? [copy.content] : [])]
      .flatMap(({ blocks }) => blocks.flatMap(assetsIn)));
    for (const src of [...stored]) {
      // A host that keeps the steps knows alone what they hold.
      if (held.has(src)) { if (session.hostKeepsSteps) stored.delete(src); continue; }
      stored.delete(src);
      this.options.releasePicture?.(src);
    }
  }

  /** A picture's file, read and stored, put at `at`. */
  async insertPicture(file: Blob, at: DocumentSelection | null): Promise<boolean> {
    const { session } = this;
    this.cancel();
    if (session.options.readOnly || !at) return false;
    const going = this.going = { document: session.document, generation: session.generation, stopped: false };
    const { assetCharacters } = { ...DEFAULT_LIMITS, ...session.options.host.limits };
    const own = await this.store({ file, width: null, ratio: null }, assetCharacters).catch(() => null);
    if (going.stopped) { this.release(); return false; }
    this.going = null;
    if (!own) { session.refuse({ reason: 'unreadable', problems: [] }); this.release(); return false; }
    const insert = { type: 'insertImage', src: own.src, ratio: ratioOf(own.width / own.height), width: own.width * PIXEL_MM } as const;
    // Read while the reader went on elsewhere (a large photo on a phone): the picture goes where it was
    // asked for, and what they have selected since stays selected.
    const since = session.selection;
    const result = session.result(insert, at);
    const done = session.commit(since && !sameSelection(since, at) && result.status === 'done' ? { ...result, selection: since } : result);
    if (!done) this.release();
    return done;
  }

  paste(data: DataTransfer, at: DocumentSelection | null) {
    const { session, plain: plainOnly, merge } = this;
    this.plain = false;
    this.merge = false;
    // Where it goes, as it is now: its words' font, size and colour.
    const look = merge ? lookOf(session.state().text?.style ?? {}) : null;
    const shaped = (content: DocumentContent) => (look ? withDestinationLook(content, look) : content);
    this.cancel();
    if (session.options.readOnly) return;
    const [plain, html, rtf] = ['text/plain', 'text/html', 'text/rtf'].map((type) => data.getData(type));
    if (plainOnly || (plain && !html && !data.files.length)) {
      const text = plainText(plain).replaceAll('\v', '\u2028');
      if (text) session.run({ type: 'insertText', text, pasted: true }, at);
      else session.refuse({ reason: 'empty', problems: [] });
      return;
    }
    const own = copyNamed(html, plain);
    if (own) {
      const result = session.result({ type: 'insertContent', content: shaped(own) }, at);
      // Copied from an editor of another host: blocks or pictures this one does not know are read as any program's.
      if (result.status !== 'refused' || (result.reason !== 'locked' && result.reason !== 'invalid')) { session.commit(result); return; }
    }
    const { document, options: { host } } = session;
    const limits = { ...DEFAULT_LIMITS, ...host.limits };
    const alone = plain.trim() ? null : pictureAlone(html, data.files);
    const read: ReadPaste = alone ? {
      content: { blocks: [{ id: 'picture', kind: 'image', src: '', width: 100, ratio: 1, align: directionOf(document.language) === 'rtl' ? 'right' : 'left' }] },
      pictures: [{ blockId: 'picture', picture: { file: alone, width: null, ratio: null } }], notices: [],
    } : readHtml({ html, plain, rtf, files: data.files.length > 0 }, {
      textWidth: pageGeometry(document.page).textWidth, rightToLeft: directionOf(document.language) === 'rtl',
      tableRows: limits.tableRows, tableColumns: limits.tableColumns, paragraphs: limits.paragraphs,
    });
    if (!read.content) session.refuse({ reason: read.notices.includes('objects') ? 'unreadable' : 'empty', problems: [] });
    else if (!read.pictures.length && !read.notices.length) session.run({ type: 'insertContent', content: shaped(read.content) }, at);
    else void this.finish({ ...read, content: shaped(read.content) }, at, limits.assetCharacters);
  }

  private async finish(read: ReadPaste, at: DocumentSelection | null, assetCharacters: number) {
    await this.put(read, at, assetCharacters);
    this.release();
  }

  private async put({ content, pictures, notices }: ReadPaste, at: DocumentSelection | null, assetCharacters: number) {
    const { session } = this;
    const going = this.going = { document: session.document, generation: session.generation, stopped: false };
    const { blocks, missing } = await withPictures(content!.blocks, pictures, (picture) => this.store(picture, assetCharacters), session.document);
    if (going.stopped) return;
    const said = missing && !notices.includes('objects') ? [...notices, 'objects' as const] : notices;
    if (!blocks.length) { this.going = null; session.refuse({ reason: 'unreadable', problems: [] }); return; }
    const agreed = !said.length || await this.ask(said);
    if (going.stopped) return;
    this.going = null;
    if (!agreed) { session.focus(at); return; }
    session.run({ type: 'insertContent', content: { ...content!, blocks } }, at);
  }

  private async store({ file }: PastedPicture, limit: number) {
    const { storePicture } = this.options;
    const { src, width, height } = await preparePicture(file, limit, document);
    if (!storePicture) return { src, width, height };
    const kept = await storePicture(embeddedPicture(src)!);
    this.stored.add(kept);
    return { src: kept, width, height };
  }

  private async ask(notices: readonly PasteNotice[]): Promise<boolean> {
    const { confirmPaste } = this.options;
    if (confirmPaste) { try { return await confirmPaste(notices); } catch { return false; } }
    return new Promise((resolve) => {
      this.asking = { notices, answer: (yes) => { this.asking = null; this.render(); resolve(yes); } };
      this.render();
    });
  }
}

/** A picture copied on its own: a screenshot, a browser's « Copy image », one copied in Word. */
function pictureAlone(html: string, files: FileList): Blob | null {
  const file = Array.from(files).find((item) => item.type.startsWith('image/'));
  return file ?? embeddedPicture(/<img\b[^>]*?\bsrc\s*=\s*["']?(data:image\/[^"'>]+)/iu.exec(html)?.[1].trim() ?? '');
}

type Stored = { src: string; width: number; height: number };
/** The blocks with their pictures, at the size they were shown; those that cannot be read are left out. */
async function withPictures(blocks: readonly Block[], waiting: ReadPaste['pictures'], store: (picture: PastedPicture) => Promise<Stored>, document: EditorDocument) {
  // One after the other: a page of photographs is not decoded at once.
  const stored = new Map<string, { picture: PastedPicture } & Stored>();
  for (const { blockId, inCell, picture } of waiting) {
    try { stored.set(`${blockId}:${inCell ?? ''}`, { picture, ...await store(picture) }); } catch { /* Said once all are tried. */ }
  }
  const { textWidth } = pageGeometry(document.page);
  const shown = ({ picture: { width, ratio, crop }, width: wide, height }: { picture: PastedPicture } & Stored) => {
    const { left, top, right, bottom } = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
    return { width: width ?? (wide * PIXEL_MM * (100 - left - right)) / 100, ratio: ratioOf(ratio ?? (wide * (100 - left - right)) / (height * (100 - top - bottom))) };
  };
  return {
    missing: stored.size < waiting.length,
    blocks: blocks.flatMap((block): Block[] => {
      if (block.kind === 'image') {
        const own = stored.get(`${block.id}:`);
        if (!own) return [];
        const { width, ratio } = shown(own);
        const image: ImageBlock = { ...block, src: own.src, width: Math.min(100, Math.max(1, Math.round((width / textWidth) * 1000) / 10)), ratio };
        return [image];
      }
      if (block.kind !== 'table' || !block.pictures) return [block];
      const pictures = block.pictures.flatMap((item, index) => {
        const own = stored.get(`${block.id}:${index}`);
        if (!own) return [];
        const { width, ratio } = shown(own);
        return [{ ...item, src: own.src, ratio, width: Math.round(Math.min(MM.max, textWidth, Math.max(MM.min, width)) * 10) / 10 }];
      });
      const { pictures: _pictures, ...table } = block;
      return [pictures.length ? { ...table, pictures } : table];
    }),
  };
}
