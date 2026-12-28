import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { LINE_HEIGHT } from '../clipboard/look';
import type { ReachedParagraph } from '../commands/commands';
import { languageOf, paragraphWay } from '../document/direction';
import { pageGeometry, paragraphIndents, type DocumentPage, type ParagraphLayout } from '../document/model';
import { PX_MM } from '../page/sheet';
import { outerIndent, type TextCommand } from '../text/edit';
import { Dialog } from './Dialog';
import type { EditorMessages } from './messages';
import { ParagraphPreview } from './ParagraphPreview';
import type { ContentOptions } from './TextContent';

type Change = Extract<TextCommand, { paragraph: unknown }>;
type Way = '' | keyof typeof LINE_HEIGHT | 'lines' | 'pt';
/** Word's « Special »: the first line further in than the others, or out of them. */
type Special = 'none' | 'first' | 'hanging';
/** Said of a choice the paragraphs do not share. */
const MIXED = 'mixed';
/** What each way of saying a line's height takes, and where a new one starts. */
const LIMITS = { lines: { min: 0.5, max: 5, parts: 100, start: 1.15 }, pt: { min: 1, max: 400, parts: 20, start: 14 } } as const;
const ROOM = { min: 0, max: 400 } as const;
/** Points in a centimetre, and what a first line begins with: Word's step. */
const PT_CM = 72 / 2.54;
const BY_CM = 1.27;
/** What writing keeps between a paragraph's indents, in centimetres, as on the ruler. */
const LEAST_LINE = 1;
/** Half of the last place shown: a limit reached on the ruler is not past it. */
const HAIR = 0.005;

/** A number as typed, « 1,5 » or « 1.5 », its sign as any keyboard or language writes it: null when it is none. */
const read = (text: string) => {
  const plain = text.replace(/[\u200e\u200f\u061c]/gu, '').replace('\u2212', '-').trim()
    .replace(/[٠-٩۰-۹]/gu, (digit) => String(digit.charCodeAt(0) & 15)).replace(/[,٫]/u, '.');
  const value = Number(plain);
  return plain && Number.isFinite(value) ? value : null;
};
const numberIn = (text: string, { min, max }: { min: number; max: number }, hair = 0) => {
  const value = read(text);
  return value !== null && value >= min - hair && value <= max + hair ? value : null;
};
const isWorded = ({ block, index }: ReachedParagraph) => /\S/u.test(block.paragraphs[index] ?? '');

/** Inner width in cm. Table cells have 1.5 mm padding per side and share
 * collapsed 1 px borders. A merged cell has only one pair of edges. */
function writingWidth(mm: number, paragraph?: ReachedParagraph) {
  if (!paragraph?.share) return mm / 10;
  const { share, borders } = paragraph;
  const edges = borders === 'none' || borders === 'rows' ? 0 : 1 + share;
  return Math.max(0, mm * share - 3 - edges / PX_MM) / 10;
}

/**
 * A paragraph's indents, the room before and after it and the height of its
 * lines, said exactly as in Word's paragraph dialog: one step to undo for all
 * of it. Of several paragraphs, only what is changed here is: a field they do
 * not share is empty, and each keeps its own until one is typed.
 */
