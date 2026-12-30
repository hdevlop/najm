/**
 * The page the browser checks drive (`run.ts`). Its two imports of the package
 * are given the built files there, and React the version being checked.
 */
import { StrictMode, useRef, useState, version } from 'react';
import { flushSync } from 'react-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { EditorDocument, EditorHost } from '../../src';
import { keepHistory, openHistory, type HistoryKey } from '../../src';
import { redrawPicture, type HostWords } from '../../src/react';
import { importDocx } from '../../src/docx';
import { NDocumentEditor, NDocumentPages, useAutosave, type EditorExtension, type Autosave, type DocumentChange, type NDocumentEditorHandle, type NDocumentEditorProps, type NDocumentPagesHandle, type NDocumentPagesProps, type PageLayout } from '../../src/react';

export interface Shown extends Pick<NDocumentEditorProps, 'readOnly' | 'permissions' | 'locale' | 'messages' | 'toolbar' | 'ribbon' | 'fonts' | 'find' | 'view' | 'zoom' | 'title' | 'documentId' | 'layout' | 'status' | 'styles' | 'ruler' | 'marks' | 'outline'> {
  value: EditorDocument;
  /** The room it is given, in pixels, for `layout: 'fill'`. */
  height?: number;
  /** The editor drawn anew for each document, as `key={documentId}` does. */
  remount?: boolean;
  /** What the host does with a change: keeps it, refuses it, or says nothing and gives the old value back. */
  answer?: 'keep' | 'refuse' | 'ignore';
  limits?: EditorHost['limits'];
  history?: { steps?: number; pause?: number };
  /** The host keeps the steps itself. */
  ownSteps?: boolean;
  /** Steps kept from before, and what they are of. */
  kept?: { text: string; key: HistoryKey };
  /** What the host answers when a paste loses something; with none, the editor asks. */
  confirm?: boolean;
  /** Pictures go to a store of the host's, which waits for `stored` to be called. */
  store?: boolean;
  /** Saved as it is written: each save waits for its answer, in `saves`. */
  saving?: { delay?: number; maxWait?: number };
  math?: boolean;
  /** The host draws a word across each page. */
  mark?: boolean;
  /** The host marks the paragraphs it noted (`sample.mark`), in brackets. */
  noted?: boolean;
  /** The host wants no running header on the first page. */
  plainFirst?: boolean;
  /** The text `words` goes with the host's block `box` (`goesWith`). */
  beside?: boolean;
  /** The bar is the host's own: one button, and a field of its own. */
  ownBar?: boolean;
  /** The host draws its boxes, and adds their tools. */
  /** The host's boxes; `grouped`: their tools in groups, a number among them. */
  extended?: boolean | 'grouped' | 'tabbed';
  /** The words typed in a box's field are the host's, given to the ribbon (`words`): each command run on them is in `ran`. */
  hosted?: boolean;
  /** A File menu of the host's: its actions, and its recent documents and templates when said. Each one run is in `ran`. */
  fileMenu?: { recent?: boolean; templates?: boolean; print?: boolean };
  /** Checks of the host's in the Review tab, run into `ran`. */
  checks?: boolean;
}

interface Place { layouts: PageLayout[]; value: EditorDocument; editor: NDocumentEditorHandle; changes: Omit<DocumentChange, 'base'>[]; based: boolean; refused: string[]; set: (value: EditorDocument) => void; asked: string[]; stored: (() => void)[]; released: string[]; saves: { value: EditorDocument; answer: (kept: boolean) => void }[]; ran: string[]; autosave?: Autosave; keep: (key: HistoryKey) => string; setHost: (more: Partial<EditorHost>) => void; setDocument: (id: string, value: EditorDocument) => void; setView: (view: Shown['view']) => void }
const DOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const places: Record<string, Place> = {};
let root: Root | undefined;

const known: EditorHost = {
  annotations: { 'sample.mark': () => [] },
  extensions: { 'sample.box': { version: 1, check: () => [], text: (data) => `[${(data as { label: string }).label}]`, removable: (data) => (data as { label: string }).label !== 'fixed' } },
};

