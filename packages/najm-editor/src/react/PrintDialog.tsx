import { Dialog } from './Dialog';
import type { PageProblem } from './measure';
import type { EditorMessages } from './messages';

/** Says what will not be on paper as it should, before anything is sent to the printer. */
export function PrintDialog({ problems, onPrint, onShow, onCancel, messages: m }: { problems: readonly PageProblem[]; onPrint: () => void; onShow: () => void; onCancel: () => void; messages: EditorMessages }) {
  return (
    <Dialog title={m.printTitle} alert onCancel={onCancel}>
      <ul>{problems.map(({ kind, page }, index) => <li key={index}>{{ tooTall: m.printTooTall, missingPicture: m.printMissing, unknownBlock: m.printUnknown }[kind].replace('{page}', String(page + 1))}</li>)}</ul>
      <div>
        <button type="button" onClick={onCancel}>{m.cancel}</button>
        <button type="button" onClick={onPrint}>{m.printAnyway}</button>
        <button type="button" className="ne-main" autoFocus onClick={onShow}>{m.show}</button>
      </div>
    </Dialog>
  );
}
