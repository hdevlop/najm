import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { scrollerOf, viewOf } from './sheet';

/**
 * What a phone's keyboard covers: the bottom of the window that the visual
 * viewport leaves out, as `--ne-keyboard` on the editor, so that its tools
 * stand over the keyboard. Nothing when the reader has zoomed in.
 */
export function useKeyboardInset(root: RefObject<HTMLElement | null>, onChange: () => void) {
  const changed = useRef(onChange);
  useLayoutEffect(() => { changed.current = onChange; });
  useEffect(() => {
    const element = root.current;
    const view = element?.ownerDocument.defaultView;
    const visual = view?.visualViewport;
    if (!element || !view || !visual) return;
    let last = -1;
    const update = () => {
      const inset = visual.scale > 1.01 ? 0 : Math.max(0, Math.round(view.innerHeight - visual.height - visual.offsetTop));
      if (inset !== last) { last = inset; element.style.setProperty('--ne-keyboard', `${inset}px`); }
      changed.current();
    };
    update();
    visual.addEventListener('resize', update);
    visual.addEventListener('scroll', update);
    return () => { visual.removeEventListener('resize', update); visual.removeEventListener('scroll', update); element.style.removeProperty('--ne-keyboard'); };
  }, [root]);
}

/** Where the caret is drawn, when it is in the sheet's words. */
function caretBox(sheet: HTMLElement) {
  const doc = sheet.ownerDocument;
  const selection = doc.getSelection();
  const node = selection?.focusNode;
  if (!selection?.rangeCount || !node || !sheet.contains(node)) return null;
  const range = doc.createRange();
  range.setStart(node, selection.focusOffset);
  range.collapse(true);
  const box = range.getBoundingClientRect();
  if (box.height) return box;
  return (node instanceof Element ? node : node.parentElement)?.getBoundingClientRect() ?? null;
}

/** The part of the screen the words are seen in: under what stands over them, over the tools at the foot and the keyboard. */
function seenPart(root: HTMLElement, sheet: HTMLElement) {
  const scroller = scrollerOf(sheet);
  const view = viewOf(scroller);
  const visual = root.ownerDocument.defaultView?.visualViewport;
  let top = view.top;
  let bottom = view.bottom;
  if (visual) { top = Math.max(top, visual.offsetTop); bottom = Math.min(bottom, visual.offsetTop + visual.height); }
  const dock = root.querySelector('.ne-docked');
  if (dock) bottom = Math.min(bottom, dock.getBoundingClientRect().top);
  return { scroller, top, bottom };
}

/**
 * Keeps the line written in between the top and the tools at the foot: after
 * a tap, a selection, the keyboard, a turn of the phone or a sheet of tools
 * opened. Only where the tools are at the foot, as on a phone: elsewhere the
 * browser does it.
 */
export function revealCaret(root: HTMLElement | null, sheet: HTMLElement | null) {
  if (!root || !sheet || !root.querySelector('.ne-docked')) return;
  const box = caretBox(sheet);
  if (!box) return;
  const { scroller, top, bottom } = seenPart(root, sheet);
  if (bottom - top < 40) return;
  if (box.bottom > bottom - 8) scroller.scrollBy({ top: box.bottom - bottom + 24 });
  else if (box.top < top + 8) scroller.scrollBy({ top: box.top - top - 24 });
}

export function useKeepInSight(root: RefObject<HTMLElement | null>, sheet: RefObject<HTMLElement | null>, dock: HTMLElement | null) {
  const frame = useRef(0);
  const soon = () => {
    const view = root.current?.ownerDocument.defaultView;
    if (!view || frame.current) return;
    frame.current = view.requestAnimationFrame(() => { frame.current = 0; revealCaret(root.current, sheet.current); });
  };
  useEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!doc || !dock) return;
    const selection = () => { if (sheet.current?.contains(doc.activeElement)) soon(); };
    doc.addEventListener('selectionchange', selection);
    // The sheet of tools opened or closed: the room left changes.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(soon);
    observer?.observe(dock);
    return () => {
      doc.removeEventListener('selectionchange', selection);
      observer?.disconnect();
      if (frame.current) doc.defaultView?.cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [root, sheet, dock]);
  return soon;
}

