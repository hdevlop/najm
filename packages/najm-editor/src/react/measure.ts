import { listStarts } from '../document/direction';
import { defined, lockedBlocks, type EditorHost } from '../document/host';
import type { Block, EditorDocument, TableBlock } from '../document/model';
import { dealPages, type PageBlock, type PagePart, type PageRow } from '../page/pages';
import { PX_MM, pageRoom, type PageRoom } from '../page/sheet';
import type { Turn } from './TextContent';

/** The desk seen between two sheets, in CSS pixels. */
export const SHEET_GAP = 20;

/** How much further down a block stands for the pages that begin at it (`push`: its whole margin above) and in it. */
export type Shift = { push?: number; turns?: readonly Turn[] };

/** What a page shows of a block: a text from an offset up to another, a table from a row up to another; to the end when `to` is null. */
export type PageSlice = { blockId: string; from: number; to: number | null };
/** Something that will not be on paper as it should. `page` is from 0; `row`, the row of a table that alone is taller than a page. */
export type PageProblem = { kind: 'tooTall' | 'missingPicture' | 'unknownBlock'; blockId: string; row?: number; page: number };

/** One sheet, from the top of the first one, in CSS pixels: where it is, and where its writing begins. */
export type SheetPlace = {
  top: number; height: number; writing: number;
  /** The table that goes on here, its header repeated. */
  again?: string;
  /** From there to its first row, the sides of a joined cell the page cuts are hidden. */
  cover?: number;
};

export interface Laid {
  pages: readonly (readonly PageSlice[])[];
  problems: readonly PageProblem[];
  room: PageRoom;
  sheets: readonly SheetPlace[];
  shifts: ReadonlyMap<string, Shift>;
  /** The room over each picture at the foot of its page, on that page alone. */
  feet: ReadonlyMap<string, number>;
  /** What begins each page after the first, and where it should be on the sheet. */
  starts: readonly { blockId: string; at: number; line: boolean; y: number }[];
  height: number;
  /** The same for two layouts that are the same. */
  stamp: string;
}

/** The blocks with what is known of them from those before: whether the host can show them, and where a list goes on from. */
export function blocksOn({ blocks }: Pick<EditorDocument, 'blocks'>, host: EditorHost): { block: Block; locked: boolean; listFrom: number }[] {
  const locked = new Set(lockedBlocks({ blocks }, host).map((block) => block.blockId));
  const starts = listStarts(blocks);
  return blocks.map((block, index) => ({ block, locked: locked.has(block.id), listFrom: starts[index] }));
}

type Line = PageRow & { offset: () => number; gap?: number };
type Kept = { block: unknown; look: string; lines: Line[] };
/** What was measured of each block, for as long as it is drawn the same. */
export type Measured = WeakMap<Element, Kept>;

/** The offset of the first character on the line at `y`, or under it. */
function firstAt(node: HTMLElement, y: number) {
  const text = node.firstChild;
  const base = Number(node.dataset.offset);
  if (!text || text.nodeType !== Node.TEXT_NODE || node.closest('.ne-frac')) return base;
  const probe = node.ownerDocument.createRange();
  let low = 0;
  let high = text.textContent!.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    probe.setStart(text, middle);
    probe.setEnd(text, middle + 1);
    const box = probe.getBoundingClientRect();
    if ((box.top + box.bottom) / 2 < y) low = middle + 1; else high = middle;
  }
  return base + low;
}

