import type { DocumentSelection } from '../document/selection';
import type { Toggle } from '../text/edit';
import type { EditorSession } from './session';

/**
 * What the browser is asked to write, made in the document instead. `at`:
 * where the browser would write it, a whole word for a key that deletes one.
 */
const FORMATS: Record<string, Toggle> = {
  formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strike', formatSubscript: 'subscript', formatSuperscript: 'superscript',
};

export function handleInput(session: EditorSession, event: InputEvent, at: DocumentSelection | null) {
  const kind = event.inputType;
  if (kind === 'historyUndo' || kind === 'historyRedo') session.travel(kind === 'historyUndo' ? 'undo' : 'redo');
  else if (Object.hasOwn(FORMATS, kind)) session.format({ toggle: FORMATS[kind] });
  else if (kind === 'insertParagraph') session.run({ type: 'breakParagraph' }, at);
  else if (kind === 'insertLineBreak') session.run({ type: 'insertText', text: '\u2028' }, at);
  else if (kind === 'insertText' || kind === 'insertReplacementText') {
    const text = event.data ?? event.dataTransfer?.getData('text/plain');
    if (text) session.run({ type: 'insertText', text, typed: true }, at);
  } else if (kind.startsWith('delete')) session.run({ type: 'delete', direction: kind.endsWith('Backward') ? -1 : 1, typed: true }, at);
}
