import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';

/** The editor's keys, as Word's: Ctrl is ⌘ on a Mac. `find`: Ctrl+F and Ctrl+H are the editor's. */
export function keysOf(m: EditorMessages, { find, print, writing }: { find: boolean; print: boolean; writing: boolean }): [keys: string, what: string][] {
  return [
    ...(writing ? [['Ctrl+Z', m.undo], ['Ctrl+Y', m.redo], ['Ctrl+B', m.bold], ['Ctrl+I', m.italic], ['Ctrl+U', m.underline], ['Ctrl+=', m.subscript], ['Ctrl+Shift+=', m.superscript],
      ['Ctrl+]', m.larger], ['Ctrl+[', m.smaller], ['Ctrl+Space', m.clearFormat], ['Ctrl+M', m.indent], ['Ctrl+Shift+M', m.outdent],
      ['Tab', m.tabInsert], ['Ctrl+Enter', m.pageBreak], ['Ctrl+X', m.cut]] as [string, string][] : []),
    ['Ctrl+C', m.copy],
    ...(writing ? [['Ctrl+V', m.paste], ['Ctrl+Shift+V', m.pasteText], ['Alt+↑ / Alt+↓', `${m.moveUp} / ${m.moveDown}`]] as [string, string][] : []),
    ['Ctrl+A', m.selectAll],
    ...(find ? [['Ctrl+F', m.find], ...(writing ? [['Ctrl+H', m.replace]] : [])] as [string, string][] : []),
    ...(print ? [['Ctrl+P', m.print]] as [string, string][] : []),
    ['Ctrl+Shift+8', m.formattingMarks],
    ['Alt+F10', m.toTools], ['Ctrl+F1', `${m.fold} / ${m.unfold}`], ['Escape', m.backToText], ['Ctrl+/', m.keyboardHelp],
  ];
}

/** The keys, listed: what each does, in the editor's language. */
export function KeysDialog({ keys, messages: m, onClose }: { keys: readonly [string, string][]; messages: EditorMessages; onClose: () => void }) {
  return (
    <Dialog title={m.keyboardHelp} onCancel={onClose}>
      <dl className="ne-keys">
        {keys.map(([combo, what]) => (
          <div key={combo}><dt><kbd dir="ltr">{combo}</kbd></dt><dd>{what}</dd></div>
        ))}
      </dl>
      <div><button type="button" className="ne-main" autoFocus onClick={onClose}>{m.close}</button></div>
    </Dialog>
  );
}
