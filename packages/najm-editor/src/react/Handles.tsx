import { useLayoutEffect, useRef, type RefObject } from 'react';
import { isPictureSelection, isRangeSelection } from '../document/selection';
import { dragLine, dragSize, dragThing, freeSide, handledAt, lineAt, type Line } from './drag';
import { scaleOf } from './measure';
import { CONTROLS } from './range';
import { whole, type EditorSession } from './session';
import { drawingOf } from '../document/drawing';
import { ShapeHandles } from './ShapeHandles';
import { blockOf, pictureOn, rowsOf } from './sheet';

/**
 * What is taken hold of on the sheet: a grip that carries the thing selected,
 * the corner that sizes a picture, the lines of the cell the caret is in. They
 * stand over the sheet, never in what is written. Everything they do has a
 * button and keys too: they are not read aloud.
 */
export function Handles({ session, sheet, active }: { session: EditorSession; sheet: RefObject<HTMLElement | null>; active: boolean }) {
  const move = useRef<HTMLSpanElement>(null);
  const size = useRef<HTMLSpanElement>(null);
  const column = useRef<HTMLSpanElement>(null);
  const row = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLSpanElement>(null);
  const held = useRef<{ thing: string | null; column: Line | null; row: Line | null }>({ thing: null, column: null, row: null });

  const shownPicture = (on: HTMLElement) => {
    const { selection } = session;
    if (isPictureSelection(selection)) return pictureOn(on, selection);
    return isRangeSelection(selection) ? blockOf(on, selection.anchor.blockId)?.querySelector<HTMLElement>('.ne-frame') ?? null : null;
  };
  const place = () => {
    const on = sheet.current;
    const desk = on?.closest<HTMLElement>('.ne-desk');
    if (!on || !desk || !active) return;
    const { selection } = session;
    const base = desk.getBoundingClientRect();
    const scale = scaleOf(desk);
    const put = (handle: HTMLElement | null, x: number | null, y = 0) => {
      if (!handle) return;
      handle.hidden = x === null;
      if (x !== null) Object.assign(handle.style, { left: `${(x - base.left) / scale + desk.scrollLeft}px`, top: `${(y - base.top) / scale + desk.scrollTop}px` });
    };
    const { picture, table, cell } = handledAt(session, on, selection);
    const only = isRangeSelection(selection) && selection.anchor.blockId === selection.focus.blockId && (selection.anchor.whole || selection.focus.whole) ? selection.anchor.blockId : null;
    // A drawn shape has grips of its own, and is carried by itself.
    const drawn = picture && !picture.crop && drawingOf(picture.src);
    const thing = table?.blockId ?? (drawn && !picture.wrap ? null : only);
    const rightToLeft = getComputedStyle(on).direction === 'rtl';

    const element = thing === null ? null : blockOf(on, thing);
    const box = (element?.querySelector('.ne-frame, table') ?? element)?.getBoundingClientRect();
    put(move.current, box ? (rightToLeft && table ? box.right : box.left) : null, box?.top);

    const sized = drawn ? null : picture;
    const frame = sized && shownPicture(on)?.getBoundingClientRect();
    put(size.current, frame ? frame[freeSide(sized.align)] : null, frame?.bottom);
    if (size.current && picture) size.current.dataset.side = freeSide(picture.align);

    let lines: { column: Line | null; row: Line | null } = { column: null, row: null };
    if (cell && table) {
      const [top, first] = cell.dataset.cell!.split(':').map(Number);
      const inner = cell.getBoundingClientRect();
      const last = first + cell.colSpan - 1;
      // The outer side of the last column does not move: the line before it does.
      const at = last < table.columns - 1 ? last : first - 1;
      lines = { column: at >= 0 ? { blockId: table.blockId, axis: 'column', at } : null, row: { blockId: table.blockId, axis: 'row', at: top + rowsOf(cell) - 1 } };
      put(column.current, at >= 0 ? ((at === last) === rightToLeft ? inner.left : inner.right) : null, (inner.top + inner.bottom) / 2);
      put(row.current, (inner.left + inner.right) / 2, inner.bottom);
    } else {
      put(column.current, null);
      put(row.current, null);
    }
    held.current = { thing, ...lines };
  };

  // After each draw, and when a font or a picture that loads moves what is drawn.
  const again = useRef(place);
  useLayoutEffect(() => { again.current = place; place(); });
  useLayoutEffect(() => {
    const on = sheet.current;
    if (!on || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => again.current());
    observer.observe(on);
    // A wide table scrolled sideways inside itself.
    const scrolled = () => again.current();
    on.addEventListener('scroll', scrolled, { capture: true, passive: true });
    return () => { observer.disconnect(); on.removeEventListener('scroll', scrolled, true); };
  }, [sheet, active]);

  // A mouse takes the lines of any table, and a picture itself, with no handle.
  useLayoutEffect(() => {
    const on = sheet.current;
    if (!on || !active) return;
    const free = (event: PointerEvent) => event.pointerType === 'mouse' && !session.composing && !on.dataset.dragging;
    const over = (event: PointerEvent) => {
      const found = free(event) && !event.buttons ? lineAt(session, on, event) : null;
      if (found) on.dataset.line = found.axis; else if (on.dataset.line) delete on.dataset.line;
    };
    const press = (event: PointerEvent) => {
      if (!free(event) || event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element) || event.target.closest(CONTROLS)) return;
      const found = lineAt(session, on, event);
      if (found) {
        event.preventDefault();
        event.stopImmediatePropagation();
        dragLine(session, on, event, found, { onMove: () => again.current(), onEnd: () => again.current() });
        return;
      }
      const image = event.target.closest<HTMLElement>('.ne-frame')?.closest<HTMLElement>('[data-block]')?.dataset.block;
      if (image === undefined || session.touching || !line.current) return;
      // Its click still selects it: only the drag is taken from the selection.
      event.stopImmediatePropagation();
      dragThing(session, on, event, image, line.current);
    };
    on.addEventListener('pointermove', over);
    on.addEventListener('pointerdown', press, true);
    return () => { on.removeEventListener('pointermove', over); on.removeEventListener('pointerdown', press, true); };
  }, [session, sheet, active]);

  if (!active) return null;
  const shown = { onMove: () => again.current(), onEnd: () => again.current() };
  const grip = (ref: RefObject<HTMLSpanElement | null>, name: string, run: (event: PointerEvent, on: HTMLElement) => void, click?: () => void) => (
    <span ref={ref} hidden aria-hidden="true" className={`ne-handle ne-handle-${name}`} onMouseDown={(event) => event.preventDefault()} onClick={click}
      onPointerDown={(event) => { if (event.button === 0 && sheet.current && !session.composing) run(event.nativeEvent, sheet.current); }} />
  );
  return (
    <>
      <ShapeHandles session={session} sheet={sheet} line={line} active={active} />
      {grip(move, 'move', (event, on) => { const { thing } = held.current; if (thing !== null && line.current) dragThing(session, on, event, thing, line.current); },
        () => { const { thing } = held.current; if (thing !== null) session.focus(whole(thing)); })}
      {grip(size, 'size', (event, on) => { const picture = shownPicture(on); if (picture) dragSize(session, on, event, picture, shown); })}
      {grip(column, 'column', (event, on) => { if (held.current.column) dragLine(session, on, event, held.current.column, shown); })}
      {grip(row, 'row', (event, on) => { if (held.current.row) dragLine(session, on, event, held.current.row, shown); })}
      <span ref={line} hidden aria-hidden="true" className="ne-drop" />
    </>
  );
}
