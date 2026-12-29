import { applyCommand, countSelection, selectionState, type CommandResult, type DocumentOperation, type EditorCommand, type Refusal } from '../commands/commands';
import { pictureState, tableState, type PictureState, type TableState } from '../commands/objects';
import { checkDocument } from '../document/check';
import { defined, randomId, sameJson, type EditorHost } from '../document/host';
import type { Block, EditorDocument, Json, TableBlock, TextStyle } from '../document/model';
import {
  caretAt, flowOf, isCellSelection, isGapSelection, isPictureSelection, isRangeSelection, isTextSelection, piecesOf, rangeIn, settleSelection, stepSelection, textAt, valueOf,
  type CellSelection, type DocumentSelection, type GapSelection, type RangeSelection, type TextSelection,
} from '../document/selection';
import { paragraphStart } from '../document/text';
import { EMPTY_HISTORY, recordStep, redoStep, sameSelection, undoStep, type DocumentHistory, type HistoryStep } from '../history/history';
import { cellText, wholeCells, type CellPlace } from '../text/cells';
import { changeStyle, isCharacterCommand, nextStyle, presetStyle, textState, wholePreset, type ParagraphStyle, type TextCommand, type TextRange, type TextState } from '../text/edit';
import { blocksOn } from './measure';
import { placeRange } from './selection';

export type DocumentChange = {
  operation: DocumentOperation | 'undo' | 'redo';
  /** The document it was made from: the very one the host gave or accepted last. */
  base: EditorDocument;
  /** Where the selection goes in the new document. */
  selection: DocumentSelection | null;
  /** Names writing that may go on, for a host that keeps the steps itself: changes of one name, soon after one another, are one step. */
  typing?: string;
};

/** The steps a host keeps itself, as those of several documents edited together: the editor asks, and the host gives another `value`. */
export interface HostHistory { undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean }
export interface HistoryOptions {
  /** How many steps can be undone: 100. */
  steps?: number;
  /** How long a pause, in milliseconds, ends the writing undone at once: 1000. */
  pause?: number;
  /** Steps kept from before (`openHistory`), read once, when the editor is mounted. */
  start?: DocumentHistory | null;
}

/** What a bar shows of an editor. */
export interface EditorState {
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selection: DocumentSelection | null;
  /** The formatting of the selection, or of the next words typed; null with no words or place for them selected. */
  text: TextState | null;
  /** What is taken, when it is more than words of one text. */
  selected: ReturnType<typeof countSelection> | null;
  /** The table the selection is in, or is; its cells, sizes and look. */
  table: TableState | null;
  /** The picture selected, on the page or in a cell. */
  picture: PictureState | null;
  /** How many pages the document has; null where it is shown as one sheet. */
  pages: number | null;
  /** The block of the host's selected alone, or the one the text written in goes with (`goesWith`), when the host knows it. */
  extension: { blockId: string; type: string; data: Json } | null;
  /** `text` is that of words typed in a field of the host's own (`words`): their formatting alone, no paragraph's. `ranged`: some are selected. */
  hosted?: { ranged: boolean };
}

/**
 * Words being typed in a field of the host's own, inside one of its blocks:
 * a question's words, a label. While the host gives them, the tools for words
 * (font, size, colours, B, I, U, the painter, the clipboard) show their
 * formatting and act on them, as on the document's; the paragraph's do not.
 * What is done with a command is the host's: nothing of it enters the
 * document or its steps.
 */
export interface HostWords {
  /** The formatting all the words selected share, or the caret's; `mixed` and `mixedSize` as in the document. */
  text: Pick<TextState, 'style' | 'mixed' | 'mixedSize'>;
  /** Whether words are selected, to cut, copy and paint. */
  ranged: boolean;
  /** A command on words: `toggle`, `size`, `pt`, `font`, `color`, `highlight`, `clear` or `style`. False when nothing changed. */
  format: (command: TextCommand) => boolean;
  /** Typed over what is selected, from the clipboard's words. */
  insert: (text: string) => void;
  /** The keyboard back in the field, its words selected as they were. */
  focus: () => void;
}

/** A place on the sheet: a block, or where a text can begin beside what is none. */
export type SheetItem = { kind: 'block'; block: Block; locked: boolean; listFrom: number } | { kind: 'gap'; id: string; before: string | null };

