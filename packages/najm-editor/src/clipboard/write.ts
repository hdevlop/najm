import type { DocumentContent } from '../commands/content';
import { defined, resolveAsset, type EditorHost } from '../document/host';
import type { Block, CellPicture, ImageBlock, TableBlock, TextBlock, TextStyle } from '../document/model';
import { textOf } from '../document/text';
import { cellText, type CellPlace } from '../text/cells';
import { textPieces, type TextFragment } from '../text/edit';
import { HIGHLIGHT_CSS, SIZE_SCALE, indentCss, lineHeightOf } from './look';

/** What a copy gives other programs: plain words, and HTML that Word, a mail or another editor reads. */
export interface ClipboardText { plain: string; html: string }

/** `pt`: the document's own size, what « larger » is a share of elsewhere. `width`: the room its writing has on the page, in millimetres. */
export interface CopyMeasures { pt?: number; width?: number }

const escaped = (text: string) => text.replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');
const css = (rules: Record<string, string | false | undefined>) => {
  const said = Object.entries(rules).flatMap(([name, value]) => (value ? [`${name}:${value}`] : [])).join(';');
  return said && ` style="${escaped(said)}"`;
};

const spanStyle = ({ bold, italic, underline, strike, size, pt, font, color, highlight }: TextStyle, usual: number) => css({
  'font-weight': bold && 'bold', 'font-style': italic && 'italic', 'text-decoration': [underline && 'underline', strike && 'line-through'].filter(Boolean).join(' ') || undefined,
  'font-size': pt ? `${pt}pt` : size && size !== 'normal' && `${Math.round(usual * SIZE_SCALE[size] * 2) / 2}pt`,
  'font-family': font && `'${font}'`, color: color && `#${color}`, background: highlight && HIGHLIGHT_CSS[highlight],
});

function textHtml(fragment: TextFragment, usual: number): string {
  const value = textOf(fragment.paragraphs);
  const layouts = new Map(fragment.layout?.map((item) => [item.index, item]));
  let start = 0;
  let list: string | undefined;
  let html = '';
  fragment.paragraphs.forEach((paragraph, index) => {
    const layout = layouts.get(index) ?? { index };
    const { list: kind, title, direction, align, before, after, spacing, lineSpacing } = layout;
    const words = textPieces(fragment, { start, end: start + paragraph.length })
      .map((piece) => {
        const span = `<span${spanStyle(piece, usual)}>${escaped(value.slice(piece.start, piece.end)).replaceAll('\u2028', '<br>')}</span>`;
        // Word and the browsers read their own tags for what is under or over the line.
        return piece.script ? `<${piece.script}>${span}</${piece.script}>` : span;
      }).join('');
    start += paragraph.length + 1;
    const wanted = kind && (kind === 'number' ? 'ol' : 'ul');
    if (list !== wanted) html += `${list ? `</${list}>` : ''}${wanted ? `<${wanted}>` : ''}`;
    list = wanted;
    const tag = wanted ? 'li' : title ? 'h2' : 'p';
    // A list's items are set in by the list that holds them.
    const indents = wanted ? {} : indentCss(layout);
    html += `<${tag} dir="${direction ?? 'auto'}"${css({
      'text-align': align, 'margin-inline-start': indents.marginInlineStart, 'margin-inline-end': indents.marginInlineEnd, 'text-indent': indents.textIndent,
      'margin-top': before ? `${before}pt` : undefined, 'margin-bottom': after ? `${after}pt` : undefined, 'line-height': ((height) => (height === undefined ? undefined : `${height}`))(lineHeightOf({ spacing, lineSpacing })),
    })}>${words || '<br>'}</${tag}>`;
  });
  return html + (list ? `</${list}>` : '');
}

/** A picture at the size it is shown: Word reads the attributes, other editors the style. Cut sides come with it, for nothing cuts them elsewhere. */
function pictureHtml({ src, width, ratio, crop }: Pick<CellPicture, 'src' | 'width' | 'ratio'> & Pick<ImageBlock, 'crop'>, host: EditorHost) {
  const { left, top, right, bottom } = crop ?? { left: 0, top: 0, right: 0, bottom: 0 };
  const [whole, tall] = [(width * 100) / (100 - left - right), ((width / ratio) * 100) / (100 - top - bottom)];
  const [mm, pixels] = [(size: number) => `${Math.round(size * 10) / 10}mm`, (size: number) => Math.round((size * 96) / 25.4)];
  return `<img src="${escaped(resolveAsset(src, host) ?? '')}" alt="" width="${pixels(whole)}" height="${pixels(tall)}" style="width:${mm(whole)};height:${mm(tall)}">`;
}

function tableHtml(table: TableBlock, host: EditorHost, usual: number) {
  const cell = (at: CellPlace) => {
    const own = table.pictures?.filter((item) => item.row === at.row && item.column === at.column) ?? [];
    const line = (below: boolean) => {
      const shown = own.filter((picture) => Boolean(picture.below) === below);
      return shown.length ? `<p style="margin:0;text-align:${shown[0].align ?? table.align[at.column]}">${shown.map((picture) => pictureHtml(picture, host)).join('')}</p>` : '';
    };
    return line(false) + (table.rows[at.row][at.column] || !own.length ? textHtml(cellText(table, at), usual) : '') + line(true);
  };
  const rows = table.rows.map((cells, row) => `<tr>${cells.map((_, column) => {
    const merge = table.merges?.find((item) => row >= item.row && row < item.row + item.rows && column >= item.column && column < item.column + item.columns);
    if (merge && (merge.row !== row || merge.column !== column)) return '';
    const shade = table.shading?.find((item) => item.row === row && item.column === column)?.color;
    const tag = table.header && row === 0 ? 'th' : 'td';
    return `<${tag}${merge ? ` rowspan="${merge.rows}" colspan="${merge.columns}"` : ''}${css({ 'text-align': table.align[column], background: shade && `#${shade}` })}>${cell({ row, column })}</${tag}>`;
  }).join('')}</tr>`).join('');
  return `<table border="1" style="border-collapse:collapse">${rows}</table>`;
}

/** A text's words as they are typed: no list number or page, which are only drawn. */
const textPlain = (text: TextFragment) => textOf(text.paragraphs).replaceAll('\u2028', '\n');

/**
 * What a copy says to other programs. A host's block says what its definition
 * gives (`ExtensionDefinition.text`), its payload never.
 */
export function clipboardText({ blocks }: DocumentContent, host: EditorHost = {}, { pt = 12, width = 160 }: CopyMeasures = {}): ClipboardText {
  const read = (block: Block): ClipboardText => {
    switch (block.kind) {
      case 'text': return { plain: textPlain(block), html: textHtml(block satisfies TextBlock, pt) };
      case 'image': return { plain: '', html: `<p${css({ 'text-align': block.align })}>${pictureHtml({ ...block, width: (block.width / 100) * width }, host)}</p>` };
      case 'table': return { plain: block.rows.map((cells) => cells.map((cell) => cell.replace(/[\n\u2028]/gu, ' ')).join('\t')).join('\n'), html: tableHtml(block, host, pt) };
      case 'extension': {
        let plain = '';
        try { plain = defined(host.extensions, block.type)?.text?.(block.data) ?? ''; } catch { /* Said by nothing: a copy goes on without it. */ }
        return { plain, html: plain && textHtml({ paragraphs: plain.split('\n') }, pt) };
      }
    }
  };
  const all = blocks.map(read);
  return { plain: all.flatMap(({ plain }) => (plain ? [plain] : [])).join('\n'), html: `<div style="white-space:pre-wrap">${all.map(({ html }) => html).join('')}</div>` };
}
