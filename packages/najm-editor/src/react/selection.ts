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
  if (!node.firstChild) return [node.parentNode!, Array.from(node.parentNode!.childNodes).indexOf(node)];
  return [node.firstChild, Math.max(0, Math.min(node.textContent!.length, offset - Number(node.dataset.offset)))];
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
