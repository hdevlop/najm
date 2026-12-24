import { visualRows, type PlacedBox } from './layout';
import { EMU_MM, POINT_MM } from './styles';
import { all, child, elements, find, ownText, type XmlNode } from './xml';

/**
 * Where the pictures and the text boxes of a Word file stand: in the line of
 * words, beside them, or anywhere on the page. Lengths in millimetres.
 */
export type Side = 'left' | 'center' | 'right';
/** The sheet a drawing is placed on: its writing's width, its own, and its left margin. */
export type Sheet = { width: number; page: number; left: number };

/** The side a floating picture stands at when Word runs the words beside it; none for one over, under or between them. */
export function besideOf(anchor: XmlNode, width: number, sheet: Sheet): 'left' | 'right' | undefined {
  const wrap = ['wp:wrapSquare', 'wp:wrapTight', 'wp:wrapThrough'].map((name) => child(anchor, name)).find(Boolean);
  if (!wrap) return undefined;
  if (wrap.attrs.wrapText === 'right') return 'left';
  if (wrap.attrs.wrapText === 'left') return 'right';
  const place = child(anchor, 'wp:positionH');
  const align = ownText(child(place, 'wp:align')).trim();
  if (align) return align === 'left' || align === 'inside' ? 'left' : align === 'right' || align === 'outside' ? 'right' : undefined;
  // From the page's edge, or from its margin: the half its middle falls in.
  const middle = (Number(ownText(child(place, 'wp:posOffset'))) || 0) * EMU_MM + width / 2;
  return middle < (place?.attrs.relativeFrom === 'page' ? sheet.page : sheet.width) / 2 ? 'left' : 'right';
}

/** Where a floating drawing stands, from the writing's edge, when Word gives it by a distance. */
export function placeOf(anchor: XmlNode | undefined, width: number | null, ratio: number | null, sheet: Sheet): PlacedBox | null {
  if (!anchor || !width) return null;
  const across = child(anchor, 'wp:positionH');
  const offset = (node: XmlNode | undefined) => { const said = ownText(child(node, 'wp:posOffset')).trim(); return said && Number.isFinite(Number(said)) ? Number(said) * EMU_MM : null; };
  const align = ownText(child(across, 'wp:align')).trim();
  const x = offset(across) ?? (align === 'left' ? 0 : align === 'center' ? (sheet.width - width) / 2 : align === 'right' ? sheet.width - width : null);
  const y = offset(child(anchor, 'wp:positionV'));
  return x === null || y === null ? null : { x: x - (across?.attrs.relativeFrom === 'page' ? sheet.left : 0), y, width, height: width / (ratio ?? 1) };
}
export function floatSide({ x, width }: PlacedBox, sheet: Sheet): Side {
  const middle = (x + width / 2) / sheet.width;
  return middle < 0.38 ? 'left' : middle > 0.62 ? 'right' : 'center';
}

