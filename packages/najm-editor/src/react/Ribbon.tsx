import { useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import type { DocumentPage } from '../document/model';
import { isTextSelection } from '../document/selection';
import { Dock } from './Dock';
import { Gallery, ShapeIcon, shapeWords, type DrawAction } from './ShapeTools';
import type { Kind } from '../document/drawing';
import { FileButton, type FileMenu, type RibbonAction } from './FileMenu';
import type { HostTabKey } from './extensions';
import { ICONS } from './icons';
import { pictureTools, tableTools, ToolControl, viewTools, writingTools, type HomeSetup, type ToolItem, type ViewSetup } from './items';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';
import type { EditorCommands } from './Toolbar';

/** A group of the ribbon: two rows of tools over its name. `fold`: put away in a menu of its own when there is no room, the first at 1. */
export type RibbonGroup = { key: string; label: string; rows: readonly [readonly (ToolItem | null | false)[], readonly (ToolItem | null | false)[]]; fold?: number;
  /** Two tools to a column, one over the other, the columns one under the other in both rows. */
  columns?: true };
type Tab = { key: string; label: string; contextual?: boolean; groups: RibbonGroup[] };
/** The host's blocks' tools: for each regular tab, and those of the block selected. */
export interface OwnTools { tabs: (tab: 'home' | 'insert' | 'layout' | 'review' | HostTabKey) => RibbonGroup[]; selected: { type: string; label: string; items: ToolItem[]; groups: RibbonGroup[]; /** The host's tab they are on, rather than one of their own. */ tab?: HostTabKey } | null }
/** A tab of the host's own, always there, after the editor's: for the tools of its blocks that name it. Not shown while it has none. */
export interface HostTab { id: string; label: string }
export interface RibbonHandle { fold: () => void; focusTab: () => void }
/**
 * What the host puts on the line of the tabs, so that one line holds them all:
 * before the tabs (back, a file menu), in the middle (the document's name) and
 * after them (how it is saved, print). They keep their own keys and focus.
 */
export interface RibbonSlots {
  start?: ReactNode; title?: ReactNode; end?: ReactNode; below?: ReactNode;
  /** The File menu, first on the line of the tabs: the host's actions, its recent documents and templates when it has some. */
  file?: FileMenu;
  /** The host's checks of the document, in the Review tab. */
  checks?: readonly RibbonAction[];
  /** The host's own tabs, after the editor's, in this order. */
  tabs?: readonly HostTab[];
}

/** Narrower than this, the tools are at the foot of the editor, over the keyboard (`Dock`). */
const COMPACT_PX = 600;
const wide = (item: ToolItem): ToolItem => (item.kind === 'button' ? { ...item, wide: true } : item);
export const halves = (items: readonly ToolItem[]): RibbonGroup['rows'] => [items.slice(0, Math.ceil(items.length / 2)), items.slice(Math.ceil(items.length / 2))];
/** A host's tools in the groups they name, in the order these are first named, two to a column; those that name none in the extension's own. */
export function ownGroups(key: string, label: string, tools: readonly { group?: string; item: ToolItem }[]): RibbonGroup[] {
  const named = new Map<string | undefined, ToolItem[]>();
  for (const { group, item } of tools) named.set(group, [...(named.get(group) ?? []), item]);
  return Array.from(named, ([group, items]): RibbonGroup => (group === undefined ? { key, label, rows: halves(items) }
    : { key: `${key}:${group}`, label: group, columns: true, rows: [items.filter((_, index) => index % 2 === 0), items.filter((_, index) => index % 2 === 1)] }));
}
/** With no room for them all, the last of these is put away first; the first, and one of a single tool, never. */
export function foldLastFirst(groups: readonly RibbonGroup[]): RibbonGroup[] {
  const folds = (group: RibbonGroup, index: number) => index > 0 && present([...group.rows[0], ...group.rows[1]]).length > 1;
  let fold = groups.filter(folds).length;
  return groups.map((group, index) => (folds(group, index) ? { ...group, fold: fold-- } : group));
}
/** A host's action as a tool of the ribbon. */
const actionItem = ({ label, run, enabled, icon, keys }: RibbonAction): ToolItem => ({ kind: 'button', label, run, enabled, icon, keys, wide: true });
const present = (items: readonly (ToolItem | null | false)[]) => items.filter((item): item is ToolItem => Boolean(item));
const FOCUSABLE = 'button:enabled, select:enabled';

/**
 * The ribbon's width, and how many of its groups must be put away for its
 * panel to fit: 0 with all shown, one more each time it is still too wide, up
 * to `steps`. Measured before it is painted, when its room or what it holds
 * (`key`) change; never while a tool is used, so that nothing moves under the pointer.
 */
function useFit(key: string, steps: number) {
  const [element, ref] = useState<HTMLElement | null>(null);
  const [width, setWidth] = useState(0);
  const [fit, setFit] = useState({ for: '', level: 0 });
  useLayoutEffect(() => {
    if (!element || typeof ResizeObserver === 'undefined') return;
    // The editor's width: on a phone the ribbon's own box gives way (`display: contents`) and has none.
    const room = element.parentElement ?? element;
    const update = () => setWidth(room.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(room);
    return () => observer.disconnect();
  }, [element]);
  const now = `${key}|${width}`;
  const level = fit.for === now ? fit.level : 0;
  useLayoutEffect(() => {
    const panel = element?.querySelector<HTMLElement>(':scope > .ne-panel:not([data-compact])');
    if (panel && width && level < steps && panel.scrollWidth > panel.clientWidth + 1) setFit({ for: now, level: level + 1 });
  }, [element, width, now, level, steps]);
  return { ref, level, width };
}

/**
 * Whether a press in a group put away used a tool: not when it only opened, or
 * closed, the menu, list or grid of one (its arrow, a font's list), which is
 * still to be chosen from.
 */
const usedTool = (target: Element) => {
  if (target.closest('[role=option]')) return true;
  const pressed = target.closest('button');
  // A number's steps are pressed several times.
  return Boolean(pressed && !pressed.hasAttribute('aria-haspopup') && !pressed.closest('.ne-combo, .ne-number'));
};

/** A group put away: a button, and its two rows under it until a tool is used, Escape, or a press elsewhere. */
function FoldedGroup({ group, rows }: { group: RibbonGroup; rows: ReactNode }) {
  const button = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties | null>(null);
  const [keyed, setKeyed] = useState(false);
  // As wide as its tools: moved back into the window where it would go past its edge.
  useLayoutEffect(() => {
    const box = place && popup.current?.getBoundingClientRect();
    if (!box) return;
    const over = 'right' in place ? 4 - box.left : box.right + 4 - popup.current!.ownerDocument.documentElement.clientWidth;
    if (over <= 0.5) return;
    const side = 'right' in place ? 'right' : 'left';
    const moved = Math.max(4, Number(place[side]) - over);
    if (moved !== place[side]) setPlace({ ...place, [side]: moved });
  }, [place]);
  useEffect(() => { if (place && keyed) popup.current?.querySelector<HTMLElement>(FOCUSABLE)?.focus(); }, [place, keyed]);
  useEffect(() => {
    if (!place) return;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node && (popup.current?.contains(event.target) || button.current?.contains(event.target)))) setPlace(null); };
    // Escape closes it wherever the focus is: in it, the focus goes back to its button.
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      // A menu or list opened from one of its tools closes first, on its own.
      if (event.target instanceof Element && event.target.closest('.ne-popup') !== popup.current && popup.current?.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      if (popup.current?.contains(event.target as Node)) button.current?.focus();
      setPlace(null);
    };
    const doc = button.current?.ownerDocument;
    doc?.addEventListener('pointerdown', away, true);
    doc?.addEventListener('keydown', escape, true);
    return () => { doc?.removeEventListener('pointerdown', away, true); doc?.removeEventListener('keydown', escape, true); };
  }, [place]);
  const open = (byKeys: boolean) => {
    setKeyed(byKeys);
    const box = button.current!.getBoundingClientRect();
    const rightToLeft = getComputedStyle(button.current!).direction === 'rtl';
    const view = button.current!.ownerDocument.documentElement.clientWidth;
    setPlace(rightToLeft ? { top: box.bottom + 2, right: Math.max(4, view - box.right) } : { top: box.bottom + 2, left: Math.max(4, box.left) });
  };
  return (
    <div className="ne-group" data-folded="">
      <button ref={button} type="button" aria-haspopup="true" aria-expanded={Boolean(place)} onMouseDown={(event) => event.preventDefault()} onClick={(event) => (place ? setPlace(null) : open(event.detail === 0))}>
        <span>{group.label}</span>{ICONS.down}
      </button>
      {place && (
        <div ref={popup} className="ne-popup ne-toolbar" role="group" aria-label={group.label} style={place}
          onClick={(event) => { if (event.target instanceof Element && usedTool(event.target)) setPlace(null); }}>
          {rows}
        </div>
      )}
    </div>
  );
}

