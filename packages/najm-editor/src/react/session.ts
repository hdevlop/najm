import { checkChange, type Problem } from '../document/check';
import { lockedBlocks, randomId, sameJson, type EditorHost } from '../document/host';
import type { Block, EditorDocument, TextBlock, TextStyle } from '../document/model';
import { textOf } from '../document/text';
import { EMPTY_HISTORY, recordStep, redoStep, sameSelection, undoStep, type DocumentHistory, type HistoryStep, type TextSelection } from '../history/history';
import { breakPage, changeStyle, formatText, isCharacterCommand, plainText, replaceText, textState, type TextCommand, type TextState } from '../text/edit';
import { placeRange } from './selection';

export type DocumentChange = {
  operation: 'write' | 'delete' | 'paste' | 'format' | 'undo' | 'redo';
  /** The document it was made from: the very one the host gave or accepted last. */
  base: EditorDocument;
  /** The block written in or formatted. */
  blockId?: string;
  /** Where the caret goes in the new document. */
  selection: TextSelection | null;
};

/** What a bar shows of an editor. */
export interface EditorState {
  readOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  selection: TextSelection | null;
  /** The formatting of the selection, or of the next words typed; null with no caret in the document. */
  text: TextState | null;
}

/** A place on the sheet: a block, or where a text can begin beside what is none. */
export type SheetItem = { kind: 'block'; block: Block; locked: boolean; listFrom: number } | { kind: 'gap'; id: string; before: string | null };

export type SessionOptions = {
  onChange?: (document: EditorDocument, change: DocumentChange) => void | boolean;
  onRefused?: (problems: readonly Problem[]) => void;
  host: EditorHost;
  readOnly: boolean;
  historySteps: number;
  typingPause: number;
};

/**
 * One mounted editor's own state: the document it last agreed on with its
 * host, its selection, its history and the style waiting for the next word.
 * Two editors share nothing, whatever documents they show.
 */
export class EditorSession {
  /** The document the host gave, or accepted. */
  document: EditorDocument;
  selection: TextSelection | null = null;
  /** Whether `document` was found right: nothing is made from one that was not. */
  right = false;
  /**
   * Counts the times the editor itself put the selection somewhere, and the
   * text it put it in. What the browser selected is never put back: it may
   * have selected something else since.
   */
  placed = 0;
  placedIn?: string;
  /** The text it was put in is to take the focus. */
  wantsFocus = false;
  /** The places to write now on the sheet, by the id of their text. */
  readonly fields = new WeakMap<Element, string>();
  /** And each text's place. */
  readonly places = new Map<string, HTMLElement>();
  /** The browser is writing in a field by itself (an accent, Arabic suggestions, a phone's keyboard). */
  composing = false;
  private history: DocumentHistory = EMPTY_HISTORY;
  private pending?: TextStyle;
  /** A change the host took without its value being back yet, and what to go back to if it never comes. */
  private awaited: { document: EditorDocument; history: DocumentHistory; selection: TextSelection | null } | null = null;
  private readonly gapIds = new Map<string, string>();

  constructor(document: EditorDocument, public options: SessionOptions, private readonly render: () => void) { this.document = document; }

  // ---- The host's document --------------------------------------------------

  /** The value just shown. Like a controlled field's, it is the host's word: a change it did not keep is undone here too. */
  sync(value: EditorDocument, right: boolean) {
    const { awaited } = this;
    this.right = right;
    // A field that was not drawn does not take the focus later.
    this.wantsFocus = false;
    this.awaited = null;
    if (value === this.document) return;
    if (awaited && value === awaited.document) {
      ({ document: this.document, history: this.history, selection: this.selection } = awaited);
    } else {
      // The same said again by a host that keeps its documents in another form: nothing happened.
      const same = right && sameJson(value, this.document);
      this.document = value;
      if (same) return;
      this.history = EMPTY_HISTORY;
      const block = right ? value.blocks.find((item) => item.id === this.selection?.blockId) : undefined;
      const length = block?.kind === 'text' ? textOf(block.paragraphs).length : -1;
      this.selection = this.selection && length >= 0 ? { ...this.selection, start: Math.min(this.selection.start, length), end: Math.min(this.selection.end, length) } : null;
    }
    this.pending = undefined;
    this.place();
    this.render();
  }

