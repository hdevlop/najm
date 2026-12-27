import type { CSSProperties, ReactNode } from 'react';
import { HIGHLIGHT_CSS, SIZE_SCALE, indentCss, lineHeightOf } from '../clipboard/look';
import { wayOf } from '../document/direction';
import type { Json, TextBlock, TextRun } from '../document/model';
import { leftToRight } from '../math/expressions';
import { mathTokens, type MathPart, type MathToken } from '../math/tokens';
import { textPieces } from '../text/edit';
import { paragraphIndents, type TabStop } from '../document/model';
import { layParagraphTabs, watchTabFonts, writeStops } from './tabs';

/** Blanks one by one, the words between them whole. */
const BLANKS = /[ \u00a0\t\n]|[^ \u00a0\t\n]+/gu;
const BLANK_CLASS: Readonly<Record<string, string>> = { ' ': 'ne-mark-space', '\u00a0': 'ne-mark-nbsp', '\t': 'ne-tab ne-mark-tab', '\n': 'ne-mark-soft' };
/** A tab on its own, its words whole around it. */
const TABS = /\t|[^\t]+/gu;
/** Laid each time it is drawn: what is before a tab may have moved. */
const layTabsOf = (element: HTMLElement | null) => { if (element) { watchTabFonts(element.ownerDocument); layParagraphTabs(element); } };

/**
 * The stops a paragraph's tabs go to, in order: its own, and Word's one at a
 * hanging indent, where the words of a « 1.<tab> » begin. Bars are lines, no
 * stops: they are drawn apart.
 */
function stopsOf(layout: Partial<NonNullable<Content['layout']>[number]>): TabStop[] {
  const own = layout.tabs ?? [];
  const { start, firstLine } = paragraphIndents(layout);
  const hanging: TabStop[] = firstLine < 0 && !layout.list && !own.some((stop) => stop.at === start) ? [{ at: start, kind: 'start' }] : [];
  return [...own, ...hanging].toSorted((one, other) => one.at - other.at);
}

/** The CSS of each font name a host offers. */
export type FontStacks = { readonly [name: string]: string };
/** A font's CSS: the host's own, else the computer's font of that name, else the document's. A name holds nothing CSS reads (`checkDocument`). */
export const fontFamily = (name: string, fonts: FontStacks = {}) => (Object.hasOwn(fonts, name) ? fonts[name] : `"${name}", var(--ne-words)`);

type Content = Pick<TextBlock, 'paragraphs' | 'runs' | 'layout'>;
/** How an editor draws all its words. Keep the same object from one draw to the next. */
/**
 * What a host writes at the end of a paragraph's first line for what it noted
 * on it (`annotations`): an exercise's points, a reviewer's sign. Nothing: no
 * mark. It is no part of the words: not selected, copied, searched or written
 * in a Word file. `index`: the paragraph's place in its block.
 */
export type ParagraphMark = (annotations: { readonly [type: string]: Json }, at: { blockId: string; index: number }) => string | null | undefined;

export interface ContentOptions {
  /** The host's mark of a paragraph of the page. A table's cells have none. */
  paragraphMark?: ParagraphMark;
  /** Said over a paragraph that begins a new page. */
  pageBreak?: string;
  fonts?: FontStacks;
  /** False: « 3/4 » stays as it is typed (`EditorHost.math`). */
  math?: boolean;
  /**
   * Formatting marks, Word's « Show/Hide ¶ »: each space, tab and soft break
   * apart in a span of its own, for the editor's style to mark. Nothing is
   * added to the words, so selections, copies and printing are as without.
   */
  marks?: boolean;
}

/**
 * Where a page turns on an editor's sheet: the words from `at` on, or the rows
 * from there, stand `push` CSS pixels further down, on the next page. `line`:
 * at a line inside a paragraph, not at a paragraph's start.
 */
export type Turn = { at: number; push: number; line?: boolean };
/** What a page shows of a text: from an offset up to another, or to its end. */
export type TextPart = { from: number; to: number | null };

/**
 * A text's paragraphs, drawn the same where it is typed, read and printed, in
 * a table's cell as on the page. Each span names the offset it starts at, one
 * unit counted between paragraphs.
 */
