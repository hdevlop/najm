import { INDENT_STEP_PT, TEXT_SIZES, indentFields, paragraphIndents, type Highlight, type ParagraphLayout, type TextBlock, type TabStop, type TextRun, type TextStyle } from '../document/model';
import { caretStop, paragraphsOf, textOf } from '../document/text';

export type TextRange = { start: number; end: number };
/** Words with their look, apart from any document. */
export type TextFragment = Pick<TextBlock, 'paragraphs' | 'runs' | 'layout'>;
export type TextCommand =
  /** On or off; `subscript` and `superscript` replace one another. */
  | { toggle: Toggle }
  /** One step smaller or larger: of `TEXT_SIZES`, or of Word's sizes where the words have an exact one. */
  | { size: -1 | 1 }
  /** An exact size in points; like the three after it, over what the words had. */
  | { pt: number }
  | { font: string | null }
  | { color: string | null }
  | { highlight: Highlight | null }
  /** The words lose their formatting; their paragraphs their heading, alignment, indents, tab stops and spacing. */
  | { clear: true }
  /** The words take exactly this formatting, as a format painter gives it: what it does not say, they lose. */
  | { style: TextStyle }
  /**
   * A style of paragraph, as one step: its layout on each paragraph reached,
   * and the formatting it names on all of their words. `null` takes a format
   * away; what it does not name, the words keep.
   *
   * `among`: the styles offered with it, as a gallery offers them. What any of
   * them sets is then the styles' to say: on each paragraph, a format all its
   * words share is taken for the style's and replaced by this one's (or taken
   * away); one only some words have is the writer's own and stays, the others
   * taking this style's. Of the paragraph's own fields, those the style it had
   * set go, and this one's are set; the rest, the writer's, stay.
   */
  | { preset: StylePreset; among?: readonly StylePreset[] }
  /**
   * The paragraphs one step further in, or back: their start indent to the
   * next whole step of `INDENT_STEP_PT`, as Word's buttons, from 0 to 6.
   */
  | { indent: -1 | 1 }
  /**
   * Set on every paragraph reached; undefined takes a field away. An indent
   * length said takes the place of `indent`, and the other way round; a whole
   * step comes out as `indent`, a zero as nothing (`indentFields`).
   *
   * `indents`: the start as Word's paragraph dialog says it, worked out on
   * each paragraph from its own, what is not said kept. `outer`: where the line
   * furthest out begins, the first of a hanging indent, else the others.
   * `firstLine`: how far in the first line begins from the others, below zero
   * hanging, the furthest out staying where it is.
   */
  | { paragraph: Omit<ParagraphLayout, 'annotations'>; indents?: { outer?: number; firstLine?: number } }
  /**
   * One tab stop, as Word's ruler places it: `to` alone, set on every
   * paragraph reached, over any at its place; `from` alone, the stop there
   * taken away; both, moved. Each paragraph keeps its other stops.
   */
  | { tabStop: { from?: number; to?: TabStop } };

export type StyleKey = keyof TextStyle;
export type Toggle = 'bold' | 'italic' | 'underline' | 'strike' | 'subscript' | 'superscript';
/** Whether words of this style have it on. */
export const toggledOn = (style: TextStyle, toggle: Toggle) => (toggle === 'subscript' ? style.script === 'sub' : toggle === 'superscript' ? style.script === 'super' : Boolean(style[toggle]));
/** What a style of paragraph sets: on the paragraphs, and on their words. */
export interface StylePreset {
  paragraph?: Omit<ParagraphLayout, 'annotations' | 'pageBreak' | 'list' | 'direction'>;
  style?: { [Key in StyleKey]?: TextStyle[Key] | null };
}
/**
 * A style of paragraph offered by its key, as Word's gallery offers them.
 * `next`: the style Enter at the end of one of its paragraphs goes on in, as
 * Word's « style for the following paragraph ». None: `normal`.
 */
export interface ParagraphStyle { key: string; preset: StylePreset; next?: string }

