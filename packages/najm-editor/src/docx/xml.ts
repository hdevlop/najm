import { strFromU8 } from 'fflate';
import { DocxError, type DocxLimits, type Steps } from './common';

/**
 * A small, strict reader of a Word file's parts. They are well formed; nothing
 * is fetched, and no entity but the five of XML and numbered characters is
 * known. A part cut short or edited by hand is refused, never read halfway.
 */
export type XmlNode = { name: string; attrs: Record<string, string>; children: (XmlNode | string)[] };

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (text: string) => (text.includes('&') ? text.replace(/&(#x[0-9a-f]{1,8}|#\d{1,8}|lt|gt|amp|quot|apos);/giu, (_, entity: string) => {
  if (entity[0] !== '#') return ENTITIES[entity.toLowerCase()];
  const code = entity[1].toLowerCase() === 'x' ? parseInt(entity.slice(2), 16) : Number(entity.slice(1));
  return (code >= 32 || code === 9 || code === 10 || code === 13) && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff) ? String.fromCodePoint(code) : '';
}) : text);

const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/uy;
const ATTRIBUTE = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gu;

/** The prefix Word gives each namespace, transitional or strict. Another program may choose its own: it is read as Word's. */
const PREFIXES: Readonly<Record<string, string>> = {
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main': 'w', 'http://purl.oclc.org/ooxml/wordprocessingml/main': 'w',
  'http://schemas.openxmlformats.org/officeDocument/2006/relationships': 'r', 'http://purl.oclc.org/ooxml/officeDocument/relationships': 'r',
  'http://schemas.openxmlformats.org/officeDocument/2006/math': 'm', 'http://purl.oclc.org/ooxml/officeDocument/math': 'm',
  'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing': 'wp', 'http://purl.oclc.org/ooxml/drawingml/wordprocessingDrawing': 'wp',
  'http://schemas.openxmlformats.org/drawingml/2006/main': 'a', 'http://purl.oclc.org/ooxml/drawingml/main': 'a',
  'http://schemas.openxmlformats.org/drawingml/2006/picture': 'pic', 'http://purl.oclc.org/ooxml/drawingml/picture': 'pic',
  'http://schemas.openxmlformats.org/drawingml/2006/chart': 'c', 'http://purl.oclc.org/ooxml/drawingml/chart': 'c',
  'http://schemas.openxmlformats.org/drawingml/2006/diagram': 'dgm', 'http://purl.oclc.org/ooxml/drawingml/diagram': 'dgm',
  'http://schemas.openxmlformats.org/markup-compatibility/2006': 'mc', 'urn:schemas-microsoft-com:vml': 'v', 'urn:schemas-microsoft-com:office:office': 'o',
  'http://schemas.microsoft.com/office/word/2010/wordprocessingShape': 'wps', 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup': 'wpg',
  'http://schemas.microsoft.com/office/word/2010/wordprocessingCanvas': 'wpc', 'http://schemas.openxmlformats.org/drawingml/2006/lockedCanvas': 'lc',
};
/** A part's own prefixes, where they are not Word's. */
type Names = ReadonlyMap<string, string>;
const renamed = (name: string, names: Names | undefined) => {
  if (!names) return name;
  const colon = name.indexOf(':');
  const prefix = names.get(colon < 0 ? '' : name.slice(0, colon));
  return prefix === undefined ? name : `${prefix}:${name.slice(colon + 1)}`;
};