export function TextContent({ content, part, turns, listFrom = 0, blockId, pageBreak, fonts, math, marks, paragraphMark }: {
  content: Content;
  /** The text block these are the words of, for its paragraphs' marks. None: a cell's. */
  blockId?: string;
  /** A page's share of it. A paragraph it cuts has its number and its room before where it begins, its room after where it ends. */
  part?: TextPart;
  /** The pages that turn in it. */
  turns?: readonly Turn[];
  /** The number of the list item before this text, when its list goes on from one a table or a picture cut. */
  listFrom?: number;
} & ContentOptions) {
  const layouts = new Map(content.layout?.map((item) => [item.index, item]));
  let next = 0;
  let number = listFrom;
  return content.paragraphs.map((paragraph, index) => {
    const layout: Partial<NonNullable<Content['layout']>[number]> = layouts.get(index) ?? {};
    const start = next;
    const end = start + paragraph.length;
    next = end + 1;
    number = layout.list === 'number' ? number + 1 : 0;
    const [from, to] = [Math.max(start, part?.from ?? 0), Math.min(end, part?.to ?? end)];
    if (from > end || (part && part.to !== null && start >= part.to)) return null;
    const begins = from === start;
    const ends = to === end;
    const turn = turns?.find((item) => item.at === start && !item.line);
    const tabbed = paragraph.includes('\t');
    const bars = layout.tabs?.filter((stop) => stop.kind === 'bar') ?? [];
    const indentStart = paragraphIndents(layout).start;
    // An item's number or bullet is as large as its first words, in their font, and bold with them, as in Word.
    const first = layout.list && begins && paragraph ? textPieces(content, { start, end: start + 1 })[0] : undefined;
    const mark = begins && blockId !== undefined && layout.annotations ? paragraphMark?.(layout.annotations, { blockId, index }) : undefined;
    return (
      <div key={index} ref={tabbed ? (element) => layTabsOf(element) : undefined} data-tabs={tabbed ? writeStops(stopsOf(layout)) : undefined} data-paragraph={from} data-marker={!begins ? undefined : number ? `${number}.` : layout.list ? '•' : undefined} data-list={layout.list} data-align={layout.align} data-note={mark || undefined}
        // An empty paragraph goes the document's way: its words are not there yet to say theirs.
        dir={layout.direction ?? (!paragraph ? undefined : begins ? 'auto' : wayOf(paragraph, math))} data-page-break={layout.pageBreak && begins ? pageBreak ?? '' : undefined} data-keep-next={layout.keepNext ? '' : undefined}
        style={{
          textAlign: layout.align, textAlignLast: layout.align === 'justify' && !ends ? 'justify' : undefined, lineHeight: lineHeightOf(layout), fontWeight: layout.title ? 700 : undefined, fontSize: layout.title ? '1.35em' : undefined,
          // A page's share that does not begin the paragraph begins no first line.
          ...indentCss(begins ? layout : { ...layout, firstLine: undefined }),
          marginBlockStart: turn ? `${turn.push}px` : layout.before && begins ? `${layout.before}pt` : undefined, marginBlockEnd: layout.after && ends ? `${layout.after}pt` : undefined,
          position: bars.length ? 'relative' : undefined,
          ...(first && markerCss(first, fonts)),
        }}>
        {/* Word's bar tabs: a line down the paragraph at each, from the writing room's start. First, so no tab counts them among the words after it. */}
        {bars.map((bar) => <span key={`b${bar.at}`} className="ne-tab-bar" contentEditable={false} aria-hidden="true" style={{ insetInlineStart: `${bar.at - indentStart}pt` }} />)}
        <Line text={paragraph} from={start} part={begins && ends ? undefined : { from: from - start, to: to - start }} turns={turns?.filter((item) => item.line && item.at > start && item.at <= end)}
          runs={textPieces(content, { start, end })} fonts={fonts} math={math} marks={marks} />
        {/* The paragraph's mark: nothing in it, and it takes no room. */}
        {marks && ends && <span className="ne-mark-end" contentEditable={false} aria-hidden="true" />}
        {ends && (!paragraph || paragraph.endsWith('\n')) && <br data-offset={end} />}
      </div>
    );
  });
}

/** How much smaller words under or over the line are, and how far they are moved, in their own size: as Word draws them. */
const SCRIPT_SCALE = 0.65;
const SCRIPT_SHIFT = { super: '-0.5em', sub: '0.22em' } as const;
const runStyle = (run: TextRun, fonts?: FontStacks) => {
  const scale = run.script ? SCRIPT_SCALE : 1;
  const lines = [run.underline && 'underline', run.strike && 'line-through'].filter(Boolean).join(' ');
  return {
    fontWeight: run.bold ? 700 : undefined, fontStyle: run.italic ? 'italic' : undefined, textDecoration: lines || undefined,
    fontSize: run.pt ? `${run.pt * scale}pt` : run.size ? `${SIZE_SCALE[run.size] * scale}em` : run.script ? `${scale}em` : undefined, fontFamily: run.font && fontFamily(run.font, fonts),
    color: run.color && `#${run.color}`, backgroundColor: run.highlight && HIGHLIGHT_CSS[run.highlight],
    // Moved, not set on another line: the line keeps its height, and the pages their breaks.
    ...(run.script ? { position: 'relative' as const, top: SCRIPT_SHIFT[run.script], lineHeight: 0 } : {}),
  } as const;
};

/** The size, font and weight of an item's marker (styles.css), where its first words say theirs. */
const markerCss = ({ pt, size, font, bold }: TextRun, fonts?: FontStacks) => ({
  ...(pt ? { '--ne-mark-size': `${pt}pt` } : size ? { '--ne-mark-size': `${SIZE_SCALE[size]}em` } : {}),
  ...(font ? { '--ne-mark-font': fontFamily(font, fonts) } : {}),
  ...(bold ? { '--ne-mark-weight': '700' } : {}),
}) as CSSProperties;