/** What a selection's words share, and the layout of the paragraph it starts in. */
export type TextState = {
  style: TextStyle;
  paragraph: ParagraphLayout;
  /** Its words are of several sizes. */
  mixedSize?: true;
  /** The formats its words do not share: missing from `style`, but not because none of them has one. */
  mixed?: readonly StyleKey[];
};

const STYLE_KEYS = ['bold', 'italic', 'underline', 'strike', 'script', 'size', 'pt', 'font', 'color', 'highlight'] as const;
/** What clearing takes from a paragraph: its look, never its list, direction, page break or annotations. */
const PARAGRAPH_LOOK = ['title', 'align', 'spacing', 'lineSpacing', 'indent', 'indentStart', 'indentEnd', 'firstLine', 'tabs', 'before', 'after'] as const;
const INDENT_KEYS = ['indent', 'indentStart', 'indentEnd', 'firstLine'] as const;
/** Word's sizes, the steps an exact size goes through. */
export const PT_STEPS = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72] as const;
const INDENT_MOST = 6;

/** A paragraph's start indent at the next whole step, further in or back, Word's way; nothing past the first or the last step. */
function steppedIndent(now: ParagraphLayout, by: -1 | 1): ParagraphLayout {
  const steps = paragraphIndents(now).start / INDENT_STEP_PT;
  if (by > 0 ? steps >= INDENT_MOST - 1e-9 : steps <= 1e-9) return {};
  const to = Math.min(INDENT_MOST, Math.max(0, by > 0 ? Math.floor(steps + 1e-9) + 1 : Math.ceil(steps - 1e-9) - 1));
  return { indent: to || undefined, indentStart: undefined };
}

/** Where a paragraph's furthest line out begins, in points: Word's « Left » in its paragraph dialog. */
export function outerIndent(layout: ParagraphLayout): number {
  const { start, firstLine } = paragraphIndents(layout);
  return start + Math.min(0, firstLine);
}

/** A paragraph's start indent and first line, as the command's `indents` say them. */
function dialogIndents(now: ParagraphLayout, { outer = outerIndent(now), firstLine = paragraphIndents(now).firstLine }: { outer?: number; firstLine?: number }): ParagraphLayout {
  const { indent, indentStart, firstLine: first } = indentFields({ start: outer - Math.min(0, firstLine), end: 0, firstLine });
  return { indent, indentStart, firstLine: first };
}

/** The paragraphs a command on this range reaches, by their place in the block. */
export function paragraphsReached(block: TextBlock, { start, end }: TextRange): number[] {
  const text = textOf(block.paragraphs);
  const first = paragraphAt(text, start);
  return Array.from({ length: paragraphAt(text, Math.max(start, end - 1)) - first + 1 }, (_, at) => first + at);
}

/** A paragraph's stops once one is placed, moved or taken away, in order; none left, nothing said. */
function changedStops(tabs: readonly TabStop[] = [], { from, to }: { from?: number; to?: TabStop }): TabStop[] | undefined {
  const others = tabs.filter(({ at }) => at !== from && at !== to?.at);
  // The ruler represents many paragraphs with one marker. Moving it changes
  // only the position of each existing stop, including its own leader.
  const source = from === undefined ? undefined : tabs.find(({ at }) => at === from);
  const placed = source && to ? { ...source, at: to.at } : to;
  const next = placed ? [...others, placed].sort((one, other) => one.at - other.at) : others;
  return next.length ? next : undefined;
}

type CharacterCommand = Exclude<TextCommand, { indent: unknown } | { paragraph: unknown } | { preset: unknown } | { tabStop: unknown }>;
/** A command on the words themselves: with no selection, the next words typed take it. */
export const isCharacterCommand = (command: TextCommand): command is CharacterCommand => !('indent' in command || 'paragraph' in command || 'preset' in command || 'tabStop' in command);