export type SessionOptions = {
  onChange?: (document: EditorDocument, change: DocumentChange) => void | boolean;
  onRefused?: (refusal: Refusal) => void;
  host: EditorHost;
  readOnly: boolean;
  history: HistoryOptions | HostHistory;
  /** The styles of paragraph offered: Enter at the end of a paragraph in one goes on in the one it names next. */
  styles?: readonly ParagraphStyle[];
};
const hostHistory = (history: SessionOptions['history']) => ('undo' in history ? history : null);
export const whole = (blockId: string): RangeSelection => ({ anchor: { blockId, whole: true }, focus: { blockId, whole: true } });

/** The block of the host's a selection takes alone and whole. */
function extensionAt({ blocks }: EditorDocument, selection: DocumentSelection | null, host: EditorHost): EditorState['extension'] {
  const beside = (blockId: string) => host.goesWith?.(blockId, { blocks }) ?? null;
  const at = (point: RangeSelection['anchor']) => (point.whole ? point.blockId : beside(point.blockId));
  const id = isRangeSelection(selection) ? (at(selection.anchor) === at(selection.focus) ? at(selection.anchor) : null)
    : isTextSelection(selection) && !selection.cell ? beside(selection.blockId) : null;
  const block = id === null ? undefined : blocks.find((item) => item.id === id);
  if (block?.kind !== 'extension' || defined(host.extensions, block.type)?.version !== block.version) return null;
  return { blockId: block.id, type: block.type, data: block.data };
}

/** The name of the place a text is written in: its block's, and the cell's in a table. */
export const fieldId = (blockId: string, cell?: CellPlace) => (cell ? `${blockId}\0${cell.row}:${cell.column}` : blockId);
export function fieldPlace(id: string): { blockId: string; cell?: CellPlace } {
  const at = id.lastIndexOf('\0');
  if (at < 0) return { blockId: id };
  const [row, column] = id.slice(at + 1).split(':').map(Number);
  return { blockId: id.slice(0, at), cell: { row, column } };
}

/** The cells between two, joined ones whole. */
export const areaOf = (table: TableBlock, a: CellPlace, b: CellPlace) =>
  wholeCells(table, { row: Math.min(a.row, b.row), column: Math.min(a.column, b.column), rows: Math.abs(a.row - b.row) + 1, columns: Math.abs(a.column - b.column) + 1 });

/**
 * One mounted editor's own state: the document it last agreed on with its
 * host, its selection, its history and the style waiting for the next word.
 * Two editors share nothing, whatever documents they show.
 */
export class EditorSession {
  /** The document the host gave, or accepted. */
  document: EditorDocument;
  selection: DocumentSelection | null = null;
  /** Whether `document` was found right: nothing is made from one that was not. */
  right = false;
  /** The host `document` was found right for: another one checks it again, its rules may not be the same. */
  checkedWith: EditorHost | null = null;
  /** Which document it is, as the host names it: another one shares nothing with this one. */
  private documentId: string | undefined;
  private named = false;
  /**
   * Counts the documents taken from outside, each with a history of its own: what was asked in
   * one (a dialog, a paste, an extension's late update) goes nowhere else.
   */
  generation = 0;
  /** False once its editor is gone: what is asked of it after, as by an answer that came late, changes nothing and tells no host. */
  attached = true;
  /**
   * Counts the times the editor itself put the selection somewhere, and the
   * text it put it in. What the browser selected is never put back: it may
   * have selected something else since.
   */
  placed = 0;
  placedIn?: string;
  /** What it was put in is to take the focus. */
  wantsFocus = false;
  /** The places to write now on the sheet, by the id of their text. */
  readonly fields = new WeakMap<Element, string>();
  /** And each text's place. */
  readonly places = new Map<string, HTMLElement>();
  /** Where the keyboard is while more than words of one text are selected. */
  holder: HTMLElement | null = null;
  /** How many pages it is shown on. */
  pages: number | null = null;
  /** The browser is writing in a field by itself (an accent, Arabic suggestions, a phone's keyboard). */
  composing = false;
  /** The selection is being taken further by touch: a tap on the sheet brings its end there. */
  touching = false;
  /** The cells selected, from the one it began at to the one it was brought to. */
  private span: { blockId: string; from: CellPlace; to: CellPlace } | null = null;
  private history: DocumentHistory;
  private pending?: TextStyle;
  /** A change the host took without its value being back yet, and what to go back to if it never comes. */
  private awaited: { document: EditorDocument; history: DocumentHistory; selection: DocumentSelection | null } | null = null;
  private readonly gapIds = new Map<string, string>();

