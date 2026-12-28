import { strToU8 } from 'fflate';
import { LINE_HEIGHT } from '../clipboard/look';
import { pageGeometry, type DocumentPage, type TabStop, type TableBlock } from '../document/model';
import { RUNNING_MM } from '../page/sheet';
import { isQuarter, keptSides, type Turn } from '../document/plain';
import { directedRuns, mergedRuns, runProperties, textRun, type PictureRun, type Run, type RunStyle } from './runs';
import type { CellSides, TableLine } from '../document/model';
import { CELL_MM, EMU_MM, LINE_COLOR, LIST_EM, OWN, POINT_MM, SIZE_STYLES, WORD_LINE, halfPoints, twips } from './styles';
import { xmlText } from './xml';
import { pack } from './zip';

/**
 * A Word file written from paragraphs, tables and pictures. Only what they
 * hold is in it: no author, no date, no comment, no hidden words.
 */

type Side = 'left' | 'center' | 'right';
export type WordParagraph = {
  runs: Run[];
  rtl: boolean;
  /** As it shows on the page, whatever the paragraph's direction. */
  align?: Side | 'justify';
  style?: string;
  pageBreakBefore?: boolean; keepNext?: boolean;
  /** The height of its lines, as a page counts it (`LINE_HEIGHT`); `single`: Word's own, for a picture's. */
  line?: number | 'single';
  /** Said exactly, over `line`: Word's own lines, or points whatever the words' size. */
  lines?: number; exact?: number;
  /** In points. */
  before?: number; after?: number;
  /** A list of the file's (`Writer.list`), what its paragraphs are set in by, and where its marker stands from there. */
  list?: { id: number; left: number; first: number };
  /** In twips, on the sides of the paragraph's direction: from the line's start, from its end; its first line from the start (a list's marker, from where the list puts it). */
  indent?: number; end?: number; first?: number;
  /** Its tab stops, from the line's start in its direction, as the document says them. */
  tabs?: readonly TabStop[];
};
export type WordCell = { paragraphs: WordParagraph[]; width: number; span: number; vMerge?: 'restart' | 'continue'; shading?: string; lines?: CellSides<TableLine | null>; vertical?: 'top' | 'middle' | 'bottom' };
export type WordTable = { placement?: TableBlock['placement']; look?: TableBlock['look']; room: number; rows: WordCell[][]; widths: number[]; heights?: readonly (number | null)[]; borders: NonNullable<TableBlock['borders']>; header: boolean; rtl: boolean };
export type WordPicture = { bytes: Uint8Array; type: 'png' | 'jpeg'; /** To show a photograph kept on its side. */ turn?: Turn };

const MAIN = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const RELATED = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MATH = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing';
const ART = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const PICTURE = 'http://schemas.openxmlformats.org/drawingml/2006/picture';
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

/** Between a picture and the words beside it, in millimetres. */
const BESIDE_MM = 4;
/** What a page draws in its running lines. */
const RUNNING: RunStyle = { half: 17, color: '4b5563' };

const lines = (height: number) => Math.round((height / WORD_LINE) * 240);
const emu = (mm: number) => Math.max(1, Math.round(mm / EMU_MM));

export class Writer {
  private readonly pictures: WordPicture[] = [];
  private readonly lists: { kind: number; start: number }[] = [];
  private drawings = 0;
  private body = '';
  private head = '';

  header(write: () => void) {
    const body = this.body;
    this.body = '';
    write();
    this.head = this.body;
    this.body = body;
  }
  private readonly variables: [string, string][] = [];
  private readonly halves: ReturnType<typeof halfPoints>;

  constructor(private readonly usual: { font: string; pt: number }) { this.halves = halfPoints(usual.pt); }

