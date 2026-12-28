import { strToU8, zlibSync } from 'fflate';
import { crc, drawing, withDrawing, type Drawing, type Kind } from '../document/drawing';
import { paths } from '../document/shapePaths';
import { PICTURE_SIZE } from '../document/picture';
import { placeOf, styleLength, type Sheet } from './drawings';
import { EMU_MM } from './styles';
import { all, child, elements, find, ownText, type XmlNode } from './xml';

/**
 * The shapes Word draws (a line, an arrow, a triangle, a group of them) as
 * pictures, made without a page. One the editor has a tool for stays a drawing
 * it can change; any other is drawn as it is. A shape that holds words, a
 * picture, or an outline of its own is not read here. In CSS pixels.
 */
type Point = readonly [number, number];
type Stroke = { color: string; weight: number; dash?: readonly number[] };
/** What a line ends in, as wide and as long as so many times its weight. */
type Tip = { as: 'filled' | 'open' | 'notched' | 'diamond' | 'oval'; across: number; along: number };
/** `tail`, `head`: the arrow at the end, at the start. */
type Outline = { path: string } | { from: Point; to: Point; head: Tip | null; tail: Tip | null };
export type Shape = {
  /** Its frame before it is turned. */
  x: number; y: number; width: number; height: number;
  /** Turned clockwise, in degrees, after it is mirrored. */
  angle: number; mirrored: boolean;
  outline: Outline; kind?: Kind;
  fill: string | null; opacity: number; stroke: Stroke | null;
};
export type ThemeColors = Readonly<Record<string, string>>;

const PX = 96 / 25.4;
const EMU_PX = 1 / 9525;
/** The most a group is made of, and the most pixels a side of its picture has. */
const MOST = { shapes: 200, side: 1024 } as const;

/** What Word names its shapes, today and by number in its older files, and the editor's drawing of each. */
const KINDS: Readonly<Record<string, Kind>> = {
  rect: 'rect', flowChartProcess: 'rect', roundRect: 'round', flowChartAlternateProcess: 'round', snip1Rect: 'cut', flowChartTerminator: 'pill',
  ellipse: 'oval', flowChartConnector: 'oval', triangle: 'triangle', flowChartExtract: 'triangle', rtTriangle: 'rightTriangle', diamond: 'diamond', flowChartDecision: 'diamond',
  pentagon: 'pentagon', hexagon: 'hexagon', octagon: 'octagon', plus: 'plus', heart: 'heart', moon: 'moon',
  rightArrow: 'right', leftArrow: 'left', upArrow: 'up', downArrow: 'down', leftRightArrow: 'both', chevron: 'chevron',
  flowChartPredefinedProcess: 'process', flowChartInputOutput: 'data', flowChartDocument: 'document',
  star4: 'star4', star5: 'star', star6: 'star6', star8: 'star8', irregularSeal1: 'burst', irregularSeal2: 'burst',
  wedgeRectCallout: 'callout', wedgeRoundRectCallout: 'callout', wedgeEllipseCallout: 'bubble', cloudCallout: 'bubble',
};
const OLD: Readonly<Record<string, string>> = {
  1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5', 13: 'rightArrow',
  15: 'homePlate', 20: 'line', 32: 'straightConnector1', 55: 'chevron', 56: 'pentagon', 58: 'star8', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 66: 'leftArrow',
  67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow', 74: 'heart', 109: 'flowChartProcess', 110: 'flowChartDecision', 111: 'flowChartInputOutput', 112: 'flowChartPredefinedProcess',
  114: 'flowChartDocument', 116: 'flowChartTerminator', 120: 'flowChartConnector', 176: 'flowChartAlternateProcess', 184: 'moon', 187: 'star4',
};
const OLD_NAMES: Readonly<Record<string, string>> = { 'v:rect': 'rect', 'v:roundrect': 'roundRect', 'v:oval': 'ellipse', 'v:line': 'line' };
const LINES = new Set(['line', 'straightConnector1']);
/** The same seen in a mirror; and the same upside down. */
const EVEN = new Set<Kind>(['rect', 'round', 'pill', 'oval', 'triangle', 'diamond', 'pentagon', 'hexagon', 'octagon', 'plus', 'heart', 'up', 'down', 'both', 'process', 'star4', 'star', 'star6', 'star8']);
const LEVEL = new Set<Kind>(['moon', 'right', 'left', 'chevron']);
const DASHES: Readonly<Record<string, readonly number[]>> = {
  dash: [4, 3], sysDash: [3, 1], dot: [1, 3], sysDot: [1, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1],
  '1 1': [1, 1], shortdash: [3, 1], shortdot: [1, 1], shortdashdot: [3, 1, 1, 1], longdash: [8, 3], dashdot: [4, 3, 1, 3], longdashdot: [8, 3, 1, 3],
};
const NAMED: Readonly<Record<string, string>> = {
  black: '000000', white: 'ffffff', red: 'ff0000', green: '008000', lime: '00ff00', blue: '0000ff', yellow: 'ffff00', gray: '808080', silver: 'c0c0c0', maroon: '800000', olive: '808000', navy: '000080', purple: '800080', teal: '008080', aqua: '00ffff', fuchsia: 'ff00ff',
};

// ---- Colours ----------------------------------------------------------------

