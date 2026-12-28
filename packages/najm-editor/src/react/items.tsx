import type { CSSProperties, ReactNode } from 'react';
import { HIGHLIGHT_CSS, SIZE_SCALE } from '../clipboard/look';
import type { PictureChange, TableChange } from '../commands/objects';
import { languageOf } from '../document/direction';
import { isGapSelection, isTextSelection } from '../document/selection';
import { DEFAULT_MARGINS, HIGHLIGHTS, paragraphIndents, type EditorDocument, type DocumentPage, type LineSpacing, type PageMargins, type ParagraphLayout } from '../document/model';
import { SIZES, sameSize } from './PageDialog';
import { heldStyle, PT_STEPS, toggledOn, type ParagraphStyle, type Toggle } from '../text/edit';
import { ChoiceButton, ComboField, GridButton, MenuButton, NumberField, PaletteButton, type ChoiceProps, type ComboProps, type GridProps, type MenuProps, type NumberProps, type PaletteProps } from './controls';
import { ICONS } from './icons';
import { SHADES, TEXT_COLORS, type EditorMessages } from './messages';
import { fontFamily, type FontStacks } from './TextContent';
import type { EditorState } from './session';
import type { EditorCommands } from './Toolbar';

/** One control of a bar. `wide`: its name is shown beside its icon. */
export type ToolItem =
  | { kind: 'gallery'; label: string; node: ReactNode }
  /** `keys`: its shortcut, said beside its name; `why`: why it cannot be used now; `mirror`: its picture turned in right-to-left. */
  | { kind: 'button'; label: string; caption?: string; icon?: ReactNode; run: () => void; pressed?: boolean; enabled?: boolean; wide?: boolean; keys?: string; why?: string; mirror?: boolean }
  | ({ kind: 'combo' } & ComboProps)
  | ({ kind: 'palette' } & PaletteProps)
  | ({ kind: 'number' } & NumberProps)
  | ({ kind: 'menu' } & MenuProps)
  /** A table's size, chosen on a grid. */
  | ({ kind: 'grid' } & GridProps)
  /** The ways something can be, one checked, and a dialog for any other. */
  | ({ kind: 'choices' } & ChoiceProps)
  /** Styles of paragraph, each drawn as it looks: as tall as the two rows of a ribbon. */
  | { kind: 'tiles'; label: string; tiles: readonly { key: string; label: string; style?: CSSProperties; pressed: boolean; run: () => void }[]; enabled?: boolean }
  | { kind: 'select'; label: string; value: string; options: readonly { value: string; label: string; style?: CSSProperties }[]; onChange: (value: string) => void; enabled?: boolean }
  | { kind: 'output'; label: string; text: string };

/** A control as every bar draws it: pressed without taking the focus from the words it is for. */
export function ToolControl({ item }: { item: ToolItem }) {
  if (item.kind === 'gallery') return item.node;
  if (item.kind === 'output') return <output aria-label={item.label}>{item.text}</output>;
  if (item.kind === 'combo') return <ComboField {...item} />;
  if (item.kind === 'palette') return <PaletteButton {...item} />;
  if (item.kind === 'number') return <NumberField {...item} />;
  if (item.kind === 'menu') return <MenuButton {...item} />;
  if (item.kind === 'grid') return <GridButton {...item} />;
  if (item.kind === 'choices') return <ChoiceButton {...item} />;
  if (item.kind === 'tiles') {
    return (
      <span className="ne-tiles" role="group" aria-label={item.label}>
        {item.tiles.map((tile) => (
          <button key={tile.key} type="button" aria-pressed={tile.pressed} disabled={item.enabled === false} title={tile.label}
            onMouseDown={(event) => event.preventDefault()} onClick={tile.run}><span style={tile.style}>{tile.label}</span></button>
        ))}
      </span>
    );
  }
  if (item.kind === 'select') {
    // Open, it has the keyboard: what it was opened for stays selected, and has it again after.
    return (
      <select title={item.label} aria-label={item.label} disabled={item.enabled === false} value={item.value} onChange={({ target }) => item.onChange(target.value)}>
        {item.options.map((option) => <option key={option.value} value={option.value} style={option.style}>{option.label}</option>)}
      </select>
    );
  }
  const { label, icon, run, pressed, enabled = true, wide, keys, why, mirror } = item;
  const title = !enabled && why ? `${label}: ${why}` : keys ? `${label} (${keys})` : label;
  return (
    <button type="button" title={title} aria-label={label} aria-keyshortcuts={keys} aria-pressed={pressed} disabled={!enabled} data-wide={wide ? '' : undefined} data-mirror={mirror ? '' : undefined}
      onMouseDown={(event) => event.preventDefault()} onClick={run}>
      {icon}{(wide || !icon) && <span>{item.caption ?? label}</span>}
    </button>
  );
}