/** A length in a shape's style (« margin-left:24.5pt »); null when it says none. */
export function styleLength(style: string, name: string): number | null {
  const match = new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(-?[\\d.]+)(pt|in|mm|cm|px)?`, 'iu').exec(style);
  if (!match) return null;
  const unit = match[2]?.toLowerCase() ?? 'pt';
  return Number(match[1]) * (unit === 'in' ? 25.4 : unit === 'mm' ? 1 : unit === 'cm' ? 10 : unit === 'px' ? 25.4 / 96 : POINT_MM);
}

/** The pictures of a paragraph without words, in the rows the page shows: two or more side by side. */
export function pictureRows<T extends { width: number | null; floating?: boolean; float?: PlacedBox }>(pictures: readonly T[], bidi: boolean, sheet: Sheet): { pictures: T[]; rightToLeft: boolean }[] {
  const rows: { pictures: T[]; rightToLeft: boolean }[] = [];
  // In the line of words: as many as its width takes, then the next line.
  let line: T[] = [];
  let used = 0;
  const close = () => { if (line.length > 1) rows.push({ pictures: line, rightToLeft: bidi }); line = []; used = 0; };
  for (const picture of pictures) {
    if (picture.floating) continue;
    const width = picture.width ?? sheet.width;
    if (line.length && used + width > sheet.width * 1.08) close();
    line.push(picture);
    used += width;
  }
  close();
  for (const row of visualRows(pictures.filter((item) => item.float), (item) => item.float!)) if (row.length > 1) rows.push({ pictures: row, rightToLeft: false });
  return rows;
}

/** A box Word draws: what it holds, whether its edge is drawn, where it stands. */
export type DrawnBox = { preset?: string; node: XmlNode; framed: boolean; filled: boolean; place: PlacedBox | null };
const VML_SHAPES = new Set(['v:shape', 'v:rect', 'v:roundrect', 'v:oval']);
const numbers = (item: XmlNode | undefined, ...names: string[]) => names.map((name) => Number(item?.attrs[name]) || 0);
const filled = (box: XmlNode) => all(box, 'w:t').some((text) => ownText(text).trim()) || ['w:drawing', 'w:pict', 'w:object', 'm:oMath'].some((name) => find(box, name));

/** The boxes a drawing holds, with words or room for them, each where the page shows it. `order`: how many its paragraph has before it, for those in its line. */
export function drawnBoxes(drawing: XmlNode, order: number, sheet: Sheet): DrawnBox[] {
  const boxes: DrawnBox[] = [];
  type Frame = { place: PlacedBox | null; /** A group's own units: from where, how large. */ units?: { x: number; y: number; across: number; down: number } };
  const within = (frame: Frame, x: number, y: number, width: number, height: number): PlacedBox | null => (frame.place && frame.units ? {
    x: frame.place.x + (x - frame.units.x) * frame.units.across, y: frame.place.y + (y - frame.units.y) * frame.units.down, width: width * frame.units.across, height: height * frame.units.down,
  } : frame.place);
  const grouped = (place: PlacedBox | null, left: number, top: number, across: number, down: number): Frame => (
    place && across && down ? { place, units: { x: left, y: top, across: place.width / across, down: place.height / down } } : { place: null });
  // In the line of words: one after the other, as they are read.
  const inLine = (width: number, height: number): PlacedBox => ({ x: (order + boxes.length) * sheet.width, y: 0, width, height });
  const walk = (node: XmlNode, frame: Frame, framed: boolean, preset?: string) => {
    for (const item of elements(node)) {
      if (item.name === 'mc:Fallback') continue;
      if (item.name === 'w:txbxContent') { boxes.push({ node: item, preset, framed, filled: filled(item), place: frame.place }); continue; }
      let next = frame;
      let edge = framed;
      if (item.name === 'wp:anchor' || item.name === 'wp:inline') {
        const [cx, cy] = numbers(child(item, 'wp:extent'), 'cx', 'cy').map((value) => value * EMU_MM);
        next = { place: !cx || !cy ? null : item.name === 'wp:anchor' ? placeOf(item, cx, cx / cy, sheet) : inLine(cx, cy) };
      } else if (item.name === 'wpg:wgp' || item.name === 'wpg:grpSp') {
        const xfrm = child(child(item, 'wpg:grpSpPr'), 'a:xfrm');
        const place = within(frame, ...numbers(child(xfrm, 'a:off'), 'x', 'y') as [number, number], ...numbers(child(xfrm, 'a:ext'), 'cx', 'cy') as [number, number]);
        next = grouped(place, ...numbers(child(xfrm, 'a:chOff'), 'x', 'y') as [number, number], ...numbers(child(xfrm, 'a:chExt'), 'cx', 'cy') as [number, number]);
      } else if (item.name === 'wps:wsp') {
        const shape = child(item, 'wps:spPr');
        const line = child(shape, 'a:ln');
        const xfrm = child(shape, 'a:xfrm');
        if (frame.units) next = { place: within(frame, ...numbers(child(xfrm, 'a:off'), 'x', 'y') as [number, number], ...numbers(child(xfrm, 'a:ext'), 'cx', 'cy') as [number, number]) };
        edge = line ? !child(line, 'a:noFill') : (Number(child(child(item, 'wps:style'), 'a:lnRef')?.attrs.idx) || 0) > 0;
      } else if (item.name === 'v:group' || VML_SHAPES.has(item.name)) {
        const style = item.attrs.style ?? '';
        const plain = (name: string) => Number(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*(-?[\\d.]+)`, 'iu').exec(style)?.[1] ?? 0);
        const [width, height] = [styleLength(style, 'width'), styleLength(style, 'height')];
        const place = frame.units ? within(frame, plain('left'), plain('top'), plain('width'), plain('height'))
          : !width || !height ? null
            : /position\s*:\s*absolute/iu.test(style) ? { x: styleLength(style, 'margin-left') ?? 0, y: styleLength(style, 'margin-top') ?? 0, width, height } : inLine(width, height);
        const pair = (name: string) => (item.attrs[name] ?? '').split(',').map((value) => Number(value) || 0);
        const [[across = 0, down = 0], [left = 0, top = 0]] = [pair('coordsize'), pair('coordorigin')];
        next = item.name === 'v:group' ? grouped(place, left, top, across, down) : { place };
        edge = !/^(?:f|false|0)$/iu.test(item.attrs.stroked ?? '');
      }
      walk(item, next, edge, item.name === 'v:shape' ? item.attrs.type : preset);
    }
  };
  walk(drawing, { place: null }, false);
  return boxes;
}
