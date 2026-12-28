import { DEFAULT_LIMITS, defined, lockedBlocks, resolveAsset, sameJson, type DocumentLimits, type EditorHost, type PayloadProblem } from './host';
import { INSET_MOST } from './picture';
import { HIGHLIGHTS, INDENT_MOST_PT, MOST_TABS, SCHEMA_VERSION, TAB_KINDS, TAB_LEADERS, TEXT_SIZES, pageGeometry, type Block, type DocumentPage, type EditorDocument, type Json, type TableBlock } from './model';

export type ProblemCode =
  /** A field that is not there, or one that should not be. */
  | 'missing' | 'unknown-field'
  /** Not the kind of value, or not a value, this field takes. */
  | 'type' | 'value'
  /** An offset, index or cell outside what it names; or out of order, over another. */
  | 'range' | 'overlap'
  | 'duplicate' | 'limit'
  /** A picture the host refuses. */
  | 'asset'
  /** Said by the host of its own payload. */
  | 'payload'
  /** A block this host does not know, put in, changed or taken out. */
  | 'locked';
/** What is wrong, and where: `blocks[2].runs[0].end`, in the block of that id. `message` is for developers; show words of your own by `code`. */
export interface Problem { path: string; blockId?: string; code: ProblemCode; message: string }

/** Enough to see what is wrong, however much is. */
const MOST = 50;
const DEPTH = 32;
const ID = /^[A-Za-z0-9_.:-]{1,128}$/u;
const TYPE = /^[a-z][A-Za-z0-9-]*(?:\.[a-z][A-Za-z0-9-]*)+$/u;
const COLOR = /^[0-9a-f]{6}$/u;
/** No quote, bracket or semicolon: a font's name goes into a style sheet and a Word file. */
export const FONT = /^[\p{L}\p{N}][\p{L}\p{N} _-]{0,63}$/u;
const LANGUAGE = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u;
/** What a paragraph cannot hold: another line end than its soft break, a NUL. */
const BROKEN = /[\r\u0000\u2028\u2029]/u;

type Reader = (value: unknown, path: string) => void;
type Fields = Record<string, Reader>;
type Cell = { row: number; column: number };
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** A field read after the others, once what it goes by is known to be right. */
const later: Reader = () => undefined;

class Check {
  readonly problems: Problem[] = [];
  /** All of them, those past `MOST` too: what says whether a value is right. */
  private said = 0;
  private readonly limits: DocumentLimits;
  private readonly used = { paragraphs: 0, characters: 0, runs: 0, pictures: 0 };
  private blockId?: string;

  /** `known`: blocks already found right for this host. They are counted, not read again. */
  constructor(private readonly host: EditorHost, private readonly known: ReadonlySet<unknown> = new Set()) { this.limits = { ...DEFAULT_LIMITS, ...host.limits }; }

  document(value: unknown) {
    this.object(value, '', {
      schemaVersion: this.one([SCHEMA_VERSION]), language: this.text(LANGUAGE, 'a language, as fr or ar-MA'), page: this.page, blocks: this.blocks,
    }, {
      defaults: (defaults, path) => { this.object(defaults, path, {}, { font: this.font, pt: this.points }); },
    });
    return this.problems;
  }

  readonly blocks: Reader = (value, path) => {
    const seen = new Map<string, number>();
    this.list(value, path, this.limits.blocks, (block, at, index) => {
      const id = isObject(block) && typeof block.id === 'string' ? block.id : undefined;
      this.blockId = id;
      if (id !== undefined && seen.has(id)) this.say(`${at}.id`, 'duplicate', `is the id of ${path}[${seen.get(id)}] too`);
      else if (id !== undefined) seen.set(id, index);
      if (this.known.has(block)) this.counted(block as Block, at);
      else this.block(block, at);
    });
    this.blockId = undefined;
  };

  // ---- Values ---------------------------------------------------------------

