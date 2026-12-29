// ============================================================================
// najm-storage - Pages of a listing
// ============================================================================
// One order wherever files are kept: by code point, which is also the order of
// the paths' UTF-8 bytes. A path in a folder shown as one entry follows the
// others of that folder, so that a page can end after a folder and the next
// one begin behind all it holds.

import { createHash } from 'crypto';
import { HttpError } from 'najm-core';
import type { ListOptions } from './types';

const FOLDER_PLACEHOLDER = '.keep';
const DEFAULT_LIMIT = 1000;

export function isFolderPlaceholder(filePath: string): boolean {
  return filePath === FOLDER_PLACEHOLDER || filePath.endsWith(`/${FOLDER_PLACEHOLDER}`);
}

/** JavaScript orders by UTF-16 unit, which puts an emoji before some letters: its halves rank above every other unit. */
export function comparePaths(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i++) {
    const [x, y] = [a.charCodeAt(i), b.charCodeAt(i)];
    if (x !== y) return (x >= 0xd800 && x < 0xe000 ? x + 0x10000 : x) - (y >= 0xd800 && y < 0xe000 ? y + 0x10000 : y);
  }
  return a.length - b.length;
}

/** The first text behind all that begin with this one. Null when there is none. */
export function behind(start: string): string | null {
  const chars = [...start];
  while (chars.length) {
    const code = chars.pop()!.codePointAt(0)!;
    if (code < 0x10ffff) return chars.join('') + String.fromCodePoint(code === 0xd7ff ? 0xe000 : code + 1);
  }
  return null;
}

/** What is asked of a listing, read from its options and checked. */
export interface Listing {
  prefix: string;
  delimiter: string;
  /** Files and folders of one page. */
  limit: number;
  /** The last entry of the page before. */
  after: string | null;
  /** The entry that shows a path: the path itself, or the folder it is in. */
  entryOf(filePath: string): string;
  isFolder(entry: string): boolean;
  cursorAfter(entry: string): string;
}

/** `tag` is the tag whose files are listed, if any. A cursor of another listing is refused (400). */
export function readListing(namespace: string, options: ListOptions = {}, tag: string | null = null): Listing {
  const { prefix = '', delimiter = '', cursor, limit = DEFAULT_LIMIT, includeDeleted = false } = options;
  // Neither is ever in a path; the last code point would leave nothing behind a folder.
  if (prefix.includes('\0') || /[\0\u{10ffff}]/u.test(delimiter)) HttpError.create(400, 'Invalid prefix or delimiter');
  const scope = createHash('sha256').update(JSON.stringify([namespace, prefix, delimiter, tag, includeDeleted])).digest('base64url').slice(0, 16);

  const entryOf = (filePath: string) => {
    const at = delimiter ? filePath.indexOf(delimiter, prefix.length) : -1;
    return at < 0 ? filePath : filePath.slice(0, at + delimiter.length);
  };
  return {
    prefix,
    delimiter,
    limit: Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : DEFAULT_LIMIT,
    after: cursor ? readCursor(cursor, scope, prefix) : null,
    entryOf,
    isFolder: (entry) => !!delimiter && entry.includes(delimiter, prefix.length),
    cursorAfter: (entry) => Buffer.from(JSON.stringify([scope, entry])).toString('base64url'),
  };
}

function readCursor(cursor: string, scope: string, prefix: string): string {
  let read: unknown;
  try {
    read = JSON.parse(Buffer.from(cursor, 'base64url').toString());
  } catch {
    // refused below
  }
  const [owner, entry] = Array.isArray(read) ? read : [];
  if (owner !== scope || typeof entry !== 'string' || !entry.startsWith(prefix) || entry.includes('\0')) {
    HttpError.create(400, 'Invalid cursor: it does not belong to this listing');
  }
  return entry as string;
}

/** One page of files that are all at hand, in any order. Folders may be shown by their placeholder. */
export function pageOf<T>(items: T[], pathOf: (item: T) => string, listing: Listing): { items: T[]; folders: string[]; nextCursor: string | null } {
  const { prefix, limit, after } = listing;
  const passed = (path: string) => after !== null
    && (listing.isFolder(after) ? path.startsWith(after) || comparePaths(path, after) < 0 : comparePaths(path, after) <= 0);
  const left = items
    .map((item) => ({ item, path: pathOf(item) }))
    .filter(({ path }) => path.startsWith(prefix) && !passed(path))
    .sort((a, b) => comparePaths(a.path, b.path));

  const page: T[] = [];
  const folders: string[] = [];
  let last: string | null = null;
  for (const { item, path } of left) {
    const entry = listing.entryOf(path);
    const folder = listing.isFolder(entry);
    if (folder ? entry === last : isFolderPlaceholder(path)) continue;
    if (page.length + folders.length === limit) return { items: page, folders, nextCursor: listing.cursorAfter(last!) };
    if (folder) folders.push(entry);
    else page.push(item);
    last = entry;
  }
  return { items: page, folders, nextCursor: null };
}
