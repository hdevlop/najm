import { checkBlocks, checkDocument, type Problem } from './check';
import { defined, lockedBlocks, type EditorHost, type LockedBlock } from './host';
import { SCHEMA_VERSION, type Block, type DocumentPage, type EditorDocument, type Json } from './model';
import { SCHEMA_STEPS, upgradeJson } from './upgrade';

export class DocumentError extends Error {
  override name = 'DocumentError';
  constructor(readonly problems: readonly Problem[]) {
    super(problems.map(({ path, blockId, message }) => `${path || 'document'}${blockId === undefined ? '' : ` (${blockId})`} ${message}`).join('\n'));
  }
}

function right(document: EditorDocument, host?: EditorHost) {
  const problems = checkDocument(document, host);
  if (problems.length) throw new DocumentError(problems);
  return document;
}

/** A new document, A4 upright and empty unless told otherwise. Throws a `DocumentError` when it would not be one. */
export const createDocument = ({ language, page, defaults, blocks = [] }: Pick<EditorDocument, 'language' | 'defaults'> & { page?: Partial<DocumentPage>; blocks?: Block[] }, host?: EditorHost): EditorDocument =>
  right({ schemaVersion: SCHEMA_VERSION, language, page: { size: 'A4', orientation: 'portrait', ...page }, ...(defaults ? { defaults } : {}), blocks }, host);

/** The document as text to keep. Throws a `DocumentError` rather than write what could not be opened again. */
export const serializeDocument = (document: EditorDocument, host?: EditorHost): string => JSON.stringify(right(document, host));

/** `original` is always what was given, to keep or to hand on, whatever came of it. */
export type OpenedDocument =
  | {
    status: 'ready';
    document: EditorDocument;
    /** Blocks this host keeps without knowing them. */
    locked: LockedBlock[];
    /** Something in it was of an older version. Save it only with the user's next change, or when they ask. */
    upgraded: boolean;
    original: unknown;
  }
  /** Written by a later version of the package: not to be read as if understood, nor saved over. */
  | { status: 'newer'; schemaVersion: number; original: unknown }
  | { status: 'invalid'; problems: Problem[]; original: unknown };

/** A block of an older payload version brought to the host's; left as it was, so locked, when that cannot be done. */
function upgradeBlock(block: Block, host: EditorHost): Block {
  const known = block.kind === 'extension' ? defined(host.extensions, block.type) : undefined;
  if (block.kind !== 'extension' || !known || block.version >= known.version) return block;
  try {
    const data = upgradeJson(block.data, block.version, known.version, known.upgrade);
    const next = { ...block, version: known.version, data: data as Json };
    return data === null || checkBlocks([next], host).length ? block : next;
  } catch {
    return block;
  }
}

/** A document kept as text, or already parsed, made ready for this host. Never throws. */
export function openDocument(original: unknown, host: EditorHost = {}): OpenedDocument {
  const invalid = (...problems: Problem[]): OpenedDocument => ({ status: 'invalid', problems, original });
  let value = original;
  if (typeof original === 'string') {
    try { value = JSON.parse(original); } catch { return invalid({ path: '', code: 'type', message: 'is not JSON' }); }
  }
  const schemaVersion: unknown = typeof value === 'object' && value ? (value as { schemaVersion?: unknown }).schemaVersion : undefined;
  if (typeof schemaVersion !== 'number' || !Number.isSafeInteger(schemaVersion) || schemaVersion < 1) {
    return invalid({ path: 'schemaVersion', code: schemaVersion === undefined ? 'missing' : 'value', message: 'must be a whole number from 1' });
  }
  if (schemaVersion > SCHEMA_VERSION) return { status: 'newer', schemaVersion, original };
  if (schemaVersion < SCHEMA_VERSION) {
    try { value = upgradeJson(value as Json, schemaVersion, SCHEMA_VERSION, SCHEMA_STEPS); } catch { value = null; }
    if (value === null) return invalid({ path: 'schemaVersion', code: 'value', message: `${schemaVersion} could not be upgraded` });
  }
  const problems = checkDocument(value, host);
  if (problems.length) return invalid(...problems);
  const read = value as EditorDocument;
  const blocks = read.blocks.map((block) => upgradeBlock(block, host));
  const changed = blocks.some((block, index) => block !== read.blocks[index]);
  const document = changed ? { ...read, blocks } : read;
  return { status: 'ready', document, locked: lockedBlocks(document, host), upgraded: changed || schemaVersion < SCHEMA_VERSION, original };
}