  private say(path: string, code: ProblemCode, message: string) {
    this.said++;
    if (this.problems.length < MOST) this.problems.push({ path, ...(this.blockId === undefined ? {} : { blockId: this.blockId }), code, message });
  }

  /** An object with these fields, those needed all there, and no other. */
  private object(value: unknown, path: string, needed: Fields, optional: Fields = {}): value is Record<string, unknown> {
    if (!isObject(value)) { this.say(path, 'type', 'must be an object'); return false; }
    const before = this.said;
    const join = (key: string) => (path ? `${path}.${key}` : key);
    for (const key of Object.keys(needed)) if (!Object.hasOwn(value, key) || value[key] === undefined) this.say(join(key), 'missing', 'is needed');
    for (const key of Object.keys(value)) {
      if (value[key] === undefined) continue;
      const read = defined(needed, key) ?? defined(optional, key);
      if (read) read(value[key], join(key));
      else this.say(join(key), 'unknown-field', 'is not a field of this version');
    }
    return this.said === before;
  }

  private list(value: unknown, path: string, most: number, read: (item: unknown, path: string, index: number) => void): value is unknown[] {
    if (!Array.isArray(value)) { this.say(path, 'type', 'must be a list'); return false; }
    if (value.length > most) { this.say(path, 'limit', `holds ${value.length}, ${most} at most`); return false; }
    const before = this.said;
    // By index: a hole in the list is an undefined item, refused like one.
    for (let index = 0; index < value.length; index++) read(value[index], `${path}[${index}]`, index);
    return this.said === before;
  }