/** The lines of a text as the browser broke them, from its top. Only the line a page begins at has its offset looked for. */
function linesOf(element: HTMLElement): Line[] {
  const origin = element.getBoundingClientRect().top;
  const rows: Line[] = [];
  for (const paragraph of element.querySelectorAll<HTMLElement>(':scope > [data-paragraph]')) {
    const box = paragraph.getBoundingClientRect();
    const lines: { top: number; bottom: number; node: HTMLElement }[] = [];
    for (const node of paragraph.querySelectorAll<HTMLElement>('[data-offset]')) {
      // A fraction is one box on its line, its terms over and under the others' middle.
      for (const rect of (node.closest('.ne-frac') ?? node).getClientRects()) {
        if (!rect.height) continue;
        const last = lines.at(-1);
        // Words beside one another share a line, whichever way they read.
        if (last && rect.top < last.bottom - Math.min(rect.height, last.bottom - last.top) / 2) {
          last.top = Math.min(last.top, rect.top);
          last.bottom = Math.max(last.bottom, rect.bottom);
        } else lines.push({ top: rect.top, bottom: rect.bottom, node });
      }
    }
    if (!lines.length) lines.push({ top: box.top, bottom: box.bottom, node: paragraph });
    let top = box.top;
    lines.forEach((line, index) => {
      const next = lines[index + 1];
      const bottom = next ? (line.bottom + next.top) / 2 : box.bottom;
      const y = top - origin;
      const before = rows.at(-1);
      rows.push({
        top: y, bottom: bottom - origin,
        ...(paragraph.dataset.keepNext === undefined ? {} : { keepNext: true }),
        ...(index ? {} : { breakBefore: paragraph.dataset.pageBreak !== undefined, gap: before ? y - before.bottom : 0 }),
        offset: () => (index ? firstAt(line.node, element.getBoundingClientRect().top + y) : Number(paragraph.dataset.paragraph)),
      });
      top = bottom;
    });
  }
  return rows;
}

/** A table's rows under its header; a cell joined to the one above keeps its row with it. */
function tableLines(element: HTMLElement, { merges = [], header }: TableBlock): Line[] {
  const origin = element.getBoundingClientRect().top;
  return Array.from(element.querySelectorAll('tbody > tr'), (row, index) => {
    const at = index + (header ? 1 : 0);
    const box = row.getBoundingClientRect();
    return { top: box.top - origin, bottom: box.bottom - origin, join: merges.some((merge) => merge.row < at && merge.row + merge.rows > at), offset: () => at };
  });
}

