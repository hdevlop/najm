import type { CSSProperties, ReactNode } from 'react';
import type { PictureChange, TableChange } from '../commands/objects';
import type { DocumentPage } from '../document/model';
import { ICONS } from './icons';
import { SHADES, type EditorMessages } from './messages';
import type { EditorState } from './session';
import type { EditorCommands } from './Toolbar';

/** One control of a bar. `wide`: its name is shown beside its icon. */
export type ToolItem =
  | { kind: 'button'; label: string; icon?: ReactNode; run: () => void; pressed?: boolean; enabled?: boolean; wide?: boolean }
  | { kind: 'select'; label: string; value: string; options: readonly { value: string; label: string; style?: CSSProperties }[]; onChange: (value: string) => void; enabled?: boolean }
  | { kind: 'output'; label: string; text: string };

/** A control as every bar draws it: pressed without taking the focus from the words it is for. */
export function ToolControl({ item }: { item: ToolItem }) {
  if (item.kind === 'output') return <output aria-label={item.label}>{item.text}</output>;
  if (item.kind === 'select') {
    // Open, it has the keyboard: what it was opened for stays selected, and has it again after.
    return (
      <select title={item.label} aria-label={item.label} disabled={item.enabled === false} value={item.value} onChange={({ target }) => item.onChange(target.value)}>
        {item.options.map((option) => <option key={option.value} value={option.value} style={option.style}>{option.label}</option>)}
      </select>
    );
  }
  const { label, icon, run, pressed, enabled = true, wide } = item;
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={!enabled} data-wide={wide ? '' : undefined} onMouseDown={(event) => event.preventDefault()} onClick={run}>
      {icon}{(wide || !icon) && <span>{label}</span>}
    </button>
  );
}

