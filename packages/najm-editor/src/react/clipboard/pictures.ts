import { hexBytes, rtfPictures, type RtfPicture } from '../../clipboard/rtf';
import type { ImageCrop } from '../../document/model';

/** A picture found among what was copied. `floating`: placed apart from the words; `beside`: the side it stands at when they run beside it. */
export type PastedPicture = {
  file: Blob;
  /** As shown: millimetres, and width over height. */
  width: number | null; ratio: number | null;
  crop?: ImageCrop; floating?: boolean; beside?: 'left' | 'right';
};

const UNIT_MM = { pt: 25.4 / 72, in: 25.4, cm: 10, mm: 1, px: 25.4 / 96 } as const;
export const PIXEL_MM = UNIT_MM.px;
function measure(css: string, name: string): number {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(-?[\\d.]+)(pt|in|cm|mm|px)`, 'iu').exec(css);
  return match ? Number(match[1]) * UNIT_MM[match[2].toLowerCase() as keyof typeof UNIT_MM] : 0;
}

type Shown = Omit<PastedPicture, 'file' | 'crop'>;

/** A picture's size and place as the HTML gives them: an `<img>`, or Word's `<v:shape>` around a `<v:imagedata>`. */
function shownAs(element: Element, textWidth: number): Shown {
  const css = element.getAttribute('style') ?? '';
  const vector = element.localName === 'v:shape';
  const size = (name: string) => measure(css, name) || (vector ? 0 : (parseFloat(element.getAttribute(name) ?? '') || 0) * UNIT_MM.px);
  const width = size('width');
  const height = size('height');
  const shown: Shown = { width: width > 0 ? width : null, ratio: width > 0 && height > 0 ? width / height : null };
  if (!vector) {
    const side = /(?:^|;)\s*float\s*:\s*(left|right)/iu.exec(css)?.[1] ?? element.getAttribute('align');
    if (side === 'left' || side === 'right') return { ...shown, floating: true, beside: side };
    return element.closest('[style*="position:absolute"]') ? { ...shown, floating: true } : shown;
  }
  if (!/position\s*:\s*absolute/iu.test(css)) return shown;
  const wrap = Array.from(element.getElementsByTagName('*')).find((item) => item.localName === 'w:wrap')?.getAttribute('type');
  if (!/^(?:square|tight|through)$/u.test(wrap ?? '')) return { ...shown, floating: true };
  const place = /mso-position-horizontal\s*:\s*(left|right)/iu.exec(css)?.[1];
  const beside = place === 'left' || place === 'right' ? place : measure(css, 'margin-left') + width / 2 < textWidth / 2 ? 'left' : 'right';
  return { ...shown, floating: true, beside };
}

const EMBEDDED = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$/iu;
/** A picture written in an address itself; null for any other address: nothing is asked of another site or of the computer. */
export function embeddedPicture(src: string): Blob | null {
  const embedded = EMBEDDED.exec(src);
  if (!embedded) return null;
  try { return new Blob([Uint8Array.from(atob(embedded[2].replace(/\s/gu, '')), (char) => char.charCodeAt(0))], { type: embedded[1].toLowerCase() }); } catch { return null; }
}

/** The pictures of a pasted document that can be read, by the element each stands at. */
export function pastedPictures(root: ParentNode, html: string, rtf: string, textWidth: number): Map<Element, PastedPicture> {
  const found = new Map<Element, PastedPicture>();
  const elements = Array.from(root.querySelectorAll('img, v\\:shape'))
    .filter((element) => element.localName === 'img' || Array.from(element.getElementsByTagName('*')).some((item) => item.localName === 'v:imagedata'));
  const waiting: { element: Element; id: string | null; shown: Shown }[] = [];
  for (const element of elements) {
    const shown = shownAs(element, textWidth);
    const src = element.getAttribute('src') ?? '';
    if (/^data:/iu.test(src)) {
      const file = embeddedPicture(src);
      if (file) found.set(element, { ...shown, file });
      continue;
    }
    // Drawings grouped in Word name several shapes: no one picture of the RTF is what they show.
    const name = (element.getAttribute('v:shapes') ?? element.getAttribute('id') ?? '').trim();
    if (!/\s/u.test(name)) waiting.push({ element, id: element.getAttribute('o:spid') ?? (name || null), shown });
  }
  if (!waiting.length || !rtf) return found;

  const pictures = rtfPictures(rtf);
  // A shape Word named (« Image 1 ») has its number in the drawing beside it, in a comment for browsers.
  const numbers = new Map<string, string>();
  for (const [tag] of html.matchAll(/<v:shape\s[^>]*>/gu)) {
    const id = /\sid="([^"]+)"/u.exec(tag)?.[1];
    const number = /\so:spid="([^"]+)"/u.exec(tag)?.[1];
    if (id && number) numbers.set(id, number);
  }
  const take = ({ element, shown }: (typeof waiting)[number], picture: RtfPicture) => {
    found.set(element, {
      ...shown, file: new Blob([hexBytes(rtf, picture)], { type: picture.mediaType }), ...(picture.crop ? { crop: picture.crop } : {}),
      // Cut to almost nothing in Word: it comes whole, its shape then its own.
      ...(picture.uncroppable ? { ratio: null } : {}),
    });
  };
  const used = new Set<RtfPicture>();
  const left = waiting.filter((item) => {
    const number = /^_x0000_([is]\d+)$/u.exec((item.id && numbers.get(item.id)) ?? item.id ?? '')?.[1];
    const picture = number && pictures.find((candidate) => candidate.id === number);
    if (!picture) return true;
    used.add(picture);
    take(item, picture);
    return false;
  });
  // Copied by another program, without numbers: as many on each side, in order, each of the same shape.
  const others = pictures.filter((picture) => !used.has(picture));
  const alike = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a / b - 1) < 0.05;
  if (left.length === others.length && left.every((item, index) => alike(item.shown.ratio, others[index].ratio))) left.forEach((item, index) => take(item, others[index]));
  return found;
}

/** The longest side tried, in pixels, then smaller ones until the picture fits: about 200 dots to the inch on a sheet. */
const SIDES = [1600, 1200, 900, 700, 500, 300];

/**
 * A pasted picture read, and written anew as the document keeps it: never the
 * bytes another program gave. Drawn on white, as on the sheet, as PNG or JPEG,
 * whichever is smaller, at the largest size that fits `limit` characters.
 * Throws when the browser cannot read it, or nothing fits.
 */
export async function preparePicture(file: Blob, limit: number, document: Document): Promise<{ src: string; width: number; height: number }> {
  const bitmap = await createImageBitmap(file);
  try {
    for (const side of SIDES) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height, 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) break;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const [png, jpeg] = [canvas.toDataURL('image/png'), canvas.toDataURL('image/jpeg', 0.85)];
      const src = png.length <= jpeg.length ? png : jpeg;
      if (src.length <= limit && EMBEDDED.test(src)) return { src, width: bitmap.width, height: bitmap.height };
    }
  } finally {
    bitmap.close();
  }
  throw new Error('The picture cannot be made small enough');
}