  constructor(document: EditorDocument, public options: SessionOptions, private readonly render: () => void) {
    this.document = document;
    this.history = ('start' in options.history && options.history.start) || EMPTY_HISTORY;
  }

  // ---- The host's document --------------------------------------------------

  /** The value just shown. Like a controlled field's, it is the host's word: a change it did not keep is undone here too. */
  sync(value: EditorDocument, right: boolean, host: EditorHost, documentId?: string) {
    const { awaited } = this;
    // Another document by its name: nothing of the last one goes on in it.
    const another = this.named && documentId !== this.documentId;
    this.named = true;
    this.documentId = documentId;
    this.right = right;
    this.checkedWith = right ? host : null;
    // A field that was not drawn does not take the focus later.
    this.wantsFocus = false;
    this.awaited = null;
    if (value === this.document && !another) return;
    const focused = this.focused();
    if (!another && awaited && value === awaited.document) {
      ({ document: this.document, history: this.history, selection: this.selection } = awaited);
    } else {
      // The same said again, by a host that keeps its documents in another form. Without a
      // `documentId`, the same words are taken for the same document: only its name tells a copy apart.
      const same = !another && right && sameJson(value, this.document);
      this.document = value;
      if (same) return;
      this.history = EMPTY_HISTORY;
      this.generation++;
      this.selection = right && !another ? settleSelection(value, this.selection, this.options.host) : null;
    }
    this.pending = undefined;
    this.place();
    this.wantsFocus = focused;
    this.render();
  }

  /** Whether the keyboard writes in this document now. */
  private focused() {
    const active = this.holder?.ownerDocument.activeElement;
    return Boolean(active && (active === this.holder || this.fields.has(active)));
  }

  private place() {
    this.placed++;
    this.placedIn = this.fieldOf(this.selection);
    if (!isRangeSelection(this.selection) && !isCellSelection(this.selection)) this.touching = false;
  }

  private apply(document: EditorDocument, change: Omit<DocumentChange, 'base'>, history: (now: HistoryStep) => DocumentHistory) {
    const { onChange } = this.options;
    if (!this.attached) return false;
    const now = { document: this.document, selection: this.selection };
    if (onChange?.(document, { ...change, base: now.document }) === false) return false;
    this.awaited ??= { ...now, history: this.history };
    this.history = history(now);
    this.document = document;
    this.selection = change.selection;
    this.place();
    this.wantsFocus = true;
    this.render();
    return true;
  }

  refuse({ reason, problems }: Refusal) { this.options.onRefused?.({ reason, problems }); }

  // ---- What is on the sheet -------------------------------------------------

  /** The blocks in order, with a place to write wherever no text is beside what is none, and in an empty document. */
  items({ blocks }: EditorDocument): SheetItem[] {
    const { host, readOnly } = this.options;
    const ids = new Set(blocks.map((block) => block.id));
    const items: SheetItem[] = [];
    let written = false;
    const gap = (before: Block | undefined) => {
      if (written || readOnly) return;
      const last = items.at(-1);
      const place = last?.kind === 'block' ? last.block.id : '';
      // The id the text will have once something is written there: its field stays the same one.
      let id = this.gapIds.get(place);
      if (!id || ids.has(id)) this.gapIds.set(place, id = (host.newId ?? randomId)());
      items.push({ kind: 'gap', id, before: before?.id ?? null });
    };
    for (const item of blocksOn({ blocks }, host)) {
      const text = item.block.kind === 'text' && !item.locked;
      if (!text) gap(item.block);
      items.push({ kind: 'block', ...item });
      written = text;
    }
    gap(undefined);
    return items;
  }

  private gaps() { return this.items(this.document).flatMap((item) => (item.kind === 'gap' ? [item] : [])); }