const paragraphAt = (text: string, offset: number) => text.slice(0, offset).split('\n').length - 1;
/** Without the fields that say nothing. */
const said = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;
const sameStyle = (a: TextStyle, b: TextStyle) => STYLE_KEYS.every((key) => a[key] === b[key]);
const styleOf = (run: TextStyle = {}): TextStyle => said(Object.fromEntries(STYLE_KEYS.map((key) => [key, run[key]])) as TextStyle);
/** Formats a style says as one: an exact size and a step of size are both the size. */
const groupOf = (key: StyleKey): readonly StyleKey[] => (key === 'pt' || key === 'size' ? ['size', 'pt'] : [key]);

/** Whether a paragraph of this layout, its words of this shared style, has all a style sets. */
export function holdsStyle({ paragraph = {}, style = {} }: StylePreset, layout: ParagraphLayout, words: TextStyle): boolean {
  return Object.entries(paragraph).every(([key, value]) => (layout as Record<string, unknown>)[key] === value)
    && Object.entries(style).every(([key, value]) => (words as Record<string, unknown>)[key] === (value ?? undefined));
}

/** The style the gallery shows for a paragraph: the last that holds, past Normal; none when only Normal does. */
export function heldStyle<Style extends ParagraphStyle>(styles: readonly Style[], layout: ParagraphLayout, words: TextStyle): Style | undefined {
  return styles.findLast((each) => each.key !== 'normal' && holdsStyle(each.preset, layout, words));
}

/**
 * The style Enter goes on in at `offset`: at the end of a paragraph whose style
 * names another to follow it, that one; none anywhere else, where the new
 * paragraph is like the one it comes from.
 */
export function nextStyle<Style extends ParagraphStyle>(block: TextBlock, offset: number, styles: readonly Style[]): Style | undefined {
  const text = textOf(block.paragraphs);
  if (offset < text.length && text[offset] !== '\n') return undefined;
  const from = text.lastIndexOf('\n', offset - 1) + 1;
  const held = heldStyle(styles, layoutOf(block, paragraphAt(text, offset)), textState(block, { start: from, end: offset }).style);
  const key = held?.next ?? 'normal';
  return held && key !== held.key ? styles.find((each) => each.key === key) : undefined;
}

/** Enter at a caret where a paragraph's style says the next one: the new paragraph in it, as the gallery would set it there. */
export function breakInto(block: TextBlock, offset: number, next: ParagraphStyle, styles: readonly ParagraphStyle[]): TextBlock {
  const text = textOf(block.paragraphs);
  const from = text.lastIndexOf('\n', offset - 1) + 1;
  // The new paragraph had the style of the one it comes from, which it leaves.
  const had = heldStyle(styles, layoutOf(block, paragraphAt(text, offset)), textState(block, { start: from, end: offset }).style)?.preset;
  const broken = replaceText(block, { start: offset, end: offset }, '\n');
  return formatText(broken, { start: offset + 1, end: offset + 1 }, { preset: next.preset, among: styles.map((each) => each.preset) }, had);
}

/** The style of `among` a paragraph has: the last that holds and sets anything. */
function hadStyle(among: readonly StylePreset[], layout: ParagraphLayout, words: TextStyle): StylePreset | undefined {
  const sets = ({ paragraph = {}, style = {} }: StylePreset) => [...Object.values(paragraph), ...Object.values(style)].some((value) => value !== undefined && value !== null);
  return among.findLast((each) => sets(each) && holdsStyle(each, layout, words));
}

/** A paragraph's layout under a style chosen among others: what the one it had set, gone; what this one says, set. */
function restyledLayout(now: ParagraphLayout, preset: StylePreset, had: StylePreset | undefined): ParagraphLayout {
  const gone = Object.fromEntries(Object.entries(had?.paragraph ?? {}).filter(([key, value]) => value !== undefined && (now as Record<string, unknown>)[key] === value).map(([key]) => [key, undefined]));
  return { ...gone, ...preset.paragraph };
}

