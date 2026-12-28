import { decodeAsset } from './assets';

/** The editor keeps a small, versioned drawing in a private PNG chunk.
 * The pixels work in older hosts, print and Word without a new block kind.
 * Only the closed set of values below can be turned back into drawing commands. */
export const kinds = [
  'line', 'arrow', 'doubleArrow', 'elbow', 'curve', 'downLine',
  'rect', 'round', 'cut', 'pill',
  'box', 'oval', 'triangle', 'rightTriangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'plus', 'heart', 'moon',
  'right', 'left', 'up', 'down', 'both', 'chevron',
  'process', 'decision', 'data', 'document', 'end',
  'star4', 'star', 'star6', 'star8', 'burst',
  'callout', 'bubble',
] as const;
export type Kind = typeof kinds[number];
export type Drawing = {
  kind: Kind; width: number; height: number; angle: number;
  fill: string; stroke: string; weight: number; opacity: number;
  text: string; ink: string; size: number;
};
export function drawing(kind: Kind): Drawing {
  return { kind, width: 180, height: kinds.indexOf(kind) < 6 ? 36 : 100, angle: 0,
    fill: kind === 'box' ? '#ffffff' : '#b4d7fa', stroke: kind === 'box' ? '#374151' : '#215a98',
    weight: 2, opacity: 100, text: '', ink: '#142943', size: 18 };
}

const tag = 'njSD';
const MAX = 8192;
const HEAD = 33; // PNG signature and IHDR
export const crc = (bytes: Uint8Array) => {
  let sum = -1;
  for (const byte of bytes) {
    sum ^= byte;
    for (let i = 0; i < 8; i++) sum = (sum >>> 1) ^ (sum & 1 ? 0xedb88320 : 0);
  }
  return ~sum >>> 0;
};
const ascii = (shape: Drawing) => JSON.stringify(shape).replace(/[^ -~]/g, (s) => '\\u' + s.charCodeAt(0).toString(16).padStart(4, '0'));
export function withDrawing(png: Uint8Array, shape: Drawing) {
  const body = ascii(shape);
  if (body.length > MAX) throw new Error('Drawing exceeds the PNG record limit');
  const out = new Uint8Array(png.length + body.length + 12);
  out.set(png.subarray(0, HEAD));
  const view = new DataView(out.buffer);
  view.setUint32(HEAD, body.length);
  for (let i = 0; i < 4 + body.length; i++) out[HEAD + 4 + i] = (i < 4 ? tag.charCodeAt(i) : body.charCodeAt(i - 4));
  view.setUint32(HEAD + 8 + body.length, crc(out.subarray(HEAD + 4, HEAD + 8 + body.length)));
  out.set(png.subarray(HEAD), HEAD + 12 + body.length);
  return out;
}

export function drawingIn(bytes: Uint8Array): Drawing | null {
  if (bytes.length < HEAD + 12) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const n = view.getUint32(HEAD);
  if (view.getUint32(0) !== 0x89504e47 || n > MAX || HEAD + n + 12 > bytes.length ||
      String.fromCharCode(...bytes.subarray(HEAD + 4, HEAD + 8)) !== tag ||
      view.getUint32(HEAD + 8 + n) !== crc(bytes.subarray(HEAD + 4, HEAD + 8 + n))) return null;
  try {
    const raw = String.fromCharCode(...bytes.subarray(HEAD + 8, HEAD + 8 + n));
    const s: Drawing = JSON.parse(raw);
    const number = (v: number, min: number, max: number) => Number.isInteger(v) && v >= min && v <= max;
    if (!s || !kinds.includes(s.kind) || Object.keys(s).length !== Object.keys(drawing(s.kind)).length ||
        !number(s.width, 12, 1200) || !number(s.height, 12, 1200) || !number(s.angle, 0, 359) ||
        !number(s.weight, 0, 12) || !number(s.opacity, 0, 100) || !number(s.size, 6, 96) ||
        ![s.fill, s.stroke, s.ink].every((v) => typeof v === 'string' && /^#[a-f0-9]{6}$/iu.test(v)) ||
        typeof s.text !== 'string' || s.text.length > 800 || ascii(s) !== raw) return null;
    return s;
  } catch { return null; }
}

export function drawingOf(src?: string): Drawing | null {
  if (!src?.startsWith('data:image/png;base64,')) return null;
  const head = decodeAsset(src.slice(0, 22 + 4 * Math.ceil((MAX + HEAD + 12) / 3)));
  return head ? drawingIn(head.bytes) : null;
}
