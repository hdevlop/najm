import type { CellSides, DocumentPage, TableLine, TextSize } from '../document/model';
import { SIZE_SCALE, WORD_LINE } from '../clipboard/look';
import { all, amount, child, elements, find, NOTHING, onOff, val, type XmlNode } from './xml';

/**
 * How a Word file says what its words look like: its defaults, its styles,
 * each based on another, what a paragraph or a run says itself, its lists and
 * its theme. And the few styles the editor's own files have, by which they
 * are read back as they were, also once Word saved them.
 */

/** Millimetres in Word's units. */
export const twips = (mm: number) => Math.round((mm * 1440) / 25.4);
export const mmOf = (twip: number) => (twip * 25.4) / 1440;
/** One English Metric Unit, Word's measure of a drawing, in millimetres; and a point. */
export const EMU_MM = 1 / 36_000;
export const POINT_MM = 25.4 / 72;

/** What the editor draws words in where a document says nothing (`styles.css`). */
export const USUAL = { font: 'Times New Roman', pt: 12 } as const;
export const TITLE_SCALE = 1.35;
export const TABLE_SCALE = 0.92;
/** The room around a cell's words, in millimetres. */
export const CELL_MM = 1.5;
/** A table's heading row, and the lines of tables, in the colours the editor draws. */
export const HEADER_SHADE = 'f1f5f9';
export const LINE_COLOR = '475569';
/** A document's own sizes in half points, as Word keeps them: of its words, a title's, a cell's. */
export const halfPoints = (pt: number) => ({ text: Math.round(pt * 2), title: Math.round(pt * TITLE_SCALE * 2), cell: Math.round(pt * TABLE_SCALE * 2) });
export { WORD_LINE };

/** Styles that say something of the editor's and nothing to Word. */
export const OWN = {
  /** The file was written by the editor: what it does not say is the editor's usual, not Word's. */
  document: 'NajmDocument',
  title: 'Heading1', cell: 'NajmCell', cellTitle: 'NajmCellTitle',
  /** An empty line Word needs between two tables. */
  gap: 'NajmGap',
} as const;
export const SIZE_STYLES = { small: 'NajmSmall', large: 'NajmLarge', xlarge: 'NajmXLarge', xxlarge: 'NajmXXLarge' } as const satisfies Record<Exclude<TextSize, 'normal'>, string>;
export const namedSize = (style: string | undefined) => (Object.keys(SIZE_STYLES) as (keyof typeof SIZE_STYLES)[]).find((size) => SIZE_STYLES[size] === style);
export const stepped = (size: TextSize, half: number) => Math.round(half * SIZE_SCALE[size]);
/** A list's number and its words, in the width of a letter; in a cell, closer. */
export const LIST_EM = { text: { left: 2.8, hanging: 1.6 }, cell: { left: 1.9, hanging: 1.2 } } as const;
/** The size of the sheet held upright, named when it is A4 to the millimetre. */
export function sheetOf(width: number, height: number): DocumentPage['size'] {
  const tenth = (mm: number) => Math.min(2000, Math.max(50, Math.round(mm * 10) / 10));
  return Math.abs(width - 210) < 1 && Math.abs(height - 297) < 1 ? 'A4' : { width: tenth(width), height: tenth(height) };
}

// ---- What is said of words and paragraphs -----------------------------------

