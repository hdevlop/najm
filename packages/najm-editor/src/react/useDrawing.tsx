import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import type { PictureState } from '../commands/objects';
import { drawing, drawingOf, type Drawing, type Kind } from '../document/drawing';
import { PICTURE_SIZE } from '../document/picture';
import { caretAt, flowOf, type DocumentSelection } from '../document/selection';
import { PX_MM } from '../page/sheet';
import { landingOf, writingOf, type Landing } from './drag';
import { scaleOf } from './measure';
import { pointAt } from './sheet';
import type { EditorSession } from './session';
import type { EditorMessages } from './messages';
import { ShapeDialog, shapeWords, type DrawAction } from './ShapeTools';
import { bounds, openLine, paths, redrawn, shapeImage, straight } from './shapePaths';

type Mode = { kind: Kind; locked: boolean };
/** At the caret, or where it was drawn on the page. */
type Placement = { at: DocumentSelection; align: 'left' | 'center' | 'right'; landing?: Landing };
type Edit = { shape: Drawing; place?: Placement; at: DocumentSelection };
type Drag = { id: number; x: number; y: number; at: DocumentSelection; cell: boolean };

export function useDrawing(session: EditorSession, sheet: RefObject<HTMLElement | null>, locale: string, m: EditorMessages, readOnly: boolean, picture?: PictureState | null) {
  const [mode, arm] = useState<Mode | null>(null);
  const [editing, edit] = useState<Edit | null>(null);
  const [recent, remember] = useState<Kind[]>([]);
  const drag = useRef<Drag | null>(null);
  const ghost = useRef<SVGSVGElement>(null);
  const words = shapeWords(locale);
  const stop = () => {
    drag.current = null;
    if (ghost.current) ghost.current.style.display = 'none';
    arm(null);
    edit(null);
  };
  const cancel = () => { stop(); session.focus(); };
  /** As narrow as a picture is on the page, in a shape's units. */
  const least = () => (sheet.current ? (writingOf(sheet.current).width / scaleOf(sheet.current)) * (PICTURE_SIZE.least / 100) : 0);
  const place = (s: Drawing, where: Placement) => {
    const drawnAs = shapeImage(s, where.landing ? least() : 0);
    const image = { type: 'insertImage' as const, ...drawnAs, width: drawnAs.width / PX_MM };
    // Where it was drawn; where a host keeps that place for its own, the next nearest one.
    const drawn = where.landing?.places.map(({ side, ...place }) => ({ ...image, align: side, ...place })).find((command) => session.result(command, where.at).status === 'done');
    const done = session.run(drawn ?? { ...image, align: where.align }, where.at);
    if (done) remember((was) => [s.kind, ...was.filter((kind) => kind !== s.kind)].slice(0, 9));
    return done;
  };
  const insert = (shape: Drawing, where: Placement, locked: boolean) => {
    if (!locked) arm(null);
    if (shape.kind === 'box') edit({ shape, at: where.at, place: where });
    else place(shape, where);
  };
  const atCursor = (kind: Kind) => insert(drawing(kind), { at: session.selection ?? { before: null }, align: 'center' }, false);
  const draw: DrawAction = (kind, locked, immediate) => {
    if (readOnly || session.composing) return;
    if (immediate) atCursor(kind);
    else { arm({ kind, locked }); session.focus(); }
  };
  const src = !readOnly && !picture?.crop ? picture?.src : undefined;
  const existing = useMemo(() => drawingOf(src), [src]);
  const editShape = existing && session.selection ? () => edit({ shape: existing, at: session.selection! }) : undefined;
  const save = (shape: Drawing) => {
    if (!editing) return;
    if (!editing.place && existing && JSON.stringify(existing) === JSON.stringify(shape)) { cancel(); return; }
    const block = session.document.blocks.find((item) => item.id === picture?.blockId);
    const stood = block?.kind === 'image' ? block.inset : undefined;
    const ok = editing.place ? place(shape, editing.place) : session.run({ type: 'picture', change: { replace: { ...(existing && picture ? redrawn(existing, shape, picture, picture.cell ? 0 : PICTURE_SIZE.least) : { ...shapeImage(shape), width: undefined }), ...(stood ? { inset: stood } : {}) } } }, editing.at);
    if (ok) { edit(null); session.focus(); }
  };
  useEffect(() => {
    if (!mode || editing || readOnly) return;
    const on = sheet.current;
    const win = on?.ownerDocument.defaultView;
    if (!on || !win) return;
    const scale = () => on.getBoundingClientRect().width / on.offsetWidth || 1;
    const begin = (e: PointerEvent) => {
      if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element)) return;
      if (!on.contains(e.target)) {
        if (!e.target.closest('.ne-draw-hint')) stop();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const flow = flowOf(session.document, session.options.host);
      const found = pointAt(on, flow, e.clientX, e.clientY);
      const hit = found?.point;
      const index = hit ? flow.blocks.findIndex((b) => b.id === hit.blockId) : -1;
      const at = index >= 0 && hit ? caretAt(flow, { index, offset: hit.offset ?? 1 }) : session.selection ?? { before: null };
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, at, cell: Boolean(found?.cell) };
      on.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const start = drag.current;
      if (!start || start.id !== e.pointerId || !ghost.current) return;
      e.preventDefault();
      e.stopPropagation();
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      Object.assign(ghost.current.style, { display: 'block', left: Math.min(start.x, e.clientX) + 'px', top: Math.min(start.y, e.clientY) + 'px',
        width: Math.max(2, Math.abs(dx)) + 'px', height: Math.max(2, Math.abs(dy)) + 'px',
        transform: straight(mode.kind) ? 'scale(' + (dx < 0 ? -1 : 1) + ',' + ((dy < 0) === (mode.kind === 'downLine') ? -1 : 1) + ')' : '' });
    };
    const finish = (e: PointerEvent) => {
      const start = drag.current;
      if (!start || start.id !== e.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      drag.current = null;
      if (ghost.current) ghost.current.style.display = 'none';
      if (e.type !== 'pointerup') return;
      // The click generated after capture ends belongs to the drawing,
      // otherwise the sheet moves the new selection into the gap below it.
      const swallow = (event: MouseEvent) => {
        if (event.target instanceof Node && on.contains(event.target)) {
          event.preventDefault();
          event.stopImmediatePropagation();
        }
      };
      win.addEventListener('click', swallow, { capture: true, once: true });
      win.setTimeout(() => win.removeEventListener('click', swallow, true), 0);
      const shape = drawing(mode.kind);
      const dx = Math.abs(start.x - e.clientX), dy = Math.abs(start.y - e.clientY);
      if (Math.max(dx, dy) > 4) {
        const length = (v: number) => Math.max(12, Math.min(1200, Math.round(v / scale())));
        if (straight(shape.kind)) {
          const angle = Math.atan2(e.clientY - start.y, e.clientX - start.x) * 180 / Math.PI;
          const step = e.shiftKey ? 45 : 1;
          shape.angle = (360 + Math.round(angle / step) * step) % 360;
          shape.width = length(Math.hypot(dx, dy));
          shape.height = Math.max(24, Math.ceil(shape.width / 20));
        } else {
          shape.width = length(dx);
          shape.height = e.shiftKey ? shape.width : length(dy);
          shape.width = Math.max(shape.width, Math.ceil(shape.height / 20));
          shape.height = Math.max(shape.height, Math.ceil(shape.width / 20));
        }
      }
      const seen = bounds(shape);
      const [across, height] = [seen.width * scale(), seen.height * scale()];
      const width = start.cell ? across : Math.max(across, least() * scale());
      // Drawn: where it was drawn. Only clicked: from there, as in Word.
      const [left, top] = Math.max(dx, dy) > 4
        ? [(start.x + e.clientX - width) / 2, straight(shape.kind) ? (start.y + e.clientY - height) / 2 : Math.min(start.y, e.clientY)] : [start.x, start.y];
      const landing = landingOf(session, on, { left, top, width, height }, null);
      insert(shape, { at: start.at, align: landing.places[0]?.side ?? 'center', ...(start.cell ? {} : { landing }) }, mode.locked);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
    };
    on.dataset.drawing = '';
    win.addEventListener('pointerdown', begin, true);
    win.addEventListener('pointermove', move, true);
    win.addEventListener('pointerup', finish, true);
    win.addEventListener('pointercancel', finish, true);
    win.addEventListener('keydown', escape, true);
    return () => {
      delete on.dataset.drawing;
      win.removeEventListener('pointerdown', begin, true);
      win.removeEventListener('pointermove', move, true);
      win.removeEventListener('pointerup', finish, true);
      win.removeEventListener('pointercancel', finish, true);
      win.removeEventListener('keydown', escape, true);
    };
  }, [mode, editing, readOnly, session, sheet]);
  return { stop, draw, recent, editShape, display: readOnly ? null : editing ?
    <ShapeDialog initial={editing.shape} words={words} m={m} cancel={cancel} save={save}/> : mode && <>
      <svg ref={ghost} aria-hidden="true" className="ne-draw-ghost" viewBox="0 0 100 100" preserveAspectRatio="none">
        <path d={paths[mode.kind]} fill={openLine(mode.kind) ? 'none' : '#acd6ff'} stroke="#1769b4" strokeWidth="2" vectorEffect="non-scaling-stroke"/>
      </svg>
      <div className="ne-draw-hint" role="status"><span>{words.name(mode.kind)} · {words.help}</span>
        <button type="button" onClick={() => atCursor(mode.kind)}>{words.place}</button>
        <button type="button" aria-label={m.cancel} onClick={cancel}>×</button>
      </div>
    </> };
}