/** A style with every field the others set and it does not taken away: what choosing it in a gallery of them does to a caret's words. */
export function wholePreset(preset: StylePreset, among: readonly StylePreset[]): Required<StylePreset> {
  const paragraph: Record<string, undefined> = {};
  const style: Record<string, null> = {};
  for (const each of among) {
    for (const key of Object.keys(each.paragraph ?? {})) paragraph[key] = undefined;
    for (const key of Object.keys(each.style ?? {}) as StyleKey[]) for (const one of groupOf(key)) style[one] = null;
  }
  return { paragraph: { ...paragraph, ...preset.paragraph }, style: { ...style, ...preset.style } } as Required<StylePreset>;
}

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
  const mixed = STYLE_KEYS.filter((key) => pieces.some((run) => run[key] !== pieces[0]?.[key]));
  for (const key of mixed) delete style[key];
  return { paragraph, style, ...(pieces.some((run) => run.size !== pieces[0].size || run.pt !== pieces[0].pt) ? { mixedSize: true } : {}), ...(mixed.length ? { mixed } : {}) };
}

export function changeStyle(style: TextStyle, command: CharacterCommand): TextStyle {
  if ('toggle' in command) {
    const { toggle } = command;
    if (toggle === 'subscript' || toggle === 'superscript') return said({ ...style, script: toggledOn(style, toggle) ? undefined : toggle === 'subscript' ? 'sub' : 'super' });
    return said({ ...style, [toggle]: style[toggle] ? undefined : true });
  }
  if ('clear' in command) return {};
  if ('pt' in command) return said({ ...style, size: undefined, pt: command.pt });
  if ('font' in command) return said({ ...style, font: command.font ?? undefined });
  if ('color' in command) return said({ ...style, color: command.color ?? undefined });
  if ('highlight' in command) return said({ ...style, highlight: command.highlight ?? undefined });
  if ('style' in command) return styleOf(command.style);
  const { pt } = style;
  if (pt) return { ...style, pt: (command.size > 0 ? PT_STEPS.find((step) => step > pt) : PT_STEPS.findLast((step) => step < pt)) ?? pt };
  const index = TEXT_SIZES.indexOf(style.size ?? 'normal') + command.size;
  return { ...style, size: TEXT_SIZES[Math.max(0, Math.min(TEXT_SIZES.length - 1, index))] };
}

/** What a command sets on each word it reaches; the rest of the word's formatting stays. */
function changedKeys(command: CharacterCommand): readonly (typeof STYLE_KEYS)[number][] {
  if ('toggle' in command) return command.toggle === 'subscript' || command.toggle === 'superscript' ? ['script'] : [command.toggle];
  if ('size' in command || 'pt' in command) return ['size', 'pt'];
  if ('font' in command) return ['font'];
  if ('color' in command) return ['color'];
  return 'highlight' in command ? ['highlight'] : STYLE_KEYS;
}

/**
 * Words' formatting under a style of paragraph: what it names set, or taken
 * away where it says `null`; the rest as it was. So are the words typed at a
 * caret after it, where there were none yet to take it.
 */
export function presetStyle(style: TextStyle, preset: NonNullable<StylePreset['style']>): TextStyle {
  const own: TextStyle = { ...style };
  for (const key of STYLE_KEYS) {
    if (!(key in preset)) continue;
    const value = preset[key];
    if (value === null || value === undefined) delete own[key];
    else (own as Record<string, unknown>)[key] = value;
  }
  // An exact size replaces a step, as it does everywhere.
  if ('pt' in preset && own.pt) delete own.size;
  return own;
}