/** The colours of a file's theme, by the names its shapes use. */
export function themeColors(theme: XmlNode | undefined): ThemeColors {
  const colors = Object.fromEntries(elements(find(theme, 'a:clrScheme')).flatMap((item) => {
    const said = child(item, 'a:srgbClr')?.attrs.val ?? child(item, 'a:sysClr')?.attrs.lastClr;
    return said && /^[a-f0-9]{6}$/iu.test(said) ? [[item.name.slice(2), said.toLowerCase()]] : [];
  }));
  return { ...colors, ...(colors.dk1 ? { tx1: colors.dk1 } : {}), ...(colors.lt1 ? { bg1: colors.lt1 } : {}), ...(colors.dk2 ? { tx2: colors.dk2 } : {}), ...(colors.lt2 ? { bg2: colors.lt2 } : {}) };
}
const USUAL: ThemeColors = { tx1: '000000', dk1: '000000', bg1: 'ffffff', lt1: 'ffffff', tx2: '44546a', dk2: '44546a', bg2: 'e7e6e6', lt2: 'e7e6e6', accent1: '4472c4', accent2: 'ed7d31', accent3: 'a5a5a5', accent4: 'ffc000', accent5: '5b9bd5', accent6: '70ad47' };
const linear = (value: number) => (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
const shown = (value: number) => (value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);
const hexOf = (parts: readonly number[]) => parts.map((part) => Math.round(255 * Math.min(1, Math.max(0, part))).toString(16).padStart(2, '0')).join('');

/** A colour as the file says it, with what it does to it; `own`: the shape's style's, where it asks for that one. */
function colorOf(holder: XmlNode | undefined, theme: ThemeColors, own?: string): { color: string; alpha: number } | null {
  const node = elements(holder).find((item) => ['a:srgbClr', 'a:schemeClr', 'a:sysClr', 'a:prstClr'].includes(item.name));
  if (!node) return null;
  const said = node.name === 'a:sysClr' ? node.attrs.lastClr : node.attrs.val;
  const color = node.name === 'a:schemeClr' ? (said === 'phClr' ? own : theme[said] ?? USUAL[said]) : node.name === 'a:prstClr' ? NAMED[said] : said;
  if (!color || !/^[a-f0-9]{6}$/iu.test(color)) return null;
  let parts = [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
  let alpha = 1;
  for (const { name, attrs } of elements(node)) {
    const by = Number(attrs.val) / 100_000;
    if (!Number.isFinite(by)) continue;
    if (name === 'a:alpha') alpha = by;
    else if (name === 'a:shade') parts = parts.map((part) => shown(linear(part) * by));
    else if (name === 'a:tint') parts = parts.map((part) => shown(linear(part) * by + 1 - by));
    else if (name === 'a:lumMod' || name === 'a:lumOff') {
      // Lighter or darker, its hue as it is: the middle of its brightest and its darkest moves, and the two with it.
      const [high, low] = [Math.max(...parts), Math.min(...parts)];
      const middle = (high + low) / 2;
      const next = Math.min(1, Math.max(0, name === 'a:lumMod' ? middle * by : middle + by));
      const reach = (value: number) => 1 - Math.abs(2 * value - 1);
      const scale = reach(middle) ? reach(next) / reach(middle) : 0;
      parts = parts.map((part) => next + (part - middle) * scale);
    }
  }
  return { color: hexOf(parts), alpha: Math.min(1, Math.max(0, alpha)) };
}
/** What fills a shape: null for nothing; undefined where that is not said, or is no colour. */
function fillOf(holder: XmlNode | undefined, theme: ThemeColors): { color: string; alpha: number } | null | undefined {
  if (child(holder, 'a:noFill')) return null;
  const plain = child(holder, 'a:solidFill') ?? child(find(child(holder, 'a:gradFill'), 'a:gsLst'), 'a:gs') ?? child(child(holder, 'a:pattFill'), 'a:fgClr');
  return plain ? colorOf(plain, theme) ?? undefined : undefined;
}

// ---- What a file says -------------------------------------------------------

const yes = (value: string | undefined) => /^(?:1|true|t|on)$/iu.test(value ?? '');
const no = (value: string | undefined) => /^(?:0|false|f|off)$/iu.test(value ?? '');
const polygon = (...points: number[][]) => `M${points.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
const CALLOUTS: Readonly<Record<string, 'square' | 'round' | 'oval'>> = { wedgeRectCallout: 'square', wedgeRoundRectCallout: 'round', wedgeEllipseCallout: 'oval' };
/** A speech bubble, its tail pointing where Word's does, outside its frame or in. */
function callout(kind: 'square' | 'round' | 'oval', width: number, height: number, tipX: number, tipY: number, least: number): string {
  // One that points inside its own bubble is not seen.
  const [awayX, awayY] = [Math.abs(tipX - 50) / 50, Math.abs(tipY - 50) / 50];
  const pointed = kind === 'oval' ? Math.hypot(awayX, awayY) > 1 : Math.max(awayX, awayY) > 1;
  if (kind === 'oval') {
    // The tail opens eleven degrees each side of where it points.
    const toward = Math.atan2((tipY - 50) * height, (tipX - 50) * width);
    const on = (angle: number) => { const turn = Math.atan2(Math.sin(angle) * width, Math.cos(angle) * height); return [50 + 50 * Math.cos(turn), 50 + 50 * Math.sin(turn)]; };
    const open = (11 * Math.PI) / 180;
    return pointed ? polygon([tipX, tipY], ...Array.from({ length: 73 }, (_, step) => on(toward + open + ((2 * Math.PI - 2 * open) * step) / 72))) : polygon(...Array.from({ length: 72 }, (_, step) => on((Math.PI * step) / 36)));
  }
  const [dx, dy] = [((tipX - 50) * width) / 100, ((tipY - 50) * height) / 100];
  const level = Math.abs(dy) * width <= Math.abs(dx) * height;
  const side = !pointed ? '' : level ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
  const [near, far] = (level ? dy : dx) > 0 ? [700 / 12, 1000 / 12] : [200 / 12, 500 / 12];
  const tail = [tipX, tipY];
  const [bendX, bendY] = kind === 'round' ? [(16.667 * least) / width, (16.667 * least) / height] : [0, 0];
  // From the level side to the upright one.
  const corner = (x: number, y: number, inX: number, inY: number) => (kind === 'round'
    ? Array.from({ length: 9 }, (_, step) => { const turn = (step * Math.PI) / 16; return [x + inX * bendX * (1 - Math.sin(turn)), y + inY * bendY * (1 - Math.cos(turn))]; })
    : [[x, y]]);
  return polygon(
    ...corner(0, 0, 1, 1).reverse(), ...(side === 'top' ? [[near, 0], tail, [far, 0]] : []),
    ...corner(100, 0, -1, 1), ...(side === 'right' ? [[100, near], tail, [100, far]] : []),
    ...corner(100, 100, -1, -1).reverse(), ...(side === 'bottom' ? [[far, 100], tail, [near, 100]] : []),
    ...corner(0, 100, 1, -1), ...(side === 'left' ? [[0, far], tail, [0, near]] : []),
  );
}
/** An outline the editor has no tool for, or whose own handle was moved. */
function ownPath(preset: string, width: number, height: number, adjust: ReadonlyMap<string, number>): string | null {
  const least = Math.min(width, height);
  const across = (name: string, usual: number) => (Math.max(0, adjust.get(name) ?? usual) / 100_000) * least * (100 / width);
  if (preset === 'parallelogram') { const by = Math.min(100, across('adj', 25_000)); return polygon([by, 0], [100, 0], [100 - by, 100], [0, 100]); }
  if (preset === 'trapezoid') { const by = Math.min(50, across('adj', 25_000)); return polygon([by, 0], [100 - by, 0], [100, 100], [0, 100]); }
  if (preset === 'homePlate') { const by = Math.min(100, across('adj', 50_000)); return polygon([0, 0], [100 - by, 0], [100, 50], [100 - by, 100], [0, 100]); }
  if (Object.hasOwn(CALLOUTS, preset)) return callout(CALLOUTS[preset], width, height, 50 + (adjust.get('adj1') ?? -20_833) / 1000, 50 + (adjust.get('adj2') ?? 62_500) / 1000, least);
  const apex = adjust.get('adj');
  if (preset === 'triangle' && apex !== undefined && Math.abs(apex - 50_000) > 500) return polygon([Math.min(100, Math.max(0, apex / 1000)), 0], [100, 100], [0, 100]);
  return null;
}

const TIPS: Readonly<Record<string, Tip['as']>> = { triangle: 'filled', block: 'filled', arrow: 'open', open: 'open', stealth: 'notched', classic: 'notched', diamond: 'diamond', oval: 'oval' };
const TIMES: Readonly<Record<string, number>> = { sm: 2, narrow: 2, short: 2, lg: 5, wide: 5, long: 5 };
const tipOf = (type?: string, wide?: string, long?: string): Tip | null => {
  const as = TIPS[(type ?? '').toLowerCase()];
  return as ? { as, across: TIMES[wide ?? ''] ?? 3, along: TIMES[long ?? ''] ?? 3 } : null;
};

type Said = Pick<Shape, 'x' | 'y' | 'width' | 'height' | 'fill' | 'opacity' | 'stroke'> & { preset: string; turn: number; flipX: boolean; flipY: boolean; head: Tip | null; tail: Tip | null; adjust?: ReadonlyMap<string, number> };
function shapeOf({ preset, turn, flipX, flipY, head, tail, adjust = new Map(), ...said }: Said): Shape | null {
  const { x, y, width, height, stroke } = said;
  if (LINES.has(preset)) {
    if (!stroke || Math.hypot(width, height) < 10) return null;
    const [left, right] = flipX ? [x + width, x] : [x, x + width];
    const [top, bottom] = flipY ? [y + height, y] : [y, y + height];
    return { ...said, angle: turn, mirrored: false, fill: null, outline: { from: [left, top], to: [right, bottom], head, tail } };
  }
  const own = ownPath(preset, width, height, adjust);
  const kind = own ? undefined : Object.hasOwn(KINDS, preset) ? KINDS[preset] : undefined;
  if ((!own && !kind) || width < 2 || height < 2 || (!stroke && said.fill === null)) return null;
  // Upside down is mirrored and turned half round.
  let mirrored = flipX !== flipY;
  let angle = turn + (flipY ? 180 : 0);
  if (mirrored && kind && EVEN.has(kind)) mirrored = false;
  else if (mirrored && kind && LEVEL.has(kind)) { mirrored = false; angle += 180; }
  return { ...said, angle: ((angle % 360) + 360) % 360, mirrored, outline: { path: own ?? paths[kind!] }, ...(kind ? { kind } : {}) };
}

/** From a place in a group to one on the page. */
type Frame = { x: number; y: number; across: number; down: number };
const PAGE: Frame = { x: 0, y: 0, across: 1, down: 1 };
const inFrame = ({ x, y, across, down }: Frame, box: { x: number; y: number; width: number; height: number }) => ({ x: x + box.x * across, y: y + box.y * down, width: box.width * across, height: box.height * down });

function newer(node: XmlNode, frame: Frame, theme: ThemeColors, extent?: { width: number; height: number }): Shape | null {
  const props = child(node, 'wps:spPr');
  const preset = child(props, 'a:prstGeom');
  const xfrm = child(props, 'a:xfrm');
  const size = child(xfrm, 'a:ext');
  const off = child(xfrm, 'a:off');
  if (!preset?.attrs.prst || find(node, 'w:txbxContent') || find(node, 'a:blip')) return null;
  const box = extent ? { x: 0, y: 0, width: size ? Number(size.attrs.cx) * EMU_PX : extent.width, height: size ? Number(size.attrs.cy) * EMU_PX : extent.height }
    : inFrame(frame, { x: Number(off?.attrs.x) || 0, y: Number(off?.attrs.y) || 0, width: Number(size?.attrs.cx) || 0, height: Number(size?.attrs.cy) || 0 });
  const style = child(node, 'wps:style');
  const line = child(props, 'a:ln');
  const lined = child(style, 'a:lnRef');
  const filled = child(style, 'a:fillRef');
  const usual = Number(lined?.attrs.idx) > 0 ? colorOf(lined, theme) : null;
  const said = fillOf(line, theme);
  const color = said === undefined ? usual?.color ?? (child(line, 'a:solidFill') ? '000000' : null) : said?.color ?? null;
  const weight = Number(line?.attrs.w ?? [0, 6350, 12_700, 19_050][Number(lined?.attrs.idx) || 0] ?? 9525) * EMU_PX;
  const own = fillOf(props, theme);
  const fill = own === undefined ? (Number(filled?.attrs.idx) > 0 ? colorOf(filled, theme) : null) : own;
  const dash = child(line, 'a:prstDash')?.attrs.val;
  const end = (name: string) => { const said = child(line, name)?.attrs; return tipOf(said?.type, said?.w, said?.len); };
  const adjust = new Map(all(preset, 'a:gd').flatMap(({ attrs }): [string, number][] => { const value = Number(/^val (-?\d+)$/u.exec(attrs.fmla ?? '')?.[1]); return Number.isFinite(value) ? [[attrs.name, value]] : []; }));
  return shapeOf({
    ...box, preset: preset.attrs.prst, adjust, turn: (Number(xfrm?.attrs.rot) || 0) / 60_000, flipX: yes(xfrm?.attrs.flipH), flipY: yes(xfrm?.attrs.flipV), head: end('a:headEnd'), tail: end('a:tailEnd'),
    fill: fill?.color ?? null, opacity: fill?.alpha ?? 1, stroke: color ? { color, weight: Math.max(0.5, weight), ...(dash && Object.hasOwn(DASHES, dash) ? { dash: DASHES[dash] } : {}) } : null,
  });
}

const oldColor = (value: string | undefined, usual: string) => {
  const said = (value ?? '').trim().split(/\s/u)[0].toLowerCase();
  if (!said) return usual;
  if (Object.hasOwn(NAMED, said)) return NAMED[said];
  const short = /^#([a-f0-9])([a-f0-9])([a-f0-9])$/u.exec(said);
  return short ? short.slice(1).map((digit) => digit + digit).join('') : /^#[a-f0-9]{6}$/u.test(said) ? said.slice(1) : usual;
};
function older(node: XmlNode, frame: Frame, inside: boolean): Shape | null {
  const { name, attrs } = node;
  if (find(node, 'w:txbxContent') || find(node, 'v:imagedata') || find(node, 'v:textpath')) return null;
  const preset = OLD_NAMES[name] ?? OLD[/_t(\d+)$/u.exec(attrs.type ?? '')?.[1] ?? attrs['o:spt'] ?? ''];
  if (!preset) return null;
  const style = attrs.style ?? '';
  const flips = /(?:^|;)\s*flip\s*:\s*([xy ]+)/iu.exec(style)?.[1].toLowerCase() ?? '';
  let [flipX, flipY] = [flips.includes('x'), flips.includes('y')];
  let box: { x: number; y: number; width: number; height: number };
  if (name === 'v:line') {
    const ends = [attrs.from, attrs.to].map((point) => (point ?? '0,0').split(',').map((part) => (inside ? Number(part) || 0 : (styleLength(`at:${part.trim()}`, 'at') ?? 0) * PX)));
    const [[x1 = 0, y1 = 0], [x2 = 0, y2 = 0]] = ends;
    flipX = flipX !== x2 < x1;
    flipY = flipY !== y2 < y1;
    box = { x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
    if (inside) box = inFrame(frame, box);
  } else {
    const plain = (key: string) => Number(new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*(-?[\\d.]+)`, 'iu').exec(style)?.[1] ?? 0);
    const length = (key: string) => (styleLength(style, key) ?? 0) * PX;
    box = inside ? inFrame(frame, { x: plain('left'), y: plain('top'), width: plain('width'), height: plain('height') }) : { x: 0, y: 0, width: length('width'), height: length('height') };
  }
  const line = child(node, 'v:stroke');
  const filling = child(node, 'v:fill');
  const weight = (styleLength(`w:${attrs.strokeweight ?? '0.75pt'}`, 'w') ?? 0.26) * PX;
  const dash = line?.attrs.dashstyle?.toLowerCase();
  const fill = no(attrs.filled) || LINES.has(preset) || no(filling?.attrs.on) ? null : oldColor(attrs.fillcolor, 'ffffff');
  const opacity = Number(filling?.attrs.opacity?.replace(/f$/u, '')) / (filling?.attrs.opacity?.endsWith('f') ? 65_536 : 1);
  const end = (key: string) => tipOf(line?.attrs[key], line?.attrs[`${key}width`], line?.attrs[`${key}length`]);
  // Its handles are counted from the frame's corner, in parts of 21600.
  const [tipX, tipY] = Object.hasOwn(CALLOUTS, preset) ? (attrs.adj ?? '').split(',').map((part) => (part.trim() ? Number(part) : NaN)) : [];
  const adjust = new Map([['adj1', tipX], ['adj2', tipY]].flatMap(([key, value]): [string, number][] => (Number.isFinite(value) ? [[key as string, ((value as number) / 21_600 - 0.5) * 100_000]] : [])));
  return shapeOf({
    ...box, preset, adjust, turn: Number(/(?:^|;)\s*rotation\s*:\s*(-?[\d.]+)(?!\d*fd)/iu.exec(style)?.[1] ?? 0) || 0, flipX, flipY, head: end('startarrow'), tail: end('endarrow'),
    fill, opacity: Number.isFinite(opacity) ? opacity : 1, stroke: no(attrs.stroked) || no(line?.attrs.on) ? null : { color: oldColor(attrs.strokecolor, '000000'), weight: Math.max(0.5, weight), ...(dash && Object.hasOwn(DASHES, dash) ? { dash: DASHES[dash] } : {}) },
  });
}