  picture(picture: WordPicture) { return this.pictures.push(picture) - 1; }
  /** A list's paragraphs are set in by the width of so many letters, closer in a cell. */
  list(bullet: boolean, start = 1, cell = false) { const kind = (cell ? 2 : 0) + (bullet ? 1 : 0); return { id: this.lists.push({ kind, start }), left: this.levels[kind].left, first: -this.levels[kind].hanging }; }
  private get levels() {
    const em = (half: number, value: number) => twips((half / 2) * POINT_MM * value);
    return (['text', 'cell'] as const).flatMap((place) => [0, 1].map(() => ({ left: em(this.halves[place], LIST_EM[place].left), hanging: em(this.halves[place], LIST_EM[place].hanging) })));
  }

  private drawing({ picture: index, width, height, crop, wrap, foot, over, border }: PictureRun) {
    const id = ++this.drawings;
    const { turn } = this.pictures[index];
    // Word gives a turned picture's size, and what is cut from it, as before it was turned.
    const [cx, cy] = (isQuarter(turn) ? [height, width] : [width, height]).map(emu);
    const sides = crop && keptSides(crop, turn);
    const cut = sides ? `<a:srcRect ${(['left', 'top', 'right', 'bottom'] as const).map((side) => `${side[0]}="${Math.round(sides[side] * 1000)}"`).join(' ')}/>` : '';
    const beside = emu(BESIDE_MM);
    // The room of what is drawn over its edges.
    const edge = border ? Math.round((border.width / 2 + (border.shadow ? 5 : 0)) * 12_700) : 0;
    const size = `<wp:extent cx="${cx}" cy="${cy}"/><wp:effectExtent l="${edge}" t="${edge}" r="${edge}" b="${edge}"/>`;
    const line = border ? `<a:ln w="${Math.round(border.width * 12_700)}"><a:solidFill><a:srgbClr val="${border.color.toUpperCase()}"/></a:solidFill><a:miter lim="800000"/></a:ln>`
      + (border.shadow ? '<a:effectLst><a:outerShdw blurRad="50800" dist="38100" dir="2700000" algn="tl" rotWithShape="0"><a:srgbClr val="000000"><a:alpha val="43000"/></a:srgbClr></a:outerShdw></a:effectLst>' : '') : '';
    // Word places one turned a quarter by the frame it had before: it stays in its line.
    const low = foot && !wrap && !isQuarter(turn);
    // One turned a quarter is placed by the frame it had, around the same middle.
    const open = over
      ? `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id}" behindDoc="${over.layer === 'behind' ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/>`
        + `<wp:positionH relativeFrom="column"><wp:posOffset>${Math.round(over.x / EMU_MM)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${Math.round(over.y / EMU_MM)}</wp:posOffset></wp:positionV>${size}<wp:wrapNone/>`
      : wrap
      ? `<wp:anchor distT="0" distB="${emu(1)}" distL="${beside}" distR="${beside}" simplePos="0" relativeHeight="${id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0"><wp:simplePos x="0" y="0"/>`
        + `<wp:positionH relativeFrom="column"><wp:align>${wrap}</wp:align></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>${Math.round((cx - cy) / (isQuarter(turn) ? 2 : Infinity))}</wp:posOffset></wp:positionV>`
        + `${size}<wp:wrapSquare wrapText="bothSides"/>`
      : low ? `<wp:anchor distT="0" distB="0" distL="${beside}" distR="${beside}" simplePos="0" relativeHeight="${id}" behindDoc="0" locked="0" layoutInCell="1" allowOverlap="0"><wp:simplePos x="0" y="0"/>`
        + `<wp:positionH relativeFrom="margin"><wp:align>${foot}</wp:align></wp:positionH><wp:positionV relativeFrom="margin"><wp:align>bottom</wp:align></wp:positionV>${size}<wp:wrapTopAndBottom/>`
      : `<wp:inline distT="0" distB="0" distL="0" distR="0">${border ? size : `<wp:extent cx="${cx}" cy="${cy}"/>`}`;
    return `<w:r><w:drawing>${open}<wp:docPr id="${id}" name="Image ${id}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr>`
      + `<a:graphic><a:graphicData uri="${PICTURE}"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="image${index + 1}"/><pic:cNvPicPr/></pic:nvPicPr>`
      + `<pic:blipFill><a:blip r:embed="rIdImage${index + 1}"/>${cut}<a:stretch><a:fillRect/></a:stretch></pic:blipFill>`
      + `<pic:spPr><a:xfrm${turn ? `${turn.degrees ? ` rot="${turn.degrees * 60_000}"` : ''}${turn.mirrored ? ' flipH="1"' : ''}` : ''}><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${line}</pic:spPr>`
      + `</pic:pic></a:graphicData></a:graphic></wp:${over || wrap || low ? 'anchor' : 'inline'}></w:drawing></w:r>`;
  }

