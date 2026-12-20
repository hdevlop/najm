'use client';

import type { EditorDocument, EditorHost } from 'najm-editor';
import type { DocxExtensions, DocxNotice, DocxOmissions, ImportedDocx } from 'najm-editor/docx';
import { NDocumentPages, redrawPicture, type EditorExtension, type NDocumentEditorHandle } from 'najm-editor/react';
import { useEffect, useRef, useState, type RefObject } from 'react';

/** Loaded when a Word file is first asked for, and not with the page. */
const word = () => import('najm-editor/docx');
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

type Proposal = { file: File; into: boolean; read: ImportedDocx };
type Work = { label: string; stop: AbortController };

/**
 * Word files of one letter: one opened is only looked at until it is inserted
 * or takes the letter's place, as one change; nothing of it leaves the browser.
 */
export function WordFiles({ name, locale, value, editor, readOnly, host, extensions, handlers }: {
  name: string; locale: string; value: EditorDocument; editor: RefObject<NDocumentEditorHandle | null>; readOnly: boolean;
  /** The application's blocks, as for the editor, and what they become in Word, loaded when a file is. */
  host?: EditorHost; extensions?: readonly EditorExtension[]; handlers?: () => Promise<DocxExtensions>;
}) {
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [work, setWork] = useState<Work | null>(null);
  const [done, setDone] = useState(0);
  const [note, setNote] = useState('');
  const [written, setWritten] = useState<readonly DocxNotice[]>([]);
  /** What the file would be written without, and of which document: it is only written once that is agreed to, for that one. */
  const [incomplete, setIncomplete] = useState<{ said: string; of: EditorDocument; omissions: DocxOmissions } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  async function run(label: string, task: (options: { signal: AbortSignal; onProgress: (done: number) => void }) => Promise<void>) {
    running.current?.abort();
    const stop = new AbortController();
    running.current = stop;
    setWork({ label, stop }); setDone(0); setNote(''); setWritten([]); setIncomplete(null);
    try {
      await task({ signal: stop.signal, onProgress: (at) => { if (!stop.signal.aborted) setDone(at); } });
    } catch (error) {
      if (!stop.signal.aborted) setNote(error instanceof Error ? error.message : String(error));
    } finally {
      if (running.current === stop) { running.current = null; setWork(null); }
    }
  }

  const open = (file: File, into: boolean) => run('Reading', async (options) => {
    const [{ importDocx }, own] = await Promise.all([word(), handlers?.()]);
    const read = await importDocx(await file.arrayBuffer(), { ...options, host, extensions: own, preparePicture: redrawPicture, ...(into ? { into: value } : {}) });
    options.signal.throwIfAborted();
    setProposal({ file, into, read });
  });

  const save = (leaveOut?: DocxOmissions) => run('Writing', async (options) => {
    const [{ exportDocx, DocxError }, own] = await Promise.all([word(), handlers?.()]);
    let written;
    try {
      written = await exportDocx(value, { ...options, host, extensions: own, title: name, preparePicture: redrawPicture, ...(leaveOut ? { leaveOut } : {}) });
    } catch (error) {
      if (!(error instanceof DocxError) || (error.reason !== 'pictures' && error.reason !== 'locked')) throw error;
      const pictures = error.detail.pictures?.length ?? 0;
      const blocks = error.detail.blocks?.length ?? 0;
      // Everything it would be without, said at once, and agreed to for this document only.
      setIncomplete({ said: [blocks && `${blocks} block${blocks > 1 ? 's' : ''}`, pictures && `${pictures} picture${pictures > 1 ? 's' : ''}`].filter(Boolean).join(' and '), of: value, omissions: error.detail });
      return;
    }
    const { bytes, notices } = written;
    options.signal.throwIfAborted();
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: TYPE }));
    Object.assign(window.document.createElement('a'), { href: url, download: `${name}.docx` }).click();
    URL.revokeObjectURL(url);
    setWritten(notices);
  });

  function accept({ into, read: { document } }: Proposal) {
    const put = editor.current?.run(into ? { type: 'insertContent', content: { blocks: document.blocks } } : { type: 'replaceDocument', document });
    if (put) setProposal(null);
    else setNote('The letter did not take it. Click where it goes, or look at what the editor says.');
  }

  return (
    <div className="mb-2 text-sm">
      <div className="flex flex-wrap items-center gap-4">
        <label className="cursor-pointer underline">
          Open Word
          <input type="file" accept={`${TYPE},.docx,.doc`} className="sr-only" onChange={({ target }) => { if (target.files?.[0]) void open(target.files[0], false); target.value = ''; }} />
        </label>
        <button type="button" className="underline" onClick={() => void save()}>Save Word</button>
        {incomplete && <span role="alert">
          The Word file would be without {incomplete.said} that cannot be put in it.{' '}
          {/* Changed since it was said: asked again, about the document as it is now. */}
          <button type="button" className="underline" onClick={() => void save(incomplete.of === value ? incomplete.omissions : undefined)}>Save without them</button>{' '}
          <button type="button" className="underline" onClick={() => setIncomplete(null)}>Cancel</button>
        </span>}
        {work && <>
          <progress aria-label={work.label} value={done} max={1} />
          <button type="button" className="underline" onClick={() => work.stop.abort()}>Stop</button>
        </>}
      </div>
      {note && <p role="alert" className="mt-1 text-destructive">{note}</p>}
      {written.length > 0 && <Notices notices={written} />}
      {proposal && (
        <div role="region" aria-label="Word file" className="mt-2 rounded border p-3">
          <div className="flex flex-wrap items-center gap-4">
            <strong>{proposal.file.name}</strong>
            <select aria-label="Where it goes" className="rounded border bg-background px-1 py-0.5" value={proposal.into ? 'into' : 'over'} disabled={Boolean(work)} onChange={({ target }) => void open(proposal.file, target.value === 'into')}>
              <option value="over">in the place of the letter</option><option value="into">where the caret is</option>
            </select>
            <button type="button" className="underline disabled:opacity-50" disabled={readOnly || Boolean(work)} onMouseDown={(event) => event.preventDefault()} onClick={() => accept(proposal)}>{proposal.into ? 'Insert' : 'Replace'}</button>
            <button type="button" className="underline" onClick={() => { running.current?.abort(); setProposal(null); }}>Cancel</button>
          </div>
          <Notices notices={proposal.read.notices} />
          <div className="mt-2 max-h-96 overflow-auto"><NDocumentPages value={proposal.read.document} host={host} extensions={extensions} locale={locale} zoom={0.6} /></div>
        </div>
      )}
    </div>
  );
}

/** An application says these in its own words, by `kind`; the package's are for developers. */
function Notices({ notices }: { notices: readonly DocxNotice[] }) {
  return (
    <ul aria-label="What changes" className="mt-2 list-disc ps-5">
      {notices.map(({ kind, severity, count, places, message }) => <li key={kind} data-kind={kind} data-severity={severity}>{message}{count > 1 && ` (${count})`}{places[0]?.near && `: ${places[0].near}`}</li>)}
    </ul>
  );
}
