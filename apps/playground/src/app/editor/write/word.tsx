'use client';

import type { EditorDocument } from 'najm-editor';
import type { DocxNotice, DocxOmissions, DocxReason, ImportedDocx } from 'najm-editor/docx';
import { NDocumentPages, redrawPicture, type NDocumentEditorHandle } from 'najm-editor/react';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';

/** Loaded when a Word file is first asked for, not with the page. */
const word = () => import('najm-editor/docx');
const TYPE = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export type WordWords = {
  reading: string; writingWord: string; stop: string; openTitle: string; replace: string; insertHere: string; cancel: string;
  nothingLost: string; lost: string; toCheck: string; kept: string; replaced: string; inserted: string; notTaken: string;
  incomplete: string; pictures: string; blocks: string; saveWithout: string; savedCopy: string; failed: Partial<Record<DocxReason, string>> & { other: string };
};

/** `opened`: the opening of the document it was asked in; it is for that one only. */
type Proposal = { name: string; read: ImportedDocx; opened: number };
type Work = { label: string; stop: AbortController; done: number };

/**
 * Word files for the writing screen, read and written in this browser: a file
 * opened is only looked at, with what it loses, until it takes the document's
 * place or goes in at the caret, as one step to undo. The file itself is never
 * changed; the draft stays as it was when it is cancelled, or fails.
 *
 * Everything is for the document it was asked in (`opened`, its opening's
 * stamp): another document opened stops what is on its way and puts away
 * what was being asked; an answer that comes after is dropped.
 */
