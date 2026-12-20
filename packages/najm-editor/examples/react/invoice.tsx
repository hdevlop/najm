import type { ExtensionDefinition, Json, PayloadProblem } from 'najm-editor';
import type { EditorExtension, ExtensionViewProps } from 'najm-editor/react';

/**
 * An invoice total, a block of this application's: its currency, sums and
 * checks are here. The editor keeps its data and its place, and undoes it.
 */
export const TOTAL = 'shop.total';
type Line = { id: string; label: string; cents: number };
export type Total = { currency: 'EUR' | 'MAD' | 'USD'; lines: Line[] };

export const sum = ({ lines }: Total) => lines.reduce((all, line) => all + line.cents, 0);
const money = (cents: number, currency: string, language: string) => new Intl.NumberFormat(language, { style: 'currency', currency }).format(cents / 100);

function check(data: Json): PayloadProblem[] {
  const { currency, lines } = (data ?? {}) as Partial<Total>;
  const problems: PayloadProblem[] = [];
  if (!['EUR', 'MAD', 'USD'].includes(currency as string)) problems.push({ path: 'currency', message: 'is not one we take' });
  if (!Array.isArray(lines) || lines.length > 30) return [...problems, { path: 'lines', message: 'must be 30 lines at most' }];
  lines.forEach((line, index) => {
    if (typeof line?.label !== 'string') problems.push({ path: `lines[${index}].label`, message: 'must be words' });
    if (!Number.isSafeInteger(line?.cents) || line.cents < 0) problems.push({ path: `lines[${index}].cents`, message: 'must be whole cents' });
  });
  return problems;
}

export const totalDefinition: ExtensionDefinition = {
  version: 1,
  check,
  copy: (data, newId) => ({ ...(data as Total), lines: (data as Total).lines.map((line) => ({ ...line, id: newId() })) }),
  text: (data) => [...(data as Total).lines.map((line) => `${line.label}\t${money(line.cents, (data as Total).currency, 'en')}`), `Total\t${money(sum(data as Total), (data as Total).currency, 'en')}`].join('\n'),
};

function TotalView({ data, mode, selected, update, language }: ExtensionViewProps) {
  const total = data as Total;
  const editing = mode === 'edit' && selected;
  const put = (next: Total, typing?: string) => update(next as unknown as Json, typing);
  return (
    <table className="shop-total" data-mode={mode}>
      <tbody>
        {total.lines.map((line, index) => (
          <tr key={line.id}>
            <td>{editing ? <input aria-label={`Item ${index + 1}`} value={line.label} onChange={({ target }) => put({ ...total, lines: total.lines.map((item) => (item.id === line.id ? { ...item, label: target.value } : item)) }, `label:${line.id}`)} /> : line.label}</td>
            <td className="shop-money">{money(line.cents, total.currency, language)}</td>
          </tr>
        ))}
        <tr className="shop-sum"><th>Total</th><td className="shop-money" data-total="">{money(sum(total), total.currency, language)}</td></tr>
      </tbody>
    </table>
  );
}

export const totalExtension: EditorExtension = {
  type: TOTAL,
  label: 'Shop',
  render: (props) => <TotalView {...props} />,
  tools: [{
    id: 'insert', label: 'Insert a total', shortcut: 'Alt+Shift+T',
    run: (editor) => { editor.run({ type: 'insertContent', content: { blocks: [{ id: 'total', kind: 'extension', type: TOTAL, version: 1, data: { currency: 'EUR', lines: [{ id: 'a', label: 'Paper', cents: 1250 }] } }] } }); },
  }],
};