/** The XML of a part, with its elements counted against the file's. */
export function* parseXml(xml: string, { depth, elements: most }: Pick<DocxLimits, 'depth' | 'elements'>): Steps<XmlNode> {
  const root: XmlNode = { name: '#root', attrs: {}, children: [] };
  const stack: { node: XmlNode; written: string; names?: Names }[] = [{ node: root, written: '' }];
  let next = xml.charCodeAt(0) === 0xfeff ? 1 : 0;
  let count = 0;
  while (next < xml.length) {
    TOKEN.lastIndex = next;
    const match = TOKEN.exec(xml);
    if (!match) throw new DocxError('damaged');
    const [whole, cdata, closing, name, attributes, empty, text] = match;
    next += whole.length;
    const top = stack[stack.length - 1];
    if (text !== undefined) {
      // Words belong inside the one element that holds them all; around it, only blank space.
      if (top.node === root && text.trim()) throw new DocxError('damaged');
      top.node.children.push(decode(text));
      continue;
    }
    if (cdata !== undefined) { top.node.children.push(cdata); continue; }
    if (!name) continue;
    if (closing) {
      if (stack.length < 2 || top.written !== name) throw new DocxError('damaged');
      stack.pop();
      continue;
    }
    if (++count > most || stack.length > depth) throw new DocxError('tooLarge');
    if (count % 2000 === 0) yield next / xml.length;
    const attrs: Record<string, string> = {};
    let { names } = top;
    for (const [, key, double, single] of attributes ? attributes.matchAll(ATTRIBUTE) : []) {
      attrs[key] = decode(double ?? single);
      if (!key.startsWith('xmlns')) continue;
      const own = key === 'xmlns' ? '' : key.slice(6);
      const known = Object.hasOwn(PREFIXES, attrs[key]) ? PREFIXES[attrs[key]] : undefined;
      if (known !== undefined && known !== own) names = new Map(names).set(own, known);
      else if (names?.has(own)) names = new Map(Array.from(names).filter(([prefix]) => prefix !== own));
    }
    const node: XmlNode = {
      name: renamed(name, names), children: [],
      // An attribute without a prefix is in no namespace.
      attrs: names ? Object.fromEntries(Object.entries(attrs).map(([key, value]) => [key.includes(':') ? renamed(key, names) : key, value])) : attrs,
    };
    if (top.node === root && elements(root).length) throw new DocxError('damaged');
    top.node.children.push(node);
    if (!empty) stack.push({ node, written: name, names });
  }
  if (stack.length !== 1 || !elements(root).length) throw new DocxError('damaged');
  return root;
}

export function* parsePart(bytes: Uint8Array | undefined, limits: DocxLimits): Steps<XmlNode | undefined> {
  return bytes && (yield* parseXml(strFromU8(bytes), limits));
}

// ---- Looking in it ----------------------------------------------------------

export const NOTHING: XmlNode = { name: '', attrs: {}, children: [] };
export const elements = (node: XmlNode | undefined) => (node?.children.filter((item): item is XmlNode => typeof item !== 'string') ?? []);
export const child = (node: XmlNode | undefined, name: string) => node?.children.find((item): item is XmlNode => typeof item !== 'string' && item.name === name);
/** The first element of that name a node holds, at any depth. */
export function find(node: XmlNode | undefined, name: string): XmlNode | undefined {
  for (const item of node?.children ?? []) {
    if (typeof item === 'string') continue;
    if (item.name === name) return item;
    const found = find(item, name);
    if (found) return found;
  }
  return undefined;
}
/** Every element of that name a node holds, at any depth, in order. */
export function all(node: XmlNode, name: string, found: XmlNode[] = []): XmlNode[] {
  for (const item of elements(node)) {
    if (item.name === name) found.push(item);
    all(item, name, found);
  }
  return found;
}
export const ownText = (node: XmlNode | undefined) => node?.children.filter((item): item is string => typeof item === 'string').join('') ?? '';
export const val = (node: XmlNode | undefined) => node?.attrs['w:val'];
/** Word's on and off: there means on, unless its value says off. */
export const onOff = (node: XmlNode | undefined) => (node ? !/^(?:0|false|off|none)$/iu.test(val(node) ?? '') : undefined);
/** A whole number said in an attribute, kept within what Word itself takes. */
export function amount(value: string | undefined, least = -31_680, most = 31_680): number | undefined {
  const read = value === undefined || value === '' ? NaN : Number(value);
  return Number.isFinite(read) ? Math.min(most, Math.max(least, read)) : undefined;
}

/** Text as XML: escaped, without the characters XML cannot hold. */
export const xmlText = (text: string) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/gu, '')
  .replace(/[\ud800-\udfff]/gu, '\ufffd')
  .replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
