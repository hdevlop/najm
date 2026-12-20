import type { TextRange } from './edit';

export type FindOptions = { matchCase?: boolean; wholeWord?: boolean };

/** Arabic vowel marks and tatweel: « النَّص » is found by « النص », unless the words looked for have marks of their own. */
const VOWELS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed]/gu;
const TATWEEL = /\u0640/gu;
/** What shows nothing: joiners and direction marks. */
const UNSEEN = /[\u200b-\u200f\u2060\u2066-\u2069\ufeff]/gu;

/**
 * The text as it is compared, each of its characters with where it comes from:
 * a letter and the marks on it are one, so a match never cuts a vowelled
 * letter. A non-breaking space is a space and a curly apostrophe a straight one.
 */
function fold(text: string, matchCase: boolean, vowels: boolean) {
  let value = '';
  const from: number[] = [];
  const to: number[] = [];
  for (const { 0: cluster, index } of text.matchAll(/\P{M}\p{M}*|\p{M}+/gu)) {
    let plain = cluster.normalize('NFC').replace(UNSEEN, '').replace(TATWEEL, '');
    if (!vowels) plain = plain.replace(VOWELS, '');
    plain = plain.replace(/[^\S\n\u2028]/gu, ' ').replace(/[’‘ʼ]/gu, "'");
    if (!matchCase) plain = plain.toLowerCase();
    for (let unit = 0; unit < plain.length; unit++) { from.push(index); to.push(index + cluster.length); }
    value += plain;
  }
  return { value, from, to };
}

const WORD_BEFORE = /[\p{L}\p{N}\p{M}_]$/u;
const WORD_AFTER = /^[\p{L}\p{N}\p{M}_]/u;

/** Where `query` is in `text`, in order, never overlapping. */
export function findInText(text: string, query: string, { matchCase = false, wholeWord = false }: FindOptions = {}): TextRange[] {
  const vowels = query.search(VOWELS) >= 0;
  const wanted = fold(query, matchCase, vowels).value;
  if (!wanted || !text) return [];
  const { value, from, to } = fold(text, matchCase, vowels);
  const found: TextRange[] = [];
  for (let at = value.indexOf(wanted); at >= 0;) {
    const last = at + wanted.length - 1;
    const range = { start: from[at], end: to[last] };
    // Whole characters only: not the half of a letter that two compared characters stand for.
    const whole = (at === 0 || from[at - 1] !== range.start) && (last + 1 >= from.length || from[last + 1] !== from[last]);
    const alone = !wholeWord || (!WORD_BEFORE.test(text.slice(0, range.start).slice(-2)) && !WORD_AFTER.test(text.slice(range.end, range.end + 2)));
    if (whole && alone) found.push(range);
    at = value.indexOf(wanted, whole && alone ? last + 1 : at + 1);
  }
  return found;
}
