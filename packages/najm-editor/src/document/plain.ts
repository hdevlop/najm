/**
 * A picture without what it says of itself: where and when it was taken, the
 * camera, the author, the comments a program leaves. Its pixels are not
 * touched. A photograph's turn is read before it goes with the rest.
 */

/** How a picture is turned to be shown: mirrored first, then so many degrees clockwise, a quarter at a time. */
export type Turn = { degrees: 0 | 90 | 180 | 270; mirrored: boolean };
export const isQuarter = (turn: Turn | undefined) => turn !== undefined && turn.degrees % 180 !== 0;
type Sides = { left: number; top: number; right: number; bottom: number };
const clockwise = ({ left, top, right, bottom }: Sides): Sides => ({ left: bottom, top: left, right: top, bottom: right });
const times = (turns: number, sides: Sides) => { let out = sides; for (let index = 0; index < turns; index++) out = clockwise(out); return out; };
const mirror = (sides: Sides, on: boolean): Sides => (on ? { ...sides, left: sides.right, right: sides.left } : sides);
/** What is cut from the sides of a picture as it is kept, as it shows once turned; and back. */
export const turnedSides = (sides: Sides, turn: Turn | undefined) => (turn ? times(turn.degrees / 90, mirror(sides, turn.mirrored)) : sides);
export const keptSides = (sides: Sides, turn: Turn | undefined) => (turn ? mirror(times((4 - turn.degrees / 90) % 4, sides), turn.mirrored) : sides);

const word = (bytes: Uint8Array, at: number, length = 4) => String.fromCharCode(...bytes.subarray(at, at + length));
const big = (bytes: Uint8Array, at: number, count: number) => { let value = 0; for (let index = 0; index < count; index++) value = value * 256 + (bytes[at + index] ?? 0); return value; };
function joined(parts: readonly Uint8Array[]) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

/** What a PNG needs to be drawn as it was; its words, dates and the rest are not among them. */
const DRAWN = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'pHYs']);
function plainPng(bytes: Uint8Array) {
  const parts = [bytes.subarray(0, 8)];
  for (let at = 8; at + 12 <= bytes.length;) {
    const end = at + 12 + big(bytes, at, 4);
    if (end > bytes.length) return null;
    const kind = word(bytes, at + 4);
    if (DRAWN.has(kind)) parts.push(bytes.subarray(at, end));
    at = end;
    if (kind === 'IEND') return joined(parts);
  }
  return null;
}

/** Each way a camera was held, as the turn that sets its picture upright. */
const TURNS: Readonly<Record<number, Turn>> = {
  2: { degrees: 0, mirrored: true }, 3: { degrees: 180, mirrored: false }, 4: { degrees: 180, mirrored: true },
  5: { degrees: 270, mirrored: true }, 6: { degrees: 90, mirrored: false }, 7: { degrees: 90, mirrored: true }, 8: { degrees: 270, mirrored: false },
};
function turnOf(bytes: Uint8Array, start: number, end: number): Turn | undefined {
  const small = bytes[start] === 0x49;
  const read = (at: number, count: number) => big(small ? bytes.slice(at, at + count).reverse() : bytes.subarray(at, at + count), 0, count);
  const list = start + read(start + 4, 4);
  for (let index = 0, at = list + 2; index < read(list, 2) && at + 12 <= end; index++, at += 12) if (read(at, 2) === 0x0112) return TURNS[read(at + 8, 2)];
  return undefined;
}

function plainJpeg(bytes: Uint8Array): { bytes: Uint8Array; turn?: Turn } | null {
  const parts = [bytes.subarray(0, 2)];
  let turn: Turn | undefined;
  for (let at = 2; at + 4 <= bytes.length;) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker === 0xff) { at++; continue; }
    // The picture itself, to the end of its data: a program may keep a second one, or a film, behind it.
    if (marker === 0xda) {
      let end = at + 2;
      for (; end + 1 < bytes.length; end++) if (bytes[end] === 0xff && bytes[end + 1] === 0xd9) return { bytes: joined([...parts, bytes.subarray(at, end + 2)]), ...(turn ? { turn } : {}) };
      return { bytes: joined([...parts, bytes.subarray(at)]), ...(turn ? { turn } : {}) };
    }
    const end = at + 2 + big(bytes, at + 2, 2);
    if (end > bytes.length || end < at + 4) return null;
    if (marker === 0xe1 && word(bytes, at + 4) === 'Exif') turn = turnOf(bytes, at + 10, end);
    const application = marker >= 0xe0 && marker <= 0xef;
    // What is kept: how it is measured, its colours, and how Adobe's programs wrote them.
    const kept = application ? (marker === 0xe0 && word(bytes, at + 4) === 'JFIF') || (marker === 0xe2 && word(bytes, at + 4, 11) === 'ICC_PROFILE') || marker === 0xee : marker !== 0xfe;
    if (kept) parts.push(bytes.subarray(at, end));
    at = end;
  }
  return null;
}

/**
 * A JPEG that says it is to be turned so, its pixels untouched: browsers and
 * programs of pictures show it turned. What it said before goes, for Word
 * turns a picture by its own word alone. Null for a picture that cannot say it.
 */
export function withTurn(bytes: Uint8Array, turn: Turn | undefined): Uint8Array | null {
  const plain = big(bytes, 0, 2) === 0xffd8 ? plainJpeg(bytes) : null;
  if (!turn) return plain?.turn ? plain.bytes : bytes;
  const held = Object.keys(TURNS).find((key) => TURNS[Number(key)].degrees === turn.degrees && TURNS[Number(key)].mirrored === turn.mirrored);
  if (!plain || !held) return null;
  const says = Uint8Array.from([0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x4d, 0x4d, 0, 42, 0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, Number(held), 0, 0, 0, 0, 0, 0]);
  return joined([plain.bytes.subarray(0, 2), says, plain.bytes.subarray(2)]);
}

/** A PNG or a JPEG with its pixels alone; null for any other, or for one that cannot be read whole. */
export function plainPicture(bytes: Uint8Array): { type: 'png' | 'jpeg'; bytes: Uint8Array; turn?: Turn } | null {
  if (big(bytes, 0, 4) === 0x89504e47) { const plain = plainPng(bytes); return plain && { type: 'png', bytes: plain }; }
  if (big(bytes, 0, 2) === 0xffd8) { const plain = plainJpeg(bytes); return plain && { type: 'jpeg', ...plain }; }
  return null;
}