const OLD_SHAPES = new Set(['v:shape', 'v:rect', 'v:roundrect', 'v:oval', 'v:line']);
const DRAWN = new Set([...OLD_SHAPES, 'v:polyline', 'v:arc', 'v:curve', 'wps:wsp', 'pic:pic', 'wpg:graphicFrame', 'c:chart', 'w:contentPart']);
/** Every shape of a drawing, in its place; null when one of them cannot be drawn: a figure is never shown with a part missing. */
function shapesIn(node: XmlNode, theme: ThemeColors): Shape[] | null {
  const shapes: Shape[] = [];
  let whole = true;
  const extent = find(node, 'wp:extent');
  const size = extent && { width: Number(extent.attrs.cx) * EMU_PX, height: Number(extent.attrs.cy) * EMU_PX };
  const pair = (value: string | undefined) => (value ?? '').split(',').map((part) => Number(part) || 0);
  const walk = (holder: XmlNode, frame: Frame, inside: boolean) => {
    for (const item of elements(holder)) {
      if (!whole) return;
      if (item.name === 'mc:Fallback' || item.name === 'v:shapetype') continue;
      if (item.name === 'wpg:wgp' || item.name === 'wpg:grpSp' || item.name === 'wpc:wpc') {
        const xfrm = child(child(item, 'wpg:grpSpPr'), 'a:xfrm');
        if (Number(xfrm?.attrs.rot) || yes(xfrm?.attrs.flipH) || yes(xfrm?.attrs.flipV)) { whole = false; return; }
        const at = (name: string, ...keys: string[]) => keys.map((key) => Number(child(xfrm, name)?.attrs[key]) || 0);
        const [[x, y], [width, height], [left, top], [wide, tall]] = [at('a:off', 'x', 'y'), at('a:ext', 'cx', 'cy'), at('a:chOff', 'x', 'y'), at('a:chExt', 'cx', 'cy')];
        // The outer group fills the drawing's own frame.
        const outer = inside ? inFrame(frame, { x, y, width, height }) : { x: 0, y: 0, width: size?.width ?? 0, height: size?.height ?? 0 };
        const [across, down] = item.name === 'wpc:wpc' || !wide || !tall ? [EMU_PX, EMU_PX] : [outer.width / wide, outer.height / tall];
        walk(item, { x: outer.x - left * across, y: outer.y - top * down, across, down }, true);
      } else if (item.name === 'v:group') {
        const style = item.attrs.style ?? '';
        if (/(?:^|;)\s*(?:rotation|flip)\s*:/iu.test(style)) { whole = false; return; }
        const plain = (key: string) => Number(new RegExp(`(?:^|;)\\s*${key}\\s*:\\s*(-?[\\d.]+)`, 'iu').exec(style)?.[1] ?? 0);
        const outer = inside ? inFrame(frame, { x: plain('left'), y: plain('top'), width: plain('width'), height: plain('height') })
          : { x: 0, y: 0, width: (styleLength(style, 'width') ?? 0) * PX, height: (styleLength(style, 'height') ?? 0) * PX };
        const [[wide = 1000, tall = 1000], [left = 0, top = 0]] = [pair(item.attrs.coordsize ?? '1000,1000'), pair(item.attrs.coordorigin)];
        const [across, down] = [outer.width / (wide || 1000), outer.height / (tall || 1000)];
        walk(item, { x: outer.x - left * across, y: outer.y - top * down, across, down }, true);
      } else if (DRAWN.has(item.name)) {
        const shape = item.name === 'wps:wsp' ? newer(item, frame, theme, inside ? undefined : size) : OLD_SHAPES.has(item.name) ? older(item, frame, inside) : null;
        if (!shape || shapes.length >= MOST.shapes) { whole = false; return; }
        shapes.push(shape);
      } else walk(item, frame, inside);
    }
  };
  walk(node, PAGE, false);
  return whole && shapes.length ? shapes : null;
}

