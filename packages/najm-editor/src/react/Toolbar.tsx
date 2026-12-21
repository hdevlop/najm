import type { EditorCommand } from '../commands/commands';
import type { TextCommand } from '../text/edit';
import type { DocumentPage, EditorDocument } from '../document/model';
import { ToolControl, writingTools, type ToolItem } from './items';
import type { EditorMessages } from './messages';
import type { EditorState } from './session';

export interface PrintOptions { preview?: boolean; document?: EditorDocument; label?: string }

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
  /** Asks for a new table's size, a picture's file, the part of the picture selected to keep, or how the pages are; or lists the keys. */
  /** A dialog: `header` and `footer` open the page's, at that line. */
  open: (what: 'table' | 'picture' | 'crop' | 'page' | 'header' | 'footer' | 'keys' | 'paragraph') => void;
  /** The browser's printer window, after asking when something will not be on paper as it should. False when nothing was sent to it. */
  /**
   * `preview`: the pages shown first, counted, and sent only when asked from
   * there. `document`: another printed in its place, as a pupil's copy without
   * its answers; `label` says which, over the preview. Either is taken as it is
   * when asked: what is shown or chosen after changes nothing on paper.
   */
  print: (options?: PrintOptions) => Promise<boolean>;
  /** Opens the search, or shows what it finds next; with `replace`, the words to put in too. */
  find: (options?: { replace?: boolean }) => void;
  /** What is selected, to the clipboard: as Ctrl+C and Ctrl+X. False when the browser would not. */
  copy: () => boolean;
  cut: () => boolean;
  /**
   * The clipboard, where the selection is, as Ctrl+V; `plain`: its words only; `merge`: its words keep their
   * emphasis, lists and direction, and take the font, size and colour of where they go. False when the browser
   * does not let the page read it: the editor says to press Ctrl+V.
   */
  paste: (options?: { plain?: boolean; merge?: boolean }) => Promise<boolean>;
}

/** The editor's small bar. A host may draw its own from the same state and commands. `own`: tools of the host's blocks. */
export function Toolbar({ state, commands, messages: m, page, find, print, own = [] }: {
  state: EditorState; commands: EditorCommands; messages: EditorMessages; page: DocumentPage; find: boolean; print: boolean; own?: readonly ToolItem[];
}) {
  const t = writingTools(state, commands, m, page);
  const span = (...items: (ToolItem | false)[]) => <span>{items.map((item, index) => item && <ToolControl key={index} item={item} />)}</span>;
  return (
    <div className="ne-toolbar" role="group" aria-label={m.toolbar}>
      {span(t.undo, t.redo)}
      {span(t.title, t.smaller, t.larger)}
      {span(t.bold, t.italic, t.underline)}
      {span(t.bullets, t.numbers, t.outdent, t.indent)}
      {span(t.alignLeft, t.alignCenter, t.alignRight, t.justify)}
      {span(t.leftToRight, t.rightToLeft)}
      {span(t.spacing)}
      {span(t.tableDialog, t.insertPicture)}
      {span(t.selectMore, find && t.find)}
      {span(t.pageSetup, print && t.print)}
      {own.length > 0 && span(...own)}
    </div>
  );
}
