import { LETTER, NUMBER, mathTokens, type MathToken } from './tokens';

/** An exponent printed raised without brackets: a number, decimals and sign included, or one letter. */
export const EXPONENT = new RegExp(`^(?:[-−]?${NUMBER}|[${LETTER}])$`, 'u');
/** One operand: a number or a single letter. */
const OPERAND = new RegExp(`^(?:${NUMBER}|[${LETTER}])$`, 'u');
const ONE_NUMBER = new RegExp(`^${NUMBER}$`, 'u');

/**
 * Each term a number or bracketed: « x+1 » over 3 is « (x+1)/3 », never
 * « x+1/3 », which reads x + 1/3.
 */
export const writeFraction = (num: string, den: string) => [num, den].map((term) => (ONE_NUMBER.test(term) ? term : `(${term})`)).join('/');
export const writePower = (exponent: string) => `^${EXPONENT.test(exponent) ? exponent : `(${exponent})`}`;
export const writeRoot = (sign: string, radicand: string) => sign + (OPERAND.test(radicand) ? radicand : `(${radicand})`);
/** An index after `before`: bracketed unless it is read without. */
export const writeIndex = (before: string, index: string) =>
  OPERAND.test(index) && mathTokens(`${before}_${index}`).some((token) => token.kind === 'index' && token.start === before.length) ? `_${index}` : `_(${index})`;

const SUPERSCRIPTS: Record<string, string> = {
  0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '−': '⁻', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ',
};
const SUBSCRIPTS: Record<string, string> = {
  0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '−': '₋', '(': '₍', ')': '₎',
  a: 'ₐ', e: 'ₑ', o: 'ₒ', x: 'ₓ', h: 'ₕ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', p: 'ₚ', s: 'ₛ', t: 'ₜ',
};

/** Words written with the raised or lowered characters of Unicode; null when one of them has none. */
export function scriptCharacters(text: string, raised: boolean): string | null {
  const table = raised ? SUPERSCRIPTS : SUBSCRIPTS;
  const characters = Array.from(text, (character) => (Object.hasOwn(table, character) ? table[character] : null));
  return characters.length && !characters.includes(null) ? characters.join('') : null;
}

/** What each raised or lowered character stands for; a minus is the mathematical one. */
const PLAIN_SCRIPTS = new Map([SUPERSCRIPTS, SUBSCRIPTS].flatMap((table, lowered) =>
  Object.entries(table).map(([plain, script]) => [script, { plain: plain === '-' ? '−' : plain, kind: lowered ? 'index' : 'power' }] as const)));
export const plainScript = (character: string) => PLAIN_SCRIPTS.get(character);

/**
 * `before` then `after`, each keeping its mathematics. Where writing them
 * together would change one (« 2 » then « 1/3 » read as 21/3, « x^1.5 » then
 * « 2 » as x^1.52, « (x+1)/3 » then « 2 » as over 32), a space keeps them
 * apart: « 2 1/3 », a whole and a fraction. Plain words that only become
 * mathematics together (« 3/ » then « 4 ») are joined as they are.
 */
export function joinMath(before: string, after: string): string {
  const joined = before + after;
  if (!before || !after) return joined;
  const found = new Set(mathTokens(joined).map((token) => `${token.kind}:${token.start}:${token.end}`));
  const kept = (tokens: MathToken[], shift: number) => tokens.every((token) => found.has(`${token.kind}:${token.start + shift}:${token.end + shift}`));
  return kept(mathTokens(before), 0) && kept(mathTokens(after), before.length) ? joined : `${before} ${after}`;
}
