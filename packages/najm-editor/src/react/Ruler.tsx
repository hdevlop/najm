import { memo, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { pageGeometry, type DocumentPage } from '../document/model';
import { PX_MM } from '../page/sheet';
import type { EditorMessages } from './messages';

const round = (mm: number) => Math.round(mm * 10) / 10;

/** Every five millimetres from where writing starts, both ways, a number each centimetre, as Word counts. */
function marksOf(start: number, length: number) {
  const marks: { at: number; number?: number }[] = [];
  for (let mm = 5; start - mm >= 0; mm += 5) marks.push({ at: start - mm, ...(mm % 10 ? {} : { number: mm / 10 }) });
  for (let mm = 5; start + mm <= length; mm += 5) marks.push({ at: start + mm, ...(mm % 10 ? {} : { number: mm / 10 }) });
  return marks;
}

/**
 * The sheet's width as a ruler, as it is shown: its margins in grey, the room
 * to write in white, a mark every five millimetres and a number every
 * centimetre counted from where writing starts. It reads the page only:
 * nothing is changed by it.
 */
export const Ruler = memo(function Ruler({ page, scale, rightToLeft, locale, messages: m }: { page: DocumentPage; scale: number; rightToLeft: boolean; locale: string; messages: EditorMessages }) {
  const { width, margins } = pageGeometry(page);
  const [start, end] = rightToLeft ? [margins.right, margins.left] : [margins.left, margins.right];
  const px = (mm: number) => mm * PX_MM * scale;
  const marks = marksOf(start, width);
  const said = m.rulerSaid.replace('{width}', round(width - start - end).toLocaleString(locale)).replace('{start}', round(start).toLocaleString(locale)).replace('{end}', round(end).toLocaleString(locale));
  const side = rightToLeft ? 'right' : 'left';
  return (
    <div className="ne-ruler" role="img" aria-label={said} title={said} dir={rightToLeft ? 'rtl' : 'ltr'} style={{ width: px(width) }}>
      <span className="ne-ruler-margin" style={{ [side]: 0, width: px(start) }} />
      <span className="ne-ruler-margin" style={{ [rightToLeft ? 'left' : 'right']: 0, width: px(end) }} />
      {marks.map(({ at, number }) => (
        <span key={at} className={number === undefined ? 'ne-tick' : 'ne-tick ne-cm'} style={{ [side]: px(at) }}>{number !== undefined && scale >= 0.45 ? <span>{number.toLocaleString(locale)}</span> : null}</span>
      ))}
    </div>
  );
});

/**
 * The sheets' height as a ruler beside them, as Word's vertical one: its own
 * column at the side the interface starts on, never over the words, standing
 * still while the pages go across. Each sheet has its own, from the top margin;
 * the gap between them is left empty. It follows the pages up and down as they
 * are scrolled, from where they are drawn. It reads the page only.
 */
export const VerticalRuler = memo(function VerticalRuler({ page, scale, desk, stamp, locale, messages: m }: {
  page: DocumentPage; scale: number; desk: RefObject<HTMLElement | null>; stamp?: unknown; locale: string; messages: EditorMessages;
}) {
  const { height, margins } = pageGeometry(page);
  const column = useRef<HTMLDivElement>(null);
  const moving = useRef<HTMLDivElement>(null);
  // Where each sheet stands under the first, as drawn.
  const [tops, setTops] = useState<readonly number[]>([]);
  useLayoutEffect(() => {
    const [on, here] = [desk.current, column.current];
    if (!on || !here) return;
    const edges = () => Array.from(on.querySelectorAll<HTMLElement>('.ne-bands .ne-edge'));
    // The column goes with the first sheet: moved, never drawn again, as the pages scroll.
    const follow = () => {
      const [first] = edges();
      if (first && moving.current) moving.current.style.transform = `translateY(${first.getBoundingClientRect().top - here.getBoundingClientRect().top}px)`;
    };
    const measure = () => {
      const all = edges();
      const base = all[0]?.getBoundingClientRect().top ?? 0;
      const next = all.map((edge) => Math.round((edge.getBoundingClientRect().top - base) * 10) / 10);
      setTops((now) => (now.length === next.length && now.every((top, at) => top === next[at]) ? now : next));
      follow();
    };
    measure();
    on.addEventListener('scroll', follow, { passive: true });
    const view = on.ownerDocument.defaultView;
    view?.addEventListener('scroll', follow, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(on);
    observer?.observe(here);
    return () => { on.removeEventListener('scroll', follow); view?.removeEventListener('scroll', follow); observer?.disconnect(); };
  }, [desk, stamp, scale, height]);
  const px = (mm: number) => mm * PX_MM * scale;
  const marks = marksOf(margins.top, height);
  const said = m.rulerHighSaid.replace('{height}', round(height - margins.top - margins.bottom).toLocaleString(locale)).replace('{top}', round(margins.top).toLocaleString(locale)).replace('{bottom}', round(margins.bottom).toLocaleString(locale));
  return (
    <div ref={column} className="ne-vruler" role="img" aria-label={said} title={said}>
      <div ref={moving} className="ne-vruler-pages">
        {tops.map((top, index) => (
          <div key={index} className="ne-vruler-page" style={{ top, height: px(height) }}>
            <span className="ne-ruler-margin" style={{ top: 0, height: px(margins.top) }} />
            <span className="ne-ruler-margin" style={{ bottom: 0, height: px(margins.bottom) }} />
            {marks.map(({ at, number }) => (
              <span key={at} className={number === undefined ? 'ne-tick' : 'ne-tick ne-cm'} style={{ top: px(at) }}>{number !== undefined && scale >= 0.45 ? <span>{number.toLocaleString(locale)}</span> : null}</span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
});
