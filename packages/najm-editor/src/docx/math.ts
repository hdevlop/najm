import { joinMath, scriptCharacters, writeFraction, writeIndex, writePower, writeRoot } from '../math/write';
import { child, elements, ownText, type XmlNode } from './xml';

const mval = (node: XmlNode | undefined) => node?.attrs['m:val'];
/** Longer than any the editor draws: what it says is no longer looked for. */
const MOST = 2000;

/** Properties and marks with nothing to print. */
const SILENT = new Set([
  'm:rPr', 'w:rPr', 'm:ctrlPr', 'm:fPr', 'm:sSupPr', 'm:sSubPr', 'm:sSubSupPr', 'm:radPr', 'm:dPr', 'm:funcPr', 'm:boxPr',
  'm:borderBoxPr', 'm:argPr', 'm:oMathParaPr', 'w:bookmarkStart', 'w:bookmarkEnd', 'w:proofErr', 'w:lastRenderedPageBreak',
]);

/**
 * A Word equation (OMML) in the editor's mathematics (`mathTokens`): text,
 * fractions, powers, indices, square, cube and fourth roots, brackets and
 * function names. Null when it holds anything else (a sum, an integral, a
 * matrix, an accent, a bar, a limit, a system of equations): that is said
 * rather than guessed.
 */
export function equationText(node: XmlNode): string | null {
  const text = sequence(node);
  return text !== null && text.trim() ? text.replace(/\s+/gu, ' ').trim() : null;
}

/** Word's run each character of an equation was written in, in reading order. */
function written(node: XmlNode, out: { character: string; run: XmlNode }[] = []) {
  if (SILENT.has(node.name)) return out;
  if (node.name !== 'm:r' && node.name !== 'w:r') { for (const item of elements(node)) written(item, out); return out; }
  const text = elements(node).filter((item) => item.name === 'm:t' || item.name === 'w:t').map(ownText).join('');
  for (const character of text.split('')) if (character.trim()) out.push({ character, run: node });
  return out;
}

/** Whether the editor writes this character of Word's so: itself, raised or lowered, or a root's degree in its sign. */
const sameCharacter = (own: string, word: string) => own === word || (own === '−' && word === '-') || (own === '∛' && word === '3') || (own === '∜' && word === '4')
  || scriptCharacters(word, true) === own || scriptCharacters(word, false) === own;

/**
 * An equation's `text` (equationText) cut where Word's formatting changes,
 * each piece with the run it was written in. What the editor adds (a
 * fraction's bar, a root, brackets, « ^ ») goes with the characters beside it.
 */