export function useWord({ editor, value, title, words, opened }: {
  editor: RefObject<NDocumentEditorHandle | null>; value: EditorDocument; title: string; words: WordWords; opened: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const running = useRef<AbortController | null>(null);
  const now = useRef(opened);
  const [work, setWork] = useState<Work | null>(null);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [note, setNote] = useState<{ text: string; alert?: boolean } | null>(null);
  /** What the copy would be without, for this document as it was: agreed to for that one only. */
  const [incomplete, setIncomplete] = useState<{ of: EditorDocument; omissions: DocxOmissions; said: string; opened: number } | null>(null);
  useEffect(() => () => running.current?.abort(), []);
  // Another document: nothing of the last one's goes on, or is offered to this one.
  useEffect(() => {
    if (now.current === opened) return;
    now.current = opened;
    running.current?.abort();
    running.current = null;
    setWork(null); setProposal(null); setIncomplete(null); setNote(null);
  }, [opened]);
  useEffect(() => { if (!note || note.alert) return; const timer = setTimeout(() => setNote(null), 5000); return () => clearTimeout(timer); }, [note]);

  async function run(label: string, task: (options: { signal: AbortSignal; onProgress: (done: number) => void }) => Promise<void>) {
    running.current?.abort();
    const stop = new AbortController();
    running.current = stop;
    setWork({ label, stop, done: 0 }); setNote(null); setIncomplete(null);
    try {
      await task({ signal: stop.signal, onProgress: (done) => { if (!stop.signal.aborted) setWork((now) => (now && now.stop === stop ? { ...now, done } : now)); } });
    } catch (error) {
      if (stop.signal.aborted) return;
      const reason = (error as { reason?: DocxReason }).reason;
      setNote({ text: (reason && words.failed[reason]) || words.failed.other, alert: true });
    } finally {
      if (running.current === stop) { running.current = null; setWork(null); }
    }
  }

  const open = (file: File) => {
    const asked = now.current;
    return run(words.reading, async (options) => {
      const { importDocx } = await word();
      const read = await importDocx(await file.arrayBuffer(), { ...options, preparePicture: redrawPicture });
      options.signal.throwIfAborted();
      if (asked !== now.current) return;
      setProposal({ name: file.name, read, opened: asked });
    });
  };

  const saveCopy = (leaveOut?: DocxOmissions) => { const asked = now.current; return run(words.writingWord, async (options) => {
    const { exportDocx, DocxError } = await word();
    let bytes: Uint8Array;
    try {
      ({ bytes } = await exportDocx(value, { ...options, title, preparePicture: redrawPicture, ...(leaveOut ? { leaveOut } : {}) }));
    } catch (error) {
      if (!(error instanceof DocxError) || (error.reason !== 'pictures' && error.reason !== 'locked')) throw error;
      const pictures = error.detail.pictures?.length ?? 0;
      const blocks = error.detail.blocks?.length ?? 0;
      const said = [blocks && `${blocks} ${words.blocks}`, pictures && `${pictures} ${words.pictures}`].filter(Boolean).join(' · ');
      if (asked === now.current) setIncomplete({ of: value, omissions: error.detail, said, opened: asked });
      return;
    }
    options.signal.throwIfAborted();
    const url = URL.createObjectURL(new Blob([bytes.slice()], { type: TYPE }));
    Object.assign(window.document.createElement('a'), { href: url, download: `${title.trim() || 'document'}.docx` }).click();
    URL.revokeObjectURL(url);
    setNote({ text: words.savedCopy });
  }); };

  function accept(into: boolean) {
    // Asked in another document: never put in this one.
    if (!proposal || proposal.opened !== now.current) { setProposal(null); return; }
    const { document } = proposal.read;
    const put = editor.current?.run(into ? { type: 'insertContent', content: { blocks: document.blocks } } : { type: 'replaceDocument', document });
    if (!put) { setNote({ text: words.notTaken, alert: true }); return; }
    setProposal(null);
    setNote({ text: into ? words.inserted : words.replaced });
    editor.current?.focus();
  }
  function cancel() {
    running.current?.abort();
    setProposal(null);
    editor.current?.focus();
  }

  const ui = (
    <>
      <input ref={input} type="file" hidden accept={`${TYPE},.docx,.doc`} aria-hidden="true" tabIndex={-1}
        onChange={({ target }) => { const file = target.files?.[0]; target.value = ''; if (file) void open(file); }} />
      {proposal?.opened === opened && <WordProposal proposal={proposal} words={words} accept={accept} cancel={cancel} />}
      {incomplete?.opened === opened && (
        <Ask title={words.incomplete} onCancel={() => setIncomplete(null)}>
          <p className="text-sm">{incomplete.said}</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={BUTTON} onClick={() => setIncomplete(null)}>{words.cancel}</button>
            {/* Changed since it was said: asked again, of the document as it is now. */}
            <button type="button" className={MAIN} autoFocus onClick={() => void saveCopy(incomplete.of === value ? incomplete.omissions : undefined)}>{words.saveWithout}</button>
          </div>
        </Ask>
      )}
      {(work || note) && (
        <div role={note?.alert ? 'alert' : 'status'} className="fixed bottom-12 left-1/2 z-30 flex -translate-x-1/2 items-center gap-3 rounded-md border border-[color:var(--ne-border)] bg-[color:var(--ne-surface)] px-4 py-2 text-sm text-[color:var(--ne-text)] shadow-lg">
          {work ? <>
            <span>{work.label}</span><progress aria-label={work.label} value={work.done} max={1} />
            <button type="button" className="underline" onClick={() => work.stop.abort()}>{words.stop}</button>
          </> : <>
            <span>{note!.text}</span>
            <button type="button" aria-label={words.cancel} onClick={() => setNote(null)}>×</button>
          </>}
        </div>
      )}
    </>
  );
  return { open: () => input.current?.click(), saveCopy: () => void saveCopy(), busy: Boolean(work), ui };
}

const BUTTON = 'h-9 rounded-md border border-[color:var(--ne-border)] px-4';
const MAIN = 'h-9 rounded-md bg-[color:var(--ne-accent)] px-4 font-semibold text-white';

/** A question over the page: Escape is « cancel », the keys stay in it. */
function Ask({ title, wide = false, onCancel, children }: { title: string; wide?: boolean; onCancel: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { const element = dialog.current; if (!element?.open) element?.showModal(); return () => element?.close(); }, []);
  return (
    <dialog ref={dialog} aria-label={title} onCancel={(event) => { event.preventDefault(); onCancel(); }}
      className={`m-auto rounded-lg border border-[color:var(--ne-border)] bg-[color:var(--ne-surface)] p-5 text-[color:var(--ne-text)] shadow-xl backdrop:bg-black/40 ${wide ? 'w-[min(880px,calc(100vw-24px))]' : 'w-[min(420px,calc(100vw-24px))]'}`}>
      <h2 className="mb-2 font-semibold">{title}</h2>
      {children}
    </dialog>
  );
}

/** What a Word file would be, and what it loses, before it changes anything. */
function WordProposal({ proposal: { name, read }, words, accept, cancel }: { proposal: Proposal; words: WordWords; accept: (into: boolean) => void; cancel: () => void }) {
  const notices = read.notices;
  const by = (severity: DocxNotice['severity']) => notices.filter((notice) => notice.severity === severity);
  const section = (label: string, list: readonly DocxNotice[], tone: string) => (list.length ? (
    <div>
      <h3 className={`text-xs font-semibold uppercase ${tone}`}>{label}</h3>
      <ul className="mt-1 list-disc ps-5 text-sm">
        {list.map(({ kind, count, places, message }) => (
          <li key={kind} data-kind={kind}>{message}{count > 1 && ` (${count})`}{places[0]?.near && <span className="opacity-70"> · « {places[0].near} »</span>}</li>
        ))}
      </ul>
    </div>
  ) : null);
  return (
    <Ask title={`${words.openTitle} · ${name}`} wide onCancel={cancel}>
      <div className="grid gap-4 md:grid-cols-[1fr_280px]">
        <div className="max-h-[60vh] overflow-auto rounded border border-[color:var(--ne-border)] bg-[color:var(--ne-desk)] p-2">
          <NDocumentPages value={read.document} zoom={0.55} />
        </div>
        <div className="flex max-h-[60vh] flex-col gap-3 overflow-auto" aria-label={words.lost} role="region">
          {notices.some((notice) => notice.severity === 'loss') ? null : <p className="text-sm">{words.nothingLost}</p>}
          {section(words.lost, by('loss'), 'text-red-600')}
          {section(words.toCheck, by('warning'), 'text-amber-600')}
          {section(words.kept, by('info'), 'opacity-70')}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button type="button" className={BUTTON} onClick={cancel}>{words.cancel}</button>
        <button type="button" className={BUTTON} onClick={() => accept(true)}>{words.insertHere}</button>
        <button type="button" className={MAIN} autoFocus onClick={() => accept(false)}>{words.replace}</button>
      </div>
    </Ask>
  );
}