  private paragraphXml({ runs, rtl, align, style, pageBreakBefore, keepNext, line, lines: said, exact, before, after, list, indent, end, first, tabs }: WordParagraph) {
    let props = style ? `<w:pStyle w:val="${style}"/>` : '';
    if (keepNext) props += '<w:keepNext/>';
    if (pageBreakBefore) props += '<w:pageBreakBefore/>';
    if (list) props += `<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${list.id}"/></w:numPr>`;
    // Word's « left » and « right » are a right-to-left paragraph's start and end, as for its indents.
    if (tabs?.length) props += `<w:tabs>${tabs.map(({ at, kind, leader }) => `<w:tab w:val="${kind === 'start' ? 'left' : kind === 'end' ? 'right' : kind}"${leader ? ` w:leader="${leader}"` : ''} w:pos="${Math.round(at * 20)}"/>`).join('')}</w:tabs>`;
    if (rtl) props += '<w:bidi/>';
    const spacing = [
      before === undefined ? '' : `w:before="${Math.round(before * 20)}"`, after === undefined ? '' : `w:after="${Math.round(after * 20)}"`,
      exact !== undefined ? `w:line="${Math.round(exact * 20)}" w:lineRule="exact"`
        : said !== undefined ? `w:line="${Math.round(said * 240)}" w:lineRule="auto"`
          : line === undefined ? '' : `w:line="${line === 'single' ? 240 : lines(line)}" w:lineRule="auto"`,
    ].filter(Boolean).join(' ');
    if (spacing) props += `<w:spacing ${spacing}/>`;
    // In a paragraph from the right, Word's « left » and « right » are its start and its end, as `w:start` and `w:end` say.
    const hanging = first ? (list?.first ?? 0) + first : 0;
    const ind = [
      indent ? `w:left="${indent + (list?.left ?? 0)}"` : '', end ? `w:right="${end}"` : '',
      !first ? '' : hanging < 0 ? `w:hanging="${-hanging}"` : `w:firstLine="${hanging}"`,
    ].filter(Boolean).join(' ');
    if (ind) props += `<w:ind ${ind}/>`;
    if (align) {
      // In a paragraph from the right, Word's « left » is its start: the right of the page.
      const side = align === 'justify' ? 'both' : rtl && align !== 'center' ? (align === 'left' ? 'right' : 'left') : align;
      props += `<w:jc w:val="${side}"/>`;
    }
    // Word draws an item's number as its paragraph's mark is: as large as its first words, in their font, and bold with them.
    const lead = list && runs[0];
    if (lead && 'text' in lead) props += runProperties({ bold: lead.bold, half: lead.half, named: lead.named, font: lead.font });
    const words = mergedRuns(directedRuns(runs, rtl)).map((run) => {
      if ('math' in run) return `<m:oMath>${run.math}</m:oMath>`;
      if ('picture' in run) return this.drawing(run);
      return 'clear' in run ? '<w:r><w:br w:type="textWrapping" w:clear="all"/></w:r>' : textRun(run);
    }).join('');
    return `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ''}${words}</w:p>`;
  }

