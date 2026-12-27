import { describe, expect, it } from 'bun:test';
import { leftToRight, mathExpressions, mathTokens, type MathPart, type MathToken } from '../src';
import recorded from './fixtures/math.json';

/** What each token stands for, in the text's own characters. */
const kinds = (text: string) => mathTokens(text).map((token) => [token.kind, text.slice(token.start, token.end)]);
const partsOf = (token: MathToken): MathPart[] => {
  switch (token.kind) {
    case 'fraction': return [token.num, token.den];
    case 'power': return [token.exponent];
    case 'index': return [token.index];
    case 'root': return [token.radicand];
  }
};

describe('the mathematics in a text', () => {
  // Recorded from the exam editor this was extracted from, before it moved.
  for (const { text, tokens, expressions, leftToRight: lines } of recorded) {
    it(`reads ${JSON.stringify(text)} as the editor it comes from`, () => {
      expect(mathTokens(text)).toEqual(tokens as MathToken[]);
      expect(mathExpressions(text)).toEqual(expressions);
      expect(leftToRight(text)).toEqual(lines);
    });
  }

  it('finds fractions of numbers or bracketed terms, powers, indices and roots', () => {
    expect(kinds('Calcule 3/4 + (x+1)/(x−1) = ?')).toEqual([['fraction', '3/4'], ['fraction', '(x+1)/(x−1)']]);
    expect(kinds('x^2 + 10^(−3) + 10^-3 + a^n')).toEqual([['power', '^2'], ['power', '^(−3)'], ['power', '^-3'], ['power', '^n']]);
    expect(kinds('√16 + √(a+b) + ∛8')).toEqual([['root', '√16'], ['root', '√(a+b)'], ['root', '∛8']]);
    expect(kinds('u_n + u_(n+1) = CO_2')).toEqual([['index', '_n'], ['index', '_(n+1)'], ['index', '_2']]);
  });

  it('finds them in Arabic letters and digits, beside the sentence’s punctuation', () => {
    expect(kinds('احسب ٣/٤، ثم ١/٢.')).toEqual([['fraction', '٣/٤'], ['fraction', '١/٢']]);
    expect(kinds('س^2 + 5')).toEqual([['power', '^2']]);
    expect(kinds('Calcule 3/4. Puis 1/2, et 3,5/2.')).toEqual([['fraction', '3/4'], ['fraction', '1/2'], ['fraction', '3,5/2']]);
  });

  it('leaves dates, years, units, names and blanks alone', () => {
    for (const text of ['le 2021/06/12', 'Année scolaire :2026/2027', '2024/2023', '2025 - 2026', '12 - 5', '90 km/h et m/s', '1/ 345', 'fichier_2, nom_de, ____ et ____(a)']) expect(kinds(text)).toEqual([]);
  });

  it('leaves a school year alone wherever words say it is one, and not a calculation with two such numbers', () => {
    for (const text of ['Année scolaire 2026/2027 – CE2', 'الموسم الدراسي 2026/2027 القسم 6', 'السَّنة الدراسية (2026/2027)']) expect(kinds(text)).toEqual([]);
    for (const text of ['2027/2026 + 1', 'السنة الدراسية 2027/2026 + 1', 'Calcule 2027/2026 puis']) expect(kinds(text)).toEqual([['fraction', '2027/2026']]);
  });

  it('gives one structure inside another', () => {
    expect(mathTokens('√((x^2+1)/(2))')).toMatchObject([
      { kind: 'root', radicand: { grouped: true, inner: [{ kind: 'fraction', num: { inner: [{ kind: 'power' }] } }] } },
    ]);
  });

  it('keeps every token and its parts in order, apart and within the text', () => {
    const within = (tokens: MathToken[], from: number, to: number) => {
      let at = from;
      for (const token of tokens) {
        expect(token.start).toBeGreaterThanOrEqual(at);
        expect(token.end).toBeGreaterThan(token.start);
        expect(token.end).toBeLessThanOrEqual(to);
        let last = token.start;
        for (const part of partsOf(token)) {
          expect(part.start).toBeGreaterThanOrEqual(last);
          expect(part.end).toBeLessThanOrEqual(token.end);
          within(part.inner, part.start, part.end);
          last = part.end;
        }
        at = token.end;
      }
    };
    for (const { text } of recorded) within(mathTokens(text), 0, text.length);
  });

  it('reads deeply nested brackets at once', () => {
    // Each level read twice would take minutes here, not milliseconds.
    const text = `${'('.repeat(90)}x^2${')'.repeat(90)}/(2)`;
    const started = performance.now();
    expect(kinds(text)).toEqual([['fraction', text]]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});
