import { DIGIT, LETTER, NUMBER, NUMBER_AT, mathTokens } from './tokens';

/** `drawn`: it holds a fraction, a power, an index or a root; else signs between operands alone. */
export type MathExpression = { start: number; end: number; drawn: boolean };

const SPACES = /[ \u00a0\u202f]*/uy;
/** What stands between two operands. */
const SIGN_AT = /[+\-−–×÷*·⋅=≠≈<>≤≥±:∈⊥∥]/uy;
/** The signs mathematics alone writes: « 2025 - 2026 » and « 3 : 5 » may be words. */
const SURE_SIGN = /[+−×÷=≠≈≤≥±]/u;
/** A keyboard minus between numbers, except a range of years. */
const SUBTRACTION = new RegExp(`^${NUMBER}${SPACES.source}-${SPACES.source}${NUMBER}$`, 'u');
const YEAR_RANGE = /^\p{Nd}{4}\s*-\s*\p{Nd}{4}$/u;
const FUNCTIONS = /^(?:sin|cos|tan|log|ln|exp|max|min|pgcd|ppcm)$/u;
/** Letters that may be a name in an expression (« x », « AB », « cos »): a longer word ends it. */
const NAME_AT = new RegExp(`[${LETTER}]+`, 'uy');
/** Room left to write in: « = ____ », « = …… ». */
const ROOM_AT = /_{3,}|\.{4,}|…+|□|\?/uy;
/** Written after an operand, and part of it. */
const AFTER_AT = /[²³⁰¹⁴-⁹⁺⁻⁼⁽⁾ⁿⁱ₀-₎ₐ-ₜ°′″'’%!]+/uy;

const matchAt = (pattern: RegExp, text: string, at: number) => { pattern.lastIndex = at; return pattern.exec(text)?.[0] ?? ''; };

/**
 * The expressions in a line of writing, in order: « 2x + 3/4 = 5 », « AB =
 * 3 × x^2 ». Words end one; the number that names a line (« 1) 3/4 + 1/2 »)
 * is not in it.
 */
export function mathExpressions(text: string): MathExpression[] {
  const tokens = new Map(mathTokens(text).map((token) => [token.start, token]));
  const found: MathExpression[] = [];
  let drawn = false;
  let sure = false;

  /** A number, a name, a group or drawn mathematics, with its scripts and what is written against it; where it ends, or -1. */
  const operand = (from: number): number => {
    let at = from;
    let last = '';
    for (;;) {
      const token = tokens.get(at);
      const script = token?.kind === 'power' || token?.kind === 'index';
      if (token && (!script || at > from)) { drawn = true; at = token.end; last = 'drawn'; continue; }
      const number = token ? '' : matchAt(NUMBER_AT, text, at);
      if (number) {
        if (last === 'number') break;
        at += number.length;
        last = 'number';
        // « 75 000 »: groups of three digits are one number; « 2 1/3 », a whole and a fraction.
        for (;;) {
          const group = matchAt(SPACES, text, at).length === 1 && !tokens.has(at + 1) ? matchAt(NUMBER_AT, text, at + 1) : '';
          if (!/^\p{Nd}{3}(?:[.,٫]|$)/u.test(group)) break;
          at += 1 + group.length;
        }
        const space = matchAt(SPACES, text, at).length;
        if (space && tokens.get(at + space)?.kind === 'fraction') at += space;
        continue;
      }
      const name = matchAt(NAME_AT, text, at);
      if (name) {
        const named = FUNCTIONS.test(name);
        // A single Arabic variable (« س ») belongs to the calculation, a word like « ثم » does not.
        if (name.length > 1 && /\p{Script=Arabic}/u.test(name)) break;
        if (name.length > 3 && !named) return -1;
        at += name.length;
        last = 'name';
        // « sin 30° »: a function's operand stands apart.
        const space = matchAt(SPACES, text, at).length;
        if (named && space && (DIGIT.test(text[at + space] ?? '') || tokens.has(at + space))) at += space;
        continue;
      }
      if (text[at] === '(') {
        const inside = sequence(at + 1);
        const end = inside < 0 ? -1 : inside + matchAt(SPACES, text, inside).length;
        if (end < 0 || text[end] !== ')') break;
        at = end + 1;
        last = 'group';
        continue;
      }
      const after = at > from ? matchAt(AFTER_AT, text, at) : '';
      if (!after) break;
      at += after.length;
      last = 'after';
    }
    return at > from ? at : -1;
  };

  /** Operands with a sign between each two, a last sign and the room left after it; where it ends, or -1. */
  const sequence = (from: number): number => {
    let at = from + matchAt(SPACES, text, from).length;
    at = operand(at + (/[+\-−±]/u.test(text[at] ?? '') && text[at + 1] !== ' ' ? 1 : 0));
    if (at < 0) return -1;
    for (;;) {
      const space = matchAt(SPACES, text, at).length;
      const mark = matchAt(SIGN_AT, text, at + space);
      if (!mark) return at;
      // « 3: » then a space names something, where « 8 : 2 » and « 8:2 » divide.
      const spaced = matchAt(SPACES, text, at + space + 1).length;
      if (!space && spaced && /[:\-–]/u.test(mark)) return at;
      const second = at + space + 1 + spaced;
      const room = matchAt(ROOM_AT, text, second);
      const before = [drawn, sure] as const;
      const end = room ? second + room.length : operand(second + (/[-−]/u.test(text[second] ?? '') ? 1 : 0));
      if (end < 0) {
        // Words after it: « 3/4 = » ends with its sign, « 3/4 - la suite » before it.
        [drawn, sure] = before;
        if (!/[=≈<>≤≥]/u.test(mark)) return at;
        sure ||= SURE_SIGN.test(mark);
        return at + space + 1;
      }
      if (mark === '-' && !sure) {
        const difference = text.slice(from, end).trim();
        sure = SUBTRACTION.test(difference) && !YEAR_RANGE.test(difference);
      }
      sure ||= SURE_SIGN.test(mark);
      at = end;
    }
  };

  let at = /^\s*(?:\p{Nd}{1,2}|\p{L})(?:\s?[).:–]|-)\s+/u.exec(text)?.[0].length ?? 0;
  while (at < text.length) {
    // An isolated script cannot start an expression. Never start one inside its exponent or index either.
    const token = tokens.get(at);
    if (token?.kind === 'power' || token?.kind === 'index') { at = token.end; continue; }
    const word = matchAt(NAME_AT, text, at);
    if (!word && !/[\p{Nd}(+\-−±√∛∜]/u.test(text[at])) { at++; continue; }
    drawn = false;
    sure = false;
    const end = sequence(at);
    if (end > at && (drawn || sure)) { found.push({ start: at, end, drawn }); at = end; continue; }
    // Not one: past the word, or the number, whole.
    at += word.length || matchAt(NUMBER_AT, text, at).length || 1;
  }
  return found;
}

const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/u;
const ARABIC_DIGIT = /[٠-٩۰-۹]/u;

/**
 * The stretches of an Arabic line written from left to right, as mathematics
 * is in Morocco: an expression with the Latin words against it (its unit).
 * Left to the line's direction, « 3/4 − 1/2 » would show as 1/2 − 3/4. One in
 * Arabic's own digits (« ٣ + ٤ ») is written from the right, as the line is.
 */
export function leftToRight(text: string): MathExpression[] {
  if (!RTL.test(text)) return [];
  const found: MathExpression[] = [];
  for (const expression of mathExpressions(text)) {
    if (ARABIC_DIGIT.test(text.slice(expression.start, expression.end))) continue;
    const before = /(?:[\p{Script=Latin}'’]+[ \u00a0]+)+$/u.exec(text.slice(0, expression.start))?.[0].length ?? 0;
    const after = /^(?:[ \u00a0]*[\p{Script=Latin}°%²³/]+)+/u.exec(text.slice(expression.end))?.[0].length ?? 0;
    const start = expression.start - before;
    const end = expression.end + after;
    // Latin letters first already carry what follows them from left to right.
    if (!expression.drawn && /^[\p{Script=Latin}\p{Script=Greek}]/u.test(text.slice(start))) continue;
    const last = found.at(-1);
    if (last && start <= last.end) {
      last.end = Math.max(last.end, end);
      last.drawn ||= expression.drawn;
    } else found.push({ start, end, drawn: expression.drawn });
  }
  return found;
}