  paragraph(paragraph: WordParagraph) { this.body += this.paragraphXml(paragraph); }
  /** What `write` puts in the file, as one content control named and tagged; its value kept unseen, under `variable`. */
  kept({ name, tag, variable, value }: { name: string; tag: string; variable: string; value: string }, write: () => void) {
    this.body += `<w:sdt><w:sdtPr><w:alias w:val="${xmlText(name)}"/><w:tag w:val="${xmlText(tag)}"/></w:sdtPr><w:sdtContent>`;
    const at = this.body.length;
    write();
    if (this.body.length === at) this.body += '<w:p/>';
    this.body += '</w:sdtContent></w:sdt>';
    this.variables.push([variable, value]);
  }
  /** The empty line Word needs between two tables, and after a last one: as low as can be. */
  gap() { this.body += `<w:p><w:pPr><w:pStyle w:val="${OWN.gap}"/></w:pPr></w:p>`; }

  table({ rows, widths, placement, look, room, heights, borders, header, rtl }: WordTable) {
    const line = `w:val="single" w:sz="6" w:space="0" w:color="${placement?.color ?? LINE_COLOR}"`;
    const said = (own: TableLine | null | undefined) => (own ? `w:val="single" w:sz="${Math.round(own.width * 8)}" w:space="0" w:color="${own.color}"` : own === null ? 'w:val="nil"' : line);
    const drawn = (on: boolean, own?: TableLine) => said(on ? own : null);
    const [edge, side] = [borders !== 'none', borders === 'all' || borders === 'outside'].map((on) => drawn(on, look?.outside));
    const [across, down] = [borders === 'all' || borders === 'rows', borders === 'all'].map((on) => drawn(on, look?.inside));
    const margin = { top: placement?.padding ?? CELL_MM, start: CELL_MM, bottom: placement?.padding ?? CELL_MM, end: CELL_MM, ...look?.padding };
    // Word's left is where the columns begin, whatever their direction.
    const names = [['top', 'top'], ['left', 'start'], ['bottom', 'bottom'], ['right', 'end']] as const;
    const props = `${rtl ? '<w:bidiVisual/>' : ''}<w:tblW w:w="${twips(widths.reduce((sum, width) => sum + width, 0))}" w:type="dxa"/>`
      + (placement ? `<w:tblInd w:type="dxa" w:w="${twips(room * (rtl ? 100 - placement.left - placement.width : placement.left) / 100)}"/>` : '')
      + `<w:tblBorders><w:top ${edge}/><w:left ${side}/><w:bottom ${edge}/><w:right ${side}/><w:insideH ${across}/><w:insideV ${down}/></w:tblBorders><w:tblLayout w:type="fixed"/>`
      + `<w:tblCellMar>${names.map(([name, at]) => `<w:${name} w:w="${twips(margin[at])}" w:type="dxa"/>`).join('')}</w:tblCellMar>`;
    const written = rows.map((cells, index) => {
      const height = heights?.[index];
      const rowProps = (height ? `<w:trHeight w:val="${twips(height)}" w:hRule="atLeast"/>` : '') + (header && index === 0 ? '<w:tblHeader/>' : '');
      const inside = cells.map(({ paragraphs, width, span, vMerge, shading, lines, vertical = look?.vertical ?? (placement?.middle ? 'middle' : 'top') }) => `<w:tc><w:tcPr><w:tcW w:w="${twips(width)}" w:type="dxa"/>${span > 1 ? `<w:gridSpan w:val="${span}"/>` : ''}`
        + `${vMerge ? `<w:vMerge${vMerge === 'restart' ? ' w:val="restart"' : ''}/>` : ''}${lines ? `<w:tcBorders>${names.map(([name, at]) => (lines[at] === undefined ? '' : `<w:${name} ${said(lines[at])}/>`)).join('')}</w:tcBorders>` : ''}${shading ? `<w:shd w:val="clear" w:color="auto" w:fill="${shading.toUpperCase()}"/>` : ''}${vertical === 'top' ? '' : `<w:vAlign w:val="${vertical === 'middle' ? 'center' : vertical}"/>`}</w:tcPr>`
        + `${paragraphs.map((paragraph) => this.paragraphXml(paragraph)).join('')}</w:tc>`).join('');
      return `<w:tr>${rowProps ? `<w:trPr>${rowProps}</w:trPr>` : ''}${inside}</w:tr>`;
    }).join('');
    this.body += `<w:tbl><w:tblPr>${props}</w:tblPr><w:tblGrid>${widths.map((width) => `<w:gridCol w:w="${twips(width)}"/>`).join('')}</w:tblGrid>${written}</w:tbl>`;
  }

