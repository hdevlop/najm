import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { languageOf } from '../document/direction';
import type { ToolNumber } from './extensions';
import { ICONS } from './icons';

/**
 * Over the page, under what opened it, in the window's own coordinates: no
 * bar it is in cuts it off. It stays in the part of the window that is seen:
 * over what opened it when there is more room there, as above a phone's
 * keyboard, and scrolled inside when neither side holds it whole. A press
 * elsewhere closes it; so does Escape, `back` true: the focus goes back.
 */
export function Floating({ anchor, onClose, className, children, focus, ...rest }: {
  anchor: HTMLElement; onClose: (back: boolean) => void; className: string; children: ReactNode; role?: string; id?: string; 'aria-label'?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
  /** What in it has the keyboard once it is shown: hidden while it is placed, nothing in it can have it before. */
  focus?: string;
}) {
  const own = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({ visibility: 'hidden' });
  useLayoutEffect(() => {
    const doc = anchor.ownerDocument;
    const win = doc.defaultView;
    const visual = win?.visualViewport;
    const placeIt = () => {
      const element = own.current;
      if (!element) return;
      const box = anchor.getBoundingClientRect();
      const view = doc.documentElement.clientWidth;
      const rightToLeft = getComputedStyle(anchor).direction === 'rtl';
      // The room it may take is the page's own (`--ne-room`), set here only: React never draws it.
      element.style.removeProperty('--ne-room');
      const tall = element.offsetHeight;
      const seenTop = visual ? visual.offsetTop : 0;
      const seenBottom = visual ? visual.offsetTop + visual.height : win?.innerHeight ?? 0;
      const below = seenBottom - box.bottom - 6;
      const above = box.top - seenTop - 6;
      const up = tall > below && above > below;
      const room = Math.max(48, up ? above : below);
      if (tall > room) element.style.setProperty('--ne-room', `${Math.floor(room)}px`);
      const top = up ? box.top - 2 - Math.min(tall, room) : box.bottom + 2;
      const edge = Math.max(4, Math.min(rightToLeft ? view - box.right : box.left, view - 4 - element.offsetWidth));
      setPlace(rightToLeft ? { top, right: edge } : { top, left: edge });
    };
    placeIt();
    // A keyboard that comes or goes, a phone turned: placed again.
    visual?.addEventListener('resize', placeIt);
    visual?.addEventListener('scroll', placeIt);
    win?.addEventListener('resize', placeIt);
    return () => { visual?.removeEventListener('resize', placeIt); visual?.removeEventListener('scroll', placeIt); win?.removeEventListener('resize', placeIt); };
  }, [anchor]);
  // In the same step as it is shown: a key pressed at once goes to it, not past it.
  useLayoutEffect(() => {
    if (focus && place.visibility !== 'hidden') own.current?.querySelector<HTMLElement>(focus)?.focus();
  }, [place]);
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
      // Nothing set; the words have the keyboard again, their selection as it was.
      event.preventDefault();
      reset();
      back();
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
        <Floating anchor={input.current} onClose={(escaped) => { reset(); if (escaped) back(); }} className="ne-list" role="listbox" id={`${id}-list`} aria-label={label}>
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

export interface NumberProps {
  label: string;
  /** Written before it in place of its name; `null`: nothing. */
  caption?: string | null;
  icon?: ReactNode;
  /** Null: none to set now. */
  number: ToolNumber | null;
  /** A number within its bounds. `typed`: as it is typed, its digits one after the other. */
  commit: (value: number, typed: boolean) => void;
  /** The words have the keyboard again. */
  back: () => void;
  locale: string;
  enabled?: boolean;
}

/**
 * A number between a step less and a step more. It is set as it is typed, 2,5
 * and 2.5 alike: what is chosen next on the page takes nothing from it. Enter
 * gives the words the keyboard again; so does Escape, the number as it was
 * before it was typed.
 */
export function NumberField({ label, caption, icon, number, commit, back, locale, enabled = true }: NumberProps) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const before = useRef<number | null>(null);
  const on = enabled && number !== null;
  const { value, min, max, step = 1, less, more } = number ?? { value: 0, min: 0, max: 0, less: label, more: label };
  const shown = number ? new Intl.NumberFormat(`${languageOf(locale)}-u-nu-latn`, { maximumFractionDigits: 2, useGrouping: false }).format(value) : '';
  const ask = (next: number, typed: boolean) => {
    const within = Math.min(max, Math.max(min, Math.round(next * 100) / 100));
    if (within !== value) commit(within, typed);
  };
  const go = (by: 1 | -1) => { setDraft(null); before.current = null; ask(value + by * step, false); };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault();
      go(event.key === 'ArrowUp' ? 1 : -1);
    } else if (event.key === 'Enter' || event.key === 'Escape') {
      event.preventDefault();
      if (event.key === 'Escape' && before.current !== null) ask(before.current, true);
      setDraft(null);
      back();
    }
  };
  const stepper = (name: string, sign: string, by: 1 | -1, can: boolean) => (
    <button type="button" aria-label={name} title={name} disabled={!on || !can} onMouseDown={(event) => event.preventDefault()} onClick={() => go(by)}><span aria-hidden="true">{sign}</span></button>
  );
  return (
    <span className="ne-number" role="group" aria-label={label} title={caption === undefined ? undefined : label} data-off={on ? undefined : ''}>
      {icon}
      {caption !== null && <label htmlFor={id}>{caption ?? label}</label>}
      <span className="ne-number-box">
        {stepper(less, '−', -1, value > min)}
        <input id={id} type="text" inputMode="decimal" role="spinbutton" aria-label={label} aria-valuenow={number ? value : undefined} aria-valuemin={min} aria-valuemax={max} disabled={!on}
          autoComplete="off" dir="ltr" value={draft ?? shown}
          onFocus={({ currentTarget }) => { before.current = value; currentTarget.select(); }} onBlur={() => { setDraft(null); before.current = null; }} onKeyDown={onKeyDown}
          onChange={({ target }) => {
            setDraft(target.value);
            const typed = target.value.trim().replace(/[,\u066b]/u, '.');
            if (/^\d+(?:\.\d*)?$/u.test(typed)) ask(Number(typed), true);
          }} />
        {stepper(more, '+', 1, value < max)}
      </span>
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
        <Floating anchor={arrow.current} className="ne-palette" role="group" aria-label={optionsLabel} focus={open.keys ? 'button' : undefined} onClose={(back) => { setOpen(null); if (back) arrow.current?.focus(); }}>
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
        <Floating anchor={arrow.current} className="ne-menu" role="menu" aria-label={optionsLabel} focus={open.keys ? '[role=menuitem]' : undefined} onClose={(back) => { setOpen(null); if (back) arrow.current?.focus(); }}>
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

export interface ChoiceProps {
  label: string; icon: ReactNode; enabled?: boolean;
  /** Each way it can be, the one it is checked; `detail` says it exactly, as « 25 mm de chaque côté ». */
  choices: readonly { key: string; label: string; detail?: string; checked?: boolean; icon?: ReactNode; run: () => void }[];
  /** Any other way, in a dialog. */
  more?: { label: string; run: () => void };
}

/** A button that opens the ways something can be, the one it is now checked: margins, orientation, a sheet's size. */
export function ChoiceButton({ label, icon, enabled = true, choices, more }: ChoiceProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<{ keys: boolean } | null>(null);
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]:enabled'));
    const at = all.indexOf(event.target as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  };
  const choose = (run: () => void) => { setOpen(null); run(); };
  return (
    <span className="ne-ways">
      <button ref={button} type="button" data-wide="" aria-haspopup="menu" aria-expanded={Boolean(open)} title={label} disabled={!enabled}
        onMouseDown={(event) => event.preventDefault()} onClick={(event) => setOpen(open ? null : { keys: event.detail === 0 })}>
        {icon}<span>{label}</span>{ICONS.caret}
      </button>
      {open && button.current && (
        <Floating anchor={button.current} className="ne-menu ne-file-menu ne-ways-menu" role="menu" aria-label={label}
          focus={open.keys ? '[aria-checked=true], [role^=menuitem]:enabled' : undefined} onClose={(back) => { setOpen(null); if (back) button.current?.focus(); }}>
          <div onKeyDown={onKey}>
            <div role="group" aria-label={label}>
              {choices.map((choice) => (
                <button key={choice.key} type="button" role="menuitemradio" aria-checked={Boolean(choice.checked)} data-key={choice.key}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => choose(choice.run)}>
                  <span className="ne-check" aria-hidden="true">{choice.checked ? '✓' : ''}</span>{choice.icon}
                  <span><span>{choice.label}</span>{choice.detail && <small dir="auto">{choice.detail}</small>}</span>
                </button>
              ))}
            </div>
            {more && (
              <div role="group" aria-label={more.label}>
                <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => choose(more.run)}>
                  <span className="ne-check" aria-hidden="true" /><span><span>{more.label}</span></span>
                </button>
              </div>
            )}
          </div>
        </Floating>
      )}
    </span>
  );
}

