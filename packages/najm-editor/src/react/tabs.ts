import type { TabLeader, TabStop } from '../document/model';

/** Word's default stops, every 1.27 cm (`w:defaultTabStop` 720 twips), past the paragraph's own. */
export const DEFAULT_TAB_PT = 36;
/** CSS pixels in a point. */
const PX_PT = 96 / 72;
/** A stop this close past the words is passed: Word does not take a tab of no width. */
const NEAR_PT = 0.05;
/** Kept short of the line's end, so that a tab up to it is not sent to the next line by a fraction of a pixel. */
const SHORT_PX = 0.5;

/** The stop a tab goes to from `at`, in points from the writing room's start: the next of the paragraph's own, else the next default one. */
export function nextStop(at: number, stops: readonly TabStop[], step = DEFAULT_TAB_PT): TabStop {
  const own = stops.find((stop) => stop.kind !== 'bar' && stop.at > at + NEAR_PT);
  if (own) return own;
  return { at: (Math.floor((at + NEAR_PT) / step) + 1) * step, kind: 'start' };
}

/**
 * What follows a tab, up to the next one or the paragraph's end, on its line,
 * in points: all of it, and up to its decimal sign (null: none). Word aligns
 * on the sign, or with none at the end, as an `end` stop.
 */
export type TabFollowing = { width: number; toDecimal: number | null };

/**
 * How wide a tab is, in points, from `at` to its stop: what follows it stands
 * from the stop, around it, up to it, or its sign on it. `end`: where the
 * line ends, the paragraph's end indent; a stop past it ends there, as in
 * Word, the tab on its line.
 */
export function tabWidth(at: number, stop: TabStop, { width, toDecimal }: TabFollowing, end = Infinity): number {
  const used = stop.kind === 'end' ? width : stop.kind === 'center' ? width / 2 : stop.kind === 'decimal' ? toDecimal ?? width : 0;
  return Math.max(0, Math.min(stop.at - used, end - (stop.kind === 'start' ? 0 : width)) - at);
}

/** A paragraph's stops as it says them, in order: `start:72`, `end:360:dot`, `;` between. */
export const writeStops = (stops: readonly TabStop[]) => stops.map((stop) => [stop.kind, stop.at, stop.leader].filter((part) => part !== undefined).join(':')).join(';');
export function readStops(said: string): TabStop[] {
  return said.split(';').filter(Boolean).map((part) => {
    const [kind, at, leader] = part.split(':');
    return { kind, at: Number(at), ...(leader ? { leader } : {}) } as TabStop;
  });
}

/** The first decimal sign in words, a point or a comma before a digit. */
const DECIMAL = /[.,](?=\d)/u;

/** The text nodes in a range, from its start: where a count of characters in it falls. */
function pointAt(range: Range, characters: number): [Node, number] | null {
  const walker = range.startContainer.ownerDocument!.createTreeWalker(range.commonAncestorContainer, NodeFilter.SHOW_TEXT);
  let left = characters;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!range.intersectsNode(node)) continue;
    const from = node === range.startContainer ? range.startOffset : 0;
    const to = node === range.endContainer ? range.endOffset : node.textContent!.length;
    if (left <= to - from) return [node, from + left];
    left -= to - from;
  }
  return null;
}

/** How far a range reaches across the line a box is on, in CSS pixels as drawn. */
function across(range: Range, line: DOMRect): number {
  let low = Infinity;
  let high = -Infinity;
  for (const rect of range.getClientRects()) {
    if (!rect.width || rect.bottom <= line.top || rect.top >= line.bottom) continue;
    low = Math.min(low, rect.left);
    high = Math.max(high, rect.right);
  }
  return high > low ? high - low : 0;
}

/**
 * Each tab of a paragraph its width, in order, so that what follows it stands
 * at its stop as in Word: the paragraph says its stops (`data-tabs`), its tabs
 * are spans of their own (`.ne-tab`). Measured from the writing room's start,
 * where the paragraph's indent begins, in its own direction, at any zoom.
 */
export function layParagraphTabs(paragraph: HTMLElement) {
  const tabs = paragraph.querySelectorAll<HTMLElement>('.ne-tab');
  if (!tabs.length) return;
  const stops = readStops(paragraph.dataset.tabs ?? '');
  for (const tab of tabs) tab.style.width = '0px';
  const view = paragraph.ownerDocument.defaultView;
  const style = view?.getComputedStyle(paragraph);
  const rightToLeft = style?.direction === 'rtl';
  const box = paragraph.getBoundingClientRect();
  const scale = paragraph.offsetWidth ? box.width / paragraph.offsetWidth : 1;
  if (!scale) return;
  const margin = Number.parseFloat((rightToLeft ? style?.marginRight : style?.marginLeft) ?? '0') || 0;
  const origin = rightToLeft ? box.right + margin * scale : box.left - margin * scale;
  const pt = (px: number) => px / scale / PX_PT;
  // Where the lines end, from the same start: the paragraph's box is inside its indents.
  const lineEnd = pt(rightToLeft ? origin - box.left : box.right - origin) - SHORT_PX / PX_PT;
  const range = paragraph.ownerDocument.createRange();
  tabs.forEach((tab, index) => {
    const here = tab.getBoundingClientRect();
    const at = pt(rightToLeft ? origin - here.right : here.left - origin);
    const stop = nextStop(at, stops);
    let following: TabFollowing = { width: 0, toDecimal: null };
    if (stop.kind !== 'start') {
      range.setStartAfter(tab);
      const next = tabs[index + 1];
      if (next) range.setEndBefore(next); else range.setEnd(paragraph, paragraph.childNodes.length);
      const words = range.toString();
      const width = pt(across(range, here));
      let toDecimal: number | null = null;
      const sign = stop.kind === 'decimal' ? DECIMAL.exec(words)?.index : undefined;
      if (sign !== undefined) {
        const end = pointAt(range, sign);
        if (end) {
          const part = paragraph.ownerDocument.createRange();
          part.setStart(range.startContainer, range.startOffset);
          part.setEnd(end[0], end[1]);
          toDecimal = pt(across(part, here));
        }
      }
      following = { width, toDecimal };
    }
    tab.style.width = `${tabWidth(at, stop, following, lineEnd) * PX_PT}px`;
    setLeader(tab, stop.leader);
  });
}

function setLeader(tab: HTMLElement, leader: TabLeader | undefined) {
  if (leader) tab.dataset.leader = leader; else delete tab.dataset.leader;
}

/** Every paragraph with tabs in a part of the page: laid again after what is before them moved, or a font arrived. */
export function layTabs(root: ParentNode) {
  for (const paragraph of root.querySelectorAll<HTMLElement>('[data-tabs]')) layParagraphTabs(paragraph);
}

const watched = new WeakSet<Document>();
/** Once for each page: a font that arrives moves the words, and the tabs are laid again. */
export function watchTabFonts(document: Document) {
  if (watched.has(document) || !document.fonts) return;
  watched.add(document);
  document.fonts.addEventListener('loadingdone', () => layTabs(document));
}
