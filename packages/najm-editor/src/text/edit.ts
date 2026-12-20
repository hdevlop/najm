import { TEXT_SIZES, type Highlight, type ParagraphLayout, type TextBlock, type TextRun, type TextStyle } from '../document/model';
import { caretStop, paragraphsOf, textOf } from '../document/text';

export type TextRange = { start: number; end: number };
export type TextCommand =
  | { toggle: 'bold' | 'italic' | 'underline' }
  /** One step smaller or larger: of `TEXT_SIZES`, or of Word's sizes where the words have an exact one. */
  | { size: -1 | 1 }
  /** An exact size in points; like the three after it, over what the words had. */
  | { pt: number }
  | { font: string | null }
  | { color: string | null }
  | { highlight: Highlight | null }
  /** The words lose their formatting; their paragraphs their heading, alignment, indent and spacing. */
  | { clear: true }
  /** The paragraphs one step further in, or back. */
  | { indent: -1 | 1 }
  /** Set on every paragraph reached; undefined takes a field away. */
  | { paragraph: Omit<ParagraphLayout, 'annotations'> };

/** What a selection's words share, and the layout of the paragraph it starts in. */
export type TextState = {
  style: TextStyle;
  paragraph: ParagraphLayout;
  /** Its words are of several sizes. */
  mixedSize?: true;
};

const STYLE_KEYS = ['bold', 'italic', 'underline', 'size', 'pt', 'font', 'color', 'highlight'] as const;
/** What clearing takes from a paragraph: its look, never its list, direction, page break or annotations. */
const PARAGRAPH_LOOK = ['title', 'align', 'spacing', 'indent', 'before', 'after'] as const;
/** Word's sizes, the steps an exact size goes through. */
const PT_STEPS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72] as const;
const INDENT_MOST = 6;

type CharacterCommand = Exclude<TextCommand, { indent: unknown } | { paragraph: unknown }>;
/** A command on the words themselves: with no selection, the next words typed take it. */
export const isCharacterCommand = (command: TextCommand): command is CharacterCommand => !('indent' in command || 'paragraph' in command);

const paragraphAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length - 1;
/** Without the fields that say nothing. */
const said = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
const sameStyle = (a: TextStyle, b: TextStyle) => STYLE_KEYS.every((key) => a[key] === b[key]);
const styleOf = (run: TextStyle = {}): TextStyle => said(Object.fromEntries(STYLE_KEYS.map((key) => [key, run[key]])) as TextStyle);

function layoutOf(block: TextBlock, index: number): ParagraphLayout {
  const { index: _index, ...layout } = block.layout?.find((item) => item.index === index) ?? { index };
  return layout;
}

function addRun(runs: TextRun[], start: number, end: number, style: TextStyle) {
  const own = styleOf(style);
  if (end <= start || !Object.keys(own).length) return;
  const last = runs.at(-1);
  if (last?.end === start && sameStyle(last, own)) runs[runs.length - 1] = { ...last, end };
  else runs.push({ ...own, start, end });
}

function withLooks({ runs: _runs, layout: _layout, ...block }: TextBlock, runs: TextRun[], layout: NonNullable<TextBlock['layout']>): TextBlock {
  return { ...block, ...(runs.length ? { runs } : {}), ...(layout.length ? { layout } : {}) };
}

/** The text cut where its style changes, what has none included. */
export function textPieces(block: Pick<TextBlock, 'runs'>, { start, end }: TextRange): TextRun[] {
  const pieces: TextRun[] = [];
  let cursor = start;
  for (const run of block.runs ?? []) {
    if (run.end <= start) continue;
    if (run.start >= end) break;
    if (run.start > cursor) pieces.push({ start: cursor, end: run.start });
    cursor = Math.min(end, run.end);
    pieces.push({ ...run, start: Math.max(start, run.start), end: cursor });
  }
  if (cursor < end) pieces.push({ start: cursor, end });
  return pieces;
}

