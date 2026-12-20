import type { ReactNode } from 'react';
import type { TextCommand } from '../text/edit';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';

export interface EditorCommands {
  undo: () => boolean;
  redo: () => boolean;
  /** Formats the selection, or the words typed next. False when nothing changed. */
  format: (command: TextCommand) => boolean;
  /** Writes over the selection, a line feed as a new paragraph. */
  insertText: (text: string) => boolean;
}

const icon = (path: string) => (
  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path} /></svg>
);
const ICONS = {
  undo: icon('M6 3 2.5 6.5 6 10M3 6.5h6a4 4 0 0 1 0 8H7'), redo: icon('m10 3 3.5 3.5L10 10M13 6.5H7a4 4 0 0 0 0 8h2'),
  left: icon('M2 3h12M2 6.5h7M2 10h12M2 13.5h7'), center: icon('M2 3h12M4.5 6.5h7M2 10h12M4.5 13.5h7'), right: icon('M2 3h12M7 6.5h7M2 10h12M7 13.5h7'), justify: icon('M2 3h12M2 6.5h12M2 10h12M2 13.5h12'),
  bullets: icon('M6 4h8M6 8h8M6 12h8M2.5 4h.01M2.5 8h.01M2.5 12h.01'), numbers: icon('M7 4h7M7 8h7M7 12h7M2 3l1-.5V6M2 10.5c0-1 2-1 2 .2 0 .8-2 1.2-2 2.3h2'),
  ltr: icon('M11 2H7a2.5 2.5 0 0 0 0 5h1M8 2v7M11 2v7M3 12.5h10m-2.5-2 2.5 2-2.5 2'), rtl: icon('M11 2H7a2.5 2.5 0 0 0 0 5h1M8 2v7M11 2v7M13 12.5H3m2.5-2-2.5 2 2.5 2'),
};

/** The editor's small bar. A host may draw its own from the same state and commands. */
export function Toolbar({ state, commands, messages: m }: { state: EditorState; commands: EditorCommands; messages: EditorMessages }) {
  const { text } = state;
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
      <span>{list('bullet', m.bullets, ICONS.bullets)}{list('number', m.numbers, ICONS.numbers)}</span>
      <span>{align('left', m.alignLeft)}{align('center', m.alignCenter)}{align('right', m.alignRight)}{align('justify', m.justify)}</span>
      <span>{direction('ltr', m.leftToRight)}{direction('rtl', m.rightToLeft)}</span>
    </div>
  );
}
