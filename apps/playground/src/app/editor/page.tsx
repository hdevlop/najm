'use client';

import { DocumentError, keepHistory, openDocument, openHistory, serializeDocument, type EditorDocument, type HistoryKey } from 'najm-editor';
import { NDocumentEditor, NDocumentPages, useAutosave, type NDocumentEditorHandle } from 'najm-editor/react';
import 'najm-editor/styles.css';
import Link from 'next/link';
import { useRef, useState } from 'react';
import letter from './letter.json';
import { WordFiles } from './word';

/**
 * A letter edited with `najm-editor` alone: no account, database or provider
 * of this app is used. What to look at:
 *
 * 1. **Two editors, the same block ids.** Bold a word in one and type Arabic
 *    in the other: each has its own caret, shortcuts and undo.
 * 2. **JSON and back.** Download a letter, change it, open the file again.
 * 3. **Read only.** The same drawing, where nothing writes.
 * 4. **Three languages apart.** The right editor's own words are in Arabic,
 *    its document stays French, and each paragraph goes its own way.
 * 5. **What goes wrong.** Refuse the edits, make the saves fail or answer late:
 *    nothing written is lost, and the status says only what is true.
 * 6. **Undo after opening again.** It goes on from the document as it was saved.
 * 7. **Tables and pictures.** Insert both, write in the cells, drag the thing by its
 *    grip or with Alt and the arrows, take a column by its line, crop a picture.
 * 8. **Pages.** Write past the foot of a page, turn the sheet on its side, open
 *    the preview beside the editor: the same pages, and the same in the PDF.
 * 9. **Word.** Save the letter for Word, change it there, open it again: what
 *    changes is said, and nothing is until you replace or insert. One undo takes it back.
 */
const first = () => {
  const opened = openDocument(letter);
  if (opened.status !== 'ready') throw new Error(`The sample letter is ${opened.status}`);
  return opened.document;
};

/** A server for the page alone: what it kept of each letter, and its steps beside it, as a browser's own storage would. */
const kept = new Map<string, { text: string; revision: number; steps: string }>();
const keyOf = (name: string, revision: number): HistoryKey => ({ scope: { app: 'playground', account: 'nobody', owner: 'editor', document: name }, revision: String(revision) });
type Server = 'answers' | 'waits' | 'fails';

function Letter(props: { name: string; locale: string }) {
  const [opened, setOpened] = useState(0);
  return <LetterEditor key={opened} {...props} reopen={() => setOpened(opened + 1)} />;
}

function LetterEditor({ name, locale, reopen }: { name: string; locale: string; reopen: () => void }) {
  const [start] = useState(() => {
    const saved = kept.get(name);
    const opened = saved && openDocument(saved.text);
    if (!saved || opened?.status !== 'ready') return { document: first(), steps: null };
    return { document: opened.document, steps: openHistory(saved.steps, keyOf(name, saved.revision)) };
  });
  const [value, setValue] = useState(start.document);
  const editor = useRef<NDocumentEditorHandle>(null);
  const [server, setServer] = useState<Server>('answers');
  const [refusing, setRefusing] = useState(false);
  const [waiting, setWaiting] = useState<(() => void)[]>([]);
  const { status, dirty, flush } = useAutosave(value, async (document) => {
    // The steps of the document that is sent, not of what is written before the answer.
    const steps = editor.current!.getHistory();
    if (server === 'fails') throw new Error('The server did not answer');
    if (server === 'waits') await new Promise<void>((answer) => setWaiting((all) => [...all, answer]));
    const revision = (kept.get(name)?.revision ?? 0) + 1;
    kept.set(name, { text: serializeDocument(document), revision, steps: keepHistory(steps, keyOf(name, revision)) });
  });
  const [readOnly, setReadOnly] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [note, setNote] = useState('');

  function download(document: EditorDocument) {
    const url = URL.createObjectURL(new Blob([serializeDocument(document)], { type: 'application/json' }));
    Object.assign(window.document.createElement('a'), { href: url, download: `${name}.json` }).click();
    URL.revokeObjectURL(url);
  }

  async function open(file: File) {
    const opened = openDocument(await file.text());
    if (opened.status === 'ready') setValue(opened.document);
    setNote(opened.status === 'ready' ? '' : opened.status === 'newer' ? 'This letter needs a later version.' : new DocumentError(opened.problems).message);
  }

  return (
    <section aria-label={name} className="min-w-0 flex-1 basis-96">
      <div className="mb-2 flex flex-wrap items-center gap-4 text-sm">
        <button type="button" className="underline" onClick={() => download(value)}>Download JSON</button>
        <label className="cursor-pointer underline">
          Open JSON
          <input type="file" accept="application/json,.json" className="sr-only" onChange={({ target }) => { if (target.files?.[0]) void open(target.files[0]); target.value = ''; }} />
        </label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={readOnly} onChange={({ target }) => setReadOnly(target.checked)} />Read only</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={previewing} onChange={({ target }) => setPreviewing(target.checked)} />Preview</label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={refusing} onChange={({ target }) => setRefusing(target.checked)} />Refuse edits</label>
        <label className="flex items-center gap-1.5">
          Saving
          <select className="rounded border bg-background px-1 py-0.5" value={server} onChange={({ target }) => setServer(target.value as Server)}>
            <option value="answers">answers</option><option value="waits">answers late</option><option value="fails">fails</option>
          </select>
        </label>
        <output className="font-medium">{status}</output>
        {status === 'failed' && <button type="button" className="underline" onClick={() => void flush()}>Try again</button>}
        {waiting.length > 0 && <button type="button" className="underline" onClick={() => { waiting.forEach((answer) => answer()); setWaiting([]); }}>Answer now</button>}
        <button type="button" className="underline disabled:opacity-50" disabled={dirty} onClick={reopen}>Open again as saved</button>
      </div>
      {note && <p role="alert" className="mb-2 text-sm text-destructive">{note}</p>}
      <WordFiles name={name} locale={locale} value={value} editor={editor} readOnly={readOnly} />
      <NDocumentEditor ref={editor} value={value} readOnly={readOnly} locale={locale} title={name} history={start.steps ? { start: start.steps } : undefined}
        onChange={(next) => { if (refusing) { setNote('This edit was refused.'); return false; } setNote(''); setValue(next); }}
        onRefused={({ reason, problems }) => setNote(`Not done: ${reason}. ${problems.map((problem) => problem.message).join(' ')}`)} />
      {previewing && <NDocumentPages value={value} locale={locale} zoom={0.7} className="mt-6" />}
    </section>
  );
}

export default function EditorPage() {
  return (
    <main className="flex flex-wrap gap-6 p-6">
      <p className="w-full text-sm">
        The letter · <Link href="/editor/write" className="underline">Writing screen</Link> · <Link href="/editor/documents" className="underline">Several documents</Link> · <Link href="/editor/invoice" className="underline">The invoice</Link>
      </p>
      <Letter name="letter-1" locale="en" />
      <Letter name="letter-2" locale="ar" />
    </main>
  );
}
