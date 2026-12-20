import { useState } from 'react';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';

/** How many rows and columns a new table has. */
export function TableDialog({ rows: mostRows, columns: mostColumns, onInsert, onCancel, messages: m }: {
  rows: number; columns: number; onInsert: (rows: number, columns: number, header: boolean) => void; onCancel: () => void; messages: EditorMessages;
}) {
  const [size, setSize] = useState({ rows: '3', columns: '3' });
  const [header, setHeader] = useState(true);
  const most = { rows: mostRows, columns: mostColumns };
  const field = (name: 'rows' | 'columns') => (
    <label>{m[name]}<input type="number" min={1} max={most[name]} required autoFocus={name === 'rows'} value={size[name]} onFocus={({ target }) => target.select()} onChange={({ target }) => setSize({ ...size, [name]: target.value })} /></label>
  );
  return (
    <Dialog title={m.insertTable} onCancel={onCancel}>
      <form method="dialog" onSubmit={(event) => { event.preventDefault(); onInsert(Number(size.rows), Number(size.columns), header); }}>
        <p className="ne-fields">{field('rows')}{field('columns')}<label><input type="checkbox" checked={header} onChange={({ target }) => setHeader(target.checked)} />{m.header}</label></p>
        <div><button type="button" onClick={onCancel}>{m.cancel}</button><button type="submit" className="ne-main">{m.insert}</button></div>
      </form>
    </Dialog>
  );
}