/** A style of paragraph on the words of the paragraphs it reaches: what it names, set or taken away; among others, as `TextCommand` says. */
function presetWords(block: TextBlock, { start, end }: TextRange, { style = {} }: StylePreset, among?: readonly StylePreset[]): TextBlock {
  const keys = among ? Object.keys(wholePreset({ style }, among).style) as StyleKey[] : STYLE_KEYS.filter((key) => key in style);
  if (!keys.length) return block;
  const text = textOf(block.paragraphs);
  // From the start of the first paragraph to the end of the last.
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const after = text.indexOf('\n', Math.max(start, end - 1));
  const to = after < 0 ? text.length : after;
  const runs: TextRun[] = [];
  for (const run of block.runs ?? []) addRun(runs, run.start, Math.min(from, run.end), run);
  if (!among) for (const piece of textPieces(block, { start: from, end: to })) addRun(runs, piece.start, piece.end, presetStyle(styleOf(piece), style));
  else {
    const groups = [...new Set(keys.map((key) => groupOf(key).join()))].map((group) => group.split(',') as StyleKey[]);
    for (let at = from; at <= to;) {
      const stop = text.indexOf('\n', at) < 0 || text.indexOf('\n', at) > to ? to : text.indexOf('\n', at);
      // What the words show, as the gallery reads them: not the line's end.
      const words = textPieces(block, { start: at, end: stop }).filter((piece) => /[^\n\u2028]/u.test(text.slice(piece.start, piece.end)));
      const shared = groups.filter((group) => words.every((piece) => group.every((key) => piece[key] === words[0][key])));
      const restyled = (piece: TextStyle): TextStyle => {
        const own = styleOf(piece) as Record<string, unknown>;
        for (const group of groups) {
          // A format only some words have is the writer's own: it stays.
          if (!shared.includes(group) && group.some((key) => own[key] !== undefined)) continue;
          for (const key of group) delete own[key];
          for (const key of group) if (style[key] !== undefined && style[key] !== null) own[key] = style[key];
        }
        return own as TextStyle;
      };
      // The paragraph's end goes with it.
      for (const piece of textPieces(block, { start: at, end: Math.min(stop + 1, to) })) addRun(runs, piece.start, piece.end, restyled(piece));
      at = stop + 1;
    }
  }
  for (const run of block.runs ?? []) addRun(runs, Math.max(to, run.start), run.end, run);
  return withLooks(block, runs, block.layout ?? []);
}

/** The range taken to whole characters: no style ends between a letter and its diacritics. */
export function wholeCharacters(text: string, { start, end }: TextRange): TextRange {
  const edge = (at: number) => at <= 0 || at >= text.length || caretStop(text, caretStop(text, at, -1), 1) === at;
  return { start: edge(start) ? start : caretStop(text, start, -1), end: edge(end) ? end : caretStop(text, end, 1) };
}