export interface GridProps {
  label: string; icon: ReactNode; enabled?: boolean;
  /** How many rows and columns the grid offers; more through `more`. */
  rows: number; columns: number;
  /** Says a size chosen: « 3 × 4 » with `{columns}` and `{rows}`. */
  sized: (rows: number, columns: number) => string;
  insert: (rows: number, columns: number) => void;
  /** The dialog for a size the grid does not reach, or to type it. */
  more: { label: string; run: () => void };
}

/**
 * A table's size chosen as in Word: a grid where the pointer, or the arrows,
 * stretch it from its first cell, its size said as it changes; a click or
 * Enter puts it in. The dialog for any other size is under it.
 */
export function GridButton({ label, icon, enabled = true, rows, columns, sized, insert, more }: GridProps) {
  const button = useRef<HTMLButtonElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState({ rows: 0, columns: 0 });
  const id = useId();
  const done = (run: () => void) => { setOpen(false); run(); };
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const back = forward === 'ArrowRight' ? 'ArrowLeft' : 'ArrowRight';
    const step = { ArrowDown: [1, 0], ArrowUp: [-1, 0], [forward]: [0, 1], [back]: [0, -1] }[event.key];
    if (step) {
      event.preventDefault();
      setAt((now) => ({ rows: Math.min(rows, Math.max(1, now.rows + step[0])), columns: Math.min(columns, Math.max(1, now.columns + step[1])) }));
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (at.rows && at.columns) done(() => insert(at.rows, at.columns));
    } else if (event.key === 'Tab') {
      // On to the dialog's item, and back.
      event.preventDefault();
      grid.current?.parentElement?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    }
  };
  const said = at.rows && at.columns ? sized(at.rows, at.columns) : label;
  return (
    <span className="ne-split">
      <button ref={button} type="button" data-wide="" aria-label={label} title={label} aria-haspopup="dialog" aria-expanded={open} disabled={!enabled}
        onMouseDown={(event) => event.preventDefault()} onClick={() => { setAt({ rows: 1, columns: 1 }); setOpen(!open); }}>
        {icon}<span>{label}</span>{ICONS.caret}
      </button>
      {open && button.current && (
        <Floating anchor={button.current} className="ne-menu ne-grid-menu" role="dialog" aria-label={label} focus=".ne-grid" onClose={(back) => { setOpen(false); if (back) button.current?.focus(); }}>
          <output id={id} className="ne-grid-size" aria-live="polite">{said}</output>
          <div ref={grid} className="ne-grid" tabIndex={0} aria-label={label} aria-describedby={id} onKeyDown={onKey}
            style={{ gridTemplateColumns: `repeat(${columns}, 16px)` }} onMouseLeave={() => setAt({ rows: 0, columns: 0 })}>
            {Array.from({ length: rows * columns }, (_, index) => {
              const [row, column] = [Math.floor(index / columns) + 1, (index % columns) + 1];
              return (
                <span key={index} aria-hidden="true" data-on={row <= at.rows && column <= at.columns ? '' : undefined}
                  onMouseEnter={() => setAt({ rows: row, columns: column })} onMouseDown={(event) => event.preventDefault()} onClick={() => done(() => insert(row, column))} />
              );
            })}
          </div>
          <button type="button" role="menuitem" onMouseDown={(event) => event.preventDefault()} onClick={() => done(more.run)}
            onKeyDown={(event) => { if (event.key === 'Tab') { event.preventDefault(); grid.current?.focus(); } }}>{more.label}</button>
        </Floating>
      )}
    </span>
  );
}