export function textState(block: TextBlock, { start, end }: TextRange): TextState {
  const text = textOf(block.paragraphs);
  const paragraph = layoutOf(block, paragraphAt(text, start));
  if (start === end) {
    // The caret goes on with the word before it, in its paragraph.
    const at = start && text[start - 1] !== '\n' ? start - 1 : start;
    return { paragraph, style: styleOf(block.runs?.find((run) => run.start <= at && run.end > at)) };
  }
  const pieces = textPieces(block, { start, end }).filter((run) => /[^\n\u2028]/u.test(text.slice(run.start, run.end)));
  const style = styleOf(pieces[0]);
  for (const run of pieces) for (const key of STYLE_KEYS) if (run[key] !== style[key]) delete style[key];
  return { paragraph, style, ...(pieces.some((run) => run.size !== pieces[0].size || run.pt !== pieces[0].pt) ? { mixedSize: true } : {}) };
}

export function changeStyle(style: TextStyle, command: CharacterCommand): TextStyle {
  if ('toggle' in command) return said({ ...style, [command.toggle]: style[command.toggle] ? undefined : true });
  if ('clear' in command) return {};
  if ('pt' in command) return said({ ...style, size: undefined, pt: command.pt });
  if ('font' in command) return said({ ...style, font: command.font ?? undefined });
  if ('color' in command) return said({ ...style, color: command.color ?? undefined });
  if ('highlight' in command) return said({ ...style, highlight: command.highlight ?? undefined });
  const { pt } = style;
  if (pt) return { ...style, pt: (command.size > 0 ? PT_STEPS.find((step) => step > pt) : PT_STEPS.findLast((step) => step < pt)) ?? pt };
  const index = TEXT_SIZES.indexOf(style.size ?? 'normal') + command.size;
  return { ...style, size: TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, index))] };
}

/** What a command sets on each word it reaches; the rest of the word's formatting stays. */
function changedKeys(command: CharacterCommand): readonly (typeof STYLE_KEYS)[number][] {
  if ('toggle' in command) return [command.toggle];
  if ('size' in command || 'pt' in command) return ['size', 'pt'];
  if ('font' in command) return ['font'];
  if ('color' in command) return ['color'];
  return 'highlight' in command ? ['highlight'] : STYLE_KEYS;
}

/** The range taken to whole characters: no style ends between a letter and its diacritics. */
export function wholeCharacters(text: string, { start, end }: TextRange): TextRange {
  const edge = (at: number) => at <= 0 || at >= text.length || caretStop(text, caretStop(text, at, -1), 1) === at;
  return { start: edge(start) ? start : caretStop(text, start, -1), end: edge(end) ? end : caretStop(text, end, 1) };
}

export function formatText(block: TextBlock, range: TextRange, command: TextCommand): TextBlock {
  const text = textOf(block.paragraphs);
  const { start, end } = wholeCharacters(text, range);
  if (!isCharacterCommand(command) || 'clear' in command) {
    const layouts = new Map(block.layout?.map(({ index, ...item }) => [index, item]));
    for (let index = paragraphAt(text, start); index <= paragraphAt(text, Math.max(start, end - 1)); index++) {
      const now: ParagraphLayout = layouts.get(index) ?? {};
      const change: ParagraphLayout = 'paragraph' in command ? command.paragraph
        : 'indent' in command ? { indent: Math.min(INDENT_MOST, Math.max(0, (now.indent ?? 0) + command.indent)) || undefined }
          : Object.fromEntries(PARAGRAPH_LOOK.map((key) => [key, undefined]));
      const next = said({ ...now, ...change });
      if (Object.keys(next).length) layouts.set(index, next);
      else layouts.delete(index);
    }
    block = withLooks(block, block.runs ?? [], Array.from(layouts, ([index, item]) => ({ index, ...item })).sort((a, b) => a.index - b.index));
    if (!('clear' in command)) return block;
  }
  if (start === end) return block;
  const style = changeStyle(textState(block, { start, end }).style, command);
  const runs: TextRun[] = [];
  for (const run of block.runs ?? []) addRun(runs, run.start, Math.min(start, run.end), run);
  for (const piece of textPieces(block, { start, end })) {
    // Words of several exact sizes: each goes one step from its own, as Word's do.
    const wanted = 'size' in command && piece.pt && !style.pt ? changeStyle(styleOf(piece), command) : style;
    addRun(runs, piece.start, piece.end, { ...styleOf(piece), ...Object.fromEntries(changedKeys(command).map((key) => [key, wanted[key]])) });
  }
  for (const run of block.runs ?? []) addRun(runs, Math.max(end, run.start), run.end, run);
  return withLooks(block, runs, block.layout ?? []);
}

