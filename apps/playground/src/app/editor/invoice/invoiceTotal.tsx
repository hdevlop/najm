'use client';

import type { ExtensionDefinition, Json, PayloadProblem } from 'najm-editor';
import type { EditorExtension, ExtensionViewProps } from 'najm-editor/react';
import { useState } from 'react';

/**
 * An invoice's totals, a block of this application's: the editor keeps its
 * data and its place, undoes and copies it, and leaves the rest to the code
 * here. Currencies, amounts, tax and what is valid are the application's.
 */
export const INVOICE_TOTAL = 'invoice.total';
export const CURRENCIES = ['MAD', 'EUR', 'USD'] as const;
type Currency = (typeof CURRENCIES)[number];
export type InvoiceLine = { id: string; label: string; cents: number };
export type InvoiceTotal = { currency: Currency; taxPercent: number; lines: InvoiceLine[] };
const MOST_LINES = 40;
const MOST_CENTS = 1_000_000_000_00;

/** The sums, in cents, rounded once: on the tax. */
export function sums({ taxPercent, lines }: InvoiceTotal) {
  const subtotal = lines.reduce((sum, line) => sum + line.cents, 0);
  const tax = Math.round((subtotal * taxPercent) / 100);
  return { subtotal, tax, total: subtotal + tax };
}
export const money = (cents: number, currency: Currency, language: string) => {
  try { return new Intl.NumberFormat(language, { style: 'currency', currency }).format(cents / 100); } catch { return `${(cents / 100).toFixed(2)} ${currency}`; }
};
/** What someone writes as an amount, in cents: `12,5`, `12.50` or `1 200`. Null when it is not one. */
export function readAmount(text: string): number | null {
  const plain = text.replace(/[\s\u00a0\u202f]/gu, '').replace(',', '.');
  if (!/^\d+(?:\.\d{0,2})?$/u.test(plain)) return null;
  const cents = Math.round(Number(plain) * 100);
  return cents <= MOST_CENTS ? cents : null;
}

function check(data: Json): PayloadProblem[] {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return [{ path: '', message: 'must be the totals of an invoice' }];
  const { currency, taxPercent, lines } = data as Partial<InvoiceTotal>;
  const problems: PayloadProblem[] = [];
  if (!CURRENCIES.includes(currency as Currency)) problems.push({ path: 'currency', message: `must be one of ${CURRENCIES.join(', ')}` });
  if (!Number.isInteger(taxPercent) || taxPercent! < 0 || taxPercent! > 100) problems.push({ path: 'taxPercent', message: 'must be a whole percent' });
  if (!Array.isArray(lines) || lines.length > MOST_LINES) return [...problems, { path: 'lines', message: `must be a list of ${MOST_LINES} at most` }];
  lines.forEach((line, index) => {
    if (typeof line?.id !== 'string' || !line.id) problems.push({ path: `lines[${index}].id`, message: 'is needed' });
    if (typeof line?.label !== 'string' || line.label.length > 200) problems.push({ path: `lines[${index}].label`, message: 'must be words' });
    if (!Number.isSafeInteger(line?.cents) || line.cents < 0 || line.cents > MOST_CENTS) problems.push({ path: `lines[${index}].cents`, message: 'must be whole cents' });
  });
  return problems;
}

/** The plain words of it: copied as text, written to Word, and read by a host that does not draw it. */
export function totalWords(data: Json, language = 'en') {
  const totals = data as InvoiceTotal;
  const { subtotal, tax, total } = sums(totals);
  const amount = (cents: number) => money(cents, totals.currency, language);
  return [...totals.lines.map((line) => `${line.label || '—'}\t${amount(line.cents)}`), `Subtotal\t${amount(subtotal)}`, `Tax ${totals.taxPercent}%\t${amount(tax)}`, `Total\t${amount(total)}`].join('\n');
}

export const totalDefinition: ExtensionDefinition = {
  version: 1,
  check,
  // A copy has lines of its own.
  copy: (data, newId) => ({ ...(data as InvoiceTotal), lines: (data as InvoiceTotal).lines.map((line) => ({ ...line, id: newId() })) }),
  text: (data) => totalWords(data),
};

