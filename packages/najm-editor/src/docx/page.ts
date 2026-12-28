import { DEFAULT_MARGINS, pageGeometry, type DocumentPage } from '../document/model';
import type { DocxNoticeKind } from './common';
import { OWN, mmOf, sheetOf, type Styles } from './styles';
import { yearsAsShown } from '../math/years';
import { amount, child, elements, find, onOff, ownText, val, type XmlNode } from './xml';

/** The sections of a Word file, its sheet and its running lines. A document has one sheet for all its pages: the first section's. */

/** Every section, in reading order; the last one is the body's own. */
export function pageSections(body: XmlNode): XmlNode[] {
  const sections: XmlNode[] = [];
  const walk = (node: XmlNode) => {
    for (const item of elements(node)) {
      if (item.name === 'w:sectPr') sections.push(item);
      // A section ends in a paragraph of the page, never in a table or a text box.
      else if (/^w:(?:p|pPr|sdt|sdtContent|customXml)$/u.test(item.name)) walk(item);
    }
  };
  walk(body);
  return sections;
}

type Geometry = Pick<DocumentPage, 'size' | 'orientation' | 'margins'>;
const tenth = (value: number) => Math.round(value * 10) / 10;

/** A section's sheet; A4 with the usual margins when it does not say. */
export function sheetOfSection(section: XmlNode | undefined): Geometry {
  const size = child(section, 'w:pgSz')?.attrs;
  const [width, height] = ['w:w', 'w:h'].map((side) => mmOf(amount(size?.[side], 0) ?? 0));
  const turned = width > 0 && height > 0 ? width > height : size?.['w:orient'] === 'landscape';
  const page: Geometry = { size: width > 0 && height > 0 ? (turned ? sheetOf(height, width) : sheetOf(width, height)) : 'A4', orientation: turned ? 'landscape' : 'portrait' };
  const set = child(section, 'w:pgMar')?.attrs;
  if (!set) return page;
  // A gutter is room for the binding, at the left.
  const mm = (side: string) => tenth(Math.min(500, Math.abs(mmOf(amount(set[`w:${side}`]) ?? 0))));
  const margins = { top: mm('top'), right: mm('right'), bottom: mm('bottom'), left: tenth(mm('left') + mm('gutter')) };
  if (Object.values(margins).every((margin, index) => margin === [DEFAULT_MARGINS.top, DEFAULT_MARGINS.right, DEFAULT_MARGINS.bottom, DEFAULT_MARGINS.left][index])) return page;
  const sized = { ...page, margins };
  const { textWidth, textHeight } = pageGeometry(sized);
  return textWidth < 20 || textHeight < 20 ? page : sized;
}

/** A page's number in a running line, with the words that go with it: « Page 1 sur 3 », « 1 / 3 », « صفحة 1 من 3 ». */
const PAGE_FIELD = '\ue010';
const PAGES_FIELD = '\ue011';
const PAGE_WORDS = /(?:\b(?:page|pág(?:ina)?\.?|pagina|p\.)|الصفحة|صفحة)?\s*\ue010(?:\s*(?:\/|-|–|\b(?:sur|of|de)\b|من)\s*\ue011)?/giu;
/** As long as a document's running line may be. */
const MOST = 200;

export type Running = { text: string; numbers?: 'total' | 'number'; /** The number shows in a document of several pages only, as the editor wrote it. */ several?: true; /** It had more than one line of words. */ cut: boolean };