/** A style of paragraph the ribbon offers, under its name. `preview`: how its tile is drawn. */
/** A style of the gallery: its name, how its tile looks, and (`next`) the one Enter at the end of its paragraphs goes on in; none, Normal. */
export interface NamedStyle extends ParagraphStyle { label: string; preview?: CSSProperties }
/** What the Home tab knows beyond the selection: the document's own font and size, the fonts and styles offered. */
/** How the document is seen, and the ways to change it: the View tab's. */
export interface ViewSetup {
  paged: boolean; scale: number; zoom: number | 'width' | 'page' | undefined; ruler: boolean;
  /** Null: the navigation pane is not offered. */
  outline: boolean | null; focus: boolean; locale: string;
  /** Formatting marks shown: Word's « Show/Hide ¶ ». */
  marks: boolean; setMarks: (on: boolean) => void;
  setView: (view: 'pages' | 'flow') => void; setZoom: (zoom: number | 'width' | 'page') => void; zoomBy: (by: number) => void;
  setRuler: (on: boolean) => void; setOutline: (open: boolean) => void; setFocus: (on: boolean) => void;
}

/** Word's margins, in millimetres: Normal is the editor's own. */
const MARGIN_PRESETS: readonly { key: 'normal' | 'narrow' | 'moderate' | 'wide'; margins: PageMargins | undefined }[] = [
  { key: 'normal', margins: undefined },
  { key: 'narrow', margins: { top: 12.7, right: 12.7, bottom: 12.7, left: 12.7 } },
  { key: 'moderate', margins: { top: 25.4, right: 19.1, bottom: 25.4, left: 19.1 } },
  { key: 'wide', margins: { top: 25.4, right: 50.8, bottom: 25.4, left: 50.8 } },
];
const sameMargins = (a: PageMargins, b: PageMargins) => a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;

/** The View tab's tools. */
export function viewTools(v: ViewSetup, m: EditorMessages) {
  const button = (label: string, icon: ReactNode, run: () => void, pressed?: boolean, enabled = true): ToolItem => ({ kind: 'button', label, icon, run, pressed, enabled });
  return {
    pages: button(m.pagesView, ICONS.pagesView, () => v.setView('pages'), v.paged),
    flow: button(m.flowView, ICONS.flowView, () => v.setView('flow'), !v.paged),
    zoomOut: button(m.zoomOut, ICONS.zoomOut, () => v.zoomBy(-0.1), undefined, v.paged && v.scale > 0.25),
    zoomIn: button(m.zoomIn, ICONS.zoomIn, () => v.zoomBy(0.1), undefined, v.paged && v.scale < 3),
    actual: button(m.zoomActual, ICONS.actual, () => v.setZoom(1), v.paged && v.zoom === 1),
    pageWidth: button(m.pageWidth, ICONS.pageWidth, () => v.setZoom('width'), v.paged && (v.zoom === undefined || v.zoom === 'width')),
    onePage: button(m.onePage, ICONS.onePage, () => v.setZoom('page'), v.paged && v.zoom === 'page'),
    ruler: button(m.ruler, ICONS.ruler, () => v.setRuler(!v.ruler), v.ruler, v.paged),
    outline: v.outline === null ? null : button(m.navigation, ICONS.outline, () => v.setOutline(!v.outline), v.outline),
    focus: button(m.focusMode, ICONS.focus, () => v.setFocus(!v.focus), v.focus),
    marks: { ...button(m.formattingMarks, ICONS.marks, () => v.setMarks(!v.marks), v.marks), keys: 'Ctrl+Shift+8' },
  };
}