  /** The field a selection is in, by its id; none for one that is in no single text. */
  fieldOf(selection: DocumentSelection | null): string | undefined {
    if (isTextSelection(selection)) return fieldId(selection.blockId, selection.cell);
    return isGapSelection(selection) ? this.gaps().find((gap) => gap.before === selection.before)?.id : undefined;
  }

  /** A selection in a field: in its text, or in the place where one would begin. */
  inField(id: string, { start, end }: TextRange): TextSelection | GapSelection {
    const gap = this.document.blocks.some((block) => block.id === id) ? undefined : this.gaps().find((item) => item.id === id);
    return gap ? { before: gap.before } : { ...fieldPlace(id), start, end };
  }

  /** Where the selection is in this field, when it is in it. */
  caretIn(id: string): TextRange | null {
    const { selection } = this;
    if (isTextSelection(selection)) return fieldId(selection.blockId, selection.cell) === id ? selection : null;
    return isGapSelection(selection) && this.fieldOf(selection) === id ? { start: 0, end: 0 } : null;
  }

  // ---- The selection --------------------------------------------------------

  /** What the browser selected. */
  select(selection: DocumentSelection | null) {
    if (sameSelection(selection, this.selection)) return;
    this.selection = selection;
    this.pending = undefined;
    if (!isRangeSelection(selection) && !isCellSelection(selection)) this.touching = false;
    this.render();
  }

  /** The caret or the selection put there, and the keyboard with it; with nothing said, where it was, else at the first text. */
  focus(at: DocumentSelection | null = this.selection) {
    const { document, options: { host, readOnly } } = this;
    if (readOnly || !this.right) return;
    const first = () => {
      const item = this.items(document).find((each) => each.kind === 'gap' || (each.block.kind === 'text' && !each.locked));
      return !item ? null : item.kind === 'gap' ? { before: item.before } : { blockId: item.block.id, start: 0, end: 0 };
    };
    const wanted = this.inOneText(settleSelection(document, at, host)) ?? first();
    if (!wanted) return;
    this.select(wanted);
    // At once where it is drawn already: the next key is for it, and a phone opens its keyboard within the tap only.
    const id = this.fieldOf(wanted);
    const field = id === undefined ? undefined : this.places.get(id);
    if (field) {
      field.focus({ preventScroll: true });
      placeRange(field, isTextSelection(wanted) ? wanted : { start: 0, end: 0 });
    } else if (id === undefined) this.hold();
    this.selection = wanted;
    this.place();
    this.wantsFocus = true;
    this.render();
  }

  /** The keyboard where a selection that no field can show is held. */
  hold() {
    const { holder } = this;
    if (!holder) return;
    // A browser copies, cuts and replaces a selection only: there is always one.
    if (holder.textContent !== '\u00a0') holder.textContent = '\u00a0';
    holder.focus({ preventScroll: true });
    holder.ownerDocument.getSelection()?.selectAllChildren(holder);
  }

  /** A range that stays in one text is that text's own selection, unless it is being taken further by touch. */
  private inOneText(selection: DocumentSelection | null): DocumentSelection | null {
    if (!isRangeSelection(selection) || this.touching) return selection;
    const flow = flowOf(this.document, this.options.host);
    const range = rangeIn(flow, selection);
    if (!range) return null;
    if (!piecesOf(flow, range).length) return caretAt(flow, range.from);
    const block = flow.blocks[range.from.index];
    return range.from.index === range.to.index && flow.text(block) ? { blockId: block.id, start: range.from.offset, end: range.to.offset } : selection;
  }

  /** Cells of a table, from one to another, in any order. */
  selectCells(blockId: string, from: CellPlace, to: CellPlace): boolean {
    const table = this.document.blocks.find((block) => block.id === blockId);
    if (table?.kind !== 'table') return false;
    this.focus({ blockId, cells: areaOf(table, from, to) });
    this.span = { blockId, from, to };
    return true;
  }

