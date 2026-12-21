import { describe, expect, it } from 'bun:test';
import { checkBlocks, textOf, type TextBlock } from '../src';
import { EMPTY_HISTORY, recordStep, redoStep, undoStep, type HistoryStep } from '../src/history/history';
import { breakPage, formatText, plainText, replaceText, textDifference, textState, wholeCharacters } from '../src/text/edit';

const block = (paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id: 'p', kind: 'text', paragraphs, ...more });
const host = { annotations: { 'school.points': () => [] } };
/** The result, once found to be a block a document takes. */
const right = (value: TextBlock) => { expect(checkBlocks([value], host)).toEqual([]); return value; };

describe('words written', () => {
  it('go on with the style they are put in, every other word keeping its own', () => {
    const text = block(['Un deux trois'], { runs: [{ start: 3, end: 7, bold: true }, { start: 8, end: 13, color: 'c00000' }] });
    expect(right(replaceText(text, { start: 7, end: 7 }, 'ième'))).toEqual(block(['Un deuxième trois'], { runs: [{ start: 3, end: 11, bold: true }, { start: 12, end: 17, color: 'c00000' }] }));
    expect(right(replaceText(text, { start: 0, end: 0 }, 'a', { italic: true })).runs![0]).toEqual({ start: 0, end: 1, italic: true });
    expect(right(replaceText(text, { start: 0, end: 13 }, ''))).toEqual(block(['']));
  });

  it('begin paragraphs that go on with the list, not with the page or the marks; with the heading only before its end', () => {
    const text = block(['Titre'], { layout: [{ index: 0, title: true, pageBreak: true, list: 'number', annotations: { 'school.points': 2 } }] });
    expect(right(replaceText(text, { start: 5, end: 5 }, '\nsuite')).layout).toEqual([{ index: 0, title: true, pageBreak: true, list: 'number', annotations: { 'school.points': 2 } }, { index: 1, list: 'number' }]);
    // At its very start, the marks go down with its words; a heading stays one on both sides, as in the middle.
    expect(right(replaceText(text, { start: 0, end: 0 }, '\n')).layout).toEqual([{ index: 0, list: 'number', title: true, pageBreak: true }, { index: 1, list: 'number', title: true, annotations: { 'school.points': 2 } }]);
    expect(right(replaceText(text, { start: 2, end: 2 }, '\n')).layout).toEqual([{ index: 0, title: true, pageBreak: true, list: 'number', annotations: { 'school.points': 2 } }, { index: 1, list: 'number', title: true }]);
    const three = block(['a', 'b', 'c'], { layout: [{ index: 1, align: 'center' }, { index: 2, align: 'right' }] });
    expect(right(replaceText(three, { start: 1, end: 3 }, ''))).toEqual(block(['a', 'c'], { layout: [{ index: 1, align: 'right' }] }));
  });

  it('keep a soft break apart from a paragraph', () => {
    expect(replaceText(block(['ab']), { start: 1, end: 1 }, '\u2028').paragraphs).toEqual(['a\nb']);
    expect(plainText('a\r\nb\rc\u2029d\u0000')).toBe('a\nb\nc\nd');
  });
});

describe('words formatted', () => {
  it('whole, with the diacritics of a letter', () => {
    expect(wholeCharacters('كِتَاب', { start: 1, end: 3 })).toEqual({ start: 0, end: 4 });
    expect(formatText(block(['كِتَاب']), { start: 1, end: 1 + 2 }, { toggle: 'bold' }).runs).toEqual([{ start: 0, end: 4, bold: true }]);
  });

  it('on for all when on for some, off when on for all', () => {
    const some = formatText(block(['un deux']), { start: 0, end: 2 }, { toggle: 'bold' });
    const all = formatText(some, { start: 0, end: 7 }, { toggle: 'bold' });
    expect(all.runs).toEqual([{ start: 0, end: 7, bold: true }]);
    expect(formatText(all, { start: 0, end: 7 }, { toggle: 'bold' })).toEqual(block(['un deux']));
  });

  it('say what they share', () => {
    const text = block(['un deux'], { runs: [{ start: 0, end: 2, bold: true, pt: 12 }, { start: 3, end: 7, bold: true, pt: 14 }], layout: [{ index: 0, align: 'center' }] });
    expect(textState(text, { start: 0, end: 2 })).toEqual({ style: { bold: true, pt: 12 }, paragraph: { align: 'center' } });
    // The space between them is not bold: neither is the whole.
    expect(textState(text, { start: 0, end: 7 })).toEqual({ style: {}, paragraph: { align: 'center' }, mixedSize: true, mixed: ['bold', 'pt'] });
    expect(right(formatText(text, { start: 0, end: 7 }, { size: 1 })).runs!.map((run) => run.pt ?? run.size)).toEqual([14, 'large', 16]);
  });

  it('a page broken where the caret is, and whole again', () => {
    const { block: broken, caret } = breakPage(block(['un deux']), { start: 3, end: 3 });
    expect(right(broken)).toEqual(block(['un ', 'deux'], { layout: [{ index: 1, pageBreak: true }] }));
    expect(breakPage(broken, { start: caret, end: caret }).block).toEqual(block(['un ', 'deux']));
  });
});

