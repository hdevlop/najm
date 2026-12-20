import { useLayoutEffect, useRef } from 'react';
import { isGapSelection, isTextSelection } from '../document/selection';
import { copyOut, type Paster } from './clipboard/paste';
import { handleInput } from './input';
import type { EditorSession } from './session';

/**
 * Where the keyboard is while several blocks, a thing or cells are selected:
 * each text is a field of its own, which no browser selects past. It is not
 * seen; what it stands for is said. What is typed, composed or pasted here
 * takes the selection's place.
 */
export function RangeField({ session, paster, label, placed }: { session: EditorSession; paster: Paster; label: string; placed: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const held = () => { const { selection } = session; return selection && !isTextSelection(selection) && !isGapSelection(selection) ? selection : null; };

  useLayoutEffect(() => {
    const field = ref.current;
    if (!field) return;
    session.holder = field;
    const before = (event: InputEvent) => {
      if (event.isComposing || composing.current || !event.cancelable) return;
      event.preventDefault();
      if (held()) handleInput(session, event, session.selection);
    };
    field.addEventListener('beforeinput', before);
    return () => { field.removeEventListener('beforeinput', before); if (session.holder === field) session.holder = null; };
  });

  useLayoutEffect(() => {
    if (!held() || !session.wantsFocus || composing.current) return;
    session.wantsFocus = false;
    session.hold();
  }, [session, placed]);

  return (
    <div ref={ref} className="ne-holder" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label={label} tabIndex={-1} spellCheck={false}
      // A phone opens no keyboard over what is being chosen.
      inputMode="none"
      onCompositionStart={() => { composing.current = true; session.composing = true; }}
      onCompositionEnd={(event) => {
        composing.current = false;
        session.composing = false;
        if (!event.data || !held() || !session.run({ type: 'insertText', text: event.data })) session.hold();
      }}
      onDrop={(event) => event.preventDefault()}
      onPaste={(event) => { event.preventDefault(); if (!composing.current && held()) paster.paste(event.clipboardData, session.selection); }}
      onCopy={(event) => { event.preventDefault(); if (held()) copyOut(session, event.clipboardData, session.selection); }}
      onCut={(event) => { event.preventDefault(); if (!composing.current && held() && copyOut(session, event.clipboardData, session.selection)) session.run({ type: 'delete' }); }} />
  );
}
