import { memo, useMemo, useState, type CSSProperties } from 'react';
import { resolveAsset, type EditorHost } from '../document/host';
import type { CellFormat, CellMerge, CellPicture, EditorDocument, ImageBlock, TableBlock, TextBlock } from '../document/model';
import type { Paster } from './clipboard/paste';
import type { EditorMessages } from './messages';
import { fieldId, fieldPlace, type EditorSession } from './session';
import type { Shift } from './measure';
import { TextContent, type ContentOptions, type Turn } from './TextContent';
import { TextField } from './TextField';
import { cellSides } from '../text/lines';

/** How a picture is named, and what is said in place of one that cannot be shown. Keep the same object from one draw to the next. */
export type PictureWords = Pick<EditorMessages, 'picture' | 'pictureMissing'>;

/** A picture's file. One that cannot be loaded says so: nobody changes or prints a page thinking it is there. */
function Picture({ src, host, words, style, index }: { src: string; host: EditorHost; words: PictureWords; style: CSSProperties; index?: number }) {
  const shown = resolveAsset(src, host);
  const [failed, setFailed] = useState<string | null>(null);
  if (shown === null || failed === shown) return <span className="ne-missing" role="note" data-picture={index} style={index === undefined ? undefined : style}>{words.pictureMissing}</span>;
  return <img src={shown} alt={words.picture} draggable={false} data-picture={index} style={style} onError={() => setFailed(shown)} />;
}

/** A picture where it stands: at its share of the writing width, never taller than a page, its cut sides outside its frame. */
export const ImageView = memo(function ImageView({ block: { id, src, width, ratio, align, wrap, crop, inset, over, border }, host, words, shift, push = shift?.push }: { block: ImageBlock; host: EditorHost; words: PictureWords; shift?: Shift; push?: number }) {
  const { left, top, right, bottom } = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const [across, down] = [100 - left - right, 100 - top - bottom];
  // Half over the picture's edge, as Word draws it, and above it: the picture goes under its line (`isolation`, and its own `zIndex`).
  const line: CSSProperties = border ? { isolation: 'isolate', outline: `${border.width}pt solid #${border.color}`, outlineOffset: `${-border.width / 2}pt`, ...(border.shadow ? { boxShadow: `2pt 2pt 4pt ${border.width / 2}pt rgb(0 0 0 / .43)` } : {}) } : {};
  const wide = `min(${width}%, var(--ne-picture-height, 9999in) * ${ratio})`;
  const frame = (style: CSSProperties) => (
    <span className="ne-frame" style={{ aspectRatio: ratio, ...line, ...style }}>
      <Picture src={src} host={host} words={words} style={{ width: `${10_000 / across}%`, height: `${10_000 / down}%`, left: `${(-100 * left) / across}%`, top: `${(-100 * top) / down}%`, ...(border ? { zIndex: -1 } : {}) }} />
    </span>
  );
  const start = inset ? `${Math.max(0, Math.min(100 - width, inset.left))}%` : undefined;
  if (over && inset) return <div className="ne-image" data-block={id} data-over={over} style={{ marginTop: push }}>{frame({ width: wide, left: start, top: `${inset.top}mm` })}</div>;
  return (
    <div className="ne-image" data-block={id} data-wrap={wrap && align} style={{ ...(wrap ? { width: wide } : inset !== undefined ? { textAlign: 'left', paddingTop: `${inset.top}mm` } : { textAlign: align }), marginTop: push }}>
      {frame({ width: wrap ? '100%' : wide, ...(wrap ? {} : { marginLeft: start }) })}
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
/** Whether a table is placed as Word's is: the whole document then has Word's own spacing, on every page of it. */
export const packed = ({ blocks }: EditorDocument) => blocks.some((block) => block.kind === 'table' && block.placement) ? '' : undefined;

export interface TableEditing { session: EditorSession; paster: Paster; ready: boolean; cell: string }

/** A cell's words as a place to write: the same text as long as they are the same. */
const CellField = memo(function CellField({ id, row, column, words, bare, format, editing: { session, paster, ready, cell }, options, placed }: {
  id: string; row: number; column: number; words: string; bare: boolean; format?: CellFormat; editing: TableEditing; options: ContentOptions; placed: number;
}) {
  const at = useMemo(() => ({ row, column }), [row, column]);
  const block = useMemo<TextBlock>(() => ({ id, kind: 'text', paragraphs: words.split('\n'), ...(format?.runs ? { runs: format.runs } : {}), ...(format?.layout ? { layout: format.layout } : {}) }), [id, words, format]);
  return <TextField session={session} paster={paster} id={fieldId(id, at)} cell={at} bare={bare} block={block} label={cell.replace('{row}', String(row + 1)).replace('{column}', String(column + 1))} options={options} ready={ready} placed={placed} />;
});

type RowProps = {
  id: string; row: number; cells: readonly string[]; align: TableBlock['align']; header: boolean; height: number | null;
  /** The columns other cells cover here. */
  covered: string;
  merges: readonly CellMerge[]; shading: NonNullable<TableBlock['shading']>; formats: readonly CellFormat[]; pictures: readonly CellPicture[];
  host: EditorHost; words: PictureWords; options: ContentOptions; editing?: TableEditing;
  /** For each column, how its cell is drawn, when the table says so. */
  looks?: readonly (CSSProperties | undefined)[];
  /** For each column, the pages that turn under the joined cell that begins there: a row more each, on the sheet alone. */
  stretched?: readonly number[];
  /** The cell the selection was just put in, and when. */
  placedIn: number; placed: number;
};
const sameItems = (a: unknown, b: unknown) => Object.is(a, b) || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, index) => item === b[index]));
/** A row is drawn again when something of its own changed, not for every letter typed in the table. */
const Row = memo(function Row({ id, row, cells, align, header, height, covered, merges, shading, formats, pictures, host, words, options, editing, placedIn, placed, stretched, looks }: RowProps) {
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
          <Cell key={column} data-cell={`${row}:${column}`} rowSpan={merge && merge.rows + (stretched?.[column] ?? 0)} data-rows={merge?.rows} colSpan={merge?.columns} scope={header ? 'col' : undefined} style={{ textAlign: align[column], backgroundColor: color && `#${color}`, ...looks?.[column] }}>
            <CellPictures pictures={own.filter(({ picture }) => !picture.below)} align={align[column]} host={host} words={words} />
            {editing ? <CellField id={id} row={row} column={column} words={text} bare={!text && own.length > 0} format={format} editing={editing} options={options} placed={placedIn === column ? placed : 0} />
              : (text || !own.length) && <TextContent content={{ paragraphs: text.split('\n'), runs: format?.runs, layout: format?.layout }} fonts={options.fonts} math={options.math} marks={options.marks} />}
            <CellPictures pictures={own.filter(({ picture }) => picture.below)} align={align[column]} host={host} words={words} />
          </Cell>
        );
      })}
    </tr>
  );
}, (a, b) => (Object.keys(b) as (keyof RowProps)[]).every((name) => sameItems(a[name], b[name])));

