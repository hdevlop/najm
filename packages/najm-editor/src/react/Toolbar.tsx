import type { ReactNode } from 'react';
import type { EditorCommand } from '../commands/commands';
import type { TextCommand } from '../text/edit';
import { ICONS } from './icons';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';

export interface EditorCommands {
  undo: () => boolean;
  redo: () => boolean;
  /** Formats the selection, or the words typed next. False when nothing changed. */
  format: (command: TextCommand) => boolean;
  /** Writes over the selection, a line feed as a new paragraph. */
  insertText: (text: string) => boolean;
  /** Any command of the document, on the selection. */
  run: (command: EditorCommand) => boolean;
  /** Takes the selection a paragraph or a thing further; a tap on the sheet then brings its end there. */
  selectMore: () => boolean;
  /** A step wider (1) or narrower (-1), taller or shorter: the column or row selected, or the picture. */
  resize: (by: { width?: 1 | -1; height?: 1 | -1 }) => boolean;
  /** A picture's file put after what is selected, or in the cell. False when it cannot be read or put there. */
  insertPicture: (file: Blob) => Promise<boolean>;
  /** Asks for a new table's size, a picture's file, the part of the picture selected to keep, or how the pages are. */
  open: (what: 'table' | 'picture' | 'crop' | 'page') => void;
  /** The browser's printer window, after asking when something will not be on paper as it should. False when nothing was sent to it. */
  print: () => Promise<boolean>;
  /** Opens the search, or shows what it finds next; with `replace`, the words to put in too. */
  find: (options?: { replace?: boolean }) => void;
}

/** The editor's small bar. A host may draw its own from the same state and commands. */
export function Toolbar({ state, commands, messages: m, find, print }: { state: EditorState; commands: EditorCommands; messages: EditorMessages; find: boolean; print: boolean }) {
  const { text, selection } = state;
  const { style = {}, paragraph = {} } = text ?? {};
  const button = (label: string, content: ReactNode, run: () => void, { pressed, enabled = Boolean(text) }: { pressed?: boolean; enabled?: boolean } = {}) => (
    // Pressed without taking the focus from the words it is for.
    <button type="button" title={label} aria-label={label} aria-pressed={pressed} disabled={!enabled} onMouseDown={(event) => event.preventDefault()} onClick={run}>{content}</button>
  );
  const toggle = (name: 'bold' | 'italic' | 'underline', letter: ReactNode) => button(m[name], letter, () => commands.format({ toggle: name }), { pressed: Boolean(style[name]) });
  const align = (value: 'left' | 'center' | 'right' | 'justify', label: string) =>
    button(label, ICONS[value], () => commands.format({ paragraph: { align: paragraph.align === value ? undefined : value } }), { pressed: paragraph.align === value });
  const list = (value: 'bullet' | 'number', label: string, content: ReactNode) =>
    button(label, content, () => commands.format({ paragraph: { list: paragraph.list === value ? undefined : value } }), { pressed: paragraph.list === value });
  const direction = (value: 'ltr' | 'rtl', label: string) =>
    button(label, ICONS[value], () => commands.format({ paragraph: { direction: paragraph.direction === value ? undefined : value } }), { pressed: paragraph.direction === value });
  return (
    <div className="ne-toolbar" role="group" aria-label={m.toolbar}>
      <span>
        {button(m.undo, ICONS.undo, commands.undo, { enabled: state.canUndo })}
        {button(m.redo, ICONS.redo, commands.redo, { enabled: state.canRedo })}
      </span>
      <span>
        {button(m.title, <b>T</b>, () => commands.format({ paragraph: { title: paragraph.title ? undefined : true } }), { pressed: Boolean(paragraph.title) })}
        {button(m.smaller, <small>A−</small>, () => commands.format({ size: -1 }))}
        {button(m.larger, 'A+', () => commands.format({ size: 1 }))}
      </span>
      <span>{toggle('bold', <b>B</b>)}{toggle('italic', <i>I</i>)}{toggle('underline', <u>U</u>)}</span>
      <span>
        {list('bullet', m.bullets, ICONS.bullets)}{list('number', m.numbers, ICONS.numbers)}
        {button(m.outdent, ICONS.outdent, () => commands.format({ indent: -1 }), { enabled: Boolean(paragraph.indent) })}{button(m.indent, ICONS.indent, () => commands.format({ indent: 1 }))}
      </span>
      <span>{align('left', m.alignLeft)}{align('center', m.alignCenter)}{align('right', m.alignRight)}{align('justify', m.justify)}</span>
      <span>{direction('ltr', m.leftToRight)}{direction('rtl', m.rightToLeft)}</span>
      <span>
        {/* Open, it has the keyboard: what it was opened for stays selected, and has it again after. */}
        <select title={m.spacing} aria-label={m.spacing} disabled={!text} value={paragraph.spacing ?? ''}
          onChange={({ target }) => commands.format({ paragraph: { spacing: (target.value || undefined) as typeof paragraph.spacing } })}>
          <option value="">{m.spacingAuto}</option><option value="compact">{m.compact}</option><option value="normal">{m.normal}</option><option value="airy">{m.airy}</option>
        </select>
      </span>
      <span>
        {button(m.insertTable, ICONS.table, () => commands.open('table'), { enabled: Boolean(selection) && !state.table })}
        {button(m.insertPicture, ICONS.picture, () => commands.open('picture'), { enabled: Boolean(selection) })}
      </span>
      <span>
        {button(m.selectMore, ICONS.more, commands.selectMore, { enabled: Boolean(selection) })}
        {find && button(m.find, ICONS.find, () => commands.find(), { enabled: true })}
      </span>
      <span>
        {button(m.pageSetup, ICONS.page, () => commands.open('page'), { enabled: true })}
        {print && button(m.print, ICONS.print, () => void commands.print(), { enabled: true })}
      </span>
    </div>
  );
}
