import { describe, expect, it } from 'bun:test';
import { caretStop, paragraphsOf, textOf } from '../src/index';

describe('a text and its offsets', () => {
  it('tells a soft break from the end of a paragraph, and gives both back', () => {
    const paragraphs = ['Un\ndeux', '', 'ثلاثة'];
    const text = textOf(paragraphs);
    expect(text).toBe('Un\u2028deux\n\nثلاثة');
    expect(paragraphsOf(text)).toEqual(paragraphs);
    expect(text).toHaveLength(paragraphs.join('\n').length);
    expect(paragraphsOf(textOf(['']))).toEqual(['']);
  });

  it('moves the caret by whole characters, both ways', () => {
    // A letter with two marks, a family of one emoji, e with its accent apart, and both breaks.
    const pieces = ['مُّ', 'ب', '👨‍👩‍👧', 'e\u0301', '\u2028', '\n', 'x'];
    const text = pieces.join('');
    const stops = pieces.reduce<number[]>((list, piece) => [...list, list.at(-1)! + piece.length], [0]);
    const walk = (from: number, direction: 1 | -1) => {
      const seen = [from];
      while (caretStop(text, seen.at(-1)!, direction) !== seen.at(-1)) seen.push(caretStop(text, seen.at(-1)!, direction));
      return seen;
    };
    expect(walk(0, 1)).toEqual(stops);
    expect(walk(text.length, -1)).toEqual(stops.toReversed());
    expect([caretStop(text, 1, 1), caretStop(text, 1, -1), caretStop('', 0, 1), caretStop('', 0, -1), caretStop('a', 9, -1)]).toEqual([3, 0, 0, 0, 0]);
  });
});