export const newTotal = (): InvoiceTotal => ({ currency: 'MAD', taxPercent: 20, lines: [{ id: 'l1', label: 'Consulting', cents: 0 }] });

/** A field that keeps what is being written until it is an amount. */
function AmountField({ cents, label, onAmount, disabled }: { cents: number; label: string; onAmount: (cents: number) => void; disabled: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (cents / 100).toFixed(2);
  const wrong = draft !== null && readAmount(draft) === null;
  return (
    <input aria-label={label} inputMode="decimal" className="invoice-amount" value={shown} disabled={disabled} aria-invalid={wrong || undefined}
      onChange={({ target }) => { setDraft(target.value); const read = readAmount(target.value); if (read !== null) onAmount(read); }}
      onBlur={() => setDraft(null)} />
  );
}

/** Drawn the same on screen and on paper; its fields only while it is selected in an editor that writes. */
function TotalView({ data, mode, selected, update, language }: ExtensionViewProps) {
  const totals = data as InvoiceTotal;
  const { subtotal, tax, total } = sums(totals);
  const amount = (cents: number) => money(cents, totals.currency, language);
  const editing = mode === 'edit' && selected;
  const put = (next: InvoiceTotal, typing?: string) => update(next as unknown as Json, typing);
  const line = (id: string, change: Partial<InvoiceLine>, typing?: string) => put({ ...totals, lines: totals.lines.map((item) => (item.id === id ? { ...item, ...change } : item)) }, typing);
  return (
    <div className="invoice-total" data-editing={editing || undefined}>
      <table>
        <tbody>
          {totals.lines.map((item, index) => (
            <tr key={item.id}>
              <td>{editing ? <input aria-label={`Name of line ${index + 1}`} value={item.label} onChange={({ target }) => line(item.id, { label: target.value }, `label:${item.id}`)} /> : item.label || '—'}</td>
              <td className="invoice-money">{editing ? <AmountField cents={item.cents} label={`Amount of line ${index + 1}`} disabled={false} onAmount={(cents) => line(item.id, { cents }, `cents:${item.id}`)} /> : amount(item.cents)}</td>
              {editing && <td><button type="button" aria-label={`Remove line ${index + 1}`} onClick={() => put({ ...totals, lines: totals.lines.filter((other) => other.id !== item.id) })}>×</button></td>}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><th scope="row">Subtotal</th><td className="invoice-money">{amount(subtotal)}</td></tr>
          <tr>
            <th scope="row">{editing ? <label>Tax <input aria-label="Tax percent" type="number" min={0} max={100} step={1} value={totals.taxPercent} onChange={({ target }) => { const percent = Number(target.value); if (Number.isInteger(percent)) put({ ...totals, taxPercent: percent }, 'tax'); }} /> %</label> : `Tax ${totals.taxPercent}%`}</th>
            <td className="invoice-money">{amount(tax)}</td>
          </tr>
          <tr className="invoice-sum"><th scope="row">Total</th><td className="invoice-money" data-total="">{amount(total)}</td></tr>
        </tfoot>
      </table>
      {editing && (
        <div className="invoice-actions">
          <button type="button" disabled={totals.lines.length >= MOST_LINES} onClick={() => put({ ...totals, lines: [...totals.lines, { id: crypto.randomUUID().slice(0, 8), label: '', cents: 0 }] })}>Add a line</button>
          <select aria-label="Currency" value={totals.currency} onChange={({ target }) => put({ ...totals, currency: target.value as Currency })}>
            {CURRENCIES.map((currency) => <option key={currency}>{currency}</option>)}
          </select>
        </div>
      )}
    </div>
  );
}

/** The React side: how it is drawn, and the one action it adds to the editor's bar. */
export const totalExtension: EditorExtension = {
  type: INVOICE_TOTAL,
  label: 'Invoice',
  render: (props) => <TotalView {...props} />,
  tools: [{
    id: 'insert', label: 'Invoice total', tab: 'insert', shortcut: 'Alt+Shift+T',
    run: (editor) => { editor.run({ type: 'insertContent', content: { blocks: [{ id: 'total', kind: 'extension', type: INVOICE_TOTAL, version: totalDefinition.version, data: newTotal() }] } }); },
  }],
};
