import { RTL_LETTER } from '../document/direction';
import type { ImageCrop, PictureBorder, TextRun } from '../document/model';
import { leftToRight, mathExpressions } from '../math/expressions';
import { mathTokens, type MathPart, type MathToken } from '../math/tokens';
import { schoolYears } from '../math/years';
import { SIZE_STYLES } from './styles';
import { xmlText } from './xml';

/** A paragraph's words for Word: runs of one look, its mathematics as Word's own equations. */

export type RunStyle = {
  bold?: boolean; italic?: boolean; underline?: boolean; strike?: boolean;
  /** In half points; `named`: one of the editor's steps, which gave it. */
  half?: number; named?: keyof typeof SIZE_STYLES;
  font?: string; color?: string; highlight?: string;
  vertAlign?: 'superscript' | 'subscript';
  rtl?: boolean;
};
export type PictureRun = {
  /** One of the file's pictures, by number, and its size in millimetres. */
  picture: number; width: number; height: number; crop?: ImageCrop;
  /** The side the words run beside it from. */
  wrap?: 'left' | 'right';
  /** The side it stands at, at the foot of its page. */
  foot?: 'left' | 'center' | 'right';
  /** Over the words, or behind them: from the writing's side and from its paragraph's top, in millimetres. */
  over?: { layer: 'front' | 'behind'; x: number; y: number };
  border?: PictureBorder;
};
export type Run =
  | ({ text: string } & RunStyle)
  /** The inside of an equation. */
  | { math: string }
  | PictureRun
  /** What follows begins under any picture beside the words before. */
  | { clear: true };

