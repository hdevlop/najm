import { pageGeometry, type DocumentPage } from '../document/model';

/** A frame for the printer stays until it has printed; a browser that never says so is given this long. */
const KEPT_MS = 120_000;

const loaded = (element: HTMLElement) => new Promise<void>((done) => { for (const name of ['load', 'error']) element.addEventListener(name, () => done(), { once: true }); });

/** The page's own styles, its fonts with them: the sheets are drawn in the frame as they are here. */
function stylesOf(from: Document, to: Document): { elements: HTMLElement[]; ready: Promise<void>[] } {
  const elements: HTMLElement[] = [];
  const ready: Promise<void>[] = [];
  for (const sheet of [...from.styleSheets, ...from.adoptedStyleSheets ?? []]) {
    if (sheet.disabled) continue;
    const { ownerNode } = sheet;
    if (ownerNode instanceof HTMLLinkElement) {
      const link = to.importNode(ownerNode, false);
      link.href = ownerNode.href;
      ready.push(loaded(link));
      elements.push(link);
      continue;
    }
    const style = to.createElement('style');
    style.textContent = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n');
    if (sheet.media.mediaText) style.media = sheet.media.mediaText;
    elements.push(style);
  }
  return { elements, ready };
}

/** Over the host's own rules for paper, which are for its screens: one sheet a page, its margins its own, and nothing hidden. */
function paper(page: DocumentPage) {
  const { width, height } = pageGeometry(page);
  return `@page{size:${width}mm ${height}mm;margin:0}
html,body{display:block!important;position:static!important;width:auto!important;height:auto!important;min-height:0!important;margin:0!important;padding:0!important;overflow:visible!important;background:#fff!important}
body>.najm-editor{display:block!important;--ne-paper:#fff;--ne-ink:#111}
body>.najm-editor,body>.najm-editor *{visibility:visible!important}`;
}

/**
 * Sends the sheets to the browser's own printer window, or its PDF. They are
 * copied as they are drawn into a frame of their own: what is around them, and
 * the size they are seen at, do not print.
 */
export interface PrintSending {
  /** Aborted, nothing more is done: the frame is taken away and nothing reaches the printer. */
  signal?: AbortSignal;
  /** Where the keyboard goes back to once the printer window is done with it. */
  restore?: () => void;
}

export async function printSheets(sheets: HTMLElement, page: DocumentPage, title = '', { signal, restore }: PrintSending = {}): Promise<void> {
  const from = sheets.ownerDocument;
  const stopped = () => new DOMException('The print was cancelled', 'AbortError');
  if (signal?.aborted) throw stopped();
  // One print at a time: what the last one left is done with.
  from.querySelectorAll('iframe.ne-print-frame').forEach((old) => old.remove());
  const frame = from.createElement('iframe');
  frame.className = 'ne-print-frame';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  Object.assign(frame.style, { position: 'fixed', right: '0', bottom: '0', width: '1px', height: '1px', border: '0', opacity: '0', pointerEvents: 'none' });
  frame.srcdoc = '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>';
  const opened = loaded(frame);
  from.body.append(frame);
  // Cancelled while it is made: the frame goes at once, a style it still waits for with it.
  const drop = () => frame.remove();
  signal?.addEventListener('abort', drop, { once: true });
  const going = () => { if (signal?.aborted) { frame.remove(); throw stopped(); } };
  await opened;
  going();
  const view = frame.contentWindow;
  const to = frame.contentDocument;
  if (!view || !to) throw new Error('The print frame did not open');
  // A font or a colour may be a variable set on the page itself.
  for (const [own, other] of [[from.documentElement, to.documentElement], [from.body, to.body]]) {
    for (const { name, value } of own.attributes) if (/^(?:class|style|data-.+)$/u.test(name)) other.setAttribute(name, value);
  }
  to.title = title || from.title;
  to.documentElement.lang = sheets.querySelector<HTMLElement>('[lang]')?.lang ?? '';
  const { elements, ready } = stylesOf(from, to);
  const own = to.createElement('style');
  own.textContent = paper(page);
  to.head.append(...elements, own);
  const root = to.createElement('div');
  root.className = 'najm-editor';
  // Or on anything around the editor.
  const look = getComputedStyle(sheets);
  for (const name of ['--ne-font', '--ne-size', '--ne-line-height', '--ne-gap']) { const value = look.getPropertyValue(name); if (value) root.style.setProperty(name, value); }
  const copy = to.importNode(sheets, true);
  copy.removeAttribute('style');
  root.append(copy);
  to.body.append(root);
  await Promise.all([...ready, ...Array.from(copy.querySelectorAll('img'), (image) => image.decode().catch(() => undefined))]);
  // Laid out once, so that the fonts it needs are asked for.
  void root.offsetHeight;
  await to.fonts?.ready;
  going();
  signal?.removeEventListener('abort', drop);
  const held = from.activeElement as HTMLElement | null;
  const gone = () => {
    const taken = from.activeElement === frame || from.activeElement === from.body;
    frame.remove();
    // Back to where the keyboard was: the window took it.
    if (!taken) return;
    if (restore) restore();
    else if (held?.isConnected) held.focus({ preventScroll: true });
  };
  view.addEventListener('afterprint', () => from.defaultView?.setTimeout(gone));
  from.defaultView?.setTimeout(gone, KEPT_MS);
  view.focus();
  view.print();
}
