import type { DocumentContent } from '../../commands/content';
import type { Block, ParagraphLayout, TextBlock, TextRun, TextStyle } from '../../document/model';
import { valueOf } from '../../document/selection';
import { cellText, withCellText } from '../../text/cells';

/**
 * A paste « with the destination's formatting », as Word's « Merge
 * formatting »: the words keep their emphasis (bold, italic, underline, struck
 * through, under or over the line), their
 * lists, indents and direction, and take the font, size and colour of where
 * they go. Tables and pictures stay as they are, their words likewise.
 */
const EMPHASIS = ['bold', 'italic', 'underline', 'strike', 'script'] as const;
/** What the words take from where they go. */
export const lookOf = ({ font, pt, size, color }: TextStyle): TextStyle => ({ ...(font ? { font } : {}), ...(pt ? { pt } : {}), ...(size ? { size } : {}), ...(color ? { color } : {}) });
const emphasisOf = (run: TextStyle): TextStyle => Object.fromEntries(EMPHASIS.filter((name) => run[name]).map((name) => [name, run[name]]));
const styleOf = ({ start: _start, end: _end, ...style }: TextRun): TextStyle => style;
const same = (a: TextStyle, b: TextStyle) => JSON.stringify(Object.entries(a).sort()) === JSON.stringify(Object.entries(b).sort());

/** The runs of a text of `length`: each piece its emphasis over `look`. */
function restyle(runs: readonly TextRun[] = [], length: number, look: TextStyle): TextRun[] {
  const cuts = [...new Set([0, length, ...runs.flatMap(({ start, end }) => [start, end])])].filter((at) => at >= 0 && at <= length).sort((a, b) => a - b);
  const out: TextRun[] = [];
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [start, end] = [cuts[i], cuts[i + 1]];
    const over = runs.find((run) => run.start <= start && run.end >= end);
    const style = { ...look, ...(over ? emphasisOf(over) : {}) };
    if (!Object.keys(style).length) continue;
    const last = out.at(-1);
    if (last && last.end === start && same(styleOf(last), style)) last.end = end;
    else out.push({ ...style, start, end });
  }
  return out;
}

/** What a paragraph keeps: its list, indents, direction and place on the pages; not its title, alignment or line spacing. */
const kept = ({ list, indent, indentStart, indentEnd, firstLine, direction, pageBreak, keepNext, annotations }: ParagraphLayout) => ({
  ...(list ? { list } : {}), ...(indent ? { indent } : {}), ...(indentStart ? { indentStart } : {}), ...(indentEnd ? { indentEnd } : {}), ...(firstLine ? { firstLine } : {}),
  ...(direction ? { direction } : {}), ...(pageBreak ? { pageBreak } : {}), ...(keepNext ? { keepNext } : {}), ...(annotations ? { annotations } : {}),
});

function restyleText(block: TextBlock, look: TextStyle): TextBlock {
  const { runs: _runs, layout: _layout, ...rest } = block;
  const runs = restyle(block.runs, valueOf(block).length, look);
  const layout = (block.layout ?? []).map(({ index, ...each }) => ({ index, ...kept(each) })).filter((each) => Object.keys(each).length > 1);
  return { ...rest, ...(runs.length ? { runs } : {}), ...(layout.length ? { layout } : {}) };
}

/** The blocks as they would be written where they go, `look` being the caret's. */
export function withDestinationLook(content: DocumentContent, look: TextStyle): DocumentContent {
  const blocks = content.blocks.map((block): Block => {
    if (block.kind === 'text') return restyleText(block, look);
    if (block.kind !== 'table') return block;
    let table = block;
    block.rows.forEach((row, r) => row.forEach((_, c) => { table = withCellText(table, { row: r, column: c }, restyleText(cellText(table, { row: r, column: c }), look)); }));
    return table;
  });
  return { ...content, blocks };
}
