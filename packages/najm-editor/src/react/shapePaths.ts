import { decodeAsset, encodeAsset } from '../document/assets';
import { clampRatio } from '../document/picture';
import { withDrawing, type Drawing, type Kind } from '../document/drawing';
import { paths } from '../document/shapePaths';

export { paths };

export const openLine = (kind: Kind) => !paths[kind].includes('Z');
export const straight = (kind: Kind) => openLine(kind) && kind !== 'curve' && kind !== 'elbow';
export function bounds(s: Drawing) {
  const angle = s.angle * Math.PI / 180;
  const c = Math.abs(Math.cos(angle)), d = Math.abs(Math.sin(angle));
  return { angle, width: Math.round(s.width * c + s.height * d), height: Math.round(s.width * d + s.height * c) };
}

export function paint(canvas: HTMLCanvasElement, s: Drawing, scale = 1) {
  const { angle, width, height } = bounds(s);
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(scale, scale);
  ctx.translate(width / 2, height / 2);
  ctx.rotate(angle);
  ctx.translate(-s.width / 2, -s.height / 2);
  const line = openLine(s.kind);
  const pad = Math.min(Math.max(s.weight, 2), s.width / 2, s.height / 2);
  const path = new Path2D();
  if (straight(s.kind)) {
    const y = s.height / 2;
    const left = pad / 2, right = s.width - left;
    const head = Math.min(y - pad / 2, s.width / 5, 6 + s.weight);
    path.moveTo(left, y);
    path.lineTo(right, y);
    if (s.kind === 'arrow' || s.kind === 'doubleArrow') {
      path.moveTo(right - head, y - head);
      path.lineTo(right, y);
      path.lineTo(right - head, y + head);
    }
    if (s.kind === 'doubleArrow') {
      path.moveTo(left + head, y - head);
      path.lineTo(left, y);
      path.lineTo(left + head, y + head);
    }
  } else path.addPath(new Path2D(paths[s.kind]), new DOMMatrix().translate(pad / 2, pad / 2).scale((s.width - pad) / 100, (s.height - pad) / 100));
  if (!line) {
    ctx.fillStyle = s.fill;
    ctx.globalAlpha = s.opacity / 100;
    ctx.fill(path);
    ctx.globalAlpha = 1;
  }
  if (s.weight || line) {
    ctx.strokeStyle = s.stroke;
    ctx.lineWidth = s.weight || 1;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke(path);
  }
  if (!s.text) return;
  ctx.fillStyle = s.ink;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = s.width * (s.kind === 'box' || s.kind === 'rect' ? .9 : .68);
  const h = s.height * (s.kind === 'callout' || s.kind === 'bubble' ? .62 : .86);
  let font = s.size;
  let lines: string[] = [];
  do {
    ctx.font = font + 'px Arial, sans-serif';
    lines = s.text.split('\n').flatMap((text) => {
      const parts = [''];
      for (const word of text.split(/(\s+)/u)) {
        if (parts.at(-1) && ctx.measureText(parts.at(-1) + word).width > w && word.trim()) parts.push(word);
        else parts[parts.length - 1] += word;
      }
      return parts;
    });
    if (lines.length * font * 1.2 <= h || font <= 6) break;
    font--;
  } while (true);
  const heightPerLine = Math.min(h / lines.length, font * 1.2);
  const middle = s.kind === 'callout' || s.kind === 'bubble' ? .39 : .5;
  lines.forEach((part, i) => {
    ctx.direction = /^[^A-Za-z\u0600-\u06ff]*[\u0600-\u06ff]/u.test(part) ? 'rtl' : 'ltr';
    ctx.fillText(part.trimEnd(), s.width / 2, s.height * middle + (i - (lines.length - 1) / 2) * heightPerLine, w);
  });
}

/** The shape as a picture, with its width; `least`: how narrow a picture may be there, the room beside the shape left clear. Both in its own units. */
export function shapeImage(s: Drawing, least = 0) {
  let canvas = document.createElement('canvas');
  paint(canvas, s, 2);
  // An upright line: it is not made thicker, nor longer, to be as wide as a picture is.
  const width = Math.max(canvas.width, Math.ceil(2 * least));
  if (width > canvas.width) {
    const drawn = canvas;
    canvas = document.createElement('canvas');
    Object.assign(canvas, { width, height: drawn.height });
    canvas.getContext('2d')!.drawImage(drawn, Math.floor((width - drawn.width) / 2), 0);
  }
  const png = decodeAsset(canvas.toDataURL('image/png'))!;
  return { src: encodeAsset({ mediaType: png.mediaType, bytes: withDrawing(png.bytes, s) }), ratio: clampRatio(canvas.width / canvas.height), width: canvas.width / 2 };
}
/** What a unit of a shape measures in its picture, which can have clear room around it. */
export const unitOf = (shape: Drawing, { width, height }: { width: number; height: number }) => { const seen = bounds(shape); return Math.min(width / seen.width, height / seen.height); };
/** A shape changed, its strokes and its words at the scale they had. `shown`: its picture before; `least`: as narrow as one is there, in the same units. */
export function redrawn(was: Drawing, now: Drawing, shown: { width: number; ratio: number }, least = 0) {
  const unit = unitOf(was, { width: shown.width, height: shown.width / shown.ratio });
  const image = shapeImage(now, least / unit);
  return { ...image, width: image.width * unit };
}
