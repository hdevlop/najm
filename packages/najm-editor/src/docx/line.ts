import { strToU8, zlibSync } from 'fflate';
import { crc, drawing, withDrawing } from '../document/drawing';
import { all, child, find, type XmlNode } from './xml';

/** Straight, solid DrawingML connectors. Leave compound drawings to the loss reporter. */
export function straightLine(node: XmlNode) {
  const shapes = all(node, 'wps:wsp');
  if (shapes.length !== 1 || find(node, 'wpg:wgp') || find(node, 'a:blip')) return null;
  const props = child(shapes[0], 'wps:spPr');
  const line = child(props, 'a:ln');
  if (child(props, 'a:prstGeom')?.attrs.prst !== 'line' || child(line, 'a:noFill') ||
      ['a:headEnd', 'a:tailEnd', 'a:prstDash'].some(name => !['none', 'solid'].includes(child(line, name)?.attrs.type ?? child(line, name)?.attrs.val ?? 'none'))) return null;
  const transform = child(props, 'a:xfrm');
  const extent = child(transform, 'a:ext') ?? find(node, 'wp:extent');
  const side = (size: 'cx' | 'cy', flip: 'flipH' | 'flipV') =>
    Number(extent?.attrs[size]) / 9525 * (/^(1|true)$/u.test(transform?.attrs[flip] ?? '') ? -1 : 1);
  const dx = side('cx', 'flipH'), dy = side('cy', 'flipV');
  const length = Math.hypot(dx, dy);
  const angle = Math.atan2(dy, dx) + Number(transform?.attrs.rot ?? 0) * Math.PI / 10800000;
  const weight = Number(line?.attrs.w ?? 12700) / 9525;
  if (!(length >= 10 && length <= 1198 && Number.isFinite(angle) && weight > 0 && weight <= 12)) return null;
  const color = find(line, 'a:srgbClr')?.attrs.val;
  return { x: length * Math.cos(angle), y: length * Math.sin(angle), weight, stroke: color && /^[a-f0-9]{6}$/iu.test(color) ? '#' + color : '#000000' };
}
export type Segment = NonNullable<ReturnType<typeof straightLine>>;

/** Pad a nearly horizontal or vertical line to the image aspect ratio limits.
 * Stretching the stroke itself would turn it into a thick bar. */
export function lineBounds({ x, y, weight }: Segment) {
  const across = Math.abs(x) + weight, down = Math.abs(y) + weight;
  return { width: Math.max(across, down / 20, 6), height: Math.max(down, across / 20, 6) };
}

function chunk(name: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(strToU8(name), 4);
  bytes.set(data, 8);
  view.setUint32(data.length + 8, crc(bytes.subarray(4, -4)));
  return bytes;
}

/** Portable transparent preview, bounded independently of the file's EMU sizes. */
export function linePicture({ x, y, stroke, weight }: Segment) {
  const length = Math.hypot(x, y);
  const scale = Math.min(3, 1024 / length);
  const bounds = lineBounds({ x, y, weight, stroke });
  const width = Math.ceil(bounds.width * scale);
  const height = Math.ceil(bounds.height * scale);
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head.set([8, 6], 8);
  const pixels = new Uint8Array((width * 4 + 1) * height);
  const rgb = parseInt(stroke.slice(1), 16);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      const u = i + .5 - width / 2, v = j + .5 - height / 2;
      if (Math.abs(u * x + v * y) > length * length * scale / 2) continue;
      const distance = Math.abs(u * y - v * x) / length;
      const alpha = weight * scale / 2 + .5 - distance;
      if (alpha <= 0) continue;
      const offset = j * (width * 4 + 1) + 1 + i * 4;
      pixels[offset] = rgb >> 16;
      pixels[offset + 1] = rgb >> 8;
      pixels[offset + 2] = rgb;
      pixels[offset + 3] = Math.round(255 * Math.min(1, alpha));
    }
  }
  const parts = [new Uint8Array([137,80,78,71,13,10,26,10]), chunk('IHDR', head), chunk('IDAT', zlibSync(pixels)), chunk('IEND', new Uint8Array())];
  const png = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) { png.set(part, at); at += part.length; }
  return withDrawing(png, { ...drawing('line'), width: Math.round(length) + 2, height: 12, stroke,
    weight: Math.max(1, Math.round(weight)), angle: (Math.round(Math.atan2(y, x) * 180 / Math.PI) + 180) % 180 });
}
