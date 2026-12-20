import { createDocument, openDocument, serializeDocument, type EditorDocument, type EditorHost } from 'najm-editor';
import { NDocumentEditor, type NDocumentEditorHandle } from 'najm-editor/react';
import 'najm-editor/styles.css';
import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { TOTAL, totalDefinition, totalExtension } from './invoice';
import './page.css';

/**
 * A letter with an invoice total, edited, kept in this browser, printed and
 * saved for Word. No provider, framework or server: React and the package.
 */
const host: EditorHost = { extensions: { [TOTAL]: totalDefinition } };
const extensions = [totalExtension];
const KEY = 'najm-editor-example';

const first = () => createDocument({
  language: 'en',
  blocks: [
    { id: 'title', kind: 'text', paragraphs: ['Order of supplies', 'Please deliver before Friday. A discount of 3/4 applies.'], layout: [{ index: 0, title: true }] },
    { id: 'total', kind: 'extension', type: TOTAL, version: 1, data: { currency: 'EUR', lines: [{ id: 'a', label: 'Paper', cents: 1250 }, { id: 'b', label: 'Ink', cents: 899 }] } },
    { id: 'end', kind: 'text', paragraphs: ['Best regards'] },
  ],
});
function opened(): EditorDocument {
  const kept = localStorage.getItem(KEY);
  const read = kept ? openDocument(kept, host) : null;
  return read?.status === 'ready' ? read.document : first();
}

function App() {
  const [value, setValue] = useState(opened);
  const [saved, setSaved] = useState(() => localStorage.getItem(KEY));
  const [note, setNote] = useState('');
  const editor = useRef<NDocumentEditorHandle>(null);

  async function saveWord() {
    // The Word conversion is loaded now, not with the page.
    const { exportDocx } = await import('najm-editor/docx');
    const { bytes, notices } = await exportDocx(value, { host, title: 'Order' });
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
    Object.assign(document.createElement('a'), { href: url, download: 'order.docx' }).click();
    URL.revokeObjectURL(url);
    setNote(notices.map((notice) => notice.message).join(' '));
  }

  return (
    <main>
      <nav>
        <button type="button" onClick={() => { localStorage.setItem(KEY, serializeDocument(value)); setSaved(serializeDocument(value)); }}>Save</button>
        <button type="button" onClick={() => location.reload()}>Reopen</button>
        <button type="button" onClick={() => void editor.current?.print()}>Print</button>
        <button type="button" onClick={() => void saveWord()}>Save for Word</button>
        <output>{saved === serializeDocument(value) ? 'saved' : 'not saved'}</output>
      </nav>
      {note && <p role="status">{note}</p>}
      <NDocumentEditor ref={editor} value={value} onChange={setValue} host={host} extensions={extensions} ribbon locale="en" title="Order" />
    </main>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
