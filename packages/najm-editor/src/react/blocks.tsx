import { memo } from 'react';
import { resolveAsset, type EditorHost } from '../document/host';
import type { CellPicture, ImageBlock, TableBlock } from '../document/model';
import type { EditorMessages } from './messages';
import { TextContent, type ContentOptions } from './TextContent';

/** A picture where it stands: at its share of the writing width, its cut sides outside its frame. */
export const ImageView = memo(function ImageView({ block: { id, src, width, ratio, align, wrap, crop }, host, label }: { block: ImageBlock; host: EditorHost; label: string }) {
  const { left, top, right, bottom } = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const [across, down] = [100 - left - right, 100 - top - bottom];
  return (
    <div className="ne-image" data-block={id} data-wrap={wrap && align} style={wrap ? { width: `${width}%` } : { textAlign: align }}>
      <span className="ne-frame" style={{ width: wrap ? '100%' : `${width}%`, aspectRatio: ratio }}>
        <img src={resolveAsset(src, host) ?? undefined} alt={label} draggable={false}
          style={{ width: `${10_000 / across}%`, height: `${10_000 / down}%`, left: `${(-100 * left) / across}%`, top: `${(-100 * top) / down}%` }} />
      </span>
    </div>
  );
});

function CellPictures({ pictures, align, host, label }: { pictures: readonly CellPicture[]; align: TableBlock['align'][number]; host: EditorHost; label: string }) {
  if (!pictures.length) return null;
  return (
    <div className="ne-cell-pictures" style={{ textAlign: pictures[0].align ?? align }}>
      {pictures.map(({ src, width, ratio }, index) => <img key={index} src={resolveAsset(src, host) ?? undefined} alt={label} draggable={false} style={{ width: `${width}mm`, aspectRatio: ratio }} />)}
    </div>
  );
}

/** A table as it reads and prints, its cells' words drawn as the page's are. */
export const TableView = memo(function TableView({ block, host, label, options }: { block: TableBlock; host: EditorHost; label: string; options: ContentOptions }) {
  const { id, rows, align, header, widths, heights, borders = 'all', merges = [], shading = [], formats = [], pictures = [] } = block;
  const here = (row: number, column: number) => (item: { row: number; column: number }) => item.row === row && item.column === column;
  const covered = new Set(merges.flatMap((merge) => Array.from({ length: merge.rows * merge.columns - 1 }, (_, index) => {
    const at = index + 1;
    return `${merge.row + Math.floor(at / merge.columns)}:${merge.column + (at % merge.columns)}`;
  })));
  const line = (cells: readonly string[], row: number) => (
    <tr key={row} style={heights?.[row] ? { height: `${heights[row]}mm` } : undefined}>
      {cells.map((words, column) => {
        if (covered.has(`${row}:${column}`)) return null;
        const at = here(row, column);
        const merge = merges.find(at);
        const color = shading.find(at)?.color;
        const format = formats.find(at);
        const own = pictures.filter(at);
        const Cell = header && row === 0 ? 'th' : 'td';
        return (
          <Cell key={column} data-cell={`${row}:${column}`} rowSpan={merge?.rows} colSpan={merge?.columns} scope={Cell === 'th' ? 'col' : undefined} style={{ textAlign: align[column], backgroundColor: color && `#${color}` }}>
            <CellPictures pictures={own.filter((picture) => !picture.below)} align={align[column]} host={host} label={label} />
            {(words || !own.length) && <TextContent content={{ paragraphs: words.split('\n'), runs: format?.runs, layout: format?.layout }} fonts={options.fonts} math={options.math} />}
            <CellPictures pictures={own.filter((picture) => picture.below)} align={align[column]} host={host} label={label} />
          </Cell>
        );
      })}
    </tr>
  );
  return (
    <div className="ne-table" data-block={id}>
      <table data-borders={borders}>
        <colgroup>{align.map((_, column) => <col key={column} style={{ width: `${widths?.[column] ?? 100 / align.length}%` }} />)}</colgroup>
        {header && <thead>{line(rows[0], 0)}</thead>}
        <tbody>{rows.map((cells, row) => (header && row === 0 ? null : line(cells, row)))}</tbody>
      </table>
    </div>
  );
});

/** In place of what this host cannot show: its type is said, its payload never. */
export const UnknownView = ({ id, type, messages }: { id: string; type: string; messages: EditorMessages }) => (
  <div className="ne-unknown" data-block={id} role="note">{messages.unknownBlock} <code dir="ltr">{type}</code></div>
);
