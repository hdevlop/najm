import { Inflate, zipSync } from 'fflate';
import { DocxError, type DocxLimits, type Steps } from './common';

/**
 * The files packed in a Word document. What the archive says of itself is not
 * believed: each file is unpacked piece by piece, and stopped once it is past
 * its limit or past the size it gave.
 */
export type PackedFile = { name: string; method: number; crc: number; packed: number; size: number; offset: number };

const CRC = /* @__PURE__ */ Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});
const crcOf = (crc: number, bytes: Uint8Array) => {
  let value = crc;
  for (const byte of bytes) value = CRC[(value ^ byte) & 255] ^ (value >>> 8);
  return value;
};

const damaged = () => new DocxError('damaged');

/** The archive's list of files. Nothing is unpacked. */
export function listFiles(bytes: Uint8Array, limits: DocxLimits): Map<string, PackedFile> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  const first = Math.max(0, end - 65_535);
  while (end >= first && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < first) throw new DocxError(bytes.length < 22 ? 'notDocx' : 'damaged');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  // Word writes neither several disks nor the long form kept for archives of four gigabytes.
  if (count > limits.entries || count === 0xffff) throw new DocxError('tooLarge');
  if (view.getUint16(end + 4, true) !== 0 || at > end) throw damaged();
  const files = new Map<string, PackedFile>();
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (at + 46 > end || view.getUint32(at, true) !== 0x02014b50) throw damaged();
    const [flags, method] = [view.getUint16(at + 8, true), view.getUint16(at + 10, true)];
    const [crc, packed, size] = [16, 20, 24].map((from) => view.getUint32(at + from, true));
    const [named, extra, said] = [28, 30, 32].map((from) => view.getUint16(at + from, true));
    const offset = view.getUint32(at + 42, true);
    if (at + 46 + named > end) throw damaged();
    if (flags & 1) throw new DocxError('encrypted');
    // Parts of a Word file have plain names; any other letter only has to stay one.
    const name = Array.from(bytes.subarray(at + 46, at + 46 + named), (byte) => String.fromCharCode(byte)).join('').replaceAll('\\', '/').replace(/^\//u, '');
    // Two files of one name: which is read would depend on the reader.
    if (files.has(name)) throw damaged();
    files.set(name, { name, method, crc, packed, size, offset });
    total += size;
    if (total > limits.totalBytes) throw new DocxError('tooLarge');
    at += 46 + named + extra + said;
  }
  return files;
}

/** How much packed data is opened at once: a thousand times as much at most comes out. */
const PIECE = 16_384;

/** One file unpacked, as long as it said it is, and whole. */
export function* unpack(bytes: Uint8Array, file: PackedFile): Steps<Uint8Array> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const { offset, size, packed, method } = file;
  if (offset + 30 > bytes.length || view.getUint32(offset, true) !== 0x04034b50) throw damaged();
  const from = offset + 30 + view.getUint16(offset + 26, true) + view.getUint16(offset + 28, true);
  if (from + packed > bytes.length) throw damaged();
  const source = bytes.subarray(from, from + packed);
  let out: Uint8Array;
  let crc = 0xffffffff;
  if (method === 0) {
    if (size !== packed) throw damaged();
    out = source.slice();
    crc = crcOf(crc, out);
  } else if (method === 8) {
    out = new Uint8Array(size);
    let at = 0;
    const inflate = new Inflate((piece) => {
      if (at + piece.length > size) throw damaged();
      out.set(piece, at);
      crc = crcOf(crc, piece);
      at += piece.length;
    });
    try {
      for (let next = 0; next < packed; next += PIECE) {
        inflate.push(source.subarray(next, next + PIECE), next + PIECE >= packed);
        yield next / packed;
      }
    } catch { throw damaged(); }
    if (at !== size) throw damaged();
  } else throw damaged();
  if (((crc ^ 0xffffffff) >>> 0) !== file.crc) throw damaged();
  return out;
}

/** Always the same: a file does not say when it was made. */
const WHEN = new Date(1980, 0, 1, 0, 0, 0);

/** An archive of files. Pictures are packed already: they go in as they are. */
export const pack = (files: Record<string, Uint8Array>): Uint8Array =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, [bytes, { level: name.includes('/media/') ? 0 : 6 }]])), { mtime: WHEN });

/** What a file that is no archive is: Word's old format and a file with a password are both kept in an OLE container. */
export function refuseOther(bytes: Uint8Array) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return;
  if (bytes[0] !== 0xd0 || bytes[1] !== 0xcf || bytes[2] !== 0x11 || bytes[3] !== 0xe0) throw new DocxError('notDocx');
  // Its streams are named in UTF-16.
  const has = (name: string) => {
    const wanted = Uint8Array.from({ length: name.length * 2 }, (_, index) => (index % 2 ? 0 : name.charCodeAt(index / 2)));
    for (let at = bytes.indexOf(wanted[0]); at >= 0; at = bytes.indexOf(wanted[0], at + 1)) if (wanted.every((byte, index) => bytes[at + index] === byte)) return true;
    return false;
  };
  throw new DocxError(has('EncryptedPackage') ? 'encrypted' : has('WordDocument') ? 'legacy' : 'notDocx');
}
