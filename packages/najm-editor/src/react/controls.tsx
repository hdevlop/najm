import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { ICONS } from './icons';

/**
 * Over the page, under what opened it, in the window's own coordinates: no
 * bar it is in cuts it off. A press elsewhere closes it; so does Escape, the
 * focus going back to what opened it.
 */
function Floating({ anchor, onClose, className, children, ...rest }: {
  anchor: HTMLElement; onClose: (back: boolean) => void; className: string; children: ReactNode; role?: string; id?: string; 'aria-label'?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const own = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const box = anchor.getBoundingClientRect();
    const view = anchor.ownerDocument.documentElement.clientWidth;
    const rightToLeft = getComputedStyle(anchor).direction === 'rtl';
    setPlace(rightToLeft ? { top: box.bottom + 2, right: Math.max(4, view - box.right) } : { top: box.bottom + 2, left: Math.max(4, Math.min(box.left, view - 4 - (own.current?.offsetWidth ?? 0))) });
  }, [anchor]);
  useEffect(() => {
    const doc = anchor.ownerDocument;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node && (own.current?.contains(event.target) || anchor.contains(event.target)))) onClose(false); };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    doc.addEventListener('pointerdown', away, true);
    doc.addEventListener('keydown', escape, true);
    return () => { doc.removeEventListener('pointerdown', away, true); doc.removeEventListener('keydown', escape, true); };
  }, [anchor, onClose]);
  return <div ref={own} className={`ne-popup ${className}`} style={place} {...rest}>{children}</div>;
}

export type ComboState = 'set' | 'inherited' | 'missing' | 'mixed';
export interface ComboProps {
  label: string;
  /** What is shown: the value the words have, or the one they inherit. */
  value: string;
  state: ComboState;
  /** Said of the state, where it is not plain: inherited, missing, mixed. */
  hint?: string;
  options: readonly { value: string; label: string; style?: CSSProperties }[];
  /** What is typed narrows the list. */
  filter?: boolean;
  /** What is typed, as a value; null when it is none. */
  parse: (text: string) => string | null;
  commit: (value: string) => void;
  /** The words have the keyboard again. */
  back: () => void;
  width: number;
  enabled?: boolean;
}

/**
 * A field to type a value in or choose it from a list, as a word processor's
 * font and size: Enter sets it once, Escape or leaving changes nothing, and
 * the words have the keyboard again, their selection as it was.
 */