  /** A running line: the top one in the middle; the foot's words where a line starts and the page's number at its end, or in the middle alone. */
  private running(part: 'hdr' | 'ftr', text: string, rtl: boolean, page: DocumentPage, width: number) {
    const words = (value: string) => directedRuns([{ text: value, ...RUNNING, ...(/\p{Script=Arabic}|\p{Script=Hebrew}/u.test(value) ? { rtl: true } : {}) }], rtl).map((run) => ('text' in run ? textRun(run) : '')).join('');
    const props = runProperties(RUNNING);
    const mark = (type: string) => `<w:r>${props}<w:fldChar w:fldCharType="${type}"/></w:r>`;
    const code = (value: string) => `<w:r>${props}<w:instrText xml:space="preserve">${xmlText(value)}</w:instrText></w:r>`;
    const field = (name: string) => `${mark('begin')}${code(` ${name} `)}${mark('separate')}${textRun({ text: '1', ...RUNNING })}${mark('end')}`;
    let number = '';
    if (part === 'ftr' && page.numbers !== 'none') {
      const both = (slash: string) => `${field('PAGE')}${slash}${field('NUMPAGES')}`;
      const slash = ' / ';
      if (page.numbers === 'number') number = field('PAGE');
      else if (page.numbers === 'total') number = both(textRun({ text: slash, ...RUNNING }));
      // Nothing said: « 1 / 3 » past one page only, by Word's own condition.
      else number = `${mark('begin')}${code(' IF ')}${field('NUMPAGES')}${code(' > 1 "')}${both(code(slash))}${code('" "" ')}${mark('separate')}${mark('end')}`;
      // « 1 / 3 » is read in that order in a line from the right too.
      if (rtl) number = `<w:bdo w:val="ltr">${number}</w:bdo>`;
    }
    const apart = Boolean(text && number);
    const layout = `<w:pPr>${apart ? `<w:tabs><w:tab w:val="right" w:pos="${twips(width)}"/></w:tabs>` : ''}${rtl && text ? '<w:bidi/>' : ''}<w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/>${part === 'hdr' || !text ? '<w:jc w:val="center"/>' : ''}</w:pPr>`;
    return `${HEAD}<w:${part} xmlns:w="${MAIN}"><w:p>${layout}${text ? words(text) : ''}${apart ? `<w:r>${props}<w:tab/></w:r>` : ''}${number}</w:p></w:${part}>`;
  }

