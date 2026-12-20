import type { Block, Json } from 'najm-editor';
import type { DocxExtensions } from 'najm-editor/docx';
import { INVOICE_TOTAL, money, sums, type InvoiceTotal } from './invoiceTotal';

const rowsOf = (totals: InvoiceTotal, language: string) => {
  const { subtotal, tax, total } = sums(totals);
  const amount = (cents: number) => money(cents, totals.currency, language);
  return [...totals.lines.map((line) => [line.label || '—', amount(line.cents)]), ['Subtotal', amount(subtotal)], [`Tax ${totals.taxPercent}%`, amount(tax)], ['Total', amount(total)]];
};

/**
 * The invoice's totals in Word: a table, kept whole in the file so that it
 * comes back as the block it was. Loaded when a Word file is written or read.
 */
export const invoiceWord = (language: string): DocxExtensions => ({
  [INVOICE_TOTAL]: {
    keep: true,
    write: (data): Block[] => [{ id: 'totals', kind: 'table', rows: rowsOf(data as InvoiceTotal, language), align: ['left', 'right'], header: false, borders: 'rows', widths: [70, 30] }],
    // Only new names for the lines are taken from Word: anything else changed there stays as Word's words.
    read: (data, blocks): Json | null => {
      const totals = data as InvoiceTotal;
      const table = blocks.length === 1 && blocks[0].kind === 'table' ? blocks[0] : null;
      const before = rowsOf(totals, language);
      if (!table || table.rows.length !== before.length || table.rows.some((row, index) => row.length !== 2 || row[1] !== before[index][1] || (index >= totals.lines.length && row[0] !== before[index][0]))) return null;
      return { ...totals, lines: totals.lines.map((line, index) => ({ ...line, label: table.rows[index][0] === '—' ? '' : table.rows[index][0] })) };
    },
  },
});
