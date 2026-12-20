'use client';

import { DocumentError, createDocument, openDocument, serializeDocument, type EditorDocument, type EditorHost } from 'najm-editor';
import { NDocumentEditor, NDocumentPages, type EditorExtension, type NDocumentEditorHandle } from 'najm-editor/react';
import 'najm-editor/styles.css';
import { useRef, useState } from 'react';
import { WordFiles } from '../word';
import { INVOICE_TOTAL, totalDefinition, totalExtension } from './invoiceTotal';
import './invoice.css';

/**
 * An invoice whose totals are a block of this page's own, added to
 * `najm-editor` from outside it. What to look at:
 *
 * 1. **One action.** The ribbon's Insert tab has « Invoice total » (Alt+Shift+T).
 * 2. **The application's block.** Select the totals: their lines, tax and
 *    currency are written in its own fields, summed by its own code, and each
 *    change is one step to undo.
 * 3. **On paper.** The preview and the printer draw the same totals.
 * 4. **Saved and opened again.** Keep it, change it, open it again as kept.
 * 5. **Without the extension.** The same invoice opened where the block is not
 *    known: a placeholder, its data kept whole in the JSON and the next save.
 * 6. **Word.** The totals are a table there, and come back as the block.
 */
type Knowing = { host: EditorHost; extensions?: readonly EditorExtension[] };
const KNOWN: Knowing = { host: { extensions: { [INVOICE_TOTAL]: totalDefinition } }, extensions: [totalExtension] };
const UNKNOWN: Knowing = { host: {} };
/** The Word handlers, loaded with the Word entry when a file is written or read. */
const handlers = () => import('./invoiceWord').then(({ invoiceWord }) => invoiceWord('en'));

const first = (): EditorDocument => createDocument({
  language: 'en',
  page: { size: 'A4', orientation: 'portrait', margins: { top: 20, right: 20, bottom: 20, left: 20 }, header: 'Example Company — Invoice 2026-118', numbers: 'total' },
  blocks: [
    { id: 'head', kind: 'text', paragraphs: ['Invoice', 'Billed to: A customer, 12 Some Street, Casablanca'], layout: [{ index: 0, title: true }] },
    {
      id: 'totals', kind: 'extension', type: INVOICE_TOTAL, version: 1,
      data: { currency: 'MAD', taxPercent: 20, lines: [{ id: 'a', label: 'Design of the brochure', cents: 450000 }, { id: 'b', label: 'Printing, 500 copies', cents: 125050 }] },
    },
    { id: 'end', kind: 'text', paragraphs: ['Payment within 30 days. Thank you.'] },
  ],
});

/** What a server would have kept of the invoice. */
let kept: string | null = null;

export default function InvoicePage() {
  const [known, setKnown] = useState(true);
  const [opened, setOpened] = useState(0);
  const [value, setValue] = useState(first);
  const [previewing, setPreviewing] = useState(false);
  const [note, setNote] = useState('');
  const [savedText, setSavedText] = useState<string | null>(kept);
  const editor = useRef<NDocumentEditorHandle>(null);
  const knowing = known ? KNOWN : UNKNOWN;
  const totals = value.blocks.filter((block) => block.kind === 'extension');

  function reopen(text: string, knows = known) {
    const read = openDocument(text, (knows ? KNOWN : UNKNOWN).host);
    if (read.status !== 'ready') { setNote(read.status === 'newer' ? 'This invoice needs a later version.' : new DocumentError(read.problems).message); return; }
    setValue(read.document); setNote(''); setOpened((count) => count + 1);
  }
  function download() {
    const url = URL.createObjectURL(new Blob([serializeDocument(value)], { type: 'application/json' }));
    Object.assign(window.document.createElement('a'), { href: url, download: 'invoice.json' }).click();
    URL.revokeObjectURL(url);
  }

  return (
    <main className="p-6">
      <div className="mb-2 flex flex-wrap items-center gap-4 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="checkbox" checked={known} onChange={({ target }) => { setKnown(target.checked); reopen(serializeDocument(value), target.checked); }} />
          With the invoice extension
        </label>
        <button type="button" className="underline" onClick={() => { kept = serializeDocument(value); setSavedText(kept); }}>Save</button>
        <button type="button" className="underline disabled:opacity-50" disabled={!savedText} onClick={() => savedText && reopen(savedText)}>Open again as saved</button>
        <output className="font-medium">{savedText === null ? 'not saved' : savedText === serializeDocument(value) ? 'saved' : 'changed'}</output>
        <button type="button" className="underline" onClick={download}>Download JSON</button>
        <label className="cursor-pointer underline">
          Open JSON
          <input type="file" accept="application/json,.json" className="sr-only" onChange={({ target }) => { const file = target.files?.[0]; target.value = ''; if (file) void file.text().then((text) => reopen(text)); }} />
        </label>
        <label className="flex items-center gap-1.5"><input type="checkbox" checked={previewing} onChange={({ target }) => setPreviewing(target.checked)} />Preview</label>
      </div>
      {note && <p role="alert" className="mb-2 text-sm text-destructive">{note}</p>}
      <WordFiles name="invoice" locale="en" value={value} editor={editor} readOnly={false} host={knowing.host} extensions={knowing.extensions} handlers={known ? handlers : undefined} />
      <NDocumentEditor key={`${known}-${opened}`} ref={editor} value={value} host={knowing.host} extensions={knowing.extensions} ribbon title="invoice"
        onChange={(next) => { setNote(''); setValue(next); }}
        onRefused={({ reason, problems }) => setNote(`Not done: ${reason}. ${problems.map((problem) => problem.message).join(' ')}`)} />
      <details className="mt-4 text-sm">
        <summary>The totals as the document keeps them</summary>
        <pre aria-label="Kept totals" className="overflow-auto">{JSON.stringify(totals, null, 2)}</pre>
      </details>
      {previewing && <NDocumentPages value={value} host={knowing.host} extensions={knowing.extensions} locale="en" zoom={0.7} className="mt-6" />}
    </main>
  );
}
