import { paragraphIndents, type CellParagraphLayout, type Highlight } from '../document/model';

/** Each of Word's highlight colours, as Word draws it. */
export const HIGHLIGHT_CSS: Readonly<Record<Highlight, string>> = {
  yellow: '#ffff00', green: '#00ff00', cyan: '#00ffff', magenta: '#ff00ff', lightGray: '#c0c0c0',
  red: '#ff0000', blue: '#0000ff', darkYellow: '#808000', darkGreen: '#008000', darkCyan: '#008080',
  darkMagenta: '#800080', darkRed: '#800000', darkBlue: '#000080', darkGray: '#808080', black: '#000000',
};
/** A step of the document's own size, as a share of it. */
export const SIZE_SCALE = { small: 0.9, normal: 1, large: 1.12, xlarge: 1.28, xxlarge: 1.44 } as const;
export const LINE_HEIGHT = { compact: 1.2, normal: 1.5, airy: 2 } as const;
/** Word's line is as high as its font asks: about 1.15 times its size, where a page's is its size. */
export const WORD_LINE = 1.15;
/** The height a paragraph's lines are drawn at, as CSS takes it: said exactly, else its step, else none (the document's own). */
export function lineHeightOf({ spacing, lineSpacing }: Pick<CellParagraphLayout, 'spacing' | 'lineSpacing'>): number | string | undefined {
  if (lineSpacing) return 'pt' in lineSpacing ? `${lineSpacing.pt}pt` : Math.round(lineSpacing.lines * WORD_LINE * 10_000) / 10_000;
  return spacing && LINE_HEIGHT[spacing];
}
/** A CSS line height, a share of the words' size, as Word's lines: one of the editor's steps where it is one. */
export function spacingOfHeight(height: number): Pick<CellParagraphLayout, 'spacing' | 'lineSpacing'> {
  const step = (Object.keys(LINE_HEIGHT) as (keyof typeof LINE_HEIGHT)[]).find((name) => Math.abs(LINE_HEIGHT[name] - height) < 0.005);
  if (step) return { spacing: step };
  return { lineSpacing: { lines: Math.min(5, Math.max(0.5, Math.round((height / WORD_LINE) * 100) / 100)) } };
}
/** One indent step, Word's: 1.27 cm. */
export const INDENT_MM = 12.7;
/**
 * A paragraph's indents as CSS draws them, each on its side in the
 * paragraph's direction: the start and end as margins, the first line as
 * the words' indent, or in a list as the marker's place (`--ne-first`),
 * its words beginning where its other lines do. None where none is said.
 */
export function indentCss(layout: Pick<CellParagraphLayout, 'indent' | 'indentStart' | 'indentEnd' | 'firstLine' | 'list'>) {
  const { start, end, firstLine } = paragraphIndents(layout);
  const pt = (value: number) => (value ? `${value}pt` : undefined);
  return {
    marginInlineStart: pt(start), marginInlineEnd: pt(end),
    ...(layout.list ? { '--ne-first': pt(firstLine) } : { textIndent: pt(firstLine) }),
  } as { marginInlineStart?: string; marginInlineEnd?: string; textIndent?: string; '--ne-first'?: string };
}

/** The colour names editors write in HTML. */
const NAMES = {
  red: 'ff0000', maroon: '800000', orange: 'ffa500', yellow: 'ffff00', olive: '808000', lime: '00ff00', green: '008000', aqua: '00ffff', cyan: '00ffff',
  teal: '008080', blue: '0000ff', navy: '000080', fuchsia: 'ff00ff', magenta: 'ff00ff', purple: '800080', silver: 'c0c0c0', lightgrey: 'c0c0c0', lightgray: 'c0c0c0',
  gray: '808080', grey: '808080', white: 'ffffff', black: '000000', windowtext: '000000',
} as const;

/** A colour as a browser gives it back (« rgb(192, 0, 0) », « red »), as six digits. */
export function hexColor(value: string): string | undefined {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/u.exec(value);
  if (!rgb) { const name = value.toLowerCase(); return Object.hasOwn(NAMES, name) ? NAMES[name as keyof typeof NAMES] : undefined; }
  return rgb[4] === '0' ? undefined : rgb.slice(1, 4).map((part) => Math.min(255, Number(part)).toString(16).padStart(2, '0')).join('');
}

/** The colour of pasted words: null for black or nearly, the sheet's own; undefined for one it cannot take, or too pale to read on white. */
export function pastedColor(value: string): string | null | undefined {
  const hex = hexColor(value);
  if (!hex) return undefined;
  const [red, green, blue] = [0, 2, 4].map((at) => parseInt(hex.slice(at, at + 2), 16));
  if (Math.max(red, green, blue) <= 64) return null;
  return red * 0.299 + green * 0.587 + blue * 0.114 > 215 ? undefined : hex;
}

/** The highlight of pasted words, one of Word's; null for none, undefined for any other background. */
export function pastedHighlight(value: string): Highlight | null | undefined {
  if (/^(?:transparent|initial|inherit|unset|none|white|rgb\(255, 255, 255\)|rgba\(.*, 0\))$/iu.test(value)) return null;
  const hex = hexColor(value);
  return (Object.keys(HIGHLIGHT_CSS) as Highlight[]).find((name) => HIGHLIGHT_CSS[name] === `#${hex}`);
}