export function runProperties({ bold, italic, underline, strike, half, named, font, color, highlight, vertAlign, rtl }: RunStyle) {
  let out = named ? `<w:rStyle w:val="${SIZE_STYLES[named]}"/>` : '';
  if (font) { const name = xmlText(font); out += `<w:rFonts w:ascii="${name}" w:hAnsi="${name}" w:eastAsia="${name}" w:cs="${name}"/>`; }
  if (bold) out += '<w:b/><w:bCs/>';
  if (italic) out += '<w:i/><w:iCs/>';
  if (color) out += `<w:color w:val="${color.toUpperCase()}"/>`;
  if (half) out += `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;
  if (highlight) out += `<w:highlight w:val="${highlight}"/>`;
  if (strike) out += '<w:strike/>';
  if (underline) out += '<w:u w:val="single"/>';
  if (vertAlign) out += `<w:vertAlign w:val="${vertAlign}"/>`;
  if (rtl) out += '<w:rtl/>';
  return out ? `<w:rPr>${out}</w:rPr>` : '';
}

/** A run's words: a line feed is a break in the paragraph, a tab Word's. */
export function textRun(run: { text: string } & RunStyle) {
  const props = runProperties(run);
  return run.text.split('\n').map((line, index) => {
    const parts = line.split('\t').map((part, at) => (at ? '<w:tab/>' : '') + (part ? `<w:t xml:space="preserve">${xmlText(part)}</w:t>` : '')).join('');
    return `<w:r>${props}${index ? '<w:br/>' : ''}${parts}</w:r>`;
  }).join('');
}

/** Words in an equation. Word slants them all unless told, and forgets a plain italic there. */
const mathRun = (text: string, style: RunStyle = {}) =>
  `<m:r><m:rPr><m:sty m:val="${style.bold ? (style.italic ? 'bi' : 'b') : style.italic ? 'i' : 'p'}"/></m:rPr>${runProperties(style)}<m:t xml:space="preserve">${xmlText(text)}</m:t></m:r>`;

const run = (text: string, style: RunStyle): Run => ({ text, ...style, ...(RTL_LETTER.test(text) ? { rtl: true } : {}) });

/** Neighbouring words of one look as one run, as Word writes them. */
export function mergedRuns(runs: readonly Run[]): Run[] {
  const out: Run[] = [];
  for (const item of runs) {
    const last = out.at(-1);
    if (last && 'text' in last && 'text' in item && runProperties(last) === runProperties(item)) out[out.length - 1] = { ...last, text: last.text + item.text };
    else out.push(item);
  }
  return out;
}

/**
 * Runs with Arabic and Latin words cut between them. Word orders a whole run
 * marked right to left as such, its Latin words included: « مرحبا ABC » in a
 * paragraph from the left would show ABC first. As a browser does, spaces and
 * signs go with the words on both sides when these agree, else with the
 * paragraph; a number with the word before it. Word turns the two years of a
 * right-to-left run round, « 2027/2026 »: a school year is written apart.
 */
export function directedRuns(runs: readonly Run[], rtl: boolean): Run[] {
  // Anything but words (an equation, a picture) stands as one sign.
  const characters = runs.flatMap((item) => ('text' in item ? item.text.split('') : ['\ufffc']));
  const years = runs.some((item) => 'text' in item && item.rtl) ? schoolYears(characters.join('')) : [];
  if (!years.length && !runs.some((item) => 'text' in item && item.rtl && Array.from(item.text).some((character) => /\p{L}/u.test(character) && !RTL_LETTER.test(character)))) return [...runs];
  const base = rtl ? 'R' : 'L';
  const sides: ('R' | 'L' | null)[] = [];
  let strong: 'R' | 'L' = base;
  for (const character of characters) {
    if (character === '\n') strong = base;
    else if (RTL_LETTER.test(character)) strong = 'R';
    else if (/\p{L}/u.test(character)) strong = 'L';
    sides.push(character === '\n' ? base : /[\p{L}\p{N}\p{M}]/u.test(character) ? strong : null);
  }
  // A number written against a Latin word goes with it: « 1h », « 3cm ».
  for (const { 0: number, index } of characters.map((character) => character[0]).join('').matchAll(/\p{N}+(?:[.,:]\p{N}+)*(?=\p{L})/gu)) {
    if (sides[index + number.length] === 'L') sides.fill('L', index, index + number.length);
  }
  for (let at = 0; at < sides.length; at++) {
    if (sides[at]) continue;
    let end = at;
    while (end < sides.length && !sides[end]) end++;
    const before = sides[at - 1] ?? base;
    sides.fill(before === (sides[end] ?? base) ? before : base, at, end);
    at = end;
  }
  for (const { start, end } of years) sides.fill('L', start, end);
  let from = 0;
  return runs.flatMap((item): Run[] => {
    if (!('text' in item)) { from += 1; return [item]; }
    const start = from;
    from += item.text.length;
    if (!item.rtl) return [item];
    const { rtl: _rtl, ...plain } = item;
    const pieces: { text: string; side: 'R' | 'L' | null }[] = [];
    item.text.split('').forEach((character, index) => {
      const side = sides[start + index];
      const last = pieces.at(-1);
      if (last?.side === side) last.text += character; else pieces.push({ text: character, side });
    });
    return pieces.map(({ text, side }) => (side === 'L' ? { ...plain, text } : { ...item, text }));
  });
}

/** What a power or an index is written against, just before it: a number, a letter or else the one character there. A bracketed group is found by its brackets. */
const SCRIPT_BASE = /(?:\p{Nd}+(?:[.,٫]\p{Nd}+)?|\p{L}|\S)$/u;
const baseLength = (text: string) => SCRIPT_BASE.exec(text.slice(-40))?.[0].length ?? 0;

/**
 * A paragraph's words in their formatting, each mathematical expression one
 * of Word's equations: edited there as one, and in its own order in an Arabic
 * line. `pieces` cut it by look, at offsets of the paragraph.
 */
export function paragraphRuns(paragraph: string, pieces: readonly TextRun[], styleOf: (piece: TextRun | undefined) => RunStyle, { rtl, math }: { rtl: boolean; math: boolean }): Run[] {
  const tokens = math ? mathTokens(paragraph) : [];
  /** The characters `from` to `to`, cut where their look changes. */
  const cut = <T>(from: number, to: number, write: (text: string, style: RunStyle) => T): T[] => {
    const out: T[] = [];
    for (let at = from; at < to;) {
      const piece = pieces.find((item) => item.end > at);
      const inside = piece !== undefined && piece.start <= at;
      const end = Math.min(to, !piece ? to : inside ? piece.end : piece.start);
      out.push(write(paragraph.slice(at, end), styleOf(inside ? piece : undefined)));
      at = end;
    }
    return out;
  };
  const plain = (from: number, to: number, extra: RunStyle = {}) => cut(from, to, (text, style) => run(text, { ...style, ...extra }));
  if (!math) return plain(0, paragraph.length);

  // Each character in its own formatting: a bold last digit of « x^12 » stays bold.
  const words = (from: number, to: number) => cut(from, to, mathRun).join('');
  const styleAt = (at: number) => cut(at, at + 1, (_, style) => style)[0] ?? {};
  const operand = (part: MathPart) => (part.grouped ? equation(part.start + 1, part.end - 1, part.inner) : words(part.start, part.end));
  type Atom = { from: number; to: number; math: string };
  /** The characters `from` to `to` as the inside of an equation, the mathematics in them Word's own. */
  const equation = (from: number, to: number, inner: readonly MathToken[]): string => {
    const atoms: Atom[] = [];
    for (const token of inner) {
      if (token.start < from || token.end > to) continue;
      if (token.kind === 'fraction') {
        atoms.push({ from: token.start, to: token.end, math: `<m:f><m:num>${operand(token.num)}</m:num><m:den>${operand(token.den)}</m:den></m:f>` });
      } else if (token.kind === 'root') {
        const degree = { '∛': '3', '∜': '4' }[paragraph[token.start]] ?? '';
        atoms.push({ from: token.start, to: token.end, math: `<m:rad><m:radPr>${degree ? '' : '<m:degHide m:val="1"/>'}</m:radPr><m:deg>${degree ? mathRun(degree, styleAt(token.start)) : ''}</m:deg><m:e>${operand(token.radicand)}</m:e></m:rad>` });
      } else {
        // Word's own power or index, its base and its script kept apart: read back as typed (« 2^x », never « 2x »).
        const base = scriptBase(from, token.start, inner, atoms);
        if (!base) continue;
        const [name, script, part] = token.kind === 'power' ? ['sSup', 'sup', token.exponent] as const : ['sSub', 'sub', token.index] as const;
        while (atoms.length && atoms[atoms.length - 1].from >= base.from) atoms.pop();
        atoms.push({ from: base.from, to: token.end, math: `<m:${name}><m:e>${base.math}</m:e><m:${script}>${operand(part)}</m:${script}></m:${name}>` });
      }
    }
    let out = '';
    let last = from;
    for (const atom of atoms) { out += words(last, atom.from) + atom.math; last = atom.to; }
    return out + words(last, to);
  };
  /** What the script at `at` is written against: the fraction, root or power just before it, a bracketed group, a number or a letter. */
  const scriptBase = (from: number, at: number, inner: readonly MathToken[], atoms: readonly Atom[]) => {
    const previous = atoms.at(-1);
    if (previous?.to === at) return { from: previous.from, math: previous.math };
    if (paragraph[at - 1] === ')') {
      let depth = 0;
      for (let open = at - 1; open >= Math.max(from, at - 400); open--) {
        if (paragraph[open] === ')') depth++;
        else if (paragraph[open] === '(' && --depth === 0) return { from: open, math: `<m:d><m:e>${equation(open + 1, at - 1, inner)}</m:e></m:d>` };
      }
    }
    const start = Math.max(from, previous?.to ?? from);
    const length = baseLength(paragraph.slice(start, at));
    return length ? { from: at - length, math: words(at - length, at) } : null;
  };

  // Signs and numbers alone stay words, in a run of their own that Word orders from left to right.
  const written = rtl ? leftToRight(paragraph) : [];
  const whole = [...written, ...mathExpressions(paragraph).filter((item) => item.drawn && !written.some((line) => item.start < line.end && line.start < item.end))];
  for (const token of tokens) {
    if (whole.some((item) => item.start <= token.start && token.end <= item.end)) continue;
    const last = whole.find((item) => item.end === token.start);
    if (last) { last.end = token.end; continue; }
    const base = token.kind === 'power' || token.kind === 'index' ? baseLength(paragraph.slice(0, token.start)) : 0;
    whole.push({ start: token.start - base, end: token.end, drawn: true });
  }
  whole.sort((a, b) => a.start - b.start);
  const runs: Run[] = [];
  let last = 0;
  for (const { start: from, end: to, drawn } of whole) {
    runs.push(...plain(last, from));
    const alone = tokens.find((token) => token.start === from);
    if (!drawn) runs.push(...plain(from, to));
    else if (alone && (alone.kind === 'power' || alone.kind === 'index')) {
      // Nothing to raise it from: the words alone, raised or lowered.
      const part = alone.kind === 'power' ? alone.exponent : alone.index;
      const [start, end] = part.grouped ? [part.start + 1, part.end - 1] : [part.start, part.end];
      runs.push(...plain(start, end, { vertAlign: alone.kind === 'power' ? 'superscript' : 'subscript' }), ...plain(part.end, to));
    } else runs.push({ math: equation(from, to, tokens) });
    last = to;
  }
  return [...runs, ...plain(last, paragraph.length)];
}
