import { checkDocument } from '../document/check';
import { sameJson, type EditorHost } from '../document/host';
import { SCHEMA_VERSION, type Block, type EditorDocument } from '../document/model';
import { settleSelection, type DocumentSelection } from '../document/selection';
import type { DocumentHistory } from './history';

/**
 * Whose steps these are, and of what: the app, the account, the document's
 * owner, the document. Steps kept for one are never read as another's.
 */
export type HistoryScope = { readonly [name: string]: string };
/** `revision`: the save the steps lead to, as its server names it. */
export type HistoryKey = { scope: HistoryScope; revision: string };

const FORMAT = 1;
type Kept = {
  format: typeof FORMAT; schemaVersion: number; scope: HistoryScope; revision: string;
  /** Each picture and each block once, whatever steps it is in: a picture's `src` is its place in `assets`. */
  assets: string[]; blocks: unknown[];
  steps: { document: Omit<EditorDocument, 'blocks'>; blocks: number[]; selection: DocumentSelection | null }[];
};

/** The block with each picture's `src` changed. */
const withAssets = (block: Block, change: (src: never) => unknown): unknown => (block.kind === 'image' ? { ...block, src: change(block.src as never) }
  : block.kind === 'table' && block.pictures ? { ...block, pictures: block.pictures.map((picture) => ({ ...picture, src: change(picture.src as never) })) } : block);

/** The steps that can be undone, as text for a host to keep. What was undone is not kept. */
export function keepHistory({ past }: DocumentHistory, { scope, revision }: HistoryKey): string {
  const assets = new Map<string, number>();
  const blocks = new Map<Block, number>();
  const placeOf = <T>(list: Map<T, number>, item: T) => {
    const at = list.get(item) ?? list.size;
    list.set(item, at);
    return at;
  };
  const steps = past.map(({ document: { blocks: own, ...document }, selection }) => ({ document, blocks: own.map((block) => placeOf(blocks, block)), selection }));
  const packed = [...blocks.keys()].map((block) => withAssets(block, (src: string) => placeOf(assets, src)));
  return JSON.stringify({ format: FORMAT, schemaVersion: SCHEMA_VERSION, scope, revision, assets: [...assets.keys()], blocks: packed, steps } satisfies Kept);
}

/**
 * The steps kept for this very document and save, to go on undoing; null for
 * any other, for one changed elsewhere since, and for what cannot be read.
 */
export function openHistory(text: string | null | undefined, { scope, revision }: HistoryKey, host: EditorHost = {}): DocumentHistory | null {
  if (!text) return null;
  try {
    const kept = JSON.parse(text) as Kept;
    if (kept.format !== FORMAT || kept.schemaVersion !== SCHEMA_VERSION || kept.revision !== revision || !sameJson(kept.scope, scope)) return null;
    const blocks = kept.blocks.map((block) => withAssets(block as Block, (at: number) => kept.assets[at]) as Block);
    const past = kept.steps.map(({ document: rest, blocks: places, selection }) => {
      const document: EditorDocument = { ...rest, blocks: places.map((at) => blocks[at]) };
      if (checkDocument(document, host).length) throw new Error('Not a document');
      return { document, selection: settleSelection(document, selection, host) };
    });
    return past.length ? { past, future: [] } : null;
  } catch {
    return null;
  }
}
