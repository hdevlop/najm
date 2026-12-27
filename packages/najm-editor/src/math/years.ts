/**
 * School years as written, « 2026/2027 »: two years that follow each other,
 * never a fraction. In an Arabic line Word and a browser each show them their
 * own way, so what reads, draws or writes them finds them here.
 */
const YEARS = /(?<![\d/])(\d{4})\/(\d{4})(?![\d/])/gu;

/** The school years written in these words, wherever they stand. */
export const schoolYears = (text: string) => Array.from(text.matchAll(YEARS), (match) => ({ start: match.index, end: match.index + match[0].length, first: Number(match[1]), last: Number(match[2]) }))
  .filter(({ first, last }) => first >= 1900 && first <= 2100 && Math.abs(first - last) === 1);

/** Words a school year follows, a colon after them or not: « السنة الدراسية : », « الموسم », « année scolaire ». */
const LABEL = /(?:(?<!\p{L})(?:ال)?(?:سنة|موسم)(?:\s+(?:ال)?دراسية?)?|(?<!\p{L})(?:ال)?عام\s+(?:ال)?دراسي|ann[ée]e\s+scolaire)\s*[:：]?\s*[(«]?\s*$/iu;
/** A sign and a number after them: a calculation goes on. */
const CALCULATED = /^\s*[+\-−–×x*÷=<>^]\s*[\d(]/iu;

/** Whether the two years from `start` to `end` can only be a school year: alone on their line, or after words that say it, no calculation after them. */
export function labelledYears(text: string, start: number, end: number): boolean {
  const before = text.slice(0, start).split(/[\n\v\f]/u).at(-1)!.replace(/[\p{M}ـ]/gu, '');
  const after = text.slice(end).split(/[\n\v\f]/u)[0];
  return (!before.trim() && !after.trim()) || (LABEL.test(before) && !CALCULATED.test(after));
}

/**
 * Word's words as it shows them. A right-to-left run (`turned`) holding
 * « 2027/2026 » shows « 2026/2027 » there, the two years turned round, and as
 * written on a page here: they are put in the order Word shows, the one a
 * school year goes in, only where nothing else can be meant
 * (`labelledYears`): « 2027/2026 + 1 » stays as written. Of the same length.
 */
export function yearsAsShown(pieces: readonly { text: string; turned: boolean }[]): string {
  const written = pieces.map((piece) => piece.text).join('');
  let shown = written;
  let from = 0;
  const turns = pieces.flatMap(({ text, turned }) => { const start = from; from += text.length; return turned ? [{ start, end: from }] : []; });
  const right = (at: number) => turns.some(({ start, end }) => start <= at && at < end);
  for (const { start, end, first, last } of schoolYears(written)) {
    if (first > last && right(start) && right(end - 1) && labelledYears(written, start, end)) shown = `${shown.slice(0, start)}${last}/${first}${shown.slice(end)}`;
  }
  return shown;
}
