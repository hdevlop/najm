import { memo, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { pageGeometry, type DocumentPage, type PageMargins, type ParagraphIndents } from '../document/model';
import { draggedIndents, markerPlaces, sameIndents, type IndentMarker } from './indentDrag';
import { PX_MM } from '../page/sheet';
import type { EditorMessages } from './messages';

const round = (mm: number) => Math.round(mm * 10) / 10;
/** What writing keeps between two margins, as the document requires. */
const LEAST_ROOM = 10;

/** Every five millimetres from where writing starts, both ways, a number each centimetre, as Word counts. */
function marksOf(start: number, length: number) {
  const marks: { at: number; number?: number }[] = [];
  for (let mm = 5; start - mm >= 0; mm += 5) marks.push({ at: start - mm, ...(mm % 10 ? {} : { number: mm / 10 }) });
  for (let mm = 5; start + mm <= length; mm += 5) marks.push({ at: start + mm, ...(mm % 10 ? {} : { number: mm / 10 }) });
  return marks;
}

type Side = keyof PageMargins;
const OTHER: Record<Side, Side> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top' };
const LABEL = { left: 'marginLeft', right: 'marginRight', top: 'marginTop', bottom: 'marginBottom' } as const;
/** A margin being dragged: by which pointer, from where, what it was, what it is now, and where the sheet's side it is measured from stands. */
type Drag = { side: Side; pointer: number; from: number; was: number; mm: number; origin: number };
export type MarginsChange = (margins: PageMargins) => void;
const vertical = (side: Side) => side === 'top' || side === 'bottom';
const sign = (side: Side) => (side === 'left' || side === 'top' ? 1 : -1);

/**
 * A margin dragged on a ruler, as in Word: a dotted guide over the pages and
 * the size said while it moves, never less than nothing nor past a centimetre
 * left to write in; let go, one change of the page; Escape gives it up.
 * Millimetre by millimetre; with Alt, by tenths.
 */
/** Something held on a ruler, as React state and as it is now, for the pointer's events between two renders. */
function useHeld<T>() {
  const [held, setHeld] = useState<T | null>(null);
  const now = useRef<T | null>(null);
  const set = (next: T | null) => { now.current = next; setHeld(next); };
  const dragging = held !== null;
  // Escape while dragging gives it up, and is nothing else's.
  useEffect(() => {
    if (!dragging) return;
    const doc = globalThis.document;
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); now.current = null; setHeld(null); } };
    doc.addEventListener('keydown', key, true);
    return () => doc.removeEventListener('keydown', key, true);
  }, [dragging]);
  return [held, now, set] as const;
}

function useMarginDrag(page: DocumentPage, scale: number, change: MarginsChange | undefined) {
  const { width, height, margins } = pageGeometry(page);
  const [drag, now, set] = useHeld<Drag>();
  const k = PX_MM * scale;
  const at = (event: { clientX: number; clientY: number }, side: Side) => (vertical(side) ? event.clientY : event.clientX);
  /** A handle's events: `origin`, where on the screen the sheet's side it is measured from stands. */
  const handle = (side: Side, origin: () => number) => (change ? {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      // The words keep the caret and the selection.
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      set({ side, pointer: event.pointerId, from: at(event, side), was: margins[side], mm: margins[side], origin: origin() });
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const held = now.current;
      if (!held || held.pointer !== event.pointerId) return;
      const step = event.altKey ? 0.1 : 1;
      const most = (vertical(side) ? height : width) - margins[OTHER[side]] - LEAST_ROOM;
      const moved = held.was + (sign(side) * (at(event, side) - held.from)) / k;
      const mm = Math.round(Math.min(most, Math.max(0, Math.round(moved / step) * step)) * 10) / 10;
      if (mm !== held.mm) set({ ...held, mm });
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const held = now.current;
      if (!held || held.pointer !== event.pointerId) return;
      set(null);
      if (held.mm !== held.was) change({ ...margins, [side]: held.mm });
    },
    onPointerCancel: () => set(null),
  } : {});
  // The margins as drawn: the one being dragged where it is.
  const shown: PageMargins = drag ? { ...margins, [drag.side]: drag.mm } : margins;
  return { drag, shown, handle, guide: drag ? drag.origin + sign(drag.side) * drag.mm * k : null };
}

/** A length said as the ruler's guide says it: in centimetres, to the tenth at least. */
const inCm = (mm: number, locale: string) => `${new Intl.NumberFormat(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(round(mm) / 10)} cm`;

