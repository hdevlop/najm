'use client';

import { DocumentError, openDocument, serializeDocument, type EditorDocument } from 'najm-editor';
import { NDocumentEditor } from 'najm-editor/react';
import 'najm-editor/styles.css';
import { useState } from 'react';
import letter from './letter.json';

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
 */
const first = () => {
  const opened = openDocument(letter);
  if (opened.status !== 'ready') throw new Error(`The sample letter is ${opened.status}`);
  return opened.document;
};

function LetterEditor({ name, locale }: { name: string; locale: string }) {
  const [value, setValue] = useState(first);
  const [readOnly, setReadOnly] = useState(false);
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
      </div>
      {note && <p role="alert" className="mb-2 text-sm text-destructive">{note}</p>}
      <NDocumentEditor value={value} onChange={setValue} readOnly={readOnly} locale={locale} />
    </section>
  );
}

export default function EditorPage() {
  return (
    <main className="flex flex-wrap gap-6 p-6">
      <LetterEditor name="letter-1" locale="en" />
      <LetterEditor name="letter-2" locale="ar" />
    </main>
  );
}
