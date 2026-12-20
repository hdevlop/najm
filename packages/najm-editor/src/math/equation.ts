import type { TextBlock } from '../document/model';
import { textOf } from '../document/text';
import { replaceText, type TextRange } from '../text/edit';
import { mathExpressions } from './expressions';
import { mathTokens, type MathToken } from './tokens';
import { joinMath, plainScript, writeFraction, writeIndex, writePower, writeRoot } from './write';

/**
 * An equation as its editor holds it: boxes to type in, one inside another,
 * read from the notation of a text (`mathTokens`) and written back to it. A row
 * is words and structures in turn, words first and last, so there is always
 * somewhere to type on each side of a structure.
 */

export const EQUATION_KINDS = ['fraction', 'power', 'index', 'root'] as const;
export type EquationKind = (typeof EQUATION_KINDS)[number];
export type EquationStructure = { kind: EquationKind; /** √, ∛ or ∜. */ sign?: string; /** A fraction's two terms; else what is raised, lowered or under the root. */ slots: EquationRow[] };
export type EquationRow = (string | EquationStructure)[];
/** The structure a new equation starts with. */
export type EquationStart = { kind: EquationKind; sign?: string };
/** Words in an equation: the structure and the slot of each row on the way to them, then their own place. */
export type EquationPath = readonly number[];
export type EquationPlace = { path: EquationPath; start: number; end: number };
/** An equation and where its caret is. */
export type EquationState = { row: EquationRow; at: EquationPlace };

const EMPTY: EquationRow = [''];
const isStructure = (item: EquationRow[number] | undefined): item is EquationStructure => typeof item === 'object';
const structure = (kind: EquationKind, slots: EquationRow[], sign?: string): EquationStructure => ({ kind, slots, ...(kind === 'root' ? { sign: sign ?? '√' } : {}) });

// ---------------------------------------------------------------------------
// Read and written
// ---------------------------------------------------------------------------

/** Words and structures as a row: neighbouring words joined, an empty place to type where two structures meet. */
function rowOf(items: readonly EquationRow[number][]): EquationRow {
  const row: EquationRow = [''];
  for (const item of items) {
    const last = row.length - 1;
    if (typeof item === 'string') row[last] = (row[last] as string) + item;
    else row.push(item, '');
  }
  return row;
}

/** Words whose raised or lowered characters (« x² ») are powers and indices. */
function scripted(text: string): EquationRow[number][] {
  const items: EquationRow[number][] = [];
  for (const character of text) {
    const script = plainScript(character);
    const last = items.at(-1);
    if (!script) { if (typeof last === 'string') items[items.length - 1] = last + character; else items.push(character); continue; }
    const kind = script.kind as EquationKind;
    if (isStructure(last) && last.kind === kind) last.slots = [rowOf([...last.slots[0], script.plain])];
    else items.push(structure(kind, [[script.plain]]));
  }
  return items;
}

function readRow(text: string, from: number, to: number, tokens: readonly MathToken[]): EquationRow {
  const items: EquationRow[number][] = [];
  const slot = ({ start, end, grouped, inner }: { start: number; end: number; grouped: boolean; inner: MathToken[] }) =>
    (grouped ? readRow(text, start + 1, end - 1, inner) : [text.slice(start, end)]);
  let last = from;
  for (const token of tokens) {
    items.push(...scripted(text.slice(last, token.start)));
    items.push(token.kind === 'fraction' ? structure('fraction', [slot(token.num), slot(token.den)])
      : token.kind === 'power' ? structure('power', [slot(token.exponent)])
      : token.kind === 'index' ? structure('index', [slot(token.index)])
      : structure('root', [slot(token.radicand)], text[token.start]));
    last = token.end;
  }
  items.push(...scripted(text.slice(last, to)));
  return rowOf(items);
}

/** The notation as boxes. */
export const readEquation = (text: string): EquationRow => readRow(text, 0, text.length, mathTokens(text));