const LINE_CSS = { top: 'borderBlockStart', end: 'borderInlineEnd', bottom: 'borderBlockEnd', start: 'borderInlineStart' } as const;
/** How each cell is drawn: its lines when the table or a cell says them, and where its words stand. Kept from one letter typed to the next. */
function cellStyles(block: TableBlock): (CSSProperties | undefined)[][] | undefined {
  if (!block.look && !block.cellLooks) return undefined;
  const lined = isLined(block);
  const own = new Map(block.cellLooks?.map((item) => [`${item.row}:${item.column}`, item.vertical]));
  return block.rows.map((cells, row) => cells.map((_, column) => {
    const vertical = own.get(`${row}:${column}`);
    if (!lined && !vertical) return undefined;
    const lines = lined ? Object.entries(cellSides(block, { row, column })).map(([side, line]) => [LINE_CSS[side as keyof typeof LINE_CSS], line ? `${line.width}pt solid #${line.color}` : 'none']) : [];
    return { ...Object.fromEntries(lines), ...(vertical ? { verticalAlign: vertical } : {}) } as CSSProperties;
  }));
}
const isLined = ({ look, cellLooks }: TableBlock) => Boolean(look?.outside || look?.inside || cellLooks?.some((item) => item.lines));

function byRow<T extends { row: number }>(items: readonly T[] | undefined, rows: number): T[][] {
  const lists: T[][] = Array.from({ length: rows }, () => []);
  for (const item of items ?? []) lists[item.row].push(item);
  return lists;
}