describe('the Home tab’s formats', () => {
  it('say which formats the words do not share, apart from those none of them has', () => {
    const text = block(['Un deux trois'], { runs: [{ start: 0, end: 3, font: 'Arial', bold: true }, { start: 3, end: 7, font: 'Calibri', bold: true }] });
    expect(textState(text, { start: 0, end: 7 })).toEqual({ paragraph: {}, style: { bold: true }, mixed: ['font'] });
    // Some bold and some not: mixed. None with a colour: not mixed, only none.
    expect(textState(text, { start: 0, end: 13 }).mixed).toEqual(['bold', 'font']);
    expect(textState(text, { start: 8, end: 13 })).toEqual({ paragraph: {}, style: {} });
  });

  it('paint exactly the format taken, the words losing what it does not have, as one change', () => {
    const text = block(['Un deux trois'], { runs: [{ start: 0, end: 7, italic: true, color: 'c00000' }] });
    const painted = right(formatText(text, { start: 3, end: 13 }, { style: { bold: true, pt: 14 } }));
    expect(painted.runs).toEqual([{ start: 0, end: 3, italic: true, color: 'c00000' }, { start: 3, end: 13, bold: true, pt: 14 }]);
  });

  it('set a style of paragraph on whole paragraphs: its layout, and only the formats it names', () => {
    const text = block(['Consigne ici', 'et là', 'autre'], { runs: [{ start: 0, end: 8, bold: true }], layout: [{ index: 0, align: 'right', before: 6, after: 12 }] });
    const preset = { paragraph: { title: true as const }, style: { italic: true as const, color: '1f4e79' } };
    // A caret inside the first paragraph is enough; the next stays as it was.
    const set = right(formatText(text, { start: 3, end: 3 }, { preset }));
    expect(set.layout).toEqual([{ index: 0, align: 'right', before: 6, after: 12, title: true }]);
    expect(set.runs).toEqual([{ start: 0, end: 8, bold: true, italic: true, color: '1f4e79' }, { start: 8, end: 12, italic: true, color: '1f4e79' }]);
    // Across two paragraphs; then the style taken away again, by naming what to remove.
    const both = right(formatText(text, { start: 9, end: 15 }, { preset }));
    expect(both.layout).toEqual([{ index: 0, align: 'right', before: 6, after: 12, title: true }, { index: 1, title: true }]);
    const normal = right(formatText(set, { start: 0, end: 0 }, { preset: { paragraph: { title: undefined }, style: { italic: null, color: null } } }));
    expect(normal).toEqual(text);
  });
});

describe('what a browser wrote by itself', () => {
  it('is found by what it changed', () => {
    const found = (before: string, after: string, caret?: number) => { const { start, end, inserted } = textDifference(before, after, caret); return [start, end, inserted]; };
    expect(found('مرحبا', 'مرحبا بك')).toEqual([5, 5, ' بك']);
    expect(found('a teh b', 'a the b')).toEqual([3, 5, 'he']);
    // Of two same letters, the one typed at the caret.
    expect(found('aaa', 'aaaa', 1)).toEqual([1, 1, 'a']);
    expect(found('same', 'same')).toEqual([4, 4, '']);
  });
});

describe('the history', () => {
  const step = (words: string): HistoryStep => ({ document: { schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks: [block([words])] }, selection: { blockId: 'p', start: words.length, end: words.length } });
  const words = ({ document }: HistoryStep) => textOf((document.blocks[0] as TextBlock).paragraphs);
  /** Each writing, at its time, as typed or as a change of its own. */
  const written = (changes: [string, number, boolean][], most = 40) => {
    let now = step('');
    let history = EMPTY_HISTORY;
    for (const [next, at, typed] of changes) {
      const after = step(next);
      history = recordStep(history, now, { typing: typed ? 'write:p' : undefined, at, after: after.selection, most, within: 1000 });
      now = after;
    }
    return { now, history };
  };

  it('undoes at once what was typed at once', () => {
    const { now, history } = written([['a', 0, true], ['ab', 900, true], ['abc', 1800, true], ['abcd', 2900, true], ['abcd!', 3000, false], ['abcd!e', 3100, true]]);
    expect(history.past.map(words)).toEqual(['', 'abc', 'abcd', 'abcd!']);
    const back = undoStep(history, now)!;
    expect(words(back.step)).toBe('abcd!');
    const forth = redoStep(back.history, back.step)!;
    expect(forth.step).toEqual(now);
    expect(forth.history.past).toEqual(history.past);
    expect(redoStep(forth.history, now)).toBeNull();
    expect(undoStep(EMPTY_HISTORY, now)).toBeNull();
  });

  it('parts writing the caret left and came back to, forgets what was undone, and keeps so many steps', () => {
    const { now, history } = written([['a', 0, true], ['ab', 100, true]]);
    const moved = { ...now, selection: { blockId: 'p', start: 0, end: 0 } };
    const on = { typing: 'write:p', at: 200, after: null, most: 40, within: 1000 };
    expect(recordStep(history, moved, on).past).toHaveLength(2);
    const back = undoStep(history, now)!;
    expect(recordStep(back.history, back.step, on)).toMatchObject({ future: [], past: [{}] });
    expect(written(Array.from({ length: 9 }, (_, index) => ['x'.repeat(index + 1), index * 5000, false]), 3).history.past.map(words)).toEqual(['x'.repeat(6), 'x'.repeat(7), 'x'.repeat(8)]);
  });
});
