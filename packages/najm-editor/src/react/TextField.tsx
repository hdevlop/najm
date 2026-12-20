import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { TextBlock } from '../document/model';
import { caretStop, textOf } from '../document/text';
import type { TextSelection } from '../history/history';
import { textDifference, type TextRange } from '../text/edit';
import { fieldParagraphs, placeRange, readRange } from './selection';
import type { EditorSession } from './session';
import { TextContent, type FontStacks } from './TextContent';

const EMPTY = [''];

/**
 * A text being written. The browser only says what it is asked to do: the
 * change is made in the document and the field drawn again from it. While it
 * composes (an accent, Arabic suggestions, a phone's keyboard) it writes in the
 * field itself, and what it wrote is read once it is done.
 */
export const TextField = memo(function TextField({ session, id, block, listFrom, label, pageBreak, fonts, placed }: {
  session: EditorSession;
  id: string;
  /** None: a place where a text would begin. */
  block?: TextBlock;
  listFrom?: number;
  label: string;
  pageBreak: string;
  fonts?: FontStacks;
  /** Changes each time the editor puts the selection in this text (`EditorSession.placed`). */
  placed: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const composed = useRef<TextRange | null>(null);
  const [written, setWritten] = useState(0);
  const paragraphs = block?.paragraphs ?? EMPTY;
  const value = textOf(paragraphs);

  const selection = (range?: AbstractRange): TextSelection => {
    const field = ref.current;
    const at = field && field.ownerDocument.activeElement === field && readRange(field, range);
    if (at) return { blockId: id, ...at };
    return session.selection?.blockId === id ? { ...session.selection } : { blockId: id, start: 0, end: 0 };
  };

  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    const before = (event: InputEvent) => {
      if (event.isComposing || composed.current || !event.cancelable) return;
      event.preventDefault();
      const kind = event.inputType;
      const at = selection(event.getTargetRanges?.()[0]);
      if (kind === 'historyUndo' || kind === 'historyRedo') session.travel(kind === 'historyUndo' ? 'undo' : 'redo');
      else if (kind === 'formatBold' || kind === 'formatItalic' || kind === 'formatUnderline') {
        session.format({ toggle: kind === 'formatBold' ? 'bold' : kind === 'formatItalic' ? 'italic' : 'underline' });
      } else if (kind === 'insertParagraph') session.enter(at);
      else if (kind === 'insertLineBreak') session.replace(at, '\u2028', 'write');
      else if (kind === 'insertText' || kind === 'insertReplacementText') {
        const words = event.data ?? event.dataTransfer?.getData('text/plain');
        if (words) session.replace(at, words, 'write', true);
      } else if (kind.startsWith('delete')) {
        if (at.start === at.end) {
          if (kind.endsWith('Backward')) at.start = caretStop(value, at.start, -1);
          else at.end = caretStop(value, at.end, 1);
        }
        session.replace(at, '', 'delete', kind !== 'deleteByCut');
      }
    };
    field.addEventListener('beforeinput', before);
    return () => field.removeEventListener('beforeinput', before);
  });

  useLayoutEffect(() => {
    const field = ref.current;
    const caret = session.selection;
    if (!field || caret?.blockId !== id || composed.current) return;
    if (session.wantsFocus) {
      session.wantsFocus = false;
      field.focus({ preventScroll: true });
    }
    if (field.ownerDocument.activeElement !== field) return;
    const shown = readRange(field);
    // The same already: left alone, for a selection made backwards goes on from its start.
    if (shown?.start === caret.start && shown.end === caret.end) return;
    placeRange(field, caret);
    // What is written by a script is not followed by the page: the caret is kept in sight here.
    field.ownerDocument.getSelection()?.focusNode?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, [session, id, placed, block, written]);

  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    session.fields.set(field, id);
    session.places.set(id, field);
    return () => { if (session.places.get(id) === field) session.places.delete(id); };
  }, [session, id]);

  // Taken away while the browser composes in it: the editor goes on.
  useLayoutEffect(() => () => { if (composed.current) session.composing = false; }, [session]);

  return (
    <div ref={ref} className={block ? 'ne-text' : 'ne-text ne-gap'} contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
      data-ne-field="" data-block={block?.id}
      onCompositionStart={() => { composed.current = selection(); session.composing = true; }}
      onCompositionEnd={() => {
        const field = ref.current;
        const at = composed.current;
        composed.current = null;
        session.composing = false;
        if (!field || !at) return;
        const { start, end, inserted } = textDifference(value, textOf(fieldParagraphs(field)), at.start);
        session.replace({ blockId: id, start, end }, inserted, 'write', true);
        // Drawn anew, whatever the browser left there.
        setWritten((count) => count + 1);
      }}
      onDrop={(event) => event.preventDefault()}
      onPaste={(event) => {
        event.preventDefault();
        if (!composed.current) session.replace(selection(), event.clipboardData.getData('text/plain'), 'paste');
      }}
      onCopy={(event) => { event.preventDefault(); copy(event.clipboardData, value, selection()); }}
      onCut={(event) => {
        event.preventDefault();
        const at = selection();
        if (composed.current || at.start === at.end) return;
        copy(event.clipboardData, value, at);
        session.replace(at, '', 'delete');
      }}>
      <TextContent key={written} content={block ?? { paragraphs }} listFrom={listFrom} pageBreak={pageBreak} fonts={fonts} />
    </div>
  );
});

function copy(data: DataTransfer, value: string, { start, end }: TextRange) {
  if (start !== end) data.setData('text/plain', value.slice(start, end).replaceAll('\u2028', '\n'));
}