/** The dotted line over the pages and what is said beside it, while a margin or an indent is dragged. */
function Guide({ said, across, at, desk }: { said: string; across: boolean; at: number; desk: RefObject<HTMLElement | null> }) {
  const room = desk.current?.getBoundingClientRect();
  if (!room) return null;
  return (
    <div className="ne-guide" data-vertical={across ? '' : undefined} aria-hidden="true"
      style={across ? { top: at, left: room.left, width: room.width } : { left: at, top: room.top, height: room.height }}>
      <span className="ne-guide-said">{said}</span>
    </div>
  );
}

/** A margin's guide: its name and its size. */
const marginSaid = (drag: Drag, locale: string, m: EditorMessages) => `${m[LABEL[drag.side]]} ${inCm(drag.mm, locale)}`;

/**
 * The indents of the paragraph at the caret, for the ruler's markers: in
 * points, in the paragraph's own direction, and what to do with a marker
 * let go (one change of the paragraphs selected).
 */
export type RulerIndents = { indents: ParagraphIndents; rightToLeft: boolean; change: (marker: IndentMarker, next: ParagraphIndents) => void };
/** An indent marker being dragged: by which pointer, from where, the indents it began with and has now, and where the ruler's left stands. */
type IndentDrag = { marker: IndentMarker; pointer: number; from: number; was: ParagraphIndents; now: ParagraphIndents; origin: number };
const MARKERS: readonly IndentMarker[] = ['first', 'hanging', 'both', 'end'];

/**
 * The sheet's width as a ruler, as it is shown: its margins in grey, the room
 * to write in white, a mark every five millimetres and a number every
 * centimetre counted from where writing starts. Its two margins are dragged
 * at their edges when `onMargins` is given; the left one is the sheet's left,
 * whatever the language's direction.
 */
export const Ruler = memo(function Ruler({ page, scale, rightToLeft, locale, messages: m, desk, onMargins, indents }: {
  page: DocumentPage; scale: number; rightToLeft: boolean; locale: string; messages: EditorMessages; desk: RefObject<HTMLElement | null>; onMargins?: MarginsChange;
  /** The indents of the paragraph at the caret, drawn as Word's markers and dragged; none, no markers. */
  indents?: RulerIndents;
}) {
  const ruler = useRef<HTMLDivElement>(null);
  const { width } = pageGeometry(page);
  const { drag, shown: margins, handle, guide } = useMarginDrag(page, scale, onMargins);
  const [moving, movingNow, setMoving] = useHeld<IndentDrag>();
  const [start, end] = rightToLeft ? [margins.right, margins.left] : [margins.left, margins.right];
  const px = (mm: number) => mm * PX_MM * scale;
  const marks = marksOf(start, width);
  const said = m.rulerSaid.replace('{width}', round(width - start - end).toLocaleString(locale)).replace('{start}', round(start).toLocaleString(locale)).replace('{end}', round(end).toLocaleString(locale));
  const side = rightToLeft ? 'right' : 'left';
  const edge = (of: 'left' | 'right') => () => { const box = ruler.current!.getBoundingClientRect(); return of === 'left' ? box.left : box.right; };
  // The paragraph's indents, in its own direction, from the writing room's sides, the sheet's left counting.
  const k = PX_MM * scale;
  const shownIndents = moving?.now ?? indents?.indents;
  const backwards = Boolean(indents?.rightToLeft);
  const room = { width: width - margins.left - margins.right, startMargin: backwards ? margins.right : margins.left, endMargin: backwards ? margins.left : margins.right };
  const fromStart = (mm: number) => (backwards ? width - margins.right - mm : margins.left + mm);
  const fromEnd = (mm: number) => (backwards ? margins.left + mm : width - margins.right - mm);
  const places = shownIndents && markerPlaces(shownIndents);
  const markerAt = (marker: IndentMarker) => (!places ? 0 : marker === 'first' ? fromStart(places.first) : marker === 'end' ? fromEnd(places.end) : fromStart(places.start));
  const startSide = backwards ? m.indentRight : m.indentLeft;
  const markerName: Record<IndentMarker, string> = { first: m.indentFirstLine, hanging: m.indentHanging, both: startSide, end: backwards ? m.indentLeft : m.indentRight };
  const indentSaid = ({ marker, now }: IndentDrag) => {
    const at = markerPlaces(now);
    const mm = marker === 'first' ? at.first - at.start : marker === 'hanging' ? at.start - at.first : marker === 'both' ? at.start : at.end;
    return `${markerName[marker]} ${inCm(mm, locale)}`;
  };
  const marker = (which: IndentMarker) => (indents ? {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      event.currentTarget.setPointerCapture?.(event.pointerId);
      setMoving({ marker: which, pointer: event.pointerId, from: event.clientX, was: indents.indents, now: indents.indents, origin: ruler.current!.getBoundingClientRect().left });
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      const held = movingNow.current;
      if (!held || held.pointer !== event.pointerId) return;
      const moved = ((event.clientX - held.from) / k) * (backwards ? -1 : 1);
      const next = draggedIndents(which, held.was, moved, room, event.altKey ? 0.1 : 1);
      if (!sameIndents(next, held.now)) setMoving({ ...held, now: next });
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      const held = movingNow.current;
      if (!held || held.pointer !== event.pointerId) return;
      setMoving(null);
      if (!sameIndents(held.now, held.was)) indents.change(which, held.now);
    },
    onPointerCancel: () => setMoving(null),
  } : {});
  return (
    <div ref={ruler} className="ne-ruler" role="img" aria-label={said} title={said} dir={rightToLeft ? 'rtl' : 'ltr'} style={{ width: px(width) }} data-dragging={drag || moving ? '' : undefined}>
      <span className="ne-ruler-margin" style={{ [side]: 0, width: px(start) }} />
      <span className="ne-ruler-margin" style={{ [rightToLeft ? 'left' : 'right']: 0, width: px(end) }} />
      {marks.map(({ at, number }) => (
        <span key={at} className={number === undefined ? 'ne-tick' : 'ne-tick ne-cm'} style={{ [side]: px(at) }}>{number !== undefined && scale >= 0.45 ? <span>{number.toLocaleString(locale)}</span> : null}</span>
      ))}
      {onMargins && (['left', 'right'] as const).map((of) => (
        <span key={of} className="ne-margin-grip" data-side={of} title={m[LABEL[of]]} style={{ [of]: px(margins[of]) }} {...handle(of, edge(of))} />
      ))}
      {indents && MARKERS.map((which) => (
        <span key={which} className="ne-indent" data-marker={which} data-held={moving?.marker === which ? '' : undefined} title={markerName[which]}
          style={{ left: px(markerAt(which)) }} {...marker(which)} />
      ))}
      {drag && guide !== null && <Guide said={marginSaid(drag, locale, m)} across={false} at={guide} desk={desk} />}
      {moving && <Guide said={indentSaid(moving)} across={false} at={moving.origin + markerAt(moving.marker) * k} desk={desk} />}
    </div>
  );
});

