import { copyJson } from '../document/host';
import type { Block, ExtensionBlock, Json } from '../document/model';

/**
 * What a block of the application becomes in Word, and back, under its type
 * in the `extensions` of `exportDocx` and `importDocx`. Loaded with this
 * entry only: an editor that never converts never holds them.
 */
export interface DocxExtension {
  /**
   * Its content for Word: text, tables and pictures, checked as a document's.
   * None, or none that can be used: the words its definition's `text` gives.
   */
  write?: (data: Json, block: ExtensionBlock) => readonly Block[];
  /**
   * Its data put in the file too, unseen in Word, so that it comes back whole
   * when the file is opened here and its words were not changed. Off unless
   * asked: what is kept goes wherever the file goes, and a file's reader can
   * see it, an answer key as well as a total.
   */
  keep?: boolean;
  /**
   * When the words of a kept block were changed in Word: its data from what
   * Word has now, or null to keep those words as text. Given a copy of the
   * data that was kept. None: the words are kept as text, and said.
   */
  read?: (data: Json, blocks: readonly Block[]) => Json | null;
}
export type DocxExtensions = Readonly<Record<string, DocxExtension>>;

/** How a kept block is marked in the file, and the name of what is kept of it. */
export const KEPT_TAG = 'najm:';
export const KEPT_VARIABLE = 'najm.';
type Kept = { type: string; version: number; data: Json; words: string };

/** Their words as Word gives them back: spaces and lines as one space, in their order. */
export function blockWords(blocks: readonly Block[]): string {
  const parts = blocks.flatMap((block) => (block.kind === 'text' ? block.paragraphs : block.kind === 'table' ? block.rows.flat() : []));
  return parts.join(' ').replace(/\s+/gu, ' ').trim();
}

/** A short sum of words, to know they are the same: the words themselves are not kept twice. */
export function fingerprint(words: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < words.length; index++) hash = Math.imul(hash ^ words.charCodeAt(index), 0x01000193);
  return `${words.length.toString(36)}.${(hash >>> 0).toString(36)}`;
}

export const keptValue = (block: ExtensionBlock, words: string) => JSON.stringify({ type: block.type, version: block.version, data: block.data, words: fingerprint(words) } satisfies Kept);

/** What a file says it kept, when it is a kept block's: anything else is not used. */
export function readKept(value: string | undefined): Kept | null {
  if (value === undefined) return null;
  let read: unknown;
  try { read = JSON.parse(value); } catch { return null; }
  if (typeof read !== 'object' || read === null || Array.isArray(read)) return null;
  const { type, version, data, words } = read as Record<string, unknown>;
  if (typeof type !== 'string' || !Number.isSafeInteger(version) || typeof words !== 'string' || data === undefined) return null;
  return { type, version: version as number, data: copyJson(data as Json), words };
}
