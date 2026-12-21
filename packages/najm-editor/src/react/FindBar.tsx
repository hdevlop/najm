import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import { findInDocument, matchFrom, type FindMatch } from '../commands/find';
import type { EditorDocument } from '../document/model';
import { flowOf, isTextSelection, textAt, valueOf } from '../document/selection';
import type { FindOptions } from '../text/find';
import type { EditorMessages } from './messages';
import type { EditorSession } from './session';
import { paintFound, scrollerOf, showOn } from './sheet';
import { ICONS } from './icons';

/** A match as a selection: its words, in their cell when they are in one. */
const placeOf = ({ blockId, cell, start, end }: FindMatch) => ({ blockId, ...(cell ? { cell } : {}), start, end });

/** Looks for words in the document, and puts others in their place. Nothing is selected while it looks: the words are coloured. */
export function FindBar({ session, document, sheet, replacing, asked, readOnly, messages: m, onClose }: {
  session: EditorSession; document: EditorDocument; sheet: RefObject<HTMLElement | null>;
  /** Whether the words to put in are asked too. */
  replacing: boolean;
  /** Changes each time it is asked for: its field has the keyboard again. */
  asked: number;
  readOnly: boolean; messages: EditorMessages; onClose: () => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const { host } = session.options;
  const [query, setQuery] = useState('');
  const [text, setText] = useState('');
  const [options, setOptions] = useState<FindOptions>({});
  const [current, setCurrent] = useState(0);
  const [said, setSaid] = useState('');
  const matches = useMemo(() => (query ? findInDocument(document, query, options, host) : []), [document, query, options, host]);
  const now = matches.length ? Math.min(current, matches.length - 1) : -1;

  // The words chosen are the ones looked for, when they are of one paragraph.
  useEffect(() => {
    const { selection } = session;
    const text = isTextSelection(selection) ? textAt(flowOf(session.document, host), selection) : null;
    const chosen = text && isTextSelection(selection) ? valueOf(text).slice(selection.start, selection.end) : '';
    if (chosen.trim() && !/[\n\u2028]/u.test(chosen)) look(chosen, options);
    field.current?.focus();
    field.current?.select();
  }, [asked]);

  useLayoutEffect(() => {
    const on = sheet.current;
    if (!on) return;
    const { now: shown, clear } = paintFound(on, matches, now);
    // The bar covers the top of what scrolls only when it is inside it: not when the editor fills its room.
    const over = bar.current && scrollerOf(on).contains(bar.current) ? bar.current.offsetHeight : 0;
    showOn(on, shown, over);
    return clear;
  }, [sheet, matches, now]);

  function look(words: string, how: FindOptions, from = session.selection) {
    setQuery(words);
    setOptions(how);
    setSaid('');
    setCurrent(Math.max(0, matchFrom(session.document, findInDocument(session.document, words, how, host), from)));
  }
  const go = (by: 1 | -1) => { setSaid(''); if (matches.length) setCurrent((now + by + matches.length) % matches.length); };
  function replace(all: boolean) {
    if (now < 0) return;
    const result = session.result({ type: 'replace', query, options, text, ...(all ? {} : { only: matches[now] }) }, all ? session.selection : placeOf(matches[now]));
    // The keyboard stays here: on to the next.
    if (!session.commit(result) || result.status !== 'done') return;
    session.wantsFocus = false;
    const next = findInDocument(session.document, query, options, host);
    if (!all) setCurrent(Math.max(0, matchFrom(session.document, next, session.selection)));
    // Its button is off now, and a button that is off has no keys: Ctrl+Z and Escape are still for here.
    if (!next.length && bar.current?.ownerDocument.activeElement instanceof HTMLButtonElement) bar.current.focus();
    setSaid(all ? `${m.replaced} ${result.replaced}${result.left ? ` · ${m.noRoom} ${result.left}` : ''}` : '');
  }
  function close() {
    onClose();
    if (now >= 0) session.focus(placeOf(matches[now]));
    else session.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const take = (run: () => void) => { event.preventDefault(); event.stopPropagation(); run(); };
    if (event.key === 'Escape') take(close);
    else if (event.key === 'Enter' && event.target instanceof HTMLInputElement && event.target.type !== 'checkbox') take(() => (event.target === field.current ? go(event.shiftKey ? -1 : 1) : replace(false)));
  }
  const toggle = (name: keyof FindOptions, label: string) => (
    <label><input type="checkbox" checked={Boolean(options[name])} onChange={({ target }) => look(query, { ...options, [name]: target.checked })} />{label}</label>
  );
  const button = (label: string, run: () => void, content: ReactNode = label, enabled = now >= 0) => <button type="button" title={label} aria-label={label} disabled={!enabled} onClick={run}>{content}</button>;
  const count = !query ? '' : matches.length ? `${now + 1} / ${matches.length}` : m.notFound;

  return (
    <div ref={bar} className="ne-find" role="search" aria-label={m.find} tabIndex={-1} onKeyDown={onKeyDown}>
      <span>
        <input ref={field} type="text" dir="auto" aria-label={m.find} placeholder={m.find} value={query} onChange={({ target }) => look(target.value, options)} />
        {button(m.previous, () => go(-1), ICONS.up)}
        {button(m.next, () => go(1), ICONS.down)}
      </span>
      {replacing && !readOnly && (
        <span>
          <input type="text" dir="auto" aria-label={m.replaceWith} placeholder={m.replaceWith} value={text} onChange={({ target }) => setText(target.value)} />
          {button(m.replace, () => replace(false))}
          {button(m.replaceAll, () => replace(true))}
        </span>
      )}
      <span>{toggle('matchCase', m.matchCase)}{toggle('wholeWord', m.wholeWord)}</span>
      <output aria-live="polite">{said || count}</output>
      {button(m.close, close, ICONS.close, true)}
    </div>
  );
}
