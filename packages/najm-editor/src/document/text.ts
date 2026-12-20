/**
 * A block's text as its offsets count it: a line feed between paragraphs, a
 * line separator (U+2028) for a soft break inside one. Both are one unit long,
 * so an offset is the same in the text and in the paragraphs joined.
 */
export const textOf = (paragraphs: readonly string[]) => paragraphs.map((paragraph) => paragraph.replaceAll('\n', '\u2028')).join('\n');
/** Where the paragraph a place is in begins. */
export const paragraphStart = (text: string, at: number) => (at > 0 ? text.lastIndexOf('\n', at - 1) + 1 : 0);
export const paragraphsOf = (text: string) => text.split('\n').map((paragraph) => paragraph.replaceAll('\u2028', '\n'));

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * Where the caret goes from `at`, one character as a reader sees it: past a
 * letter with its diacritics or a whole emoji, never inside. From inside one,
 * to its edge.
 */
export function caretStop(text: string, at: number, direction: 1 | -1): number {
  if (direction > 0) {
    if (at >= text.length) return text.length;
    const { index, segment } = graphemes.segment(text).containing(Math.max(0, at))!;
    return index + segment.length;
  }
  return at <= 0 ? 0 : graphemes.segment(text).containing(Math.min(text.length, at) - 1)!.index;
}