  private place() {
    this.placed++;
    this.placedIn = this.selection?.blockId;
  }

  private apply(document: EditorDocument, change: Omit<DocumentChange, 'base'>, history: (now: HistoryStep) => DocumentHistory) {
    const { host, onChange, onRefused } = this.options;
    const now = { document: this.document, selection: this.selection };
    if (this.options.readOnly || !this.right) return false;
    const problems = checkChange(now.document, document, host);
    if (problems.length) { onRefused?.(problems); return false; }
    if (onChange?.(document, { ...change, base: now.document }) === false) return false;
    this.awaited ??= { ...now, history: this.history };
    this.history = history(now);
    this.document = document;
    this.selection = change.selection;
    this.place();
    this.render();
    return true;
  }

  // ---- What is on the sheet -------------------------------------------------

  /** The blocks in order, with a place to write wherever no text is beside what is none, and in an empty document. */
  items({ blocks }: EditorDocument): SheetItem[] {
    const { host, readOnly } = this.options;
    const locked = new Set(lockedBlocks({ blocks }, host).map((block) => block.blockId));
    const ids = new Set(blocks.map((block) => block.id));
    const items: SheetItem[] = [];
    let counted = 0;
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
    for (const block of blocks) {
      const text = block.kind === 'text' && !locked.has(block.id);
      if (!text) gap(block);
      items.push({ kind: 'block', block, locked: locked.has(block.id), listFrom: counted });
      written = text;
      if (block.kind !== 'text') continue;
      const numbered = new Set(block.layout?.flatMap((item) => (item.list === 'number' ? [item.index] : [])));
      block.paragraphs.forEach((_, index) => { counted = numbered.has(index) ? counted + 1 : 0; });
    }
    gap(undefined);
    return items;
  }

  /** The text of that id, or the empty one a gap would begin. */
  private textAt(id: string): { block: TextBlock; put: (next: TextBlock) => EditorDocument } | null {
    const { document } = this;
    if (!this.right) return null;
    for (const item of this.items(document)) {
      if (item.kind === 'block') {
        if (item.block.id !== id) continue;
        if (item.block.kind !== 'text' || item.locked) return null;
        return { block: item.block, put: (next) => ({ ...document, blocks: document.blocks.map((block) => (block.id === id ? next : block)) }) };
      }
      if (item.id !== id) continue;
      const at = item.before === null ? document.blocks.length : document.blocks.findIndex((block) => block.id === item.before);
      return { block: { id, kind: 'text', paragraphs: [''] }, put: (next) => ({ ...document, blocks: [...document.blocks.slice(0, at), next, ...document.blocks.slice(at)] }) };
    }
    return null;
  }

  // ---- The selection --------------------------------------------------------

  select(selection: TextSelection) {
    if (sameSelection(selection, this.selection)) return;
    this.selection = selection;
    this.pending = undefined;
    this.render();
  }

  focus(at: TextSelection | null = this.selection) {
    if (this.options.readOnly || !this.right) return;
    const first = this.items(this.document).find((item) => item.kind === 'gap' || (item.block.kind === 'text' && !item.locked));
    const wanted = at && this.textAt(at.blockId) ? at : first && { blockId: first.kind === 'gap' ? first.id : first.block.id, start: 0, end: 0 };
    if (!wanted) return;
    this.select(wanted);
    // At once where it is drawn already: the next key is for it, and a phone opens its keyboard within the tap only.
    const field = this.places.get(wanted.blockId);
    if (field) {
      field.focus({ preventScroll: true });
      placeRange(field, wanted);
      this.selection = wanted;
    }
    this.place();
    this.wantsFocus = true;
    this.render();
  }

