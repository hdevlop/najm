import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Floating } from './controls';
import { ICONS } from './icons';
import type { EditorMessages } from './messages';

/** An action of the host's: in the File menu, or a check in the Review tab. `detail`: said under its name. */
export interface RibbonAction { key: string; label: string; run: () => void; enabled?: boolean; icon?: ReactNode; keys?: string; detail?: string }
/**
 * The File menu: the host's own actions (new, open, save, a copy for Word…),
 * then the editor's Print; its recent documents and its templates only when it
 * gives some. The host opens files, saves them and names them: the editor only
 * lists what it is given.
 */
export interface FileMenu {
  /** The button's name. None: « File » in the editor's language. */
  label?: string;
  actions: readonly (RibbonAction | null | false)[];
  recent?: readonly RibbonAction[];
  templates?: readonly RibbonAction[];
  /** False: no Print at its foot, as when the host has its own. */
  print?: boolean;
}

export function FileButton({ menu, m, print, compact }: { menu: FileMenu; m: EditorMessages; print: (() => void) | null; compact: boolean }) {
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ keys: boolean } | null>(null);
  const label = menu.label ?? m.file;
  const actions = menu.actions.filter((action): action is RibbonAction => Boolean(action));
  const printing: RibbonAction | null = print && menu.print !== false && !actions.some((action) => action.key === 'print')
    ? { key: 'print', label: m.print, run: print, keys: 'Ctrl+P', icon: ICONS.print } : null;
  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role=menuitem]:enabled'));
    const at = all.indexOf(event.target as HTMLElement);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length;
    all[next]?.focus();
  };
  const item = (action: RibbonAction) => (
    <button key={action.key} type="button" role="menuitem" data-key={action.key} disabled={action.enabled === false} aria-keyshortcuts={action.keys}
      onMouseDown={(event) => event.preventDefault()} onClick={() => { setOpen(null); action.run(); }}>
      {action.icon}<span><span>{action.label}</span>{action.detail && <small>{action.detail}</small>}</span>{action.keys && <kbd dir="ltr">{action.keys}</kbd>}
    </button>
  );
  const section = (name: string, items: readonly RibbonAction[] | undefined) => (items?.length ? (
    <div role="group" aria-label={name}><p aria-hidden="true">{name}</p>{items.map(item)}</div>
  ) : null);
  return (
    <div className="ne-own ne-file">
      <button ref={button} type="button" aria-haspopup="menu" aria-expanded={Boolean(open)} aria-label={compact ? label : undefined} title={label}
        onMouseDown={(event) => event.preventDefault()} onClick={(event) => setOpen(open ? null : { keys: event.detail === 0 })}>
        {compact ? ICONS.menu : label}
      </button>
      {open && button.current && (
        <Floating anchor={button.current} className="ne-menu ne-file-menu" role="menu" aria-label={label} focus={open.keys ? '[role=menuitem]:enabled' : undefined} onClose={(back) => { setOpen(null); if (back) button.current?.focus(); }}>
          <div ref={list} onKeyDown={onKey}>
            <div role="group" aria-label={label}>{actions.map(item)}{printing && item(printing)}</div>
            {section(m.recent, menu.recent)}
            {section(m.templates, menu.templates)}
          </div>
        </Floating>
      )}
    </div>
  );
}