// ---- Drawn ------------------------------------------------------------------

/** Points one after the other; `solid`: filled in the line's own colour. */
type Part = { points: Point[]; closed: boolean; solid?: true };
/** An outline as straight lines, closed or not; in the units it is written in. */
function flatten(path: string): Part[] {
  const parts: Part[] = [];
  const tokens = path.match(/[A-Z]|-?[\d.]+/gu) ?? [];
  let at: Point = [0, 0];
  let command = 'M';
  let index = 0;
  const number = () => Number(tokens[index++]);
  const add = (point: Point) => { parts[parts.length - 1].points.push(point); at = point; };
  while (index < tokens.length) {
    if (/[A-Z]/u.test(tokens[index])) command = tokens[index++];
    if (command === 'Z') { if (parts.length) parts[parts.length - 1].closed = true; continue; }
    if (command === 'M') { parts.push({ points: [], closed: false }); add([number(), number()]); command = 'L'; } else if (command === 'L') add([number(), number()]);
    else if (command === 'H') add([number(), at[1]]);
    else if (command === 'V') add([at[0], number()]);
    else if (command === 'Q' || command === 'C') {
      const from = at;
      const points = Array.from({ length: command === 'Q' ? 2 : 3 }, (): Point => [number(), number()]);
      const [one, two, three] = points.length === 3 ? points : [[from[0] + (points[0][0] - from[0]) / 1.5, from[1] + (points[0][1] - from[1]) / 1.5], [points[1][0] + (points[0][0] - points[1][0]) / 1.5, points[1][1] + (points[0][1] - points[1][1]) / 1.5], points[1]];
      for (let step = 1; step <= 24; step++) {
        const t = step / 24;
        const u = 1 - t;
        const bend = (axis: 0 | 1) => u ** 3 * from[axis] + 3 * u * u * t * one[axis] + 3 * u * t * t * two[axis] + t ** 3 * three[axis];
        add([bend(0), bend(1)]);
      }
    } else {
      // Half round, from here to there: the only arcs the outlines have.
      const [across, down] = [number(), number()];
      index += 2;
      const clockwise = number() === 1;
      const to: Point = [number(), number()];
      const middle: Point = [(at[0] + to[0]) / 2, (at[1] + to[1]) / 2];
      const start = Math.atan2((at[1] - middle[1]) / down, (at[0] - middle[0]) / across);
      for (let step = 1; step <= 48; step++) { const turn = start + ((clockwise ? 1 : -1) * Math.PI * step) / 48; add([middle[0] + across * Math.cos(turn), middle[1] + down * Math.sin(turn)]); }
    }
  }
  return parts;
}