type Box = { label: string };
/** The host's boxes: a label, a field for it while one is selected, and a view that fails on « boom ». */
const BOXES: readonly EditorExtension[] = [{
  type: 'sample.box',
  label: 'Box',
  render: ({ data, mode, selected, update }) => {
    const { label } = data as Box;
    if (label === 'boom') throw new Error('The box cannot be drawn');
    // Kept, to be called late, as an answer from a server would: the editing view's, not the pages'.
    if (mode === 'edit') page.boxUpdates[label] = update;
    return (
      <div className="box-view" data-mode={mode} style={{ border: '1px solid', padding: 4 }}>
        <b>{label}</b>
        {selected && mode === 'edit' && <input aria-label="Box label" value={label} onChange={({ target }) => update({ label: target.value }, 'label')} />}
      </div>
    );
  },
  tools: [
    { id: 'insert', label: 'Insert a box', shortcut: 'Alt+Shift+B', run: (editor) => { editor.run({ type: 'insertContent', content: { blocks: [{ id: 'new', kind: 'extension', type: 'sample.box', version: 1, data: { label: 'new' } }] } }); } },
    {
      id: 'shout', label: 'Shout', tab: 'selected', enabled: (state) => Boolean(state.extension),
      run: (editor, { extension }) => { if (extension) editor.run({ type: 'extension', blockId: extension.blockId, data: { label: (extension.data as Box).label.toUpperCase() } }); },
    },
  ],
}];

/** The same boxes, their tools in the groups they name: `total` is a number, kept as the box's label. */
const GROUPED: readonly EditorExtension[] = BOXES.map((box) => {
  const size = (state: { extension: { data: unknown } | null }) => (state.extension ? Number((state.extension.data as Box).label) : null);
  const plain = (id: string, group: string, caption?: string | null) => ({ id, label: `${id} the box`, caption, icon: <i>{id.slice(0, 1)}</i>, group, tab: 'selected' as const, run: () => { places.a.ran.push(id); } });
  return {
    ...box, tools: [
      plain('Fill', 'Content'), plain('Empty', 'Content'), plain('Colour', 'Content', null),
      {
        id: 'size', label: 'Size of the box', caption: 'Size', group: 'Settings', tab: 'selected',
        number: (state) => { const value = size(state); return value === null ? null : { value, min: 0, max: 20, step: 0.5, less: 'Smaller box', more: 'Larger box' }; },
        run: (editor, { extension }, asked) => { if (extension && asked) { places.a.ran.push(asked.typed ? 'typed' : 'stepped'); editor.run({ type: 'extension', blockId: extension.blockId, data: { label: String(asked.value) } }); } },
      },
      plain('Options', 'Settings'), plain('Copy', 'Arrange'), plain('Move', 'Arrange'), plain('Store', 'Arrange', 'Keep'), plain('Remove', 'Box'),
    ],
  };
});

/** The same boxes, their tools on a tab of the host's own, always there: those of the box selected, and what puts one on the page. */
const TABBED: readonly EditorExtension[] = BOXES.map((box) => ({
  ...box, tab: 'host:work' as const, tools: [
    { ...box.tools![0], tab: 'host:work' as const, group: 'Structure' },
    { id: 'count', label: 'Count', tab: 'host:work' as const, group: 'Content', run: () => { places.a.ran.push('count'); } },
    { id: 'plain', label: 'Plain', tab: 'host:work' as const, run: () => { places.a.ran.push('plain'); } },
    { ...box.tools![1], group: 'Content' },
  ],
}));