/** A header's or a footer's words on one line, and the number it gives its pages. A field's last result is not its words. */
export function runningLine(root: XmlNode | undefined): Running {
  const lines: { text: string; turned: boolean }[][] = [];
  const codes = { page: false, pages: false, several: false };
  let drawn = false;
  const field = (code: string) => {
    if (/^\s*PAGE\b/iu.test(code)) { codes.page = true; return PAGE_FIELD; }
    if (/^\s*(?:NUMPAGES|SECTIONPAGES)\b/iu.test(code)) { codes.pages = true; return PAGES_FIELD; }
    // « 1 / 3 » only past one page: a condition around the two.
    if (/^\s*IF\b/iu.test(code) && codes.page && codes.pages) { codes.several = true; return `${PAGE_FIELD} / ${PAGES_FIELD}`; }
    return null;
  };
  // A field: its code, then its result, kept unless it is a page's number.
  const open: { code: string; result: boolean; dropped: boolean }[] = [];
  const add = (text: string, turned = false) => { if (!open.some((one) => !one.result || one.dropped)) lines.at(-1)?.push({ text, turned }); };
  const close = () => { const top = open.pop(); const mark = top && field(top.code); if (mark) add(mark); };
  const walk = (node: XmlNode) => {
    const turned = node.name === 'w:r' && onOff(child(child(node, 'w:rPr'), 'w:rtl')) === true;
    for (const item of elements(node)) {
      if (['mc:Fallback', 'w:pPr', 'w:rPr', 'w:del'].includes(item.name)) continue;
      if (['w:drawing', 'w:pict', 'w:object'].includes(item.name)) drawn = true;
      if (item.name === 'w:p') lines.push([]);
      if (item.name === 'w:fldSimple') {
        const mark = field(item.attrs['w:instr'] ?? '');
        if (mark) { add(mark); continue; }
      } else if (item.name === 'w:fldChar') {
        const type = item.attrs['w:fldCharType'];
        const top = open.at(-1);
        if (type === 'begin') open.push({ code: '', result: false, dropped: false });
        else if (type === 'separate' && top) { top.result = true; top.dropped = /^\s*(?:PAGE|NUMPAGES|SECTIONPAGES|IF)\b/iu.test(top.code); } else if (type === 'end') close();
        continue;
      } else if (item.name === 'w:instrText') { const top = open.at(-1); if (top) top.code += ownText(item); continue; } else if (item.name === 'w:t') { add(ownText(item), turned); continue; } else if (item.name === 'w:tab' || item.name === 'w:br' || item.name === 'w:ptab') { add(' '); continue; }
      walk(item);
    }
  };
  if (root) walk(root);
  // Word keeps the direction a number is held in as marks of its own.
  const words = lines.map((line) => yearsAsShown(line).replace(/[\u202a-\u202e\u2066-\u2069]/gu, '').replace(PAGE_WORDS, ' ').replace(/[\ue010\ue011]/gu, ' ').replace(/[\u0000-\u001f\u2028\u2029\s]+/gu, ' ').replace(/^[\s|–—-]+|[\s|–—-]+$/gu, '')).filter(Boolean);
  const text = words.join(' – ');
  return {
    text: text.length > MOST ? `${text.slice(0, MOST - 1).trimEnd()}…` : text, cut: words.length > 1 || text.length > MOST || drawn || Boolean(root && find(root, 'w:tbl')),
    ...(codes.page ? { numbers: codes.pages ? 'total' as const : 'number' as const } : {}), ...(codes.several ? { several: true as const } : {}),
  };
}

/** The document's page, and what of the file's it does not take. `part`: a header or a footer, by its relationship. */
export function pageOf(sections: readonly XmlNode[], styles: Styles, part: (id: string) => XmlNode | undefined): { page: DocumentPage; notes: { kind: DocxNoticeKind; near: string }[] } {
  const [first] = sections;
  const notes: { kind: DocxNoticeKind; near: string }[] = [];
  const own = styles.byId.has(OWN.document);
  const line = (kind: 'header' | 'footer') => {
    const references = elements(first).filter((node) => node.name === `w:${kind}Reference`);
    const of = (type: string) => { const found = references.find((node) => (node.attrs['w:type'] ?? 'default') === type); return runningLine(found && part(found.attrs['r:id'] ?? '')); };
    const usual = of('default');
    // The first page has lines of its own when its section says so, the even ones when the file does.
    const others = onOff(child(first, 'w:titlePg')) ? [of('first')] : [];
    const more = !own && others.some((other) => other.text && other.text !== usual.text);
    if (usual.cut) notes.push({ kind: 'running', near: usual.text });
    if (more) notes.push({ kind: 'runningMore', near: others[0].text });
    return usual;
  };
  const [header, footer] = [line('header'), line('footer')];
  const borders = child(first, 'w:pgBorders');
  const top = child(borders, 'w:top');
  const inset = Number(top?.attrs['w:space'] ?? 0);
  const weight = Number(top?.attrs['w:sz'] ?? 8) / 8;
  const color = top?.attrs['w:color']?.toLowerCase() ?? '';
  const frame: DocumentPage['frame'] = borders?.attrs['w:offsetFrom'] === 'page' && ['top', 'right', 'bottom', 'left'].every(side => !['', 'nil', 'none'].includes(val(child(borders, 'w:' + side)) ?? ''))
    && inset >= 0 && inset <= 96 && weight >= .125 && weight <= 12
    ? { inset, width: weight, color: /^[a-f0-9]{6}$/u.test(color) ? color : '000000', ...(/double|thin|thickThin/iu.test(val(top) ?? '') ? { double: true } : {}) } : undefined;
  const numbered = footer.numbers ? footer : header;
  // The editor counts the pages of a document of several by itself; a file that has no number has none.
  const numbers = numbered.several ? undefined : numbered.numbers ?? 'none';
  return {
    page: { ...sheetOfSection(first), ...(frame ? { frame } : {}), ...(header.text ? { header: header.text } : {}), ...(footer.text ? { footer: footer.text } : {}), ...(numbers ? { numbers } : {}) }, notes,
  };
}

/** The first section of another size or side than the first one; -1 when they are all the same. */
export function otherSheet(sections: readonly XmlNode[]) {
  const look = (section: XmlNode) => { const { size, orientation } = sheetOfSection(section); return JSON.stringify([size, orientation]); };
  return sections.findIndex((section) => val(child(section, 'w:type')) !== 'continuous' && look(section) !== look(sections[0]));
}
