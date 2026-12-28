import { placeOf, type BlockPlace } from '../commands/move';
import type { TableChange } from '../commands/objects';
import type { ImageBlock } from '../document/model';
import { flowOf, isCellSelection, isPictureSelection, isTextSelection, type DocumentSelection } from '../document/selection';
import { mergeAt, widthsOf } from '../text/grid';
import { whole, type EditorSession } from './session';
import { SHEET_GAP, scaleOf } from './measure';
import { blockOf, cellOn, rowsOf, scrollerOf, viewOf } from './sheet';

/** How far the pointer goes before a press is a drag, and the edge of the view that scrolls it. */
const DRAG_PX = 4;
const EDGE_PX = 36;
/** How close to a line of a table a mouse takes it, and how far over a finger the place it shows is. */
const LINE_PX = 4;
const FINGER_PX = 24;
const MM_PX = 96 / 25.4;

const swallow = (event: Event) => { event.preventDefault(); event.stopPropagation(); };

/**
 * Follows a pointer from its press until it is let go, wherever it goes.
 * `begin`: once it has moved enough to be a drag; false gives it up. Escape,
 * a call of the system or a second finger gives it up too: `end(false)`. The
 * click a drag ends in is nobody's.
 */
export function followPointer(event: PointerEvent, sheet: HTMLElement, { begin, move, end, scroll = false }: {
  begin: () => boolean; move: (x: number, y: number) => void; end: (kept: boolean) => void;
  /** Whether the page scrolls when the pointer is held at its edge. */
  scroll?: boolean;
}) {
  const view = sheet.ownerDocument.defaultView!;
  let [x, y] = [event.clientX, event.clientY];
  let started = false;
  let frame = 0;
  const step = () => {
    frame = 0;
    move(x, y);
    if (!scroll) return;
    const scroller = scrollerOf(sheet);
    const { top, bottom } = viewOf(scroller);
    const past = y < top + EDGE_PX ? y - top - EDGE_PX : y > bottom - EDGE_PX ? y - bottom + EDGE_PX : 0;
    if (past) { scroller.scrollBy({ top: past / 2 }); frame = view.requestAnimationFrame(step); }
  };
  /** `held`: given up with the pointer still down, whose click comes only once it is let go. */
  const stop = (kept: boolean, held = false) => {
    for (const [name, run] of listeners) view.removeEventListener(name, run as EventListener, true);
    if (frame) { view.cancelAnimationFrame(frame); if (kept) move(x, y); }
    if (!started) return;
    view.addEventListener('click', swallow, true);
    const over = () => { for (const name of ['pointerup', 'pointercancel']) view.removeEventListener(name, later, true); view.removeEventListener('pointerdown', over, true); view.removeEventListener('click', swallow, true); };
    const later = () => { view.setTimeout(over); };
    if (held) { for (const name of ['pointerup', 'pointercancel']) view.addEventListener(name, later, true); view.addEventListener('pointerdown', over, true); } else later();
    end(kept);
  };
  const moved = (now: PointerEvent) => {
    if (now.pointerId !== event.pointerId) return;
    if (!started) {
      if (Math.abs(now.clientX - event.clientX) + Math.abs(now.clientY - event.clientY) < DRAG_PX) return;
      if (!begin()) { stop(false); return; }
      started = true;
    }
    now.preventDefault();
    [x, y] = [now.clientX, now.clientY];
    frame ||= view.requestAnimationFrame(step);
  };
  const listeners: [string, (event: never) => void][] = [
    ['pointermove', moved],
    ['pointerup', (now: PointerEvent) => { if (now.pointerId === event.pointerId) stop(started); }],
    ['pointercancel', (now: PointerEvent) => { if (now.pointerId === event.pointerId) stop(false); }],
    ['pointerdown', (now: PointerEvent) => { if (now.pointerId !== event.pointerId) stop(false); }],
    ['keydown', (now: KeyboardEvent) => { if (started && now.key === 'Escape') { swallow(now); stop(false, true); } }],
  ];
  for (const [name, run] of listeners) view.addEventListener(name, run as EventListener, true);
}