  private number(min: number, max: number, step = 0): Reader {
    return (value, path) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) this.say(path, 'type', 'must be a number');
      else if (value < min || value > max || (step && !Number.isInteger(value / step))) this.say(path, 'value', `must be from ${min} to ${max}${step ? `, by ${step}` : ''}`);
    };
  }

  private one(values: readonly unknown[]): Reader {
    return (value, path) => { if (!values.includes(value)) this.say(path, 'value', `must be ${values.map((item) => JSON.stringify(item)).join(', ')}`); };
  }

  private text(pattern: RegExp, what: string): Reader {
    return (value, path) => {
      if (typeof value !== 'string') this.say(path, 'type', 'must be a text');
      else if (!pattern.test(value)) this.say(path, 'value', `must be ${what}`);
    };
  }

  private readonly index = this.number(0, Number.MAX_SAFE_INTEGER, 1);
  private readonly on = this.one([true]);
  private readonly side = this.one(['left', 'center', 'right']);
  private readonly color = this.text(COLOR, 'six hexadecimal digits in lower case');
  private readonly font = this.text(FONT, 'a font name');
  private readonly points = this.number(1, 400, 0.5);
  /** By `parts` of one: hundredths, twentieths; read without the float's dust (1.15 / 0.01). */
  private shares(min: number, max: number, parts: number): Reader {
    return (value, path) => {
      if (typeof value !== 'number' || !Number.isFinite(value)) this.say(path, 'type', 'must be a number');
      else if (value < min || value > max || Math.abs(Math.round(value * parts) - value * parts) > 1e-9) this.say(path, 'value', `must be from ${min} to ${max}, by 1/${parts}`);
    };
  }
  private readonly lineSpacing: Reader = (value, path) => {
    if (isObject(value) && Object.hasOwn(value, 'pt')) this.object(value, path, { pt: this.shares(1, 400, 20) });
    else this.object(value, path, { lines: this.shares(0.5, 5, 100) });
  };
  /** Word's: in twips, as far as it goes. */
  private readonly indentLength = this.shares(-INDENT_MOST_PT, INDENT_MOST_PT, 20);
  /** Tab stops: in order, each at its own place. */
  private readonly tabs: Reader = (value, path) => {
    let last = -Infinity;
    this.list(value, path, MOST_TABS, (item, at) => {
      if (!this.object(item, at, { at: this.indentLength, kind: this.one(TAB_KINDS) }, { leader: this.one(TAB_LEADERS) })) return;
      const stop = (item as { at: number }).at;
      if (stop <= last) this.say(`${at}.at`, 'overlap', 'must be past the stop before it');
      last = stop;
    });
  };
  private readonly line = this.text(/^[^\r\n\u0000\u2028\u2029]{0,200}$/u, 'one line, 200 characters at most');

  private count(what: keyof Check['used'], amount: number, path: string) {
    const before = this.used[what];
    this.used[what] += amount;
    // Said once, where it goes over.
    if (before <= this.limits[what] && this.used[what] > this.limits[what]) this.say(path, 'limit', `takes the document past ${this.limits[what]} ${what}`);
  }

  private words(value: unknown, path: string): value is string {
    if (typeof value !== 'string') { this.say(path, 'type', 'must be a text'); return false; }
    if (BROKEN.test(value)) { this.say(path, 'value', 'holds a line end or a character a paragraph cannot have'); return false; }
    this.count('characters', value.length, path);
    return true;
  }

  private readonly asset: Reader = (value, path) => {
    if (typeof value !== 'string') { this.say(path, 'type', 'must be a text'); return; }
    if (value.length > this.limits.assetCharacters) { this.say(path, 'limit', `is longer than ${this.limits.assetCharacters} characters`); return; }
    this.count('pictures', 1, path);
    if (resolveAsset(value, this.host) === null) this.say(path, 'asset', 'is not a picture this host takes');
  };

  // ---- A host's payloads ----------------------------------------------------

  /** Only what JSON gives back the same. */
  private json(value: unknown, path: string, above: readonly unknown[] = []): value is Json {
    if (value === null || typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return true;
    const prototype: unknown = typeof value === 'object' && !Array.isArray(value) ? Object.getPrototypeOf(value) : null;
    // A plain object, of this window or of another: its prototype has none.
    if (typeof value !== 'object' || (prototype !== null && Object.getPrototypeOf(prototype) !== null)) {
      this.say(path, 'type', 'must be a JSON value');
      return false;
    }
    if (above.length >= DEPTH || above.includes(value)) { this.say(path, 'value', `is nested more than ${DEPTH} deep`); return false; }
    const inside = [...above, value];
    if (!Array.isArray(value)) return Object.entries(value).every(([key, item]) => this.json(item, `${path}.${key}`, inside));
    for (let index = 0; index < value.length; index++) if (!this.json(value[index], `${path}[${index}]`, inside)) return false;
    return true;
  }

  private payload(value: unknown, path: string, check?: (data: Json) => readonly PayloadProblem[]) {
    if (!this.json(value, path)) return;
    if (JSON.stringify(value).length > this.limits.payloadCharacters) { this.say(path, 'limit', `is longer than ${this.limits.payloadCharacters} characters`); return; }
    if (!check) return;
    try {
      for (const problem of check(value)) {
        this.say(!problem.path ? path : problem.path.startsWith('[') ? `${path}${problem.path}` : `${path}.${problem.path}`, 'payload', problem.message);
      }
    } catch (error) {
      this.say(path, 'payload', `could not be checked: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private readonly annotations: Reader = (value, path) => {
    if (!isObject(value)) { this.say(path, 'type', 'must be an object'); return; }
    for (const [type, item] of Object.entries(value)) {
      const at = `${path}[${JSON.stringify(type)}]`;
      if (TYPE.test(type)) this.payload(item, at, defined(this.host.annotations, type));
      else this.say(at, 'value', 'must have a name with its namespace, as invoice.due');
    }
  };

  // ---- Words and their look -------------------------------------------------

  private runs(value: unknown, path: string, length: number) {
    let end = 0;
    if (!this.list(value, path, this.limits.runs, (item, at) => {
      if (!this.object(item, at, { start: this.index, end: this.index }, {
        bold: this.on, italic: this.on, underline: this.on, strike: this.on, script: this.one(['sub', 'super']), size: this.one(TEXT_SIZES), pt: this.points,
        font: this.font, color: this.color, highlight: this.one(HIGHLIGHTS),
      })) return;
      const run = item as { start: number; end: number };
      if (run.end <= run.start) this.say(`${at}.end`, 'range', 'must be after the start');
      else if (run.end > length) this.say(`${at}.end`, 'range', `is past the text, ${length} long`);
      else if (run.start < end) this.say(`${at}.start`, 'overlap', `must be ${end} or more, where the range before it ends`);
      end = Math.max(end, run.end);
    })) return;
    this.count('runs', value.length, path);
  }

  private layout(value: unknown, path: string, paragraphs: number, inCell: boolean) {
    let next = 0;
    this.list(value, path, paragraphs, (item, at) => {
      if (!this.object(item, at, { index: this.index }, {
        title: this.on, align: this.one(['left', 'center', 'right', 'justify']), spacing: this.one(['compact', 'normal', 'airy']), lineSpacing: this.lineSpacing,
        direction: this.one(['ltr', 'rtl']), list: this.one(['bullet', 'number']), indent: this.number(1, 6, 1),
        indentStart: this.indentLength, indentEnd: this.indentLength, firstLine: this.indentLength, tabs: this.tabs,
        before: this.number(0, 400), after: this.number(0, 400),
        ...(inCell ? {} : { pageBreak: this.on, keepNext: this.on, annotations: this.annotations }),
      })) return;
      const { index } = item as { index: number };
      if (index >= paragraphs) this.say(`${at}.index`, 'range', `names a paragraph past the last, ${paragraphs - 1}`);
      else if (index < next) this.say(`${at}.index`, 'overlap', 'must come after the paragraph before it');
      next = Math.max(next, index + 1);
    });
  }

  /** What a block known to be right takes of the limits. */
  private counted(block: Block, path: string) {
    if (block.kind === 'image') this.count('pictures', 1, path);
    const texts = block.kind === 'text' ? block.paragraphs : block.kind === 'table' ? block.rows.flat() : [];
    this.count('characters', texts.reduce((sum, text) => sum + text.length, 0), path);
    if (block.kind === 'text') {
      this.count('paragraphs', texts.length, path);
      this.count('runs', block.runs?.length ?? 0, path);
    } else if (block.kind === 'table') {
      this.count('paragraphs', texts.reduce((sum, text) => sum + text.split('\n').length, 0), path);
      this.count('runs', block.formats?.reduce((sum, format) => sum + (format.runs?.length ?? 0), 0) ?? 0, path);
      this.count('pictures', block.pictures?.length ?? 0, path);
    }
  }

  // ---- Blocks ---------------------------------------------------------------

  private block(value: unknown, path: string) {
    if (!isObject(value)) { this.say(path, 'type', 'must be an object'); return; }
    const own: Fields = { id: this.text(ID, 'letters, digits, _ . : or -, 128 at most'), kind: later };
    if (value.kind === 'text') this.textBlock(value, path, own);
    else if (value.kind === 'table') this.tableBlock(value, path, own);
    else if (value.kind === 'image') this.imageBlock(value, path, own);
    else if (value.kind === 'extension') this.extensionBlock(value, path, own);
    else this.say(`${path}.kind`, value.kind === undefined ? 'missing' : 'value', 'must be text, table, image or extension');
  }

  private textBlock(value: Record<string, unknown>, path: string, own: Fields) {
    if (!this.object(value, path, { ...own, paragraphs: later }, { runs: later, layout: later })) return;
    const at = `${path}.paragraphs`;
    if (!this.list(value.paragraphs, at, this.limits.paragraphs, (item, place) => { this.words(item, place); })) return;
    const paragraphs = value.paragraphs as string[];
    if (!paragraphs.length) { this.say(at, 'value', 'must hold a paragraph, an empty one at least'); return; }
    this.count('paragraphs', paragraphs.length, at);
    if (value.runs !== undefined) this.runs(value.runs, `${path}.runs`, paragraphs.reduce((sum, paragraph) => sum + paragraph.length + 1, -1));
    if (value.layout !== undefined) this.layout(value.layout, `${path}.layout`, paragraphs.length, false);
  }

  private imageBlock(value: Record<string, unknown>, path: string, own: Fields) {
    const cut = this.number(0, 95);
    if (!this.object(value, path, { ...own, src: this.asset, width: this.number(0.1, 100), ratio: this.number(0.05, 20), align: this.side }, {
      wrap: this.on, foot: this.on,
      border: (border, at) => { this.object(border, at, { width: this.number(0.25, 12), color: this.color }, { shadow: this.on }); },
      inset: (position, at) => { this.object(position, at, { left: this.number(0, 100), top: this.number(value.over ? -INSET_MOST : 0, INSET_MOST) }); },
      over: this.one(['front', 'behind']),
      crop: (crop, at) => {
        if (!this.object(crop, at, { left: cut, top: cut, right: cut, bottom: cut })) return;
        const { left, top, right, bottom } = crop as Record<string, number>;
        if (left + right > 95 || top + bottom > 95) this.say(at, 'value', 'must leave a twentieth of the picture each way');
      },
    })) return;
    if (value.wrap && value.align === 'center') this.say(`${path}.wrap`, 'value', 'needs the picture at the left or at the right');
    if (value.wrap && value.foot) this.say(`${path}.foot`, 'value', 'has no words beside it');
    if (value.over && !value.inset) this.say(`${path}.over`, 'value', 'needs its place in `inset`');
    if (value.over && (value.wrap || value.foot)) this.say(`${path}.over`, 'value', 'has no words beside it, and is not at the foot of its page');
  }

  private extensionBlock(value: Record<string, unknown>, path: string, own: Fields) {
    const known = typeof value.type === 'string' ? defined(this.host.extensions, value.type) : undefined;
    this.object(value, path, {
      ...own, type: this.text(TYPE, 'a name with its namespace, as invoice.total'), version: this.number(1, Number.MAX_SAFE_INTEGER, 1),
      // A payload of another version is not wrong: its block is locked, and kept.
      data: (data, at) => this.payload(data, at, value.version === known?.version ? known?.check : undefined),
    });
  }

  private tableBlock(value: Record<string, unknown>, path: string, own: Fields) {
    if (!this.object(value, path, { ...own, rows: later, align: later, header: this.one([true, false]) }, {
      placement: (place, at) => {
        if (this.object(place, at, { left: this.number(0, 100), width: this.number(1, 100), padding: this.number(0, 10) }, {
          color: this.color, boxes: this.one(['round', 'bubble']), middle: this.on,
        }) && Number(place.left) + Number(place.width) > 100.01) this.say(at, 'range', 'must fit the writing area');
      },
      widths: later, heights: later, merges: later, borders: this.one(['all', 'outside', 'rows', 'none']), shading: later, formats: later, pictures: later, cellLooks: later,
      look: (look, at) => {
        const room = this.number(0, 25);
        this.object(look, at, {}, {
          outside: this.tableLine, inside: this.tableLine, vertical: this.one(['middle', 'bottom']),
          padding: (padding, place) => { this.object(padding, place, { top: room, end: room, bottom: room, start: room }); },
        });
      },
    })) return;
    if (!this.list(value.align, `${path}.align`, this.limits.tableColumns, this.side)) return;
    const columns = value.align.length;
    if (!columns) { this.say(`${path}.align`, 'value', 'must have a column'); return; }
    if (!this.list(value.rows, `${path}.rows`, this.limits.tableRows, (row, at) => {
      if (!this.list(row, at, columns, (cell, place) => {
        if (!this.words(cell, place)) return;
        if (cell.length > this.limits.cellCharacters) this.say(place, 'limit', `is longer than ${this.limits.cellCharacters} characters`);
        this.count('paragraphs', cell.split('\n').length, place);
      })) return;
      if (row.length !== columns) this.say(at, 'value', `must have ${columns} cells, one a column`);
    })) return;
    if (!value.rows.length) { this.say(`${path}.rows`, 'value', 'must have a row'); return; }
    this.grid(value as unknown as TableBlock, path);
  }

  private readonly tableLine: Reader = (value, path) => { this.object(value, path, { width: this.number(0.25, 12), color: this.color }); };

  /** What a table says of its rows, columns and cells, its words being right. */
  private grid(table: TableBlock, path: string) {
    const [rows, columns] = [table.rows.length, table.align.length];
    const cells = rows * columns;
    const key = ({ row, column }: Cell) => row * columns + column;
    const inside = (cell: Cell, at: string) => {
      if (cell.row < rows && cell.column < columns) return true;
      this.say(at, 'range', `is past the table, ${rows} rows by ${columns} columns`);
      return false;
    };
    const { widths, heights, merges, shading, cellLooks, formats, pictures } = table;
    if (widths !== undefined && this.list(widths, `${path}.widths`, columns, this.number(1, 100))) {
      if (widths.length !== columns) this.say(`${path}.widths`, 'value', `must be ${columns}, one a column`);
      else if (Math.abs(widths.reduce((sum, width) => sum + width, 0) - 100) > 0.5) this.say(`${path}.widths`, 'value', 'must make 100 together');
    }
    const height = this.number(1, 1000);
    if (heights !== undefined && this.list(heights, `${path}.heights`, rows, (item, at) => { if (item !== null) height(item, at); }) && heights.length !== rows) {
      this.say(`${path}.heights`, 'value', `must be ${rows}, one a row`);
    }

    /** The cells merges take; true for those they cover, which own nothing. */
    const joined = new Map<number, boolean>();
    const span = this.number(1, Math.max(rows, columns), 1);
    if (merges !== undefined) {
      this.list(merges, `${path}.merges`, cells, (item, at) => {
        if (!this.object(item, at, { row: this.index, column: this.index, rows: span, columns: span })) return;
        const area = item as Cell & { rows: number; columns: number };
        if (area.rows * area.columns < 2) { this.say(at, 'value', 'must join two cells or more'); return; }
        if (!inside({ row: area.row + area.rows - 1, column: area.column + area.columns - 1 }, at)) return;
        if (table.header && area.row === 0 && area.rows > 1) { this.say(at, 'value', 'must not join the header to the rows under it'); return; }
        for (let row = area.row; row < area.row + area.rows; row++) {
          for (let column = area.column; column < area.column + area.columns; column++) {
            const covered = row !== area.row || column !== area.column;
            if (joined.has(key({ row, column }))) { this.say(at, 'overlap', `takes the cell at row ${row}, column ${column}, of another`); return; }
            joined.set(key({ row, column }), covered);
            if (covered && table.rows[row][column]) this.say(`${path}.rows[${row}][${column}]`, 'value', 'is covered by a joined cell, which owns its words');
          }
        }
      });
    }

    /** A list of cells, each in the table, and `read` for the rest of what is said of it. */
    const each = (value: unknown, at: string, most: number, needed: Fields, optional: Fields, read: (item: Record<string, unknown> & Cell, at: string) => void) => {
      if (value === undefined) return;
      this.list(value, at, most, (item, place) => {
        if (!this.object(item, place, { row: this.index, column: this.index, ...needed }, optional)) return;
        const cell = item as Record<string, unknown> & Cell;
        if (inside(cell, place)) read(cell, place);
      });
    };
    const once = () => {
      const seen = new Set<number>();
      return (cell: Cell, at: string) => {
        if (seen.has(key(cell))) this.say(at, 'duplicate', 'names a cell named before it');
        seen.add(key(cell));
      };
    };
    each(shading, `${path}.shading`, cells, { color: this.color }, {}, once());
    const line: Reader = (value, at) => { if (value !== null) this.tableLine(value, at); };
    each(cellLooks, `${path}.cellLooks`, cells, {}, {
      vertical: this.one(['top', 'middle', 'bottom']), lines: (lines, at) => { this.object(lines, at, {}, { top: line, end: line, bottom: line, start: line }); },
    }, once());
    const formatted = once();
    each(formats, `${path}.formats`, cells, {}, { runs: later, layout: later }, (format, at) => {
      formatted(format, at);
      const words = table.rows[format.row][format.column];
      if (format.runs !== undefined) this.runs(format.runs, `${at}.runs`, words.length);
      if (format.layout !== undefined) this.layout(format.layout, `${at}.layout`, words.split('\n').length, true);
    });
    each(pictures, `${path}.pictures`, this.limits.pictures, { src: this.asset, width: this.number(1, 1000), ratio: this.number(0.05, 20) }, { align: this.side, below: this.on }, (picture, at) => {
      if (joined.get(key(picture))) this.say(at, 'value', 'is in a covered cell: the joined cell owns the pictures');
    });
  }

  // ---- The sheet ------------------------------------------------------------

  private readonly page: Reader = (value, path) => {
    const side = this.number(50, 2000);
    const margin = this.number(0, 500);
    if (!this.object(value, path, {
      size: (size, at) => { if (size !== 'A4') this.object(size, at, { width: side, height: side }); },
      orientation: this.one(['portrait', 'landscape']),
    }, {
      margins: (margins, at) => { this.object(margins, at, { top: margin, right: margin, bottom: margin, left: margin }); },
      headerTable: (table, at) => {
        if (!isObject(table)) { this.say(at, 'type', 'must be a table'); return; }
        const before = this.said;
        this.tableBlock(table, at, { kind: this.one(['table']), id: this.text(ID, 'a block id') });
        if (this.said === before) this.counted(table as unknown as TableBlock, at);
      },
      headerOffset: this.number(0, 100),
      frame: (frame, at) => { this.object(frame, at, { inset: this.number(0, 96), width: this.number(0.125, 12), color: this.color }, { double: this.on }); },
      header: this.line, footer: this.line, numbers: this.one(['total', 'number', 'none']),
    })) return;
    const { textWidth, textHeight } = pageGeometry(value as unknown as DocumentPage);
    if (textWidth < 10 || textHeight < 10) this.say(`${path}.margins`, 'value', 'must leave a centimetre to write in');
  };
}

/** What keeps a value from being a document of this version; nothing for a good one. Blocks the host does not know are no problem: see `lockedBlocks`. */
export const checkDocument = (value: unknown, host: EditorHost = {}): Problem[] => new Check(host).document(value);

/** The same for blocks from outside, a clipboard's or another document's: those the host does not know are refused too. */
export function checkBlocks(value: unknown, host: EditorHost = {}): Problem[] {
  const check = new Check(host);
  check.blocks(value, 'blocks');
  if (check.problems.length) return check.problems;
  const blocks = value as Block[];
  return lockedBlocks({ blocks }, host).map(({ blockId, type, reason }) => ({
    path: `blocks[${blocks.findIndex((block) => block.id === blockId)}]`, blockId, code: 'locked', message: `holds ${type}, ${reason} to this host`,
  }));
}

/**
 * What keeps a command's result from taking the document's place: it is no
 * document, or a block the host does not know is gone or changed in it. Such a
 * block may move. `before` is taken as right: what the two share is not read
 * again, so a letter typed in a long document costs that letter's block.
 */
export function checkChange(before: EditorDocument, after: unknown, host: EditorHost = {}): Problem[] {
  const problems = new Check(host, new Set(before.blocks)).document(after);
  if (problems.length) return problems;
  const { blocks } = after as EditorDocument;
  return lockedBlocks(before, host).flatMap(({ blockId, type }) => {
    const index = blocks.findIndex((block) => block.id === blockId);
    if (index >= 0 && sameJson(blocks[index], before.blocks.find((block) => block.id === blockId))) return [];
    return [{ path: index < 0 ? 'blocks' : `blocks[${index}]`, blockId, code: 'locked' as const, message: `must keep ${type} as it was: this host does not know it` }];
  });
}