  /** The cells selected a row or a column further from where they began, or back. False at the table's edge. */
  stepCells({ blockId, cells }: CellSelection, rows: number, columns: number): boolean {
    const table = this.document.blocks.find((block) => block.id === blockId);
    if (table?.kind !== 'table') return false;
    const { span } = this;
    const { from, to } = span?.blockId === blockId && sameJson(areaOf(table, span.from, span.to), cells) ? span
      : { from: { row: cells.row, column: cells.column }, to: { row: cells.row + cells.rows - 1, column: cells.column + cells.columns - 1 } };
    // Through a joined cell in one step.
    for (let next = { row: to.row + rows, column: to.column + columns }; table.rows[next.row]?.[next.column] !== undefined; next = { row: next.row + rows, column: next.column + columns }) {
      if (!sameJson(areaOf(table, from, next), cells)) return this.selectCells(blockId, from, next);
    }
    return false;
  }

  /** The selection taken a paragraph or a thing further, from the words or the paragraph the caret is in. */
  selectMore(): boolean {
    const { document, selection, options: { host, readOnly } } = this;
    const flow = flowOf(document, host);
    if (readOnly || !this.right || this.composing || !selection || !flow.blocks.length) return false;
    let next: RangeSelection;
    if (isRangeSelection(selection)) next = stepSelection(document, selection, 'block', 1, host);
    else if (isCellSelection(selection)) next = whole(selection.blockId);
    else if (isGapSelection(selection)) next = whole(selection.before ?? flow.blocks.at(-1)!.id);
    else if (isPictureSelection(selection) || selection.cell) { this.touching = true; return this.selectCells(selection.blockId, selection.cell!, selection.cell!); }
    else {
      const text = textAt(flow, selection);
      if (!text) return false;
      const value = valueOf(text);
      const last = value.indexOf('\n', selection.end);
      const [start, end] = selection.start < selection.end ? [selection.start, selection.end] : [paragraphStart(value, selection.start), last < 0 ? value.length : last];
      next = { anchor: { blockId: text.id, offset: start }, focus: { blockId: text.id, offset: end } };
      // An empty paragraph is nothing to see: on to what follows it.
      if (start === end) next = stepSelection(document, next, 'block', 1, host);
    }
    this.touching = true;
    this.focus(next);
    return true;
  }

  state(): EditorState {
    const { history, document, pending, options: { readOnly, host } } = this;
    const steps = hostHistory(this.options.history);
    const selection = this.right && !readOnly ? settleSelection(document, this.selection, host) : null;
    const text = selection && selectionState(document, selection, host);
    return {
      readOnly, selection, canUndo: !readOnly && (steps ? steps.canUndo : history.past.length > 0), canRedo: !readOnly && (steps ? steps.canRedo : history.future.length > 0),
      text: text && (pending ? { ...text, style: pending } : text),
      selected: isRangeSelection(selection) || isCellSelection(selection) ? countSelection(document, selection, host) : null,
      table: tableState(document, selection, host), picture: pictureState(document, selection, host), pages: this.pages, extension: extensionAt(document, selection, host),
    };
  }

  get hostKeepsSteps() { return hostHistory(this.options.history) !== null; }

  /** The steps that can be undone, for a host to keep (`keepHistory`). */
  getHistory(): DocumentHistory { return this.history; }

  // ---- Commands -------------------------------------------------------------

  /** What a command would do, nothing being changed. */
  result(command: EditorCommand, at: DocumentSelection | null = this.selection): CommandResult {
    const { document, pending, options: { host } } = this;
    // What is written where no text is takes the id of the place: the field stays the same one, and the browser in it.
    let id = isGapSelection(at) ? this.fieldOf(at) : undefined;
    const newId = () => { const own = id ?? (host.newId ?? randomId)(); id = undefined; return own; };
    const own = command.type === 'insertText' && !command.style && pending ? { ...command, style: pending }
      : command.type === 'breakParagraph' && !command.styles && this.options.styles ? { ...command, styles: this.options.styles } : command;
    return applyCommand(document, at, own, { ...host, newId });
  }

  /** A command carried out. Whether the document changed: what it selects is selected even when it did not. */
  run(command: EditorCommand, at: DocumentSelection | null = this.selection): boolean {
    if (this.options.readOnly || !this.right) return false;
    const next = command.type === 'breakParagraph' ? this.nextTyping(at) : undefined;
    const done = this.commit(this.result(command, at));
    // A style taken at the caret goes with the words typed there, not with the next paragraph's; but the style that follows a paragraph's says its own.
    if (done && (command.type === 'breakParagraph' || (command.type === 'insertText' && command.text.includes('\n')))) this.pending = next;
    return done;
  }