/** What the editor's own drawing leaves around an outline, for the two to be one: its paths go from 2 to 98, half a line in from its edge. */
const PADDED = 0.96;
/** A shape's lines on the page, and the drawing the editor can change, with the frame it has there. */
function lined({ x, y, width, height, angle, mirrored, outline, kind, fill, opacity, stroke }: Shape) {
  const turn = (angle * Math.PI) / 180;
  const [middleX, middleY] = [x + width / 2, y + height / 2];
  const weight = stroke?.weight ?? 0;
  const place = ([px, py]: Point): Point => {
    const [across, down] = [(px - middleX) * (mirrored ? -1 : 1), py - middleY];
    return [middleX + across * Math.cos(turn) - down * Math.sin(turn), middleY + across * Math.sin(turn) + down * Math.cos(turn)];
  };
  if ('from' in outline) {
    const [from, to] = [place(outline.from), place(outline.to)];
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const [ux, uy] = [(to[0] - from[0]) / length, (to[1] - from[1]) / length];
    const { head, tail } = outline;
    // No smaller on a thin line than on one of two points; and never longer than the line.
    const unit = Math.min(Math.max(weight, 8 / 3), length / (((head?.along ?? 0) + (tail?.along ?? 0)) || 1));
    const tip = (end: Point, back: 1 | -1, { as, across, along }: Tip): { at: Point; part: Part } => {
      const on = (behind: number, beside: number): Point => [end[0] - back * behind * unit * ux - beside * unit * uy, end[1] - back * behind * unit * uy + beside * unit * ux];
      const wide = across / 2;
      if (as === 'open') return { at: end, part: { closed: false, points: [on(along, wide), end, on(along, -wide)] } };
      if (as === 'oval') return { at: on(0, 0), part: { closed: true, solid: true, points: Array.from({ length: 24 }, (_, step) => on((along / 2) * Math.cos((step * Math.PI) / 12), wide * Math.sin((step * Math.PI) / 12))) } };
      if (as === 'diamond') return { at: end, part: { closed: true, solid: true, points: [on(-along / 2, 0), on(0, wide), on(along / 2, 0), on(0, -wide)] } };
      // The line stops inside its arrow, for the point to stay one.
      return as === 'notched' ? { at: on(along * 0.6, 0), part: { closed: true, solid: true, points: [end, on(along, wide), on(along * 0.6, 0), on(along, -wide)] } }
        : { at: on(along * 0.9, 0), part: { closed: true, solid: true, points: [end, on(along, wide), on(along, -wide)] } };
    };
    const [last, first] = [tail && tip(to, 1, tail), head && tip(from, -1, head)];
    const parts: Part[] = [{ points: [first?.at ?? from, last?.at ?? to], closed: false }, ...(last ? [last.part] : []), ...(first ? [first.part] : [])];
    const pad = Math.max(Math.round(weight), 2);
    // An arrow at its start alone is one drawn the other way.
    const way = Math.round((Math.atan2(uy, ux) * 180) / Math.PI) + (head && !tail ? 180 : 0);
    return { parts, drawn: { kind: head && tail ? 'doubleArrow' as const : head || tail ? 'arrow' as const : 'line' as const, width: Math.round(length) + pad, height: head || tail ? Math.max(24, 2 * (6 + Math.round(weight)) + pad) : 12, angle: head !== tail ? (way + 360) % 360 : (way + 360) % 180 } };
  }
  const parts = flatten(outline.path);
  // An outline of the editor's fills its frame but for a hair on each side, which Word's does not have.
  const [low, span] = kind ? [2, 96] : [0, 100];
  const onto = (value: number, start: number, size: number) => start + ((value - low) / span) * size;
  return {
    parts: parts.map(({ points, closed }) => ({ closed, points: points.map(([px, py]) => place([onto(px, x, width), onto(py, y, height)])) })),
    drawn: kind ? { kind, width: Math.round(width / PADDED + Math.max(Math.round(weight), 2)), height: Math.round(height / PADDED + Math.max(Math.round(weight), 2)), angle: Math.round(angle) % 360 } : null,
    fill, opacity,
  };
}

