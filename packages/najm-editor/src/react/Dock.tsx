import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { isTextSelection } from '../document/selection';
import { ICONS } from './icons';
import { ToolControl, type ToolItem, type writingTools } from './items';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';

type Item = ToolItem | null | false;
type Group = { key: string; label: string; rows: readonly [readonly Item[], readonly Item[]]; columns?: true };
export type DockTab = { key: string; label: string; groups: readonly Group[] };
type Sheet = { kind: 'more'; section: 'text' | 'paragraph' | 'page' } | { kind: 'insert' };

const present = (items: readonly Item[]) => items.filter((item): item is ToolItem => Boolean(item));
/** A group's tools in their order: down each column where it has some, else along its rows. */
const inOrder = ({ rows: [upper, lower], columns }: Group) => present(columns ? upper.flatMap((item, index) => [item, lower[index] ?? null]) : [...upper, ...lower]);
/** In the sheet, where nothing shows a tooltip, a host's tool is written by its whole name. */
const named = (item: ToolItem): ToolItem => (item.kind === 'button' ? { ...item, wide: true, caption: undefined } : item);
/** A finger's width: what each tool of the bar takes, with its gap. */
const TOUCH = 48;

/** One of several, its own shown: alignment, or a list. */
function Choice({ label, items, shown }: { label: string; items: readonly ToolItem[]; shown: ToolItem }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node && box.current?.contains(event.target))) setOpen(false); };
    const doc = box.current?.ownerDocument;
    doc?.addEventListener('pointerdown', away, true);
    return () => doc?.removeEventListener('pointerdown', away, true);
  }, [open]);
  const icon = shown.kind === 'button' ? shown.icon : null;
  return (
    <span ref={box} className="ne-choice">
      <button type="button" aria-label={label} title={label} aria-haspopup="true" aria-expanded={open} onMouseDown={(event) => event.preventDefault()} onClick={() => setOpen(!open)}>
        {icon}{ICONS.caret}
      </button>
      {open && (
        <span className="ne-choices" role="group" aria-label={label} onClick={(event) => { if (event.target instanceof Element && event.target.closest('button')) setOpen(false); }}>
          {items.map((item, index) => <ToolControl key={index} item={item} />)}
        </span>
      )}
    </span>
  );
}

/**
 * The tools on a phone: at the foot of the editor, over the keyboard. A list
 * of the tabs, undo, redo and Insert over a row of what is used most, and
 * More for the rest in a sheet: Text, Paragraph and Page for Home, each saying
 * what it changes, beginning with the words.
 */