/** The boxes as the notation, a space where two pieces written together would change each other. */
export function writeEquation(row: EquationRow): string {
  let out = '';
  for (const item of row) {
    if (typeof item === 'string') { out = joinMath(out, item); continue; }
    const [first, second] = item.slots.map((slot) => writeEquation(slot).trim());
    if (item.kind === 'index') out += writeIndex(out, first);
    else out = joinMath(out, item.kind === 'fraction' ? writeFraction(first, second) : item.kind === 'power' ? writePower(first) : writeRoot(item.sign ?? '√', first));
  }
  return out;
}

/** What an equation says, spaces aside: the same for two that print alike. */
const spoken = (row: EquationRow): string => row.map((item) => (typeof item === 'string' ? item.replace(/\s/gu, '') : `<${item.kind}${item.sign ?? ''}${item.slots.map((slot) => `[${spoken(slot)}]`).join('')}>`)).join('');

const isEmpty = (row: EquationRow) => row.length === 1 && !(row[0] as string).trim();
const hasEmptySlot = (row: EquationRow): boolean => row.some((item) => isStructure(item) && item.slots.some((slot) => isEmpty(slot) || hasEmptySlot(slot)));

/**
 * What keeps an equation from the text: a box left empty, or one that the
 * notation would read otherwise (a bracket opened in a box and not
 * closed there, more than a pair of brackets holds). Null when nothing does.
 */
export function equationProblem(row: EquationRow): 'empty' | 'unclear' | null {
  if (isEmpty(row) || hasEmptySlot(row)) return 'empty';
  return spoken(readEquation(writeEquation(row).trim())) === spoken(row) ? null : 'unclear';
}

// ---------------------------------------------------------------------------
// Edited
// ---------------------------------------------------------------------------

/** The row that `path` stands in. */
const rowAt = (row: EquationRow, path: EquationPath): EquationRow => (path.length < 3 ? row : rowAt((row[path[0]] as EquationStructure).slots[path[1]], path.slice(2)));
/** The equation with that row changed. */
function withRow(row: EquationRow, path: EquationPath, change: (row: EquationRow) => EquationRow): EquationRow {
  if (path.length < 3) return change(row);
  return row.map((item, index) => (index !== path[0] || !isStructure(item) ? item
    : { ...item, slots: item.slots.map((slot, place) => (place === path[1] ? withRow(slot, path.slice(2), change) : slot)) }));
}
const placeOf = (path: EquationPath, caret: number): EquationPlace => ({ path, start: caret, end: caret });
/** The place `index` in the row `path` stands in. */
const beside = (path: EquationPath, index: number): EquationPath => [...path.slice(0, -1), index];
const wordsAt = (row: EquationRow, path: EquationPath) => rowAt(row, path)[path.at(-1)!] as string;

/** The words at `place` replaced, around the caret, by `left`, the items between and `right`; the items read as a row. */
function splice(row: EquationRow, path: EquationPath, left: string, middle: EquationRow, right: string) {
  const index = path.at(-1)!;
  const joined = rowOf([left, ...middle, right]);
  return withRow(row, path, (items) => [...items.slice(0, index), ...joined, ...items.slice(index + 1)]);
}

/** A structure at the caret, the words selected in its first box; the caret goes to the first box left to fill. */
export function addStructure({ row, at }: EquationState, kind: EquationKind, sign?: string): EquationState {
  const words = wordsAt(row, at.path);
  const selected = words.slice(at.start, at.end).trim();
  const first = selected ? readEquation(selected) : EMPTY;
  const made = structure(kind, kind === 'fraction' ? [first, EMPTY] : [first], sign);
  const index = at.path.at(-1)! + 1;
  const next = splice(row, at.path, words.slice(0, at.start), [made], words.slice(at.end));
  if (!selected) return { row: next, at: placeOf([...beside(at.path, index), 0, 0], 0) };
  return { row: next, at: kind === 'fraction' ? placeOf([...beside(at.path, index), 1, 0], 0) : placeOf(beside(at.path, index + 1), 0) };
}

/** Brackets around what is selected, else with the caret between them. */
export function addBrackets({ row, at }: EquationState): EquationState {
  const words = wordsAt(row, at.path);
  const selected = words.slice(at.start, at.end);
  const next = withRow(row, at.path, (items) => items.map((item, index) => (index === at.path.at(-1) ? `${words.slice(0, at.start)}(${selected})${words.slice(at.end)}` : item)));
  return { row: next, at: placeOf(at.path, at.start + 1 + (selected ? selected.length + 1 : 0)) };
}