/** How large the page is drawn: one, unless something around it scales it. */
export function writingOf(sheet: HTMLElement) {
  const box = sheet.getBoundingClientRect();
  const { paddingLeft, paddingRight } = getComputedStyle(sheet);
  const scale = scaleOf(sheet);
  const left = box.left + parseFloat(paddingLeft) * scale;
  return { left, width: box.right - parseFloat(paddingRight) * scale - left };
}

// ---- A table's lines --------------------------------------------------------

/** The line after that column or row. */
export type Line = { blockId: string; axis: 'column' | 'row'; at: number };

/** The line of a table a mouse is on: between two columns, or under a row. */
export function lineAt(session: EditorSession, sheet: HTMLElement, event: PointerEvent): Line | null {
  const cell = event.target instanceof Element ? event.target.closest<HTMLTableCellElement>('[data-cell]') : null;
  const blockId = cell?.closest<HTMLElement>('[data-block]')?.dataset.block;
  const table = session.document.blocks.find((block) => block.id === blockId);
  if (!cell || !sheet.contains(cell) || table?.kind !== 'table') return null;
  const [row, column] = cell.dataset.cell!.split(':').map(Number);
  const box = cell.getBoundingClientRect();
  const fromRight = box.right - event.clientX <= LINE_PX;
  if (fromRight || event.clientX - box.left <= LINE_PX) {
    const after = fromRight === (getComputedStyle(sheet).direction === 'ltr');
    const at = after ? column + cell.colSpan - 1 : column - 1;
    if (at >= 0 && at < table.align.length - 1) return { blockId: table.id, axis: 'column', at };
  }
  if (event.clientY - box.top <= LINE_PX && row > 0) return { blockId: table.id, axis: 'row', at: row - 1 };
  return box.bottom - event.clientY <= LINE_PX ? { blockId: table.id, axis: 'row', at: row + rowsOf(cell) - 1 } : null;
}

/** How tall a row is drawn, in millimetres. */
export function rowHeight(sheet: HTMLElement, blockId: string, row: number) {
  const line = blockOf(sheet, blockId)?.querySelectorAll('tr:not(.ne-turn)')[row];
  return line ? line.getBoundingClientRect().height / scaleOf(sheet) / MM_PX : 0;
}

/** A column or a row made another size by its line, shown as it will be, then one change. */
export function dragLine(session: EditorSession, sheet: HTMLElement, event: PointerEvent, { blockId, axis, at }: Line, { onMove, onEnd }: { onMove?: () => void; onEnd?: () => void } = {}) {
  const { document } = session;
  const block = document.blocks.find((item) => item.id === blockId);
  const table = blockOf(sheet, blockId)?.querySelector('table');
  if (block?.kind !== 'table' || !table) return;
  const { width } = table.getBoundingClientRect();
  const rightToLeft = getComputedStyle(table).direction === 'rtl';
  const before = rowHeight(sheet, blockId, at);
  const columns = table.querySelectorAll('col');
  const line = table.querySelectorAll<HTMLElement>('tr:not(.ne-turn)')[at];
  const selection = session.selection ?? whole(blockId);
  let change: TableChange | null = null;
  const show = (next: typeof block) => {
    if (axis === 'column') widthsOf(next).forEach((share, column) => { columns[column].style.width = `${share}%`; });
    else line.style.height = next.heights?.[at] ? `${next.heights[at]}mm` : '';
  };
  followPointer(event, sheet, {
    begin: () => { sheet.dataset.dragging = axis; return true; },
    move: (x, y) => {
      const wanted: TableChange = axis === 'column' ? { width: ((rightToLeft ? -1 : 1) * (x - event.clientX) * 100) / width, column: at } : { height: before + (y - event.clientY) / scaleOf(sheet) / MM_PX, row: at };
      const result = session.result({ type: 'table', change: wanted, blockId }, selection);
      change = result.status === 'done' ? wanted : null;
      const next = result.status === 'done' ? result.document.blocks.find((item) => item.id === blockId) : block;
      if (next?.kind === 'table') show(next);
      onMove?.();
    },
    end: (kept) => {
      delete sheet.dataset.dragging;
      show(block);
      if (kept && change && session.document === document) session.run({ type: 'table', change, blockId }, selection);
      onEnd?.();
    },
  });
}

