/**
 * The mathematics found in plain text, as typed, written in an equation
 * editor or imported from Word's equations: « 3/4 » or
 * « (x+1)/(x−1) » stacked, « x^2 » or « 10^(−3) » raised, « u_n » or
 * « u_(n+1) » lowered, « √16 » or « √(a+b) » under a radical, one inside
 * another: « √((x+1)/(2)) ». The text keeps every character, so typing, the
 * caret and undo work on it as on any words; only how it is drawn changes. A
 * bracket that groups an operand is not printed.
 */

import { labelledYears } from './years';

/** A stretch of the text, `start` to `end`; `grouped`: in brackets that group it (not printed), `inner` the mathematics in them. */
export type MathPart = { start: number; end: number; grouped: boolean; inner: MathToken[] };

export type MathToken =
  | { kind: 'fraction'; start: number; end: number; num: MathPart; den: MathPart }
  /** `start` is the « ^ » or the « _ », not printed. */
  | { kind: 'power'; start: number; end: number; exponent: MathPart }
  | { kind: 'index'; start: number; end: number; index: MathPart }
  /** `start` is the radical sign, √ ∛ or ∜. */
  | { kind: 'root'; start: number; end: number; radicand: MathPart };

/** The digits of both scripts; « ٫ » is the decimal mark of the Arabic ones. */
export const NUMBER = String.raw`\p{Nd}+(?:[.,٫]\p{Nd}+)?`;
export const LETTER = 'A-Za-zΑ-Ωα-ωء-غف-ي';
export const DIGIT = /\p{Nd}/u;
export const NUMBER_AT = new RegExp(NUMBER, 'uy');
const ONE_LETTER = new RegExp(`^[${LETTER}]$`, 'u');
/** The most a pair of brackets groups: past it, they are words in brackets. */
const GROUP_MOST = 200;

/** Where the bracket opened at `at` closes, its own brackets balanced; -1 when it does not, or holds nothing. */
function groupEnd(text: string, at: number, limit: number) {
  let depth = 0;
  const last = Math.min(limit, at + GROUP_MOST + 2);
  for (let index = at; index < last; index++) {
    const character = text[index];
    if (character === '\n' || character === '\u2028') return -1;
    if (character === '(') depth++;
    else if (character === ')' && --depth === 0) return text.slice(at + 1, index).trim() ? index + 1 : -1;
  }
  return -1;
}

/** The groups read so far, by where they open: a group is met again by the scan that goes into it, and read once. */
type Groups = Map<number, MathPart>;

/** What an operator takes at `at`: a number, a bracketed group or, for `letter`, one letter. */
function operandAt(text: string, at: number, limit: number, letter: boolean, groups: Groups): MathPart | null {
  const character = text[at];
  if (at >= limit || character === undefined) return null;
  if (character === '(') {
    const end = groupEnd(text, at, limit);
    if (end < 0) return null;
    let group = groups.get(at);
    if (!group) {
      group = { start: at, end, grouped: true, inner: scan(text, at + 1, end - 1, groups) };
      groups.set(at, group);
    }
    return group;
  }
  if (letter && ONE_LETTER.test(character)) return { start: at, end: at + 1, grouped: false, inner: [] };
  NUMBER_AT.lastIndex = at;
  const length = NUMBER_AT.exec(text)?.[0].length ?? 0;
  return length && at + length <= limit ? { start: at, end: at + length, grouped: false, inner: [] } : null;
}

/**
 * Whether a fraction's numerator starts at `num`: « 2021/06/12 », the « 4/5 »
 * of « 3,4/5 » and a number against a bracket are not fractions.
 */
function startsFraction(text: string, num: MathPart) {
  const before = text[num.start - 1] ?? '';
  if (DIGIT.test(before) || before === '/') return false;
  if (before === ')') return num.grouped;
  return !(/[.,٫]/u.test(before) && DIGIT.test(text[num.start - 2] ?? ''));
}

/** Whether it ends with `den`: a sentence's full stop or comma follows a fraction, a decimal's does not. */
function endsFraction(text: string, den: MathPart) {
  const after = text[den.end] ?? '';
  if (DIGIT.test(after) || after === '/') return false;
  if (after === '(') return den.grouped;
  return !(/[.,٫]/u.test(after) && DIGIT.test(text[den.end + 1] ?? ''));
}

/**
 * Whether « _ » at `at` lowers what follows: in brackets always; a number or
 * a letter only after something to carry it, « u_n », « CO_2 », never in a
 * name (« fichier_2 », « nom_de ») nor a blank (« ____ »).
 */
function lowers(text: string, at: number, index: MathPart) {
  if (text[at - 1] === '_' || text[index.end] === '_') return false;
  if (index.grouped || text[at - 1] === ')') return true;
  const base = /\p{L}+$/u.exec(text.slice(Math.max(0, at - 4), at))?.[0].length ?? 0;
  if (DIGIT.test(text[index.start])) return base > 0 && base < 4;
  return base === 1 && !/\p{L}/u.test(text[index.end] ?? '');
}

/** Consecutive years on a line of their own, after a label or after words that say a school year are a date range.
 * Parentheses still allow either operand to be an explicit mathematical group. */
function yearRange(text: string, num: MathPart, den: MathPart) {
  if (num.end - num.start !== 4 || den.end - den.start !== 4) return false;
  const first = Number(text.slice(num.start, num.end));
  const last = Number(text.slice(den.start, den.end));
  return first >= 1900 && first <= 2100 && Math.abs(first - last) === 1 &&
    ((/(?:^|[:：])\s*$/u.test(text.slice(0, num.start)) && !text.slice(den.end).trim()) || labelledYears(text, num.start, den.end));
}

function scan(text: string, from: number, to: number, groups: Groups): MathToken[] {
  const tokens: MathToken[] = [];
  let at = from;
  while (at < to) {
    const character = text[at];
    let token: MathToken | null = null;
    let next = at + 1;
    if (character === '(' || DIGIT.test(character)) {
      const num = operandAt(text, at, to, false, groups);
      const den = num && text[num.end] === '/' && startsFraction(text, num) ? operandAt(text, num.end + 1, to, false, groups) : null;
      if (num && den && endsFraction(text, den) && !yearRange(text, num, den)) token = { kind: 'fraction', start: at, end: den.end, num, den };
      // A number is one: its last digits start nothing of their own.
      else if (num && !num.grouped) next = num.end;
    } else if (character === '^') {
      const sign = text[at + 1] === '-' || text[at + 1] === '−' ? 1 : 0;
      const exponent = operandAt(text, at + 1 + sign, to, !sign, groups);
      if (exponent && !(sign && exponent.grouped)) token = { kind: 'power', start: at, end: exponent.end, exponent: { ...exponent, start: at + 1 } };
    } else if (character === '_') {
      const index = operandAt(text, at + 1, to, true, groups);
      if (index && lowers(text, at, index)) token = { kind: 'index', start: at, end: index.end, index };
    } else if (character === '√' || character === '∛' || character === '∜') {
      const radicand = operandAt(text, at + 1, to, true, groups);
      if (radicand) token = { kind: 'root', start: at, end: radicand.end, radicand };
    }
    if (token) { tokens.push(token); next = token.end; }
    at = next;
  }
  return tokens;
}

/** The mathematics in `text`, in order, never overlapping; what a group holds is in its operand. */
export const mathTokens = (text: string): MathToken[] => (/[/^_√∛∜]/u.test(text) ? scan(text, 0, text.length, new Map()) : []);