export function ComboField({ label, value, state, hint, options, filter = false, parse, commit, back, width, enabled = true }: ComboProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [draft, setDraft] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const shown = draft ?? (state === 'mixed' ? '' : value);
  const listed = filter && draft ? options.filter((option) => option.label.toLowerCase().includes(draft.trim().toLowerCase())) : options;
  const reset = () => { setDraft(null); setOpen(false); setActive(-1); };
  const choose = (chosen: string | null) => {
    reset();
    if (chosen !== null && !(chosen === value && state === 'set')) commit(chosen);
    back();
  };
  useEffect(() => {
    if (open && active >= 0) list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  const opening = () => {
    setOpen(true);
    const at = listed.findIndex((option) => option.value === value);
    setActive(at);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { opening(); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((now) => (listed.length ? (now + step + listed.length) % listed.length : -1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (event.repeat) return;
      choose(open && active >= 0 && listed[active] ? listed[active].value : draft === null ? null : parse(draft));
    } else if (event.key === 'Escape') {
      // Nothing set; the editor gives the words the keyboard back.
      reset();
    }
  };
  return (
    <span className="ne-combo" data-state={state} style={{ width }}>
      <input ref={input} type="text" role="combobox" aria-label={label} title={hint ? `${label}: ${hint}` : label} disabled={!enabled}
        aria-expanded={open} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
        aria-description={hint} placeholder={state === 'mixed' ? '—' : undefined} spellCheck={false} autoComplete="off"
        value={shown} onFocus={({ currentTarget }) => currentTarget.select()} onBlur={reset} onKeyDown={onKeyDown}
        onChange={({ target }) => { setDraft(target.value); setOpen(true); setActive(filter ? 0 : -1); }} />
      <button type="button" tabIndex={-1} aria-hidden="true" disabled={!enabled}
        onMouseDown={(event) => { event.preventDefault(); input.current?.focus(); if (open) reset(); else opening(); }}>{ICONS.caret}</button>
      {open && input.current && listed.length > 0 && (
        <Floating anchor={input.current} onClose={reset} className="ne-list" role="listbox" id={`${id}-list`} aria-label={label}>
          <div ref={list}>
            {listed.map((option, index) => (
              <div key={option.value} id={`${id}-${index}`} role="option" data-index={index} aria-selected={index === active} style={option.style}
                onMouseDown={(event) => event.preventDefault()} onMouseEnter={() => setActive(index)} onClick={() => choose(option.value)}>
                {option.label}
              </div>
            ))}
          </div>
        </Floating>
      )}
    </span>
  );
}

export interface Swatch { value: string | null; label: string; color: string | null }
export interface PaletteProps {
  label: string; optionsLabel: string; icon: ReactNode; swatches: readonly Swatch[]; none: Swatch; first: Swatch;
  apply: (value: string | null) => void; enabled?: boolean; columns: number;
}

/**
 * A colour as Word gives it: the button sets the last one chosen, the arrow
 * beside it opens them all. The words keep the keyboard and their selection.
 */
export function PaletteButton({ label, optionsLabel, icon, swatches, none, first, apply, enabled = true, columns }: PaletteProps) {
  const arrow = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(first);
  const [open, setOpen] = useState<{ keys: boolean } | null>(null);
  useEffect(() => { if (open?.keys) grid.current?.querySelector<HTMLElement>('button')?.focus(); }, [open]);
  const pick = (swatch: Swatch) => { setCurrent(swatch); setOpen(null); apply(swatch.value); };
  const onGridKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button'));
    const at = all.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft';
    const by = event.key === forward ? 1 : event.key === back ? -1 : event.key === 'ArrowDown' ? columns : event.key === 'ArrowUp' ? -columns : 0;
    if (!by) return;
    event.preventDefault();
    all[Math.max(0, Math.min(all.length - 1, at + by))]?.focus();
  };
  const tile = (swatch: Swatch) => (
    <button key={swatch.value ?? 'none'} type="button" aria-label={swatch.label} title={swatch.label} aria-pressed={swatch.value === current.value}
      onMouseDown={(event) => event.preventDefault()} onClick={() => pick(swatch)}>
      <span className="ne-swatch" style={swatch.color ? { background: swatch.color } : undefined} />
    </button>
  );
  return (
    <span className="ne-split">
      <button type="button" aria-label={`${label}: ${current.label}`} title={`${label}: ${current.label}`} disabled={!enabled}
        onMouseDown={(event) => event.preventDefault()} onClick={() => apply(current.value)}>
        <span className="ne-colored">{icon}<span className="ne-bar" style={{ background: current.color ?? 'transparent' }} /></span>
      </button>
      <button ref={arrow} type="button" className="ne-arrow" aria-label={optionsLabel} title={optionsLabel} aria-haspopup="true" aria-expanded={Boolean(open)} disabled={!enabled}
        onMouseDown={(event) => event.preventDefault()} onClick={(event) => setOpen(open ? null : { keys: event.detail === 0 })}>{ICONS.caret}</button>
      {open && arrow.current && (
        <Floating anchor={arrow.current} className="ne-palette" role="group" aria-label={optionsLabel} onClose={(back) => { setOpen(null); if (back) arrow.current?.focus(); }}>
          <div ref={grid} onKeyDown={onGridKey}>
            <div className="ne-swatches" style={{ gridTemplateColumns: `repeat(${columns}, auto)` }}>{swatches.map(tile)}</div>
            <button type="button" className="ne-none" onMouseDown={(event) => event.preventDefault()} onClick={() => pick(none)}>{none.label}</button>
          </div>
        </Floating>
      )}
    </span>
  );
}

export interface MenuProps {
  label: string; optionsLabel: string; icon: ReactNode; run: () => void; enabled?: boolean; keys?: string;
  items: readonly { label: string; run: () => void }[];
}

/** A button that does the usual thing, and an arrow beside it with the other ways of doing it. */
export function MenuButton({ label, optionsLabel, icon, run, enabled = true, keys, items }: MenuProps) {
  const arrow = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ keys: boolean } | null>(null);
  useEffect(() => { if (open?.keys) menu.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus(); }, [open]);
  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    event.preventDefault();
    const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]'));
    const at = all.indexOf(event.target as HTMLElement);
    all[(at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
  };
  const title = keys ? `${label} (${keys})` : label;
  return (
    <span className="ne-split">
      <button type="button" data-wide="" aria-label={label} title={title} aria-keyshortcuts={keys} disabled={!enabled} onMouseDown={(event) => event.preventDefault()} onClick={run}>
        {icon}<span>{label}</span>
      </button>
      <button ref={arrow} type="button" className="ne-arrow" aria-label={optionsLabel} title={optionsLabel} aria-haspopup="menu" aria-expanded={Boolean(open)} disabled={!enabled}
        onMouseDown={(event) => event.preventDefault()} onClick={(event) => setOpen(open ? null : { keys: event.detail === 0 })}>{ICONS.caret}</button>
      {open && arrow.current && (
        <Floating anchor={arrow.current} className="ne-menu" role="menu" aria-label={optionsLabel} onClose={(back) => { setOpen(null); if (back) arrow.current?.focus(); }}>
          <div ref={menu} onKeyDown={onMenuKey}>
            {items.map((item) => (
              <button key={item.label} type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => { setOpen(null); item.run(); }}>{item.label}</button>
            ))}
          </div>
        </Floating>
      )}
    </span>
  );
}
