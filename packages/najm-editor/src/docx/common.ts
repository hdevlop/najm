import type { Problem } from '../document/check';
import type { LockedBlock } from '../document/host';

/**
 * Why a file is not read, or not written. `legacy`: Word 97-2003's `.doc`,
 * which Word saves as `.docx`; `encrypted`: it has a password; `macro`: it
 * carries code; `notDocx`: no Word document; `damaged`: a part of it cannot be
 * read whole; `tooLarge`: past `DocxLimits`; `tooLong`: more than a document
 * holds (`problems`); `empty`: nothing in it to import; `locked`: blocks that
 * would be missing from the file (`blocks`), and `pictures`: pictures that
 * would be (`pictures`), see `ExportOptions.leaveOut`; `invalid`: what was
 * given is no document (`problems`).
 */
export type DocxReason = 'legacy' | 'encrypted' | 'macro' | 'notDocx' | 'damaged' | 'tooLarge' | 'tooLong' | 'empty' | 'locked' | 'pictures' | 'invalid';

const REASONS: Readonly<Record<DocxReason, string>> = {
  legacy: 'is a Word 97-2003 file (.doc): open it in Word and save it as a Word document (.docx)',
  encrypted: 'is protected by a password: take it off in Word first',
  macro: 'carries macros: save it in Word as a document without them (.docx)',
  notDocx: 'is not a Word document (.docx)',
  damaged: 'is damaged: a part of it cannot be read whole',
  tooLarge: 'is larger than can be opened safely',
  tooLong: 'holds more than a document can',
  empty: 'holds nothing to import',
  locked: 'would be written without blocks that cannot be put in a Word file',
  pictures: 'would be written without pictures that cannot be read or put in a Word file',
  invalid: 'is not a document of this version',
};

/** A block a Word file cannot hold: unknown to the host, of another version, or known with no words to give (`ExtensionDefinition.text`). */
export type UnwrittenBlock = {
  blockId: string; type: string; reason: LockedBlock['reason'] | 'unwritten';
  /** The block's version, and a short print of its data: another block, or this one changed, under the same id is not it. */
  version?: number; content?: string;
};

/** A picture a Word file would be written without: none could be read (`picture`), or none of a kind Word shows (`pictureFormat`). */
export type UnwrittenPicture = {
  blockId?: string; near: string; reason: 'picture' | 'pictureFormat';
  /** Which picture: its source, or for one held in the document its length and a short print of it, never its bytes. */
  asset: string;
  /** In a table, the cell it is in. */
  cell?: { row: number; column: number };
};

/** A cancelled conversion is no `DocxError`: it fails with the signal's own reason. */
export class DocxError extends Error {
  override name = 'DocxError';
  constructor(readonly reason: DocxReason, readonly detail: { problems?: readonly Problem[]; blocks?: readonly UnwrittenBlock[]; pictures?: readonly UnwrittenPicture[] } = {}) {
    super(`The file ${REASONS[reason]}`);
  }
}

// ---- What is said of a conversion -------------------------------------------

/** `info`: kept, in another way; `warning`: kept, but to look at: its place or look changed; `loss`: left out. */
export type DocxSeverity = 'info' | 'warning' | 'loss';
/** What the person can do about it: `check` the place, `rewrite` what is missing there, `insertPicture` in its place. */
export type DocxAction = 'check' | 'rewrite' | 'insertPicture';

