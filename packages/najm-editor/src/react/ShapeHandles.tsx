import { useLayoutEffect, useRef, type RefObject } from 'react';
import { drawingOf, type Drawing } from '../document/drawing';
import { isPictureSelection, isRangeSelection } from '../document/selection';
import { followPointer, landingOf, writingOf, type Landing } from './drag';
import { scaleOf } from './measure';
import { whole, type EditorSession } from './session';
import { ENDS, SIDES, gripsOf, pullShape, turnShape, widthAfter, type Grip } from './shapeGrips';
import { bounds, paint, shapeImage } from './shapePaths';
import { blockOf, pictureOn } from './sheet';

const MM_PX = 96 / 25.4;
/** Which way a side grip pulls, for the pointer over it, as its shape is turned. */
const TURNS: Partial<Record<Grip, number>> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 };
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'] as const;

/** The shape selected, where it is drawn, and how many pixels of the screen one of its units is. */
type Held = { shape: Drawing; blockId: string; frame: HTMLElement; unit: number; x: number; y: number; free: boolean; inCell: boolean };

/**
 * A drawn shape in hand, as in Word: a frame as large as the shape, a grip on
 * each side and corner, one that turns it, and the shape itself carried to any
 * place across the page, or down the blank at the document's end. It is drawn
 * as it becomes, then changed in one step.
 */
