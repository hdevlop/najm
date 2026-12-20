import type { PasteNotice } from './clipboard/html';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';

/** Says what a paste would lose, before anything is changed. */
export function PasteDialog({ notices, answer, messages: m }: { notices: readonly PasteNotice[]; answer: (yes: boolean) => void; messages: EditorMessages }) {
  const said: Record<PasteNotice, string> = { table: m.pasteTable, objects: m.pasteObjects, simplified: m.pasteSimplified, textOnly: m.pasteTextOnly };
  return (
    <Dialog title={m.pasteTitle} alert onCancel={() => answer(false)}>
      <ul>{notices.map((notice) => <li key={notice}>{said[notice]}</li>)}</ul>
      <div>
        <button type="button" onClick={() => answer(false)}>{m.cancel}</button>
        <button type="button" className="ne-main" autoFocus onClick={() => answer(true)}>{m.pasteAnyway}</button>
      </div>
    </Dialog>
  );
}