const NOTICES = {
  // The page and its sections.
  pageMixed: ['warning', 'check', 'Pages of another size or side among the others take the first section’s'],
  pageColumns: ['warning', 'check', 'Columns are read one after the other'],
  columnsTable: ['info', undefined, 'Columns are side by side in a table without lines'],
  running: ['warning', 'check', 'A header or a footer is kept as one line of words'],
  runningMore: ['loss', 'check', 'Other headers or footers, of the first page or of even ones, are left out'],
  // Tables.
  tableAsText: ['warning', 'check', 'A table too large for a document is written as lines, its cells apart by tabs'],
  tableFrame: ['info', undefined, 'A frame around a text is left out, its words kept'],
  tableStyle: ['warning', 'check', 'Colours a table takes from its style are left out'],
  mergedCells: ['warning', 'check', 'Cells joined in a way a document does not have are apart'],
  nestedTable: ['info', 'check', 'A table inside another is joined to it'],
  nestedApart: ['warning', 'check', 'Tables inside one another are put one after the other'],
  // Pictures.
  picture: ['loss', 'insertPicture', 'A picture that cannot be read is left out'],
  linkedPicture: ['loss', 'insertPicture', 'A picture kept outside the file is left out: nothing is fetched'],
  pictureFormat: ['loss', 'insertPicture', 'A picture of a kind that cannot be shown is left out'],
  pictureSize: ['loss', 'insertPicture', 'A picture too large is left out'],
  floatingPicture: ['warning', 'check', 'A picture placed over the words stands after them'],
  floatingBeside: ['info', 'check', 'Pictures beside a list of words are with them in a table without lines'],
  inlinePicture: ['warning', 'check', 'A picture among the words of a line stands on its own'],
  croppedPicture: ['warning', 'check', 'A picture cut in Word is whole'],
  turnedPicture: ['warning', 'check', 'A picture turned in Word is as it was before'],
  wrappedPicture: ['info', 'check', 'Words run beside a picture: Word breaks their lines itself'],
  // Mathematics.
  mathConverted: ['info', 'check', 'An equation is written as the editor’s mathematics'],
  equation: ['loss', 'rewrite', 'An equation the editor cannot draw leaves a mark in its place'],
  equationPicture: ['info', 'check', 'An equation of another program is kept as its picture'],
  // What is drawn or put in by another program.
  chart: ['loss', 'insertPicture', 'A chart leaves a mark in its place'],
  shapes: ['loss', 'insertPicture', 'Shapes drawn in Word leave a mark in their place'],
  object: ['loss', 'rewrite', 'An object of another program leaves a mark in its place'],
  objectPicture: ['info', 'check', 'An object of another program is kept as its picture'],
  symbol: ['loss', 'rewrite', 'A sign of a drawing font leaves a mark in its place'],
  textBox: ['info', 'check', 'The words of a text box follow their paragraph'],
  boxTable: ['info', 'check', 'Text boxes are the cells of a table'],
  // Words.
  formatting: ['warning', 'check', 'Formatting a document does not have is left out, the words kept'],
  // No longer said, since tabs are drawn at their stops: kept for the hosts that name it.
  tabs: ['info', undefined, 'Tab stops set in Word are kept and drawn at their places'],
  lineAtLeast: ['info', 'check', 'A line height of « at least » is kept as « exactly »'],
  numbering: ['info', undefined, 'Numbers the editor does not count itself are written as words'],
  pageBreak: ['warning', 'check', 'A page break inside a cell is left out'],
  link: ['warning', 'check', 'The address of a link is left out, its words kept'],
  footnote: ['loss', 'rewrite', 'A note at the foot of the page is left out'],
  comment: ['loss', undefined, 'A comment is left out'],
  tracked: ['info', 'check', 'Tracked changes are read as accepted'],
  // Blocks of the application kept in a file.
  extensionRead: ['info', 'check', 'A block of the application changed in Word is read again by the application'],
  extensionChanged: ['warning', 'check', 'A block of the application changed in Word, or not readable, is kept as its words'],
  // A document written to Word.
  extension: ['warning', 'check', 'A block of the application is written as its words'],
  extensionWritten: ['info', 'check', 'A block of the application is written as what it gives for Word'],
  kept: ['info', undefined, 'What a block of the application holds is kept in the file, unseen in Word, to come back whole'],
  leftOut: ['loss', 'rewrite', 'A block of the application is left out'],
  annotation: ['loss', undefined, 'What the application says of a paragraph is left out'],
} as const satisfies Record<string, readonly [DocxSeverity, DocxAction | undefined, string]>;
export type DocxNoticeKind = keyof typeof NOTICES;

/** Where it stands: the words there (or the closest ones before) and, when it has one, its block in the document. */
export type DocxPlace = { near: string; blockId?: string };
export interface DocxNotice {
  kind: DocxNoticeKind;
  severity: DocxSeverity;
  action?: DocxAction;
  /** How many times. */
  count: number;
  /** The first twenty places; none when it is said of the whole file. */
  places: DocxPlace[];
  /** For developers: an application shows words of its own by `kind`. */
  message: string;
}
const MOST_PLACES = 20;

