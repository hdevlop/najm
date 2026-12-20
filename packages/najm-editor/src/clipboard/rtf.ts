import type { ImageCrop } from '../document/model';

/**
 * The pictures of a text copied in Word. The HTML it puts on the clipboard
 * says where each stands and how large, but names a file on the computer
 * (`file:///…/clip_image001.png`) a page may not open; the picture itself is
 * in the RTF copied with it, as hexadecimal. Word numbers a shape alike in
 * both: `_x0000_i1030` or `o:spid` there, `\shplid1030` here.
 */
export type RtfPicture = {
  id?: string;
  mediaType: string;
  /** Where its hexadecimal is in the RTF. */
  start: number; end: number;
  crop?: ImageCrop;
  /** Cut to almost nothing. */
  uncroppable?: true;
  /** Width over height of the part shown. */
  ratio: number | null;
};

const BLIPS = { png: 'image/png', jpeg: 'image/jpeg' } as const;
/** After the kind of picture: its other control words and its own number, then its bytes. */
const BLIP_END = /(?:\\(?!bin)[a-z]+-?\d* ?|\{\\\*\\blipuid[^{}]*\}|\s+)*/iuy;
/** Most that can be cut from a picture's two facing sides, in per cent. */
export const MOST_CUT = 95;

/** The RTF's PNG and JPEG pictures, in its order. Its copies for older programs (Windows metafiles) are left out. */
export function rtfPictures(rtf: string): RtfPicture[] {
  const found: RtfPicture[] = [];
  for (const match of rtf.matchAll(/\\(png|jpeg)blip(?![a-z])/gu)) {
    let open = rtf.lastIndexOf('\\pict', match.index);
    // Not its properties (\picprop, \picwgoal…): the picture's own group.
    while (open > 0 && /[a-z]/u.test(rtf[open + 5])) open = rtf.lastIndexOf('\\pict', open - 1);
    if (open < 0) continue;
    const head = rtf.slice(open, match.index);
    BLIP_END.lastIndex = match.index + match[0].length;
    const start = match.index + match[0].length + (BLIP_END.exec(rtf)?.[0].length ?? 0);
    const end = rtf.indexOf('}', start);
    if (end <= start || !/^[0-9a-f\s]{8}/iu.test(rtf.slice(start, start + 8))) continue;

    // A picture among the words has its number in its properties; a floating one is the fill of the shape around it.
    let id = /\\picprop[^{}]*\\shplid(\d+)/u.exec(head)?.[1];
    if (id) id = `i${id}`;
    else if (/\\sn pib\}\s*\{\\sv\s*\{\s*$/u.test(rtf.slice(Math.max(0, open - 60), open))) {
      const shape = /\\shplid(\d+)/u.exec(rtf.slice(rtf.lastIndexOf('\\shplid', open), open))?.[1];
      if (shape) id = `s${shape}`;
    }

    const twips = (name: string) => Number(new RegExp(`\\\\${name}(-?\\d+)`, 'u').exec(head)?.[1] ?? 0);
    const size = { width: twips('picwgoal'), height: twips('pichgoal') };
    const share = (side: string, whole: number) => (whole > 0 ? Math.max(0, Math.round((twips(side) / whole) * 1000) / 10) : 0);
    const crop = { left: share('piccropl', size.width), top: share('piccropt', size.height), right: share('piccropr', size.width), bottom: share('piccropb', size.height) };
    const cut = Object.values(crop).some((value) => value > 0);
    const uncroppable = crop.left + crop.right > MOST_CUT || crop.top + crop.bottom > MOST_CUT;
    const shown = {
      width: size.width * (1 - (crop.left + crop.right) / 100) * (twips('picscalex') || 100),
      height: size.height * (1 - (crop.top + crop.bottom) / 100) * (twips('picscaley') || 100),
    };
    found.push({
      ...(id ? { id } : {}), mediaType: BLIPS[match[1] as keyof typeof BLIPS], start, end, ...(cut && !uncroppable ? { crop } : {}), ...(uncroppable ? { uncroppable } : {}),
      ratio: shown.width > 0 && shown.height > 0 ? shown.width / shown.height : null,
    });
  }
  return found;
}

/** Hexadecimal written over several lines, read without a copy of it: a photograph's is millions of characters. */
export function hexBytes(text: string, { start, end }: { start: number; end: number }): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array((end - start) >> 1);
  let count = 0;
  let high = -1;
  for (let at = start; at < end; at += 1) {
    const code = text.charCodeAt(at);
    const digit = code >= 48 && code <= 57 ? code - 48 : code >= 97 && code <= 102 ? code - 87 : code >= 65 && code <= 70 ? code - 55 : -1;
    if (digit < 0) continue;
    if (high < 0) high = digit;
    else { bytes[count++] = high * 16 + digit; high = -1; }
  }
  return bytes.slice(0, count);
}
