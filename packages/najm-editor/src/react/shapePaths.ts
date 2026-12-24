import { decodeAsset, encodeAsset } from '../document/assets';
import { clampRatio } from '../document/picture';
import { withDrawing, type Drawing, type Kind } from '../document/drawing';

const star = (n: number, inner: number) => Array.from({ length: 2 * n }, (_, i) => {
  const r = i % 2 === 0 ? 48 : inner;
  const a = (Math.PI * i) / n;
  return (i ? 'L' : 'M') + Math.round(50 + r * Math.sin(a)) + ' ' + Math.round(50 - r * Math.cos(a));
}).join('') + 'Z';
export const paths: Record<Kind, string> = {
  line: 'M2 98L98 2', downLine: 'M2 2L98 98', arrow: 'M2 98L98 2M68 2H98V32',
  doubleArrow: 'M2 98L98 2M68 2H98V32M2 68V98H32', elbow: 'M2 2H50V98H98', curve: 'M2 98C2 -64 98 164 98 2',
  rect: 'M2 2H98V98H2Z', round: 'M18 2H82Q98 2 98 18V82Q98 98 82 98H18Q2 98 2 82V18Q2 2 18 2Z',
  cut: 'M2 2H75L98 25V98H2Z', pill: 'M32 2H68C108 2 108 98 68 98H32C-8 98 -8 2 32 2Z',
  box: 'M2 2H98V98H2Z', oval: 'M2 50A48 48 0 1 1 98 50A48 48 0 1 1 2 50Z',
  triangle: 'M50 2L98 98H2Z', rightTriangle: 'M2 2L98 98H2Z', diamond: 'M50 2L98 50 50 98 2 50Z',
  pentagon: 'M50 2L98 39 80 98H20L2 39Z', hexagon: 'M27 2H73L98 50 73 98H27L2 50Z',
  octagon: 'M31 2H69L98 31V69L69 98H31L2 69V31Z', plus: 'M35 2H65V35H98V65H65V98H35V65H2V35H35Z',
  heart: 'M50 98C40 85 2 60 2 30C2 -2 36 -5 50 21C64 -5 98 -2 98 30C98 60 60 85 50 98Z',
  moon: 'M73 2C-16 2 -16 98 73 98Q10 50 73 2Z',
  right: 'M2 31H58V2L98 50 58 98V69H2Z', left: 'M98 31H42V2L2 50 42 98V69H98Z',
  down: 'M31 2H69V58H98L50 98 2 58H31Z', up: 'M31 98H69V42H98L50 2 2 42H31Z',
  both: 'M2 50L30 2V30H70V2L98 50 70 98V70H30V98Z', chevron: 'M2 2H61L98 50 61 98H2L39 50Z',
  process: 'M2 2H98V98H2Z M17 2V98M83 2V98', decision: 'M50 2L98 50 50 98 2 50Z',
  data: 'M24 2H98L76 98H2Z', document: 'M2 2H98V84C60 54 40 116 2 86Z',
  end: 'M32 15H68C108 15 108 85 68 85H32C-8 85 -8 15 32 15Z',
  star4: star(4, 14), star: star(5, 21), star6: star(6, 28), star8: star(8, 27), burst: star(14, 35),
  callout: 'M2 2H98V73H46L15 98 24 73H2Z', bubble: 'M20 70C-20 45 10 2 50 2C111 2 119 74 46 78L12 98Z',
};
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

export function shapeImage(s: Drawing) {
  const canvas = document.createElement('canvas');
  paint(canvas, s, 2);
  const png = decodeAsset(canvas.toDataURL('image/png'))!;
  return { src: encodeAsset({ mediaType: png.mediaType, bytes: withDrawing(png.bytes, s) }), ratio: clampRatio(canvas.width / canvas.height) };
}
