import type { ReactNode } from 'react';
import { HIGHLIGHT_CSS, INDENT_MM, LINE_HEIGHT, SIZE_SCALE } from '../clipboard/look';
import type { TextBlock, TextRun } from '../document/model';
import { leftToRight } from '../math/expressions';
import { mathTokens, type MathPart, type MathToken } from '../math/tokens';
import { textPieces } from '../text/edit';

/** The CSS of each font name a host offers. */
export type FontStacks = { readonly [name: string]: string };
/** A font's CSS: the host's own, else the computer's font of that name, else the document's. A name holds nothing CSS reads (`checkDocument`). */
export const fontFamily = (name: string, fonts: FontStacks = {}) => (Object.hasOwn(fonts, name) ? fonts[name] : `"${name}", var(--ne-font)`);

type Content = Pick<TextBlock, 'paragraphs' | 'runs' | 'layout'>;
/** How an editor draws all its words. Keep the same object from one draw to the next. */
export interface ContentOptions {
  /** Said over a paragraph that begins a new page. */
  pageBreak?: string;
  fonts?: FontStacks;
  /** False: « 3/4 » stays as it is typed (`EditorHost.math`). */
  math?: boolean;
}

/**
 * A text's paragraphs, drawn the same where it is typed, read and printed, in
 * a table's cell as on the page. Each span names the offset it starts at, one
 * unit counted between paragraphs.
 */
export function TextContent({ content, listFrom = 0, pageBreak, fonts, math }: {
  content: Content;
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
    return (
      <div key={index} data-paragraph={start} data-marker={number ? `${number}.` : layout.list ? '•' : undefined} data-list={layout.list} data-align={layout.align}
        // An empty paragraph goes the document's way: its words are not there yet to say theirs.
        dir={layout.direction ?? (paragraph ? 'auto' : undefined)} data-page-break={layout.pageBreak ? pageBreak ?? '' : undefined}
        style={{
          textAlign: layout.align, lineHeight: layout.spacing && LINE_HEIGHT[layout.spacing], fontWeight: layout.title ? 700 : undefined, fontSize: layout.title ? '1.35em' : undefined,
          marginInlineStart: layout.indent ? `${layout.indent * INDENT_MM}mm` : undefined,
          marginBlockStart: layout.before ? `${layout.before}pt` : undefined, marginBlockEnd: layout.after ? `${layout.after}pt` : undefined,
        }}>
        <Line text={paragraph} from={start} runs={textPieces(content, { start, end })} fonts={fonts} math={math} />
        {(!paragraph || paragraph.endsWith('\n')) && <br data-offset={end} />}
      </div>
    );
  });
}

const runStyle = (run: TextRun, fonts?: FontStacks) => ({
  fontWeight: run.bold ? 700 : undefined, fontStyle: run.italic ? 'italic' : undefined, textDecoration: run.underline ? 'underline' : undefined,
  fontSize: run.pt ? `${run.pt}pt` : run.size ? `${SIZE_SCALE[run.size]}em` : undefined, fontFamily: run.font && fontFamily(run.font, fonts),
  color: run.color && `#${run.color}`, backgroundColor: run.highlight && HIGHLIGHT_CSS[run.highlight],
} as const);

const hasFraction = (tokens: readonly MathToken[]): boolean => tokens.some((token) => token.kind === 'fraction' || (token.kind === 'root' && hasFraction(token.radicand.inner)));

/**
 * A paragraph's words with its mathematics drawn (`mathTokens`). The
 * mathematics is found in the whole text first, then each piece of it takes
 * the formatting of its characters: a bold last digit stays in « x^12 »'s
 * exponent. In an Arabic line an expression reads from left to right, its
 * operands in the order written. Every character stays, in order: what only
 * marks the notation (« / », « ^ », grouping brackets) is there, and takes no
 * room.
 */
function Line({ text, from, runs, fonts, math = true }: { text: string; from: number; runs: readonly TextRun[]; fonts?: FontStacks; math?: boolean }) {
  const styled = (start: number, end: number, className?: string) => runs.flatMap((run) => {
    const a = Math.max(start, run.start - from);
    const b = Math.min(end, run.end - from);
    // A mark that takes no room has no size of its own, over the class that hides it.
    return a < b ? [<span key={`${className ?? 't'}${a}`} className={className} data-offset={from + a} style={className === 'ne-hide' ? undefined : runStyle(run, fonts)}>{text.slice(a, b)}</span>] : [];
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
      nodes.push(styled(last, item.start), token(item));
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
    nodes.push(drawn(last, line.start, tokens), <span key={`l${line.start}`} className="ne-ltr">{drawn(line.start, line.end, tokens)}</span>);
    last = line.end;
  }
  nodes.push(drawn(last, text.length, tokens));
  return nodes;
}