export function Dock({ id, tabs, tab, choose, t, m, state, insert }: {
  id: string; tabs: readonly DockTab[]; tab: DockTab; choose: (key: string) => void;
  t: ReturnType<typeof writingTools>; m: EditorMessages; state: EditorState; insert: DockTab | undefined;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const tools = useRef<HTMLDivElement>(null);
  // How many of the first tools went to More, for this width and tab: measured before it is painted.
  const [dropped, setDropped] = useState({ for: '', count: 0 });
  useLayoutEffect(() => {
    const element = root.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // Another tab, another sheet: what was open was for the last one.
  useEffect(() => { setSheet(null); }, [tab.key]);
  useEffect(() => {
    if (!sheet) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setSheet(null);
    };
    const doc = root.current?.ownerDocument;
    doc?.addEventListener('keydown', escape, true);
    return () => doc?.removeEventListener('keydown', escape, true);
  }, [sheet]);

  const home = tab.key === 'home';
  // The size as a list the phone shows its own way: no keyboard over the page for it.
  const sizes = t.fontSize;
  // Shown in the reader's way (« 11,5 »), given as a number (« 11.5 »).
  const raw = sizes.kind === 'combo' && sizes.value ? sizes.parse(sizes.value) ?? '' : '';
  const size: ToolItem | null = sizes.kind === 'combo' ? {
    kind: 'select', label: sizes.label, enabled: sizes.enabled, value: raw,
    options: [...(!sizes.options.some((option) => option.value === raw) ? [{ value: raw, label: sizes.value || '—' }] : []), ...sizes.options.map(({ value, label }) => ({ value, label }))],
    onChange: (value) => { if (value) { sizes.commit(value); sizes.back(); } },
  } : null;
  const pressed = (items: readonly ToolItem[]) => items.find((item) => item.kind === 'button' && item.pressed) ?? items[0];
  const aligns = [t.alignLeft, t.alignCenter, t.alignRight, t.justify];
  const lists = [t.bullets, t.numbers];
  // Each takes a finger's width at least; what has no room goes to More, the least used first.
  // Measured again when a host's block has other tools than the last one, on the same tab.
  const own = home ? [] : tab.groups.filter((group) => group.key !== 'history').flatMap(inOrder);
  const fitting = `${width}|${tab.key}|${own.map((item) => item.label).join()}`;
  const less = dropped.for === fitting ? dropped.count : 0;
  // A host's own may be wide, its words or a number in it: fewer then.
  const least = home ? 3 : 1;
  const room = Math.max(least, Math.floor((width - 16) / TOUCH) - 1 - less);
  useLayoutEffect(() => {
    const row = tools.current;
    // The row may fit while a word in one of its buttons does not: that one goes to More too.
    const cut = row && Array.from(row.querySelectorAll('button'), (button) => button.scrollWidth > button.clientWidth + 1).some(Boolean);
    if (row && width && room > least && (row.scrollWidth > row.clientWidth + 1 || cut)) setDropped({ for: fitting, count: less + 1 });
  });
  const first: ReactNode[] = home
    ? [
      <ToolControl key="bold" item={t.bold} />, <ToolControl key="italic" item={t.italic} />, <ToolControl key="underline" item={t.underline} />,
      size && <ToolControl key="size" item={size} />,
      <Choice key="align" label={m.alignment} items={aligns} shown={pressed(aligns)} />,
      <Choice key="lists" label={m.lists} items={lists} shown={pressed(lists)} />,
    ].filter(Boolean).slice(0, room)
    : own.slice(0, room).map((item, index) => <ToolControl key={index} item={item} />);

  const words = state.hosted ? !state.hosted.ranged : isTextSelection(state.selection) && state.selection.start === state.selection.end;
  const section = (key: 'text' | 'paragraph' | 'page', label: string) => (
    <button key={key} type="button" role="tab" aria-selected={sheet?.kind === 'more' && sheet.section === key} onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet({ kind: 'more', section: key })}>{label}</button>
  );
  const lines = (rows: readonly (readonly Item[])[]) => rows.map((row, index) => (present(row).length ? <div key={index} className="ne-line">{present(row).map((item, at) => <ToolControl key={at} item={item} />)}</div> : null));
  // Under a heading each, unless one alone, named already by the sheet.
  const groups = (of: DockTab) => of.groups.filter((group) => group.key !== 'history').map((group, _, all) => (
    <section key={group.key} aria-label={group.label}>{all.length > 1 && <h3>{group.label}</h3>}{lines(group.columns ? [inOrder(group).map(named)] : group.rows)}</section>
  ));
  let body: ReactNode = null;
  let scope: string | null = null;
  if (sheet?.kind === 'insert' && insert) body = groups(insert);
  else if (sheet?.kind === 'more' && !home) body = groups(tab);
  else if (sheet?.kind === 'more') {
    if (sheet.section === 'text') {
      scope = state.text ? (words ? m.atCaret : m.selectedText) : m.needsText;
      body = lines([[t.fontName, t.fontSize], [t.bold, t.italic, t.underline, t.strike, t.subscript, t.superscript], [t.grow, t.shrink, t.clear], [t.highlight, t.color, t.painter], [t.styles], [t.paste, t.cut, t.copy], [t.find, t.replace]]);
    } else if (sheet.section === 'paragraph') {
      scope = state.text && !state.hosted ? (words ? m.thisParagraph : m.selectedParagraphs) : m.needsText;
      body = lines([[t.bullets, t.numbers, t.outdent, t.indent], [t.leftToRight, t.rightToLeft], aligns, [t.spacing, t.paragraphSpacing], [t.frame, t.frameShade]]);
    } else {
      scope = m.wholeDocument;
      body = lines([[t.pageSetup], [t.portrait, t.landscape], [t.pageBreak]]);
    }
  }
  const title = sheet?.kind === 'insert' ? m.insert : home ? m.more : `${m.more} · ${tab.label}`;

  return (
    <div ref={root} className="ne-dock">
      {sheet && (
        <div className="ne-drawer ne-toolbar" role="dialog" aria-label={title}>
          <div className="ne-drawer-head">
            {sheet.kind === 'more' && home
              ? <div role="tablist" aria-label={m.more}>{section('text', m.textSection)}{section('paragraph', m.paragraphSection)}{section('page', m.pageSection)}</div>
              : <strong>{title}</strong>}
            <button type="button" className="ne-close" aria-label={m.close} title={m.close} onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet(null)}>{ICONS.close}</button>
          </div>
          {scope && <p className="ne-scope" data-whole={sheet.kind === 'more' && sheet.section === 'page' ? '' : undefined}>{scope}</p>}
          {/* What the View tab does is to be seen: the sheet goes once one of its tools is used. */}
          <div className="ne-drawer-body" onClick={({ target }) => {
            if (!(target instanceof Element)) return;
            const button = target.closest('button:enabled');
            if (button && (button.hasAttribute('data-kind') || (!button.hasAttribute('aria-haspopup') && button.querySelector('.ne-illustration')) || (tab.key === 'view' && sheet.kind === 'more'))) setSheet(null);
          }}>{body}</div>
        </div>
      )}
      <div className="ne-dock-head ne-toolbar">
        <select className="ne-tab-list" aria-label={m.ribbon} aria-controls={`${id}-panel`} value={tab.key} onChange={({ target }) => choose(target.value)}>
          {tabs.map((item) => <option key={item.key} value={item.key}>{item.label}</option>)}
        </select>
        <ToolControl item={t.undo} />
        <ToolControl item={t.redo} />
        {insert && tab.key !== 'insert' && (
          <button type="button" className="ne-insert" data-wide="" aria-expanded={sheet?.kind === 'insert'} onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet(sheet?.kind === 'insert' ? null : { kind: 'insert' })}>
            {ICONS.plus}<span>{m.insert}</span>
          </button>
        )}
      </div>
      <div ref={tools} className="ne-dock-tools ne-toolbar" role="tabpanel" id={`${id}-panel`} aria-label={tab.label}>
        {first}
        <button type="button" className="ne-more" aria-label={m.more} title={m.more} aria-expanded={sheet?.kind === 'more'}
          onMouseDown={(event) => event.preventDefault()} onClick={() => setSheet(sheet?.kind === 'more' ? null : { kind: 'more', section: 'text' })}>{ICONS.dots}</button>
      </div>
    </div>
  );
}
