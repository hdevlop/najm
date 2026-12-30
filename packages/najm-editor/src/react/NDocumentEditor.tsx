import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { selectedParagraphs, type Refusal } from '../commands/commands';
import { directionOf, paragraphWay } from '../document/direction';
import { checkDocument } from '../document/check';
import { DEFAULT_LIMITS, sameJson, type EditorHost } from '../document/host';
import { pageGeometry, paragraphIndents, type EditorDocument, type PageMargins, type ParagraphIndents, type TabKind, type TabStop, type TextStyle } from '../document/model';
import { PX_MM } from '../page/sheet';
import { useDrawing } from './useDrawing';
import {
  caretAt, flowOf, isCellSelection, isGapSelection, isPictureSelection, isRangeSelection, isTextSelection, piecesOf, rangeIn, selectAll, stepSelection, type DocumentSelection, type RangeSelection,
} from '../document/selection';
import { textOf } from '../document/text';
import type { DocumentHistory } from '../history/history';
import type { TextRange } from '../text/edit';
import { ImageView, packed, TableView, UnknownView, type TableEditing } from './blocks';
import { cellKey, heldCellKey } from './cells';
import type { PasteNotice } from './clipboard/html';
import { Paster } from './clipboard/paste';
import { CropDialog } from './CropDialog';
import { rowHeight } from './drag';
import { FindBar } from './FindBar';
import { StatusBar } from './StatusBar';
import { Handles } from './Handles';
import { straighten, type Laid, type PageProblem, type Shift } from './measure';
import { messagesFor, type EditorMessages } from './messages';
import { PageDialog } from './PageDialog';
import { ParagraphDialog } from './ParagraphDialog';
import { NDocumentPages, PageBands, PageMeasure, sheetSizes, typeOf, type BlockWords, type NDocumentPagesHandle, type NDocumentPagesProps, type PageDecoration, type PageLayout } from './Pages';
import { PasteDialog } from './PasteDialog';
import { useKeepInSight, useKeyboardInset, useViewAnchor } from './phone';
import { PrintDialog } from './PrintDialog';
import { PrintPreview } from './PrintPreview';
import { Outline, type OutlineGroup } from './Outline';
import { Ruler, VerticalRuler, type RulerIndents, type RulerTabs } from './Ruler';
import { rulerStops } from './tabDrag';
import { indentChange, type IndentMarker } from './indentDrag';
import { usePressThrough } from './overWords';
import { usePointerSelection } from './range';
import { RangeField } from './RangeField';
import { atEdgeLine, fieldParagraphs, placeRange, readDirected, readRange } from './selection';
import { EditorSession, fieldPlace, whole, type DocumentChange, type EditorState, type HistoryOptions, type HostHistory, type HostWords } from './session';
import { blockOf, edgeLine, paintSelection, readsFromRight, scrollerOf, showOn, showPoint } from './sheet';
import { TextContent, type ContentOptions, type FontStacks, type ParagraphMark } from './TextContent';
import { TableDialog } from './TableDialog';
import { KeysDialog, keysOf } from './KeysDialog';
import { TextField } from './TextField';
import { Toolbar, type EditorCommands, type PrintOptions } from './Toolbar';
import { ExtensionView, pressed, setUpExtensions, type EditorExtension, type ExtensionTool, type ExtensionViewProps } from './extensions';
import type { ToolItem } from './items';
import { ownGroups, Ribbon, type OwnTools, type RibbonHandle, type RibbonSlots } from './Ribbon';
import { BUILT_IN_STYLES, DEFAULT_FONTS, type HomeSetup, type NamedStyle, type ViewSetup } from './items';
import { Tools } from './Tools';

export interface NDocumentEditorProps {
  /** The document, the host's own. A new one given from outside starts a new history. */
  value: EditorDocument;
  /**
   * Which document it is, as the host names it. Another one starts afresh, its
   * steps, selection and anything on its way included, even when its words are
   * the same or it is the same object. Give it whenever one editor shows one
   * document after another: without it, a value given from outside that is
   * word for word the one shown is taken for it, as a host that stores its
   * documents as JSON gives them back, and keeps its steps.
   */
  documentId?: string;
  /**
   * The next document, before it takes the place of `value`. Give it back as
   * `value` at once, as for a controlled field, and save it in your own time
   * (`useAutosave`). Return false to refuse it: nothing changes, the history
   * and selection included.
   */
  onChange?: (document: EditorDocument, change: DocumentChange) => void | boolean;
  /** Something asked that the document, or the host's own rules, do not take: nothing changed, and why. */
  onRefused?: (refusal: Refusal) => void;
  /** What the application brings and allows. Keep the same object from one render to the next. */
  host?: EditorHost;
  /** To read, select, copy and look for words only. */
  readOnly?: boolean;
  /** What a reader may do. Copying and printing are allowed unless it says otherwise. */
  permissions?: { copy?: boolean; print?: boolean };
  /** The language of the editor's own words, apart from the document's: `en`, `fr`, `ar` or `es`. */
  locale?: string;
  messages?: Partial<EditorMessages>;
  /**
   * `pages`: the sheets as they print, one under the other; `flow`: one sheet
   * as wide as there is room, its words broken again to fit. `auto` (by
   * default): pages, unless they would be too small to read, as on a phone.
   */
  view?: 'pages' | 'flow' | 'auto';
  /** Told of the view as it is seen, each time it changes, chosen in the View tab or a zoom: a host's own switch shows the same. */
  onView?: (view: 'pages' | 'flow') => void;
  /** How large the pages are seen: 1 is their size on paper. None: as wide as there is room, never larger. What is printed is never scaled. */
  zoom?: number;
  /** Draws something on each page beside the document, here and on paper: a frame, a watermark. It takes no room from the writing. */
  decoratePage?: PageDecoration;
  /** What is drawn at the end of a paragraph's first line for its annotations, here and on paper. Keep the same function until what it says changes. */
  paragraphMark?: ParagraphMark;
  /** Told of the pages each time they are laid another way, where they are shown. */
  onPages?: (layout: PageLayout) => void;
  /** The name a PDF is saved under. None: the page's own title. */
  title?: string;
  /** The small bar (by default, unless read-only), none, or one of the host's. */
  toolbar?: boolean | ((state: EditorState, commands: EditorCommands) => ReactNode);
  /** A word processor's ribbon in place of the small bar, `folded` to its tabs at first or not. A `toolbar` of the host's comes first. */
  ribbon?: boolean | ({ folded?: boolean } & RibbonSlots);
  /**
   * `page` (by default): as tall as the document, the page around it scrolls.
   * `fill`: as tall as the room it is given, as a word processor's window: the
   * tools at the top and the status bar at the foot stay, and only the pages scroll.
   */
  layout?: 'page' | 'fill';
  /**
   * A status bar at the foot: the page in sight, what is selected or the
   * document's language, how large the pages are seen (`zoom: false` leaves
   * it out), and the host's own things before and after them.
   */
  status?: boolean | { start?: ReactNode; end?: ReactNode; zoom?: boolean };
  /** A ruler over the pages at first: the View tab shows it or not after. */
  ruler?: boolean;
  /**
   * Formatting marks at first, Word's « Show/Hide ¶ »: the Home and View tabs
   * and Ctrl+Shift+8 show them or not after. Only drawn on the screen: never
   * in the words, a copy or a printout.
   */
  marks?: boolean;
  /**
   * The navigation pane, offered in the View tab: the headings, the words
   * looked for, and the host's own lines in `groups` (a warning, a question),
   * each going to its block. `open`: shown at first.
   */
  outline?: boolean | { open?: boolean; groups?: readonly OutlineGroup[] };
  /** Told when the focus mode starts and ends: the host may hide its own things around the editor then. */
  onFocusMode?: (on: boolean) => void;
  /**
   * How the host's blocks are drawn, and the tools and keys they add, each
   * with its definition in `host.extensions`. Checked when given: a type or a
   * tool given twice, or keys already taken, throw an `ExtensionSetupError`.
   * Keep the same list from one render to the next.
   */
  extensions?: readonly EditorExtension[];
  /** Ctrl+F and Ctrl+H look in the document. False leaves them to the browser. */
  find?: boolean;
  /** The fonts offered, by name, each with its CSS: the ribbon's list. None: a few common ones. */
  fonts?: FontStacks;
  /**
   * Styles of paragraph the ribbon offers after Normal and Title, each one
   * step to apply: « Consigne » italic, « Sous-titre » bold. One with the key
   * `normal` or `title` takes the place of the editor's own.
   */
  styles?: readonly NamedStyle[];
  /** How its own steps are kept, or the steps of a host that keeps them itself. */
  history?: HistoryOptions | HostHistory;
  /**
   * The words being typed in a field of the host's own, inside one of its
   * blocks: while given, the tools for words act on them. Null, or none, once
   * the field is left.
   */
  words?: HostWords | null;
  /** Keeps a pasted picture in the host's own store, and gives the `src` the document refers to it by. None: in the document itself. */
  storePicture?: (picture: Blob) => Promise<string>;
  /** Told of a picture `storePicture` gave that nothing holds any more: not the document, a step that can be undone or redone, nor the last copy. */
  releasePicture?: (src: string) => void;
  /** Asked before a paste that loses something. None: the editor asks. */
  confirmPaste?: (notices: readonly PasteNotice[]) => boolean | Promise<boolean>;
  className?: string;
  style?: CSSProperties;
}