function dashed(points: readonly Point[], pattern: readonly number[]): Point[][] {
  const parts: Point[][] = [];
  let [index, left] = [0, pattern[0]];
  let part: Point[] = [points[0]];
  for (let at = 1; at < points.length; at++) {
    let from = points[at - 1];
    const to = points[at];
    for (let length = Math.hypot(to[0] - from[0], to[1] - from[1]); length > 0;) {
      const step = Math.min(left, length);
      from = [from[0] + ((to[0] - from[0]) * step) / length, from[1] + ((to[1] - from[1]) * step) / length];
      length -= step;
      left -= step;
      if (index % 2 === 0) part.push(from);
      if (left > 0) continue;
      if (index % 2 === 0) parts.push(part);
      index = (index + 1) % pattern.length;
      left = pattern[index];
      part = [from];
    }
  }
  if (index % 2 === 0 && part.length > 1) parts.push(part);
  return parts;
}

function chunk(name: string, data: Uint8Array) {
  const bytes = new Uint8Array(data.length + 12);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, data.length);
  bytes.set(strToU8(name), 4);
  bytes.set(data, 8);
  view.setUint32(data.length + 8, crc(bytes.subarray(4, -4)));
  return bytes;
}

/** Shapes as one picture, with where it stands from their frame's corner; in CSS pixels. */
/** `narrow`: the least width its picture has, clear beside the shape; `from`, `to`: where the writing starts and ends, which that room does not pass. */
export function drawShapes(shapes: readonly Shape[], { narrow = 6, from = -Infinity, to = Infinity }: { narrow?: number; from?: number; to?: number } = {}) {
  const all = shapes.map((shape) => ({ shape, ...lined(shape) }));
  // A line's picture is close around it; a drawing the editor can change keeps the frame it has there.
  const alone = all.length === 1 ? all[0] : undefined;
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { shape: { stroke }, parts } of all) for (const { points } of parts) for (const [x, y] of points) {
    const half = (stroke?.weight ?? 0) / 2;
    [left, top, right, bottom] = [Math.min(left, x - half), Math.min(top, y - half), Math.max(right, x + half), Math.max(bottom, y + half)];
  }
  if (alone?.drawn && alone.shape.kind) {
    const turn = (alone.shape.angle * Math.PI) / 180;
    const [cos, sin] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
    const pad = Math.max(alone.shape.stroke?.weight ?? 0, 2);
    const [wide, tall] = [alone.shape.width / PADDED + pad, alone.shape.height / PADDED + pad];
    const [x, y] = [alone.shape.x + alone.shape.width / 2, alone.shape.y + alone.shape.height / 2];
    const [across, down] = [(wide * cos + tall * sin) / 2, (wide * sin + tall * cos) / 2];
    [left, top, right, bottom] = [x - across, y - down, x + across, y + down];
  }
  // A picture is never twenty times as long as it is wide: room is left around a thin line, which is not made thicker.
  const width = Math.max(right - left, (bottom - top) / 20, narrow, 6);
  const height = Math.max(bottom - top, width / 20, 6);
  const start = Math.max(Math.min(left, from), Math.min((left + right - width) / 2, Math.max(right, to) - width));
  [left, top] = [start, (top + bottom - height) / 2];

  const scale = Math.min(3, MOST.side / Math.max(width, height));
  const [columns, rows] = [Math.max(1, Math.ceil(width * scale)), Math.max(1, Math.ceil(height * scale))];
  const pixels = new Float32Array(columns * rows * 4);
  const lay = (cover: Float32Array, color: string, opacity: number) => {
    const [red, green, blue] = [0, 2, 4].map((at) => parseInt(color.slice(at, at + 2), 16) / 255);
    for (let index = 0; index < cover.length; index++) {
      const alpha = Math.min(1, cover[index]) * opacity;
      if (alpha <= 0) continue;
      const at = index * 4;
      const under = pixels[at + 3] * (1 - alpha);
      pixels[at] = red * alpha + pixels[at] * under / (pixels[at + 3] || 1);
      pixels[at + 1] = green * alpha + pixels[at + 1] * under / (pixels[at + 3] || 1);
      pixels[at + 2] = blue * alpha + pixels[at + 2] * under / (pixels[at + 3] || 1);
      pixels[at + 3] = alpha + under;
    }
  };
  for (const { shape: { stroke, outline }, parts, fill, opacity } of all) {
    const on = parts.map(({ points, ...part }): Part => ({ ...part, points: points.map(([x, y]): Point => [(x - left) * scale, (y - top) * scale]) }));
    const flood = (areas: readonly Part[], color: string, opacity: number) => {
      const cover = new Float32Array(columns * rows);
      const edges = areas.flatMap(({ points }) => points.map((point, index) => [point, points[(index + 1) % points.length]] as const));
      for (let line = 0; line < rows * 4; line++) {
        const y = (line + 0.5) / 4;
        const crossed = edges.flatMap(([[x1, y1], [x2, y2]]) => ((y1 <= y) === (y2 <= y) ? [] : [{ x: x1 + ((y - y1) * (x2 - x1)) / (y2 - y1), way: y2 > y1 ? 1 : -1 }])).sort((a, b) => a.x - b.x);
        let way = 0;
        crossed.forEach(({ x, way: by }, index) => {
          way += by;
          const next = crossed[index + 1]?.x;
          if (!way || next === undefined) return;
          for (let column = Math.max(0, Math.floor(x)); column < Math.min(columns, next); column++) cover[(line >> 2) * columns + column] += Math.max(0, Math.min(next, column + 1) - Math.max(x, column)) / 4;
        });
      }
      lay(cover, color, opacity);
    };
    if (fill && 'path' in outline) flood(on.filter(({ closed }) => closed), fill, opacity ?? 1);
    if (!stroke) continue;
    const cover = new Float32Array(columns * rows);
    const half = Math.max(0.5, (stroke.weight * scale) / 2);
    const { dash } = stroke;
    for (const { points, closed, solid } of on) {
      if (solid) { flood([{ points, closed }], stroke.color, 1); continue; }
      const round = closed ? [...points, points[0]] : points;
      for (const run of dash && (closed || points.length === 2) ? dashed(round, dash.map((part) => Math.max(1, part * stroke.weight * scale))) : [round]) for (let index = 1; index < run.length; index++) {
        const [[x1, y1], [x2, y2]] = [run[index - 1], run[index]];
        const [dx, dy] = [x2 - x1, y2 - y1];
        const long = dx * dx + dy * dy;
        for (let row = Math.max(0, Math.floor(Math.min(y1, y2) - half - 1)); row < Math.min(rows, Math.max(y1, y2) + half + 1); row++) {
          for (let column = Math.max(0, Math.floor(Math.min(x1, x2) - half - 1)); column < Math.min(columns, Math.max(x1, x2) + half + 1); column++) {
            const [px, py] = [column + 0.5 - x1, row + 0.5 - y1];
            // A line ends where it ends; two that meet, or go round, are joined.
            const along = long ? (px * dx + py * dy) / long : 0;
            const ends = (Boolean(dash) && run !== round) || run.length === 2;
            if (ends && (along < 0 || along > 1)) continue;
            const near = Math.max(0, Math.min(1, along));
            const alpha = half + 0.5 - Math.hypot(px - near * dx, py - near * dy);
            const at = row * columns + column;
            if (alpha > cover[at]) cover[at] = Math.min(1, alpha);
          }
        }
      }
    }
    lay(cover, stroke.color, 1);
  }

  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, columns);
  view.setUint32(4, rows);
  head.set([8, 6], 8);
  const data = new Uint8Array((columns * 4 + 1) * rows);
  for (let row = 0; row < rows; row++) for (let column = 0; column < columns; column++) {
    const from = (row * columns + column) * 4;
    const to = row * (columns * 4 + 1) + 1 + column * 4;
    const alpha = pixels[from + 3];
    if (!alpha) continue;
    for (let part = 0; part < 3; part++) data[to + part] = Math.round((255 * pixels[from + part]) / alpha);
    data[to + 3] = Math.round(255 * alpha);
  }
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlibSync(data)), chunk('IEND', new Uint8Array())];
  let bytes = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let at = 0;
  for (const part of parts) { bytes.set(part, at); at += part.length; }
  const editable = alone?.drawn && !alone.shape.mirrored && !alone.shape.stroke?.dash ? asDrawing(alone.shape, alone.drawn) : null;
  if (editable) bytes = withDrawing(bytes, editable);
  return { bytes, left, top, width, height };
}