function Editor({ name, shown: { value: first, documentId: firstId, answer = 'keep', limits, ownBar, ownSteps, kept, confirm, store, saving, math, plainFirst, beside, mark, noted, extended, remount, height, fileMenu, checks, hosted, ...props } }: { name: string; shown: Shown }) {
  const [value, setValue] = useState(first);
  const [documentId, setDocumentId] = useState(firstId);
  const editor = useRef<NDocumentEditorHandle>(null);
  const [host, setHost] = useState<EditorHost>(() => ({ ...known, limits, math, ...(beside ? { goesWith: (id: string) => (id === 'words' ? 'box' : null) } : {}), ...(plainFirst ? { firstPageHeader: false } : {}), ...(store ? { resolveAsset: (src: string) => (src === 'stored:gone' ? 'data:image/png;base64,AAAA' : src.startsWith('stored:') ? DOT : src.startsWith('data:') ? src : null) } : {}) }));
  const [steps, setSteps] = useState({ past: [] as EditorDocument[], future: [] as EditorDocument[] });
  const [start] = useState(() => kept && openHistory(kept.text, kept.key, host));
  const place: Place = places[name] ??= { layouts: [], value, editor: null!, changes: [], based: true, refused: [], set: () => {}, asked: [], stored: [], released: [], saves: [], ran: [], keep: (key: HistoryKey): string => keepHistory(places[name].editor.getHistory(), key), setHost: () => {}, setDocument: () => {}, setView: () => {} };
  place.setHost = (more) => flushSync(() => setHost((was) => ({ ...was, ...more })));
  // Writing or the A4 pages, as a host's switch changes them: the same editor, drawn again.
  const [view, setView] = useState(props.view);
  place.setView = (next) => flushSync(() => setView(next));
  place.autosave = useAutosave(value, (next) => new Promise<void>((done, failed) => { place.saves.push({ value: next, answer: (right) => (right ? done() : failed(new Error('refused'))) }); }), { ...saving, enabled: Boolean(saving) });
  place.value = value;
  place.set = (next) => flushSync(() => setValue(next));
  place.setDocument = (id, next) => flushSync(() => { setDocumentId(id); setValue(next); });
  const ran = (key: string) => () => { place.ran.push(key); };
  const ribbon = fileMenu || checks ? {
    ...(typeof props.ribbon === 'object' ? props.ribbon : {}),
    ...(fileMenu ? { file: {
      actions: [{ key: 'new', label: 'New', run: ran('new') }, { key: 'open', label: 'Open Word', run: ran('open') }, { key: 'save', label: 'Save now', run: ran('save'), enabled: false, keys: 'Ctrl+S' }, null],
      ...(fileMenu.recent ? { recent: [{ key: 'r1', label: 'Letter', detail: 'yesterday', run: ran('recent:r1') }] } : {}),
      ...(fileMenu.templates ? { templates: [{ key: 't1', label: 'Invoice', run: ran('template:t1') }] } : {}),
      ...(fileMenu.print === false ? { print: false } : {}),
    } } : {}),
    ...(checks ? { checks: [{ key: 'points', label: 'Check the points', run: ran('check:points') }] } : {}),
  } : props.ribbon;
  // The box's field typed in, the look of its words, and whether some are selected.
  const field = useRef<HTMLInputElement | null>(null);
  const [typing, setTyping] = useState<{ ranged: boolean } | null>(null);
  const [look, setLook] = useState<HostWords['text']['style']>({});
  const words: HostWords | null = hosted && typing ? {
    text: { style: look }, ranged: typing.ranged,
    format: (command) => {
      place.ran.push(JSON.stringify(command));
      if ('color' in command) setLook({ ...look, color: command.color ?? undefined });
      if ('font' in command) setLook({ ...look, font: command.font ?? undefined });
      return true;
    },
    insert: (text) => place.ran.push(`insert:${text}`), focus: () => field.current?.focus(),
  } : null;
  const inBar = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.ne-ribbon'));
  return (
    <section id={name} style={height ? { height } : undefined}
      onSelect={({ target }) => { if (hosted && target instanceof HTMLInputElement && target.ariaLabel === 'Box label') { field.current = target; setTyping({ ranged: target.selectionStart !== target.selectionEnd }); } }}
      onBlur={({ target, relatedTarget }) => { if (target === field.current && !inBar(relatedTarget)) setTyping(null); }}>
      <NDocumentEditor key={remount ? documentId : undefined} {...props} ribbon={ribbon} view={view} documentId={documentId} host={host} value={value} extensions={extended === 'grouped' ? GROUPED : extended === 'tabbed' ? TABBED : extended ? BOXES : undefined} words={words}
        history={ownSteps ? {
          canUndo: steps.past.length > 0, canRedo: steps.future.length > 0,
          undo: () => { setSteps({ past: steps.past.slice(0, -1), future: [value, ...steps.future] }); setValue(steps.past.at(-1)!); },
          redo: () => { setSteps({ past: [...steps.past, value], future: steps.future.slice(1) }); setValue(steps.future[0]); },
        } : { ...props.history, start }}
        confirmPaste={confirm === undefined ? undefined : (notices) => { place.asked.push(...notices); return confirm; }}
        storePicture={store ? () => new Promise((done) => { const name = `stored:${place.stored.length + 1}`; place.stored.push(() => done(name)); }) : undefined}
        releasePicture={(src) => place.released.push(src)}
        onFocusMode={(on) => place.ran.push(`focus:${on}`)}
        ref={(handle) => { editor.current = handle; if (handle) place.editor = handle; }}
        toolbar={ownBar ? (state, commands) => (
          <p className="own"><input aria-label="own" /><button type="button" disabled={!state.text} onClick={() => commands.format({ color: 'c00000' })}>red {String(state.canUndo)}</button></p>
        ) : props.toolbar}
        decoratePage={mark ? watermark : undefined}
        paragraphMark={noted ? bracketed : undefined}
        onPages={(layout) => place.layouts.push(layout)}
        onRefused={({ reason }) => place.refused.push(reason)}
        onChange={(next, { base, ...change }) => {
          place.changes.push(change);
          place.based &&= base === value;
          if (answer === 'refuse') return false;
          if (answer === 'keep') { setValue(next); if (ownSteps) setSteps({ past: [...steps.past, value], future: [] }); }
        }} />
    </section>
  );
}