// ---- A picture's size -------------------------------------------------------

/** The side of a picture that is free to go: from the other one it keeps its place. */
export const freeSide = (align: ImageBlock['align']) => (align === 'right' ? 'left' : 'right');

/** The picture selected made larger or smaller by its corner. */
export function dragSize(session: EditorSession, sheet: HTMLElement, event: PointerEvent, shown: HTMLElement, { onMove, onEnd }: { onMove: () => void; onEnd: () => void }) {
  const { document, selection } = session;
  const { picture } = session.state();
  if (!picture || !selection) return;
  const { width } = shown.getBoundingClientRect();
  // Beside its words, the block around it has its width.
  const sized = picture.wrap && !picture.cell ? shown.closest<HTMLElement>('.ne-image')! : shown;
  const before = sized.style.width;
  const [unit, full] = picture.cell ? ['mm', MM_PX * scaleOf(sheet)] as const : ['%', writingOf(sheet).width / 100] as const;
  const direction = (freeSide(picture.align) === 'left' ? -1 : 1) * (picture.align === 'center' ? 2 : 1);
  let change: { width: number } | null = null;
  followPointer(event, sheet, {
    begin: () => { sheet.dataset.dragging = 'size'; return true; },
    move: (x) => {
      const wanted = { width: Math.max(0.1, (width + direction * (x - event.clientX)) / full) };
      const result = session.result({ type: 'picture', change: wanted }, selection);
      change = result.status === 'done' ? wanted : null;
      const block = result.status === 'done' ? result.document.blocks.find((item) => item.id === picture.blockId) : null;
      const next = block?.kind === 'image' ? block.width : block?.kind === 'table' && isPictureSelection(selection)
        ? block.pictures?.filter((item) => item.row === selection.cell.row && item.column === selection.cell.column)[selection.picture]?.width : undefined;
      sized.style.width = next === undefined ? before : `${next}${unit}`;
      onMove();
    },
    end: (kept) => {
      delete sheet.dataset.dragging;
      sized.style.width = before;
      if (kept && change && session.document === document) session.run({ type: 'picture', change }, selection);
      onEnd();
    },
  });
}

// ---- To another place -------------------------------------------------------

type Spot = { y: number; to: BlockPlace; stays: boolean };

/** Every place a thing can go to, down the page as it is drawn, from the sheet's top. */
function spotsOf(session: EditorSession, sheet: HTMLElement, blockId: string | null): Spot[] {
  const flow = flowOf(session.document, session.options.host);
  const from = flow.blocks.findIndex((block) => block.id === blockId);
  const { top } = sheet.getBoundingClientRect();
  const spots: Spot[] = [];
  const add = (y: number, to: BlockPlace) => {
    const place = placeOf(flow, to);
    if (place) spots.push({ y: y - top, to, stays: from >= 0 && !place.offset && (place.index === from || place.index === from + 1) });
  };
  let last = 0;
  flow.blocks.forEach((block, index) => {
    const element = blockOf(sheet, block.id);
    if (!element) return;
    const box = element.getBoundingClientRect();
    const previous = flow.blocks[index - 1];
    // Beside a picture the words begin at its top: that place is the picture's own.
    if (!(previous?.kind === 'image' && previous.wrap && block.kind === 'text')) add(spots.length ? (Math.min(last, box.top) + box.top) / 2 : box.top, { before: block.id });
    if (flow.text(block)) for (const paragraph of Array.from(element.querySelectorAll<HTMLElement>(':scope > [data-paragraph]')).slice(1)) add(paragraph.getBoundingClientRect().top, { before: block.id, offset: Number(paragraph.dataset.paragraph) });
    last = Math.max(last, box.bottom);
  });
  add(last, { before: null });
  return spots;
}

/** Where a picture goes across the page: where it is, until the pointer leaves there for good. */
function sideAt(x: number, from: number, writing: { left: number; width: number }, wrap: boolean): ImageBlock['align'] | undefined {
  if (Math.abs(x - from) < writing.width * 0.12) return undefined;
  const share = (x - writing.left) / writing.width;
  if (wrap) return share < 0.5 ? 'left' : 'right';
  return share < 1 / 3 ? 'left' : share > 2 / 3 ? 'right' : 'center';
}