export interface HomeSetup {
  defaults?: EditorDocument['defaults'];
  /** The names of the fonts offered, and how each is drawn. */
  fonts: readonly string[];
  stacks?: FontStacks;
  styles: readonly NamedStyle[];
  locale: string;
  /** The format painter: on, and how to take it up. */
  painting: boolean;
  paint: (keep: boolean) => void;
  /** The words have the keyboard again, their selection as it was. */
  back: () => void;
  /** The most rows and columns a table may have. */
  limits?: { tableRows: number; tableColumns: number };
}
/** Offered when the host names none. */
export const DEFAULT_FONTS = ['Times New Roman', 'Arial', 'Calibri', 'Cambria', 'Georgia', 'Verdana', 'Courier New'] as const;
/** The font the words are drawn in where nothing says: the first of the editor's own. */
const DOCUMENT_FONT = 'Times New Roman';
const BASE_PT = 12;
const MOST_PT = 1638;
const half = (value: number) => Math.round(value * 2) / 2;
/** A size as the reader's language writes it: 11,5 in French, 11.5 in English. */
/** Word's own line heights, offered first as in its menu. */
const LINES = [1, 1.15, 1.5, 2] as const;
/** What opens the dialog among a list's values. */
const MORE = 'more';
const spacingValue = ({ spacing, lineSpacing }: ParagraphLayout) => (lineSpacing ? ('pt' in lineSpacing ? `pt:${lineSpacing.pt}` : `lines:${lineSpacing.lines}`) : spacing ?? '');
export const sayLines = (lines: number, locale: string) => new Intl.NumberFormat(`${languageOf(locale)}-u-nu-latn`, { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(lines);
export const saySpacing = (spacing: LineSpacing, m: EditorMessages, locale: string) => ('pt' in spacing ? `${m.lineExactly} ${new Intl.NumberFormat(`${languageOf(locale)}-u-nu-latn`, { maximumFractionDigits: 2 }).format(spacing.pt)} pt` : sayLines(spacing.lines, locale));
const sayPt = (pt: number, locale: string) => new Intl.NumberFormat(`${languageOf(locale)}-u-nu-latn`, { maximumFractionDigits: 1 }).format(pt);
/** A size typed: 11,5 and 11.5 alike, by halves. Null when it is none. */
export function readPt(text: string): number | null {
  const found = /^\s*(\d{1,4})(?:[.,\u066b](\d+))?\s*(?:pt)?\s*$/iu.exec(text);
  if (!found) return null;
  const value = half(Number(`${found[1]}.${found[2] ?? 0}`));
  return value >= 1 && value <= MOST_PT ? value : null;
}
const SHORTCUT = { undo: 'Ctrl+Z', redo: 'Ctrl+Y', bold: 'Ctrl+B', italic: 'Ctrl+I', underline: 'Ctrl+U', subscript: 'Ctrl+=', superscript: 'Ctrl+Shift+=', larger: 'Ctrl+]', smaller: 'Ctrl+[', find: 'Ctrl+F', replace: 'Ctrl+H', cut: 'Ctrl+X', copy: 'Ctrl+C', paste: 'Ctrl+V', print: 'Ctrl+P', keys: 'Ctrl+/' } as const;
export const BUILT_IN_STYLES = (m: EditorMessages): NamedStyle[] => [
  { key: 'normal', label: m.normalStyle, preset: { paragraph: { title: undefined } } },
  { key: 'title', label: m.title, preset: { paragraph: { title: true } }, preview: { fontWeight: 700, fontSize: '1.2em' } },
];

/** The writing's tools, by name: the small bar and the ribbon set them out each its own way. */
export function writingTools(state: EditorState, commands: EditorCommands, m: EditorMessages, page: DocumentPage, home?: HomeSetup) {
  const { text, selection } = state;
  const { style = {}, paragraph = {}, mixed = [], mixedSize } = text ?? {};
  const on = Boolean(text);
  // Words of the host's own have no paragraph of the document's to set.
  const lines = on && !state.hosted;
  // In a table of one cell, a frame; in words outside any table, paragraphs to frame.
  const framed = Boolean(state.table && state.table.rows === 1 && state.table.columns === 1);
  const framing = !state.table && isTextSelection(selection);
  const shades = m.shades.split('|');
  const why = on ? undefined : m.needsText;
  const whyLines = lines ? undefined : m.needsText;
  const button = (label: string, icon: ReactNode, run: () => void, more: { pressed?: boolean; enabled?: boolean; wide?: boolean; keys?: string; why?: string; mirror?: boolean } = {}): ToolItem => ({ kind: 'button', label, icon, run, enabled: on, why, ...more });
  const toggle = (name: Toggle, letter: ReactNode) => button(m[name], letter, () => commands.format({ toggle: name }), { pressed: toggledOn(style, name), keys: name === 'strike' ? undefined : SHORTCUT[name] });
  const align = (value: 'left' | 'center' | 'right' | 'justify', label: string) =>
    button(label, ICONS[value], () => commands.format({ paragraph: { align: paragraph.align === value ? undefined : value } }), { pressed: paragraph.align === value, enabled: lines, why: whyLines });
  const list = (value: 'bullet' | 'number', label: string, icon: ReactNode) =>
    button(label, icon, () => commands.format({ paragraph: { list: paragraph.list === value ? undefined : value } }), { pressed: paragraph.list === value, mirror: true, enabled: lines, why: whyLines });
  const direction = (value: 'ltr' | 'rtl', label: string) =>
    button(label, ICONS[value], () => commands.format({ paragraph: { direction: paragraph.direction === value ? undefined : value } }), { pressed: paragraph.direction === value, enabled: lines, why: whyLines });
  const side = (value: DocumentPage['orientation'], label: string, icon: ReactNode) =>
    button(label, icon, () => { commands.run({ type: 'page', page: { orientation: value } }); }, { pressed: page.orientation === value, enabled: !state.readOnly, wide: true });
  const back = home?.back ?? (() => {});
  const locale = home?.locale ?? 'en';
  const fonts = home?.fonts ?? DEFAULT_FONTS;
  const inherited = home?.defaults?.font ?? DOCUMENT_FONT;
  const font = style.font ?? inherited;
  const pt = style.pt ?? half((home?.defaults?.pt ?? BASE_PT) * (paragraph.title ? 1.35 : 1) * SIZE_SCALE[style.size ?? 'normal']);
  const fontState = mixed.includes('font') ? 'mixed' : !style.font ? 'inherited' : fonts.includes(style.font) ? 'set' : 'missing';
  const sizeState = mixedSize ? 'mixed' : style.pt || style.size ? 'set' : 'inherited';
  const colors = m.colors.split('|');
  const lights = m.highlights.split('|');
  const styles = home?.styles ?? BUILT_IN_STYLES(m);
  // Something to copy: more than a caret.
  const ranged = state.hosted ? state.hosted.ranged : Boolean(selection) && !isGapSelection(selection) && !(isTextSelection(selection) && selection.start === selection.end);
  // The one the caret's paragraph has: all it sets, set.
  const current = heldStyle(styles, paragraph, style)?.key ?? (styles.some((each) => each.key === 'normal') ? 'normal' : undefined);
  /**
   * A style of paragraph replaces the one there was: what any style offered
   * sets is taken away first, then its own is set, as one step. Formatting no
   * style sets (a colour, a font, underlining) stays.
   */
  const among = styles.map((each) => each.preset);
  /** One of Word's sizes up or down from the size the words are drawn at, set or inherited: several sizes each go from their own. */
  const stepPt = (by: 1 | -1) => (mixedSize ? { size: by } : { pt: (by > 0 ? PT_STEPS.find((step) => step > pt) : PT_STEPS.findLast((step) => step < pt)) ?? pt });
  return {
    undo: button(m.undo, ICONS.undo, commands.undo, { enabled: state.canUndo, keys: SHORTCUT.undo, why: undefined, mirror: true }),
    redo: button(m.redo, ICONS.redo, commands.redo, { enabled: state.canRedo, keys: SHORTCUT.redo, why: undefined, mirror: true }),
    title: button(m.title, <b>T</b>, () => commands.format({ paragraph: { title: paragraph.title ? undefined : true } }), { pressed: Boolean(paragraph.title), enabled: lines, why: whyLines }),
    smaller: button(m.smaller, <small>A−</small>, () => commands.format({ size: -1 }), { keys: SHORTCUT.smaller }),
    larger: button(m.larger, 'A+', () => commands.format({ size: 1 }), { keys: SHORTCUT.larger }),
    grow: button(m.larger, ICONS.grow, () => commands.format(stepPt(1)), { keys: SHORTCUT.larger }),
    shrink: button(m.smaller, ICONS.shrink, () => commands.format(stepPt(-1)), { keys: SHORTCUT.smaller }),
    clear: button(m.clearFormat, ICONS.clear, () => commands.format({ clear: true })),
    fontName: {
      kind: 'combo', label: m.fontName, value: font, state: fontState, enabled: on, filter: true, width: 150, back,
      hint: fontState === 'inherited' ? m.fromDocument : fontState === 'missing' ? m.missingFont : fontState === 'mixed' ? m.mixedFonts : undefined,
      options: fonts.map((name) => ({ value: name, label: name, style: { fontFamily: fontFamily(name, home?.stacks) } })),
      parse: (typed) => { const name = typed.trim(); return name ? fonts.find((each) => each.toLowerCase() === name.toLowerCase()) ?? name : null; },
      commit: (name) => { commands.format({ font: name }); },
    } satisfies ToolItem as ToolItem,
    fontSize: {
      kind: 'combo', label: m.fontSize, value: sayPt(pt, locale), state: sizeState, enabled: on, width: 56, back,
      hint: sizeState === 'inherited' ? m.fromDocument : sizeState === 'mixed' ? m.mixedSizes : undefined,
      options: PT_STEPS.map((step) => ({ value: String(step), label: sayPt(step, locale) })),
      parse: (typed) => { const read = readPt(typed); return read === null ? null : String(read); },
      commit: (value) => { commands.format({ pt: Number(value) }); },
    } satisfies ToolItem as ToolItem,
    highlight: {
      kind: 'palette', label: m.highlight, optionsLabel: m.highlightOptions, icon: ICONS.highlight, enabled: on, columns: 5,
      swatches: HIGHLIGHTS.map((name, index) => ({ value: name, label: lights[index] ?? name, color: HIGHLIGHT_CSS[name] })),
      none: { value: null, label: m.noHighlight, color: null }, first: { value: 'yellow', label: lights[0] ?? 'yellow', color: HIGHLIGHT_CSS.yellow },
      apply: (value) => { commands.format({ highlight: value as (typeof HIGHLIGHTS)[number] | null }); },
    } satisfies ToolItem as ToolItem,
    color: {
      kind: 'palette', label: m.textColor, optionsLabel: m.textColorOptions, icon: ICONS.color, enabled: on, columns: 6,
      swatches: TEXT_COLORS.map((hex, index) => ({ value: hex, label: colors[index] ?? `#${hex}`, color: `#${hex}` })),
      none: { value: null, label: m.automatic, color: null }, first: { value: 'c00000', label: colors[0] ?? '#c00000', color: '#c00000' },
      apply: (value) => { commands.format({ color: value }); },
    } satisfies ToolItem as ToolItem,
    paste: {
      kind: 'menu', label: m.paste, optionsLabel: m.pasteOptions, icon: ICONS.paste, keys: SHORTCUT.paste, enabled: (Boolean(selection) || Boolean(state.hosted)) && !state.readOnly,
      run: () => { void commands.paste(); },
      items: [
        { label: m.pasteKeep, run: () => { void commands.paste(); } },
        { label: m.pasteMerge, run: () => { void commands.paste({ merge: true }); } },
        { label: m.pasteText, run: () => { void commands.paste({ plain: true }); } },
      ],
    } satisfies ToolItem as ToolItem,
    cut: button(m.cut, ICONS.cut, () => { commands.cut(); }, { enabled: ranged && !state.readOnly, keys: SHORTCUT.cut, why: undefined }),
    copy: button(m.copy, ICONS.copy, () => { commands.copy(); }, { enabled: ranged, keys: SHORTCUT.copy, why: undefined }),
    painter: {
      kind: 'button', label: m.painter, icon: ICONS.painter, enabled: on, why, pressed: Boolean(home?.painting), keys: undefined,
      run: () => home?.paint(false),
    } satisfies ToolItem as ToolItem,
    styles: {
      kind: 'tiles', label: m.styles, enabled: lines,
      tiles: styles.map((each) => ({ key: each.key, label: each.label, style: each.preview, pressed: lines && each.key === current, run: () => { commands.format({ preset: each.preset, among }); } })),
    } satisfies ToolItem as ToolItem,
    bold: toggle('bold', <b>B</b>), italic: toggle('italic', <i>I</i>), underline: toggle('underline', <u>U</u>),
    strike: toggle('strike', <s>ab</s>), subscript: toggle('subscript', <span>x<sub>2</sub></span>), superscript: toggle('superscript', <span>x<sup>2</sup></span>),
    bullets: list('bullet', m.bullets, ICONS.bullets), numbers: list('number', m.numbers, ICONS.numbers),
    outdent: button(m.outdent, ICONS.outdent, () => commands.format({ indent: -1 }), { enabled: lines && paragraphIndents(paragraph).start > 0, why: lines ? m.noIndent : whyLines, mirror: true }),
    indent: button(m.indent, ICONS.indent, () => commands.format({ indent: 1 }), { mirror: true, enabled: lines, why: whyLines }),
    alignLeft: align('left', m.alignLeft), alignCenter: align('center', m.alignCenter), alignRight: align('right', m.alignRight), justify: align('justify', m.justify),
    leftToRight: direction('ltr', m.leftToRight), rightToLeft: direction('rtl', m.rightToLeft),
    spacing: {
      kind: 'select', label: m.spacing, enabled: lines, value: spacingValue(paragraph),
      // The editor's steps, Word's lines, the one said here when it is none of them, and the dialog for any other.
      options: [
        { value: '', label: m.spacingAuto }, { value: 'compact', label: m.compact }, { value: 'normal', label: m.normal }, { value: 'airy', label: m.airy },
        ...LINES.map((lines) => ({ value: `lines:${lines}`, label: sayLines(lines, locale) })),
        ...(paragraph.lineSpacing && !LINES.some((lines) => spacingValue(paragraph) === `lines:${lines}`) ? [{ value: spacingValue(paragraph), label: saySpacing(paragraph.lineSpacing, m, locale) }] : []),
        { value: MORE, label: m.spacingOptions },
      ],
      onChange: (value) => {
        if (value === MORE) { commands.open('paragraph'); return; }
        const lines = value.startsWith('lines:') ? Number(value.slice(6)) : undefined;
        commands.format({ paragraph: lines ? { lineSpacing: { lines } } : { spacing: (value || undefined) as typeof paragraph.spacing, lineSpacing: undefined } });
      },
    } satisfies ToolItem as ToolItem,
    paragraphSpacing: button(m.paragraphOptions, ICONS.lineSpacing, () => commands.open('paragraph'), { enabled: lines }),
    // A frame is a table of one cell, as Word's boxed paragraphs are read: put around the paragraphs, or taken away.
    frame: button(m.frame, ICONS.frame, () => commands.run({ type: 'frame', on: !framed }), { pressed: framed, enabled: !state.readOnly && (framed || framing) }),
    frameShade: {
      kind: 'palette', label: m.shading, optionsLabel: m.shadingOptions, icon: ICONS.shade, enabled: !state.readOnly && (framed || framing), columns: 4,
      swatches: SHADES.map((hex, index) => ({ value: hex, label: shades[index + 1] ?? `#${hex}`, color: `#${hex}` })),
      none: { value: null, label: shades[0], color: null }, first: { value: SHADES[0], label: shades[1] ?? `#${SHADES[0]}`, color: `#${SHADES[0]}` },
      apply: (value) => {
        if (framed) commands.run({ type: 'table', change: { shade: value } });
        else if (value) commands.run({ type: 'frame', on: true, shade: value });
      },
    } satisfies ToolItem as ToolItem,
    insertTable: {
      kind: 'grid', label: m.table, icon: ICONS.table, enabled: Boolean(selection) && !state.table && !state.readOnly,
      rows: Math.min(8, home?.limits?.tableRows ?? 8), columns: Math.min(10, home?.limits?.tableColumns ?? 10),
      sized: (rows, columns) => m.tableSize.replace('{columns}', String(columns)).replace('{rows}', String(rows)),
      insert: (rows, columns) => { commands.run({ type: 'insertTable', rows, columns, header: false }); },
      more: { label: m.insertTableMore, run: () => commands.open('table') },
    } satisfies ToolItem as ToolItem,
    tableDialog: button(m.insertTable, ICONS.table, () => commands.open('table'), { enabled: Boolean(selection) && !state.table }),
    insertPicture: button(m.insertPicture, ICONS.picture, () => commands.open('picture'), { enabled: Boolean(selection) }),
    pageBreak: button(m.pageBreak, ICONS.pageBreak, () => { commands.run({ type: 'breakPage' }); }, { enabled: Boolean(selection) && !state.table && !state.picture }),
    selectMore: button(m.selectMore, ICONS.more, commands.selectMore, { enabled: Boolean(selection) }),
    find: button(m.find, ICONS.find, () => commands.find(), { enabled: true, keys: SHORTCUT.find }),
    replace: button(m.replace, ICONS.replace, () => commands.find({ replace: true }), { enabled: !state.readOnly, keys: SHORTCUT.replace }),
    keysHelp: button(m.keyboardHelp, ICONS.keyboard, () => commands.open('keys'), { enabled: true, keys: SHORTCUT.keys }),
    pageSetup: button(m.pageSetup, ICONS.page, () => commands.open('page'), { enabled: true }),
    portrait: side('portrait', m.portrait, ICONS.portrait), landscape: side('landscape', m.landscape, ICONS.landscape),
    print: button(m.print, ICONS.print, () => void commands.print(), { enabled: true, keys: SHORTCUT.print }),
    printPreview: button(m.print, ICONS.print, () => void commands.print({ preview: true }), { enabled: true, keys: SHORTCUT.print }),
    margins: {
      kind: 'choices', label: m.marginsMenu, icon: ICONS.margins, enabled: !state.readOnly,
      choices: MARGIN_PRESETS.map(({ key, margins }) => {
        const own = margins ?? DEFAULT_MARGINS;
        const name = { normal: m.marginsNormal, narrow: m.marginsNarrow, moderate: m.marginsModerate, wide: m.marginsWide }[key];
        return { key, label: name, detail: sayMargins(own, m, locale), checked: sameMargins(page.margins ?? DEFAULT_MARGINS, own), run: () => { commands.run({ type: 'page', page: { margins } }); } };
      }),
      more: { label: m.marginsCustom, run: () => commands.open('page') },
    } satisfies ToolItem as ToolItem,
    orientation: {
      kind: 'choices', label: m.orientation, icon: page.orientation === 'landscape' ? ICONS.landscape : ICONS.portrait, enabled: !state.readOnly,
      choices: (['portrait', 'landscape'] as const).map((value) => ({ key: value, label: m[value], icon: ICONS[value], checked: page.orientation === value, run: () => { commands.run({ type: 'page', page: { orientation: value } }); } })),
    } satisfies ToolItem as ToolItem,
    sheetSize: {
      kind: 'choices', label: m.size, icon: ICONS.sheetSize, enabled: !state.readOnly,
      choices: Object.entries(SIZES).map(([name, size]) => {
        const { width, height } = size === 'A4' ? { width: 210, height: 297 } : size;
        return { key: name, label: name, detail: `${width.toLocaleString(locale)} × ${height.toLocaleString(locale)} mm`, checked: sameSize(size, page.size), run: () => { commands.run({ type: 'page', page: { size } }); } };
      }),
      more: { label: m.sizeMore, run: () => commands.open('page') },
    } satisfies ToolItem as ToolItem,
    headerFooter: button(m.headerFooter, ICONS.headerFooter, () => commands.open('header'), { enabled: !state.readOnly }),
    pageNumbers: {
      kind: 'choices', label: m.pageNumbers, icon: ICONS.numbers, enabled: !state.readOnly,
      choices: ([[undefined, m.numbersAuto], ['total', m.numbersTotal], ['number', m.numbersOnly], ['none', m.numbersNone]] as const).map(([value, label]) => ({
        key: value ?? 'auto', label, checked: page.numbers === value, run: () => { commands.run({ type: 'page', page: { numbers: value } }); },
      })),
    } satisfies ToolItem as ToolItem,
  };
}
export type WritingTools = ReturnType<typeof writingTools>;

/** Margins said exactly: the same on every side, or each in turn. */
function sayMargins(margins: PageMargins, m: EditorMessages, locale: string) {
  const say = (mm: number) => mm.toLocaleString(locale);
  if (margins.top === margins.bottom && margins.top === margins.left && margins.top === margins.right) return m.allSides.replace('{n}', say(margins.top));
  return m.sides.replace('{top}', say(margins.top)).replace('{bottom}', say(margins.bottom)).replace('{left}', say(margins.left)).replace('{right}', say(margins.right));
}

/** The tools of the table the selection is in. */
export function tableTools({ table }: EditorState, commands: EditorCommands, m: EditorMessages) {
  if (!table) return null;
  const button = (label: string, icon: ReactNode, run: () => void, { pressed, enabled = true }: { pressed?: boolean; enabled?: boolean } = {}): ToolItem => ({ kind: 'button', label, icon, run, pressed, enabled });
  const shape = (change: TableChange) => () => { commands.run({ type: 'table', change }); };
  const { header, canHeader, canMerge, canSplit, shade, borders, columns } = table;
  const shades = m.shades.split('|');
  return {
    rowAbove: button(m.rowAbove, ICONS.rowAbove, shape({ insert: 'row', at: 'before' })), rowBelow: button(m.rowBelow, ICONS.rowBelow, shape({ insert: 'row', at: 'after' })),
    columnBefore: button(m.columnBefore, ICONS.columnBefore, shape({ insert: 'column', at: 'before' })), columnAfter: button(m.columnAfter, ICONS.columnAfter, shape({ insert: 'column', at: 'after' })),
    deleteRow: button(m.deleteRow, ICONS.deleteRow, shape({ remove: 'row' })), deleteColumn: button(m.deleteColumn, ICONS.deleteColumn, shape({ remove: 'column' })), deleteTable: button(m.deleteTable, ICONS.remove, shape({ remove: 'table' })),
    merge: button(m.merge, ICONS.merge, shape({ merge: true }), { enabled: canMerge }), split: button(m.split, ICONS.split, shape({ split: true }), { enabled: canSplit }),
    narrower: button(m.narrower, ICONS.narrower, () => commands.resize({ width: -1 }), { enabled: columns > 1 }), wider: button(m.wider, ICONS.wider, () => commands.resize({ width: 1 }), { enabled: columns > 1 }),
    evenColumns: button(m.evenColumns, ICONS.even, shape({ width: 'even' }), { enabled: columns > 1 }),
    shorter: button(m.shorter, ICONS.shorter, () => commands.resize({ height: -1 })), taller: button(m.taller, ICONS.taller, () => commands.resize({ height: 1 })),
    autoHeight: button(m.autoHeight, ICONS.auto, shape({ height: null }), { enabled: table.height !== null }),
    header: button(m.header, ICONS.header, shape({ header: !header }), { pressed: header, enabled: canHeader }),
    shading: {
      kind: 'select', label: m.shading, value: shade ?? '', onChange: (value) => { commands.run({ type: 'table', change: { shade: value || null } }); },
      options: [
        { value: '', label: shades[0] },
        ...SHADES.map((color, index) => ({ value: color, label: shades[index + 1], style: { backgroundColor: `#${color}`, color: '#111' } })),
        // One a copy brought: shown as it is.
        ...(shade && !(SHADES as readonly string[]).includes(shade) ? [{ value: shade, label: `#${shade}`, style: { backgroundColor: `#${shade}` } }] : []),
      ],
    } satisfies ToolItem as ToolItem,
    borders: {
      kind: 'select', label: m.borders, value: borders, onChange: (value) => { commands.run({ type: 'table', change: { borders: value as typeof borders } }); },
      options: [{ value: 'all', label: m.bordersAll }, { value: 'outside', label: m.bordersOutside }, { value: 'rows', label: m.bordersRows }, { value: 'none', label: m.bordersNone }],
    } satisfies ToolItem as ToolItem,
    insertPicture: button(m.insertPicture, ICONS.picture, () => commands.open('picture')),
    ...moving(commands, m),
  };
}

/** The tools of the picture selected. */
export function pictureTools({ picture }: EditorState, commands: EditorCommands, m: EditorMessages) {
  if (!picture) return null;
  const button = (label: string, icon: ReactNode, run: () => void, { pressed, enabled = true }: { pressed?: boolean; enabled?: boolean } = {}): ToolItem => ({ kind: 'button', label, icon, run, pressed, enabled });
  const turn = (change: PictureChange) => () => { commands.run({ type: 'picture', change }); };
  const { align, cell, wrap, canWrap, below, free, over, foot, border } = picture;
  const side = (value: typeof align, label: string) => button(label, ICONS[value], turn({ align: value }), { pressed: !free && align === value });
  return {
    smaller: button(m.pictureSmaller, '−', turn({ step: -1 })),
    width: { kind: 'output', label: m.picture, text: cell ? `${picture.width} mm` : `${Math.round(picture.width)} %` } satisfies ToolItem as ToolItem,
    larger: button(m.pictureLarger, '+', turn({ step: 1 })),
    left: side('left', m.pictureLeft), center: side('center', m.pictureCenter), right: side('right', m.pictureRight),
    below: cell ? button(m.pictureBelow, ICONS.below, turn({ below: !below }), { pressed: below }) : null,
    wrap: cell ? null : button(m.pictureWrap, ICONS.wrap, turn({ wrap: !wrap }), { pressed: wrap, enabled: wrap || canWrap }),
    foot: cell ? null : button(m.pictureFoot, ICONS.foot, turn({ foot: !foot }), { pressed: Boolean(foot) }),
    over: cell ? null : button(m.pictureOver, ICONS.over, turn({ over: !over }), { pressed: Boolean(over) }),
    border: cell ? null : button(m.pictureBorder, ICONS.border, turn({ border: border ? null : { width: 1, color: '000000' } }), { pressed: Boolean(border) }),
    crop: cell ? null : button(m.crop, ICONS.crop, () => commands.open('crop'), { pressed: picture.crop !== null }),
    remove: button(m.deletePicture, ICONS.remove, () => { commands.run({ type: 'delete' }); }),
    ...(cell ? { moveUp: null, moveDown: null } : moving(commands, m)),
  };
}

function moving(commands: EditorCommands, m: EditorMessages) {
  const button = (label: string, icon: ReactNode, to: 1 | -1): ToolItem => ({ kind: 'button', label, icon, run: () => { commands.run({ type: 'move', to }); } });
  return { moveUp: button(m.moveUp, ICONS.up, -1) as ToolItem | null, moveDown: button(m.moveDown, ICONS.down, 1) as ToolItem | null };
}