/** A table as it reads and prints, its cells' words drawn as the page's are; with `editing`, each a place to write. */
export const TableView = memo(function TableView({ block, host, words, options, editing, shift, placedIn, placed = 0 }: {
  block: TableBlock; host: EditorHost; words: PictureWords; options: ContentOptions; editing?: TableEditing;
  shift?: Shift;
  /** The field the selection was just put in (`EditorSession.placedIn`), when it is one of these. */
  placedIn?: string; placed?: number;
}) {
  const { id, rows, align, header, widths, heights, borders = 'all' } = block;
  const [merges, shading, formats, pictures] = [byRow(block.merges, rows.length), byRow(block.shading, rows.length), byRow(block.formats, rows.length), byRow(block.pictures, rows.length)];
  const covered: number[][] = rows.map(() => []);
  for (const { row, column, rows: tall, columns: wide } of block.merges ?? []) {
    for (let down = 0; down < tall; down++) for (let across = 0; across < wide; across++) if (down || across) covered[row + down].push(column + across);
  }
  const { look, cellLooks, placement } = block;
  // What a letter typed does not change: its rows are not drawn again for it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const looks = useMemo(() => cellStyles(block), [look, cellLooks, placement, block.borders, block.merges, rows.length, align.length]);
  const { padding } = look ?? {};
  const at = placedIn === undefined ? undefined : fieldPlace(placedIn).cell;
  const turns: readonly Turn[] = shift?.turns ?? [];
  const crossed = (row: number) => {
    if (!turns.length || !merges[row].length) return undefined;
    const counts = align.map(() => 0);
    for (const merge of merges[row]) counts[merge.column] = turns.filter(({ at: turn }) => turn > row && turn < row + merge.rows).length;
    return counts.some(Boolean) ? counts : undefined;
  };
  const line = (cells: readonly string[], row: number) => (
    <Row key={row} id={id} row={row} cells={cells} align={align} header={header && row === 0} height={heights?.[row] ?? null} covered={covered[row].join(' ')} merges={merges[row]} shading={shading[row]}
      formats={formats[row]} pictures={pictures[row]} host={host} words={words} options={options} editing={editing} placedIn={at?.row === row ? at.column : -1} placed={at?.row === row ? placed : 0} stretched={crossed(row)} looks={looks?.[row]} />
  );
  return (
    <div className="ne-table" data-block={id} data-placed={block.placement ? '' : undefined} data-boxes={block.placement?.boxes} data-look={look ? '' : undefined}
      style={{ ['--ne-columns' as string]: align.length, ...(block.placement && {
        width: `${block.placement.width}%`, marginLeft: `${block.placement.left}%`, marginRight: 'auto',
        '--ne-pad': `${block.placement.padding}mm`, '--ne-rule': block.placement.color ? '#' + block.placement.color : '#222',
        '--ne-valign': block.placement.middle ? 'middle' : 'top',
      }), ...(look && {
        ...(padding && { '--ne-cell-block': `${padding.top}mm ${padding.bottom}mm`, '--ne-cell-inline': `${padding.start}mm ${padding.end}mm` }), '--ne-valign': look.vertical ?? (block.placement?.middle ? 'middle' : 'top'),
      }), ...(shift?.push === undefined ? {} : { marginTop: shift.push }) }}>
      <table data-borders={borders} data-lined={isLined(block) ? '' : undefined}>
        <colgroup>{align.map((_, column) => <col key={column} style={{ width: `${widths?.[column] ?? 100 / align.length}%` }} />)}</colgroup>
        {header && <thead>{line(rows[0], 0)}</thead>}
        {/* One flat list: a row stays itself, and the keyboard in it, when a page comes to turn before it. */}
        <tbody>{rows.flatMap((cells, row) => {
          if (header && row === 0) return [];
          const turn = turns.find((item) => item.at === row);
          return turn ? [<tr key={`t${row}`} className="ne-turn" aria-hidden="true" style={{ height: turn.push }}><td colSpan={align.length} /></tr>, line(cells, row)] : [line(cells, row)];
        })}</tbody>
      </table>
    </div>
  );
});

/** In place of what this host cannot show: its type is said, its payload never. */
export const UnknownView = ({ id, type, messages, shift }: { id: string; type: string; messages: Pick<EditorMessages, 'unknownBlock'>; shift?: Shift }) => (
  <div className="ne-unknown" data-block={id} role="note" style={shift?.push === undefined ? undefined : { marginTop: shift.push }}>{messages.unknownBlock} <code dir="ltr">{type}</code></div>
);