export type RunProps = {
  bold?: boolean; boldCs?: boolean; italic?: boolean; italicCs?: boolean; underline?: boolean; strike?: boolean;
  /** Half points; `sizeCs`, `fontCs`: those of Arabic and the other scripts Word calls complex. */
  size?: number; sizeCs?: number;
  font?: string; fontCs?: string;
  hidden?: boolean; rtl?: boolean;
  script?: 'superscript' | 'subscript';
  /** Six digits, or « auto ». */
  color?: string; highlight?: string; shade?: string;
  /** Struck out, in capitals, spaced: a look a document does not have. */
  other?: boolean;
  /** One of the editor's own sizes (`SIZE_STYLES`). */
  named?: keyof typeof SIZE_STYLES;
};
export type NumberRef = { id: string; level: number };
export type ParaProps = {
  /**
   * In twips, on the sides of the paragraph's direction: from the line's
   * start (`w:start`, or `w:left`, a right-to-left paragraph's right), from
   * its end; how far before the start the first line begins, and after it.
   * Either of the last two said, both are: `hanging` over `firstLine`, as Word.
   */
  left?: number; right?: number; hanging?: number; firstLine?: number;
  before?: number; after?: number;
  /** No room between paragraphs of one style. */
  contextual?: boolean;
  jc?: string; bidi?: boolean;
  /** The height of its lines, as a page counts it; `exact`: in points, whatever its words. */
  line?: number; exact?: number;
  /** `exact` is Word's « at least ». */
  atLeast?: boolean;
  num?: NumberRef; pageBreakBefore?: boolean; keepNext?: boolean;
  /** A border or a colour a document does not have. */
  other?: boolean;
  /** Its own tab stops, as Word says them: a `clear` one takes away the one its style had there (`mergedPara`). */
  tabs?: WordTab[];
};
/** A tab stop as Word's file says it: its kind, in twips from the line's start, what fills up to it. */
export type WordTab = { val: string; pos: number; leader?: string };
export type Style = { type: string; basedOn?: string; title: boolean; para: ParaProps; run: RunProps; borders?: XmlNode; margins?: XmlNode; banded: boolean };
/** A theme's fonts: `major` for headings, `minor` for the rest. */
type ThemeFonts = Readonly<Record<string, string | undefined>>;
export type Styles = { defaults: { run: RunProps; para: ParaProps }; byId: Map<string, Style>; paragraphDefault?: string; theme: ThemeFonts; language?: string; languageCs?: string };

export const given = <T extends object>(value: T) => Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

/** Whether a border is seen: one that is drawn, and not in the sheet's white. */
/** A line of a table as the paper draws it: solid, an eighth of a point the unit; `auto` is black. Null: none. */
export function lineOf(line: XmlNode | undefined): TableLine | null {
  if (!line || !drawnLine(line)) return null;
  const color = line.attrs['w:color']?.toLowerCase() ?? '';
  return { width: Math.min(12, Math.max(0.25, (Number(line.attrs['w:sz']) || 4) / 8)), color: /^[0-9a-f]{6}$/u.test(color) ? color : '000000' };
}
/** The room a table gives its cells' words, in millimetres, the last that says a side winning; Word's own usual is some 1.9 at the sides. */
export function cellMargins(said: readonly (XmlNode | undefined)[]): Required<CellSides<number>> {
  const side = (usual: number, ...names: string[]) => {
    const found = said.map((node) => elements(node).find((item) => names.includes(item.name))).findLast((item) => item !== undefined);
    return Math.round(Math.min(25, Math.max(0, found ? mmOf(Number(found.attrs['w:w']) || 0) : usual)) * 100) / 100;
  };
  return { top: side(0, 'w:top'), end: side(1.9, 'w:right', 'w:end'), bottom: side(0, 'w:bottom'), start: side(1.9, 'w:left', 'w:start') };
}
export const drawnLine = (line: XmlNode) => !/^(?:nil|none)$/u.test(val(line) ?? 'none') && !/^f{6}$/iu.test(line.attrs['w:color'] ?? '');
export function fillOf(shd: XmlNode | undefined) {
  const fill = shd?.attrs['w:fill']?.toLowerCase();
  return fill && /^[0-9a-f]{6}$/u.test(fill) && fill !== 'ffffff' ? fill : undefined;
}

