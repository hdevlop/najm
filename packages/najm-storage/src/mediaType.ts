// ============================================================================
// najm-storage - What a file is, for its headers and its description
// ============================================================================

import { FileCategory, getFileCategoryFromMimeType, inferMimeTypeFromPath } from './fileUtils';

const UNKNOWN_TYPE = 'application/octet-stream';

/** As many first bytes as `imageTypeOf` looks at. */
export const HEAD_BYTES = 64;

/** The raster image format that starts with these bytes, or null. */
export function imageTypeOf(bytes: Uint8Array): string | null {
  const at = (offset: number, ...values: number[]) => values.every((value, i) => bytes[offset + i] === value);
  const words = (offset: number, value: string) => at(offset, ...Array.from(value, (letter) => letter.charCodeAt(0)));

  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (words(0, 'GIF87a') || words(0, 'GIF89a')) return 'image/gif';
  if (words(0, 'RIFF') && words(8, 'WEBP')) return 'image/webp';
  if (at(0, 0x49, 0x49, 0x2a, 0x00) || at(0, 0x4d, 0x4d, 0x00, 0x2a)) return 'image/tiff';
  // Two letters are not enough: the reserved bytes and the size of the header that follows too.
  if (words(0, 'BM') && at(6, 0, 0, 0, 0) && [12, 40, 52, 56, 64, 108, 124].includes(bytes[14]!) && at(15, 0, 0, 0)) return 'image/bmp';
  if (words(4, 'ftyp')) {
    // The brands of the file: the main one, a version, then the compatible ones.
    const size = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0);
    for (let offset = 8; offset + 4 <= Math.min(bytes.length, size); offset += offset === 8 ? 8 : 4) {
      if (words(offset, 'avif') || words(offset, 'avis')) return 'image/avif';
    }
  }
  return null;
}

/** Whether the name alone settles the type: an image is what its bytes are, whatever its name. */
export function isNamedType(filePath: string): boolean {
  const named = inferMimeTypeFromPath(filePath);
  return !!named && !named.startsWith('image/');
}

/** The type a file is known under, corrected by its first bytes when it is an image or not known at all. */
export function typeFromBytes(mimeType: string, head: Uint8Array | null): string {
  if (!head || (mimeType !== UNKNOWN_TYPE && !mimeType.startsWith('image/'))) return mimeType;
  return imageTypeOf(head) ?? mimeType;
}

/**
 * The type given at the upload, for a name that does not tell. Whoever uploads
 * chooses it, so never one that a browser would run on the site's own address.
 */
function harmless(mimeType: string | null | undefined): string | null {
  if (!mimeType || !/^[\w.+-]+\/[\w.+-]+$/.test(mimeType)) return null;
  const category = getFileCategoryFromMimeType(mimeType);
  if (category === FileCategory.UNKNOWN) return /html|xml|script|multipart|message/i.test(mimeType) ? null : mimeType;
  return category === FileCategory.CODE || mimeType === 'image/svg+xml' ? null : mimeType;
}

/** One answer for the description, the listing and the headers of a file. */
export function resolveMediaType(filePath: string, stored: string | null, head: Uint8Array | null): string {
  return typeFromBytes(inferMimeTypeFromPath(filePath) ?? harmless(stored) ?? UNKNOWN_TYPE, head);
}