export function ShapeHandles({ session, sheet, line, active }: { session: EditorSession; sheet: RefObject<HTMLElement | null>; line: RefObject<HTMLElement | null>; active: boolean }) {
  const frame = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLCanvasElement>(null);
  const known = useRef<{ src: string; shape: Drawing | null }>({ src: '', shape: null });
  const dragging = useRef(false);

  const shapeIn = (src: string) => {
    if (known.current.src !== src) known.current = { src, shape: drawingOf(src) };
    return known.current.shape;
  };
  const heldAt = (blockId: string, shown: HTMLElement | null | undefined, src: string, crop: unknown, free: boolean, inCell = false): Held | null => {
    const shape = crop ? null : shapeIn(src);
    const box = shown?.getBoundingClientRect();
    if (!shape || !shown || !box?.width) return null;
    return { shape, blockId, frame: shown, unit: box.width / bounds(shape).width, x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2, free, inCell };
  };
  const held = (): Held | null => {
    const on = sheet.current;
    const { selection } = session;
    const { picture } = session.state();
    if (!on || !picture) return null;
    if (isPictureSelection(selection)) return heldAt(picture.blockId, pictureOn(on, selection), picture.src, picture.crop, false, true);
    return isRangeSelection(selection) ? heldAt(picture.blockId, blockOf(on, picture.blockId)?.querySelector<HTMLElement>('.ne-frame'), picture.src, picture.crop, !picture.wrap) : null;
  };

  /** The frame, and the shape in it while it changes, about that middle of the screen. */
  const put = (shape: Drawing, unit: number, x: number, y: number, drawn: boolean) => {
    const desk = sheet.current?.closest<HTMLElement>('.ne-desk');
    const box = frame.current;
    const canvas = live.current;
    if (!desk || !box || !canvas) return;
    const base = desk.getBoundingClientRect();
    const scale = scaleOf(desk);
    const [left, top] = [(x - base.left) / scale + desk.scrollLeft, (y - base.top) / scale + desk.scrollTop];
    const [width, height] = [(shape.width * unit) / scale, (shape.height * unit) / scale];
    Object.assign(box.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, transform: `translate(-50%,-50%) rotate(${shape.angle}deg)` });
    const grips = gripsOf(shape);
    for (const grip of box.children as HTMLCollectionOf<HTMLElement>) {
      const name = grip.dataset.grip as Grip;
      grip.hidden = !grips.includes(name);
      const turn = TURNS[name];
      grip.style.cursor = turn === undefined ? '' : CURSORS[Math.round((turn + shape.angle) / 45) % 4];
    }
    box.dataset.line = String(grips === ENDS);
    box.hidden = false;
    canvas.hidden = !drawn;
    if (drawn) {
      paint(canvas, shape, 2);
      const seen = bounds(shape);
      Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${(seen.width * unit) / scale}px`, height: `${(seen.height * unit) / scale}px` });
    }
  };
  const place = () => {
    if (dragging.current) return;
    const now = active ? held() : null;
    if (now) put(now.shape, now.unit, now.x, now.y, false);
    else { if (frame.current) frame.current.hidden = true; if (live.current) live.current.hidden = true; }
  };

  /** Follows the pointer, the shape hidden where it was while it is drawn as it becomes. `change`: what it becomes; `keep`: once let go. */
  const follow = (event: PointerEvent, from: Held, name: string, change: (x: number, y: number) => { shape: Drawing; x: number; y: number }, keep: (now: { shape: Drawing; x: number; y: number }) => void, scroll = false) => {
    const on = sheet.current;
    if (!on) return;
    const { document } = session;
    let now: { shape: Drawing; x: number; y: number } | null = null;
    followPointer(event, on, {
      scroll,
      begin: () => { dragging.current = true; on.dataset.dragging = name; from.frame.style.visibility = 'hidden'; return true; },
      move: (x, y) => {
        now = change(x, y);
        put(now.shape, from.unit, now.x, now.y, true);
      },
      end: (kept) => {
        dragging.current = false;
        delete on.dataset.dragging;
        from.frame.style.visibility = '';
        if (line.current) line.current.hidden = true;
        if (kept && now) {
          // Something else changed it meanwhile: what was shown is no longer there.
          if (session.document !== document) session.refuse({ reason: 'stale', problems: [] });
          else keep(now);
        }
        again.current();
      },
    });
  };

  /** Another size or another turn: the picture drawn again, its strokes and its words at the scale they had. */
  const redraw = (from: Held, now: { shape: Drawing; x: number; y: number }, grip: Grip) => {
    const on = sheet.current;
    const { selection } = session;
    const { picture } = session.state();
    if (!on || !picture || !selection) return;
    const image = shapeImage(now.shape);
    const width = widthAfter(picture.width, from.shape, now.shape);
    const next = { ...image, width: from.free ? Math.round(width) : width };
    if (!from.free) { session.run({ type: 'picture', change: { replace: next } }, selection); return; }
    const writing = writingOf(on);
    const block = session.document.blocks.find((item) => item.id === from.blockId);
    const seen = bounds(now.shape);
    const share = (x: number) => ((x - writing.left) * 100) / writing.width;
    // The side across from the one pulled stays, a width in whole per cents or not.
    const middle = share(now.x);
    const half = ((seen.width * from.unit) / writing.width) * 50;
    const side = SIDES.includes(grip as (typeof SIDES)[number]) ? grip : '';
    const left = side.includes('w') ? middle + half - next.width : side.includes('e') ? middle - half : middle - next.width / 2;
    const over = block?.kind === 'image' ? block.inset?.top ?? 0 : 0;
    const last = session.document.blocks.at(-1)?.id === from.blockId;
    const gone = now.y - (seen.height * from.unit) / 2 - (from.y - (bounds(from.shape).height * from.unit) / 2);
    session.run({ type: 'picture', change: { replace: { ...next, inset: { left, top: last ? over + gone / (MM_PX * scaleOf(on)) : over } } } }, selection);
  };

  const pull = (event: PointerEvent, grip: Grip) => {
    const on = sheet.current;
    const from = held();
    if (!on || !from) return;
    let keep = event.shiftKey;
    const keys = (now: KeyboardEvent | PointerEvent) => { keep = now.shiftKey; };
    const view = on.ownerDocument.defaultView!;
    const heard = ['pointermove', 'keydown', 'keyup'] as const;
    for (const name of heard) view.addEventListener(name, keys, true);
    const silent = () => { for (const name of heard) view.removeEventListener(name, keys, true); for (const name of ['pointerup', 'pointercancel']) view.removeEventListener(name, silent, true); };
    for (const name of ['pointerup', 'pointercancel']) view.addEventListener(name, silent, true);
    const room = writingOf(on);
    const tall = parseFloat(getComputedStyle(on).getPropertyValue('--ne-picture-height')) * MM_PX * scaleOf(on);
    const most = { width: room.width / from.unit, height: (tall || room.width * 1.4) / from.unit };
    follow(event, from, 'shape', (x, y) => {
      if (grip === 'turn') return { shape: turnShape(from.shape, { x: x - from.x, y: y - from.y }, keep), x: from.x, y: from.y };
      const next = pullShape(from.shape, grip, { x: (x - event.clientX) / from.unit, y: (y - event.clientY) / from.unit }, { keep, most });
      return { shape: next.shape, x: from.x + next.x * from.unit, y: from.y + next.y * from.unit };
    }, (now) => redraw(from, now, grip));
  };

  const carry = (event: PointerEvent, from: Held) => {
    const on = sheet.current;
    if (!on) return;
    const seen = bounds(from.shape);
    const [width, height] = [seen.width * from.unit, seen.height * from.unit];
    let landing: Landing | null = null;
    follow(event, from, 'move', (x, y) => {
      landing = landingOf(session, on, { left: from.x + x - event.clientX - width / 2, top: from.y + y - event.clientY - height / 2, width, height }, from.blockId);
      const mark = line.current;
      const desk = mark?.parentElement;
      if (mark && desk) {
        mark.hidden = landing.y === null;
        delete mark.dataset.side;
        if (landing.y !== null) {
          const base = desk.getBoundingClientRect();
          const scale = scaleOf(desk);
          const writing = writingOf(on);
          Object.assign(mark.style, { top: `${(landing.y - base.top) / scale + desk.scrollTop}px`, left: `${(writing.left - base.left) / scale + desk.scrollLeft}px`, width: `${writing.width / scale}px` });
        }
      }
      return { shape: from.shape, x: landing.left + width / 2, y: from.y + y - event.clientY };
    }, () => {
      const at = whole(from.blockId);
      // Where a host keeps a place for its own, the next nearest one.
      const found = landing?.places.find((place) => session.result({ type: 'move', blockId: from.blockId, ...place }, at).status !== 'refused');
      if (found) session.run({ type: 'move', blockId: from.blockId, ...found }, at);
      session.focus(at);
    }, true);
  };

  const again = useRef(place);
  const press = useRef<(event: PointerEvent) => void>(() => {});
  useLayoutEffect(() => {
    again.current = place;
    press.current = (event) => {
      const on = sheet.current;
      if (!on || event.pointerType !== 'mouse' || session.composing || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) return;
      const shown = event.target.closest<HTMLElement>('.ne-frame');
      const block = session.document.blocks.find((item) => item.id === shown?.closest<HTMLElement>('[data-block]')?.dataset.block);
      if (block?.kind !== 'image' || block.wrap) return;
      const from = heldAt(block.id, shown, block.src, block.crop, true);
      // Its click still selects it: only the drag is taken from the selection.
      if (from) { event.stopImmediatePropagation(); carry(event, from); }
    };
    place();
  });
  useLayoutEffect(() => {
    const on = sheet.current;
    if (!on || !active) return;
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => again.current());
    observer?.observe(on);
    const scrolled = () => again.current();
    const pressed = (event: PointerEvent) => press.current(event);
    on.addEventListener('scroll', scrolled, { capture: true, passive: true });
    on.addEventListener('load', scrolled, true);
    on.addEventListener('pointerdown', pressed, true);
    return () => { observer?.disconnect(); on.removeEventListener('scroll', scrolled, true); on.removeEventListener('load', scrolled, true); on.removeEventListener('pointerdown', pressed, true); };
  }, [sheet, active]);

  if (!active) return null;
  return (
    <>
      <canvas ref={live} hidden aria-hidden="true" className="ne-shape-live" />
      <div ref={frame} hidden aria-hidden="true" className="ne-shape-box" onMouseDown={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (event.button !== 0 || session.composing || !(event.target instanceof HTMLElement)) return;
          const { grip } = event.target.dataset;
          if (grip) { pull(event.nativeEvent, grip as Grip); return; }
          const from = held();
          if (from?.free) carry(event.nativeEvent, from);
        }}>
        {[...SIDES, ...ENDS, 'turn'].map((grip) => <span key={grip} data-grip={grip} hidden />)}
      </div>
    </>
  );
}