/** A thing taken to another place: a line shows where it goes, and a mark on it at which side a picture will be. */
export function dragThing(session: EditorSession, sheet: HTMLElement, event: PointerEvent, blockId: string, line: HTMLElement) {
  const { document } = session;
  const block = document.blocks.find((item) => item.id === blockId);
  const element = blockOf(sheet, blockId);
  if (!block || !element) return;
  let spots: Spot[] = [];
  let found: { spot: Spot; side?: ImageBlock['align'] } | null = null;
  const lift = event.pointerType === 'mouse' ? 0 : FINGER_PX;
  followPointer(event, sheet, {
    scroll: true,
    begin: () => {
      spots = spotsOf(session, sheet, blockId);
      sheet.dataset.dragging = 'move';
      element.setAttribute('data-moving', '');
      return true;
    },
    move: (x, y) => {
      const box = sheet.getBoundingClientRect();
      const at = y - lift - box.top;
      const spot = spots.reduce((best, next) => (Math.abs(next.y - at) < Math.abs(best.y - at) ? next : best));
      const writing = writingOf(sheet);
      const side = block.kind === 'image' ? sideAt(x, event.clientX, writing, Boolean(block.wrap)) : undefined;
      const turned = block.kind === 'image' && side !== undefined && side !== block.align;
      found = spot.stays && !turned ? null : { spot, ...(side ? { side } : {}) };
      line.hidden = !found;
      const around = line.parentElement!;
      const desk = around.getBoundingClientRect();
      const scale = scaleOf(around);
      Object.assign(line.style, { top: `${(box.top + spot.y - desk.top) / scale + around.scrollTop}px`, left: `${(writing.left - desk.left) / scale + around.scrollLeft}px`, width: `${writing.width / scale}px` });
      if (block.kind === 'image') line.dataset.side = side ?? block.align; else delete line.dataset.side;
    },
    end: (kept) => {
      delete sheet.dataset.dragging;
      element.removeAttribute('data-moving');
      line.hidden = true;
      if (!kept || !found) return;
      // Something else changed it meanwhile: what was shown is no longer there.
      if (session.document !== document) { session.refuse({ reason: 'stale', problems: [] }); return; }
      const { selection } = session;
      const within = selection && 'blockId' in selection && selection.blockId === blockId;
      session.run({ type: 'move', to: found.spot.to, blockId, ...(found.side ? { side: found.side } : {}) }, within ? selection : whole(blockId));
    },
  });
}

/** What the handles stand on: the picture selected, and the last cell selected, with its table. */
export function handledAt(session: EditorSession, sheet: HTMLElement, selection: DocumentSelection | null) {
  const { picture, table } = session.state();
  const block = table && session.document.blocks.find((item) => item.id === table.blockId);
  const inCells = isCellSelection(selection) || (isTextSelection(selection) && Boolean(selection.cell));
  if (!table || block?.kind !== 'table' || !inCells) return { picture, table, cell: null };
  const { row, column, rows, columns } = table.cells;
  const at = { row: row + rows - 1, column: column + columns - 1 };
  return { picture, table, cell: cellOn(sheet, table.blockId, mergeAt(block, at) ?? at) };
}

// ---- Where a shape is let go ------------------------------------------------

/** How close to a side or to the middle a shape goes to it, in pixels of the screen; and the room under a page's writing it is kept from. */
const SNAP_PX = 6;
const FOOT_PX = 4;

/** Where a shape would go: the places that may take it, nearest first, its left side on the screen, and the line between two blocks that shows it (null: none is needed). */
export interface Landing { places: { to: BlockPlace; side: ImageBlock['align']; inset?: { left: number; top: number } }[]; left: number; y: number | null }

/**
 * Where a shape let go with that box on the screen stands: across the page
 * where it is, at a side or in the middle when it is close to one; down the
 * page between the paragraphs nearest to its top, or, under the last of them,
 * exactly where it is. `blockId`: the shape itself; null for one just drawn.
 */
