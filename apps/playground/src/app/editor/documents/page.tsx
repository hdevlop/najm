'use client';

import { createDocument, openDocument, serializeDocument, type EditorDocument, type EditorHost, type ExtensionDefinition, type Json } from 'najm-editor';
import { NDocumentEditor, useAutosave, type EditorExtension, type ExtensionViewProps, type NDocumentEditorHandle } from 'najm-editor/react';
import 'najm-editor/styles.css';
import Link from 'next/link';
import { useRef, useState } from 'react';

/**
 * Several documents in one editor, as an app that lists papers and opens one
 * at a time. What to look at:
 *
 * 1. **Switching.** Write in the pupil's copy, open the key: undo there never
 *    brings back the copy's words, and Page setup left open closes.
 * 2. **Saving late.** Set the server to « answers late », write, switch, come
 *    back: the saves arrive in order, and the server's older copy is not saved
 *    over what was written (the yellow note offers it back).
 * 3. **Saving fails.** Set it to « fails », write, switch and come back: the
 *    status says so, and « Try again » sends it.
 * 4. **Undo, then leave.** Write, undo before the save answers, switch: the
 *    undo is saved too.
 * 5. **Saving off.** Write, turn saving off while a save is on its way: what was
 *    written is still sent; what is written after waits for « Save now ».
 * 6. **Printing.** « Print the copy, then open the key »: the pupil's copy is
 *    printed, never the key shown meanwhile.
 * 7. **A late answer.** In the grey box, « Fill in after 3 s », then switch: the
 *    other document is not changed.
 * 8. **An editor gone.** With « a new editor for each document », keep the
 *    handle, switch, then use it: nothing happens.
 */
type Id = 'pupil' | 'key' | 'letter';
const NAMES: Record<Id, string> = { pupil: 'Pupil’s copy', key: 'Answer key', letter: 'Letter' };

// ---- A block of this page's own, which answers late -------------------------
const LATE = 'playground.late';
const lateDefinition: ExtensionDefinition = {
  version: 1,
  check: (data) => (typeof data === 'object' && data !== null && !Array.isArray(data) && typeof data.text === 'string' ? [] : [{ message: 'must have a text' }]),
  text: (data) => String((data as { text: string }).text),
};
/** Where the page hears what the late box was told. */
const heard = { say: (_: string) => {} };
function LateView({ data, mode, update }: ExtensionViewProps) {
  const { text } = data as { text: string };
  const [waiting, setWaiting] = useState(false);
  function later() {
    setWaiting(true);
    setTimeout(() => {
      setWaiting(false);
      const done = update({ text: `Filled in at ${new Date().toLocaleTimeString()}` } as Json);
      heard.say(done ? 'The late answer was written in its own document.' : 'A late answer came after its document was left: refused, nothing changed.');
    }, 3000);
  }
  return (
    <div className="rounded border border-dashed bg-muted/40 p-2 text-sm">
      {text}
      {mode === 'edit' && <button type="button" className="ms-3 underline disabled:opacity-50" disabled={waiting} onClick={later}>{waiting ? 'Filling in, 3 s…' : 'Fill in after 3 s'}</button>}
    </div>
  );
}
const HOST: EditorHost = { extensions: { [LATE]: lateDefinition } };
const EXTENSIONS: readonly EditorExtension[] = [{ type: LATE, label: 'Late box', render: (props) => <LateView {...props} /> }];

// ---- The documents, with the same block ids on purpose -------------------------
const firstOf = (id: Id): EditorDocument => createDocument({
  language: 'fr',
  page: { size: 'A4', orientation: 'portrait', header: NAMES[id], numbers: 'total' },
  blocks: [
    { id: 'title', kind: 'text', paragraphs: [id === 'letter' ? 'Lettre aux parents' : 'Contrôle de mathématiques'], layout: [{ index: 0, title: true }] },
    { id: 'body', kind: 'text', paragraphs: id === 'letter' ? ['Chers parents,', 'La sortie aura lieu vendredi.'] : id === 'key' ? ['1. 6 × 7 = 42', '2. 1/2 + 1/4 = 3/4'] : ['1. 6 × 7 = ……', '2. 1/2 + 1/4 = ……'] },
    { id: 'late', kind: 'extension', type: LATE, version: 1, data: { text: `Note for ${NAMES[id]}` } },
  ],
}, HOST);

/** What a server keeps of each document, as text, and how many times it was saved. */
const server = new Map<Id, { text: string; saves: number }>();
const fromServer = (id: Id): EditorDocument => {
  const kept = server.get(id);
  const read = kept && openDocument(kept.text, HOST);
  return read?.status === 'ready' ? read.document : firstOf(id);
};
const wordsOf = (document: EditorDocument) => document.blocks.flatMap((block) => (block.kind === 'text' ? block.paragraphs : [])).join(' · ');
/** The end of its words, where they are usually written. */
const endOf = (document: EditorDocument, most = 60) => { const words = wordsOf(document); return words.length > most ? `…${words.slice(-most)}` : words; };
type Answer = 'answers' | 'late' | 'fails';

