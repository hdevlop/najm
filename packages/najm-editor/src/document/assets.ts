import type { EditorHost } from './host';
import type { Block } from './model';

/**
 * The pictures a document refers to, as bytes: read from a `data:` URL here,
 * or by the host from its own store. Pure but for what the host does.
 */

export type AssetBytes = { mediaType: string; bytes: Uint8Array };
/** With its size in pixels, as it is seen. */
export type Asset = AssetBytes & { width: number; height: number };

const DATA = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/iu;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The bytes of a picture written in its own address; null for any other address. */
export function decodeAsset(src: string): AssetBytes | null {
  const found = DATA.exec(src);
  if (!found) return null;
  const text = found[2].replace(/=+$/u, '');
  const bytes = new Uint8Array(Math.floor((text.length * 3) / 4));
  const codes = new Uint8Array(128);
  for (let index = 0; index < 64; index++) codes[LETTERS.charCodeAt(index)] = index;
  let at = 0;
  for (let index = 0; index < text.length; index += 4) {
    const [a, b, c, d] = [0, 1, 2, 3].map((by) => (index + by < text.length ? codes[text.charCodeAt(index + by)] : 0));
    const group = (a << 18) | (b << 12) | (c << 6) | d;
    for (const shift of [16, 8, 0]) if (at < bytes.length) bytes[at++] = (group >> shift) & 255;
  }
  return { mediaType: found[1].toLowerCase(), bytes };
}

export function encodeAsset({ mediaType, bytes }: AssetBytes): string {
  const parts: string[] = [];
  for (let from = 0; from < bytes.length; from += 3) {
    const group = (bytes[from] << 16) | ((bytes[from + 1] ?? 0) << 8) | (bytes[from + 2] ?? 0);
    const left = bytes.length - from;
    parts.push(LETTERS[group >> 18] + LETTERS[(group >> 12) & 63] + (left > 1 ? LETTERS[(group >> 6) & 63] : '=') + (left > 2 ? LETTERS[group & 63] : '='));
  }
  return `data:${mediaType};base64,${parts.join('')}`;
}

/** A PNG's, JPEG's, WebP's or GIF's size in pixels, read from its first bytes; null for what is none of them. */
export function pictureSize(bytes: Uint8Array): { width: number; height: number } | null {
  const big = (at: number, count: number) => Array.from({ length: count }, (_, index) => bytes[at + index] ?? 0).reduce((sum, byte) => sum * 256 + byte, 0);
  const little = (at: number, count: number) => Array.from({ length: count }, (_, index) => bytes[at + count - 1 - index] ?? 0).reduce((sum, byte) => sum * 256 + byte, 0);
  const word = (at: number) => String.fromCharCode(...bytes.slice(at, at + 4));
  const size = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null);
  if (big(0, 4) === 0x89504e47 && word(12) === 'IHDR') return size(big(16, 4), big(20, 4));
  if (word(0) === 'GIF8') return size(little(6, 2), little(8, 2));
  if (word(0) === 'RIFF' && word(8) === 'WEBP') {
    const kind = word(12);
    if (kind === 'VP8X') return size(little(24, 3) + 1, little(27, 3) + 1);
    if (kind === 'VP8 ') return size(little(26, 2) & 0x3fff, little(28, 2) & 0x3fff);
    if (kind === 'VP8L') { const packed = little(21, 4); return size((packed & 0x3fff) + 1, (Math.floor(packed / 0x4000) & 0x3fff) + 1); }
    return null;
  }
  if (big(0, 2) !== 0xffd8) return null;
  let turned = false;
  for (let at = 2; at + 9 < bytes.length;) {
    if (bytes[at] !== 0xff) { at++; continue; }
    const marker = bytes[at + 1];
    if (marker === 0xff) { at++; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd9)) { at += 2; continue; }
    const length = big(at + 2, 2);
    if (marker === 0xe1 && word(at + 4) === 'Exif') turned = exifTurns(bytes, at + 10, at + 2 + length);
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const [height, width] = [big(at + 5, 2), big(at + 7, 2)];
      return turned ? size(height, width) : size(width, height);
    }
    at += 2 + length;
  }
  return null;
}

/** Whether a photograph is kept on its side, and turned when it is shown. */
function exifTurns(bytes: Uint8Array, start: number, end: number) {
  const small = bytes[start] === 0x49;
  const read = (at: number, count: number) => {
    let value = 0;
    for (let index = 0; index < count; index++) value = value * 256 + (bytes[at + (small ? count - 1 - index : index)] ?? 0);
    return value;
  };
  const list = start + read(start + 4, 4);
  for (let index = 0; index < read(list, 2); index++) {
    const at = list + 2 + index * 12;
    if (at + 12 > end) return false;
    if (read(at, 2) === 0x0112) return read(at + 8, 2) >= 5;
  }
  return false;
}

/**
 * A picture's bytes and size, for a change or a file that needs them. Fails
 * when its host cannot give it, or it is no picture: nothing is changed or
 * written as if it were there.
 */
export async function loadAsset(src: string, host: EditorHost = {}): Promise<Asset> {
  const found = decodeAsset(src) ?? await host.loadAsset?.(src) ?? null;
  const size = found && pictureSize(found.bytes);
  if (!found || !size) throw new Error('This picture cannot be read');
  return { ...found, ...size };
}

/** The pictures a block refers to. */
export const assetsIn = (block: Block): string[] => (block.kind === 'image' ? [block.src] : block.kind === 'table' ? block.pictures?.map((picture) => picture.src) ?? [] : []);