export function runProps(rPr: XmlNode | undefined, theme: ThemeFonts): RunProps {
  if (!rPr) return {};
  const size = (name: string) => { const half = amount(val(child(rPr, name)), 0, 3276); return half ? half : undefined; };
  const fonts = child(rPr, 'w:rFonts')?.attrs ?? {};
  const font = (...names: string[]) => names.map((name) => (name.endsWith('heme') ? theme[fonts[name] ?? ''] : fonts[name])).find(Boolean);
  const script = val(child(rPr, 'w:vertAlign'));
  return given({
    bold: onOff(child(rPr, 'w:b')), boldCs: onOff(child(rPr, 'w:bCs')), italic: onOff(child(rPr, 'w:i')), italicCs: onOff(child(rPr, 'w:iCs')),
    underline: onOff(child(rPr, 'w:u')), strike: onOff(child(rPr, 'w:strike')) || onOff(child(rPr, 'w:dstrike')) || undefined, size: size('w:sz'), sizeCs: size('w:szCs'),
    font: font('w:asciiTheme', 'w:ascii', 'w:hAnsiTheme', 'w:hAnsi'), fontCs: font('w:cstheme', 'w:cs'),
    hidden: onOff(child(rPr, 'w:vanish')) || onOff(child(rPr, 'w:specVanish')) || undefined,
    rtl: onOff(child(rPr, 'w:rtl')) || onOff(child(rPr, 'w:cs')) || undefined,
    script: script === 'superscript' || script === 'subscript' ? script : undefined,
    color: val(child(rPr, 'w:color'))?.toLowerCase() || undefined, highlight: val(child(rPr, 'w:highlight')) || undefined, shade: fillOf(child(rPr, 'w:shd')),
    other: ['w:caps', 'w:smallCaps', 'w:outline', 'w:emboss', 'w:imprint'].some((name) => onOff(child(rPr, name))) || undefined,
  } satisfies RunProps);
}

/** `w:hanging` and `w:firstLine`, both said where either is; a hanging indent where Word reads one. */
function firstLineOf(ind: Readonly<Record<string, string>>): Pick<ParaProps, 'hanging' | 'firstLine'> {
  const [hanging, firstLine] = [amount(ind['w:hanging'], 0), amount(ind['w:firstLine'], 0)];
  if (hanging !== undefined) return { hanging, firstLine: 0 };
  return firstLine === undefined ? {} : { hanging: 0, firstLine };
}

function tabsOf(tabs: XmlNode | undefined): WordTab[] | undefined {
  const said = elements(tabs).filter((tab) => tab.name === 'w:tab').flatMap((tab): WordTab[] => {
    const pos = amount(tab.attrs['w:pos'], -31_680, 31_680);
    const kind = val(tab);
    return pos === undefined || !kind ? [] : [{ val: kind, pos, ...(tab.attrs['w:leader'] ? { leader: tab.attrs['w:leader'] } : {}) }];
  });
  return said.length ? said : undefined;
}

/**
 * Paragraph properties said one over the other, the last winning, as
 * `Object.assign` would; but tab stops are added to those before, each
 * at its place, and a `clear` one takes away the one there.
 */
export function mergedPara(...all: (ParaProps | undefined)[]): ParaProps {
  const merged: ParaProps = Object.assign({}, ...all);
  if (!all.some((para) => para?.tabs)) return merged;
  const stops = new Map<number, WordTab>();
  for (const tab of all.flatMap((para) => para?.tabs ?? [])) {
    if (tab.val === 'clear') stops.delete(tab.pos);
    else stops.set(tab.pos, tab);
  }
  const tabs = [...stops.values()].sort((one, other) => one.pos - other.pos);
  return { ...merged, tabs: tabs.length ? tabs : undefined };
}

