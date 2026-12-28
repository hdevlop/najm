/**
 * The pages of a document laid out once as one flow: each block is measured
 * there by whoever draws it, and dealt here onto pages in order. Nothing of
 * the document changes for it: a page is only what is shown of some blocks.
 */

/** A stretch of the flow, from its top down. Any unit, the same everywhere. */
export type Stretch = { top: number; bottom: number };

/**
 * A line or a row a block may be cut before. `breakBefore`: it begins a new
 * page; `join`: a cell merged from the row above reaches it, so it begins one
 * only when the rows joined are taller than a page; `keepNext`: a page never
 * ends with it, unless it and what it is kept with are taller than one.
 */
export type PageRow = Stretch & { breakBefore?: boolean; join?: boolean; keepNext?: boolean };

/** A block's place in the flow, its margins not included, and how it may be laid on pages. */
export interface PageBlock extends Stretch {
  key: string;
  /** Where it can go on to the next page. None: it stays in one piece. */
  rows?: readonly PageRow[];
  /** What each page it goes on to repeats above its rows: a table's header. */
  lead?: number;
  /** The room after it, which the last block of a page takes too. */
  after?: number;
  /** It begins a new page. */
  breakBefore?: boolean;
  /** Cut between any two of its rows, as words are. Otherwise only when it is taller than a page. */
  flows?: boolean;
  /** Never the last thing of a page: it goes with the block after it, as a heading does. */
  keepNext?: boolean;
  /** A picture the next block's words run beside, or that stands over them: it goes with their first line. */
  beside?: boolean;
  /** How far down the flow its page must reach for its last row to stay on it. */
  keep?: number;
}

/** What a page shows of a block: its rows `from` up to `to`, or to its end when `to` is null. */
export type PagePart = { key: string; from: number; to: number | null };

/** What no page has the room for: a block, or one row of it, and the first page it is on (from 0). */
export type TooTall = { key: string; row: number | null; page: number; height: number; room: number };

/** The writing's height on each page; the first may have another. */
export type PageHeights = { body: number; first?: number };

type Entry = PagePart & { top: number; heading: boolean; beside: boolean };

/** A picture with words beside it goes to a page with the first line of them, after the page break that line begins with. */
function withPictures(blocks: readonly PageBlock[]): PageBlock[] {
  const all = blocks.map((block) => ({ ...block }));
  all.forEach((picture, index) => {
    // Several can stand over the same words.
    const text = picture.beside ? all.slice(index + 1).find((block) => !block.beside) : undefined;
    if (!text) return;
    picture.bottom = Math.max(picture.bottom, text.rows?.[0]?.bottom ?? 0);
    });
  // The page they begin is begun by the first of them.
  all.forEach((text, index) => {
    if (text.beside || !text.breakBefore) return;
    let first = index;
    while (all[first - 1]?.beside) first -= 1;
    if (first < index) { all[first].breakBefore = true; text.breakBefore = false; }
  });
  return all;
}

/**
 * How far down its page must reach for the last row of each block to stay on
 * it: where that row is kept with what follows, to the first row there that is
 * not, however many blocks further. None where no page would hold them.
 */
function withReach(all: PageBlock[], body: number) {
  /** The end of the least of the blocks after, that a page takes with what is kept with them. */
  let least: number | null = null;
  for (let index = all.length - 1; index >= 0; index--) {
    const block = all[index];
    const { rows = [], after = 0, flows = false, top } = block;
    const bottom = block.bottom + after;
    const cut = rows.length > 0 && (flows || bottom - top > body);
    // From the first of the rows kept with the next block, whose end they must reach.
    const kept = rows.findLastIndex((row) => !row.keepNext) + 1;
    if (cut && kept < rows.length && least !== null && least - rows[kept].top <= body - 1) block.keep = Math.max(block.keep ?? 0, least);
    const first = cut ? rows.findIndex((row) => !row.keepNext) : -1;
    least = block.breakBefore ? null
      : first >= 0 ? (rows.slice(1, first + 1).some((row) => row.breakBefore) ? null : first === rows.length - 1 ? bottom : rows[first].bottom)
      : (cut || block.keepNext) && least !== null ? Math.max(bottom, least) : bottom;
  }
  return all;
}

/**
 * The blocks of each page, in order. A page takes what fits it. A block that
 * flows is cut between two rows; any other goes whole to the next page, unless
 * it is taller than one and has rows to be cut between. What fits no page has
 * one to itself, and is said in `tooTall`.
 */
