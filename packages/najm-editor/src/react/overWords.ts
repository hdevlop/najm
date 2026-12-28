import { useEffect, type RefObject } from 'react';

/** How near a line a press takes hold of it, in CSS pixels; a finger's is wider. */
const NEAR = { mouse: 4, touch: 10 } as const;
/** The most pixels a side of what is looked at. */
const MOST = 512;

type Cover = { src: string; width: number; height: number; data: Uint8ClampedArray } | { src: string; solid: true };
const covers = new WeakMap<HTMLImageElement, Cover>();

/** What of a picture is seen; all of it when it cannot be read (another site's), or is not there yet. */
function coverOf(image: HTMLImageElement): Cover {
  const src = image.currentSrc;
  if (!image.complete || !image.naturalWidth) return { src, solid: true };
  const kept = covers.get(image);
  if (kept?.src === src) return kept;
  const scale = Math.min(1, MOST / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = image.ownerDocument.createElement('canvas');
  const [width, height] = [canvas.width, canvas.height] = [Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale))];
  let found: Cover = { src, solid: true };
  try {
    const on = canvas.getContext('2d', { willReadFrequently: true });
    on?.drawImage(image, 0, 0, width, height);
    const data = on?.getImageData(0, 0, width, height).data;
    if (data) found = { src, width, height, data };
  } catch { /* It is not for this page to read. */ }
  covers.set(image, found);
  return found;
}

function touches(frame: HTMLElement, { clientX, clientY, pointerType }: PointerEvent): boolean {
  const image = frame.querySelector('img');
  // One with a line around it is held anywhere within.
  if (!image || frame.style.outlineStyle === 'solid') return true;
  const cover = coverOf(image);
  if ('solid' in cover) return true;
  const { left, top, width, height } = image.getBoundingClientRect();
  if (!width || !height) return true;
  const near = pointerType === 'touch' ? NEAR.touch : NEAR.mouse;
  const [across, down] = [cover.width / width, cover.height / height];
  const from = (value: number, scale: number, most: number) => Math.max(0, Math.min(most - 1, Math.floor(value * scale)));
  const [x1, x2] = [from(clientX - left - near, across, cover.width), from(clientX - left + near, across, cover.width)];
  const [y1, y2] = [from(clientY - top - near, down, cover.height), from(clientY - top + near, down, cover.height)];
  for (let y = y1; y <= y2; y++) for (let x = x1; x <= x2; x++) if (cover.data[(y * cover.width + x) * 4 + 3] > 12) return true;
  return false;
}

/** A press where a picture over the words shows nothing is one on the words under it. `root` is around the sheet: it is heard before what the sheet hears. */
export function usePressThrough(root: RefObject<HTMLElement | null>, sheet: RefObject<HTMLElement | null>, active: boolean) {
  useEffect(() => {
    const around = root.current;
    if (!around || !active) return;
    const look = (event: PointerEvent) => {
      // One being carried, or words being selected, go on as they began.
      if (event.type === 'pointermove' && event.buttons) return;
      for (const frame of sheet.current?.querySelectorAll<HTMLElement>('.ne-image[data-over] > .ne-frame') ?? []) {
        const { left, top, right, bottom } = frame.getBoundingClientRect();
        const within = event.clientX >= left && event.clientX <= right && event.clientY >= top && event.clientY <= bottom;
        const through = within && !touches(frame, event) ? 'none' : '';
        if (frame.style.pointerEvents !== through) frame.style.pointerEvents = through;
        // A finger comes with no move before it: its press was the picture's, and the click it becomes is the words'.
        if (through && event.type === 'pointerdown' && event.target instanceof Node && frame.contains(event.target)) event.stopPropagation();
      }
    };
    around.addEventListener('pointermove', look, true);
    around.addEventListener('pointerdown', look, true);
    return () => { around.removeEventListener('pointermove', look, true); around.removeEventListener('pointerdown', look, true); };
  }, [root, sheet, active]);
}