/** Each kind once, in the order above, with where it was met. */
export function groupNotices(found: readonly { kind: DocxNoticeKind; near: string; blockId?: string }[]): DocxNotice[] {
  const groups = new Map<DocxNoticeKind, DocxNotice>();
  for (const { kind, near, blockId } of found) {
    const [severity, action, message] = NOTICES[kind];
    const group = groups.get(kind) ?? { kind, severity, ...(action ? { action } : {}), count: 0, places: [], message };
    groups.set(kind, group);
    group.count++;
    if (!near && blockId === undefined) continue;
    if (group.places.length < MOST_PLACES && !group.places.some((place) => place.near === near && place.blockId === blockId)) group.places.push({ near, ...(blockId === undefined ? {} : { blockId }) });
  }
  return (Object.keys(NOTICES) as DocxNoticeKind[]).flatMap((kind) => groups.get(kind) ?? []);
}

/** Words cut short, to say where something stands. */
export function excerpt(text: string) {
  const words = text.replace(/\s+/gu, ' ').trim();
  return words.length > 60 ? `${words.slice(0, 59).trimEnd()}…` : words;
}

// ---- What a file may hold ---------------------------------------------------

/** Checked before the work they bound: nothing past one is unpacked, read or drawn. */
export interface DocxLimits {
  /** The file as it is, in bytes. */
  fileBytes: number;
  /** The files packed in it, and what they unpack to together. */
  entries: number;
  totalBytes: number;
  /** One part of it: its words, its styles, a header. */
  partBytes: number;
  /** One picture: larger ones are left out, and said. */
  pictureBytes: number;
  pictureSide: number;
  picturePixels: number;
  /** How deep a part's XML goes, and how many elements it has. */
  depth: number;
  elements: number;
}
export const DEFAULT_DOCX_LIMITS: Readonly<DocxLimits> = {
  fileBytes: 25 * 1024 * 1024, entries: 3000, totalBytes: 200 * 1024 * 1024, partBytes: 24 * 1024 * 1024,
  pictureBytes: 20 * 1024 * 1024, pictureSide: 12_000, picturePixels: 50_000_000, depth: 200, elements: 1_500_000,
};

// ---- Long work --------------------------------------------------------------

/** What cancels a conversion: an `AbortSignal` is one. */
export interface CancelSignal { readonly aborted: boolean; readonly reason?: unknown }
export interface WorkOptions {
  signal?: CancelSignal;
  /** How far it is, from 0 to 1. */
  onProgress?: (done: number) => void;
}
/** Work cut in steps, each yielding how far it is: the page stays alive between two of them. */
export type Steps<T> = Generator<number, T, undefined>;

/** Steps that are one share of longer ones. */
export function* share<T>(steps: Steps<T>, from: number, to: number): Steps<T> {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
    yield from + (to - from) * Math.min(1, value);
  }
}

const cancelled = ({ reason }: CancelSignal) => (reason instanceof Error ? reason : Object.assign(new Error('The conversion was cancelled'), { name: 'AbortError' }));
export function stopIfCancelled(signal?: CancelSignal) { if (signal?.aborted) throw cancelled(signal); }

/** How long the work goes on before the page has its turn, in milliseconds. */
const TURN_MS = 12;
type Timer = { setTimeout?: (run: () => void, ms: number) => unknown };
const pause = () => new Promise<void>((resolve) => {
  const { setTimeout } = globalThis as Timer;
  if (setTimeout) setTimeout(resolve, 0); else resolve();
});

/** The steps done one after the other, `from` one share of the work to another. */
export async function work<T>(steps: Steps<T>, { signal, onProgress }: WorkOptions, from = 0, to = 1): Promise<T> {
  let since = Date.now();
  for (;;) {
    stopIfCancelled(signal);
    const { done, value } = steps.next();
    if (done) { onProgress?.(to); return value; }
    if (Date.now() - since < TURN_MS) continue;
    onProgress?.(from + (to - from) * Math.min(1, value));
    await pause();
    since = Date.now();
  }
}