  /** The file. `rtl`: its language goes from the right; `headerRtl`: so do its header's words. `firstHeader`: its first page has its header. */
  build({ page, language, rtl, headerRtl, title, firstHeader }: { page: DocumentPage; language: string; rtl: boolean; headerRtl: boolean; title?: string; firstHeader: boolean }): Uint8Array {
    const { width, height, margins, textWidth } = pageGeometry(page);
    const turned = page.orientation === 'landscape';
    const foot = Boolean(page.footer) || page.numbers !== 'none';
    const spaces = `xmlns:w="${MAIN}" xmlns:r="${RELATED}" xmlns:m="${MATH}" xmlns:wp="${DRAWING}" xmlns:a="${ART}" xmlns:pic="${PICTURE}"`;
    const apart = Boolean(this.head || page.header) && !firstHeader;
    // The foot is the first page's too, where the header is not: Word keeps a first page's lines apart.
    const runners = [
      ...(this.head || page.header ? [{ name: 'header1', kind: 'header', on: 'default', xml: this.head ? `${HEAD}<w:hdr ${spaces}>${this.head}<w:p/></w:hdr>` : this.running('hdr', page.header ?? '', headerRtl, page, textWidth) }] : []),
      ...(foot ? ['default', ...(apart ? ['first'] : [])].map((on, index) => ({ name: `footer${index + 1}`, kind: 'footer', on, xml: this.running('ftr', page.footer ?? '', rtl, page, textWidth) })) : []),
    ];
    const section = `<w:sectPr>${runners.map(({ name, kind, on }) => `<w:${kind}Reference w:type="${on}" r:id="rId_${name}"/>`).join('')}`
      + `<w:pgSz w:w="${twips(width)}" w:h="${twips(height)}"${turned ? ' w:orient="landscape"' : ''}/>`
      + `<w:pgMar ${(['top', 'right', 'bottom', 'left'] as const).map((side) => `w:${side}="${twips(margins[side])}"`).join(' ')} w:header="${twips(page.headerOffset ?? RUNNING_MM.edge)}" w:footer="${twips(RUNNING_MM.edge)}" w:gutter="0"/>`
      + (page.frame ? `<w:pgBorders w:offsetFrom="page">${['top', 'left', 'bottom', 'right'].map(side => `<w:${side} w:val="${page.frame!.double ? 'double' : 'single'}" w:sz="${Math.round(page.frame!.width * 8)}" w:space="${Math.round(page.frame!.inset)}" w:color="${page.frame!.color}"/>`).join('')}</w:pgBorders>` : '')
      + `${apart ? '<w:titlePg/>' : ''}${rtl ? '<w:bidi/>' : ''}</w:sectPr>`;
    const size = (half: number) => `<w:sz w:val="${half}"/><w:szCs w:val="${half}"/>`;
    const { text, title: heading, cell } = this.halves;
    const style = (type: 'paragraph' | 'character', id: string, name: string, more = '') => `<w:style w:type="${type}" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/>${type === 'paragraph' ? '<w:basedOn w:val="Normal"/>' : ''}${more}</w:style>`;
    const cellLine = `<w:spacing w:line="${lines(1.4)}" w:lineRule="auto"/>`;
    const font = xmlText(this.usual.font);
    const said = language === 'und' ? '' : `<w:lang ${rtl ? `w:bidi="${xmlText(language)}"` : `w:val="${xmlText(language)}"`}/>`;
    const styles = `${HEAD}<w:styles xmlns:w="${MAIN}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${font}" w:hAnsi="${font}" w:eastAsia="${font}" w:cs="${font}"/>${size(text)}${said}</w:rPr></w:rPrDefault>`
      + `<w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="${lines(LINE_HEIGHT.normal)}" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>`
      + '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>'
      + `<w:style w:type="paragraph" w:styleId="${OWN.title}"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/>${size(heading)}</w:rPr></w:style>`
      + style('paragraph', OWN.document, 'Najm Document')
      + style('paragraph', OWN.cell, 'Najm Cell', `<w:pPr>${cellLine}</w:pPr><w:rPr>${size(cell)}</w:rPr>`)
      + style('paragraph', OWN.cellTitle, 'Najm Cell Title', `<w:pPr>${cellLine}<w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/>${size(Math.round(cell * (heading / text)))}</w:rPr>`)
      + style('paragraph', OWN.gap, 'Najm Gap', `<w:pPr><w:spacing w:before="0" w:after="0" w:line="${twips(CELL_MM)}" w:lineRule="exact"/></w:pPr><w:rPr>${size(4)}</w:rPr>`)
      + Object.entries(SIZE_STYLES).map(([name, id]) => style('character', id, `Najm ${name}`)).join('')
      + '<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/></w:tblPr></w:style></w:styles>';

    const numbering = `${HEAD}<w:numbering xmlns:w="${MAIN}">`
      + this.levels.map(({ left, hanging }, kind) => `<w:abstractNum w:abstractNumId="${kind}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="${kind % 2 ? 'bullet' : 'decimal'}"/>`
        + `<w:lvlText w:val="${kind % 2 ? '•' : '%1.'}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${left}" w:hanging="${hanging}"/></w:pPr></w:lvl></w:abstractNum>`).join('')
      + this.lists.map(({ kind, start }, index) => `<w:num w:numId="${index + 1}"><w:abstractNumId w:val="${kind}"/>${kind % 2 ? '' : `<w:lvlOverride w:ilvl="0"><w:startOverride w:val="${start}"/></w:lvlOverride>`}</w:num>`).join('') + '</w:numbering>';
    const settings = `${HEAD}<w:settings xmlns:w="${MAIN}"><w:defaultTabStop w:val="709"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat>`
      + (this.variables.length ? `<w:docVars>${this.variables.map(([name, value]) => `<w:docVar w:name="${xmlText(name)}" w:val="${xmlText(value)}"/>`).join('')}</w:docVars>` : '') + '</w:settings>';

    const media = this.pictures.map(({ bytes, type }, index) => ({ name: `media/image${index + 1}.${type}`, bytes }));
    const parts = [{ id: 'rIdStyles', kind: 'styles' }, { id: 'rIdNumbering', kind: 'numbering' }, { id: 'rIdSettings', kind: 'settings' }];
    const relation = (id: string, type: string, target: string) => `<Relationship Id="${id}" Type="${type}" Target="${target}"/>`;
    const relations = (items: string) => `${HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items}</Relationships>`;
    const word = (name: string, kind: string) => `<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${kind}+xml"/>`;
    const types = `${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>`
      + `<Default Extension="png" ContentType="image/png"/><Default Extension="jpeg" ContentType="image/jpeg"/>${word('document', 'document.main')}${parts.map(({ kind }) => word(kind, kind)).join('')}${runners.map(({ name, kind }) => word(name, kind)).join('')}`
      + `${title ? '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' : ''}</Types>`;
    // The file's title when it has one, and nothing about who wrote it.
    const core = `${HEAD}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${xmlText(title ?? '')}</dc:title></cp:coreProperties>`;
    return pack({
      '[Content_Types].xml': strToU8(types),
      '_rels/.rels': strToU8(relations(relation('rId1', `${RELATED}/officeDocument`, 'word/document.xml') + (title ? relation('rId2', 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', 'docProps/core.xml') : ''))),
      ...(title ? { 'docProps/core.xml': strToU8(core) } : {}),
      'word/document.xml': strToU8(`${HEAD}<w:document ${spaces}><w:body>${this.body || '<w:p/>'}${section}</w:body></w:document>`),
      'word/styles.xml': strToU8(styles), 'word/numbering.xml': strToU8(numbering), 'word/settings.xml': strToU8(settings),
      'word/_rels/document.xml.rels': strToU8(relations([
        ...parts.map(({ id, kind }) => relation(id, `${RELATED}/${kind}`, `${kind}.xml`)), ...runners.map(({ name, kind }) => relation(`rId_${name}`, `${RELATED}/${kind}`, `${name}.xml`)),
        ...media.map(({ name }, index) => relation(`rIdImage${index + 1}`, `${RELATED}/image`, name)),
      ].join(''))),
      ...(this.head ? { 'word/_rels/header1.xml.rels': strToU8(relations(media.map(({ name }, index) =>
        this.head.includes(`r:embed="rIdImage${index + 1}"`) ? relation(`rIdImage${index + 1}`, `${RELATED}/image`, name) : '').join(''))) } : {}),
      ...Object.fromEntries(runners.map(({ name, xml }) => [`word/${name}.xml`, strToU8(xml)])),
      ...Object.fromEntries(media.map(({ name, bytes }) => [`word/${name}`, bytes])),
    });
  }
}
