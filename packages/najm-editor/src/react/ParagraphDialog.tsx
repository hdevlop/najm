import { useEffect, useRef, useState } from 'react';
import { LINE_HEIGHT } from '../clipboard/look';
import type { CellParagraphLayout } from '../document/model';
import { languageOf } from '../document/direction';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';

type Change = Pick<CellParagraphLayout, 'before' | 'after' | 'spacing' | 'lineSpacing'>;
type Way = '' | keyof typeof LINE_HEIGHT | 'lines' | 'pt';
/** What each way of saying a line's height takes, and where a new one starts. */
const LIMITS = { lines: { min: 0.5, max: 5, parts: 100, start: 1.15 }, pt: { min: 1, max: 400, parts: 20, start: 14 } } as const;
const ROOM = { min: 0, max: 400 } as const;

/** A number as typed, « 1,5 » or « 1.5 »: null when it is none. */
const read = (text: string) => { const value = Number(text.trim().replace(',', '.')); return text.trim() && Number.isFinite(value) ? value : null; };

/**
 * The room before and after a paragraph and the height of its lines, said
 * exactly as in Word's paragraph dialog: one step to undo for all of it.
 */
export function ParagraphDialog({ layout, locale, accept, onSet, onCancel, messages: m }: {
  layout: CellParagraphLayout; locale: string;
  /** Whether the document takes it. */
  accept: (change: Change) => boolean;
  onSet: (change: Change) => void; onCancel: () => void; messages: EditorMessages;
}) {
  const form = useRef<HTMLFormElement>(null);
  // The way first, as the dialog opens: a phone's keyboard comes only for a number asked.
  useEffect(() => { form.current?.querySelector<HTMLSelectElement>('select[name=way]')?.focus(); }, []);
  const say = (value: number) => new Intl.NumberFormat(`${languageOf(locale)}-u-nu-latn`, { maximumFractionDigits: 2, useGrouping: false }).format(value);
  const [before, setBefore] = useState(say(layout.before ?? 0));
  const [after, setAfter] = useState(say(layout.after ?? 0));
  const now = layout.lineSpacing;
  const [way, setWay] = useState<Way>(now ? ('pt' in now ? 'pt' : 'lines') : layout.spacing ?? '');
  const [at, setAt] = useState(now ? say('pt' in now ? now.pt : now.lines) : say(LIMITS.lines.start));
  const exact = way === 'lines' || way === 'pt' ? LIMITS[way] : null;
  // Each field right on its own, said where it is not.
  const room = (text: string) => { const value = read(text); return value !== null && value >= ROOM.min && value <= ROOM.max ? value : null; };
  const height = exact && ((value) => (value !== null && value >= exact.min && value <= exact.max ? Math.round(value * exact.parts) / exact.parts : null))(read(at));
  const fields = { before: room(before), after: room(after) };
  const change: Change | null = fields.before === null || fields.after === null || (exact && height === null) ? null : {
    before: fields.before || undefined, after: fields.after || undefined,
    spacing: way === 'lines' || way === 'pt' || way === '' ? undefined : way,
    lineSpacing: way === 'lines' ? { lines: height! } : way === 'pt' ? { pt: height! } : undefined,
  };
  const right = change !== null && accept(change);
  const limits = (min: number, max: number) => m.between.replace('{min}', say(min)).replace('{max}', say(max));
  const field = (name: string, label: string, value: string, set: (text: string) => void, wrong: boolean, min: number, max: number, enabled = true) => (
    <label>{label}
      <input type="text" inputMode="decimal" className="ne-number" name={name} dir="ltr" value={value} disabled={!enabled} aria-invalid={wrong || undefined} title={limits(min, max)}
        onFocus={({ target }) => target.select()} onChange={({ target }) => set(target.value)} />
      {wrong && <small role="alert">{limits(min, max)}</small>}
    </label>
  );
  return (
    <Dialog title={m.paragraphSpacing} onCancel={onCancel}>
      <form ref={form} method="dialog" onSubmit={(event) => { event.preventDefault(); if (right && change) onSet(change); }}>
        <p className="ne-fields">
          {field('before', `${m.spaceBefore} (pt)`, before, setBefore, fields.before === null, ROOM.min, ROOM.max)}
          {field('after', `${m.spaceAfter} (pt)`, after, setAfter, fields.after === null, ROOM.min, ROOM.max)}
        </p>
        <p className="ne-fields">
          <label>{m.spacing}<select name="way" value={way} onChange={({ target }) => {
            const next = target.value as Way;
            // Another unit: its own usual value, not the last one's number.
            if ((next === 'lines' || next === 'pt') && next !== way) setAt(say(now && (next === 'pt') === ('pt' in now) ? ('pt' in now ? now.pt : now.lines) : LIMITS[next].start));
            setWay(next);
          }}>
            <option value="">{m.spacingAuto}</option><option value="compact">{m.compact}</option><option value="normal">{m.normal}</option><option value="airy">{m.airy}</option>
            <option value="lines">{m.lineMultiple}</option><option value="pt">{m.lineExactly}</option>
          </select></label>
          {field('at', exact && way === 'pt' ? `${m.lineAt} (pt)` : m.lineAt, exact ? at : '', setAt, Boolean(exact) && height === null, exact?.min ?? 0, exact?.max ?? 0, Boolean(exact))}
        </p>
        <div><button type="button" onClick={onCancel}>{m.cancel}</button><button type="submit" className="ne-main" disabled={!right}>{m.apply}</button></div>
      </form>
    </Dialog>
  );
}