/** Words put over the selection: their own mathematics drawn. */
export function addWords({ row, at }: EquationState, text: string): EquationState {
  const words = wordsAt(row, at.path);
  return typeWords({ row, at }, words.slice(0, at.start) + text + words.slice(at.end), at.start + text.length, text.length > 1);
}

/** Where the operand written last in `text` starts: back to a sign or a space out of brackets, or a bracket it stands in. */
function operandStart(text: string) {
  let depth = 0;
  for (let index = text.length - 1; index >= 0; index--) {
    const character = text[index];
    if (character === ')') depth++;
    else if (character === '(' && --depth < 0) return index + 1;
    else if (!depth && /[\s+\-−–×÷*·⋅=≠≈<>≤≥±:]/u.test(character)) return index + 1;
  }
  return 0;
}

/** « 3/ »: what is written just before the bar is the numerator, its own brackets no longer needed. */
function makeFraction(row: EquationRow, path: EquationPath, before: string, after: string): EquationState {
  const items = rowAt(row, path);
  const index = path.at(-1)!;
  let first = index;
  let cut = operandStart(before);
  const num: EquationRow = [before.slice(cut)];
  // Written against a root, a power or a fraction: all of it is the numerator.
  while (cut === 0 && first > 0) {
    const words = items[first - 2] as string;
    cut = operandStart(words);
    num.unshift(words.slice(cut), items[first - 1]);
    first -= 2;
  }
  const only = num.length === 1 ? num[0] as string : '';
  const bare = /^\((.*)\)$/u.exec(only)?.[1];
  const numerator = bare !== undefined && operandStart(only) === 0 && balanced(bare) ? [bare] : num;
  const kept = first === index ? before.slice(0, cut) : (items[first] as string).slice(0, cut);
  const next = withRow(row, path, () => [...items.slice(0, first), kept, structure('fraction', [numerator, EMPTY]), after, ...items.slice(index + 1)]);
  return { row: next, at: placeOf([...beside(path, first + 1), isEmpty(numerator) ? 0 : 1, 0], 0) };
}

function balanced(text: string) {
  let depth = 0;
  for (const character of text) {
    if (character === '(') depth++;
    else if (character === ')' && --depth < 0) return false;
  }
  return depth === 0;
}

const KEYS: Record<string, [EquationKind, string?]> = { '^': ['power'], _: ['index'], '√': ['root', '√'], '∛': ['root', '∛'], '∜': ['root', '∜'] };

/**
 * A box's words as the keyboard left them, the caret at `caret`: « / », « ^ »
 * and « _ » make their structure as they are typed, and mathematics put in
 * whole (`pasted`) is drawn.
 */
export function typeWords({ row, at }: EquationState, value: string, caret: number, pasted = false): EquationState {
  const text = value.replace(/[\r\n\u2028]+/gu, ' ');
  const before = text.slice(0, caret);
  const after = text.slice(caret);
  const typed = text.length === wordsAt(row, at.path).length - (at.end - at.start) + 1 ? before.at(-1) ?? '' : '';
  if (typed === '/') return makeFraction(row, at.path, before.slice(0, -1), after);
  const key = KEYS[typed];
  // An index belongs to a letter, a number or a bracket; elsewhere underscores are room to write in: « = ____ ».
  if (key && !(typed === '_' && (!/[\p{L}\p{Nd})\]]$/u.test(before.slice(0, -1)) || after.startsWith('_')))) {
    const words = before.slice(0, -1) + after;
    const bare = withRow(row, at.path, (items) => items.map((item, index) => (index === at.path.at(-1) ? words : item)));
    return addStructure({ row: bare, at: placeOf(at.path, caret - 1) }, ...key);
  }
  if ((pasted || [...typed].some(plainScript)) && (mathTokens(text).length || [...text].some(plainScript))) {
    const left = readEquation(before);
    const next = splice(row, at.path, '', [...left, ...readEquation(after)], '');
    return { row: next, at: placeOf(beside(at.path, at.path.at(-1)! + left.length - 1), (left.at(-1) as string).length) };
  }
  return { row: withRow(row, at.path, (items) => items.map((item, index) => (index === at.path.at(-1) ? text : item))), at: placeOf(at.path, caret) };
}

