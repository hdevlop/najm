import type { Block, TextBlock } from '../document/model';
import { valueOf, type Flow, type Place } from '../document/selection';
import { paragraphStart } from '../document/text';
import { joinTexts, sliceText, type TextRange } from '../text/edit';

/**
 * Things and paragraphs taken to another place of the document. Every block
 * keeps its id; the texts a thing leaves become one again, and the one it
 * lands in is cut around it.
 */

/** Where a block goes: before that block (null: at the end), or in that text, before the paragraph that begins at `offset`. */
export type BlockPlace = { before: string | null; offset?: number };

/** The place in these blocks; null when it is not there, or no paragraph begins there. */
export function placeOf(flow: Flow, { before, offset = 0 }: BlockPlace): Place | null {
  if (before === null) return { index: flow.blocks.length, offset: 0 };
  const index = flow.blocks.findIndex((block) => block.id === before);
  if (index < 0 || !offset) return index < 0 ? null : { index, offset: 0 };
  const text = flow.text(flow.blocks[index]);
  return text && valueOf(text)[offset - 1] === '\n' ? { index, offset } : null;
}

/** One paragraph, or one thing, up or down from where a block stands; null at the document's edge. */
export function stepPlace(flow: Flow, from: number, direction: 1 | -1): Place | null {
  const beside = flow.blocks[from + direction];
  if (!beside) return null;
  const text = flow.text(beside);
  const value = text ? valueOf(text) : '';
  const cut = direction < 0 ? value.lastIndexOf('\n') : value.indexOf('\n');
  if (cut >= 0) return { index: from + direction, offset: cut + 1 };
  return { index: direction < 0 ? from - 1 : from + 2, offset: 0 };
}

/** The block at `from` put at another place; null when it already stands there. */
export function placeBlock(flow: Flow, from: number, to: Place, newId: () => string): Block[] | null {
  const { blocks } = flow;
  if (!to.offset && (to.index === from || to.index === from + 1)) return null;
  // Each with the ids it may have: the first not taken, so that a cut undone by the same move gives the ids back.
  const items: { block: Block; ids: string[] }[] = [];
  let seam = -1;
  let target = -1;
  blocks.forEach((block, index) => {
    if (index === to.index && !to.offset) target = items.length;
    if (index === from) { seam = items.length; return; }
    const text = index === to.index && to.offset ? flow.text(block) : null;
    if (!text) { items.push({ block, ids: [block.id] }); return; }
    const { length } = valueOf(text);
    items.push({ block: sliceText(text, { start: 0, end: to.offset - 1 }), ids: [text.id] });
    target = items.length;
    items.push({ block: sliceText(text, { start: to.offset, end: length }), ids: [text.id] });
  });
  if (target < 0) target = items.length;
  const [before, after] = [items[seam - 1], items[seam]];
  const [first, second] = [flow.text(before?.block), flow.text(after?.block)];
  const moving = { block: blocks[from], ids: [blocks[from].id] };
  items.splice(target, 0, moving);
  if (first && second) items.splice(items.indexOf(before), 2, { block: joinTexts(first, second), ids: [...before.ids, ...after.ids] });
  const taken = new Set<string>();
  return items.map(({ block, ids }) => {
    const id = ids.find((own) => !taken.has(own)) ?? newId();
    taken.add(id);
    return id === block.id ? block : { ...block, id };
  });
}

type Moved = { blocks: Block[]; at: { index: number; start: number; end: number } };

/**
 * The paragraphs a selection is in (the caret's one) one paragraph or one
 * thing up or down, as Word's Alt+Shift+Up and Down. Null at the edge.
 */
export function moveParagraphs(flow: Flow, index: number, { start, end }: TextRange, direction: 1 | -1, newId: () => string): Moved | null {
  const { blocks } = flow;
  const text = flow.text(blocks[index]);
  if (!text) return null;
  const value = valueOf(text);
  const from = paragraphStart(value, start);
  // A selection that ends at a paragraph's very start leaves that one where it is.
  const last = end > start && value[end - 1] === '\n' ? end - 1 : end;
  const found = value.indexOf('\n', last);
  const to = found < 0 ? value.length : found;
  const part = (a: number, b: number) => sliceText(text, { start: a, end: b });
  const moving = part(from, to);
  const above = from > 0 ? part(0, from - 1) : null;
  const below = to < value.length ? part(to + 1, value.length) : null;
  const rest = above && below ? joinTexts(above, below) : above ?? below;
  /** The selection on the paragraphs where they now begin, in that block. */
  const result = (next: Block[], at: number, offset: number): Moved => ({
    blocks: next, at: { index: at, start: offset + start - from, end: Math.min(offset + end - from, valueOf(flow.text(next[at])!).length) },
  });
  /** `moving` in a text, before the paragraph that begins at `offset`, or after its last. */
  const into = (host: TextBlock, offset: number): TextBlock => {
    const own = valueOf(host);
    const pieces = [...(offset > 0 ? [sliceText(host, { start: 0, end: offset - 1 })] : []), moving, ...(offset <= own.length ? [sliceText(host, { start: offset, end: own.length })] : [])];
    return { ...pieces.reduce(joinTexts), id: host.id };
  };
  const within = direction < 0 ? above : below;
  if (within && rest) {
    const { length } = valueOf(rest);
    // Where the paragraph it goes over begins, or ends.
    const over = direction < 0 ? paragraphStart(value, from - 1) : (() => { const next = value.indexOf('\n', to + 1); return next < 0 ? length + 1 : from + next - to; })();
    return result(blocks.with(index, into({ ...rest, id: text.id }, over)), index, over);
  }
  const beside = blocks[index + direction];
  if (!beside) return null;
  const left = rest ? [{ ...rest, id: text.id }] : [];
  const neighbour = flow.text(beside);
  if (neighbour) {
    const own = valueOf(neighbour);
    const cut = direction < 0 ? own.lastIndexOf('\n') : own.indexOf('\n');
    const offset = direction < 0 ? cut + 1 : cut < 0 ? own.length + 1 : cut + 1;
    const joined = into(neighbour, offset);
    const next = blocks.toSpliced(Math.min(index, index + direction), 2, ...(direction < 0 ? [joined, ...left] : [...left, joined]));
    return result(next, direction < 0 ? index - 1 : index + left.length, offset);
  }
  // Over a thing: with the words past it, or a text of its own there.
  const past = flow.text(blocks[index + 2 * direction]);
  const offset = past && direction < 0 ? valueOf(past).length + 1 : 0;
  const landed = past ? into(past, offset) : { ...moving, id: left.length ? newId() : text.id };
  const span = past ? 3 : 2;
  const next = blocks.toSpliced(direction < 0 ? index - span + 1 : index, span, ...(direction < 0 ? [landed, beside, ...left] : [...left, beside, landed]));
  return result(next, direction < 0 ? index - span + 1 : index + left.length + 1, offset);
}
