import { mathTokens } from '../math/tokens';
import type { Block } from './model';

/** The language of a locale, without its region: `fr-MA` is `fr`. */
export const languageOf = (locale: string) => locale.toLowerCase().split('-')[0];
export const directionOf = (locale: string) => (['ar', 'fa', 'he', 'ps', 'ur'].includes(languageOf(locale)) ? 'rtl' : 'ltr');

export const RTL_LETTER = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * The way a paragraph reads where it does not say: by the first letter that
 * has a way, as a browser does, a fraction's apart: it has its own.
 */
export function wayOf(text: string, math = true): 'rtl' | 'ltr' {
  let words = text;
  if (math) for (const { kind, start, end } of mathTokens(text)) if (kind === 'fraction') words = words.slice(0, start) + ' '.repeat(end - start) + words.slice(end);
  const first = /\p{L}/u.exec(words)?.[0];
  return first && RTL_LETTER.test(first) ? 'rtl' : 'ltr';
}

/** The way a paragraph that does not say goes in a document: its words', or, an empty one, the document's own. */
export const naturalWay = (text: string, math: boolean, rtl: boolean): 'rtl' | 'ltr' => (text.trim() ? wayOf(text, math) : rtl ? 'rtl' : 'ltr');

/** For each block, the number of the list item before it: a list goes on from one text to the next, past a table or a picture. */
export function listStarts(blocks: readonly Block[]): number[] {
  let counted = 0;
  return blocks.map((block) => {
    const from = counted;
    if (block.kind === 'text') {
      const numbered = new Set(block.layout?.flatMap((layout) => (layout.list === 'number' ? [layout.index] : [])));
      block.paragraphs.forEach((_, index) => { counted = numbered.has(index) ? counted + 1 : 0; });
    }
    return from;
  });
}

/** A paragraph's way: the one it says, else its words', else its document's language's. */
export const paragraphWay = (said: 'ltr' | 'rtl' | undefined, words: string, language: string) => said ?? (/\p{L}/u.test(words) ? wayOf(words) : directionOf(language));
