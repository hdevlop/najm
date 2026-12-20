import { copyJson, type EditorHost, type ExtensionDefinition } from '../src/document/host';
import type { Block, EditorDocument, Json } from '../src/document/model';

/** A bilingual letter with everything a document can hold, and blocks of an invented invoice app. */
export const PICTURE = 'data:image/png;base64,iVBORw0KGgo=';

type Total = { rows: { id: string; label: string; cents: number }[]; currency: string };
export const total: ExtensionDefinition = {
  version: 2,
  check: (data) => {
    const { rows, currency } = data as Total;
    if (!Array.isArray(rows)) return [{ path: 'rows', message: 'must be a list' }];
    return [
      ...rows.flatMap((row, index) => (Number.isSafeInteger(row.cents) ? [] : [{ path: `rows[${index}].cents`, message: 'must be whole cents' }])),
      ...(/^[A-Z]{3}$/u.test(currency) ? [] : [{ path: 'currency', message: 'must be a currency' }]),
    ];
  },
  // Version 1 had amounts in units, and its currency was always the dirham.
  upgrade: { 1: (data) => ({ currency: 'MAD', rows: (data as { rows: { id: string; label: string; amount: number }[] }).rows.map(({ amount, ...row }) => ({ ...row, cents: Math.round(amount * 100) })) }) },
  copy: (data, newId) => ({ ...(data as Total), rows: (data as Total).rows.map((row) => ({ ...row, id: newId() })) }),
};
export const host: EditorHost = {
  extensions: { 'invoice.total': total },
  annotations: { 'invoice.due': (value) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(value) ? [] : [{ message: 'must be a day' }]) },
};

export const totalBlock = { id: 'total', kind: 'extension', type: 'invoice.total', version: 2, data: { currency: 'MAD', rows: [{ id: 'r1', label: 'Papier', cents: 12550 }, { id: 'r2', label: 'حبر', cents: 900 }] } } satisfies Block;

const LETTER: EditorDocument = {
  schemaVersion: 1,
  language: 'fr',
  page: { size: 'A4', orientation: 'portrait', margins: { top: 20, right: 18, bottom: 20, left: 25 }, header: 'Société Exemple', footer: 'شركة المثال', numbers: 'total' },
  blocks: [
    { id: 'logo', kind: 'image', src: PICTURE, width: 22.5, ratio: 2, align: 'right', wrap: true, crop: { left: 5, top: 0, right: 5, bottom: 0 } },
    {
      id: 'p1', kind: 'text', paragraphs: ['Objet de la réunion', 'Première ligne\nsuite de la même', '3/4 + x^2'],
      runs: [{ start: 0, end: 5, bold: true, underline: true }, { start: 5, end: 8, italic: true, pt: 10.5, font: 'Times New Roman', color: 'c00000', highlight: 'yellow', size: 'large' }],
      layout: [{ index: 0, title: true, align: 'center', before: 12, after: 6 }, { index: 1, list: 'number', indent: 2, spacing: 'airy', annotations: { 'invoice.due': '2026-12-31' } }],
    },
    { id: 'p2', kind: 'text', paragraphs: ['مرحبا بِكُم', ''], layout: [{ index: 0, direction: 'rtl', align: 'right' }, { index: 1, pageBreak: true }] },
    {
      id: 'grid', kind: 'table', rows: [['Article', '', 'الكمية'], ['Papier\nA4', 'blanc', '2'], ['', 'crème', '']], align: ['left', 'center', 'right'], header: true,
      widths: [40, 30, 30], heights: [null, 12, null], borders: 'rows', merges: [{ row: 0, column: 0, rows: 1, columns: 2 }, { row: 1, column: 0, rows: 2, columns: 1 }],
      shading: [{ row: 0, column: 0, color: 'd9eaf7' }], formats: [{ row: 1, column: 0, runs: [{ start: 0, end: 9, bold: true }], layout: [{ index: 1, align: 'right' }] }],
      pictures: [{ row: 2, column: 2, src: PICTURE, width: 12, ratio: 2, align: 'center', below: true }, { row: 2, column: 2, src: PICTURE, width: 8, ratio: 1 }],
    },
    totalBlock,
  ],
};
/** A new one each time: a test may change it. */
export const letter = () => copyJson(LETTER);
/** The letter with one value of it put in another's place, by its path. */
export function changed(path: (string | number)[], value: unknown): unknown {
  const document = letter() as unknown as Record<string | number, never>;
  const holder = path.slice(0, -1).reduce((item: Record<string | number, never>, key) => item[key], document);
  if (value === undefined) delete holder[path.at(-1)!];
  else holder[path.at(-1)!] = value as never;
  return document;
}
export const frozen = <T extends Json | EditorDocument>(value: T): T => {
  if (typeof value === 'object' && value) { Object.freeze(value); Object.values(value).forEach((item) => frozen(item as Json)); }
  return value;
};
