import { useEffect, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { Dialog } from './Dialog';
import type { PageProblem } from './measure';
import type { EditorMessages } from './messages';
import { NDocumentPages, type NDocumentPagesHandle, type NDocumentPagesProps, type PageLayout } from './Pages';

const SEEN = 0.3;

/**
 * Before printing: the pages as they will be on paper, how many, what they
 * are (« Copie de l'élève »), and what will not print as it should, said
 * before anything is sent. They are the pages asked for when printing was:
 * what is shown in the editor since changes nothing here.
 */
export function PrintPreview({ drawn, label, printer, found, onPrint, onShow, onCancel, messages: m }: {
  drawn: Pick<NDocumentPagesProps, 'value' | 'host' | 'fonts' | 'locale' | 'messages' | 'decoratePage' | 'title' | 'extensions' | 'paragraphMark'>;
  label?: string; printer: Ref<NDocumentPagesHandle>;
  /** What printing itself found. */
  found: readonly PageProblem[] | null;
  onPrint: (anyway: boolean) => void; onShow: (problem: PageProblem) => void; onCancel: () => void; messages: EditorMessages;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<PageLayout | null>(null);
  const [missing, setMissing] = useState<PageProblem[]>([]);
  // A picture that cannot be shown, a block this application does not draw: said before, not only once printing.
  useLayoutEffect(() => {
    const pages = Array.from(box.current?.querySelectorAll('.ne-pages > .ne-page') ?? []);
    setMissing(Array.from(box.current?.querySelectorAll<HTMLElement>('.ne-pages .ne-missing, .ne-pages .ne-unknown') ?? [], (place) => ({
      kind: place.matches('.ne-unknown') ? 'unknownBlock' : 'missingPicture', blockId: place.closest<HTMLElement>('[data-block]')?.dataset.block ?? '', page: Math.max(0, pages.findIndex((page) => page.contains(place))),
    })));
  }, [layout]);
  const problems = found ?? [...(layout?.problems ?? []), ...missing];
  // Sent once: what printing finds gives the choice again.
  const sent = useRef(false);
  const [sending, setSending] = useState(false);
  useEffect(() => { sent.current = false; setSending(false); }, [found]);
  const send = () => { if (sent.current) return; sent.current = true; setSending(true); onPrint(problems.length > 0); };
  const count = layout?.pages.length;
  const words = { tooTall: m.printTooTall, missingPicture: m.printMissing, unknownBlock: m.printUnknown };
  return (
    <Dialog title={m.printPreview} onCancel={onCancel}>
      <div className="ne-print-preview">
        <p className="ne-print-about">
          {label && <strong dir="auto">{label}</strong>}
          <span role="status">{count === undefined ? '' : count === 1 ? m.pageCountOne : m.pageCount.replace('{pages}', String(count))}</span>
        </p>
        <div ref={box} className="ne-print-pages"><NDocumentPages ref={printer} {...drawn} zoom={SEEN} onPages={setLayout} /></div>
        {problems.length > 0 && (
          <div className="ne-note" role="alert">
            <p>{m.printTitle}</p>
            <ul>{problems.map(({ kind, page }, index) => <li key={index}>{words[kind].replace('{page}', String(page + 1))}</li>)}</ul>
          </div>
        )}
      </div>
      <div>
        <button type="button" onClick={onCancel}>{m.cancel}</button>
        {problems.length > 0 && <button type="button" onClick={() => onShow(problems[0])}>{m.show}</button>}
        <button type="button" className="ne-main" autoFocus disabled={count === undefined || sending} onClick={send}>{problems.length ? m.printAnyway : m.print}</button>
      </div>
    </Dialog>
  );
}
