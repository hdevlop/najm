import { useLayoutEffect, type RefObject } from 'react';
import { caretAt, flowOf, isCellSelection, isRangeSelection, isTextSelection, piecesOf, rangeIn, valueOf, type DocumentPoint, type DocumentSelection, type Flow, type FlowRange, type Place, type RangeSelection, type TextSelection } from '../document/selection';
import { paragraphStart } from '../document/text';
import type { CellPlace } from '../text/cells';
import { areaOf, fieldId, type EditorSession } from './session';
import { offsetNear, paintSelection, pointAt, scrollerOf, viewOf } from './sheet';

/** How far the pointer goes before a press is a drag, and the edge of the view that scrolls it. */
const DRAG_PX = 4;
const EDGE_PX = 36;
/** What a press acts on by itself. */
export const CONTROLS = 'button, input, select, textarea, a';

/** A control a block of the host's draws is the host's: a press or a click there does not move the editor's selection. */
const hostControl = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest(`.ne-extension :is(${CONTROLS}, [contenteditable], label)`));
const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation(); };
const before = (a: Place, b: Place) => a.index < b.index || (a.index === b.index && a.offset <= b.offset);
const collapsed = (point: DocumentPoint): RangeSelection => ({ anchor: point, focus: point });
const pointOf = (flow: Flow, { index, offset }: Place): DocumentPoint => ({ blockId: flow.blocks[index].id, offset });

/** A tap takes the selection to there: past an end it goes on to it, inside it stops at it. Words by the paragraph. */
function reached(flow: Flow, range: FlowRange, point: DocumentPoint): RangeSelection | null {
  const at = rangeIn(flow, collapsed(point));
  if (!at) return null;
  const back = at.from.index < range.from.index || (at.from.index === range.from.index && at.to.offset < range.from.offset);
  const text = flow.text(flow.blocks[at.from.index]);
  let focus = point;
  if (text) {
    const value = valueOf(text);
    const end = value.indexOf('\n', at.from.offset);
    focus = { blockId: text.id, offset: back ? paragraphStart(value, at.from.offset) : end < 0 ? value.length : end };
  }
  return { anchor: pointOf(flow, back ? range.to : range.from), focus };
}

/** Where a Shift+click begins: the end of the selection away from it. */
function anchorOf(flow: Flow, selection: DocumentSelection | null, to: DocumentPoint): DocumentPoint | null {
  if (isRangeSelection(selection)) return selection.anchor;
  if (!selection || !('blockId' in selection)) return null;
  // From a cell to what is out of its table: the table with it.
  if (!isTextSelection(selection) || selection.cell) return { blockId: selection.blockId, whole: true };
  const { blockId, start, end } = selection;
  const order = (id: string) => flow.blocks.findIndex((block) => block.id === id);
  return { blockId, offset: order(to.blockId) > order(blockId) ? start : end };
}

/**
 * One selection over a sheet's texts, tables, pictures and other blocks:
 * dragged over, clicked, or taken further with Shift. Inside one text the
 * browser's own selection is left to it.
 */