/** How large an element is seen beside its own size: something around it may scale it. Its width to the hair: `offsetWidth` is in whole pixels, too far off over several pages. */
export function scaleOf(element: HTMLElement) {
  const own = parseFloat(getComputedStyle(element).width);
  return (own && element.getBoundingClientRect().width / own) || 1;
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * The pages of a document, from one clean copy of it laid out as a single
 * flow (`flow`), with nothing of an editor in it. `running`: the heights of
 * its running lines as drawn.
 */
export function layPages(flow: HTMLElement, { blocks, page }: EditorDocument, host: EditorHost, running: { head: number; foot: number }, kept: Measured, look: string): Laid {
  const origin = flow.getBoundingClientRect().top;
  const scale = scaleOf(flow);
  const room = pageRoom(page, { head: running.head / PX_MM, foot: running.foot / PX_MM, firstHeader: host.firstPageHeader !== false });
  const elements = Array.from(flow.children) as HTMLElement[];
  const spaced = elements.find((_, index) => { const block = blocks[index]; return block?.kind !== 'image' || !block.over; });
  const gap = spaced ? parseFloat(getComputedStyle(spaced).marginBottom) || 0 : 0;
  const lines = new Map<string, Line[]>();
  /** The room over each block, from the one before it in the flow: a picture with words beside it is not in it. */
  const over: number[] = [];
  let before = 0;
  const measured = blocks.map((block, index): PageBlock => {
    const element = elements[index];
    const box = element.getBoundingClientRect();
    const top = (box.top - origin) / scale;
    // One over the words takes no room: its page has to hold it all the same.
    const laid = block.kind === 'image' && block.over ? element.firstElementChild?.getBoundingClientRect() : undefined;
    const bottom = laid ? Math.max(top, (laid.bottom - origin) / scale) : (box.bottom - origin) / scale;
    const beside = block.kind === 'image' && Boolean(block.wrap || block.over);
    over.push(beside ? 0 : top - before);
    if (!beside) before = bottom;
    let rows: Line[] = [];
    if (block.kind === 'text' || block.kind === 'table') {
      // Beside a picture, its lines are broken by it too.
      const picture = blocks[index - 1]?.kind === 'image' ? elements[index - 1] : undefined;
      const shape = picture ? `${look} ${picture.offsetWidth} ${picture.offsetHeight} ${picture.dataset.wrap}` : look;
      const known = kept.get(element);
      if (known?.block === block && known.look === shape) rows = known.lines;
      else {
        rows = block.kind === 'text' ? linesOf(element) : tableLines(element, block);
        if (scale !== 1) rows = rows.map((row) => ({ ...row, top: row.top / scale, bottom: row.bottom / scale, ...(row.gap === undefined ? {} : { gap: row.gap / scale }) }));
        kept.set(element, { block, look: shape, lines: rows });
      }
    }
    lines.set(block.id, rows);
    let hints: { keepNext?: boolean; breakBefore?: boolean } = {};
    const known = block.kind === 'extension' ? defined(host.extensions, block.type) : undefined;
    // A host whose answer fails says nothing.
    if (block.kind === 'extension' && known?.version === block.version) try { hints = known.layout?.(block.data) ?? {}; } catch { /* Where it fits. */ }
    return {
      key: block.id, top: index ? top : 0, bottom, after: gap, beside, flows: block.kind === 'text' || (block.kind === 'table' && !!block.placement && !block.header), keepNext: hints.keepNext, breakBefore: hints.breakBefore || rows[0]?.breakBefore,
      rows: rows.map((row) => ({ top: top + row.top, bottom: top + row.bottom, breakBefore: row.breakBefore, join: row.join, keepNext: row.keepNext })),
      lead: block.kind === 'table' ? rows[0]?.top ?? 0 : 0,
    };
  });

  const dealt = dealPages(measured, { body: room.body * PX_MM, first: room.firstBody * PX_MM });
  const parts: PagePart[][] = dealt.pages.length ? dealt.pages : [[]];
  const indexOf = new Map(blocks.map((block, index) => [block.id, index]));
  const offsetAt = (key: string, row: number) => lines.get(key)![row].offset();
  const pages = parts.map((entries) => entries.map(({ key, from, to }) => ({ blockId: key, from: from ? offsetAt(key, from) : 0, to: to === null ? null : offsetAt(key, to) })));
  const problems = dealt.tooTall.map(({ key, row, page: on }): PageProblem => ({
    kind: 'tooTall', blockId: key, page: on, ...(row !== null && blocks[indexOf.get(key)!].kind === 'table' ? { row: offsetAt(key, row) } : {}),
  }));

  // The sheets one under the other, and how much further down what begins each goes.
  const tall = room.height * PX_MM;
  const startOf = ({ key, from }: PagePart) => { const block = measured[indexOf.get(key)!]; return from ? block.rows![from].top - block.lead! : block.top; };
  const endOf = ({ key, to }: PagePart) => { const block = measured[indexOf.get(key)!]; return to === null ? block.bottom : block.rows![to - 1].bottom; };
  const sheets: SheetPlace[] = [];
  const starts: { blockId: string; at: number; line: boolean; y: number }[] = [];
  const shifts = new Map<string, { push?: number; turns?: Turn[] }>();
  const feet = new Map<string, number>();
  /** How far down the page before sent what it holds at its foot. */
  let sent = 0;
  parts.forEach((entries, index) => {
    const last = sheets.at(-1);
    const top = last ? last.top + last.height + SHEET_GAP : 0;
    const writing = top + (index ? room.top : room.firstTop) * PX_MM;
    const [first] = entries;
    const start = first ? startOf(first) : 0;
    const used = entries.length ? Math.max(...entries.map(endOf)) - start : 0;
    const sheet: SheetPlace = { top, height: Math.max(tall, writing - top + used + room.bottom * PX_MM), writing };
    sheets.push(sheet);
    // A picture at the foot of its page goes down by what the page has left, and what follows it there with it.
    const before = sent;
    const foot = entries.find(({ key }) => { const block = blocks[indexOf.get(key)!]; return block.kind === 'image' && block.foot && !block.wrap; });
    const free = foot ? Math.floor((index ? room.body : room.firstBody) * PX_MM - used - gap - 1) : 0;
    sent = Math.max(0, free);
    if (foot && sent) {
      const own = sent + (foot === first ? 0 : over[indexOf.get(foot.key)!]);
      feet.set(foot.key, round(own));
      shifts.set(foot.key, { push: round(own) });
    }
    if (!last || !first) return;
    const lastStart = startOf(parts[index - 1][0]);
    const push = writing - last.writing - (start - lastStart) - before;
    const at = indexOf.get(first.key)!;
    const shift = shifts.get(first.key) ?? {};
    shifts.set(first.key, shift);
    if (!first.from) {
      shift.push = round(push + over[at] + (first === foot ? sent : 0));
      // The words beside a picture do not follow it down by themselves.
      for (let next = 1; entries[next] && measured[at + next - 1].beside; next++) shifts.set(entries[next].key, { push: round(push + over[at + next]) });
      starts.push({ blockId: first.key, at: 0, line: false, y: writing + (first === foot ? sent : 0) });
      return;
    }
    const block = blocks[at];
    const row = lines.get(first.key)![first.from];
    const line = block.kind === 'text' && row.gap === undefined;
    const turn: Turn = { at: row.offset(), push: round(push + (row.gap ?? 0)), ...(line ? { line } : {}) };
    (shift.turns ??= []).push(turn);
    const { lead = 0, rows = [] } = measured[at];
    if (block.kind === 'table') {
      if (block.header) sheet.again = block.id;
      if (row.join) sheet.cover = last.writing + rows[first.from - 1].bottom - lastStart;
    }
    starts.push({ blockId: first.key, at: turn.at, line, y: writing + lead });
  });
  const end = sheets[sheets.length - 1];
  return {
    pages, problems, room, sheets, shifts, feet, starts, height: end.top + end.height,
    stamp: JSON.stringify([pages, problems, room, sheets.map(({ top, height, writing, cover }) => [top, height, writing, cover ?? 0].map(round)), [...shifts]]),
  };
}

/**
 * The layout put right where the sheet, with its places to write, is a hair
 * off the copy that was measured: it would grow from page to page. The same
 * layout when nothing is off.
 */
export function straighten(sheet: HTMLElement, laid: Laid): Laid {
  const box = sheet.getBoundingClientRect();
  const scale = scaleOf(sheet);
  const blocks = new Map((Array.from(sheet.children) as HTMLElement[]).map((child) => [child.dataset.block, child]));
  const shifts = new Map(laid.shifts);
  let drift = 0;
  let changed = false;
  for (const { blockId, at, line, y } of laid.starts) {
    const element = blocks.get(blockId);
    const shift = shifts.get(blockId);
    if (!element || !shift) return laid;
    const turn = shift.turns?.find((item) => item.at === at);
    const found = !turn ? element.getBoundingClientRect().top
      : line ? element.querySelector(`.ne-turn[data-turn="${at}"]`)?.getBoundingClientRect().bottom
        : (element.querySelector(`:scope > [data-paragraph="${at}"]`) ?? element.querySelectorAll('tr:not(.ne-turn)')[at])?.getBoundingClientRect().top;
    if (found === undefined) return laid;
    const off = (found - box.top) / scale - y;
    const by = off - drift;
    drift = off;
    if (Math.abs(by) < 0.1) continue;
    changed = true;
    shifts.set(blockId, turn ? { ...shift, turns: shift.turns!.map((item) => (item === turn ? { ...item, push: round(item.push - by) } : item)) } : { ...shift, push: round(shift.push! - by) });
  }
  return changed ? { ...laid, shifts } : laid;
}