export function dealPages(blocks: readonly PageBlock[], { body, first = body }: PageHeights): { pages: PagePart[][]; tooTall: TooTall[] } {
  const all = withReach(withPictures(blocks), body);
  const pages: Entry[][] = [];
  let page: Entry[] = [];
  const fits = (bottom: number, top: number) => bottom - (page.length ? page[0].top : top) <= (pages.length ? body : first) - 1;
  // A new page: a heading that would be the last of this one goes along, and a picture beside the words that begin the next.
  const turn = () => {
    let from = page.length;
    while (page[from - 1]?.beside) from -= 1;
    const start = page[from - 1]?.heading ? from - 1 : from;
    const moved = start > 0 ? page.splice(start) : [];
    pages.push(page);
    page = moved;
  };

  for (const block of all) {
    const { key, top: start, rows = [], after = 0, lead = 0, flows = false, keep = 0, keepNext: heading = false, beside = false } = block;
    const put = (from: number, to: number | null, top: number) => page.push({ key, from, to, top, heading, beside });
    // A page break: unless this page holds nothing yet but a heading, which goes along.
    if (block.breakBefore && page.some((entry) => !entry.heading)) turn();
    const bottom = block.bottom + after;
    if (!rows.length || (!flows && bottom - start <= body)) {
      if (page.length && !fits(bottom, start)) turn();
      put(0, null, start);
      continue;
    }
    // Below each page's last row comes what ends the block: a table's edge, its margin.
    const last = rows.length - 1;
    const tail = bottom - rows[last].bottom;
    const ending = (reach: number) => Math.max(reach, keep);
    let from = 0;
    let top = start;
    for (;;) {
      let to = from;
      while (to < rows.length && !(to > from && rows[to].breakBefore) && fits(to === last ? ending(rows[to].bottom + tail) : rows[to].bottom + tail, top)) to += 1;
      if (to === rows.length && fits(ending(bottom), top)) { put(from, null, top); break; }
      // What follows the rows goes with the last of them.
      if (to === rows.length) to -= 1;
      // Rows a merged cell joins go to a page together, unless no page holds them all: those are cut between two rows.
      if (rows[to]?.join) {
        let head = to;
        while (head > 0 && rows[head].join) head -= 1;
        let end = to;
        while (end < last && rows[end + 1].join) end += 1;
        if (rows[end].bottom + tail - rows[head].top + lead <= body - 1) while (to > from && rows[to].join) to -= 1;
      }
      // A row kept with the next is not the last of its page: it goes along with the one that begins the next, with all those
      // kept over it, unless no page holds them, or this one holds nothing else.
      if (rows[to - 1]?.keepNext && to > from && !rows[to].breakBefore) {
        let head = to - 1;
        while (head > from && rows[head - 1].keepNext && !rows[head].breakBefore) head -= 1;
        let next = to;
        while (next < last && rows[next].keepNext && !rows[next + 1].breakBefore) next += 1;
        const end = next === last ? ending(rows[next].bottom + tail) : rows[next].bottom + tail;
        if (end - rows[head].top + lead <= body - 1 && !rows[head].breakBefore && (head > from || page.length)) to = head;
      }
      if (to <= from) {
        if (page.length) { turn(); continue; }
        // One row taller than a page has it to itself; the last one keeps what follows it.
        to = from + 1;
        if (to >= rows.length) { put(from, null, top); break; }
      }
      put(from, to, top);
      pages.push(page);
      page = [];
      from = to;
      top = rows[from].top - lead;
    }
  }
  if (page.length) pages.push(page);

  const known = new Map(blocks.map((block) => [block.key, block]));
  const tooTall = pages.flatMap((entries, index) => entries.flatMap(({ key, from, to }) => {
    const { rows = [], lead = 0, top, bottom } = known.get(key)!;
    const room = index ? body : first;
    const end = to ?? rows.length;
    const cut = from > 0 || to !== null;
    if (cut && end - from > 1) return [];
    const height = cut ? rows[from].bottom - rows[from].top + (from ? lead : rows[0].top - top) : bottom - top;
    return height > room ? [{ key, row: cut ? from : null, page: index, height, room }] : [];
  }));
  return { pages: pages.map((entries) => entries.map(({ key, from, to }) => ({ key, from, to }))), tooTall };
}
