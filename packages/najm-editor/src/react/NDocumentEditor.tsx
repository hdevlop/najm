import { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { checkDocument, type Problem } from '../document/check';
import type { EditorHost } from '../document/host';
import { pageGeometry, type EditorDocument } from '../document/model';
import { textOf } from '../document/text';
import type { TextSelection } from '../history/history';
import { ImageView, TableView, UnknownView } from './blocks';
import { directionOf, messagesFor, type EditorMessages } from './messages';
import { fieldParagraphs, placeRange, readRange } from './selection';
import { EditorSession, type DocumentChange, type EditorState } from './session';
import { TextContent, fontFamily, type FontStacks } from './TextContent';
import { TextField } from './TextField';
import { Toolbar, type EditorCommands } from './Toolbar';

export interface NDocumentEditorProps {
  /** The document, the host's own. A new one given from outside starts a new history. */
  value: EditorDocument;
  /**
   * The next document, before it takes the place of `value`. Give it back as
   * `value` at once, as for a controlled field, and save it in your own time.
   * Return false to refuse it: nothing changes, the history and selection
   * included.
   */
  onChange?: (document: EditorDocument, change: DocumentChange) => void | boolean;
  /** A change the document's own rules refuse: a limit reached, a block this host does not know. */
  onRefused?: (problems: readonly Problem[]) => void;
  /** What the application brings and allows. Keep the same object from one render to the next. */
  host?: EditorHost;
  /** To read, select and copy only. */
  readOnly?: boolean;
  /** What a reader may do. Copying is allowed unless it says otherwise. */
  permissions?: { copy?: boolean };
  /** The language of the editor's own words, apart from the document's: `en`, `fr`, `ar` or `es`. */
  locale?: string;
  messages?: Partial<EditorMessages>;
  /** The small bar (by default, unless read-only), none, or one of the host's. */
  toolbar?: boolean | ((state: EditorState, commands: EditorCommands) => ReactNode);
  /** The CSS of the font names the document uses. */
  fonts?: FontStacks;
  /** How many steps can be undone, and how long a pause, in milliseconds, ends the writing undone at once. */
  history?: { steps?: number; pause?: number };
  className?: string;
  style?: CSSProperties;
}

export interface NDocumentEditorHandle extends EditorCommands {
  /** The caret there, or where it was last; else at the first text. */
  focus: (at?: TextSelection) => void;
  getState: () => EditorState;
}

const NO_HOST: EditorHost = {};

/** The key, whatever the keyboard writes: with the Arabic layout on, Ctrl and the B key say « لا ». */
function shortcutKey({ key, keyCode }: KeyboardEvent) {
  return /^[^\x00-\x7f]+$/u.test(key) && keyCode >= 65 && keyCode <= 90 ? String.fromCharCode(keyCode).toLowerCase() : key.toLowerCase();
}

export const NDocumentEditor = forwardRef<NDocumentEditorHandle, NDocumentEditorProps>(function NDocumentEditor({
  value, onChange, onRefused, host = NO_HOST, readOnly = false, permissions, locale = 'en', messages: own, toolbar = !readOnly, fonts, history, className, style,
}, ref) {
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [, setTurn] = useState(0);
  // With the host's own update, in the same turn: the value it gives back is there when this is drawn.
  const render = useCallback(() => setTurn((turn) => turn + 1), []);
  const options = { onChange, onRefused, host, readOnly, historySteps: history?.steps ?? 100, typingPause: history?.pause ?? 1000 };
  const [session] = useState(() => new EditorSession(value, options, render));
  useLayoutEffect(() => { session.options = options; });
  // Only what came from outside is read whole: a change made here was checked as it was made.
  const problems = useMemo(() => (session.right && value === session.document ? [] : checkDocument(value, host)), [value, host]);
  useLayoutEffect(() => { session.sync(value, !problems.length); });

  const messages = useMemo(() => messagesFor(locale, own), [locale, own]);
  /** The browser says a selection changed a little after it did: a command looks for itself. */
  const look = useCallback(() => {
    const field = root.current?.ownerDocument.activeElement;
    const blockId = field && session.fields.get(field);
    const at = blockId && !session.composing && readRange(field as HTMLElement);
    if (at) session.select({ blockId, ...at });
  }, [session]);
  const commands = useMemo<NDocumentEditorHandle>(() => {
    const now = <T,>(run: () => T) => { look(); return run(); };
    return {
      undo: () => now(() => session.travel('undo')), redo: () => now(() => session.travel('redo')),
      format: (command) => now(() => session.format(command)), insertText: (text) => now(() => session.insert(text)),
      focus: (at) => session.focus(at), getState: () => now(() => session.state()),
    };
  }, [session, look]);
  useImperativeHandle(ref, () => commands, [commands]);

  // One set of listeners for this editor, gone with it. They answer for its own fields only.
  useLayoutEffect(() => {
    const doc = root.current?.ownerDocument;
    if (!doc) return;
    let pressed = false;
    const fieldOf = (target: EventTarget | null) => (target instanceof HTMLElement && sheet.current?.contains(target) && session.fields.has(target) ? target : null);
    const down = () => { pressed = true; };
    const up = () => { pressed = false; };
    const focused = (event: FocusEvent) => {
      const field = fieldOf(event.target);
      if (!field || pressed || session.composing) return;
      const { selection } = session;
      // The focus back with no click is at the field's start: the caret returns to where the words were being typed.
      if (selection && selection.blockId === session.fields.get(field)) placeRange(field, selection);
      else look();
    };
    doc.addEventListener('selectionchange', look);
    doc.addEventListener('focusin', focused, true);
    for (const name of ['pointerdown', 'mousedown'] as const) doc.addEventListener(name, down, true);
    for (const name of ['pointerup', 'pointercancel', 'mouseup'] as const) doc.addEventListener(name, up, true);
    return () => {
      doc.removeEventListener('selectionchange', look);
      doc.removeEventListener('focusin', focused, true);
      for (const name of ['pointerdown', 'mousedown'] as const) doc.removeEventListener(name, down, true);
      for (const name of ['pointerup', 'pointercancel', 'mouseup'] as const) doc.removeEventListener(name, up, true);
    };
  }, [session, look]);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { target } = event;
    if (readOnly || event.defaultPrevented || session.composing || event.nativeEvent.isComposing || !(target instanceof HTMLElement)) return;
    const field = sheet.current?.contains(target) && session.fields.has(target) ? target : null;
    // A field of the host's own bar keeps its keys.
    if (!field && target.closest('input, textarea, select, [contenteditable]')) return;
    const at = field && readRange(field);
    const blockId = field && session.fields.get(field);
    const key = shortcutKey(event);
    const take = (run: () => void) => { event.preventDefault(); event.stopPropagation(); run(); };
    if (event.ctrlKey || event.metaKey) {
      if (event.altKey) return;
      if (key === 'z') take(event.shiftKey ? commands.redo : commands.undo);
      else if (key === 'y') take(commands.redo);
      else if (!field || !at || !blockId) return;
      else if (key === 'b' || key === 'i' || key === 'u') take(() => commands.format({ toggle: key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline' }));
      // Word's: the size with its brackets (and < >, for a French keyboard), the indent, plain words, a new page.
      else if ([']', '>', '[', '<'].includes(event.key)) take(() => commands.format({ size: event.key === ']' || event.key === '>' ? 1 : -1 }));
      else if (key === 'm') take(() => commands.format({ indent: event.shiftKey ? -1 : 1 }));
      else if (key === ' ') take(() => commands.format({ clear: true }));
      else if (key === 'enter') take(() => session.newPage({ blockId, ...at }));
      else if (key === 'a') take(() => placeRange(field, { start: 0, end: Number.MAX_SAFE_INTEGER }));
      return;
    }
    // Out of a text by its first or last line's edge, into the next.
    if (!field || !at || event.altKey || event.shiftKey || at.start !== at.end || (key !== 'arrowup' && key !== 'arrowdown')) return;
    const up = key === 'arrowup';
    if (at.start !== (up ? 0 : lengthOf(field))) return;
    const fields = Array.from(sheet.current!.querySelectorAll<HTMLElement>('[data-ne-field]'));
    const next = fields[fields.indexOf(field) + (up ? -1 : 1)];
    const there = next && up ? lengthOf(next) : 0;
    if (next) take(() => session.focus({ blockId: session.fields.get(next)!, start: there, end: there }));
  }

  if (problems.length) {
    return (
      <div ref={root} className={className ? `najm-editor ${className}` : 'najm-editor'} style={style} lang={locale} dir={directionOf(locale)}>
        <p className="ne-invalid" role="alert">{messages.invalid} <code dir="ltr">{`${problems[0].path} ${problems[0].message}`.trim()}</code></p>
      </div>
    );
  }

  const state = session.state();
  const { width, margins } = pageGeometry(value.page);
  const { font, pt } = value.defaults ?? {};
  const size = {
    '--ne-page-width': `${width}mm`, '--ne-page-top': `${margins.top}mm`, '--ne-page-right': `${margins.right}mm`, '--ne-page-bottom': `${margins.bottom}mm`, '--ne-page-left': `${margins.left}mm`,
    ...(font ? { fontFamily: fontFamily(font, fonts) } : {}), ...(pt ? { fontSize: `${pt}pt` } : {}),
  } as CSSProperties;
  const copying = permissions?.copy === false ? { onCopyCapture: refuse, onCutCapture: refuse, onDragStartCapture: refuse } : {};
  const bar = typeof toolbar === 'function' ? toolbar(state, commands) : toolbar && !readOnly && <Toolbar state={state} commands={commands} messages={messages} />;

  return (
    <div ref={root} className={className ? `najm-editor ${className}` : 'najm-editor'} style={style} lang={locale} dir={directionOf(locale)} data-read-only={readOnly ? '' : undefined} onKeyDown={onKeyDown}>
      {bar}
      <div className="ne-desk">
        <div ref={sheet} className="ne-sheet" lang={value.language} dir={directionOf(value.language)} style={size} {...copying}>
          {session.items(value).map((item) => {
            const id = item.kind === 'gap' ? item.id : item.block.id;
            const block = item.kind === 'gap' ? undefined : item.block;
            if (item.kind === 'block' && item.locked) {
              // A text another app said something of is read here, not written in.
              if (item.block.kind === 'text') return <div key={id} className="ne-text" data-block={id} data-locked=""><TextContent content={item.block} listFrom={item.listFrom} pageBreak={messages.pageBreak} fonts={fonts} /></div>;
              return <UnknownView key={id} id={id} type={item.block.kind === 'extension' ? item.block.type : ''} messages={messages} />;
            }
            if (block?.kind === 'image') return <ImageView key={id} block={block} host={host} label={messages.picture} />;
            if (block?.kind === 'table') return <TableView key={id} block={block} host={host} label={messages.picture} fonts={fonts} />;
            if (block?.kind === 'extension') return <UnknownView key={id} id={id} type={block.type} messages={messages} />;
            const listFrom = item.kind === 'block' ? item.listFrom : 0;
            if (readOnly) return <div key={id} className="ne-text" data-block={id}><TextContent content={block!} listFrom={listFrom} pageBreak={messages.pageBreak} fonts={fonts} /></div>;
            return <TextField key={id} session={session} id={id} block={block} listFrom={listFrom} label={messages.text} pageBreak={messages.pageBreak} fonts={fonts} placed={session.placedIn === id ? session.placed : 0} />;
          })}
        </div>
      </div>
    </div>
  );
});

const lengthOf = (field: HTMLElement) => textOf(fieldParagraphs(field)).length;
/** Nor does it reach the field, which would copy by itself. */
const refuse = (event: { preventDefault: () => void; stopPropagation: () => void }) => { event.preventDefault(); event.stopPropagation(); };
