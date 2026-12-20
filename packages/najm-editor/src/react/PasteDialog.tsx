import { useEffect, useId, useRef } from 'react';
import type { PasteNotice } from './clipboard/html';
import type { EditorMessages } from './messages';

/** Says what a paste would lose, before anything is changed. */
export function PasteDialog({ notices, answer, messages: m }: { notices: readonly PasteNotice[]; answer: (yes: boolean) => void; messages: EditorMessages }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element?.open) element?.showModal();
    return () => element?.close();
  }, []);
  const said: Record<PasteNotice, string> = { table: m.pasteTable, objects: m.pasteObjects, simplified: m.pasteSimplified, textOnly: m.pasteTextOnly };
  return (
    <dialog ref={dialog} className="ne-dialog" role="alertdialog" aria-labelledby={title} onCancel={(event) => { event.preventDefault(); answer(false); }}
      // Its keys are its own, not the document's.
      onKeyDown={(event) => event.stopPropagation()}>
      <p id={title}>{m.pasteTitle}</p>
      <ul>{notices.map((notice) => <li key={notice}>{said[notice]}</li>)}</ul>
      <div>
        <button type="button" onClick={() => answer(false)}>{m.cancel}</button>
        <button type="button" className="ne-main" autoFocus onClick={() => answer(true)}>{m.pasteAnyway}</button>
      </div>
    </dialog>
  );
}