/**
 * The words of a range replaced, every other word keeping its own style.
 * `typing`: the new words' style, else the one the caret goes on with. A new
 * paragraph goes on with the alignment and list of the one it leaves, never
 * its heading, page break or annotations.
 */
export function replaceText(block: TextBlock, { start, end }: TextRange, inserted: string, typing?: TextStyle): TextBlock {
  const old = textOf(block.paragraphs);
  const shift = inserted.length - (end - start);
  const runs: TextRun[] = [];
  for (const run of block.runs ?? []) addRun(runs, run.start, Math.min(start, run.end), run);
  addRun(runs, start, start + inserted.length, typing ?? textState(block, { start, end }).style);
  for (const run of block.runs ?? []) addRun(runs, Math.max(end, run.start) + shift, run.end + shift, run);

  const first = paragraphAt(old, start);
  const last = paragraphAt(old, end);
  const added = inserted.split('\n').length - 1;
  const layouts = new Map<number, ParagraphLayout>();
  for (const { index, ...item } of block.layout ?? []) {
    if (index <= first) layouts.set(index, item);
    else if (index > last) layouts.set(index + first + added - last, item);
  }
  if (added) {
    const { title, pageBreak, annotations, ...shared } = layouts.get(first) ?? {};
    for (let index = first + 1; index <= first + added; index++) layouts.set(index, { ...shared });
    // Enter at a paragraph's very start leaves an empty one over it: what was said of its words goes down with them.
    if (annotations && (!start || old[start - 1] === '\n')) {
      layouts.set(first, said({ ...shared, title, pageBreak }));
      layouts.set(first + added, { ...layouts.get(first + added), annotations });
    }
  }
  const layout = [...layouts].filter(([, item]) => Object.keys(item).length).sort(([a], [b]) => a - b).map(([index, item]) => ({ index, ...item }));
  return withLooks({ ...block, paragraphs: paragraphsOf(old.slice(0, start) + inserted + old.slice(end)) }, runs, layout);
}

/**
 * Word's Ctrl+Enter: what follows the caret begins a new page. At a
 * paragraph's start it marks that paragraph, or takes its mark away.
 * `caret`: where the cursor goes, the new page's first word.
 */
export function breakPage(block: TextBlock, { start, end }: TextRange): { block: TextBlock; caret: number } {
  const text = textOf(block.paragraphs);
  if (start === end && (!start || text[start - 1] === '\n')) {
    const on = layoutOf(block, paragraphAt(text, start)).pageBreak;
    return { block: formatText(block, { start, end }, { paragraph: { pageBreak: on ? undefined : true } }), caret: start };
  }
  const caret = { start: start + 1, end: start + 1 };
  return { block: formatText(replaceText(block, { start, end }, '\n'), caret, { paragraph: { pageBreak: true } }), caret: caret.start };
}

/** Words from elsewhere as a block's text takes them: line ends as paragraphs, and nothing a paragraph cannot hold. */
export const plainText = (text: string) => text.replace(/\r\n?|\u2029/gu, '\n').replaceAll('\u0000', '');

/**
 * The one replacement that makes `before` into `after`. `caret`: where words
 * were being written, so that of two same letters the one typed is found.
 */
export function textDifference(before: string, after: string, caret = before.length): TextRange & { inserted: string } {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < Math.min(most, caret) && before[start] === after[start]) start++;
  let tail = 0;
  while (tail < most - start && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  return { start, end: before.length - tail, inserted: after.slice(start, after.length - tail) };
}
