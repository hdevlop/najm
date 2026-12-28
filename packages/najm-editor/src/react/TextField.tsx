import { memo, useLayoutEffect, useRef, useState } from 'react';
import type { TextBlock } from '../document/model';
import { textOf } from '../document/text';
import type { CellPlace } from '../text/cells';
import { textDifference, type TextRange } from '../text/edit';
import { copyOut, type Paster } from './clipboard/paste';
import { handleInput } from './input';
import { fieldParagraphs, placeRange, readRange } from './selection';
import type { EditorSession } from './session';
import type { Shift } from './measure';
import { TextContent, type ContentOptions } from './TextContent';

const EMPTY = [''];

/**
 * A text being written. The browser only says what it is asked to do: the
 * change is made in the document and the field drawn again from it. While it
 * composes (an accent, Arabic suggestions, a phone's keyboard) it writes in the
 * field itself, and what it wrote is read once it is done.
 */
export const TextField = memo(function TextField({ session, paster, id, block, cell, bare, shift, listFrom, label, options, ready, placed }: {
  session: EditorSession;
  paster: Paster;
  id: string;
  /** None: a place where a text would begin. */
  block?: TextBlock;
  /** The cell whose words these are, in the table `block` is named by. */
  cell?: CellPlace;
  /** Nothing is written in this cell, which has pictures: the place to write stands over them, and takes no room. */
  bare?: boolean;
  /** Where its pages begin. */
  shift?: Shift;
  listFrom?: number;
  label: string;
  options: ContentOptions;
  /** Whether what is written here is read. */
  ready: boolean;
  /** Changes each time the editor puts the selection in this text (`EditorSession.placed`). */
  placed: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const composed = useRef<TextRange | null>(null);
  const [written, setWritten] = useState(0);
  const paragraphs = block?.paragraphs ?? EMPTY;
  const value = textOf(paragraphs);

  const range = (from?: AbstractRange): TextRange => {
    const field = ref.current;
    const at = field && field.ownerDocument.activeElement === field && readRange(field, from);
    return at || session.caretIn(id) || { start: 0, end: 0 };
  };
  const selection = (from?: AbstractRange) => session.inField(id, range(from));

  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    const before = (event: InputEvent) => {
      if (event.isComposing || composed.current || !event.cancelable) return;
      event.preventDefault();
      handleInput(session, event, selection(event.getTargetRanges?.()[0]));
    };
    field.addEventListener('beforeinput', before);
    return () => field.removeEventListener('beforeinput', before);
  });

  useLayoutEffect(() => {
    const field = ref.current;
    const caret = session.caretIn(id);
    if (!field || !caret || composed.current) return;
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
    // Drawn otherwise (the formatting marks shown or hidden): its words are new nodes, the selection put back in them.
  }, [session, id, placed, block, shift, written, options]);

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
    <div ref={ref} className={cell ? 'ne-cell' : block ? 'ne-text' : 'ne-text ne-gap'} contentEditable={ready} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label}
      data-ne-field="" data-block={cell ? undefined : block?.id} data-bare={bare ? '' : undefined} style={shift?.push === undefined ? undefined : { marginTop: shift.push }}
      onCompositionStart={() => { composed.current = range(); session.composing = true; }}
      onCompositionEnd={() => {
        const field = ref.current;
        const at = composed.current;
        composed.current = null;
        session.composing = false;
        if (!field || !at) return;
        const { start, end, inserted } = textDifference(value, textOf(fieldParagraphs(field)), at.start);
        if (inserted || start !== end) session.run({ type: 'insertText', text: inserted, typed: true }, session.inField(id, { start, end }));
        // Drawn anew, whatever the browser left there.
        setWritten((count) => count + 1);
      }}
      onDrop={(event) => event.preventDefault()}
      onPaste={(event) => { event.preventDefault(); if (!composed.current) paster.paste(event.clipboardData, selection()); }}
      onCopy={(event) => { event.preventDefault(); copyOut(session, event.clipboardData, selection()); }}
      onCut={(event) => {
        event.preventDefault();
        const at = selection();
        if (!composed.current && copyOut(session, event.clipboardData, at)) session.run({ type: 'delete' }, at);
      }}>
      <TextContent key={written} content={block ?? { paragraphs }} blockId={cell ? undefined : id} listFrom={listFrom} turns={shift?.turns} {...options} />
    </div>
  );
});