/**
 * The sheets' height as a ruler beside them, as Word's vertical one: its own
 * column at the side the interface starts on, never over the words, standing
 * still while the pages go across. Each sheet has its own, from the top margin;
 * the gap between them is left empty. It follows the pages up and down as they
 * are scrolled, from where they are drawn. Its top and bottom margins are
 * dragged on any sheet when `onMargins` is given.
 */
export const VerticalRuler = memo(function VerticalRuler({ page, scale, desk, stamp, locale, messages: m, onMargins }: {
  page: DocumentPage; scale: number; desk: RefObject<HTMLElement | null>; stamp?: unknown; locale: string; messages: EditorMessages; onMargins?: MarginsChange;
}) {
  const { height } = pageGeometry(page);
  const { drag, shown: margins, handle, guide } = useMarginDrag(page, scale, onMargins);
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
  const edge = (of: 'top' | 'bottom', sheet: number) => () => {
    const box = column.current!.querySelectorAll('.ne-vruler-page')[sheet].getBoundingClientRect();
    return of === 'top' ? box.top : box.bottom;
  };
  return (
    <div ref={column} className="ne-vruler" role="img" aria-label={said} title={said} data-dragging={drag ? '' : undefined}>
      <div ref={moving} className="ne-vruler-pages">
        {tops.map((top, index) => (
          <div key={index} className="ne-vruler-page" style={{ top, height: px(height) }}>
            <span className="ne-ruler-margin" style={{ top: 0, height: px(margins.top) }} />
            <span className="ne-ruler-margin" style={{ bottom: 0, height: px(margins.bottom) }} />
            {marks.map(({ at, number }) => (
              <span key={at} className={number === undefined ? 'ne-tick' : 'ne-tick ne-cm'} style={{ top: px(at) }}>{number !== undefined && scale >= 0.45 ? <span>{number.toLocaleString(locale)}</span> : null}</span>
            ))}
            {onMargins && (['top', 'bottom'] as const).map((of) => (
              <span key={of} className="ne-margin-grip" data-side={of} title={m[LABEL[of]]} style={{ [of]: px(margins[of]) }} {...handle(of, edge(of, index))} />
            ))}
          </div>
        ))}
      </div>
      {drag && guide !== null && <Guide said={marginSaid(drag, locale, m)} across at={guide} desk={desk} />}
    </div>
  );
});