export default function DocumentsPage() {
  const [id, setId] = useState<Id>('pupil');
  const [value, setValue] = useState(() => fromServer('pupil'));
  const [remount, setRemount] = useState(false);
  const [saving, setSaving] = useState(true);
  const [answer, setAnswer] = useState<Answer>('answers');
  const answering = useRef(answer);
  answering.current = answer;
  const [waiting, setWaiting] = useState<(() => void)[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [, setServerSeen] = useState(0);
  const editor = useRef<NDocumentEditorHandle>(null);
  const kept = useRef<NDocumentEditorHandle | null>(null);
  const say = (line: string) => setLog((all) => [`${new Date().toLocaleTimeString()} ${line}`, ...all].slice(0, 30));
  heard.say = say;

  // The `save` of this draw is the shown document's: an edit goes to its own document only.
  const { status, dirty, flush, draft } = useAutosave(value, async (document) => {
    const name = NAMES[id];
    say(`${name}: sending « ${endOf(document)} »`);
    if (answering.current === 'late') await new Promise<void>((done) => setWaiting((all) => [...all, done]));
    if (answering.current === 'fails') { say(`${name}: the server did not answer`); throw new Error('The server did not answer'); }
    server.set(id, { text: serializeDocument(document, HOST), saves: (server.get(id)?.saves ?? 0) + 1 });
    setServerSeen((count) => count + 1);
    say(`${name}: kept`);
  }, { key: id, enabled: saving, delay: 600 });

  function open(next: Id) {
    if (next === id) return;
    setId(next);
    setValue(fromServer(next));
  }

  return (
    <main className="p-6">
      <p className="mb-3 text-sm">
        <Link href="/editor" className="underline">The letter</Link> · <Link href="/editor/invoice" className="underline">The invoice</Link> · Several documents
      </p>
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        {(Object.keys(NAMES) as Id[]).map((each) => (
          <button key={each} type="button" aria-pressed={each === id} onClick={() => open(each)}
            className={`rounded border px-2 py-1 ${each === id ? 'bg-primary text-primary-foreground' : ''}`}>{NAMES[each]}</button>
        ))}
        <label className="ms-4 flex items-center gap-1.5"><input type="checkbox" checked={remount} onChange={({ target }) => setRemount(target.checked)} />A new editor for each document (<code>key</code>)</label>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-1.5">
          Server
          <select className="rounded border bg-background px-1 py-0.5" value={answer} onChange={({ target }) => setAnswer(target.value as Answer)}>
            <option value="answers">answers</option><option value="late">answers late</option><option value="fails">fails</option>
          </select>
        </label>
        {waiting.length > 0 && <button type="button" className="underline" onClick={() => { const [first, ...rest] = waiting; setWaiting(rest); first(); }}>Answer the oldest ({waiting.length})</button>}
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={saving} onChange={({ target }) => setSaving(target.checked)} />Saving by itself</label>
        <output className="font-medium">{status}{dirty ? ' · not all saved' : ''}</output>
        {(status === 'failed' || (!saving && dirty)) && <button type="button" className="underline" onClick={() => void flush().then((done) => say(done ? 'Everything is saved' : 'Not saved yet'))}>{status === 'failed' ? 'Try again' : 'Save now'}</button>}
        <button type="button" className="underline" onClick={() => void editor.current?.print().then((done) => say(done ? 'Printed' : 'Not printed'))}>Print</button>
        <button type="button" className="underline disabled:opacity-50" disabled={id !== 'pupil'}
          onClick={() => { void editor.current?.print().then((done) => say(done ? 'Printed: look, it is the pupil’s copy' : 'Not printed')); open('key'); }}>
          Print the copy, then open the key
        </button>
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-4 text-sm">
        <button type="button" className="underline" onClick={() => { kept.current = editor.current; say(`Kept the handle of the editor showing ${NAMES[id]}`); }}>Keep this editor’s handle</button>
        <button type="button" className="underline disabled:opacity-50" disabled={!kept.current}
          onClick={() => { const handle = kept.current!; say(`The kept handle: undo ${handle.undo()}, write ${handle.insertText('!')}`); void handle.print().then((done) => say(`The kept handle: print ${done}`)); }}>
          Use the kept handle
        </button>
      </div>
      {draft && (
        <p role="status" className="mb-2 rounded bg-yellow-100 p-2 text-sm text-yellow-950">
          The server’s copy is older than what was written here. <button type="button" className="underline" onClick={() => setValue(draft)}>Show what was written</button>
        </p>
      )}
      <div className="flex flex-wrap gap-6">
        <div className="min-w-0 flex-1 basis-[40rem]">
          <NDocumentEditor key={remount ? id : 'one'} ref={editor} documentId={id} value={value} host={HOST} extensions={EXTENSIONS} ribbon title={NAMES[id]}
            onChange={(next) => setValue(next)} onRefused={({ reason }) => say(`Not done: ${reason}`)} />
        </div>
        <aside className="w-80 shrink-0 text-sm">
          <h2 className="font-medium">What the server keeps</h2>
          <ul className="mb-4 mt-1 space-y-1">
            {(Object.keys(NAMES) as Id[]).map((each) => {
              const kept = server.get(each);
              return <li key={each}><b>{NAMES[each]}</b> {kept ? `(${kept.saves} saves) ${endOf(fromServer(each), 80)}` : '— not saved yet'}</li>;
            })}
          </ul>
          <h2 className="font-medium">What happened</h2>
          <ol className="mt-1 space-y-0.5 font-mono text-xs">{log.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}</ol>
        </aside>
      </div>
    </main>
  );
}