export function usePointerSelection(session: EditorSession, sheet: RefObject<HTMLElement | null>, active: boolean) {
  useLayoutEffect(() => {
    const root = sheet.current;
    const view = root?.ownerDocument.defaultView;
    if (!root || !view || !active) return;
    const flow = () => flowOf(session.document, session.options.host);
    /** The caret among a cell's words, at the ones nearest the pointer. */
    const inCell = (blockId: string, cell: CellPlace, event: MouseEvent): TextSelection => {
      const field = session.places.get(fieldId(blockId, cell));
      const start = (field && offsetNear(field, event.clientX, event.clientY)) ?? 0;
      return { blockId, cell, start, end: start };
    };
    /** The cell a selection of this table began at. */
    const cellFrom = (blockId: string): CellPlace | null => {
      const { selection } = session;
      if (!selection || !('blockId' in selection) || selection.blockId !== blockId) return null;
      return isCellSelection(selection) ? selection.cells : selection.cell ?? null;
    };
    const at = (event: MouseEvent) => (event.target instanceof Element && !event.target.closest(CONTROLS) ? pointAt(root, flow(), event.clientX, event.clientY) : null);
    let stopDrag = () => {};
    let endPress = () => {};

    /** The press and the click it ends in are the selection's: nothing under them takes them. */
    const keepPress = () => {
      const stop = () => {
        root.removeEventListener('mousedown', swallow, true);
        view.removeEventListener('click', swallow, true);
        view.removeEventListener('pointerup', later, true);
        view.removeEventListener('pointercancel', later, true);
        endPress = () => {};
      };
      endPress = stop;
      const later = () => { view.setTimeout(stop); };
      root.addEventListener('mousedown', swallow, true);
      view.addEventListener('click', swallow, true);
      view.addEventListener('pointerup', later, true);
      view.addEventListener('pointercancel', later, true);
    };

    function drag(event: PointerEvent, anchor: NonNullable<ReturnType<typeof pointAt>>) {
      const sheetNow = root!;
      let [x, y] = [event.clientX, event.clientY];
      let now: DocumentSelection | null = null;
      let over: CellPlace | null = null;
      let frame = 0;
      let clear = () => {};
      const step = () => {
        frame = 0;
        const blocks = flow();
        const to = pointAt(sheetNow, blocks, x, y);
        now = null;
        if (to && to.point.blockId !== anchor.point.blockId) {
          const next = { anchor: anchor.point, focus: to.point };
          const range = rangeIn(blocks, next);
          if (range && piecesOf(blocks, range).length) now = next;
        } else if (to?.cell && anchor.cell && (to.cell.row !== anchor.cell.row || to.cell.column !== anchor.cell.column)) {
          const table = session.document.blocks.find((block) => block.id === anchor.point.blockId);
          over = to.cell;
          if (table?.kind === 'table') now = { blockId: table.id, cells: areaOf(table, anchor.cell, to.cell) };
        }
        sheetNow.toggleAttribute('data-selecting', now !== null);
        clear();
        clear = paintSelection(sheetNow, session.document, session.options.host, now);
        if (!now) return;
        const scroller = scrollerOf(sheetNow);
        const { top, bottom } = viewOf(scroller);
        const past = y < top + EDGE_PX ? y - top - EDGE_PX : y > bottom - EDGE_PX ? y - bottom + EDGE_PX : 0;
        if (past) { scroller.scrollBy({ top: past / 2 }); frame = view!.requestAnimationFrame(step); }
      };
      const stop = () => {
        view!.removeEventListener('pointermove', move, true);
        view!.removeEventListener('pointerup', end, true);
        view!.removeEventListener('pointercancel', stop, true);
        view!.cancelAnimationFrame(frame);
        clear();
        sheetNow.removeAttribute('data-selecting');
        stopDrag = () => {};
      };
      const move = (moved: PointerEvent) => {
        if (moved.pointerId !== event.pointerId) return;
        if (!(moved.buttons & 1)) { stop(); return; }
        if (!now && Math.abs(moved.clientX - event.clientX) + Math.abs(moved.clientY - event.clientY) < DRAG_PX) return;
        [x, y] = [moved.clientX, moved.clientY];
        frame ||= view!.requestAnimationFrame(step);
      };
      const end = (ended: PointerEvent) => {
        if (ended.pointerId !== event.pointerId) return;
        if (frame) step();
        const chosen = now;
        stop();
        if (!chosen) return;
        ended.stopPropagation();
        endPress = () => { view!.removeEventListener('click', swallow, true); endPress = () => {}; };
        view!.addEventListener('click', swallow, true);
        view!.setTimeout(endPress);
        if (isCellSelection(chosen) && anchor.cell && over) session.selectCells(chosen.blockId, anchor.cell, over);
        else session.focus(chosen);
      };
      view!.addEventListener('pointermove', move, true);
      view!.addEventListener('pointerup', end, true);
      view!.addEventListener('pointercancel', stop, true);
      stopDrag = stop;
    }

    const press = (event: PointerEvent) => {
      // The next press may come before what the last one left is cleared.
      stopDrag();
      endPress();
      const pressed = hostControl(event.target) ? null : at(event);
      if (!pressed || session.composing || (session.touching && event.pointerType !== 'mouse')) return;
      const blocks = flow();
      const { selection } = session;
      if (event.button === 2) {
        // The menu of the browser, over what is selected, is for it.
        const [range, there] = [isRangeSelection(selection) ? rangeIn(blocks, selection) : null, rangeIn(blocks, collapsed(pressed.point))];
        if (range && there && before(range.from, there.from) && before(there.to, range.to)) keepPress();
        return;
      }
      if (event.button !== 0) return;
      if (event.shiftKey) {
        const { blockId } = pressed.point;
        const cell = pressed.cell && cellFrom(blockId);
        if (cell && pressed.cell) {
          if (isTextSelection(selection) && cell.row === pressed.cell.row && cell.column === pressed.cell.column) return;
          keepPress();
          session.selectCells(blockId, cell, pressed.cell);
          return;
        }
        const from = anchorOf(blocks, selection, pressed.point);
        if (!from || (isTextSelection(selection) && from.blockId === pressed.point.blockId)) return;
        keepPress();
        session.focus({ anchor: from, focus: pressed.point });
        return;
      }
      if (event.pointerType === 'mouse' && !event.ctrlKey && !event.metaKey && !event.altKey) drag(event, pressed);
    };
    /** A thing has no place for the keyboard: the press does not take it away, and the click selects it. */
    const down = (event: MouseEvent) => {
      if (event.target instanceof Element && !event.target.closest(`[data-ne-field], ${CONTROLS}`) && !hostControl(event.target)) event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (event.button !== 0 || !(event.target instanceof Element) || hostControl(event.target)) return;
      const there = at(event);
      if (!there || session.composing) return;
      const blocks = flow();
      const { selection } = session;
      if (session.touching && isRangeSelection(selection)) {
        swallow(event);
        const range = rangeIn(blocks, selection);
        const next = range && reached(blocks, range, there.point);
        if (next) session.focus(next);
        return;
      }
      if (session.touching && isCellSelection(selection)) {
        swallow(event);
        const cell = there.cell && cellFrom(there.point.blockId);
        if (cell && there.cell) { session.selectCells(there.point.blockId, cell, there.cell); session.touching = true; return; }
        session.touching = false;
      }
      // In a field the browser puts the caret itself; when it did not (a tap on an empty line of a
      // cell, the keyboard left on what was selected before), the editor does.
      const field = event.target.closest('[data-ne-field]');
      const caret = view.getSelection()?.focusNode;
      if (field && caret && field.contains(caret)) return;
      const place = rangeIn(blocks, collapsed(there.point));
      if (there.cell) {
        const { point: { blockId }, cell, picture } = there;
        session.focus(picture === undefined ? inCell(blockId, cell, event) : { blockId, cell, picture });
      } else if (there.point.whole) session.focus(collapsed(there.point));
      // Beside the words, in the margin or under the last of them: the caret goes to the nearest.
      else if (place) session.focus(caretAt(blocks, place.from));
    };
    root.addEventListener('pointerdown', press, true);
    root.addEventListener('mousedown', down);
    root.addEventListener('click', click, true);
    return () => {
      stopDrag();
      endPress();
      root.removeEventListener('pointerdown', press, true);
      root.removeEventListener('mousedown', down);
      root.removeEventListener('click', click, true);
    };
  }, [session, sheet, active]);
}
