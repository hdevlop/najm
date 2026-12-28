import { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import { directionOf } from '../document/direction';
import { checkDocument } from '../document/check';
import { DocumentError } from '../document/document';
import type { EditorHost } from '../document/host';
import { pageGeometry, type DocumentPage, type EditorDocument, type TableBlock, type TextBlock } from '../document/model';
import { PX_MM, pageNumber, type PageRoom } from '../page/sheet';
import { tablePart } from '../text/grid';
import { ImageView, packed, TableView, type PictureWords } from './blocks';
import { ExtensionView, NO_EXTENSIONS, setUpExtensions, type EditorExtension, type ExtensionSetup } from './extensions';
import { layTabs } from './tabs';
import { SHEET_GAP, blocksOn, layPages, type Laid, type Measured, type PageProblem, type PageSlice } from './measure';
import { messagesFor, type EditorMessages } from './messages';
import { printSheets, type PrintSending } from './print';
import { TextContent, fontFamily, type ContentOptions, type FontStacks, type ParagraphMark } from './TextContent';

export type BlockWords = PictureWords & Pick<EditorMessages, 'unknownBlock'>;
/** The share of a block a page shows; null for none of it. */
type ShareOf = (blockId: string) => PageSlice | null;
const everything: ShareOf = (blockId) => ({ blockId, from: 0, to: null });

/** What a document's words are written in where nothing else is said. */
export const typeOf = ({ defaults: { font, pt } = {} }: Pick<EditorDocument, 'defaults'>, fonts?: FontStacks): CSSProperties =>
  ({ ...(font ? { fontFamily: fontFamily(font, fonts) } : {}), ...(pt ? { fontSize: `${pt}pt` } : {}) });

/** What a block leaves under it, and a hair: a picture as tall as the page has that much less. */
const UNDER_MM = 2.5;
/** The sheet's sizes, as the styles read them. */
export function sheetSizes(page: DocumentPage, room?: PageRoom) {
  const { width, height, margins, textHeight } = pageGeometry(page);
  const tall = room ? Math.min(room.body, room.firstBody) : textHeight;
  return {
    '--ne-page-width': `${width}mm`, '--ne-page-height': `${height}mm`, '--ne-page-right': `${margins.right}mm`, '--ne-page-left': `${margins.left}mm`,
    '--ne-page-top': `${room?.firstTop ?? margins.top}mm`, '--ne-page-bottom': `${room?.bottom ?? margins.bottom}mm`, '--ne-picture-height': `${Math.max(1, tall - UNDER_MM)}mm`,
  } as CSSProperties;
}

const TextShare = memo(function TextShare({ block, listFrom, from, to, locked, options }: { block: TextBlock; listFrom: number; from: number; to: number | null; locked: boolean; options: ContentOptions }) {
  return <div className="ne-text" data-block={block.id} data-locked={locked ? '' : undefined}><TextContent content={block} blockId={block.id} part={from || to !== null ? { from, to } : undefined} listFrom={listFrom} {...options} /></div>;
});
const TableShare = memo(function TableShare({ block, from, to, ...rest }: { block: TableBlock; from: number; to: number | null; host: EditorHost; words: PictureWords; options: ContentOptions }) {
  const part = useMemo(() => tablePart(block, from, to), [block, from, to]);
  return <TableView block={part} {...rest} />;
});

/** A document's blocks as they are read and printed, or a page's share of them: the same drawing as where they are written. */
function Blocks({ document, host, words, options, share, setup, feet }: { document: EditorDocument; host: EditorHost; words: BlockWords; options: ContentOptions; share: ShareOf; setup: ExtensionSetup; feet?: Laid['feet'] }) {
  return blocksOn(document, host).map(({ block, locked, listFrom }) => {
    const slice = share(block.id);
    if (!slice) return null;
    const { from, to } = slice;
    if (block.kind === 'text') return <TextShare key={block.id} block={block} listFrom={listFrom} from={from} to={to} locked={locked} options={options} />;
    if (block.kind === 'table') return <TableShare key={block.id} block={block} from={from} to={to} host={host} words={words} options={options} />;
    if (block.kind === 'image') return <ImageView key={block.id} block={block} host={host} words={words} push={feet?.get(block.id)} />;
    return <ExtensionView key={block.id} block={block} host={host} setup={setup} mode="print" language={document.language} words={words} />;
  });
}

const RunningFoot = ({ text, number, measured }: { text: string; number: string | null; measured?: boolean }) => (
  <div className="ne-foot" data-running={measured ? 'foot' : undefined}><span dir="auto">{text}</span>{number && <span className="ne-number" dir="ltr">{number}</span>}</div>
);
/** The lines that run on a page, in its margins: they are no part of the document's words. */
type HeadProps = { page: DocumentPage; host: EditorHost; words: PictureWords; options: ContentOptions };
function Head({ page, host, words, options, measured }: HeadProps & { measured?: boolean }) {
  if (!page.headerTable && !page.header) return null;
  return <div className="ne-head" dir={page.headerTable ? undefined : 'auto'} data-running={measured ? 'head' : undefined}
    style={page.headerTable ? { top: page.headerOffset === undefined ? undefined : `${page.headerOffset}mm`, color: 'inherit', fontSize: 'inherit' } : undefined}>
    {page.headerTable ? <TableView block={page.headerTable} host={host} words={words} options={options} /> : page.header}
  </div>;
}
function Running({ page, index, count, host, words, options }: HeadProps & { index: number; count: number }) {
  const number = pageNumber(page, index, count);
  return (
    <>
      {page.frame && <div style={{ position: 'absolute', pointerEvents: 'none', inset: `${page.frame.inset}pt`, border: `${page.frame.width}pt ${page.frame.double ? 'double' : 'solid'} #${page.frame.color}` }} />}
      {(index > 0 || host.firstPageHeader !== false) && <Head page={page} host={host} words={words} options={options} />}
      {page.footer ? <RunningFoot text={page.footer} number={number} /> : number && <div className="ne-foot ne-alone"><span className="ne-number" dir="ltr">{number}</span></div>}
    </>
  );
}

/**
 * The document laid out once as a single flow, out of sight, and dealt onto
 * pages whenever its words, its sheet or its fonts change. Nothing in it can
 * be typed in or selected: the pages never depend on the editor around them.
 */
export const PageMeasure = memo(function PageMeasure({ document, host, words, options, onLaid, setup = NO_EXTENSIONS }: {
  document: EditorDocument; host: EditorHost; words: BlockWords; options: ContentOptions; onLaid: (laid: Laid) => void; setup?: ExtensionSetup;
}) {
  const root = useRef<HTMLDivElement>(null);
  const flow = useRef<HTMLDivElement>(null);
  const [kept] = useState<Measured>(() => new WeakMap());
  const arrivals = useRef(0);
  const { page } = document;
  const measure = useCallback(() => {
    const element = flow.current;
    if (!element?.offsetWidth) return;
    // A font that arrived, or the flow's width, moves what is before a tab: laid again before the lines are counted.
    layTabs(element);
    const tall = (name: string) => root.current!.querySelector<HTMLElement>(`[data-running=${name}]`)?.offsetHeight ?? 0;
    const { fontFamily: font, fontSize, lineHeight } = getComputedStyle(element);
    const look = [element.offsetWidth, font, fontSize, lineHeight, element.ownerDocument.defaultView?.devicePixelRatio, arrivals.current].join('|');
    onLaid(layPages(element, document, host, { head: tall('head'), foot: tall('foot') }, kept, look));
  }, [document, host, kept, onLaid]);
  // Before anything is painted; and again when a font arrives, or something in it grows by itself.
  useLayoutEffect(measure, [measure, words, options, setup]);
  const latest = useRef(measure);
  useLayoutEffect(() => { latest.current = measure; });
  useEffect(() => {
    const element = flow.current;
    if (!element) return;
    const { fonts } = element.ownerDocument;
    const arrived = () => { arrivals.current++; latest.current(); };
    const observer = new ResizeObserver(() => latest.current());
    observer.observe(element);
    fonts?.addEventListener('loadingdone', arrived);
    return () => { observer.disconnect(); fonts?.removeEventListener('loadingdone', arrived); };
  }, []);
  return (
    <div ref={root} className="ne-measure ne-type" aria-hidden="true" lang={document.language} dir={directionOf(document.language)} style={{ ...typeOf(document, options.fonts), ...sheetSizes(page) }}>
      <div ref={flow} className="ne-flow" data-packed={packed(document)}><Blocks document={document} host={host} words={words} options={options} share={everything} setup={setup} /></div>
      <Head page={page} host={host} words={words} options={options} measured />
      {page.footer && <RunningFoot text={page.footer} number={page.numbers === 'none' ? null : '99 / 99'} measured />}
    </div>
  );
});

/** What a host draws on each page beside the document: a frame, a watermark. It takes no room from the writing. */
export type PageDecoration = (index: number, count: number) => ReactNode;
/** The pages of a document, and what does not fit them. */
export type PageLayout = Pick<Laid, 'pages' | 'problems'>;

/** Over an editor's sheet: the desk between two pages, what runs in their margins, and the header a table repeats. */
export const PageBands = memo(function PageBands({ laid: { sheets, room }, document, host, words, options, decorate }: {
  laid: Laid; document: EditorDocument; host: EditorHost; words: BlockWords; options: ContentOptions; decorate?: PageDecoration;
}) {
  const { page, blocks, language } = document;
  return (
    <div className="ne-bands ne-type" aria-hidden="true" lang={language} dir={directionOf(language)} style={{ ...typeOf(document, options.fonts), ...sheetSizes(page, room) }}>
      {sheets.map(({ top, height, writing, again, cover }, index) => {
        const table = again === undefined ? undefined : blocks.find((block) => block.id === again);
        return (
          <div key={index}>
            {cover !== undefined && <div className="ne-cover" style={{ top: cover, height: writing - cover }} />}
            <div className="ne-edge" style={{ top, height }}>{decorate?.(index, sheets.length)}<Running page={page} index={index} count={sheets.length} host={host} words={words} options={options} /></div>
            {index > 0 && <div className="ne-between" style={{ top: top - SHEET_GAP, height: SHEET_GAP }} />}
            {table?.kind === 'table' && <div className="ne-again ne-flow" style={{ top: writing }}><TableShare block={table} from={table.rows.length} to={table.rows.length} host={host} words={words} options={options} /></div>}
          </div>
        );
      })}
    </div>
  );
});

export interface NDocumentPagesProps {
  value: EditorDocument;
  /** What the application brings. Keep the same object from one render to the next. */
  host?: EditorHost;
  fonts?: FontStacks;
  /** The language of what is said around the document. */
  locale?: string;
  messages?: Partial<EditorMessages>;
  /** How large the sheets are seen: 1 is their size on paper. What is printed is never scaled. */
  zoom?: number;
  decoratePage?: PageDecoration;
  /** What is drawn at the end of a paragraph's first line for its annotations. Keep the same function until what it says changes. */
  paragraphMark?: ParagraphMark;
  /** Told of the pages each time they are laid another way. */
  onPages?: (layout: PageLayout) => void;
  /** The name a PDF is saved under. None: the page's own title. */
  title?: string;
  /** How the host's blocks are drawn, as for the editor. Keep the same list from one render to the next. */
  extensions?: readonly EditorExtension[];
  className?: string;
  style?: CSSProperties;
}
export interface NDocumentPagesHandle {
  /**
   * Opens the browser's printer window. What would not be on paper as it
   * should is given back instead, and nothing is printed; `anyway` prints it
   * all the same. A document that is not right is not printed: it fails at
   * once with a `DocumentError`, and so does a print still waiting for its
   * pages when the document turns wrong. Pages taken away before they are
   * laid out fail it with an `AbortError`.
   */
  print: (options?: { anyway?: boolean } & PrintSending) => Promise<readonly PageProblem[]>;
}

const NO_HOST: EditorHost = {};
const never = () => () => {};

/** What the pages are drawn from. */
type Drawn = Pick<NDocumentPagesProps, 'value' | 'host' | 'fonts' | 'locale' | 'messages' | 'decoratePage' | 'title' | 'extensions' | 'paragraphMark'>;

/**
 * A document on its pages, to read and to print. The same pages as the
 * editor's, and nothing of an editor in them: each word is there once, a
 * table's repeated header apart.
 */
export const NDocumentPages = forwardRef<NDocumentPagesHandle, NDocumentPagesProps>(function NDocumentPages({
  value: given, host: givenHost = NO_HOST, fonts: givenFonts, locale: givenLocale = 'en', messages: givenMessages, zoom = 1, decoratePage: givenDecorate, onPages, title: givenTitle, extensions: givenExtensions, paragraphMark: givenMark, className, style,
}, ref) {
  // While a print is made, what it was asked with is drawn, whatever comes after: the paper is the
  // document that was printed, never the one shown since.
  const asked: Drawn = { value: given, host: givenHost, fonts: givenFonts, locale: givenLocale, messages: givenMessages, decoratePage: givenDecorate, title: givenTitle, extensions: givenExtensions, paragraphMark: givenMark };
  const [frozen, setFrozen] = useState<Drawn | null>(null);
  const { value, host = NO_HOST, fonts, locale = 'en', messages: own, decoratePage, extensions, paragraphMark } = frozen ?? asked;
  const setup = useMemo(() => setUpExtensions(extensions, host), [extensions, host]);
  const sheets = useRef<HTMLDivElement>(null);
  const [laid, setLaid] = useState<{ of: EditorDocument; laid: Laid } | null>(null);
  const waiting = useRef<{ of: EditorDocument; go: () => void; stop: (error: unknown) => void }[]>([]);
  const mounted = useSyncExternalStore(never, () => true, () => false);
  const messages = useMemo(() => messagesFor(locale, own), [locale, own]);
  const words = useMemo<BlockWords>(() => ({ picture: messages.picture, pictureMissing: messages.pictureMissing, unknownBlock: messages.unknownBlock }), [messages]);
  const options = useMemo<ContentOptions>(() => ({ fonts, math: host.math, paragraphMark }), [fonts, host, paragraphMark]);
  const invalid = useMemo(() => checkDocument(value, host)[0], [value, host]);
  // Each layout knows the document it is of: a print waits for its own.
  const onLaid = useCallback((next: Laid) => setLaid((now) => (now?.of === value && now.laid.stamp === next.stamp ? now : { of: value, laid: next })), [value]);
  const latest = useRef({ asked, laid, invalid, printing: false });
  useLayoutEffect(() => { Object.assign(latest.current, { asked, laid, invalid }); });
  useEffect(() => {
    if (!laid) return;
    onPages?.({ pages: laid.laid.pages, problems: laid.laid.problems });
    waiting.current = waiting.current.filter(({ of, go }) => (of === laid.of ? (go(), false) : true));
  }, [laid, onPages]);
  // A wrong document is never laid out: what waits for it is told so.
  useEffect(() => { if (invalid) for (const { stop } of waiting.current.splice(0)) stop(new DocumentError([invalid])); }, [invalid]);
  // Gone for good, not only taken away and put back at once as React's strict mode does.
  const here = useRef(false);
  useEffect(() => {
    here.current = true;
    return () => {
      here.current = false;
      setTimeout(() => { if (!here.current) for (const { stop } of waiting.current.splice(0)) stop(new DOMException('The pages were taken away before they were printed', 'AbortError')); }, 0);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    print: async ({ anyway = false, signal, restore } = {}) => {
      const now = latest.current;
      if (signal?.aborted) throw new DOMException('The print was cancelled', 'AbortError');
      if (now.printing) throw new DOMException('A print of these pages is being made', 'InvalidStateError');
      // What is asked now is what is printed.
      const { asked: what } = now;
      const wrong = checkDocument(what.value, what.host ?? NO_HOST)[0];
      if (wrong) throw new DocumentError([wrong]);
      now.printing = true;
      setFrozen(what);
      try {
        if (latest.current.laid?.of !== what.value) await new Promise<void>((go, stop) => { waiting.current.push({ of: what.value, go, stop }); });
        const gone = () => new DOMException('The pages were taken away before they were printed', 'AbortError');
        const element = sheets.current;
        if (!element) throw gone();
        await Promise.all([element.ownerDocument.fonts?.ready, ...Array.from(element.querySelectorAll('img'), (image) => image.decode().catch(() => undefined))]);
        // What just came is drawn, or said to be missing, before it is looked at.
        await new Promise((done) => { setTimeout(done, 20); });
        if (!element.isConnected) throw gone();
        const { laid: done } = latest.current;
        // Drawn from what was asked, since it was frozen: anything else would be another document.
        if (done?.of !== what.value) throw new DOMException('The pages are not those asked for', 'AbortError');
        const pages = Array.from(element.children);
        // What is there only in name: a picture that cannot be shown, a block this host does not draw.
        const missing = Array.from(element.querySelectorAll<HTMLElement>('.ne-missing, .ne-unknown'), (place): PageProblem => ({
          kind: place.matches('.ne-unknown') ? 'unknownBlock' : 'missingPicture', blockId: place.closest<HTMLElement>('[data-block]')?.dataset.block ?? '', page: pages.findIndex((page) => page.contains(place)),
        }));
        const problems = [...done.laid.problems, ...missing];
        if (problems.length && !anyway) return problems;
        await printSheets(element, what.value.page, what.title, { signal, restore });
        return [];
      } finally {
        latest.current.printing = false;
        if (here.current) setFrozen(null);
      }
    },
  }), []);

  const around = { className: className ? `najm-editor ${className}` : 'najm-editor', style, lang: locale, dir: directionOf(locale) };
  if (invalid) return <div {...around}><p className="ne-invalid" role="alert">{messages.invalid} <code dir="ltr">{`${invalid.path} ${invalid.message}`.trim()}</code></p></div>;
  const { width } = pageGeometry(value.page);
  const room = laid?.laid.room;
  // Until it is measured, the whole document on one sheet.
  const pages = laid?.laid.pages ?? [null];
  return (
    <div {...around}>
      <div className="ne-desk">
      <div className="ne-seen" style={zoom === 1 ? undefined : { width: width * PX_MM * zoom, height: laid ? laid.laid.height * zoom : undefined }}>
        <div ref={sheets} className="ne-pages" style={zoom === 1 ? undefined : { width: width * PX_MM, transform: `scale(${zoom})` }}>
          {pages.map((slices, index) => {
            const shares = slices && new Map(slices.map((slice) => [slice.blockId, slice]));
            return (
              <div key={index} className="ne-page ne-type" lang={value.language} dir={directionOf(value.language)} data-page={index + 1}
                style={{ ...typeOf(value, fonts), ...sheetSizes(value.page, room), ...(room && index ? { paddingTop: `${room.top}mm` } : {}) }}>
                {decoratePage?.(index, pages.length)}
                <div className="ne-flow" data-packed={packed(value)}><Blocks document={value} host={host} words={words} options={options} share={shares ? (id) => shares.get(id) ?? null : everything} setup={setup} feet={laid?.laid.feet} /></div>
                <Running page={value.page} index={index} count={pages.length} host={host} words={words} options={options} />
              </div>
            );
          })}
        </div>
      </div>
      </div>
      {mounted && <PageMeasure document={value} host={host} words={words} options={options} onLaid={onLaid} setup={setup} />}
    </div>
  );
});
