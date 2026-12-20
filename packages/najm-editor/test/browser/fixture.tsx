/**
 * The page the browser checks drive (`run.ts`). Its two imports of the package
 * are given the built files there, and React the version being checked.
 */
import { StrictMode, useRef, useState, version } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { EditorDocument, EditorHost } from '../../src';
import { NDocumentEditor, type DocumentChange, type NDocumentEditorHandle, type NDocumentEditorProps } from '../../src/react';

export interface Shown extends Pick<NDocumentEditorProps, 'readOnly' | 'permissions' | 'locale' | 'messages' | 'toolbar' | 'history' | 'fonts'> {
  value: EditorDocument;
  /** What the host does with a change: keeps it, refuses it, or says nothing and gives the old value back. */
  answer?: 'keep' | 'refuse' | 'ignore';
  limits?: EditorHost['limits'];
  /** The bar is the host's own: one button, and a field of its own. */
  ownBar?: boolean;
}

interface Place { value: EditorDocument; editor: NDocumentEditorHandle; changes: Omit<DocumentChange, 'base'>[]; based: boolean; refused: string[]; set: (value: EditorDocument) => void }
const places: Record<string, Place> = {};
let root: Root | undefined;

const known: EditorHost = { annotations: { 'sample.mark': () => [] } };

function Editor({ name, shown: { value: first, answer = 'keep', limits, ownBar, ...props } }: { name: string; shown: Shown }) {
  const [value, setValue] = useState(first);
  const editor = useRef<NDocumentEditorHandle>(null);
  const [host] = useState<EditorHost>(() => ({ ...known, limits }));
  const place = places[name] ??= { value, editor: null!, changes: [], based: true, refused: [], set: () => {} };
  place.value = value;
  place.set = (next) => flushSync(() => setValue(next));
  return (
    <section id={name}>
      <NDocumentEditor {...props} host={host} value={value}
        ref={(handle) => { editor.current = handle; if (handle) place.editor = handle; }}
        toolbar={ownBar ? (state, commands) => (
          <p className="own"><input aria-label="own" /><button type="button" disabled={!state.text} onClick={() => commands.format({ color: 'c00000' })}>red {String(state.canUndo)}</button></p>
        ) : props.toolbar}
        onRefused={(problems) => place.refused.push(...problems.map((problem) => problem.code))}
        onChange={(next, { base, ...change }) => {
          place.changes.push(change);
          place.based &&= base === value;
          if (answer === 'refuse') return false;
          if (answer === 'keep') setValue(next);
        }} />
    </section>
  );
}

const page = {
  react: version,
  places,
  show(editors: Record<string, Shown>, { strict = false } = {}) {
    page.clear();
    root = createRoot(document.getElementById('root')!);
    const all = <>{Object.entries(editors).map(([name, shown]) => <Editor key={name} name={name} shown={shown} />)}</>;
    flushSync(() => root!.render(strict ? <StrictMode>{all}</StrictMode> : all));
  },
  clear() {
    root?.unmount();
    root = undefined;
    for (const name of Object.keys(places)) delete places[name];
  },
  /** What is on `document` now, for what an editor leaves behind. */
  listeners: 0,
};
export type Page = typeof page;

const { addEventListener, removeEventListener } = document;
const own = ['selectionchange', 'focusin', 'pointerdown', 'mousedown', 'pointerup', 'pointercancel', 'mouseup'];
document.addEventListener = function add(this: Document, ...args: Parameters<typeof addEventListener>) { if (own.includes(args[0])) page.listeners++; addEventListener.apply(this, args); } as typeof addEventListener;
document.removeEventListener = function remove(this: Document, ...args: Parameters<typeof removeEventListener>) { if (own.includes(args[0])) page.listeners--; removeEventListener.apply(this, args); } as typeof removeEventListener;

Object.assign(window, { page });