export function paraProps(pPr: XmlNode | undefined): ParaProps {
  if (!pPr) return {};
  const spacing = child(pPr, 'w:spacing')?.attrs ?? {};
  const line = amount(spacing['w:line'], 0);
  const relative = !spacing['w:lineRule'] || spacing['w:lineRule'] === 'auto';
  const ind = child(pPr, 'w:ind')?.attrs ?? {};
  const numPr = child(pPr, 'w:numPr');
  const id = val(child(numPr, 'w:numId'));
  const borders = elements(child(pPr, 'w:pBdr')).some(drawnLine);
  const room = (side: 'before' | 'after') => (/^(?:1|true|on)$/iu.test(spacing[`w:${side}Autospacing`] ?? '') ? 280 : amount(spacing[`w:${side}`], 0));
  return given({
    left: amount(ind['w:start'] ?? ind['w:left']), right: amount(ind['w:end'] ?? ind['w:right']), ...firstLineOf(ind),
    before: room('before'), after: room('after'), contextual: onOff(child(pPr, 'w:contextualSpacing')),
    jc: val(child(pPr, 'w:jc')), bidi: onOff(child(pPr, 'w:bidi')),
    line: line && relative ? (line / 240) * WORD_LINE : undefined, exact: line && !relative ? line / 20 : undefined, atLeast: line && spacing['w:lineRule'] === 'atLeast' ? true : undefined,
    num: id === undefined ? undefined : { id, level: amount(val(child(numPr, 'w:ilvl')), 0, 8) ?? 0 },
    pageBreakBefore: onOff(child(pPr, 'w:pageBreakBefore')), keepNext: onOff(child(pPr, 'w:keepNext')),
    other: borders || fillOf(child(pPr, 'w:shd')) !== undefined || undefined,
    tabs: tabsOf(child(pPr, 'w:tabs')),
  } satisfies ParaProps);
}

/** Word's own heading styles, in the languages its files name them in. */
const HEADING = /^(?:heading\s*\d|title|subtitle|titre(?:\s*\d)?|sous-titre|t[ií]tulo(?:\s*\d)?|subt[ií]tulo|عنوان(?:\s*\d)?)$/iu;
export const outlined = (pPr: XmlNode | undefined) => { const level = Number(val(child(pPr, 'w:outlineLvl'))); return child(pPr, 'w:outlineLvl') !== undefined && Number.isInteger(level) && level >= 0 && level < 9; };

export function readTheme(root: XmlNode | undefined): ThemeFonts {
  const fonts = (name: 'major' | 'minor') => {
    const node = find(root, `a:${name}Font`);
    const of = (element: string) => child(node, element)?.attrs.typeface || undefined;
    const cs = of('a:cs') ?? elements(node).find((item) => item.name === 'a:font' && item.attrs.script === 'Arab')?.attrs.typeface;
    return { [`${name}HAnsi`]: of('a:latin'), [`${name}Ascii`]: of('a:latin'), [`${name}Bidi`]: cs };
  };
  return { ...fonts('major'), ...fonts('minor') };
}

export function readStyles(root: XmlNode | undefined, theme: ThemeFonts): Styles {
  const styles: Styles = { defaults: { run: {}, para: {} }, byId: new Map(), theme };
  const defaults = find(root, 'w:docDefaults');
  const usual = child(child(defaults, 'w:rPrDefault'), 'w:rPr');
  styles.defaults = { run: runProps(usual, theme), para: paraProps(child(child(defaults, 'w:pPrDefault'), 'w:pPr')) };
  const lang = child(usual, 'w:lang')?.attrs;
  styles.language = lang?.['w:val'];
  styles.languageCs = lang?.['w:bidi'];
  for (const node of elements(find(root, 'w:styles'))) {
    const id = node.attrs['w:styleId'];
    if (node.name !== 'w:style' || !id) continue;
    const type = node.attrs['w:type'] ?? 'paragraph';
    const pPr = child(node, 'w:pPr');
    styles.byId.set(id, {
      type, basedOn: val(child(node, 'w:basedOn')), title: type === 'paragraph' && (HEADING.test(val(child(node, 'w:name'))?.trim() ?? '') || outlined(pPr)),
      para: paraProps(pPr), run: runProps(child(node, 'w:rPr'), theme), borders: child(child(node, 'w:tblPr'), 'w:tblBorders'), margins: child(child(node, 'w:tblPr'), 'w:tblCellMar'),
      banded: type === 'table' && all(node, 'w:shd').some((shd) => fillOf(shd) !== undefined),
    });
    if (type === 'paragraph' && /^(?:1|true|on)$/iu.test(node.attrs['w:default'] ?? '')) styles.paragraphDefault = id;
  }
  return styles;
}

