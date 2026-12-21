import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { findInDocument } from '../commands/find';
import type { EditorHost } from '../document/host';
import type { EditorDocument } from '../document/model';
import { caretAt, flowOf, valueOf, type DocumentSelection } from '../document/selection';
import { cellText } from '../text/cells';
import { ICONS } from './icons';
import type { EditorMessages } from './messages';

/** A line of the host's in the navigation pane: a warning, a question, a part. With `blockId`, choosing it goes there. */
export interface OutlineItem { key: string; label: string; detail?: string; blockId?: string; tone?: 'warning' | 'info'; run?: () => void }
/** The host's own lines, in groups after the headings: « À vérifier », « Questions ». */
export interface OutlineGroup { key: string; label: string; items: readonly OutlineItem[] }

/** Results drawn at a time; the count is of them all, and the rest come when asked. */
const MOST = 50;
const AROUND = 24;

/**
 * The navigation pane: the document's headings, the words looked for, and the
 * host's own lines. Choosing one goes there; closing it puts the caret back
 * where it was.
 */
export function Outline({ document, host, groups = [], messages: m, go, onClose }: {
  document: EditorDocument; host: EditorHost; groups?: readonly OutlineGroup[]; messages: EditorMessages;
  go: (selection: DocumentSelection) => void; onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  // Each paragraph in the Title style, where it starts in its text.
  const headings = useMemo(() => document.blocks.flatMap((block) => {
    if (block.kind !== 'text') return [];
    const starts = block.paragraphs.reduce<number[]>((all, _, index) => [...all, index ? all[index - 1] + block.paragraphs[index - 1].length + 1 : 0], []);
    return (block.layout ?? []).flatMap(({ index, title }) => (title && block.paragraphs[index]?.trim() ? [{ key: `${block.id}:${index}`, blockId: block.id, at: starts[index], text: block.paragraphs[index].trim() }] : []));
  }), [document]);
  const matches = useMemo(() => (query.trim() ? findInDocument(document, query.trim(), {}, host) : []), [document, host, query]);
  const [shown, setShown] = useState(MOST);
  useEffect(() => { setShown(MOST); }, [query]);
  const found = useMemo(() => {
    const texts = new Map(document.blocks.map((block) => [block.id, block]));
    return matches.slice(0, shown).map((match) => {
      const block = texts.get(match.blockId);
      const words = block?.kind === 'text' ? valueOf(block) : block?.kind === 'table' && match.cell ? valueOf(cellText(block, match.cell)) : '';
      // Its own paragraph only, a few words each side.
      const start = words.lastIndexOf('\n', match.start - 1) + 1;
      const end = words.indexOf('\n', match.end) < 0 ? words.length : words.indexOf('\n', match.end);
      const from = Math.max(start, match.start - AROUND);
      const to = Math.min(end, match.end + AROUND);
      return { match, before: (from > start ? '…' : '') + words.slice(from, match.start), word: words.slice(match.start, match.end), after: words.slice(match.end, to) + (to < end ? '…' : '') };
    });
  }, [document, matches, shown]);
  const toBlock = (blockId: string) => {
    const index = document.blocks.findIndex((block) => block.id === blockId);
    if (index >= 0) go(caretAt(flowOf(document, host), { index, offset: 0 }));
  };
  const line = (key: string, content: ReactNode, run: () => void, tone?: string) => (
    <li key={key}><button type="button" data-tone={tone} onClick={run}>{content}</button></li>
  );
  return (
    <aside className="ne-outline" aria-label={m.navigation} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
      <header>
        <p>{m.navigation}</p>
        <button type="button" aria-label={m.close} title={m.close} onClick={onClose}>×</button>
      </header>
      <input type="search" dir="auto" aria-label={m.searchDocument} placeholder={m.searchDocument} value={query} onChange={({ target }) => setQuery(target.value)} />
      {query.trim() ? (
        <section aria-label={m.results}>
          <h3>{m.results} <span>{matches.length}</span></h3>
          {found.length ? (
            <ul>{found.map(({ match, before, word, after }, index) => line(`${index}`, <span dir="auto">{before}<mark>{word}</mark>{after}</span>, () => go({ blockId: match.blockId, ...(match.cell ? { cell: match.cell } : {}), start: match.start, end: match.end })))}</ul>
          ) : <p>{m.notFound}</p>}
          {matches.length > shown && (
            <button type="button" className="ne-more-results" onClick={() => setShown((now) => now + MOST)}>{m.moreResults.replace('{count}', String(Math.min(MOST, matches.length - shown)))}</button>
          )}
        </section>
      ) : null}
      <section aria-label={m.headings}>
        <h3>{m.headings}</h3>
        {headings.length ? <ul>{headings.map(({ key, blockId, at, text }) => line(key, <span dir="auto">{text}</span>, () => go({ blockId, start: at, end: at })))}</ul> : <p>{m.noHeadings}</p>}
      </section>
      {groups.map((group) => (
        <section key={group.key} aria-label={group.label}>
          <h3>{group.label} <span>{group.items.length}</span></h3>
          <ul>{group.items.map((item) => line(item.key, <>{item.tone === 'warning' && ICONS.warning}<span className="ne-lines"><span dir="auto">{item.label}</span>{item.detail && <small dir="auto">{item.detail}</small>}</span></>, () => { if (item.blockId) toBlock(item.blockId); item.run?.(); }, item.tone))}</ul>
        </section>
      ))}
    </aside>
  );
}