export interface NDocumentEditorHandle extends EditorCommands {
  /** The selection there, or where it was last; else the caret at the first text. */
  focus: (at?: DocumentSelection) => void;
  getState: () => EditorState;
  /** Its steps, to keep them with `keepHistory`. */
  getHistory: () => DocumentHistory;
}

const NO_HOST: EditorHost = {};
const NO_HISTORY: HistoryOptions = {};
/** How small and how large the pages may be seen. */
const ZOOM_LEAST = 0.25;
const ZOOM_MOST = 3;
/** Pages seen smaller than this are no longer read: `auto` shows the words as one sheet instead. */
const LEGIBLE = 0.6;
const never = () => () => {};

/** The key, whatever the keyboard writes: with the Arabic layout on, Ctrl and the B key say « لا ». */
function shortcutKey({ key, keyCode }: KeyboardEvent) {
  return /^[^\x00-\x7f]+$/u.test(key) && keyCode >= 65 && keyCode <= 90 ? String.fromCharCode(keyCode).toLowerCase() : key.toLowerCase();
}

/** Where the navigation pane stands over the page rather than beside it, as `styles.css` says. */
const NARROW_OUTLINE = '(max-width: 640px)';

export const NDocumentEditor = forwardRef<NDocumentEditorHandle, NDocumentEditorProps>(function NDocumentEditor({
  value, documentId, onChange, onRefused, host = NO_HOST, readOnly = false, permissions, locale = 'en', messages: own, toolbar = !readOnly, ribbon = false, layout = 'page', status = false, styles: ownStyles, extensions, find = true, fonts, history = NO_HISTORY,
  storePicture, releasePicture, confirmPaste, view = 'auto', onView, zoom, decoratePage, paragraphMark, onPages, title, className, style, ruler: startRuler = false, marks: startMarks = false, outline = true, onFocusMode, words: hostWords = null,
}, ref) {
  const root = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [, setTurn] = useState(0);
  // Drawn on a server, and its scripts not there yet: what would be written then would be lost.
  const ready = useSyncExternalStore(never, () => true, () => false);
  const chooser = useRef<HTMLInputElement>(null);
  const [asking, setAsking] = useState<'table' | 'crop' | 'page' | 'header' | 'footer' | 'keys' | 'paragraph' | null>(null);
  const desk = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLDivElement>(null);
  const printer = useRef<NDocumentPagesHandle>(null);
  const [finding, setFinding] = useState<{ replace: boolean; asked: number } | null>(null);
  // What the format painter took, and whether it goes on after one selection.
  const [painting, setPainting] = useState<{ style: TextStyle; keep: boolean; at: number } | null>(null);
  // Said for a moment: the clipboard the browser would not give.
  const [hint, setHint] = useState<string | null>(null);
  // With the host's own update, in the same turn: the value it gives back is there when this is drawn.
  const render = useCallback(() => setTurn((turn) => turn + 1), []);
  // The sheets as large as there is room for, and how tall they stand together.
  const [room, setRoom] = useState<number | null>(null);
  const [roomHigh, setRoomHigh] = useState<number | null>(null);
  const [tall, setTall] = useState(0);
  const { width: pageWidth, height: pageHeight } = useMemo(() => pageGeometry(value.page), [value.page]);
  const sheetWidth = pageWidth * PX_MM;
  const fit = room === null ? 1 : Math.min(1, room / sheetWidth);
  // How it is seen, as the host first said, then as chosen in the View tab and the status bar; the host saying another resets it.
  const [given, setGiven] = useState({ view, zoom });
  const [seen, setSeen] = useState<{ view: 'pages' | 'flow' | 'auto'; zoom: number | 'width' | 'page' | undefined }>({ view, zoom });
  // The host saying what is seen already keeps the zoom chosen: it only follows `onView`.
  if (given.view !== view || given.zoom !== zoom) { setGiven({ view, zoom }); setSeen((now) => (given.zoom === zoom && now.view === view ? now : { view, zoom })); }
  const onePage = Math.min(room === null ? 1 : room / sheetWidth, roomHigh === null ? 1 : roomHigh / (pageHeight * PX_MM));
  const wanted = typeof seen.zoom === 'number' ? seen.zoom : seen.zoom === 'page' ? onePage : fit;
  const paged = seen.view === 'pages' || (seen.view === 'auto' && wanted >= LEGIBLE);
  const scale = paged ? wanted : 1;
  const [showRuler, setShowRuler] = useState(startRuler);
  // The kind of tab stop a press on the ruler places, as Word's selector: the editor's, never the document's.
  const [tabKind, setTabKind] = useState<TabKind>('start');
  const [showMarks, setShowMarks] = useState(startMarks);
  const viewSaid = useRef(onView);
  useLayoutEffect(() => { viewSaid.current = onView; });
  useEffect(() => { viewSaid.current?.(paged ? 'pages' : 'flow'); }, [paged]);
  const outlineSetup = typeof outline === 'object' ? outline : {};
  const [outlined, setOutlined] = useState(Boolean(outlineSetup.open));
  const [focusMode, setFocusMode] = useState(false);
  const focusTold = useRef(onFocusMode);
  focusTold.current = onFocusMode;
  const firstFocus = useRef(true);
  useEffect(() => { if (firstFocus.current) { firstFocus.current = false; return; } focusTold.current?.(focusMode); }, [focusMode]);
  const [laid, setLaid] = useState<Laid | null>(null);
  // What `print()` was asked with: it is what is printed, whatever is shown after.
  type Printed = Pick<NDocumentPagesProps, 'value' | 'host' | 'fonts' | 'locale' | 'messages' | 'decoratePage' | 'title' | 'extensions' | 'paragraphMark'>;
  /**
   * One `print()`: its own id, so that only it closes what it opened, and its own signal, so that
   * once cancelled nothing of it reaches the printer, whatever is asked after. `born`: the
   * document it was asked in, the only one the caret goes back to.
   */
  type PrintRequest = { id: number; answer: (printed: boolean) => void; problems: readonly PageProblem[] | null; drawn: Printed; preview: boolean; label?: string; controller: AbortController; born: number };
  const [printing, setPrinting] = useState<PrintRequest | null>(null);
  const requests = useRef(0);
  const sending = useRef(new Set<number>());
  const printingNow = useRef(printing);
  useLayoutEffect(() => { printingNow.current = printing; });
  /** Done with: answered, its dialog closed if it is still the one shown. */
  const ended = (request: PrintRequest, printed: boolean) => {
    request.controller.abort();
    request.answer(printed);
    setPrinting((now) => (now?.id === request.id ? null : now));
  };
  // After a print the keyboard is the text's again, once the dialog is gone; not in another document.
  const [back, setBack] = useState<number | null>(null);
  const toPrint = useRef<Printed>({ value, host, fonts, locale, messages: own, decoratePage, title, extensions, paragraphMark });
  useLayoutEffect(() => { toPrint.current = { value, host, fonts, locale, messages: own, decoratePage, title, extensions, paragraphMark }; });
  // Every `print()` not answered yet, from the moment it is asked: gone with one, even before it
  // was drawn or with its dialog open, the editor answers that it was not printed. Not when only
  // taken away and put back at once, as React's strict mode does.
  const unanswered = useRef(new Set<(printed: boolean) => void>());
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    session.attached = true;
    return () => {
      here.current = false;
      session.attached = false;
      setTimeout(() => { if (!here.current) { printingNow.current?.controller.abort(); for (const answer of [...unanswered.current]) answer(false); } }, 0);
    };
  }, []);
  const options = { onChange, onRefused, host, readOnly, history };
  const [session] = useState(() => new EditorSession(value, options, render));
  const [paster] = useState(() => new Paster(session, {}, render));
  useLayoutEffect(() => { session.options = { ...options, styles: offered }; paster.options = { storePicture, releasePicture, confirmPaste }; });
  // Only what came from outside is read whole: a change made here was checked as it was made, by
  // the same host. A host with other rules has the document read again.
  const problems = useMemo(() => (session.right && value === session.document && session.checkedWith === host ? [] : checkDocument(value, host)), [value, host]);
  const generation = useRef(session.generation);
  useLayoutEffect(() => {
    session.sync(value, !problems.length, host, documentId);
    paster.changed();
    if (generation.current === session.generation) return;
    // Another document: nothing asked in the last one goes on in it.
    generation.current = session.generation;
    updates.clear();
    setAsking(null);
    shapes.stop();
  });
  useEffect(() => () => paster.cancel(), [paster]);

  const messages = useMemo(() => messagesFor(locale, own), [locale, own]);
  const shown = problems.length ? null : session.state();
  const shapes = useDrawing(session, sheet, locale, messages, readOnly || !shown, shown?.picture);
  // The gallery's styles, which Enter at the end of a paragraph in one of them goes on from.
  const offered = useMemo(() => [...BUILT_IN_STYLES(messages).filter((each) => !ownStyles?.some((mine) => mine.key === each.key)), ...(ownStyles ?? [])], [messages, ownStyles]);
  const messagesRef = useRef(messages);
  messagesRef.current = messages;
  const setup = useMemo(() => setUpExtensions(extensions, host), [extensions, host]);
  const ribbonHandle = useRef<RibbonHandle>(null);
  // On a phone, the ribbon's tools at the foot of the editor, over the keyboard: found once drawn.
  const [dock, setDock] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { const found = root.current?.querySelector<HTMLElement>(':scope > .ne-ribbon > .ne-docked') ?? null; if (found !== dock) setDock(found); });
  const keepInSight = useKeepInSight(root, sheet, dock);
  useKeyboardInset(root, keepInSight);
  // One for each block, the same from one draw to the next.
  const [updates] = useState(() => new Map<string, ExtensionViewProps['update']>());
  const updateOf = (blockId: string) => {
    let update = updates.get(blockId);
    if (!update) {
      const born = session.generation;
      updates.set(blockId, update = (data, typing) => {
        // Asked in another document, as by an answer that came late: a block there with the same id is not this one.
        if (session.generation !== born) return false;
        const done = session.run({ type: 'extension', blockId, data, ...(typing ? { typing } : {}) });
        // Written in a field of the host's own: the keys stay there.
        if (done) session.wantsFocus = false;
        return done;
      });
    }
    return update;
  };
  // The pages are measured, and their bands drawn, without the marks: they take no room, and are only the sheet's.
  const measuring = useMemo<ContentOptions>(() => ({ pageBreak: messages.pageBreak, fonts, math: host.math, paragraphMark }), [messages, fonts, host, paragraphMark]);
  const drawing = useMemo<ContentOptions>(() => (showMarks ? { ...measuring, marks: true } : measuring), [measuring, showMarks]);
  const pictured = useMemo<BlockWords>(() => ({ picture: messages.picture, pictureMissing: messages.pictureMissing, unknownBlock: messages.unknownBlock }), [messages]);
  const editing = useMemo<TableEditing>(() => ({ session, paster, ready, cell: messages.cell }), [session, paster, ready, messages]);
  /** The browser says a selection changed a little after it did: a command looks for itself. */
  const look = useCallback(() => {
    const field = root.current?.ownerDocument.activeElement;
    const id = field && session.fields.get(field);
    const at = id && !session.composing && readRange(field as HTMLElement);
    if (at) session.select(session.inField(id, at));
  }, [session]);
  // A margin let go on a ruler: one change of the page, as Page setup makes it.
  const setMargins = useCallback((margins: PageMargins) => { session.run({ type: 'page', page: { margins } }); }, [session]);
  // An indent marker let go: what it moved, on every paragraph selected, one step to undo.
  const setIndents = useCallback((marker: IndentMarker, next: ParagraphIndents) => { session.run({ type: 'format', format: { paragraph: indentChange(marker, next) } }); }, [session]);
  // A tab stop placed, moved or taken off the ruler: that one, on every paragraph selected, one step to undo.
  const setTabStop = useCallback((tabStop: { from?: number; to?: TabStop }) => { session.run({ type: 'format', format: { tabStop } }); }, [session]);
  const commands = useMemo<NDocumentEditorHandle>(() => {
    const now = <T,>(run: () => T) => { look(); return run(); };
    return detachable(session, {
      undo: () => now(() => session.travel('undo')), redo: () => now(() => session.travel('redo')),
      format: (command) => now(() => session.format(command)), insertText: (text) => now(() => session.insert(text)),
      run: (command) => now(() => !session.composing && session.run(command)), selectMore: () => now(() => session.selectMore()),
      resize: ({ width, height }) => now(() => {
        const { table, picture } = session.state();
        if (picture) return Boolean(width) && session.run({ type: 'picture', change: { step: width! } });
        if (!table || session.composing) return false;
        if (width) return session.run({ type: 'table', change: { width: width * 5 } });
        if (!height || !sheet.current) return false;
        const drawn = rowHeight(sheet.current, table.blockId, table.cells.row);
        return session.run({ type: 'table', change: { height: (height > 0 ? Math.max(drawn, table.height ?? 0) : table.height ?? drawn) + height * 2 } });
      }),
      insertPicture: (file) => now(() => (session.composing ? Promise.resolve(false) : paster.insertPicture(file, session.selection))),
      open: (what) => now(() => {
        const { selection, picture, table } = session.state();
        if (what === 'keys') { setAsking(what); return; }
        if (what === 'paragraph') { if (!session.options.readOnly && !session.composing && session.state().text) setAsking(what); return; }
        const paging = what === 'page' || what === 'header' || what === 'footer';
        if ((!selection && !paging) || session.composing) return;
        if (what === 'picture') chooser.current?.click();
        else if (paging) { if (!session.options.readOnly) setAsking(what); }
        else if (what === 'table' ? !table : picture && !picture.cell) setAsking(what);
      }),
      print: ({ preview = false, document: other, label }: PrintOptions = {}) => new Promise((settle) => {
        const answer = (printed: boolean) => { if (unanswered.current.delete(answer)) settle(printed); };
        unanswered.current.add(answer);
        // Taken now: another document shown, or another copy chosen, after this changes nothing on paper.
        const drawn = other ? { ...toPrint.current, value: other } : toPrint.current;
        const request: PrintRequest = { id: ++requests.current, answer, problems: null, drawn, preview, ...(label ? { label } : {}), controller: new AbortController(), born: session.generation };
        setPrinting((now) => { if (now) { answer(false); return now; } return request; });
      }),
      find: ({ replace = false } = {}) => { look(); setFinding((was) => ({ replace: replace || Boolean(was?.replace), asked: (was?.asked ?? 0) + 1 })); },
      // The browser copies what has the keyboard: the words selected are given it first.
      copy: () => now(() => { session.focus(); return root.current?.ownerDocument.execCommand('copy') ?? false; }),
      cut: () => now(() => { if (session.options.readOnly || session.composing) return false; session.focus(); return root.current?.ownerDocument.execCommand('cut') ?? false; }),
      paste: async ({ plain = false, merge = false } = {}) => {
        look();
        if (session.options.readOnly || !session.selection || session.composing) return false;
        const data = new DataTransfer();
        try {
          const { clipboard } = navigator;
          if (plain || !clipboard.read) data.setData('text/plain', await clipboard.readText());
          else {
            for (const item of await clipboard.read()) {
              for (const type of item.types) {
                const blob = await item.getType(type);
                if (type === 'text/html' || type === 'text/plain') data.setData(type, await blob.text());
                else if (type.startsWith('image/')) data.items.add(new File([blob], `clipboard.${type.slice(6)}`, { type }));
              }
            }
          }
        } catch {
          if (session.attached) setHint(messagesRef.current.pasteDenied);
          return false;
        }
        // Gone, or its document another, while the browser answered: nothing is pasted.
        if (!session.attached || !session.selection) return false;
        setHint(null);
        paster.plain = plain;
        paster.merge = merge && !plain;
        paster.paste(data, session.selection);
        return true;
      },
      focus: (at) => session.focus(at), getState: () => now(() => session.state()), getHistory: () => session.getHistory(),
    });
  }, [session, paster, look]);
  useImperativeHandle(ref, () => commands, [commands]);

  // The host's own words, as they are when a tool is used: read late, by listeners and answers of the clipboard.
  const typed = useRef(hostWords);
  useLayoutEffect(() => { typed.current = hostWords; });
  /** The tools' commands while the host's words are typed in: what is for words goes to them, the rest as always. */
  const wordCommands = useMemo<EditorCommands>(() => {
    const native = (what: 'copy' | 'cut') => () => { typed.current?.focus(); return root.current?.ownerDocument.execCommand(what) ?? false; };
    return {
      ...commands, format: (command) => typed.current?.format(command) ?? false, copy: native('copy'), cut: native('cut'),
      paste: async () => {
        try {
          const words = await navigator.clipboard.readText();
          if (!typed.current || !words) return false;
          setHint(null);
          typed.current.focus();
          typed.current.insert(words);
          return true;
        } catch {
          if (session.attached) setHint(messagesRef.current.pasteDenied);
          return false;
        }
      },
    };
  }, [commands, session]);

  // The format painter: the next selection made with the pointer takes what it took, once, or until Escape.
  useEffect(() => {
    const on = sheet.current;
    if (!painting || !on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const done = () => {
      timer = setTimeout(() => {
        if (typed.current) {
          if (!typed.current.ranged) return;
          typed.current.format({ style: painting.style });
          if (!painting.keep) setPainting(null);
          return;
        }
        look();
        const { selection } = session;
        if (!selection || isGapSelection(selection) || isPictureSelection(selection) || (isTextSelection(selection) && selection.start === selection.end)) return;
        session.format({ style: painting.style });
        if (!painting.keep) setPainting(null);
      });
    };
    const doc = on.ownerDocument;
    const up = (event: PointerEvent) => { if (event.target instanceof Node && on.contains(event.target)) done(); };
    doc.addEventListener('pointerup', up);
    return () => { clearTimeout(timer); doc.removeEventListener('pointerup', up); };
  }, [painting, session, look]);
  // Another document: what was taken from the last is not painted on it.
  useEffect(() => { setPainting(null); setHint(null); }, [documentId]);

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
      const caret = session.caretIn(session.fields.get(field)!);
      // The focus back with no click is at the field's start: the caret returns to where the words were being typed.
      if (caret) placeRange(field, caret);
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
  usePointerSelection(session, sheet, !readOnly && !problems.length);
  usePressThrough(root, sheet, !readOnly && !problems.length);

  // ---- The pages ------------------------------------------------------------

  const right = !problems.length;
  useLayoutEffect(() => {
    const [on, under] = [desk.current, board.current];
    if (!on || !under || typeof ResizeObserver === 'undefined') return;
    const view = on.ownerDocument.defaultView;
    const look = () => {
      const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(on);
      setRoom(on.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
      // The height one page is fitted to: the room the pages scroll in, or the window less the editor's bars.
      const filling = root.current?.dataset.layout === 'fill';
      const bars = Array.from(root.current?.querySelectorAll<HTMLElement>(':scope > .ne-ribbon, :scope > .ne-toolbar, :scope > .ne-status') ?? []).reduce((sum, bar) => sum + bar.offsetHeight, 0);
      // The ruler stands over the page: one page is what is left under it.
      const ruler = on.querySelector<HTMLElement>(':scope > .ne-ruler');
      const over = ruler ? ruler.offsetHeight + parseFloat(getComputedStyle(ruler).marginBottom) : 0;
      setRoomHigh((filling ? on.clientHeight : (view?.innerHeight ?? 800) - bars) - parseFloat(paddingTop) - parseFloat(paddingBottom) - over);
      setTall(under.offsetHeight);
    };
    look();
    const observer = new ResizeObserver(look);
    for (const element of [on, under]) observer.observe(element);
    view?.addEventListener('resize', look);
    return () => { observer.disconnect(); view?.removeEventListener('resize', look); };
  }, [right, showRuler, paged]);
  const onLaid = useCallback((next: Laid) => setLaid((now) => (now?.stamp === next.stamp ? now : next)), []);
  const pages = paged && right ? laid : null;
  session.pages = pages?.pages.length ?? null;
  useViewAnchor(sheet, paged, pages?.stamp);
  // The places to write may stand a hair off the copy that was measured: put right once drawn, before it is seen.
  const [straight, setStraight] = useState<{ of: Laid; laid: Laid } | null>(null);
  useLayoutEffect(() => { if (pages && straight?.of !== pages && sheet.current) setStraight({ of: pages, laid: straighten(sheet.current, pages) }); }, [pages, straight]);
  const shifts = useShifts(pages && straight?.of === pages ? straight.laid.shifts : pages?.shifts);
  useEffect(() => { if (pages) onPages?.({ pages: pages.pages, problems: pages.problems }); }, [pages, onPages]);
  const print = useCallback(async (anyway: boolean, request: PrintRequest | null) => {
    // Sent once: a second click, or Enter held, while it is being sent does nothing.
    if (!request || request.controller.signal.aborted || sending.current.has(request.id)) return;
    sending.current.add(request.id);
    let found: readonly PageProblem[];
    const restore = () => { if (!session.options.readOnly && here.current && session.generation === request.born) session.focus(); };
    // A document that is not right has no pages to print, and pages gone print nothing.
    try {
      if (!printer.current) throw new Error('No pages');
      found = await printer.current.print({ anyway, signal: request.controller.signal, restore });
    } catch {
      // Cancelled: it was answered then.
      if (!request.controller.signal.aborted) ended(request, false);
      return;
    } finally {
      sending.current.delete(request.id);
    }
    if (request.controller.signal.aborted) return;
    if (found.length) { setPrinting((now) => (now?.id === request.id ? { ...now, problems: found } : now)); return; }
    ended(request, true);
    setBack(request.born);
  }, []);
  useEffect(() => {
    if (back === null) return;
    setBack(null);
    if (!readOnly && session.generation === back) session.focus();
  }, [back, readOnly, session]);
  // Shown first, it is printed when asked from the preview.
  const started = printing !== null && !printing.preview ? printing.id : null;
  useEffect(() => { if (started !== null) void print(false, printingNow.current); }, [started, print]);
  /** Where something that does not fit its page is. */
  const show = ({ blockId, row }: PageProblem) => {
    const on = sheet.current;
    if (!on) return;
    const block = value.blocks.find((item) => item.id === blockId);
    if (!readOnly) session.focus(row !== undefined && block?.kind === 'table' ? { blockId, cell: { row, column: 0 }, start: 0, end: 0 } : whole(blockId));
    const element = blockOf(on, blockId);
    showOn(on, row === undefined ? element : element?.querySelector(`[data-cell^="${row}:"]`) ?? element);
  };

  const { selection } = session;
  // After each draw: what it was painted on may have been drawn anew.
  useLayoutEffect(() => (sheet.current && !readOnly ? paintSelection(sheet.current, session.document, host, selection) : undefined));
  const moving = isRangeSelection(selection) ? selection.focus : null;
  useLayoutEffect(() => { if (moving && sheet.current) showPoint(sheet.current, moving); }, [moving]);

  /** From a text, where the browser's own selection stops: Shift with an arrow at its edge, or everything once all its words are. */
  function beyond(field: HTMLElement, id: string, key: string, shift: boolean): RangeSelection | null {
    const { document } = session;
    const length = lengthOf(field);
    if (key === 'a' && !shift) {
      const at = readRange(field);
      if (!at || at.start !== 0 || at.end < length) return null;
      const { blockId, cell } = fieldPlace(id);
      return cell ? whole(blockId) : selectAll(document, host);
    }
    const native = shift && key.startsWith('arrow') ? readDirected(field) : null;
    if (!native || fieldPlace(id).cell) return null;
    const inText = isTextSelection(session.inField(id, native.range));
    const rightward = native.rightToLeft ? 'arrowleft' : 'arrowright';
    const direction = key === 'arrowdown' || key === rightward ? 1 : -1;
    if (direction > 0 ? native.focus < length : native.focus > 0) return null;
    if (inText) {
      const from: RangeSelection = { anchor: { blockId: id, offset: native.anchor }, focus: { blockId: id, offset: native.focus } };
      const next = stepSelection(document, from, key === 'arrowdown' || key === 'arrowup' ? 'block' : 'character', direction, host);
      return next.focus.blockId === id ? null : next;
    }
    const at = session.inField(id, native.range);
    const index = !('before' in at) ? -1 : at.before === null ? document.blocks.length : document.blocks.findIndex((block) => block.id === at.before);
    const beside = document.blocks[direction > 0 ? index : index - 1];
    return beside ? { anchor: { blockId: beside.id, whole: true }, focus: { blockId: beside.id, whole: true } } : null;
  }

  /** The keys of a selection that is in no single text. */
  function onHeldKey(event: KeyboardEvent, key: string, held: DocumentSelection, take: (run: () => void) => void) {
    const { document } = session;
    const flow = flowOf(document, host);
    if (isCellSelection(held) || isPictureSelection(held)) { heldCellKey(session, sheet.current!, held, key, event.shiftKey, take); return; }
    const range: RangeSelection | null = isRangeSelection(held) ? held : null;
    const place = range && rangeIn(flow, range);
    const on = sheet.current;
    if (!range || !place || !on) return;
    const leave = (end: 'from' | 'to') => session.focus(caretAt(flow, place[end]));
    const mod = event.ctrlKey || event.metaKey;
    if (key === 'tab' && !mod && !event.altKey && !event.shiftKey) {
      const pieces = piecesOf(flow, place);
      if (pieces.length > 1 && pieces.every(({ block }) => block.kind === 'text')) take(() => commands.format({ indent: 1 }));
    } else if (key === 'escape') take(() => leave('to'));
    else if (key === 'home' || key === 'end') {
      const all = selectAll(document, host);
      take(() => (event.shiftKey && all ? session.focus({ anchor: range.anchor, focus: key === 'home' ? all.anchor : all.focus }) : leave(key === 'home' ? 'from' : 'to')));
    } else if (key === 'pageup' || key === 'pagedown') {
      take(() => { const scroller = scrollerOf(on); scroller.scrollBy({ top: (key === 'pageup' ? -0.9 : 0.9) * scroller.clientHeight }); });
    } else if (key.startsWith('arrow') && !event.altKey) {
      const across = key === 'arrowleft' || key === 'arrowright';
      const forward = across ? (key === 'arrowleft') === readsFromRight(on, range.focus) : key === 'arrowdown';
      if (!event.shiftKey) { take(() => leave(forward ? 'to' : 'from')); return; }
      const next = stepSelection(document, range, across && !mod ? 'character' : 'block', forward ? 1 : -1, host);
      const taken = rangeIn(flow, next);
      // Brought back to where it began: the caret again.
      take(() => (taken && !piecesOf(flow, taken).length ? leave('from') : session.focus(next)));
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const { target } = event;
    if (event.defaultPrevented || session.composing || event.nativeEvent.isComposing || !(target instanceof HTMLElement)) return;
    const key = shortcutKey(event);
    const mod = (event.ctrlKey || event.metaKey) && !event.altKey;
    const take = (run: () => void) => { event.preventDefault(); event.stopPropagation(); run(); };
    if (mod && find && (key === 'f' || (key === 'h' && !readOnly)) && !event.shiftKey) { take(() => commands.find({ replace: key === 'h' })); return; }
    if (mod && key === 'p' && !event.shiftKey && permissions?.print !== false) { take(() => void commands.print({ preview: Boolean(ribbon) })); return; }
    if (key === 'escape' && focusMode && !event.shiftKey && !mod) { take(() => setFocusMode(false)); return; }
    // The navigation pane closes with Escape from the text too, once a result was chosen; what was chosen stays selected.
    if (key === 'escape' && !event.shiftKey && !mod && outlined && outline !== false && !finding && !painting && !target.closest('.ne-toolbar, .ne-ribbon, .ne-outline, dialog')) { take(() => viewing.setOutline(false)); return; }
    if (mod && event.key === '/' && !event.shiftKey) { take(() => commands.open('keys')); return; }
    if (readOnly) return;
    if (key === 'escape' && painting) { take(() => setPainting(null)); return; }
    // What was done just before may still have the words to be given the keyboard once drawn: not after the tools were asked for.
    if (key === 'f10' && event.altKey) session.wantsFocus = false;
    if (key === 'f10' && event.altKey && ribbonHandle.current) { take(() => ribbonHandle.current!.focusTab()); return; }
    if (key === 'f1' && mod && ribbonHandle.current) { take(() => ribbonHandle.current!.fold()); return; }
    if (key === 'f10' && event.altKey) { take(() => Array.from(root.current!.querySelectorAll<HTMLElement>('.ne-tools button:enabled, .ne-toolbar button:enabled')).sort((a, b) => Number(Boolean(b.closest('.ne-tools'))) - Number(Boolean(a.closest('.ne-tools'))))[0]?.focus()); return; }
    if (key === 'escape' && target.closest('.ne-toolbar, .ne-ribbon')) { take(() => session.focus()); return; }
    const field = sheet.current?.contains(target) && session.fields.has(target) ? target : null;
    const holding = target === session.holder;
    // A field of the host's own bar keeps its keys.
    if (!field && !holding && target.closest('input, textarea, select, [contenteditable]')) return;
    const at = field && readRange(field);
    const id = field && session.fields.get(field);
    paster.plain = mod && event.shiftKey && key === 'v';
    const shortcut = setup.shortcuts.find(({ keys }) => pressed(keys, event, key));
    if (shortcut) { take(() => runTool(shortcut.tool)); return; }
    if (event.altKey && !event.ctrlKey && !event.metaKey && key.startsWith('arrow') && (field || holding)) {
      look();
      const { table, picture, selection: now } = session.state();
      const thing = Boolean(table || picture || isRangeSelection(now));
      if (key === 'arrowup' || key === 'arrowdown') { if (thing || event.shiftKey) take(() => commands.run({ type: 'move', to: key === 'arrowup' ? -1 : 1 })); }
      else if (event.shiftKey && (table || picture)) take(() => commands.resize({ width: key === 'arrowright' ? 1 : -1 }));
      return;
    }
    if (mod) {
      if (key === 'z') take(event.shiftKey ? commands.redo : commands.undo);
      else if (key === 'y') take(commands.redo);
      // Word's: Ctrl+Shift+8 (Ctrl+*), whichever the keyboard writes there.
      else if (event.shiftKey && (event.code === 'Digit8' || event.key === '*')) take(() => setShowMarks((on) => !on));
      else if (!holding && (!field || !at || !id)) return;
      else if (key === 'b' || key === 'i' || key === 'u') take(() => commands.format({ toggle: key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline' }));
      // Word's: Ctrl+= lowers the words, Ctrl+Shift+= (Ctrl++) raises them.
      else if (event.key === '=' || event.key === '+') take(() => commands.format({ toggle: event.key === '+' || event.shiftKey ? 'superscript' : 'subscript' }));
      // Word's: the size with its brackets (and < >, for a French keyboard), the indent, plain words, a new page.
      else if ([']', '>', '[', '<'].includes(event.key)) take(() => commands.format({ size: event.key === ']' || event.key === '>' ? 1 : -1 }));
      else if (key === 'm') take(() => commands.format({ indent: event.shiftKey ? -1 : 1 }));
      else if (key === ' ') take(() => commands.format({ clear: true }));
      else if (key === 'enter') take(() => { if (!holding) commands.run({ type: 'breakPage' }); });
      else if (key === 'a' && !event.shiftKey) {
        const all = holding ? selectAll(session.document, host) : beyond(field!, id!, key, false);
        take(() => {
          if (all) { session.focus(all); return; }
          placeRange(field!, { start: 0, end: Number.MAX_SAFE_INTEGER });
          // Known at once: a drawing before the browser says it would put the caret back.
          look();
        });
      } else if (holding && session.selection) onHeldKey(event, key, session.selection, take);
      return;
    }
    if (holding) { if (session.selection) onHeldKey(event, key, session.selection, take); return; }
    if (!field || !at || !id || event.altKey) return;
    if (fieldPlace(id).cell) { cellKey(session, sheet.current!, field, id, key, event.shiftKey, take); return; }
    // A tab, as Word's; over several paragraphs, a step further in, their words kept. Shift+Tab goes out of the text, for who has no pointer.
    if (key === 'tab' && !event.shiftKey) {
      const over = session.document.blocks.find((block) => block.id === fieldPlace(id).blockId);
      const several = over?.kind === 'text' && textOf(over.paragraphs).slice(at.start, at.end).includes('\n');
      take(() => { if (several) commands.format({ indent: 1 }); else session.run({ type: 'insertText', text: '\t', typed: true }, session.inField(id, at)); });
      return;
    }
    if (event.shiftKey) {
      const next = beyond(field, id, key, true);
      if (next) take(() => session.focus(next));
      return;
    }
    // Out of a text by its first or last line's edge, into the next.
    if (at.start !== at.end || (key !== 'arrowup' && key !== 'arrowdown')) return;
    const up = key === 'arrowup';
    const across = atEdgeLine(field, at.start, !up);
    if (across === null) return;
    const fields = Array.from(sheet.current!.querySelectorAll<HTMLElement>('[data-ne-field]'));
    const next = fields[fields.indexOf(field) + (up ? -1 : 1)];
    const there = next ? edgeLine(next, across, !up) ?? (up ? lengthOf(next) : 0) : 0;
    const range: TextRange = { start: there, end: there };
    if (next) take(() => session.focus(session.inField(session.fields.get(next)!, range)));
  }

  if (!shown) {
    return (
      <div ref={root} className={className ? `najm-editor ${className}` : 'najm-editor'} style={style} lang={locale} dir={directionOf(locale)}>
        <p className="ne-invalid" role="alert">{messages.invalid} <code dir="ltr">{`${problems[0].path} ${problems[0].message}`.trim()}</code></p>
      </div>
    );
  }

  // The host's words have the tools for words; what is selected in the document, their block, keeps its own.
  const state: EditorState = hostWords && !readOnly ? { ...shown, text: { ...hostWords.text, paragraph: {} }, hosted: { ranged: hostWords.ranged } } : shown;
  const acting = state.hosted ? wordCommands : commands;
  const limits = { ...DEFAULT_LIMITS, ...host.limits };
  // The ruler's indent markers: the first paragraph selected in words outside a table, as Word's, in that paragraph's direction.
  const caret = state.selection;
  const caretBlock = !state.hosted && isTextSelection(caret) && !caret.cell && state.text ? value.blocks.find((block) => block.id === caret.blockId) : undefined;
  let rulerIndents: RulerIndents | undefined;
  let rulerTabs: RulerTabs | undefined;
  if (isTextSelection(caret) && caretBlock?.kind === 'text' && state.text) {
    const { paragraph } = state.text;
    const [from, to] = [Math.min(caret.start, caret.end), Math.max(caret.start, caret.end)];
    const written = textOf(caretBlock.paragraphs);
    const [first, last] = [from, Math.max(from, to - 1)].map((at) => written.slice(0, at).split('\n').length - 1);
    const words = caretBlock.paragraphs[first] ?? '';
    const way = paragraphWay(paragraph.direction, words, value.language);
    rulerIndents = { indents: paragraphIndents(paragraph), rightToLeft: way === 'rtl', change: setIndents };
    const layouts = new Map(caretBlock.layout?.map((each) => [each.index, each]));
    rulerTabs = { stops: rulerStops(Array.from({ length: last - first + 1 }, (_, index) => layouts.get(first + index) ?? {})), kind: tabKind, change: setTabStop };
  }
  const rulerRTL = rulerIndents?.rightToLeft ?? directionOf(value.language) === 'rtl';
  const home: HomeSetup = {
    defaults: value.defaults, fonts: fonts ? Object.keys(fonts) : DEFAULT_FONTS, stacks: fonts, locale, painting: Boolean(painting), back: () => { if (typed.current) typed.current.focus(); else session.focus(); },
    limits: { tableRows: limits.tableRows, tableColumns: limits.tableColumns },
    styles: offered,
    paint: (keep) => {
      const now = Date.now();
      // A second press soon after the first is a double one: it keeps painting.
      if (painting && !painting.keep && now - painting.at < 500) { setPainting({ ...painting, keep: true }); return; }
      if (painting) { setPainting(null); return; }
      look();
      const taken = typed.current?.text ?? session.state().text;
      if (taken) setPainting({ style: taken.style, keep, at: now });
    },
  };
  /** A tool of the host's, run on what is selected now, when it says it can. */
  function runTool(tool: ExtensionTool, asked?: Parameters<ExtensionTool['run']>[2]) {
    look();
    const now = session.state();
    if (now.readOnly || (tool.enabled && !tool.enabled(now))) return;
    tool.run(commands, now, asked);
    // A number has the keyboard until it is all typed, or its steps are all pressed.
    if (asked && root.current?.ownerDocument.activeElement?.closest('.ne-number')) session.wantsFocus = false;
  }
  const toolItem = (tool: ExtensionTool): ToolItem => {
    const { label, icon, caption } = tool;
    const enabled = !readOnly && (tool.enabled?.(state) ?? true);
    return tool.number
      ? { kind: 'number', label, icon, caption, number: tool.number(state), enabled, locale, commit: (value, typed) => runTool(tool, { value, typed }), back: home.back }
      : { kind: 'button', label, icon, caption: caption ?? undefined, wide: caption !== null, run: () => runTool(tool), enabled, pressed: tool.pressed?.(state) };
  };
  const grouped = (tools: readonly ExtensionTool[]) => tools.map((tool) => ({ group: tool.group, item: toolItem(tool) }));
  const chosen = state.extension && setup.byType.get(state.extension.type);
  const chosenTools = chosen && grouped((chosen.tools ?? []).filter((tool) => tool.tab === 'selected'));
  // A tab the ribbon has not: its tools are in Insert, those of a block selected in a tab of its own.
  const hostTabs = typeof ribbon === 'object' ? ribbon.tabs : undefined;
  const hasTab = (tab: string | undefined) => Boolean(hostTabs?.some(({ id }) => `host:${id}` === tab));
  const chosenTab = chosen && hasTab(chosen.tab) ? chosen.tab : undefined;
  const ownTools: OwnTools = {
    tabs: (tab) => {
      const given = Array.from(setup.byType.values());
      const on = (tool: ExtensionTool) => (tool.tab?.startsWith('host:') && !hasTab(tool.tab) ? 'insert' : tool.tab ?? 'insert') === tab;
      if (!tab.startsWith('host:')) return given.flatMap(({ type, label, tools = [] }) => ownGroups(`own:${type}`, label, grouped(tools.filter(on))));
      // Its groups are the host's, whichever block brings each tool: the block selected first, those of one name together.
      const rest = given.flatMap(({ label, tools = [] }) => grouped(tools.filter(on)).map((tool) => ({ ...tool, group: tool.group ?? label })));
      const first = chosen && chosenTab === tab ? (chosenTools ?? []).map((tool) => ({ ...tool, group: tool.group ?? chosen.label })) : [];
      return ownGroups(tab, '', [...first, ...rest]);
    },
    selected: chosenTools && chosen ? { type: chosen.type, label: chosen.label, tab: chosenTab, items: chosenTools.map(({ item }) => item), groups: ownGroups('own', chosen.label, chosenTools) } : null,
  };
  const size: CSSProperties = { ...typeOf(value, fonts), ...sheetSizes(value.page, pages?.room), ...(pages ? { minHeight: pages.height } : {}) };
  const copying = permissions?.copy === false ? { onCopyCapture: refuse, onCutCapture: refuse, onDragStartCapture: refuse } : {};
  const printable = permissions?.print !== false;
  const close = () => { setAsking(null); session.focus(); };
  // A zoom chosen is for the pages, however small.
  const zoomTo = (next: number | 'width' | 'page') => setSeen(() => ({ view: 'pages', zoom: typeof next === 'number' ? Math.min(ZOOM_MOST, Math.max(ZOOM_LEAST, Math.round(next * 100) / 100)) : next }));
  const viewing: ViewSetup = {
    paged, scale, zoom: seen.zoom, ruler: showRuler, outline: outline === false ? null : outlined, focus: focusMode, locale,
    setView: (next) => setSeen((now) => ({ ...now, view: next })),
    setZoom: zoomTo,
    zoomBy: (by) => zoomTo(Math.round((scale + by) * 10) / 10),
    setRuler: setShowRuler,
    marks: showMarks,
    setMarks: (on) => { setShowMarks(on); session.focus(); },
    setOutline: (open) => { setOutlined(open); if (!open) session.focus(); },
    setFocus: (on) => { setFocusMode(on); session.focus(); },
  };
  /** A double click on the top or the foot of a page: its lines there, in the page's dialog. */
  const onDeskDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    const on = sheet.current;
    // Only the margins at the top and the foot are looked at: nothing is written there, a table going on included.
    if (!readOnly && shapes.editShape && event.target instanceof Element && event.target.closest('.ne-frame, .ne-shape-box, [data-picture]')) { shapes.editShape(); return; }
    if (readOnly || !pages || !on || !(event.target instanceof Element) || event.target.closest('input, button, .ne-handles, .ne-ruler')) return;
    const box = on.getBoundingClientRect();
    if (event.clientX < box.left || event.clientX > box.right) return;
    const y = (event.clientY - box.top) / (scale || 1);
    const place = pages.sheets.find(({ top, height }) => y >= top && y < top + height);
    if (!place) return;
    const { margins } = pageGeometry(value.page);
    if (y - place.top < margins.top * PX_MM) setAsking('header');
    else if (place.top + place.height - y < margins.bottom * PX_MM) setAsking('footer');
  };
  const leave = () => { if (printing) ended(printing, false); if (!readOnly) session.focus(); };
  const bar = typeof toolbar === 'function' ? toolbar(state, acting) : !toolbar || readOnly ? null : ribbon
    ? <Ribbon state={state} commands={acting} messages={messages} page={value.page} find={find} print={printable} own={ownTools} home={home} viewing={viewing} folded={typeof ribbon === 'object' && ribbon.folded} handle={ribbonHandle} draw={shapes.draw} recent={shapes.recent} editShape={shapes.editShape} {...(typeof ribbon === 'object' ? { start: ribbon.start, title: ribbon.title, end: ribbon.end, below: ribbon.below, file: ribbon.file, checks: ribbon.checks, tabs: ribbon.tabs } : {})} />
    : <Toolbar state={state} commands={acting} messages={messages} page={value.page} find={find} print={printable} own={Array.from(setup.byType.values()).flatMap(({ tools = [] }) => tools.filter((tool) => tool.tab !== 'selected').map(toolItem))} />;
  const { selected, table } = state;
  const taken = isCellSelection(selection) && table ? `${messages.cells} ${table.cells.rows} × ${table.cells.columns}` : selected && (['paragraphs', 'tables', 'pictures', 'others'] as const).flatMap((kind) => (selected[kind] ? [`${messages[kind]} ${selected[kind]}`] : [])).join(', ');
  const said = taken ? `${messages.selected} ${taken}` : isPictureSelection(selection) ? `${messages.selected} ${messages.pictures} 1` : '';

  return (
    <div ref={root} className={className ? `najm-editor ${className}` : 'najm-editor'} style={style} lang={locale} dir={directionOf(locale)} data-read-only={readOnly ? '' : undefined} data-layout={layout === 'fill' ? 'fill' : undefined} data-focus={focusMode ? '' : undefined} onKeyDown={onKeyDown}>
      {/* Put away, not taken away: the tab chosen and the tools stay as they were. */}
      {bar}
      {focusMode && <button type="button" className="ne-leave-focus" onClick={() => viewing.setFocus(false)}>{messages.leaveFocus}<kbd dir="ltr">Esc</kbd></button>}
      {finding && <FindBar session={session} document={value} sheet={sheet} replacing={finding.replace} asked={finding.asked} readOnly={readOnly} messages={messages} onClose={() => setFinding(null)} />}
      <div className="ne-body">
      {outlined && outline !== false && !focusMode && (
        <Outline document={value} host={host} groups={outlineSetup.groups} messages={messages} onClose={() => viewing.setOutline(false)} go={(at) => {
          session.focus(at);
          // Over the page on a narrow screen: it goes, so that what was chosen is seen.
          if (root.current?.ownerDocument.defaultView?.matchMedia(NARROW_OUTLINE).matches) viewing.setOutline(false);
        }} />
      )}
      {showRuler && paged && <VerticalRuler page={value.page} scale={scale} desk={desk} stamp={pages?.stamp} locale={locale} messages={messages} onMargins={readOnly ? undefined : setMargins} selector={readOnly ? undefined : { kind: tabKind, rightToLeft: rulerRTL, choose: setTabKind }} />}
      <div ref={desk} className="ne-desk" onDoubleClick={onDeskDoubleClick} {...copying}>
        {showRuler && paged && <Ruler page={value.page} scale={scale} rightToLeft={rulerRTL} locale={locale} messages={messages} desk={desk} onMargins={readOnly ? undefined : setMargins} indents={rulerIndents} tabs={rulerTabs} />}
        {!readOnly && <RangeField session={session} paster={paster} label={said || messages.text} placed={session.placed} />}
        {/* Zoomed: the room it takes is the scaled one, centred once; what is scaled starts at its left and is turned from there, whatever the direction. */}
        <div className="ne-seen" data-scaled={paged && scale !== 1 ? '' : undefined} style={paged && scale !== 1 ? { width: sheetWidth * scale, height: tall * scale } : undefined}>
        <div ref={board} className="ne-board" dir={paged && scale !== 1 ? directionOf(locale) : undefined} style={paged ? { width: sheetWidth, ...(scale === 1 ? {} : { transform: `scale(${scale})` }) } : undefined}>
        <div ref={sheet} className="ne-sheet ne-flow ne-type" data-packed={packed(value)} data-painting={painting ? '' : undefined} data-view={paged ? 'pages' : 'flow'} lang={value.language} dir={directionOf(value.language)} style={size} tabIndex={readOnly ? -1 : undefined}>
          {session.items(value).map((item) => {
            const id = item.kind === 'gap' ? item.id : item.block.id;
            const block = item.kind === 'gap' ? undefined : item.block;
            const shift = shifts.get(id);
            if (item.kind === 'block' && item.locked) {
              // A text another app said something of is read here, not written in.
              if (item.block.kind === 'text') return <div key={id} className="ne-text" data-block={id} data-locked="" style={pushed(shift)}><TextContent content={item.block} blockId={id} turns={shift?.turns} listFrom={item.listFrom} {...drawing} /></div>;
              return <UnknownView key={id} id={id} shift={shift} type={item.block.kind === 'extension' ? item.block.type : ''} messages={messages} />;
            }
            if (block?.kind === 'image') return <ImageView key={id} block={block} host={host} words={pictured} shift={shift} />;
            if (block?.kind === 'table') {
              const here = session.placedIn !== undefined && fieldPlace(session.placedIn).blockId === id;
              return <TableView key={id} block={block} host={host} words={pictured} options={drawing} shift={shift} editing={readOnly ? undefined : editing} placedIn={here ? session.placedIn : undefined} placed={here ? session.placed : 0} />;
            }
            if (block?.kind === 'extension') return <ExtensionView key={id} block={block} host={host} setup={setup} mode={readOnly ? 'read' : 'edit'} language={value.language} words={messages} selected={state.extension?.blockId === id} update={readOnly ? undefined : updateOf(id)} shift={shift} />;
            const listFrom = item.kind === 'block' ? item.listFrom : 0;
            if (readOnly) return <div key={id} className="ne-text" data-block={id} style={pushed(shift)}><TextContent content={block!} blockId={id} turns={shift?.turns} listFrom={listFrom} {...drawing} /></div>;
            return <TextField key={id} session={session} paster={paster} id={id} block={block} shift={shift} listFrom={listFrom} label={messages.text} options={drawing} ready={ready} placed={session.placedIn === id ? session.placed : 0} />;
          })}
        </div>
        {pages && <PageBands laid={pages} document={value} host={host} words={pictured} options={measuring} decorate={decoratePage} />}
        </div>
        </div>
        <Handles session={session} sheet={sheet} active={!readOnly} />
        {paged && ready && <PageMeasure document={value} host={host} words={pictured} options={measuring} onLaid={onLaid} setup={setup} />}
      </div>
      </div>
      {shapes.display}
      {hint && (
        <div className="ne-notice" role="status">
          <span>{hint}</span>
          <button type="button" onClick={() => { setHint(null); session.focus(); }}>{messages.close}</button>
        </div>
      )}
      {pages && pages.problems.length > 0 && (
        <div className="ne-notice" role="status">
          <span>{messages.tooTall.replace('{page}', String(pages.problems[0].page + 1))}</span>
          <button type="button" onClick={() => show(pages.problems[0])}>{messages.show}</button>
        </div>
      )}
      {toolbar === true && !readOnly && !ribbon && <Tools state={state} commands={commands} messages={messages} own={ownTools.selected ?? undefined} />}
      {status && (
        <StatusBar sheet={sheet} pages={pages} scale={scale} language={value.language} locale={locale} messages={messages} ready={ready} said={said}
          zoom={paged && !(typeof status === 'object' && status.zoom === false) ? { least: ZOOM_LEAST, most: ZOOM_MOST, set: zoomTo, fitted: seen.zoom === undefined || seen.zoom === 'width' } : null}
          {...(typeof status === 'object' ? { start: status.start, end: status.end } : {})} />
      )}
      {!readOnly && (
        <input ref={chooser} type="file" accept="image/*" hidden aria-hidden="true" tabIndex={-1} onChange={({ currentTarget }) => {
          const file = currentTarget.files?.[0];
          currentTarget.value = '';
          if (file) void commands.insertPicture(file);
        }} />
      )}
      {!readOnly && <div className="ne-said" role="status">{said}</div>}
      {paster.asking && <PasteDialog notices={paster.asking.notices} answer={paster.asking.answer} messages={messages} />}
      {asking === 'table' && (
        <TableDialog rows={limits.tableRows} columns={limits.tableColumns} messages={messages} onCancel={close} onInsert={(rows, columns, header) => { close(); session.run({ type: 'insertTable', rows, columns, header }); }} />
      )}
      {asking === 'keys' && <KeysDialog keys={keysOf(messages, { find, print: printable, writing: !readOnly })} messages={messages} onClose={close} />}
      {asking === 'paragraph' && state.text && (
        <ParagraphDialog paragraphs={() => selectedParagraphs(session.document, session.selection, host)} page={value.page} language={value.language} type={typeOf(value, fonts)} options={measuring}
          locale={locale} messages={messages} onCancel={close}
          accept={(format) => !session.selection || session.result({ type: 'format', format }).status !== 'refused'}
          onSet={(format) => { close(); session.format(format); }} />
      )}
      {(asking === 'page' || asking === 'header' || asking === 'footer') && (
        <PageDialog page={value.page} messages={messages} onCancel={close} focus={asking === 'page' ? undefined : asking} accept={(page) => session.result({ type: 'page', page }).status !== 'refused'} onSet={(page) => { close(); session.run({ type: 'page', page }); }} />
      )}
      {printing && !printing.preview && (
        <div className="ne-away" aria-hidden="true">
          <NDocumentPages ref={printer} {...printing.drawn} />
        </div>
      )}
      {printing?.preview && (
        <PrintPreview drawn={printing.drawn} label={printing.label} printer={printer} found={printing.problems} messages={messages} onCancel={leave}
          onShow={(problem) => { ended(printing, false); show(problem); }} onPrint={(anyway) => void print(anyway, printing)} />
      )}
      {printing?.problems && !printing.preview && (
        <PrintDialog problems={printing.problems} messages={messages} onCancel={() => { ended(printing, false); if (!readOnly) session.focus(); }}
          onShow={() => { const [first] = printing.problems!; ended(printing, false); show(first); }} onPrint={() => void print(true, printing)} />
      )}
      {asking === 'crop' && state.picture && (
        <CropDialog picture={state.picture} host={host} messages={messages} onCancel={close} accept={(crop) => session.result({ type: 'picture', change: { crop } }).status !== 'refused'}
          onCrop={(crop) => { close(); session.run({ type: 'picture', change: { crop } }); }} />
      )}
    </div>
  );
});

/**
 * What each command answers once its editor is gone, kept by a host or called by a late answer:
 * nothing is done, nothing is printed, and no host is told. Null: it only reads, and still may.
 * Every command says its own, so that a new one cannot forget.
 */
const GONE: { [Name in keyof NDocumentEditorHandle]: NDocumentEditorHandle[Name] | null } = {
  undo: () => false, redo: () => false, format: () => false, insertText: () => false, run: () => false, selectMore: () => false, resize: () => false,
  insertPicture: () => Promise.resolve(false), print: () => Promise.resolve(false), open: () => {}, find: () => {}, focus: () => {},
  copy: () => false, cut: () => false, paste: () => Promise.resolve(false),
  getState: null, getHistory: null,
};
function detachable(session: EditorSession, handle: NDocumentEditorHandle): NDocumentEditorHandle {
  const guarded = Object.entries(handle).map(([name, command]: [string, (...args: unknown[]) => unknown]) => {
    const gone = GONE[name as keyof NDocumentEditorHandle] as ((...args: unknown[]) => unknown) | null;
    return [name, gone ? (...args: unknown[]) => (session.attached ? command(...args) : gone(...args)) : command];
  });
  return Object.fromEntries(guarded) as unknown as NDocumentEditorHandle;
}

const pushed = (shift: Shift | undefined) => (shift?.push === undefined ? undefined : { marginTop: shift.push });
const NO_SHIFTS: ReadonlyMap<string, Shift> = new Map();
/** The same object for each block that goes down as it did: only what moved is drawn again. */
function useShifts(next: ReadonlyMap<string, Shift> = NO_SHIFTS): ReadonlyMap<string, Shift> {
  const last = useRef(NO_SHIFTS);
  const shifts = useMemo(() => new Map([...next].map(([id, shift]) => { const before = last.current.get(id); return [id, before && sameJson(before, shift) ? before : shift]; })), [next]);
  useLayoutEffect(() => { last.current = shifts; }, [shifts]);
  return shifts;
}
const lengthOf = (field: HTMLElement) => textOf(fieldParagraphs(field)).length;
/** Nor does it reach the field, which would copy by itself. */
const refuse = (event: { preventDefault: () => void; stopPropagation: () => void }) => { event.preventDefault(); event.stopPropagation(); };