  state(): EditorState {
    const { history, selection, pending, options: { readOnly } } = this;
    const found = selection && !readOnly ? this.textAt(selection.blockId) : null;
    const text = found && textState(found.block, selection!);
    return {
      readOnly, selection: found ? selection : null, canUndo: !readOnly && history.past.length > 0, canRedo: !readOnly && history.future.length > 0,
      text: text && (pending ? { ...text, style: pending } : text),
    };
  }

  // ---- Commands -------------------------------------------------------------

  /** `typed`: letter after letter, undone together. */
  replace(at: TextSelection, words: string, operation: 'write' | 'delete' | 'paste', typed = false) {
    const found = this.textAt(at.blockId);
    if (!found) return false;
    const text = plainText(words);
    if (!text && at.start === at.end) return false;
    const { pending } = this;
    const caret = at.start + text.length;
    const selection = { blockId: at.blockId, start: caret, end: caret };
    const done = this.record(found.put(replaceText(found.block, at, text, pending)), operation, selection, typed ? `${operation}:${at.blockId}` : undefined);
    // A style taken at the caret goes with the words typed there, not with the next paragraph's.
    if (done && text.includes('\n')) this.pending = undefined;
    return done;
  }

  format(command: TextCommand): boolean {
    const { selection, options: { readOnly } } = this;
    const found = selection && !readOnly && !this.composing ? this.textAt(selection.blockId) : null;
    if (!found || !selection) return false;
    this.place();
    this.wantsFocus = true;
    if (isCharacterCommand(command) && selection.start === selection.end) {
      this.pending = changeStyle(this.state().text!.style, command);
      if (!('clear' in command)) { this.render(); return true; }
    }
    const next = formatText(found.block, selection, command);
    if (sameJson(next, found.block)) { this.render(); return false; }
    return this.record(found.put(next), 'format', selection);
  }

  insert(words: string) {
    const { selection } = this;
    if (!selection || this.composing || this.options.readOnly) return false;
    this.wantsFocus = true;
    return this.replace(selection, words, 'write');
  }

  /** Enter: a new paragraph; on an empty item of a list, the list's end. */
  enter(at: TextSelection) {
    const found = this.textAt(at.blockId);
    if (!found) return;
    const text = textOf(found.block.paragraphs);
    const empty = at.start === at.end && (!at.start || text[at.start - 1] === '\n') && (at.end === text.length || text[at.end] === '\n');
    if (empty && textState(found.block, at).paragraph.list) this.record(found.put(formatText(found.block, at, { paragraph: { list: undefined } })), 'format', at);
    else this.replace(at, '\n', 'write');
  }

  newPage(at: TextSelection) {
    const found = this.textAt(at.blockId);
    if (!found) return;
    const { block, caret } = breakPage(found.block, at);
    this.record(found.put(block), 'format', { ...at, start: caret, end: caret });
  }

  private record(document: EditorDocument, operation: DocumentChange['operation'], selection: TextSelection, typing?: string) {
    const { historySteps: most, typingPause: within } = this.options;
    return this.apply(document, { operation, blockId: selection.blockId, selection },
      (now) => recordStep(this.history, now, { typing, at: Date.now(), after: selection, most, within }));
  }

  /** The step before, or after, as one change of the document. */
  travel(operation: 'undo' | 'redo'): boolean {
    if (this.composing) return false;
    const now = { document: this.document, selection: this.selection };
    const found = (operation === 'undo' ? undoStep : redoStep)(this.history, now);
    if (!found) return false;
    const { step, history } = found;
    this.wantsFocus = true;
    if (!this.apply(step.document, { operation, selection: step.selection }, () => history)) return this.wantsFocus = false;
    this.pending = undefined;
    return true;
  }
}