/** `had`: for a style chosen among others, the one the paragraphs had, where their words no longer say it. */
export function formatText(block: TextBlock, range: TextRange, command: TextCommand, had?: StylePreset): TextBlock {
  const text = textOf(block.paragraphs);
  const { start, end } = wholeCharacters(text, range);
  if (!isCharacterCommand(command) || 'clear' in command) {
    const layouts = new Map(block.layout?.map(({ index, ...item }) => [index, item]));
    // What a paragraph's words share, as the gallery reads them.
    const wordsOf = (index: number) => {
      const from = text.split('\n').slice(0, index).reduce((at, line) => at + line.length + 1, 0);
      return textState(block, { start: from, end: from + text.split('\n')[index].length }).style;
    };
    for (const index of paragraphsReached(block, { start, end })) {
      const now: ParagraphLayout = layouts.get(index) ?? {};
      const change: ParagraphLayout = 'paragraph' in command ? { ...command.paragraph, ...(command.indents ? dialogIndents(now, command.indents) : {}) }
        // Only what the style says: the rest of the paragraph's layout stays.
        : 'preset' in command ? (command.among ? restyledLayout(now, command.preset, had ?? hadStyle(command.among, now, wordsOf(index))) : command.preset.paragraph ?? {})
        : 'indent' in command ? steppedIndent(now, command.indent)
        : 'tabStop' in command ? { tabs: changedStops(now.tabs, command.tabStop) }
          : Object.fromEntries(PARAGRAPH_LOOK.map((key) => [key, undefined]));
      // A line height is said one way: a step said takes the exact one away, and the other way round.
      const one = 'lineSpacing' in change && change.lineSpacing ? { spacing: undefined } : 'spacing' in change && change.spacing ? { lineSpacing: undefined } : {};
      // So is the start indent; and indents a command touches are said as `indentFields` says them.
      const start = change.indentStart !== undefined ? { indent: undefined } : change.indent !== undefined ? { indentStart: undefined } : {};
      let next = said({ ...now, ...change, ...one, ...start });
      if (INDENT_KEYS.some((key) => Object.hasOwn(change, key))) next = said({ ...next, ...indentFields(paragraphIndents(next)) });
      if (Object.keys(next).length) layouts.set(index, next);
      else layouts.delete(index);
    }
    block = withLooks(block, block.runs ?? [], Array.from(layouts, ([index, item]) => ({ index, ...item })).sort((a, b) => a.index - b.index));
    if ('preset' in command) return command.preset.style || command.among ? presetWords(block, { start, end }, command.preset, command.among) : block;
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
 * its heading, page break or annotations. A fragment brings its own look, and
 * the paragraphs it is put in keep theirs wherever words of them are left.
 */
export function replaceText(block: TextBlock, { start, end }: TextRange, input: string | TextFragment, typing?: TextStyle): TextBlock {
  const fragment = typeof input === 'string' ? null : input;
  const inserted = typeof input === 'string' ? input : textOf(input.paragraphs);
  const old = textOf(block.paragraphs);
  const shift = inserted.length - (end - start);
  const runs: TextRun[] = [];
  for (const run of block.runs ?? []) addRun(runs, run.start, Math.min(start, run.end), run);
  if (fragment) for (const run of fragment.runs ?? []) addRun(runs, start + run.start, start + run.end, run);
  else addRun(runs, start, start + inserted.length, typing ?? textState(block, { start, end }).style);
  for (const run of block.runs ?? []) addRun(runs, Math.max(end, run.start) + shift, run.end + shift, run);

  const first = paragraphAt(old, start);
  const last = paragraphAt(old, end);
  const added = inserted.split('\n').length - 1;
  const layouts = new Map<number, ParagraphLayout>();
  for (const { index, ...item } of block.layout ?? []) {
    if (index < first || (index === first && !fragment)) layouts.set(index, item);
    else if (index > last) layouts.set(index + first + added - last, item);
  }
  if (fragment) {
    const looks = new Map<number, ParagraphLayout>(fragment.layout?.map(({ index, ...item }) => [index, item]));
    const host = layoutOf(block, first);
    const goesOn = Boolean(start && old[start - 1] !== '\n');
    const leaves = Boolean(old[end] && old[end] !== '\n');
    if (leaves) {
      // A paragraph cut in two keeps what is said of it once, on the half before; its page break is before the first.
      const { annotations, pageBreak: _break, ...shared } = layoutOf(block, last);
      const kept = goesOn && first === last && added ? shared : said({ ...shared, annotations });
      looks.set(added, added && looks.get(added)?.pageBreak ? { ...kept, pageBreak: true } : kept);
    }
    if (goesOn) looks.set(0, host);
    else if (host.pageBreak) looks.set(0, { ...looks.get(0), pageBreak: true });
    // Words put in an empty paragraph are what was said of it.
    if (host.annotations && !goesOn && start === end && !leaves) looks.set(0, { ...looks.get(0), annotations: { ...host.annotations, ...looks.get(0)?.annotations } });
    for (const [index, item] of looks) layouts.set(first + index, item);
  } else if (added) {
    const { title, pageBreak, keepNext, annotations, ...shared } = layouts.get(first) ?? {};
    // A heading cut in two, or pushed down by Enter at its start, is one on both sides, as in Word; Enter at its end goes on in plain words.
    const atEnd = end === old.length || old[end] === '\n';
    for (let index = first + 1; index <= first + added; index++) layouts.set(index, atEnd ? { ...shared } : said({ ...shared, title, keepNext }));
    // Enter at a paragraph's very start leaves an empty one over it: what was said of its words goes down with them.
    if (annotations && (!start || old[start - 1] === '\n')) {
      layouts.set(first, said({ ...shared, title, pageBreak, keepNext }));
      layouts.set(first + added, { ...layouts.get(first + added), annotations });
    }
  }
  const layout = [...layouts].filter(([, item]) => Object.keys(item).length).sort(([a], [b]) => a - b).map(([index, item]) => ({ index, ...item }));
  return withLooks({ ...block, paragraphs: paragraphsOf(old.slice(0, start) + inserted + old.slice(end)) }, runs, layout);
}

/** Two texts as one, the second's paragraphs after the first's. */
export function joinTexts(first: TextBlock, second: TextBlock): TextBlock {
  const shift = textOf(first.paragraphs).length + 1;
  const runs = [...(first.runs ?? [])];
  for (const run of second.runs ?? []) addRun(runs, run.start + shift, run.end + shift, run);
  const layout = [...(first.layout ?? []), ...(second.layout ?? []).map((item) => ({ ...item, index: item.index + first.paragraphs.length }))];
  return withLooks({ ...first, paragraphs: [...first.paragraphs, ...second.paragraphs] }, runs, layout);
}

/** The words of a range alone, their paragraphs' look with them. */
export function sliceText(block: TextBlock, { start, end }: TextRange): TextBlock {
  const text = textOf(block.paragraphs);
  const first = paragraphAt(text, start);
  const paragraphs = paragraphsOf(text.slice(start, end));
  const runs: TextRun[] = [];
  for (const run of textPieces(block, { start, end })) addRun(runs, run.start - start, run.end - start, run);
  const layout = (block.layout ?? []).filter((item) => item.index >= first && item.index < first + paragraphs.length).map((item) => ({ ...item, index: item.index - first }));
  return withLooks({ ...block, paragraphs }, runs, layout);
}

/** A heading or a list item put among words takes a paragraph of its own: the one it is put in would give it its look. */
export function fitFragment(text: string, at: TextRange, fragment: TextFragment): TextFragment {
  const apart = (index: number) => fragment.layout?.some((item) => item.index === index && (item.title || item.list));
  const before = at.start > 0 && text[at.start - 1] !== '\n' && apart(0) ? 1 : 0;
  const after = at.end < text.length && text[at.end] !== '\n' && apart(fragment.paragraphs.length - 1);
  if (!before && !after) return fragment;
  return {
    paragraphs: [...(before ? [''] : []), ...fragment.paragraphs, ...(after ? [''] : [])],
    runs: fragment.runs?.map((run) => ({ ...run, start: run.start + before, end: run.end + before })),
    layout: fragment.layout?.map((item) => ({ ...item, index: item.index + before })),
  };
}

/** A paragraph without these fields. */
export function withoutLayout(block: TextBlock, index: number, fields: readonly (keyof ParagraphLayout)[]): TextBlock {
  const layout = (block.layout ?? []).map((item) => (item.index === index ? { ...said(Object.fromEntries(Object.entries(item).filter(([key]) => !(fields as readonly string[]).includes(key)))), index } : item))
    .filter((item) => Object.keys(item).length > 1);
  return withLooks(block, block.runs ?? [], layout);
}

/** The paragraph at `offset` with the look of the one `source` has at `from`, whose words it now is. */
export function withLookOf(block: TextBlock, offset: number, source: TextBlock, from: number): TextBlock {
  const index = paragraphAt(textOf(block.paragraphs), offset);
  const own = layoutOf(source, paragraphAt(textOf(source.paragraphs), from));
  const layout = [...(block.layout ?? []).filter((item) => item.index !== index), ...(Object.keys(own).length ? [{ ...own, index }] : [])].sort((a, b) => a.index - b.index);
  return withLooks(block, block.runs ?? [], layout);
}

/** The style and the size all these share, the paragraph of the first. */
export function sharedState(states: readonly TextState[]): TextState | null {
  const [first] = states;
  if (!first) return null;
  const style = { ...first.style };
  for (const state of states) for (const key of STYLE_KEYS) if (state.style[key] !== style[key]) delete style[key];
  const mixedSize = states.some((state) => state.mixedSize || state.style.size !== first.style.size || state.style.pt !== first.style.pt);
  const mixed = STYLE_KEYS.filter((key) => states.some((state) => state.mixed?.includes(key) || state.style[key] !== first.style[key]));
  return { style, paragraph: first.paragraph, ...(mixedSize ? { mixedSize } : {}), ...(mixed.length ? { mixed } : {}) };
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
