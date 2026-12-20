import type { DocumentSelection } from '../document/selection';
import type { EditorSession } from './session';

/**
 * What the browser is asked to write, made in the document instead. `at`:
 * where the browser would write it, a whole word for a key that deletes one.
 */
export function handleInput(session: EditorSession, event: InputEvent, at: DocumentSelection | null) {
  const kind = event.inputType;
  if (kind === 'historyUndo' || kind === 'historyRedo') session.travel(kind === 'historyUndo' ? 'undo' : 'redo');
  else if (kind === 'formatBold' || kind === 'formatItalic' || kind === 'formatUnderline') {
    session.format({ toggle: kind === 'formatBold' ? 'bold' : kind === 'formatItalic' ? 'italic' : 'underline' });
  } else if (kind === 'insertParagraph') session.run({ type: 'breakParagraph' }, at);
  else if (kind === 'insertLineBreak') session.run({ type: 'insertText', text: '\u2028' }, at);
  else if (kind === 'insertText' || kind === 'insertReplacementText') {
    const text = event.data ?? event.dataTransfer?.getData('text/plain');
    if (text) session.run({ type: 'insertText', text, typed: true }, at);
  } else if (kind.startsWith('delete')) session.run({ type: 'delete', direction: kind.endsWith('Backward') ? -1 : 1, typed: true }, at);
}
