import { useEffect, useRef, useState } from 'react';
import { DEFAULT_MARGINS, type DocumentPage, type PageMargins } from '../document/model';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';

export const SIZES = { A4: 'A4', A5: { width: 148, height: 210 }, Letter: { width: 215.9, height: 279.4 } } as const;
export const sameSize = (a: DocumentPage['size'], b: DocumentPage['size']) => a === b || (a !== 'A4' && b !== 'A4' && a.width === b.width && a.height === b.height);
const SIDES = [['top', 'marginTop'], ['bottom', 'marginBottom'], ['left', 'marginLeft'], ['right', 'marginRight']] as const;

/** The sheet, its margins and what runs on its pages. */
export function PageDialog({ page, accept, onSet, onCancel, messages: m, focus }: {
  page: DocumentPage;
  /** The line the keys go to at first, as after a double click on it. */
  focus?: 'header' | 'footer';
  /** Whether the document takes it: margins may leave no room to write. */
  accept: (page: Partial<DocumentPage>) => boolean;
  onSet: (page: Partial<DocumentPage>) => void; onCancel: () => void; messages: EditorMessages;
}) {
  const form = useRef<HTMLFormElement>(null);
  // Once the dialog is open, which gives the keys to its first field: the line asked for has them.
  useEffect(() => { if (focus) form.current?.querySelector<HTMLInputElement>(`input[name=${focus}]`)?.focus(); }, [focus]);
  const named = Object.entries(SIZES).find(([, size]) => sameSize(size, page.size))?.[0] ?? '';
  const [size, setSize] = useState(named);
  const [orientation, setOrientation] = useState(page.orientation);
  const [margins, setMargins] = useState(() => { const now = page.margins ?? DEFAULT_MARGINS; return { top: `${now.top}`, right: `${now.right}`, bottom: `${now.bottom}`, left: `${now.left}` }; });
  const [lines, setLines] = useState({ header: page.header ?? '', footer: page.footer ?? '' });
  const [numbers, setNumbers] = useState<string>(page.numbers ?? '');
  const own = Object.fromEntries(Object.entries(margins).map(([side, value]) => [side, Number(value)])) as PageMargins;
  const usual = SIDES.every(([side]) => own[side] === DEFAULT_MARGINS[side]);
  const next: Partial<DocumentPage> = {
    ...(size ? { size: SIZES[size as keyof typeof SIZES] } : {}), orientation, margins: usual && !page.margins ? undefined : own,
    header: lines.header || undefined, footer: lines.footer || undefined, numbers: (numbers || undefined) as DocumentPage['numbers'],
  };
  const right = accept(next);
  const line = (name: 'header' | 'footer', label: string) => (
    <label>{label}<input type="text" name={name} dir="auto" maxLength={200} value={lines[name]} onChange={({ target }) => setLines({ ...lines, [name]: target.value })} /></label>
  );
  return (
    <Dialog title={m.pageSetup} onCancel={onCancel}>
      <form ref={form} method="dialog" onSubmit={(event) => { event.preventDefault(); if (right) onSet(next); }}>
        <p className="ne-fields">
          <label>{m.paperSize}<select autoFocus={!focus} value={size} onChange={({ target }) => setSize(target.value)}>
            {!named && page.size !== 'A4' && <option value="">{`${page.size.width} × ${page.size.height} mm`}</option>}
            {Object.keys(SIZES).map((name) => <option key={name}>{name}</option>)}
          </select></label>
          <label>{m.orientation}<select value={orientation} onChange={({ target }) => setOrientation(target.value as typeof orientation)}><option value="portrait">{m.portrait}</option><option value="landscape">{m.landscape}</option></select></label>
        </p>
        <fieldset className="ne-fields">
          <legend>{m.margins}</legend>
          {SIDES.map(([side, label]) => <label key={side}>{m[label]}<input type="number" min={0} max={500} step="any" required value={margins[side]} onFocus={({ target }) => target.select()} onChange={({ target }) => setMargins({ ...margins, [side]: target.value })} /></label>)}
        </fieldset>
        <p className="ne-fields">
          {line('header', m.pageHeader)}{line('footer', m.pageFooter)}
          <label>{m.pageNumbers}<select value={numbers} onChange={({ target }) => setNumbers(target.value)}>
            <option value="">{m.numbersAuto}</option><option value="total">{m.numbersTotal}</option><option value="number">{m.numbersOnly}</option><option value="none">{m.numbersNone}</option>
          </select></label>
        </p>
        {!right && <p className="ne-note" role="alert">{m.pageNoRoom}</p>}
        <div><button type="button" onClick={onCancel}>{m.cancel}</button><button type="submit" className="ne-main" disabled={!right}>{m.apply}</button></div>
      </form>
    </Dialog>
  );
}
