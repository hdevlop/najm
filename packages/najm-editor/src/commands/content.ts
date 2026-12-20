import type { Block, TextBlock, TextStyle } from '../document/model';
import { piecesOf, valueOf, type Flow, type FlowRange, type Place } from '../document/selection';
import { fitFragment, joinTexts, replaceText, sliceText, withLookOf, withoutLayout, type TextFragment, type TextRange } from '../text/edit';

/**
 * Blocks apart from their document, to copy and to put somewhere. `cut`: its
 * first or last paragraph is only an end of one, and goes on with the words it
 * is put beside.
 */
export type DocumentContent = { blocks: Block[]; cut?: { start?: true; end?: true } };
/** Blocks after a change, and where the caret goes among them. */
export type Changed = { blocks: Block[]; place: Place };

const startsParagraph = (value: string, at: number) => at === 0 || value[at - 1] === '\n';
/** What a paragraph has once: the half of it that does not hold its start goes without. */
const ONCE = ['annotations', 'pageBreak', 'list'] as const;

/**
 * Two texts left side by side become one, its paragraphs after the other's,
 * and `place` goes with its words. `at`: where the second one stands.
 */
function closeSeam(flow: Flow, { blocks, place }: Changed, at: number): Changed {
  const [before, after] = [flow.text(blocks[at - 1]), flow.text(blocks[at])];
  if (!before || !after) return { blocks, place };
  return {
    blocks: blocks.toSpliced(at - 1, 2, joinTexts(before, after)),
    place: place.index === at ? { index: at - 1, offset: place.offset + valueOf(before).length + 1 } : place.index > at ? { ...place, index: place.index - 1 } : place,
  };
}
/** From the far end, so that the places before do not move. */
const closeSeams = (flow: Flow, changed: Changed, seams: readonly number[]) =>
  [...new Set(seams)].sort((a, b) => b - a).reduce((next, at) => closeSeam(flow, next, at), changed);

/**
 * The range taken away as Word takes it: the words left on its two sides come
 * together. `typed`: the words that take its place, in `style` or the one they
 * go on with.
 */
export function removeRange(flow: Flow, { from, to }: FlowRange, newId: () => string, typed = '', style?: TextStyle): Changed {
  const { blocks } = flow;
  const [first, last] = [flow.text(blocks[from.index]), flow.text(blocks[to.index])];
  if (first && from.index === to.index) {
    return { blocks: blocks.with(from.index, replaceText(first, { start: from.offset, end: to.offset }, typed, style)), place: { index: from.index, offset: from.offset + typed.length } };
  }
  const gone = new Set(piecesOf(flow, { from, to }).map((piece) => piece.block));
  const before = blocks.slice(0, from.index);
  const firstValue = first ? valueOf(first) : '';
  const lastValue = last ? valueOf(last) : '';
  const inParagraph = Boolean(first) && !startsParagraph(firstValue, from.offset);
  const head: Block[] = [];
  const tail: Block[] = [];
  /** Where the caret goes in `head`; none when it goes before what follows. */
  let caret: number | null = null;
  if (first && last && (typed || inParagraph)) {
    // Cut inside a paragraph, or with words to write there: the two ends make one paragraph.
    const joined = replaceText(joinTexts(first, last), { start: from.offset, end: firstValue.length + 1 + to.offset }, typed, style);
    const left = lastValue.slice(to.offset).split('\n')[0];
    head.push(left && !inParagraph ? withLookOf(joined, from.offset, last, to.offset) : joined);
    caret = from.offset + typed.length;
  } else {
    if (first) {
      // Whole paragraphs taken leave no empty line behind them.
      const kept = typed || inParagraph ? from.offset : Math.max(0, from.offset - 1);
      if (from.offset > 0 || typed) {
        const block = sliceText(first, { start: 0, end: kept });
        head.push(typed ? replaceText(block, { start: kept, end: kept }, typed, style) : block);
        caret = kept + typed.length;
      }
    } else {
      if (!gone.has(blocks[from.index])) head.push(blocks[from.index]);
      if (typed) {
        // Typed over a table or a picture: a paragraph of its own takes their place.
        head.push(replaceText({ id: newId(), kind: 'text', paragraphs: [''] }, { start: 0, end: 0 }, typed, style));
        caret = typed.length;
      }
    }
    if (last) {
      const start = to.offset > 0 && lastValue[to.offset] === '\n' ? to.offset + 1 : to.offset;
      if (to.offset === 0) tail.push(last);
      else if (to.offset < lastValue.length) tail.push(sliceText(last, { start, end: lastValue.length }));
      // Whole paragraphs taken: the caret goes before what follows them, as Word puts it.
      if (!typed && !inParagraph && tail.length) caret = null;
    } else if (to.index !== from.index && !gone.has(blocks[to.index])) tail.push(blocks[to.index]);
  }
  const start = before.length;
  const seam = start + head.length;
  const { blocks: list, place } = closeSeams(flow, {
    blocks: [...before, ...head, ...tail, ...blocks.slice(to.index + 1)],
    place: caret === null ? { index: seam, offset: 0 } : { index: seam - 1, offset: caret },
  }, [start, seam, seam + tail.length]);
  // Nothing left in a text that only its own words kept there.
  const empty = flow.text(list[place.index]);
  if (!typed && empty && !valueOf(empty) && !empty.layout?.some((item) => item.annotations)) return { blocks: list.toSpliced(place.index, 1), place: { index: place.index, offset: 0 } };
  return { blocks: list, place };
}

