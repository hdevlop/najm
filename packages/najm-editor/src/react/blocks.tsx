import { memo, useMemo, useState, type CSSProperties } from 'react';
import { resolveAsset, type EditorHost } from '../document/host';
import type { CellFormat, CellMerge, CellPicture, ImageBlock, TableBlock, TextBlock } from '../document/model';
import type { Paster } from './clipboard/paste';
import type { EditorMessages } from './messages';
import { fieldId, fieldPlace, type EditorSession } from './session';
import { TextContent, type ContentOptions } from './TextContent';
import { TextField } from './TextField';

/** How a picture is named, and what is said in place of one that cannot be shown. Keep the same object from one draw to the next. */
export type PictureWords = Pick<EditorMessages, 'picture' | 'pictureMissing'>;

/** A picture's file. One that cannot be loaded says so: nobody changes or prints a page thinking it is there. */
function Picture({ src, host, words, style, index }: { src: string; host: EditorHost; words: PictureWords; style: CSSProperties; index?: number }) {
  const shown = resolveAsset(src, host);
  const [failed, setFailed] = useState<string | null>(null);
  if (shown === null || failed === shown) return <span className="ne-missing" role="note" data-picture={index} style={index === undefined ? undefined : style}>{words.pictureMissing}</span>;
  return <img src={shown} alt={words.picture} draggable={false} data-picture={index} style={style} onError={() => setFailed(shown)} />;
}

/** A picture where it stands: at its share of the writing width, its cut sides outside its frame. */
export const ImageView = memo(function ImageView({ block: { id, src, width, ratio, align, wrap, crop }, host, words }: { block: ImageBlock; host: EditorHost; words: PictureWords }) {
  const { left, top, right, bottom } = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const [across, down] = [100 - left - right, 100 - top - bottom];
  return (
    <div className="ne-image" data-block={id} data-wrap={wrap && align} style={wrap ? { width: `${width}%` } : { textAlign: align }}>
      <span className="ne-frame" style={{ width: wrap ? '100%' : `${width}%`, aspectRatio: ratio }}>
        <Picture src={src} host={host} words={words} style={{ width: `${10_000 / across}%`, height: `${10_000 / down}%`, left: `${(-100 * left) / across}%`, top: `${(-100 * top) / down}%` }} />
      </span>
    </div>
  );
});

type OwnPicture = { picture: CellPicture; index: number };
function CellPictures({ pictures, align, host, words }: { pictures: readonly OwnPicture[]; align: TableBlock['align'][number]; host: EditorHost; words: PictureWords }) {
  if (!pictures.length) return null;
  return (
    <div className="ne-cell-pictures" style={{ textAlign: pictures[0].picture.align ?? align }}>
      {pictures.map(({ picture: { src, width, ratio }, index }) => <Picture key={index} index={index} src={src} host={host} words={words} style={{ width: `${width}mm`, aspectRatio: ratio }} />)}
    </div>
  );
}

/** What a table needs to be written in. Keep the same object from one draw to the next. */
export interface TableEditing { session: EditorSession; paster: Paster; ready: boolean; cell: string }

/** A cell's words as a place to write: the same text as long as they are the same. */
const CellField = memo(function CellField({ id, row, column, words, format, editing: { session, paster, ready, cell }, options, placed }: {
  id: string; row: number; column: number; words: string; format?: CellFormat; editing: TableEditing; options: ContentOptions; placed: number;
}) {
  const at = useMemo(() => ({ row, column }), [row, column]);
  const block = useMemo<TextBlock>(() => ({ id, kind: 'text', paragraphs: words.split('\n'), ...(format?.runs ? { runs: format.runs } : {}), ...(format?.layout ? { layout: format.layout } : {}) }), [id, words, format]);
  return <TextField session={session} paster={paster} id={fieldId(id, at)} cell={at} block={block} label={cell.replace('{row}', String(row + 1)).replace('{column}', String(column + 1))} options={options} ready={ready} placed={placed} />;
});