/** The block at the top of what is seen, and in it the paragraph: where a long block is being read. */
type Anchor = { id: string; paragraph: string | null; offset: number };
const paragraphIn = (block: HTMLElement, at: string) => block.querySelector<HTMLElement>(`:scope > [data-paragraph="${CSS.escape(at)}"]`);

/**
 * From writing to the A4 pages and back, the same place in sight: the caret
 * when the words have it, otherwise the paragraph that was at the top, as far
 * from it as it was. Applied again while the pages are laid out, for a moment
 * after the change.
 */
export function useViewAnchor(sheet: RefObject<HTMLElement | null>, paged: boolean, laid: unknown) {
  const anchor = useRef<Anchor | null>(null);
  const until = useRef(0);
  /** Where the editor last put the view, and how tall what scrolls was then. */
  const placed = useRef<{ top: number; height: number } | null>(null);
  const first = useRef(paged);
  useEffect(() => {
    const on = sheet.current;
    const doc = on?.ownerDocument;
    if (!on || !doc) return;
    let frame = 0;
    const note = () => {
      frame = 0;
      const now = sheet.current;
      if (!now) return;
      const scroller = scrollerOf(now);
      if (Date.now() < until.current) {
        // While the pages are laid out, what moves the view is the layout: not where the reader is.
        // Moved with nothing laid since, it is the reader: their place from now on.
        const by = placed.current;
        if (!by || scroller.scrollHeight !== by.height || Math.abs(scroller.scrollTop - by.top) <= 1) return;
        until.current = 0;
      }
      const { top } = viewOf(scroller);
      for (const block of Array.from(now.querySelectorAll<HTMLElement>(':scope > [data-block]'))) {
        const box = block.getBoundingClientRect();
        if (box.bottom <= top) continue;
        // In a block of text begun above the view, the paragraph read in it. Its first is the block's own
        // start, which a page turn may push down: the block is what is kept then.
        const paragraph = Array.from(block.querySelectorAll<HTMLElement>(':scope > [data-paragraph]')).find((each) => each.getBoundingClientRect().bottom > top);
        anchor.current = paragraph && paragraph.dataset.paragraph !== '0'
          ? { id: block.dataset.block!, paragraph: paragraph.dataset.paragraph!, offset: paragraph.getBoundingClientRect().top - top }
          : { id: block.dataset.block!, paragraph: null, offset: box.top - top };
        return;
      }
    };
    const scrolled = () => { if (!frame) frame = doc.defaultView?.requestAnimationFrame(note) ?? 0; };
    doc.addEventListener('scroll', scrolled, { capture: true, passive: true });
    note();
    return () => { doc.removeEventListener('scroll', scrolled, true); if (frame) doc.defaultView?.cancelAnimationFrame(frame); };
  }, [sheet]);
  const apply = () => {
    const on = sheet.current;
    if (!on) return;
    const scroller = scrollerOf(on);
    const { top, bottom } = viewOf(scroller);
    const caret = on.contains(on.ownerDocument.activeElement) ? caretBox(on) : null;
    const kept = anchor.current;
    const block = !caret && kept && on.querySelector<HTMLElement>(`:scope > [data-block="${CSS.escape(kept.id)}"]`);
    const paragraph = block && kept!.paragraph !== null ? paragraphIn(block, kept!.paragraph) : null;
    // A third of the way down: room to see what comes after.
    if (caret) scroller.scrollBy({ top: caret.top - top - (bottom - top) / 3 });
    // A paragraph cut by the top stays cut as it was; a block is shown from its start.
    else if (paragraph) scroller.scrollBy({ top: paragraph.getBoundingClientRect().top - top - kept!.offset });
    else if (block) scroller.scrollBy({ top: block.getBoundingClientRect().top - top - Math.max(0, kept!.offset) });
    placed.current = { top: scroller.scrollTop, height: scroller.scrollHeight };
  };
  useLayoutEffect(() => {
    if (first.current === paged) return;
    first.current = paged;
    until.current = Date.now() + 1500;
    apply();
  }, [paged]);
  useLayoutEffect(() => { if (Date.now() < until.current) apply(); }, [laid]);
}