export function ParagraphDialog({ paragraphs: reached, page, language, type, options, locale, accept, onSet, onCancel, messages: m }: {
  /** The paragraphs selected, as the dialog opens; none where a text would begin. */
  paragraphs: () => readonly ReachedParagraph[];
  page: DocumentPage; language: string;
  /** The document's own type and how its words are drawn, for the preview. */
  type: CSSProperties; options: Pick<ContentOptions, 'fonts' | 'math'>;
  locale: string;
  /** Whether the document takes it. */
  accept: (change: Change) => boolean;
  onSet: (change: Change) => void; onCancel: () => void; messages: EditorMessages;
}) {
  const form = useRef<HTMLFormElement>(null);
  // The way first, as the dialog opens: a phone's keyboard comes only for a number asked.
  useEffect(() => { form.current?.querySelector<HTMLSelectElement>('select[name=way]')?.focus(); }, []);
  const say = (value: number) => new Intl.NumberFormat(`${languageOf(locale)}-u-nu-latn`, { maximumFractionDigits: 2, useGrouping: false }).format(Math.round(value * 100) / 100 + 0);
  const [was] = useState(() => {
    const paragraphs = reached();
    // Said of the first with words, as the ruler does.
    const first = paragraphs.find(isWorded) ?? paragraphs[0];
    const layouts = paragraphs.map(({ block, index }): ParagraphLayout => block.layout?.find((item) => item.index === index) ?? {});
    // Where a text would begin: a paragraph of which nothing is said.
    if (!layouts.length) layouts.push({});
    const shared = <Value extends string>(valueOf: (layout: ParagraphLayout) => Value): Value | null => {
      const value = valueOf(layouts[0]);
      return layouts.every((layout) => valueOf(layout) === value) ? value : null;
    };
    const { width, margins } = pageGeometry(page);
    const mm = width - margins.left - margins.right;
    const rooms = layouts.map((layout, i) => {
      const item = paragraphs[i];
      const rtl = paragraphWay(layout.direction, item?.block.paragraphs[item.index] ?? '', language) === 'rtl';
      const { end, firstLine } = paragraphIndents(layout);
      return {
        most: writingWidth(mm, item) - LEAST_LINE,
        startMargin: item?.share ? 0 : (rtl ? margins.right : margins.left) / 10,
        endMargin: item?.share ? 0 : (rtl ? margins.left : margins.right) / 10,
        outer: outerIndent(layout) / PT_CM, end: end / PT_CM, by: Math.abs(firstLine) / PT_CM,
      };
    });
    const way = paragraphWay(first?.block.layout?.find((item) => item.index === first.index)?.direction, first?.block.paragraphs[first.index] ?? '', language);
    return {
      first, rightToLeft: way === 'rtl',
      rooms, writing: writingWidth(mm, first), margins,
      outer: shared((layout) => say(outerIndent(layout) / PT_CM)),
      end: shared((layout) => say(paragraphIndents(layout).end / PT_CM)),
      special: shared<Special>((layout) => { const { firstLine } = paragraphIndents(layout); return firstLine > 0 ? 'first' : firstLine < 0 ? 'hanging' : 'none'; }),
      by: shared((layout) => say(Math.abs(paragraphIndents(layout).firstLine) / PT_CM)),
      before: shared((layout) => say(layout.before ?? 0)),
      after: shared((layout) => say(layout.after ?? 0)),
      way: shared<Way>(({ spacing, lineSpacing }) => (lineSpacing ? ('pt' in lineSpacing ? 'pt' : 'lines') : spacing ?? '')),
      keep: shared<'on' | 'off'>((layout) => (layout.keepNext ? 'on' : 'off')),
      // A cell's rows go to a page whole: nothing to keep.
      kept: !paragraphs.some((item) => item.share),
      at: shared(({ lineSpacing }) => (lineSpacing ? say('pt' in lineSpacing ? lineSpacing.pt : lineSpacing.lines) : '')),
    };
  });
  // What is shown at first: nothing where they differ.
  const begun = { outer: was.outer ?? '', end: was.end ?? '', special: was.special ?? MIXED, by: was.by ?? '', before: was.before ?? '', after: was.after ?? '', way: was.way ?? MIXED, at: was.at ?? '', keep: was.keep ?? MIXED } as const;
  type Fields = { [Name in keyof typeof begun]: Name extends 'special' ? Special | typeof MIXED : Name extends 'way' ? Way | typeof MIXED : Name extends 'keep' ? 'on' | 'off' | typeof MIXED : string };
  const [now, setNow] = useState<Fields>(begun);
  const set = (change: Partial<Fields>) => setNow((last) => ({ ...last, ...change }));
  const touched = (...names: (keyof Fields)[]) => names.some((name) => now[name] !== begun[name]);

  // The room there is, in centimetres, the margins by the paragraph's sides; a cell's paragraph has its cell's, and no margins.
  const { writing, margins } = was;
  const beside = was.first?.share ? { left: 0, right: 0 } : { left: margins.left / 10, right: margins.right / 10 };
  const specialSaid = touched('special', 'by') && now.special !== MIXED;
  // Intersect the limits after accounting for each paragraph's own untouched
  // indents. Different paragraphs may have the largest end and first line.
  let minOuter = -Infinity, minEnd = -Infinity, maxOuter = Infinity, maxEnd = Infinity, maxBy = Infinity;
  for (const room of was.rooms) {
    const { startMargin, endMargin, most } = room;
    const startAt = (touched('outer') ? numberIn(now.outer, { min: -startMargin, max: most + endMargin }, HAIR) : null) ?? room.outer;
    const endAt = (touched('end') ? numberIn(now.end, { min: -endMargin, max: most + startMargin }, HAIR) : null) ?? room.end;
    const by = !specialSaid ? room.by : now.special === 'none' ? 0 : numberIn(now.by, { min: 0, max: most + startMargin + endMargin }, HAIR) ?? room.by;
    minOuter = Math.max(minOuter, -startMargin);
    minEnd = Math.max(minEnd, -endMargin);
    maxOuter = Math.min(maxOuter, most - endAt - by);
    maxEnd = Math.min(maxEnd, most - startAt - by);
    maxBy = Math.min(maxBy, most - startAt - endAt);
  }
  const upTo = (min: number, max: number) => ({ min, max: Math.max(min, Math.round(max * 100) / 100) });
  const limits = {
    outer: upTo(minOuter, maxOuter),
    end: upTo(minEnd, maxEnd),
    by: upTo(0, maxBy),
    before: ROOM, after: ROOM,
    at: now.way === 'lines' || now.way === 'pt' ? LIMITS[now.way] : { min: 0, max: 0 },
  };
  // Each field right on its own, said where it is not; one not touched is.
  const exact = now.way === 'lines' || now.way === 'pt' ? LIMITS[now.way] : null;
  const value = {
    outer: touched('outer') ? numberIn(now.outer, limits.outer, HAIR) : undefined,
    end: touched('end') ? numberIn(now.end, limits.end, HAIR) : undefined,
    by: !specialSaid ? undefined : now.special === 'none' ? 0 : numberIn(now.by, limits.by, HAIR),
    before: touched('before') ? numberIn(now.before, ROOM) : undefined,
    after: touched('after') ? numberIn(now.after, ROOM) : undefined,
    at: exact && touched('way', 'at') ? numberIn(now.at, exact) : undefined,
  };
  const right = Object.values(value).every((each) => each !== null);
  /** What is typed so far and right, for the preview as well as the document. */
  const change = useMemo((): Change => {
    const { way, special } = now;
    const height = exact && typeof value.at === 'number' ? Math.round(value.at * exact.parts) / exact.parts : null;
    const outer = typeof value.outer === 'number' ? { outer: value.outer * PT_CM } : {};
    const firstLine = typeof value.by === 'number' ? { firstLine: (special === 'hanging' ? -value.by : value.by) * PT_CM + 0 } : {};
    const indents = { ...outer, ...firstLine };
    return {
      paragraph: {
        ...(typeof value.end === 'number' ? { indentEnd: value.end * PT_CM } : {}),
        ...(typeof value.before === 'number' ? { before: value.before || undefined } : {}),
        ...(typeof value.after === 'number' ? { after: value.after || undefined } : {}),
        ...(way === MIXED || !touched('way', 'at') ? {}
          : way === 'lines' || way === 'pt' ? (height === null ? {} : { spacing: undefined, lineSpacing: way === 'lines' ? { lines: height } : { pt: height } })
          : { spacing: way === '' ? undefined : way, lineSpacing: undefined }),
        ...(touched('keep') ? { keepNext: now.keep === 'on' || undefined } : {}),
      },
      ...(Object.keys(indents).length ? { indents } : {}),
    };
  }, [now]);
  const taken = right && accept(change);

  const between = ({ min, max }: { min: number; max: number }) => m.between.replace('{min}', say(min)).replace('{max}', say(max));
  const field = (name: 'outer' | 'end' | 'by' | 'before' | 'after' | 'at', label: string, enabled = true) => {
    const wrong = value[name] === null;
    const mixed = was[name] === null && !touched(name);
    return (
      <label>{label}
        {/* A number pad has no minus: a field that takes one asks for the whole keyboard. */}
        <input type="text" inputMode={limits[name].min < 0 ? 'text' : 'decimal'} className="ne-number" name={name} dir="ltr" value={enabled ? now[name] : ''} placeholder={mixed && enabled ? '—' : undefined} autoComplete="off" disabled={!enabled} aria-invalid={wrong || undefined}
          title={enabled ? between(limits[name]) : undefined} onFocus={({ target }) => target.select()} onChange={({ target }) => set({ [name]: target.value })} />
        {wrong && <small role="alert">{between(limits[name])}</small>}
      </label>
    );
  };
  const [startSide, endSide] = was.rightToLeft ? [m.indentRight, m.indentLeft] : [m.indentLeft, m.indentRight];
  return (
    <Dialog title={m.paragraph} onCancel={onCancel}>
      <form ref={form} method="dialog" className="ne-paragraph" onSubmit={(event) => { event.preventDefault(); if (taken) onSet(change); }}>
        <fieldset className="ne-fields">
          <legend>{m.indents}</legend>
          {field('outer', `${startSide} (cm)`)}
          {field('end', `${endSide} (cm)`)}
          <label>{m.indentSpecial}<select name="special" value={now.special} onChange={({ target }) => {
            const special = target.value as Special;
            // One that begins: Word's usual length, where none is said.
            set({ special, by: special === 'none' ? '0' : read(now.by) ? now.by : say(BY_CM) });
          }}>
            {now.special === MIXED && <option value={MIXED} disabled>—</option>}
            <option value="none">{m.indentNone}</option><option value="first">{m.indentFirstLine}</option><option value="hanging">{m.indentHanging}</option>
          </select></label>
          {field('by', `${m.indentBy} (cm)`, now.special === 'first' || now.special === 'hanging')}
        </fieldset>
        <fieldset className="ne-fields">
          <legend>{m.paragraphSpacing}</legend>
          {field('before', `${m.spaceBefore} (pt)`)}
          {field('after', `${m.spaceAfter} (pt)`)}
          <label>{m.spacing}<select name="way" value={now.way} onChange={({ target }) => {
            const next = target.value as Way;
            // Another unit: its own usual value, not the last one's number.
            set({ way: next, ...(next === 'lines' || next === 'pt' ? { at: next === was.way && was.at ? was.at : say(LIMITS[next].start) } : { at: '' }) });
          }}>
            {now.way === MIXED && <option value={MIXED} disabled>—</option>}
            <option value="">{m.spacingAuto}</option><option value="compact">{m.compact}</option><option value="normal">{m.normal}</option><option value="airy">{m.airy}</option>
            <option value="lines">{m.lineMultiple}</option><option value="pt">{m.lineExactly}</option>
          </select></label>
          {field('at', now.way === 'pt' ? `${m.lineAt} (pt)` : m.lineAt, exact !== null)}
          {was.kept && <label><input type="checkbox" name="keep" checked={now.keep === 'on'} ref={(box) => { if (box) box.indeterminate = now.keep === MIXED; }} onChange={({ target }) => set({ keep: target.checked ? 'on' : 'off' })} />{m.keepNext}</label>}
        </fieldset>
        {was.first && (
          <ParagraphPreview paragraph={was.first} format={change} room={{ width: writing * 10, left: beside.left * 10, right: beside.right * 10 }} rightToLeft={was.rightToLeft} language={language} type={type} options={options} sample={m.sampleText} label={m.paragraphPreview} />
        )}
        <div><button type="button" onClick={onCancel}>{m.cancel}</button><button type="submit" className="ne-main" disabled={!taken}>{m.apply}</button></div>
      </form>
    </Dialog>
  );
}
