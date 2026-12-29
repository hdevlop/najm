import type { TextCommand } from '../text/edit';
import type { AssetBytes } from './assets';
import type { Block, EditorDocument, Json } from './model';

/** What is wrong in a payload: where in it (`rows[2].price`), and why. */
export type PayloadProblem = { path?: string; message: string };

export interface ExtensionDefinition {
  /** The version of the payloads it reads and writes. */
  version: number;
  /** Nothing when the payload is right. */
  check: (data: Json) => readonly PayloadProblem[];
  /** Pure steps, each from the version it is under to the next. */
  upgrade?: { readonly [from: number]: (data: Json) => Json };
  /** The payload of a copied block, the ids in it renewed. None: the same payload. */
  copy?: (data: Json, newId: () => string) => Json;
  /** Whether it may be deleted or written over, its id given to another block among them. None: yes. Moving it is always allowed. */
  removable?: (data: Json) => boolean;
  /** Its payload once a selection it is in is formatted. None: it keeps its own look. */
  format?: (data: Json, command: TextCommand) => Json;
  /** What other programs are given of it in a copy. None: nothing. */
  text?: (data: Json) => string;
  /**
   * Whether it can stand at `index` of the document, once put or moved there
   * or once something is put around it: one total at the end of an invoice.
   * One that already stood elsewhere stops no other change. None: anywhere.
   */
  place?: (document: EditorDocument, index: number) => boolean;
  /** How it goes on pages. `keepNext`: never the last thing of one, as a heading; `breakBefore`: it begins one. None: where it fits, in one piece. */
  layout?: (data: Json) => { keepNext?: boolean; breakBefore?: boolean };
}

/** What a document may hold, at most. */
export interface DocumentLimits {
  blocks: number;
  /** Paragraphs of texts and cells, together. */
  paragraphs: number;
  /** Characters of texts and cells, together. */
  characters: number;
  /** Styled ranges, together. */
  runs: number;
  tableRows: number;
  tableColumns: number;
  cellCharacters: number;
  /** Pictures, those in cells included. */
  pictures: number;
  /** One picture's `src`. */
  assetCharacters: number;
  /** One payload or annotation, as JSON. */
  payloadCharacters: number;
}
export const DEFAULT_LIMITS: Readonly<DocumentLimits> = {
  blocks: 2000, paragraphs: 20_000, characters: 1_000_000, runs: 40_000, tableRows: 500, tableColumns: 30,
  cellCharacters: 5000, pictures: 200, assetCharacters: 4_000_000, payloadCharacters: 100_000,
};

/** What an application decides for its documents. Everything in it is optional. */
export interface EditorHost {
  /** Its own blocks, by type. */
  extensions?: { readonly [type: string]: ExtensionDefinition };
  /** Its own paragraph annotations, by type, each with its check. */
  annotations?: { readonly [type: string]: (value: Json) => readonly PayloadProblem[] };
  limits?: Partial<DocumentLimits>;
  /**
   * Where the picture of a reference is shown from; null refuses the reference.
   * What it gives is for this page only (a signed address, an object URL) and
   * is never kept: the document holds the reference.
   */
  resolveAsset?: (src: string) => string | null;
  /** The bytes of a reference that is not a `data:` URL, for a file made of the document; null or a failure when it cannot be given. */
  loadAsset?: (src: string) => AssetBytes | null | Promise<AssetBytes | null>;
  /** An id no block of the document has. */
  newId?: () => string;
  /** False: the first page has no running header, as under an official one of its own. */
  firstPageHeader?: boolean;
  /** False: « 3/4 » and « x^2 » stay as they are typed, as in ordinary prose. */
  math?: boolean;
  /**
   * The host's own block a text of the document goes with, by its id: a
   * question's words, over what they are answered on. While the caret, or all
   * that is selected, is in the two of them, that block is the one chosen: it
   * is told so, and its tools are offered.
   */
  goesWith?: (blockId: string, document: Pick<EditorDocument, 'blocks'>) => string | null | undefined;
}

/** What ends with the page that made it: refused in a document, whatever its host says. */
const PASSING = /^(?:blob|file|filesystem):/iu;
const PICTURE = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/u;
/** Where a picture is loaded from. Without a host's word, from itself only: a `data:` URL of a PNG, JPEG or WebP. */
export const resolveAsset = (src: string, host: EditorHost = {}) => (PASSING.test(src) ? null : host.resolveAsset ? host.resolveAsset(src) : PICTURE.test(src) ? src : null);

/** What a list has under a name, never what every object inherits. */
export const defined = <T>(list: { readonly [type: string]: T } | undefined, type: string): T | undefined => (list && Object.hasOwn(list, type) ? list[type] : undefined);

/** A block this host cannot change safely, and why: shown as a placeholder, kept as it is, never exported as if it were whole. */
export type LockedBlock = { blockId: string; type: string; reason: 'unknown' | 'newer' | 'older' };

function lockOf(block: Block, host: EditorHost): LockedBlock | null {
  if (block.kind === 'extension') {
    const { id: blockId, type, version } = block;
    const known = defined(host.extensions, type);
    if (!known) return { blockId, type, reason: 'unknown' };
    return version === known.version ? null : { blockId, type, reason: version > known.version ? 'newer' : 'older' };
  }
  if (block.kind !== 'text') return null;
  for (const { annotations = {} } of block.layout ?? []) {
    const type = Object.keys(annotations).find((name) => !defined(host.annotations, name));
    if (type !== undefined) return { blockId: block.id, type, reason: 'unknown' };
  }
  return null;
}
export const lockedBlocks = ({ blocks }: Pick<EditorDocument, 'blocks'>, host: EditorHost = {}) => blocks.flatMap((block) => lockOf(block, host) ?? []);

export const randomId = () => `b${[0, 1].map(() => Math.random().toString(36).slice(2, 10)).join('')}`;

/**
 * Copies to put beside the originals, with ids of their own. `left`: the
 * blocks this host cannot copy, not knowing what their payloads refer to.
 */
export function copyBlocks(blocks: readonly Block[], host: EditorHost = {}): { blocks: Block[]; left: LockedBlock[] } {
  const newId = host.newId ?? randomId;
  const left: LockedBlock[] = [];
  const copies: Block[] = [];
  for (const block of blocks) {
    const locked = lockOf(block, host);
    if (locked) { left.push(locked); continue; }
    const copy: Block = { ...copyJson(block), id: newId() };
    const renew = copy.kind === 'extension' ? defined(host.extensions, copy.type)?.copy : undefined;
    copies.push(copy.kind === 'extension' && renew ? { ...copy, data: renew(copy.data, newId) } : copy);
  }
  return { blocks: copies, left };
}

/** A copy nothing is shared with. */
export const copyJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Whether two JSON values say the same, whatever the order of their keys; an undefined field is an absent one. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b || Array.isArray(a) !== Array.isArray(b)) return false;
  const [one, other] = [a, b] as Record<string, unknown>[];
  return [...new Set([...Object.keys(one), ...Object.keys(other)])].every((key) => sameJson(defined(one, key), defined(other, key)));
}