/** What a range holds, its first words without what their paragraph says once when they do not begin it. */
export function copyPieces(flow: Flow, range: FlowRange): DocumentContent | null {
  const pieces = piecesOf(flow, range);
  if (!pieces.length) return null;
  const cut: { start?: true; end?: true } = {};
  const blocks = pieces.map(({ block, start, end }, index): Block => {
    const text = flow.text(block);
    if (!text) return block;
    const value = valueOf(text);
    const words = sliceText(text, { start, end });
    if (index === pieces.length - 1 && end < value.length && value[end] !== '\n') cut.end = true;
    if (startsParagraph(value, start)) return words;
    if (index === 0) cut.start = true;
    return withoutLayout(words, 0, ONCE);
  });
  return { blocks, ...(cut.start || cut.end ? { cut } : {}) };
}

/** Words alone, which join the ones they are put among. */
export function wordsOf({ blocks, cut }: DocumentContent): TextFragment | null {
  const [only] = blocks;
  return blocks.length === 1 && only.kind === 'text' && cut?.start && cut.end ? only : null;
}

/** Words put in a text; the caret goes after them, not after a blank line they needed. */
export function putWords(text: TextBlock, range: TextRange, words: TextFragment): { text: TextBlock; caret: number } {
  const fitted = fitFragment(valueOf(text), range, words);
  const trailing = fitted.paragraphs.length > words.paragraphs.length && fitted.paragraphs.at(-1) === '' && words.paragraphs.at(-1) !== '';
  return { text: replaceText(text, range, fitted), caret: range.start + valueOf({ id: '', kind: 'text', ...fitted }).length - (trailing ? 1 : 0) };
}

/** A text cut at a range, in two texts; one paragraph cut in two has once what is said of it. */
function splitText(text: TextBlock, { start, end }: TextRange, id: string): [TextBlock | null, TextBlock | null] {
  const value = valueOf(text);
  let head = start ? sliceText(text, { start: 0, end: start }) : null;
  let tail = end < value.length ? { ...sliceText(text, { start: end, end: value.length }), id: start ? id : text.id } : null;
  if (head && tail && !value.slice(start, end).includes('\n')) {
    if (startsParagraph(value, start)) head = withoutLayout(head, head.paragraphs.length - 1, ONCE);
    else tail = withoutLayout(tail, 0, ONCE);
  }
  return [head, tail];
}

/**
 * The same, opened for blocks to stand there: at a paragraph's edge they take
 * the place of that break, as in Word, with no blank line beside them. An
 * empty paragraph is taken the same way, unless a host said something of it.
 */
function openText(text: TextBlock, range: TextRange, id: string): [TextBlock | null, TextBlock | null] {
  const value = valueOf(text);
  const { start, end } = range;
  const index = value.slice(0, start).split('\n').length - 1;
  if (start === end && text.paragraphs[index] === '' && text.layout?.some((item) => item.index === index && item.annotations)) {
    return end === value.length ? [text, null] : [sliceText(text, { start: 0, end }), { ...sliceText(text, { start: end + 1, end: value.length }), id }];
  }
  const edge = (piece: TextBlock | null, atEnd: boolean) => {
    const words = piece && valueOf(piece);
    if (!piece || words === null || words[atEnd ? words.length - 1 : 0] !== '\n') return piece;
    const rest = sliceText(piece, atEnd ? { start: 0, end: words.length - 1 } : { start: 1, end: words.length });
    return rest.paragraphs.length === 1 && !rest.paragraphs[0] && !rest.layout?.length ? null : rest;
  };
  const [head, tail] = splitText(text, range, id);
  return [edge(head, true), edge(tail, false)];
}

/**
 * Blocks put at a place, as one change: over `range` in the text there, or
 * before the block there. Words cut from a paragraph go on with the one they
 * are put in; texts side by side become one.
 */
export function putBlocks(flow: Flow, { index, range }: { index: number; range?: TextRange }, { blocks: added, cut }: DocumentContent, newId: () => string): Changed {
  const host = range ? flow.text(flow.blocks[index]) : null;
  let [head, tail]: [TextBlock | null, TextBlock | null] = [null, null];
  let inside = added;
  /** How far in the last block the caret goes, when words follow those put there. */
  let written: number | null = null;
  if (host && range) {
    const id = newId();
    const value = valueOf(host);
    const [left, right] = splitText(host, range, id);
    [head, tail] = openText(host, range, id);
    const opening = flow.text(inside[0]);
    if (opening && cut?.start && left && !startsParagraph(value, range.start)) {
      const end = valueOf(left).length;
      inside = [replaceText(left, { start: end, end }, opening), ...inside.slice(1)];
      head = null;
    }
    const closing = flow.text(inside.at(-1));
    if (closing && cut?.end && right && value[range.end] !== '\n') {
      written = valueOf(closing).length;
      inside = [...inside.slice(0, -1), replaceText(closing, { start: written, end: written }, right)];
      tail = null;
    }
  }
  const last = flow.text(inside.at(-1));
  const before = [...flow.blocks.slice(0, index), ...(head ? [head] : [])];
  const start = before.length;
  const end = start + inside.length;
  return closeSeams(flow, {
    blocks: [...before, ...inside, ...(tail ? [tail] : []), ...flow.blocks.slice(index + (host ? 1 : 0))],
    place: { index: end - 1, offset: written ?? (last ? valueOf(last).length : 1) },
  }, [start, end]);
}
