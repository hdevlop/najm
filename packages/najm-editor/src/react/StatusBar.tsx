import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import type { Laid } from './measure';
import type { EditorMessages } from './messages';
import { scrollerOf, viewOf } from './sheet';

/** The language's name in the editor's own: « Français (Maroc) » for fr-MA in French. */
export function languageName(language: string, locale: string): string {
  try {
    const name = new Intl.DisplayNames([locale, 'en'], { type: 'language' }).of(language);
    return name ? name.charAt(0).toLocaleUpperCase(locale) + name.slice(1) : language;
  } catch {
    return language;
  }
}

/**
 * The line at the foot of the editor: what the host puts there, the page in
 * sight out of how many, and the document's language. The page is the one a
 * third of the way down what is seen of the sheet, followed as it scrolls.
 */
export function StatusBar({ sheet, pages, scale, language, locale, messages, ready, said, zoom, start, end }: {
  sheet: RefObject<HTMLDivElement | null>; pages: Laid | null; scale: number; language: string; locale: string; messages: EditorMessages; ready: boolean;
  /** What is selected, said in place of the language while there is something. */
  said?: string;
  /** How large the pages are seen, changed here; null where it cannot be, as in the writing view. */
  zoom?: { least: number; most: number; set: (zoom: number | 'width') => void; fitted: boolean } | null;
  start?: ReactNode; end?: ReactNode;
}) {
  const [page, setPage] = useState(1);
  useEffect(() => {
    const on = sheet.current;
    if (!on || !pages) return;
    const scroller = scrollerOf(on);
    const view = on.ownerDocument.defaultView;
    const target = scroller === on.ownerDocument.scrollingElement ? view : scroller;
    let frame = 0;
    const look = () => {
      frame = 0;
      const { top, bottom } = viewOf(scroller);
      const y = (top + (bottom - top) / 3 - on.getBoundingClientRect().top) / (scale || 1);
      const index = pages.sheets.findIndex((place) => y < place.top + place.height);
      setPage(index < 0 ? pages.sheets.length : index + 1);
    };
    const later = () => { if (!frame) frame = view?.requestAnimationFrame(look) ?? 0; };
    look();
    target?.addEventListener('scroll', later, { passive: true });
    view?.addEventListener('resize', later);
    return () => {
      target?.removeEventListener('scroll', later);
      view?.removeEventListener('resize', later);
      if (frame) view?.cancelAnimationFrame(frame);
    };
  }, [sheet, pages, scale]);
  const count = pages?.sheets.length ?? 0;
  return (
    <div className="ne-status" role="group" aria-label={messages.status}>
      {start !== undefined && <div className="ne-own">{start}</div>}
      {count > 0 && <span className="ne-page-of">{messages.pageOf.replace('{page}', String(Math.min(page, count))).replace('{pages}', String(count))}</span>}
      {said ? <span className="ne-said-here">{said}</span> : ready && <span lang={locale}>{languageName(language, locale)}</span>}
      {end !== undefined && <div className="ne-own ne-end">{end}</div>}
      {zoom && (
        <div className="ne-zoom" role="group" aria-label={messages.zoom}>
          <button type="button" aria-label={messages.zoomOut} title={messages.zoomOut} disabled={scale <= zoom.least} onClick={() => zoom.set(Math.round((scale - 0.1) * 10) / 10)}>−</button>
          <input type="range" aria-label={messages.zoom} min={Math.round(zoom.least * 100)} max={Math.round(zoom.most * 100)} step={5} value={Math.round(scale * 100)}
            aria-valuetext={`${Math.round(scale * 100)} %`} onChange={({ target }) => zoom.set(Number(target.value) / 100)} />
          <button type="button" aria-label={messages.zoomIn} title={messages.zoomIn} disabled={scale >= zoom.most} onClick={() => zoom.set(Math.round((scale + 0.1) * 10) / 10)}>+</button>
          <button type="button" className="ne-percent" aria-label={`${messages.zoomReset} (${Math.round(scale * 100)} %)`} title={messages.zoomReset} aria-pressed={zoom.fitted} onClick={() => zoom.set('width')}>{`${Math.round(scale * 100).toLocaleString(locale)} %`}</button>
        </div>
      )}
    </div>
  );
}