type RowProps = {
  id: string; row: number; cells: readonly string[]; align: TableBlock['align']; header: boolean; height: number | null;
  /** The columns other cells cover here. */
  covered: string;
  merges: readonly CellMerge[]; shading: NonNullable<TableBlock['shading']>; formats: readonly CellFormat[]; pictures: readonly CellPicture[];
  host: EditorHost; words: PictureWords; options: ContentOptions; editing?: TableEditing;
  /** The cell the selection was just put in, and when. */
  placedIn: number; placed: number;
};
const sameItems = (a: unknown, b: unknown) => Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => item === b[index]));
/** A row is drawn again when something of its own changed, not for every letter typed in the table. */
const Row = memo(function Row({ id, row, cells, align, header, height, covered, merges, shading, formats, pictures, host, words, options, editing, placedIn, placed }: RowProps) {
  const hidden = new Set(covered ? covered.split(' ').map(Number) : []);
  return (
    <tr style={height ? { height: `${height}mm` } : undefined}>
      {cells.map((text, column) => {
        if (hidden.has(column)) return null;
        const here = (item: { column: number }) => item.column === column;
        const merge = merges.find(here);
        const color = shading.find(here)?.color;
        const format = formats.find(here);
        const own = pictures.filter(here).map((picture, index) => ({ picture, index }));
        const Cell = header ? 'th' : 'td';
        return (
          <Cell key={column} data-cell={`${row}:${column}`} rowSpan={merge?.rows} colSpan={merge?.columns} scope={header ? 'col' : undefined} style={{ textAlign: align[column], backgroundColor: color && `#${color}` }}>
            <CellPictures pictures={own.filter(({ picture }) => !picture.below)} align={align[column]} host={host} words={words} />
            {editing ? <CellField id={id} row={row} column={column} words={text} format={format} editing={editing} options={options} placed={placedIn === column ? placed : 0} />
              : (text || !own.length) && <TextContent content={{ paragraphs: text.split('\n'), runs: format?.runs, layout: format?.layout }} fonts={options.fonts} math={options.math} />}
            <CellPictures pictures={own.filter(({ picture }) => picture.below)} align={align[column]} host={host} words={words} />
          </Cell>
        );
      })}
    </tr>
  );
}, (a, b) => (Object.keys(b) as (keyof RowProps)[]).every((name) => sameItems(a[name], b[name])));

function byRow<T extends { row: number }>(items: readonly T[] | undefined, rows: number): T[][] {
  const lists: T[][] = Array.from({ length: rows }, () => []);
  for (const item of items ?? []) lists[item.row].push(item);
  return lists;
}

/** A table as it reads and prints, its cells' words drawn as the page's are; with `editing`, each a place to write. */
export const TableView = memo(function TableView({ block, host, words, options, editing, placedIn, placed = 0 }: {
  block: TableBlock; host: EditorHost; words: PictureWords; options: ContentOptions; editing?: TableEditing;
  /** The field the selection was just put in (`EditorSession.placedIn`), when it is one of these. */
  placedIn?: string; placed?: number;
}) {
  const { id, rows, align, header, widths, heights, borders = 'all' } = block;
  const [merges, shading, formats, pictures] = [byRow(block.merges, rows.length), byRow(block.shading, rows.length), byRow(block.formats, rows.length), byRow(block.pictures, rows.length)];
  const covered: number[][] = rows.map(() => []);
  for (const { row, column, rows: tall, columns: wide } of block.merges ?? []) {
    for (let down = 0; down < tall; down++) for (let across = 0; across < wide; across++) if (down || across) covered[row + down].push(column + across);
  }
  const at = placedIn === undefined ? undefined : fieldPlace(placedIn).cell;
  const line = (cells: readonly string[], row: number) => (
    <Row key={row} id={id} row={row} cells={cells} align={align} header={header && row === 0} height={heights?.[row] ?? null} covered={covered[row].join(' ')} merges={merges[row]} shading={shading[row]}
      formats={formats[row]} pictures={pictures[row]} host={host} words={words} options={options} editing={editing} placedIn={at?.row === row ? at.column : -1} placed={at?.row === row ? placed : 0} />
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