const watermark = (index: number, count: number) => <i className="own-mark">{`COPIE ${index + 1} of ${count}`}</i>;
/** The same document on its pages, with no editor. */
const bracketed = (annotations: { readonly [type: string]: unknown }, { blockId, index }: { blockId: string; index: number }) => (annotations['sample.mark'] ? `(${annotations['sample.mark']} ${blockId}${index})` : null);

function Preview({ value: first, plainFirst, mark, noted, extended, ...props }: Pick<Shown, 'plainFirst' | 'mark' | 'noted' | 'extended'> & NDocumentPagesProps) {
  const [value, setValue] = useState(first);
  const [host] = useState<EditorHost>(() => ({ ...known, ...(plainFirst ? { firstPageHeader: false } : {}) }));
  page.setPreview = (next) => flushSync(() => setValue(next));
  return <section id="preview"><NDocumentPages {...props} extensions={extended ? BOXES : undefined} decoratePage={mark ? watermark : undefined} paragraphMark={noted ? bracketed : undefined} host={host} value={value} onPages={(layout) => page.layouts.push(layout)} ref={(handle) => { page.preview = handle; }} /></section>;
}

/** Two documents saved by one hook, each with a `save` of its own that names it. */
type Saving = { doc: 'A' | 'B'; value: string; enabled: boolean; keyed: boolean; remount?: boolean; mount?: number };
function Saver({ first }: { first: Saving }) {
  const [now, setNow] = useState(first);
  page.saver.set = (next) => flushSync(() => setNow((was) => ({ ...was, ...next })));
  // Remounted for each document, as a host that keys its page by the document does.
  return now.remount ? <Saved key={`${now.doc}${now.mount ?? 0}`} now={now} /> : <Saved now={now} />;
}
function Saved({ now }: { now: Saving }) {
  const { doc } = now;
  page.saver.autosave = useAutosave(now.value, (value) => {
    page.saver.saves.push({ doc, value });
    if (!page.saver.hold) { page.saver.done.push(`${doc}:${value}`); return Promise.resolve(); }
    return new Promise<void>((answer, fail) => {
      page.saver.waiting.push(() => { page.saver.done.push(`${doc}:${value}`); answer(); });
      page.saver.refusing.push(() => fail(new Error('offline')));
    });
  }, { delay: 30, enabled: now.enabled, ...(now.keyed ? { key: doc } : {}) });
  return <p id="saver">{now.doc}: {now.value}</p>;
}

const page = {
  async openWord(bytes: number[]) {
    return (await importDocx(new Uint8Array(bytes), { preparePicture: redrawPicture })).document;
  },
  /** Each box's `update`, by its label when it was last drawn. */
  boxUpdates: {} as Record<string, (data: { label: string }) => boolean>,
  saver: {
    saves: [] as { doc: string; value: string }[], set: (() => {}) as (next: Partial<Saving>) => void, autosave: null as Autosave | null,
    /** Saves wait for an answer, given in `waiting` by the test; `done` is the order they were kept in. */
    hold: false, waiting: [] as (() => void)[], done: [] as string[],
    /** The same saves, refused instead: the first of both is the same save. */
    refusing: [] as (() => void)[],
    /** Answers the oldest save, or refuses it. */
    answer(refused = false) { page.saver.refusing.shift(); const yes = page.saver.waiting.shift(); if (!refused) yes!(); },
    refuse() { page.saver.waiting.shift(); page.saver.refusing.shift()!(); },
  },
  showSaver(first: Saving, { strict = false, hold = false } = {}) {
    page.clear();
    Object.assign(page.saver, { saves: [], waiting: [], refusing: [], done: [], hold });
    root = createRoot(document.getElementById('root')!);
    flushSync(() => root!.render(strict ? <StrictMode><Saver first={first} /></StrictMode> : <Saver first={first} />));
  },
  preview: null as NDocumentPagesHandle | null,
  setPreview: (() => {}) as (value: EditorDocument) => void,
  layouts: [] as PageLayout[],
  showPages(props: Pick<Shown, 'plainFirst' | 'mark' | 'noted' | 'extended'> & NDocumentPagesProps) {
    page.clear();
    root = createRoot(document.getElementById('root')!);
    flushSync(() => root!.render(<Preview {...props} />));
  },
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
    page.layouts = [];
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
