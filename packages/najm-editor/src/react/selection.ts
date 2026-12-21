import { textOf } from '../document/text';
import type { TextRange } from '../text/edit';

/**
 * A field's selection as offsets in its text, and back. Every span of the
 * field names the offset it starts at (`TextContent`), each paragraph too, so
 * what is only drawn (a list's number, a fraction's bar) counts for nothing.
 */

function offsetOf(field: HTMLElement, node: Node, index: number) {
  if (node === field) {
    const child = field.children[index] as HTMLElement | undefined;
    if (child) return Number(child.dataset.paragraph);
    const last = field.lastElementChild as HTMLElement | null;
    return last ? Number(last.dataset.paragraph) + last.textContent!.length : 0;
  }
  const element = node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  const paragraph = element?.closest<HTMLElement>('[data-paragraph]');
  if (!paragraph || !field.contains(paragraph)) return 0;
  const range = field.ownerDocument.createRange();
  range.selectNodeContents(paragraph);
  range.setEnd(node, index);
  return Number(paragraph.dataset.paragraph) + range.toString().length;
}

export function readRange(field: HTMLElement, range?: AbstractRange): TextRange | null {
  const selection = field.ownerDocument.getSelection();
  const actual = range ?? (selection?.rangeCount ? selection.getRangeAt(0) : null);
  if (!actual || !field.contains(actual.startContainer) || !field.contains(actual.endContainer)) return null;
  return { start: offsetOf(field, actual.startContainer, actual.startOffset), end: offsetOf(field, actual.endContainer, actual.endOffset) };
}

function pointAt(field: HTMLElement, offset: number): [Node, number] {
  const nodes = field.querySelectorAll<HTMLElement>('[data-offset]');
  let low = 0;
  let high = nodes.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (Number(nodes[middle].dataset.offset) <= offset) low = middle;
    else high = middle - 1;
  }
  const node = nodes[low];
  if (!node) return [field, 0];
  // Before a paragraph's mark, when the marks are shown: the caret is the words', not the mark's.
  if (!node.firstChild) return [node.parentNode!, Array.from(node.parentNode!.childNodes).indexOf(node) - (node.previousElementSibling?.classList.contains('ne-mark-end') ? 1 : 0)];
  return [node.firstChild, Math.max(0, Math.min(node.textContent!.length, offset - Number(node.dataset.offset)))];
}

/** Where a place in the words is drawn; in an equation, all of it. */
function caretBox(field: HTMLElement, offset: number): DOMRect {
  const [node, at] = pointAt(field, offset);
  const equation = (node instanceof Element ? node : node.parentElement)?.closest('.ne-frac,.ne-root,sup');
  if (equation) return equation.getBoundingClientRect();
  const range = field.ownerDocument.createRange();
  range.setStart(node, at);
  range.collapse(true);
  return range.getClientRects()[0] ?? (node instanceof Element ? node : node.parentElement!).getBoundingClientRect();
}

/** How far across the page the caret is, when it is on the first line of the words, or the last (`down`); null on any other. */
export function atEdgeLine(field: HTMLElement, offset: number, down: boolean): number | null {
  const length = textOf(fieldParagraphs(field)).length;
  const [own, edge] = [caretBox(field, offset), caretBox(field, down ? length : 0)];
  const apart = down ? edge.top >= (own.top + own.bottom) / 2 : edge.bottom <= (own.top + own.bottom) / 2;
  return offset !== (down ? length : 0) && apart ? null : own.left;
}

export function placeRange(field: HTMLElement, { start, end }: TextRange) {
  const selection = field.ownerDocument.getSelection();
  if (!selection) return;
  const range = field.ownerDocument.createRange();
  range.setStart(...pointAt(field, start));
  range.setEnd(...pointAt(field, end));
  selection.removeAllRanges();
  selection.addRange(range);
}

/** A field's paragraphs as they are in the page, after the browser itself wrote in them. */
export const fieldParagraphs = (field: HTMLElement) => Array.from(field.querySelectorAll('[data-paragraph]'), (paragraph) => paragraph.textContent ?? '');

/** A field's selection with the end it was begun at and the one being moved, and how the line of that one reads. */
export function readDirected(field: HTMLElement): { range: TextRange; anchor: number; focus: number; rightToLeft: boolean } | null {
  const range = readRange(field);
  const selection = field.ownerDocument.getSelection();
  if (!range || !selection?.anchorNode || !selection.focusNode) return null;
  const { focusNode } = selection;
  const focus = offsetOf(field, focusNode, selection.focusOffset);
  const line = (focusNode instanceof Element ? focusNode : focusNode.parentElement)?.closest('[data-paragraph]') ?? field;
  return { range, anchor: offsetOf(field, selection.anchorNode, selection.anchorOffset), focus, rightToLeft: getComputedStyle(line).direction === 'rtl' };
}