/**
 * The editor's ribbon, as a word processor's: tabs over two rows of tools in
 * named groups. What is selected (a table, a picture, a block of the host's)
 * brings a tab of its own, gone with it. Folded, only the tabs are left, and
 * one opens its tools over the page for a moment. On a narrow screen it is
 * one row of tools, taken sideways.
 */
export function Ribbon({ state, commands, messages: m, page, find, print, own, home, viewing, folded: startFolded = false, handle, start, title, end, below, file, checks = [], tabs: hostTabs = [], draw, editShape, recent }: {
  draw: DrawAction; editShape?: () => void; recent: Kind[];
  state: EditorState; commands: EditorCommands; messages: EditorMessages; page: DocumentPage; find: boolean; print: boolean; own: OwnTools; home?: HomeSetup;
  /** How the document is seen: the View tab. None: no View tab. */
  viewing?: ViewSetup;
  folded?: boolean; handle?: Ref<RibbonHandle>;
} & RibbonSlots) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const t = writingTools(state, commands, m, page, home);
  const table = tableTools(state, commands, m);
  const picture = pictureTools(state, commands, m);
  const w = shapeWords(home?.locale ?? 'en');
  const illustrations: RibbonGroup = { key: 'illustrations', label: w.group, rows: [[
    { kind: 'button', label: m.insertPicture, caption: w.images, wide: true, enabled: Boolean(state.selection), icon: <ShapeIcon name="images"/>, run: () => commands.open('picture') },
    { kind: 'gallery', label: w.shapes, node: <Gallery words={w} enabled={!state.hosted} draw={draw} recent={recent}/> },
    { kind: 'button', label: w.box, wide: true, enabled: !state.hosted, icon: <ShapeIcon name="box"/>, run: () => draw('box', false, false) },
  ], []] };
  const writing = !state.readOnly;
  const history: RibbonGroup = { key: 'history', label: m.history, rows: [[t.undo], [t.redo]] };
  const v = viewing ? viewTools(viewing, m) : null;
  const regular: Tab[] = [
    {
      // Put away for want of room: Editing and the Clipboard first, then Styles and the host's, the Paragraph last; the Font never.
      key: 'home', label: m.home, groups: [
        history,
        { key: 'clipboard', label: m.clipboard, fold: 2, rows: [[t.paste, t.cut], [t.painter, t.copy]] },
        { key: 'font', label: m.font, rows: [[t.fontName, t.fontSize, t.grow, t.shrink, t.clear], [t.bold, t.italic, t.underline, t.strike, t.subscript, t.superscript, t.highlight, t.color]] },
        { key: 'paragraph', label: m.paragraph, fold: 5, rows: [[t.bullets, t.numbers, t.outdent, t.indent, t.leftToRight, t.rightToLeft, t.frame, t.frameShade, v?.marks ?? null], [t.alignLeft, t.alignCenter, t.alignRight, t.justify, t.spacing]] },
        { key: 'styles', label: m.styles, fold: 3, rows: [[t.styles], []] },
        ...own.tabs('home').map((group) => ({ ...group, fold: group.fold ?? 4 })),
        { key: 'editing', label: m.editing, fold: 1, rows: [[find && wide(t.find)], [find && writing && wide(t.replace)]] },
      ],
    },
    { key: 'insert', label: m.insertTab, groups: [history, { key: 'insert', label: m.insert, rows: [[t.insertTable], [wide(t.pageBreak)]] }, illustrations, ...own.tabs('insert')] },
    {
      // The sheet, said exactly, the dialog for any other; what runs on every page; printing.
      key: 'layout', label: m.layout, groups: [
        history,
        { key: 'page', label: m.page, rows: [[t.margins, t.orientation, t.sheetSize], [wide(t.pageSetup), wide(t.pageBreak)]] },
        { key: 'paragraph', label: m.paragraph, fold: 3, rows: [[wide(t.paragraphSpacing)], [t.spacing]] },
        { key: 'headerFooter', label: m.headerFooterGroup, fold: 2, rows: [[wide(t.headerFooter)], [t.pageNumbers]] },
        ...(print ? [{ key: 'print', label: m.print, fold: 1, rows: [[wide(t.printPreview)], []] } satisfies RibbonGroup] : []),
        ...own.tabs('layout'),
      ],
    },
    {
      // Looking over the document: its words found and replaced, the host's checks, the keys.
      key: 'review', label: m.review, groups: [
        history,
        ...(find ? [{ key: 'find', label: m.editing, rows: [[wide(t.find)], [writing && wide(t.replace)]] } satisfies RibbonGroup] : []),
        ...(checks.length ? [{ key: 'checks', label: m.checks, rows: halves(checks.map(actionItem)) } satisfies RibbonGroup] : []),
        ...own.tabs('review'),
        { key: 'help', label: m.help, rows: [[wide(t.keysHelp)], []] },
      ],
    },
  ];
  const context: Tab | null = picture ? {
    key: editShape ? 'drawing' : 'picture', label: editShape ? w.format : m.picture, contextual: true, groups: [
      history,
      // Its size, its crop, how the words go round it and where it stands, together; taking it away, apart.
      { key: 'size', label: m.size, rows: [[picture.smaller, picture.width, picture.larger], [editShape ? { kind: 'button', label: w.edit, icon: <ShapeIcon name="shapes"/>, wide: true, run: editShape } : picture.crop && wide(picture.crop)]] },
      { key: 'position', label: m.position, rows: [[picture.left, picture.center, picture.right], [picture.below, picture.wrap, picture.over, picture.foot, picture.border]] },
      { key: 'arrange', label: m.arrange, fold: 1, rows: [[picture.moveUp], [picture.moveDown]] },
      { key: 'remove', label: m.remove, fold: 2, rows: [[wide(editShape && picture.remove.kind === 'button' ? { ...picture.remove, label: m.remove } : picture.remove)], []] },
    ],
  } : table ? {
    key: 'table', label: m.table, contextual: true, groups: [
      history,
      // What is added first, what is taken away last, apart from it.
      { key: 'rows', label: m.rowsColumns, rows: [[table.rowAbove, table.rowBelow], [table.columnBefore, table.columnAfter]] },
      { key: 'merge', label: m.merge, fold: 2, rows: [[table.merge], [table.split]] },
      { key: 'size', label: m.size, rows: [[table.narrower, table.wider, table.evenColumns], [table.shorter, table.taller, table.autoHeight]] },
      { key: 'look', label: m.look, fold: 1, rows: [[table.header, table.shading], [table.borders]] },
      { key: 'arrange', label: m.arrange, fold: 4, rows: [[wide(table.insertPicture)], [table.moveUp, table.moveDown]] },
      { key: 'remove', label: m.remove, fold: 3, rows: [[table.deleteRow, table.deleteColumn], [table.deleteTable]] },
    ],
  } : own.selected?.items.length && !own.selected.tab ? {
    key: `own:${own.selected.type}`, label: own.selected.label, contextual: true,
    groups: [history, ...foldLastFirst(own.selected.groups)],
  } : null;
  if (v) {
    regular.push({
      // How it is seen: nothing in it changes the document.
      key: 'view', label: m.view, groups: [
        { key: 'views', label: m.views, rows: [[wide(v.pages)], [wide(v.flow)]] },
        { key: 'zoom', label: m.zoom, rows: [[v.zoomOut, v.zoomIn, wide(v.actual)], [wide(v.pageWidth), wide(v.onePage)]] },
        { key: 'show', label: m.showGroup, fold: 1, rows: [[wide(v.ruler), wide(v.marks)], [v.outline && wide(v.outline)]] },
        { key: 'focus', label: m.focusMode, fold: 2, rows: [[wide(v.focus)], []] },
      ],
    });
  }
  for (const { id: name, label } of hostTabs) {
    const groups = own.tabs(`host:${name}`);
    if (groups.length) regular.push({ key: `host:${name}`, label, groups: [history, ...foldLastFirst(groups)] });
  }
  const tabs = context ? [...regular, context] : regular;

  // A new kind of thing selected opens its tab; the same kind again leaves the tab where it is.
  // Words in a cell are still words: the table's tab is offered, Home stays, as in Word.
  const [chosen, setChosen] = useState('home');
  const [seen, setSeen] = useState<string | null>(null);
  // A block whose tools are on a tab of the host's opens that one.
  const offered = context?.key ?? (own.selected?.items.length ? own.selected.tab : undefined);
  const kind = offered && !isTextSelection(state.selection) ? offered : null;
  // The tab to go back to from one of the host's that a selection opened: none once a person chose a tab.
  const [before, setBefore] = useState<string | null>(null);
  const goBack = () => { if (before !== null) { setChosen(before); setBefore(null); } };
  // Typing in a block of the host's: its words are formatted in Home, its own tab still offered.
  const [typing, setTyping] = useState(false);
  if (typing !== Boolean(state.hosted)) { setTyping(Boolean(state.hosted)); if (state.hosted && chosen === context?.key) setChosen('home'); else if (state.hosted) goBack(); }
  else if (seen !== kind) {
    setSeen(kind);
    if (kind) {
      if (kind !== chosen) setBefore(context ? null : regular.some((item) => item.key === chosen) ? chosen : 'home');
      setChosen(kind);
    } else if (before !== null) goBack();
    else if (!tabs.some((tab) => tab.key === chosen)) setChosen('home');
  } else if (!tabs.some((tab) => tab.key === chosen)) setChosen('home');
  const tab = tabs.find((item) => item.key === chosen) ?? regular[0];

  const [folded, setFolded] = useState(startFolded);
  const [peek, setPeek] = useState(false);
  // The block selected may have other tools than the last one, on the same tab.
  const held = tab.contextual || tab.key.startsWith('host:') ? tab.groups.map((group) => `${group.key}:${present([...group.rows[0], ...group.rows[1]]).map((item) => item.label).join()}`).join() : '';
  const fits = useFit(`${tab.key}|${m.home}|${folded}|${peek}|${held}`, Math.max(0, ...tab.groups.map((group) => group.fold ?? 0)));
  const { ref: measure } = fits;
  const setRoot = useCallback((element: HTMLDivElement | null) => { root.current = element; measure(element); }, [measure]);
  const compact = fits.width > 0 && fits.width < COMPACT_PX;
  // With no room for every tab, the one chosen is in sight: a block's own comes last.
  useLayoutEffect(() => {
    const list = strip.current?.querySelector<HTMLElement>('[role=tablist]');
    const own = list?.querySelector('[aria-selected=true]')?.getBoundingClientRect();
    if (!list || !own || list.scrollWidth <= list.clientWidth) return;
    const room = list.getBoundingClientRect();
    if (own.right > room.right) list.scrollLeft += own.right - room.right;
    else if (own.left < room.left) list.scrollLeft -= room.left - own.left;
  }, [tab.key, fits.width, compact]);
  const shown = compact || !folded || peek;
  useImperativeHandle(handle, () => ({
    fold: () => { setFolded((now) => !now); setPeek(false); },
    focusTab: () => (root.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true]') ?? dockRef.current?.querySelector<HTMLElement>('.ne-tab-list'))?.focus(),
  }), []);
  useEffect(() => {
    if (!peek) return;
    const away = (event: PointerEvent) => { if (!(event.target instanceof Node && root.current?.contains(event.target))) setPeek(false); };
    const doc = root.current?.ownerDocument;
    doc?.addEventListener('pointerdown', away, true);
    return () => doc?.removeEventListener('pointerdown', away, true);
  }, [peek]);

  const pick = (key: string) => { setChosen(key); setBefore(null); };
  const choose = (key: string) => { pick(key); if (folded) setPeek(key !== tab.key || !peek); };
  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.indexOf(tab);
    const forward = getComputedStyle(event.currentTarget).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : event.key === forward ? (index + 1) % tabs.length : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? (index - 1 + tabs.length) % tabs.length : null;
    if (event.key === 'ArrowDown' && shown) {
      event.preventDefault();
      root.current?.querySelector<HTMLElement>(`.ne-panel :is(${FOCUSABLE})`)?.focus();
      return;
    }
    if (next === null) return;
    event.preventDefault();
    pick(tabs[next].key);
    strip.current?.querySelector<HTMLElement>(`[data-tab="${tabs[next].key}"]`)?.focus();
  };
  // Along the tools of the panel by the arrows, as along the tabs.
  const onPanelKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' || event.target instanceof HTMLSelectElement || event.altKey || event.ctrlKey || event.metaKey) return;
    const all = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((item) => !item.closest('.ne-popup'));
    const at = all.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    const forward = (event.key === 'ArrowRight') === (getComputedStyle(event.currentTarget).direction !== 'rtl');
    event.preventDefault();
    all[(at + (forward ? 1 : -1) + all.length) % all.length]?.focus();
  };

  const row = (items: RibbonGroup['rows'][number]) => present(items).map((item, index) => <ToolControl key={index} item={item} />);
  // A group of one thing as tall as both rows, as the styles' tiles: drawn across them.
  const rows = (group: RibbonGroup) => group.key === 'illustrations' ? <div className="ne-illustrations">{row(group.rows[0])}</div> : (!present(group.rows[1]).length && present(group.rows[0]).length === 1 && present(group.rows[0])[0].kind === 'tiles'
    ? <div className="ne-rows ne-span">{row(group.rows[0])}</div>
    : <div className={group.columns ? 'ne-rows ne-columns' : 'ne-rows'}><div>{row(group.rows[0])}</div><div>{row(group.rows[1])}</div></div>);
  // On a phone a table's size is typed: no pointer moves over a grid.
  const forPhone = (each: Tab): Tab => ({ ...each, groups: each.groups.map((group) => ({ ...group, rows: [group.rows[0].map(phoneTool), group.rows[1].map(phoneTool)] })) });
  const phoneTool = (item: ToolItem | null | false) => (item && item.kind === 'grid' ? wide(t.tableDialog) : item);
  const docked = compact ? (
    <Dock id={id} tabs={tabs.map(forPhone)} tab={forPhone(tab)} choose={pick} t={t} m={m} state={state} insert={forPhone(regular.find((item) => item.key === 'insert')!)} />
  ) : null;
  const panel = compact ? null : (
    <div className="ne-toolbar ne-panel" role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-${tab.key}`} data-peek={folded ? '' : undefined} onKeyDown={onPanelKey}>
      {tab.groups.map((group) => (group.fold && fits.level >= group.fold ? <FoldedGroup key={group.key} group={group} rows={rows(group)} /> : (
        <div key={group.key} className="ne-group" role="group" aria-label={group.label}>
          {rows(group)}
          <span className="ne-group-name" aria-hidden="true">{group.label}</span>
        </div>
      )))}
    </div>
  );

  return (
    <div ref={setRoot} className="ne-ribbon" data-compact={compact ? '' : undefined}>
      <div ref={strip} className="ne-strip">
        {start !== undefined && <div className="ne-own ne-start">{start}</div>}
        {file && <FileButton menu={file} m={m} print={print ? () => { void commands.print({ preview: true }); } : null} compact={compact} />}
        {compact && title !== undefined && <div className="ne-own ne-title">{title}</div>}
        {compact && end !== undefined && <div className="ne-own ne-end">{end}</div>}
        {compact ? null : (
          <>
            <div role="tablist" aria-label={m.ribbon} onKeyDown={onTabKey}>
              {tabs.map((item) => (
                <button key={item.key} type="button" role="tab" id={`${id}-${item.key}`} data-tab={item.key} data-contextual={item.contextual ? '' : undefined}
                  aria-selected={item === tab} aria-controls={shown ? `${id}-panel` : undefined} tabIndex={item === tab ? 0 : -1}
                  onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item.key)} onDoubleClick={() => { setFolded(!folded); setPeek(false); }}>
                  {item.label}
                </button>
              ))}
            </div>
            {title !== undefined && <div className="ne-own ne-title">{title}</div>}
            {end !== undefined && <div className="ne-own ne-end">{end}</div>}
            <button type="button" className="ne-fold" title={folded ? m.unfold : m.fold} aria-label={folded ? m.unfold : m.fold} aria-pressed={!folded}
              onMouseDown={(event) => event.preventDefault()} onClick={() => { setFolded(!folded); setPeek(false); }}>
              {folded ? ICONS.unfold : ICONS.fold}
            </button>
          </>
        )}
      </div>
      {below !== undefined && <div className="ne-own ne-below">{below}</div>}
      {shown && panel}
      {/* At the foot of the editor, by the style: last in its column, over the keyboard. */}
      {docked && <div ref={dockRef} className="ne-docked">{docked}</div>}
    </div>
  );
}
