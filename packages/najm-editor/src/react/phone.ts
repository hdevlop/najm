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

/**
 * From writing to the A4 pages and back, the same place in sight: the caret
 * when the words have it, otherwise the block that was at the top. Applied
 * again while the pages are laid out, for a moment after the change.
 */
export function useViewAnchor(sheet: RefObject<HTMLElement | null>, paged: boolean, laid: unknown) {
  const anchor = useRef<{ id: string; offset: number } | null>(null);
  const until = useRef(0);
  const first = useRef(paged);
  useEffect(() => {
    const on = sheet.current;
    const doc = on?.ownerDocument;
    if (!on || !doc) return;
    let frame = 0;
    const note = () => {
      frame = 0;
      const now = sheet.current;
      if (!now || Date.now() < until.current) return;
      const { top } = viewOf(scrollerOf(now));
      for (const block of Array.from(now.querySelectorAll<HTMLElement>(':scope > [data-block]'))) {
        const box = block.getBoundingClientRect();
        if (box.bottom > top) { anchor.current = { id: block.dataset.block!, offset: box.top - top }; return; }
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
    if (caret) {
      // A third of the way down: room to see what comes after.
      scroller.scrollBy({ top: caret.top - top - (bottom - top) / 3 });
      return;
    }
    const block = anchor.current && on.querySelector<HTMLElement>(`:scope > [data-block="${CSS.escape(anchor.current.id)}"]`);
    if (block) scroller.scrollBy({ top: block.getBoundingClientRect().top - top - Math.max(0, anchor.current!.offset) });
  };
  useLayoutEffect(() => {
    if (first.current === paged) return;
    first.current = paged;
    until.current = Date.now() + 1500;
    apply();
  }, [paged]);
  useLayoutEffect(() => { if (Date.now() < until.current) apply(); }, [laid]);
}