/** The writing's tools, by name: the small bar and the ribbon set them out each its own way. */
export function writingTools(state: EditorState, commands: EditorCommands, m: EditorMessages, page: DocumentPage) {
  const { text, selection } = state;
  const { style = {}, paragraph = {} } = text ?? {};
  const on = Boolean(text);
  const button = (label: string, icon: ReactNode, run: () => void, more: { pressed?: boolean; enabled?: boolean; wide?: boolean } = {}): ToolItem => ({ kind: 'button', label, icon, run, enabled: on, ...more });
  const toggle = (name: 'bold' | 'italic' | 'underline', letter: ReactNode) => button(m[name], letter, () => commands.format({ toggle: name }), { pressed: Boolean(style[name]) });
  const align = (value: 'left' | 'center' | 'right' | 'justify', label: string) =>
    button(label, ICONS[value], () => commands.format({ paragraph: { align: paragraph.align === value ? undefined : value } }), { pressed: paragraph.align === value });
  const list = (value: 'bullet' | 'number', label: string, icon: ReactNode) =>
    button(label, icon, () => commands.format({ paragraph: { list: paragraph.list === value ? undefined : value } }), { pressed: paragraph.list === value });
  const direction = (value: 'ltr' | 'rtl', label: string) =>
    button(label, ICONS[value], () => commands.format({ paragraph: { direction: paragraph.direction === value ? undefined : value } }), { pressed: paragraph.direction === value });
  const side = (value: DocumentPage['orientation'], label: string, icon: ReactNode) =>
    button(label, icon, () => { commands.run({ type: 'page', page: { orientation: value } }); }, { pressed: page.orientation === value, enabled: !state.readOnly, wide: true });
  return {
    undo: button(m.undo, ICONS.undo, commands.undo, { enabled: state.canUndo }),
    redo: button(m.redo, ICONS.redo, commands.redo, { enabled: state.canRedo }),
    title: button(m.title, <b>T</b>, () => commands.format({ paragraph: { title: paragraph.title ? undefined : true } }), { pressed: Boolean(paragraph.title) }),
    smaller: button(m.smaller, <small>A−</small>, () => commands.format({ size: -1 })),
    larger: button(m.larger, 'A+', () => commands.format({ size: 1 })),
    bold: toggle('bold', <b>B</b>), italic: toggle('italic', <i>I</i>), underline: toggle('underline', <u>U</u>),
    bullets: list('bullet', m.bullets, ICONS.bullets), numbers: list('number', m.numbers, ICONS.numbers),
    outdent: button(m.outdent, ICONS.outdent, () => commands.format({ indent: -1 }), { enabled: Boolean(paragraph.indent) }),
    indent: button(m.indent, ICONS.indent, () => commands.format({ indent: 1 })),
    alignLeft: align('left', m.alignLeft), alignCenter: align('center', m.alignCenter), alignRight: align('right', m.alignRight), justify: align('justify', m.justify),
    leftToRight: direction('ltr', m.leftToRight), rightToLeft: direction('rtl', m.rightToLeft),
    spacing: {
      kind: 'select', label: m.spacing, enabled: on, value: paragraph.spacing ?? '',
      options: [{ value: '', label: m.spacingAuto }, { value: 'compact', label: m.compact }, { value: 'normal', label: m.normal }, { value: 'airy', label: m.airy }],
      onChange: (value) => commands.format({ paragraph: { spacing: (value || undefined) as typeof paragraph.spacing } }),
    } satisfies ToolItem as ToolItem,
    insertTable: button(m.insertTable, ICONS.table, () => commands.open('table'), { enabled: Boolean(selection) && !state.table }),
    insertPicture: button(m.insertPicture, ICONS.picture, () => commands.open('picture'), { enabled: Boolean(selection) }),
    pageBreak: button(m.pageBreak, ICONS.pageBreak, () => { commands.run({ type: 'breakPage' }); }, { enabled: Boolean(selection) && !state.table && !state.picture }),
    selectMore: button(m.selectMore, ICONS.more, commands.selectMore, { enabled: Boolean(selection) }),
    find: button(m.find, ICONS.find, () => commands.find(), { enabled: true }),
    replace: button(m.replace, ICONS.replace, () => commands.find({ replace: true }), { enabled: !state.readOnly }),
    pageSetup: button(m.pageSetup, ICONS.page, () => commands.open('page'), { enabled: true }),
    portrait: side('portrait', m.portrait, ICONS.portrait), landscape: side('landscape', m.landscape, ICONS.landscape),
    print: button(m.print, ICONS.print, () => void commands.print(), { enabled: true }),
  };
}
export type WritingTools = ReturnType<typeof writingTools>;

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
  const { align, cell, wrap, canWrap, below } = picture;
  const side = (value: typeof align, label: string) => button(label, ICONS[value], turn({ align: value }), { pressed: align === value });
  return {
    smaller: button(m.pictureSmaller, '−', turn({ step: -1 })),
    width: { kind: 'output', label: m.picture, text: cell ? `${picture.width} mm` : `${Math.round(picture.width)} %` } satisfies ToolItem as ToolItem,
    larger: button(m.pictureLarger, '+', turn({ step: 1 })),
    left: side('left', m.pictureLeft), center: side('center', m.pictureCenter), right: side('right', m.pictureRight),
    below: cell ? button(m.pictureBelow, ICONS.below, turn({ below: !below }), { pressed: below }) : null,
    wrap: cell ? null : button(m.pictureWrap, ICONS.wrap, turn({ wrap: !wrap }), { pressed: wrap, enabled: wrap || canWrap }),
    crop: cell ? null : button(m.crop, ICONS.crop, () => commands.open('crop'), { pressed: picture.crop !== null }),
    remove: button(m.deletePicture, ICONS.remove, () => { commands.run({ type: 'delete' }); }),
    ...(cell ? { moveUp: null, moveDown: null } : moving(commands, m)),
  };
}

function moving(commands: EditorCommands, m: EditorMessages) {
  const button = (label: string, icon: ReactNode, to: 1 | -1): ToolItem => ({ kind: 'button', label, icon, run: () => { commands.run({ type: 'move', to }); } });
  return { moveUp: button(m.moveUp, ICONS.up, -1) as ToolItem | null, moveDown: button(m.moveDown, ICONS.down, 1) as ToolItem | null };
}