/**
 * Backspace at the start of a box's words: an empty structure is taken away,
 * the words on its sides joined; a filled one is entered. Null where nothing
 * comes before.
 */
export function eraseBefore({ row, at }: EquationState): EquationState | null {
  const index = at.path.at(-1)!;
  const inside = index === 0;
  if (inside && at.path.length < 3) return null;
  // At the start of a box: the structure it belongs to; else the one just before.
  const path = inside ? at.path.slice(0, -2) : beside(at.path, index - 1);
  const items = rowAt(row, path);
  const place = path.at(-1)!;
  const found = items[place] as EquationStructure;
  if (!found.slots.every(isEmpty)) {
    if (inside && at.path.at(-2) === 0) return { row, at: placeOf(beside(path, place - 1), (items[place - 1] as string).length) };
    const slot = inside ? at.path.at(-2)! - 1 : found.slots.length - 1;
    const last = found.slots[slot].length - 1;
    return { row, at: placeOf([...path, slot, last], (found.slots[slot][last] as string).length) };
  }
  const before = items[place - 1] as string;
  return {
    row: withRow(row, path, () => [...items.slice(0, place - 1), before + (items[place + 1] as string), ...items.slice(place + 2)]),
    at: placeOf(beside(path, place - 1), before.length),
  };
}

// ---------------------------------------------------------------------------
// In a text
// ---------------------------------------------------------------------------

/** An equation of a text block: where it is, and its notation; empty where one is to be written. */
export type TextEquation = TextRange & { text: string };

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;

/** The equation the caret is in, or the words selected; else the place for a new one. */
export function equationAt(value: string, { start, end }: TextRange): TextEquation {
  const before = value.slice(0, start);
  const from = Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\u2028')) + 1;
  const stop = /[\n\u2028]/u.exec(value.slice(from));
  const line = value.slice(from, stop ? from + stop.index : undefined);
  const found = mathExpressions(line).find((item) => from + item.start <= start && Math.min(end, from + line.length) <= from + item.end);
  if (found) return { start: from + found.start, end: from + found.end, text: line.slice(found.start, found.end) };
  const selected = value.slice(start, end);
  if (selected.trim() && end <= from + line.length && !RTL.test(selected)) {
    const lead = selected.length - selected.trimStart().length;
    const text = selected.trim();
    return { start: start + lead, end: start + lead + text.length, text };
  }
  return { start: end, end, text: '' };
}

/**
 * The block with the equation written in its place, and where the caret goes,
 * right after it. Only what changed is replaced: the rest keeps its
 * formatting.
 */
export function placeEquation(block: TextBlock, at: TextEquation, equation: string): { block: TextBlock; caret: number } {
  const value = textOf(block.paragraphs);
  const line = (text: string) => text.split(/[\n\u2028]/u);
  const left = line(value.slice(0, at.start)).at(-1)!;
  const right = line(value.slice(at.end))[0];
  // A new one right after a word stands apart from it; so does one its neighbours would change.
  const apart = at.start === at.end && /[\p{L}\p{Nd}]$/u.test(left) && /^[\p{L}\p{Nd}(√∛∜]/u.test(equation);
  const lead = apart || joinMath(left, equation) !== left + equation ? ' ' : '';
  const tail = (at.start === at.end && /^\p{L}/u.test(right)) || joinMath(left + lead + equation, right) !== left + lead + equation + right ? ' ' : '';
  const text = lead + equation + tail;
  const old = value.slice(at.start, at.end);
  let same = 0;
  while (same < Math.min(old.length, text.length) && old[same] === text[same]) same++;
  let end = 0;
  while (end < Math.min(old.length, text.length) - same && old.at(-end - 1) === text.at(-end - 1)) end++;
  const next = replaceText(block, { start: at.start + same, end: at.end - end }, text.slice(same, text.length - end));
  return { block: next, caret: at.start + lead.length + equation.length };
}