export function equationRuns(node: XmlNode, text: string): { text: string; run?: XmlNode }[] {
  const source = written(node);
  let next = 0;
  let previous: XmlNode | undefined;
  const pieces: { text: string; run?: XmlNode }[] = [];
  for (const character of text.split('')) {
    const found = next < source.length && sameCharacter(character, source[next].character);
    const run = found ? source[next++].run : /[(√]/u.test(character) || !previous ? source[next]?.run ?? previous : previous;
    previous = run;
    const last = pieces.at(-1);
    if (last && last.run === run) last.text += character;
    else pieces.push({ text: character, run });
  }
  return pieces;
}

function sequence(node: XmlNode | undefined): string | null {
  if (!node) return null;
  let out = '';
  for (const item of elements(node)) {
    const part = element(item);
    if (part === null) return null;
    // Side by side, each keeps its meaning: a whole number and a fraction (« 2 1/3 »), a power and what follows it.
    out = joinMath(out, part);
    if (out.length > MOST) return null;
  }
  return out;
}

/** A required term: present and written. */
function term(node: XmlNode | undefined) {
  const text = sequence(node);
  return text !== null && text.trim() ? text.trim() : null;
}

function element(node: XmlNode): string | null {
  if (SILENT.has(node.name)) return '';
  switch (node.name) {
    case 'm:r': case 'w:r': {
      // A symbol from a font, or anything but words, is not guessed.
      if (elements(node).some((item) => item.name === 'w:sym' || item.name === 'w:drawing' || item.name === 'w:object')) return null;
      // Word writes a minus sign back as a hyphen when it saves an equation.
      const text = elements(node).filter((item) => item.name === 'm:t' || item.name === 'w:t').map(ownText).join('');
      return child(child(node, 'm:rPr'), 'm:nor') ? text : text.replaceAll('-', '−');
    }
    case 'm:oMath': case 'm:e': case 'm:box': case 'm:borderBox':
      return node.name === 'm:box' || node.name === 'm:borderBox' ? sequence(child(node, 'm:e')) : sequence(node);
    case 'm:f': {
      const type = mval(child(child(node, 'm:fPr'), 'm:type'));
      if (type === 'noBar') return null;
      const num = term(child(node, 'm:num'));
      const den = term(child(node, 'm:den'));
      if (num === null || den === null) return null;
      // Whatever Word's layout: stacked, skewed or on one line.
      return writeFraction(num, den);
    }
    case 'm:sSup': case 'm:sSub': case 'm:sSubSup': {
      const base = term(child(node, 'm:e'));
      if (base === null) return null;
      let out = base;
      if (node.name !== 'm:sSup') {
        const sub = term(child(node, 'm:sub'));
        if (sub === null) return null;
        out += writeIndex(out, sub);
      }
      if (node.name !== 'm:sSub') {
        const sup = term(child(node, 'm:sup'));
        if (sup === null) return null;
        // « ^ », never a raised character: it stays an exponent, to edit here and to give back to Word as one.
        out += writePower(sup);
      }
      return out;
    }
    case 'm:rad': {
      const hidden = child(child(node, 'm:radPr'), 'm:degHide');
      let degree = '';
      if (!(hidden && mval(hidden) !== '0' && mval(hidden) !== 'off')) {
        // A degree that cannot be read is not taken for none: the root is not guessed square.
        const read = sequence(child(node, 'm:deg') ?? { name: 'm:deg', attrs: {}, children: [] });
        if (read === null) return null;
        degree = read.trim();
      }
      const sign = !degree ? '√' : degree === '3' ? '∛' : degree === '4' ? '∜' : null;
      const radicand = term(child(node, 'm:e'));
      if (!sign || radicand === null) return null;
      return writeRoot(sign, radicand);
    }
    case 'm:d': {
      const props = child(node, 'm:dPr');
      // An empty character is none: Word's « | » between terms unless told otherwise.
      const chr = (name: string, fallback: string) => { const found = child(props, name); return found ? mval(found) ?? '' : fallback; };
      const terms = elements(node).filter((item) => item.name === 'm:e').map((item) => sequence(item));
      if (terms.some((item) => item === null)) return null;
      return chr('m:begChr', '(') + terms.join(chr('m:sepChr', '|')) + chr('m:endChr', ')');
    }
    case 'm:func': {
      const name = term(child(node, 'm:fName'));
      const argument = term(child(node, 'm:e'));
      if (name === null || argument === null) return null;
      return argument.startsWith('(') ? name + argument : `${name} ${argument}`;
    }
    case 'm:fName': return sequence(node);
    default: return null;
  }
}

/**
 * The Symbol font's characters (Adobe's Symbol encoding), by code: Greek
 * letters and the signs of mathematics. Codes Word stores from F000 are the
 * same. A code missing here is not guessed.
 */
const SYMBOL_FONT: Record<number, string> = {
  0x22: '∀', 0x24: '∃', 0x27: '∋', 0x2a: '∗', 0x2d: '−', 0x40: '≅', 0x5c: '∴', 0x5e: '⊥', 0x7e: '∼',
  0xa2: '′', 0xa3: '≤', 0xa5: '∞', 0xab: '↔', 0xac: '←', 0xad: '↑', 0xae: '→', 0xaf: '↓', 0xb0: '°', 0xb1: '±', 0xb2: '″', 0xb3: '≥',
  0xb4: '×', 0xb5: '∝', 0xb6: '∂', 0xb7: '•', 0xb8: '÷', 0xb9: '≠', 0xba: '≡', 0xbb: '≈', 0xbc: '…', 0xc6: '∅', 0xc7: '∩', 0xc8: '∪',
  0xc9: '⊃', 0xca: '⊇', 0xcb: '⊄', 0xcc: '⊂', 0xcd: '⊆', 0xce: '∈', 0xcf: '∉', 0xd0: '∠', 0xd6: '√', 0xd7: '⋅', 0xd8: '¬', 0xd9: '∧', 0xda: '∨',
  0xdb: '⇔', 0xdc: '⇐', 0xdd: '⇑', 0xde: '⇒', 0xdf: '⇓',
};
const SYMBOL_GREEK_UPPER = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ';
const SYMBOL_GREEK_LOWER = 'αβχδεφγηιϕκλμνοπθρστυϖωξψζ';
/** What the Symbol font draws as the keyboard's own: digits, brackets, + = < > and the rest. */
const SYMBOL_SAME = /[\s0-9!#%&()+,./:;<=>?[\]_{|}]/u;

/** One character in the Symbol font as Unicode, or null when its code is unknown. */
export function symbolCharacter(code: number): string | null {
  const at = code >= 0xf000 ? code - 0xf000 : code;
  if (SYMBOL_FONT[at]) return SYMBOL_FONT[at];
  if (at >= 0x41 && at <= 0x5a) return SYMBOL_GREEK_UPPER[at - 0x41];
  if (at >= 0x61 && at <= 0x7a) return SYMBOL_GREEK_LOWER[at - 0x61];
  const same = String.fromCharCode(at);
  return at < 0x80 && SYMBOL_SAME.test(same) ? same : null;
}