export function landingOf(session: EditorSession, sheet: HTMLElement, box: { left: number; top: number; width: number; height: number }, blockId: string | null): Landing {
  const writing = writingOf(sheet);
  const mm = MM_PX * scaleOf(sheet);
  const room = Math.max(0, writing.width - box.width);
  const free = Math.max(0, Math.min(room, box.left - writing.left));
  const held = ([['left', 0], ['center', room / 2], ['right', room]] as const).find(([, at]) => Math.abs(box.left - writing.left - at) <= SNAP_PX);
  const across = held ? held[1] : free;
  const middle = room ? free / room : 0.5;
  const side = held ? held[0] : middle < 1 / 3 ? 'left' : middle > 2 / 3 ? 'right' : 'center';
  const at = (top: number) => ({ side, ...(held && top < 0.5 ? {} : { inset: { left: (across * 100) / writing.width, top: Math.max(0, top) } }) });

  const { blocks } = session.document;
  const from = blocks.findIndex((block) => block.id === blockId);
  const own = from < 0 ? null : blockOf(sheet, blockId!)?.getBoundingClientRect() ?? null;
  const gapUnder = (id: string) => { const element = blockOf(sheet, id); return element ? parseFloat(getComputedStyle(element).marginBottom) * scaleOf(sheet) || 0 : 0; };
  /** What goes up by the shape's room once it is taken from there. */
  const taken = own ? own.height + gapUnder(blockId!) : 0;

  // One over the words goes anywhere over them, and stays with the block it is tied to.
  const tied = blocks[from];
  if (tied?.kind === 'image' && tied.over && own) {
    return { places: [{ to: { before: blocks[from + 1]?.id ?? null }, side, inset: { left: (across * 100) / writing.width, top: (box.top - own.top) / mm } }], left: writing.left + across, y: null };
  }

  // Where the document ends without it, and the blank under it.
  const others = blocks.filter((block) => block.id !== blockId);
  const last = others.at(-1);
  const shown = last && blockOf(sheet, last.id)?.getBoundingClientRect();
  const style = getComputedStyle(sheet);
  const said = (name: string) => parseFloat(style.getPropertyValue(name)) * mm || 0;
  const whole = sheet.getBoundingClientRect();
  const paged = sheet.dataset.view === 'pages';
  const first = whole.top + parseFloat(style.paddingTop) * scaleOf(sheet);
  const end = shown ? shown.bottom + gapUnder(last!.id) - (from >= 0 && from < blocks.length - 1 ? taken : 0) : first;
  if (!last || box.top >= end - SNAP_PX) {
    const pitch = paged ? said('--ne-page-height') + SHEET_GAP * scaleOf(sheet) : Infinity;
    const pageOf = (y: number) => (paged ? Math.max(0, Math.floor((y - whole.top) / pitch)) : 0);
    const foot = (page: number) => (paged ? whole.top + page * pitch + said('--ne-page-height') - said('--ne-page-bottom') : whole.top + said('--ne-page-height')) - FOOT_PX;
    const [page, ends] = [pageOf(box.top), pageOf(end)];
    const under = whole.top + page * pitch + said('--ne-page-top');
    // On a page after the words' own only when it has no room left on theirs: a page is not left blank for it.
    const over = page > ends && box.top - under + box.height > foot(ends) - end
      ? Math.min(box.top, foot(page) - box.height) - under : Math.min(box.top, foot(ends) - box.height) - end;
    return { places: [{ to: { before: null }, ...at(over / mm) }], left: writing.left + across, y: null };
  }
  const block = blocks[from];
  const kept = block?.kind === 'image' ? block.inset?.top ?? 0 : 0;
  const spots = spotsOf(session, sheet, blockId).map((spot) => {
    const y = whole.top + spot.y;
    // Its own place is where its picture begins; those after it, where they are once it has gone.
    return { ...spot, line: y, y: spot.stays && own ? own.top + kept * mm : own && y > own.top ? y - taken : y };
  });
  const sorted = spots.sort((a, b) => Math.abs(a.y - box.top) - Math.abs(b.y - box.top));
  return {
    places: sorted.map((spot) => ({ to: spot.to, ...at(spot.stays ? kept : 0) })), left: writing.left + across,
    y: sorted[0] && !sorted[0].stays ? sorted[0].line : null,
  };
}