  /**
   * What words typed after Enter at `at` look like. At a paragraph's end, as
   * its last words, as in Word, in the style its own names next where it names
   * another; elsewhere, the words that went down say it.
   */
  private nextTyping(at: DocumentSelection | null): TextStyle | undefined {
    const { styles = [] } = this.options;
    const where = settleSelection(this.document, at, this.options.host);
    if (!isTextSelection(where) || where.start !== where.end) return undefined;
    const table = where.cell ? this.document.blocks.find((block) => block.id === where.blockId) : undefined;
    const text = table?.kind === 'table' ? cellText(table, where.cell!) : textAt(flowOf(this.document, this.options.host), where);
    if (!text) return undefined;
    const value = valueOf(text);
    if (where.start < value.length && value[where.start] !== '\n') return undefined;
    const before = textState(text, where).style;
    const next = nextStyle(text, where.start, styles);
    const words = next ? presetStyle(before, wholePreset(next.preset, styles.map((each) => each.preset)).style) : before;
    return Object.keys(words).length ? words : undefined;
  }

  commit(result: CommandResult): boolean {
    if (result.status === 'refused') { this.refuse(result); return false; }
    if (result.status === 'unchanged') {
      if (!sameSelection(result.selection, this.selection)) this.focus(result.selection);
      return false;
    }
    const { document, operation, typing } = result;
    const { history } = this.options;
    const { steps: most = 100, pause: within = 1000 } = 'undo' in history ? {} : history;
    const { selection } = result;
    return this.apply(document, { operation, selection, ...(typing === undefined ? {} : { typing }) },
      (now) => (hostHistory(history) ? this.history : recordStep(this.history, now, { typing, at: Date.now(), after: selection, most, within })));
  }

  format(format: TextCommand): boolean {
    const { selection, options: { readOnly } } = this;
    if (readOnly || !this.right || this.composing || !selection) return false;
    const { text } = this.state();
    if (!text) return false;
    this.place();
    this.wantsFocus = true;
    // Drawn whatever comes of it: the words it was for have the keyboard again.
    this.render();
    const caret = isGapSelection(selection) || (isTextSelection(selection) && selection.start === selection.end);
    if (caret && isCharacterCommand(format)) {
      this.pending = changeStyle(text.style, format);
      if (!('clear' in format)) return true;
    }
    // A style of paragraph at a caret: on the words there are, and on those typed next, as on an empty line.
    const named = 'preset' in format ? (format.among ? wholePreset(format.preset, format.among).style : format.preset.style) : undefined;
    const typing = caret && named ? presetStyle(text.style, named) : undefined;
    const done = this.run({ type: 'format', format });
    if (typing && this.selection && sameSelection(this.selection, selection)) {
      this.pending = typing;
      this.render();
    }
    return done;
  }

  insert(text: string): boolean {
    return Boolean(this.selection) && !this.composing && this.run({ type: 'insertText', text });
  }

  /** The step before, or after, as one change of the document. */
  travel(operation: 'undo' | 'redo'): boolean {
    const { readOnly, host, history: kept } = this.options;
    // Gone, its steps are not the document's shown now: a host's own steps included.
    if (!this.attached || this.composing || readOnly || !this.right) return false;
    const steps = hostHistory(kept);
    if (steps) {
      if (!(operation === 'undo' ? steps.canUndo : steps.canRedo)) return false;
      steps[operation]();
      return true;
    }
    const found = (operation === 'undo' ? undoStep : redoStep)(this.history, { document: this.document, selection: this.selection });
    if (!found) return false;
    const { step, history } = found;
    // A step is a document this editor took: it is read whole again, and gone back to even when
    // a block its host does not know came or went with it, so that every change can be undone.
    const problems = checkDocument(step.document, host);
    if (problems.length) { this.refuse({ reason: 'invalid', problems }); return false; }
    if (!this.apply(step.document, { operation, selection: step.selection }, () => history)) return false;
    this.pending = undefined;
    return true;
  }
}