/** A style with those it is based on, the nearest last, so that it wins. */
export function styleChain(styles: Styles, id: string | undefined): Style[] {
  const chain: Style[] = [];
  const seen = new Set<string>();
  for (let at = id; at && !seen.has(at) && chain.length < 20; at = styles.byId.get(at)?.basedOn) {
    seen.add(at);
    const style = styles.byId.get(at);
    if (style) chain.unshift(style);
  }
  return chain;
}

// ---- Lists ------------------------------------------------------------------

/** One level of a list: « %1. », « %1) ». `left`: where its words begin, in twips. */
/** `first`: where its marker stands from `left`, in twips: below zero, before it. */
export type Level = { format: string; text: string; start: number; left?: number; first?: number };
export type Lists = Map<string, Map<number, Level>>;

export function readLists(root: XmlNode | undefined): Lists {
  const lists: Lists = new Map();
  const numbering = find(root, 'w:numbering') ?? NOTHING;
  const levelOf = (node: XmlNode): Level => ({
    format: val(child(node, 'w:numFmt')) ?? 'decimal', text: val(child(node, 'w:lvlText')) ?? '', start: amount(val(child(node, 'w:start')) ?? '1', 0) ?? 0, ...((({ left, hanging, firstLine }) => given({ left, first: hanging === undefined ? undefined : (firstLine ?? 0) - hanging }))(paraProps(child(node, 'w:pPr')))),
  });
  const index = (node: XmlNode) => amount(node.attrs['w:ilvl'], 0, 8) ?? 0;
  const abstract = new Map<string, Map<number, Level>>();
  for (const node of elements(numbering)) {
    if (node.name !== 'w:abstractNum') continue;
    abstract.set(node.attrs['w:abstractNumId'], new Map(elements(node).flatMap((level) => (level.name === 'w:lvl' ? [[index(level), levelOf(level)] as const] : []))));
  }
  for (const node of elements(numbering)) {
    if (node.name !== 'w:num') continue;
    const levels = new Map(abstract.get(val(child(node, 'w:abstractNumId')) ?? ''));
    for (const override of elements(node)) {
      if (override.name !== 'w:lvlOverride') continue;
      const own = child(override, 'w:lvl');
      const start = amount(val(child(override, 'w:startOverride')), 0);
      const level = own ? levelOf(own) : levels.get(index(override));
      if (level) levels.set(index(override), start === undefined ? level : { ...level, start });
    }
    lists.set(node.attrs['w:numId'], levels);
  }
  return lists;
}

const ABJAD = Array.from('أبجدهوزحطيكلمنسعفصقرشتثخذضظغ');
const ALPHA = Array.from('أبتثجحخدذرزسشصضطظعغفقكلمنهوي');
const LATIN = Array.from('abcdefghijklmnopqrstuvwxyz');
const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']] as const;

const letters = (value: number, alphabet: readonly string[]) => (value < 1 || value > 780 ? String(value) : alphabet[(value - 1) % alphabet.length].repeat(Math.floor((value - 1) / alphabet.length) + 1));
function roman(value: number) {
  if (value > 3999) return String(value);
  let [rest, text] = [value, ''];
  for (const [size, letter] of ROMAN) while (rest >= size) { text += letter; rest -= size; }
  return text;
}
export function formatNumber(format: string, value: number): string {
  switch (format) {
    case 'lowerLetter': return letters(value, LATIN);
    case 'upperLetter': return letters(value, LATIN).toUpperCase();
    case 'lowerRoman': return roman(value);
    case 'upperRoman': return roman(value).toUpperCase();
    case 'arabicAbjad': return letters(value, ABJAD);
    case 'arabicAlpha': return letters(value, ALPHA);
    case 'decimalZero': return String(value).padStart(2, '0');
    case 'hindiNumbers': case 'arabicIndic': return String(value).replace(/\d/gu, (digit) => String.fromCharCode(0x660 + Number(digit)));
    case 'none': return '';
    default: return String(value);
  }
}