/** The drawing as the editor keeps it; null when it is past what one can be. */
function asDrawing({ fill, opacity, stroke }: Shape, { kind, width, height, angle }: Pick<Drawing, 'kind' | 'width' | 'height' | 'angle'>): Drawing | null {
  const weight = stroke ? Math.max(1, Math.round(stroke.weight)) : 0;
  if ([width, height].some((side) => side < 12 || side > 1200) || weight > 12) return null;
  return { ...drawing(kind), width, height, angle, weight, fill: `#${fill ?? 'ffffff'}`, opacity: fill ? Math.round(opacity * 100) : 0, stroke: `#${stroke?.color ?? '000000'}` };
}

// ---- Where it stands --------------------------------------------------------

/** A drawing of Word's as a picture, in millimetres. `x`, `y`: from the writing's side and from its paragraph's top, null where the file says neither. */
export type ShapePicture = { bytes: () => Uint8Array; width: number; height: number; x: number | null; y: number | null; floating: boolean; /** It takes no room there: over the words, or behind them. */ over?: 'front' | 'behind' };

const sized = ({ bytes, left, top, width, height }: ReturnType<typeof drawShapes>) => ({ bytes: () => bytes, left: left / PX, top: top / PX, width: width / PX, height: height / PX });
export function shapePicture(node: XmlNode, sheet: Sheet, theme: ThemeColors = {}): ShapePicture | null {
  const shapes = shapesIn(node, theme);
  if (!shapes) return null;
  const narrow = (sheet.width * PX * PICTURE_SIZE.least) / 100;
  const anchor = find(node, 'wp:anchor');
  if (anchor) {
    const extent = child(anchor, 'wp:extent');
    const wide = Number(extent?.attrs.cx) * EMU_MM;
    const place = placeOf(anchor, wide || 1, null, sheet);
    const { left, top, ...size } = sized(drawShapes(shapes, place ? { narrow, from: -place.x * PX, to: (sheet.width - place.x) * PX } : { narrow }));
    const down = child(anchor, 'wp:positionV');
    // Only from its own paragraph does it say which words it is over.
    const tied = /^(?:paragraph|line)$/u.test(down?.attrs.relativeFrom ?? '') && Boolean(ownText(child(down, 'wp:posOffset')).trim());
    return { ...size, floating: true, x: place ? place.x + left : null, y: place && tied ? place.y + top : null, ...(place && tied && child(anchor, 'wp:wrapNone') ? { over: yes(anchor.attrs.behindDoc) ? 'behind' as const : 'front' as const } : {}) };
  }
  const flowing = () => { const { left: _left, top: _top, ...size } = sized(drawShapes(shapes, { narrow })); return size; };
  if (find(node, 'wp:inline')) return { ...flowing(), floating: false, x: null, y: null };
  const outer = [...OLD_SHAPES, 'v:group'].flatMap((name) => all(node, name)).find((item) => /position\s*:\s*absolute/iu.test(item.attrs.style ?? ''));
  if (!outer) return { ...flowing(), floating: false, x: null, y: null };
  const style = outer.attrs.style ?? '';
  const from = (way: string) => new RegExp(`mso-position-${way}-relative\\s*:\\s*([\\w-]+)`, 'iu').exec(style)?.[1] ?? 'text';
  const tied = /^(?:text|line)$/iu.test(from('vertical')) && !/mso-position-(?:horizontal|vertical)\s*:/iu.test(style);
  const x = (styleLength(style, 'margin-left') ?? 0) - (from('horizontal') === 'page' ? sheet.left : 0);
  const { left, top, ...size } = sized(drawShapes(shapes, { narrow, from: -x * PX, to: (sheet.width - x) * PX }));
  const wrap = find(node, 'w10:wrap');
  const behind = /z-index\s*:\s*-/iu.test(style);
  return { ...size, floating: true, x: x + left, y: tied ? (styleLength(style, 'margin-top') ?? 0) + top : null, ...(tied && (!wrap || wrap.attrs.type === 'none' || !wrap.attrs.type) ? { over: behind ? 'behind' as const : 'front' as const } : {}) };
}