const hasFraction = (tokens: readonly MathToken[]): boolean => tokens.some((token) => token.kind === 'fraction' || (token.kind === 'root' && hasFraction(token.radicand.inner)));

/**
 * A paragraph's words with its mathematics drawn (`mathTokens`). The
 * mathematics is found in the whole text first, then each piece of it takes
 * the formatting of its characters: a bold last digit stays in « x^12 »'s
 * exponent. In an Arabic line an expression reads from left to right, its
 * operands in the order written. Every character stays, in order: what only
 * marks the notation (« / », « ^ », grouping brackets) is there, and takes no
 * room. A `part` of it is drawn as it is in the whole; where a page turns, a
 * band as wide as the line holds what follows down, and breaks no line itself.
 */
function Line({ text, from, part = { from: 0, to: text.length }, turns = [], runs, fonts, math = true, marks }: {
  text: string; from: number; part?: { from: number; to: number }; turns?: readonly Turn[]; runs: readonly TextRun[]; fonts?: FontStacks; math?: boolean;
  /** Formatting marks: each blank in a span of its own. */
  marks?: boolean;
}) {
  const left = turns.map(({ at, push }) => ({ at: at - from, push }));
  /** The pages that turn before that place and are not drawn yet. */
  const turnsTo = (place: number) => left.splice(0, left.filter(({ at }) => at <= place).length)
    .map(({ at, push }) => <span key={`p${at}`} className="ne-turn" data-turn={from + at} contentEditable={false} aria-hidden="true" style={{ height: push }} />);
  const styled = (start: number, end: number, className?: string): ReactNode[] => runs.flatMap((run) => {
    const last = Math.min(end, run.end - from, part.to);
    const pieces: ReactNode[] = [];
    for (let a = Math.max(start, run.start - from, part.from); a < last;) {
      pieces.push(turnsTo(a));
      const b = left.length && left[0].at < last ? left[0].at : last;
      // A mark that takes no room has no size of its own, over the class that hides it.
      const style = className === 'ne-hide' ? undefined : runStyle(run, fonts);
      const words = text.slice(a, b);
      if (className || (!marks && !words.includes('\t'))) pieces.push(<span key={`${className ?? 't'}${a}`} className={className} data-offset={from + a} style={style}>{words}</span>);
      else {
        // Each blank on its own with marks, each tab on its own always, every character kept as it is: only the class says what it is.
        let at = 0;
        for (const piece of words.match(marks ? BLANKS : TABS) ?? []) {
          const kind = marks ? BLANK_CLASS[piece[0]] : piece === '\t' ? 'ne-tab' : undefined;
          pieces.push(<span key={`t${a + at}`} className={kind} data-offset={from + a + at} style={style}>{piece}</span>);
          at += piece.length;
        }
      }
      a = b;
    }
    return pieces;
  });
  const hidden = (at: number) => styled(at, at + 1, 'ne-hide');
  const operand = ({ start, end, grouped, inner }: MathPart) => (grouped ? [hidden(start), drawn(start + 1, end - 1, inner), hidden(end - 1)] : [styled(start, end)]);
  const token = (item: MathToken): ReactNode[] => {
    switch (item.kind) {
      case 'fraction': return [
        <span key={`f${item.start}`} className="ne-frac" dir="ltr"><span>{operand(item.num)}</span>{hidden(item.num.end)}<span>{operand(item.den)}</span></span>,
      ];
      case 'power': return [hidden(item.start), <sup key={`p${item.start}`}>{operand(item.exponent)}</sup>];
      case 'index': return [hidden(item.start), <sub key={`i${item.start}`}>{operand(item.index)}</sub>];
      // A root over a fraction takes its height.
      case 'root': return [
        styled(item.start, item.start + 1, hasFraction(item.radicand.inner) ? 'ne-tall' : undefined),
        <span key={`r${item.start}`} className="ne-root">{operand(item.radicand)}</span>,
      ];
    }
  };
  const drawn = (start: number, end: number, tokens: readonly MathToken[]): ReactNode[] => {
    const nodes: ReactNode[] = [];
    let last = start;
    for (const item of tokens) {
      if (item.start < start || item.end > end) continue;
      nodes.push(styled(last, item.start));
      // Nothing of it on this page; and a page never turns inside it.
      if (item.start >= part.from && item.end <= part.to) nodes.push(turnsTo(item.start), token(item));
      last = item.end;
    }
    nodes.push(styled(last, end));
    return nodes;
  };
  if (!math) return styled(0, text.length);
  const tokens = mathTokens(text);
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const line of leftToRight(text)) {
    nodes.push(drawn(last, line.start, tokens));
    if (line.end > part.from && line.start < part.to) nodes.push(<span key={`l${line.start}`} className="ne-ltr">{drawn(line.start, line.end, tokens)}</span>);
    last = line.end;
  }
  nodes.push(drawn(last, text.length, tokens));
  return nodes;
}
