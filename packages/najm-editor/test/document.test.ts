import { describe, expect, it } from 'bun:test';
import {
  DocumentError, checkBlocks, checkChange, checkDocument, copyBlocks, createDocument, openDocument, pageGeometry, serializeDocument,
  type Block, type EditorDocument, type EditorHost, type ExtensionBlock, type Json,
} from '../src/index';
import { SCHEMA_STEPS, upgradeJson } from '../src/document/upgrade';
import { SCHEMA_VERSION } from '../src/document/model';
import { PICTURE, changed, frozen, host, letter, total, totalBlock } from './letter';

/** Where each problem is, with its kind. */
const found = (value: unknown, by: EditorHost = host) => checkDocument(value, by).map(({ path, code }) => `${code} ${path}`);
const ready = (source: unknown, by: EditorHost = host) => {
  const opened = openDocument(source, by);
  if (opened.status !== 'ready') throw new Error(JSON.stringify(opened));
  return opened;
};
const old = { ...totalBlock, version: 1, data: { rows: [{ id: 'r1', label: 'Papier', amount: 125.5 }] } };
const withTotal = (block: object) => ({ ...letter(), blocks: [...letter().blocks.slice(0, -1), block] }) as EditorDocument;

describe('a document kept and opened again', () => {
  it('is the same, its blocks, ids and custom payload with it', () => {
    const text = serializeDocument(frozen(letter()), host);
    const { document, locked, upgraded, original } = ready(text);
    expect(document).toEqual(letter());
    expect(serializeDocument(document, host)).toBe(text);
    expect({ locked, upgraded, original }).toEqual({ locked: [], upgraded: false, original: text });
  });

  it('starts empty on an A4 sheet', () => {
    const document = createDocument({ language: 'fr' });
    expect(document).toEqual({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks: [] });
    expect(checkDocument(document)).toEqual([]);
    expect(pageGeometry(document.page)).toEqual({ width: 210, height: 297, margins: { top: 25, right: 25, bottom: 25, left: 25 }, textWidth: 160, textHeight: 247 });
    expect(pageGeometry({ size: { width: 100, height: 200 }, orientation: 'landscape', margins: { top: 5, right: 10, bottom: 5, left: 20 } })).toMatchObject({ width: 200, height: 100, textWidth: 170, textHeight: 90 });
  });

  it('is never written when it could not be opened', () => {
    expect(() => createDocument({ language: 'not a language' })).toThrow(DocumentError);
    expect(() => serializeDocument(changed(['blocks', 1, 'runs', 0, 'end'], 500) as EditorDocument, host)).toThrow('blocks[1].runs[0].end (p1) is past the text');
  });

  it('opens whatever it is given without throwing, and hands it back', () => {
    for (const source of ['', '{', 'null', '[]', '"x"', '{}', '{"schemaVersion":"1"}', '{"schemaVersion":0}', '{"schemaVersion":1.5}', '{"schemaVersion":1}', null, undefined, 3, []]) {
      const opened = openDocument(source, host);
      expect(opened.status).toBe('invalid');
      expect(opened.original).toBe(source);
      if (opened.status === 'invalid') expect(opened.problems.length).toBeGreaterThan(0);
    }
  });
});

describe('versions', () => {
  it('keeps a later schema unread, its text to the character', () => {
    const text = ' { "schemaVersion": 2, "blocks": { "a": 1.0 } }\n';
    expect(openDocument(text, host)).toEqual({ status: 'newer', schemaVersion: 2, original: text });
  });

  it('has a step from every version before this one', () => {
    expect(Object.keys(SCHEMA_STEPS).map(Number)).toEqual(Array.from({ length: SCHEMA_VERSION - 1 }, (_, index) => index + 1));
  });

  it('goes a step at a time, in order, and leaves what it is given alone', () => {
    const value = frozen<Json>({ names: ['a'] });
    const add = (name: string) => (item: Json) => { (item as { names: string[] }).names.push(name); return item; };
    expect(upgradeJson(value, 1, 3, { 1: add('b'), 2: add('c'), 3: add('never') })).toEqual({ names: ['a', 'b', 'c'] });
    expect(value).toEqual({ names: ['a'] });
    expect(upgradeJson(value, 1, 3, { 2: add('c') })).toBeNull();
  });

  it('brings an older payload up, and says so', () => {
    const source = frozen(withTotal(old));
    const { document, locked, upgraded } = ready(source);
    expect(document.blocks.at(-1)).toEqual({ ...totalBlock, data: { currency: 'MAD', rows: [{ id: 'r1', label: 'Papier', cents: 12550 }] } });
    expect({ locked, upgraded }).toEqual({ locked: [], upgraded: true });
    expect(source.blocks.at(-1)).toEqual(old as Block);
  });

  it('keeps and locks an older payload it cannot bring up', () => {
    const steps = {
      none: undefined, missing: {}, throws: { 1: () => { throw new Error('no'); } }, wrong: { 1: () => ({ rows: 'none' }) }, 'not JSON': { 1: () => undefined as unknown as Json },
    };
    for (const upgrade of Object.values(steps)) {
      const { document, locked, upgraded } = ready(withTotal(old), { ...host, extensions: { 'invoice.total': { ...total, upgrade } } });
      expect(document.blocks.at(-1)).toEqual(old as Block);
      expect({ locked, upgraded }).toEqual({ locked: [{ blockId: 'total', type: 'invoice.total', reason: 'older' }], upgraded: false });
    }
  });
});

describe('blocks a host does not know', () => {
  const stranger: ExtensionBlock = { id: 'map', kind: 'extension', type: 'other.map', version: 4, data: { places: [{ at: [1.5, -2] }], 'constructor': null } };
  const source = { ...letter(), blocks: [...letter().blocks, stranger] };

  it('opens with them kept and named', () => {
    const { document, locked } = ready(JSON.stringify(source));
    expect(document).toEqual(source);
    expect(locked).toEqual([{ blockId: 'map', type: 'other.map', reason: 'unknown' }]);
    expect(serializeDocument(document, host)).toBe(JSON.stringify(source));
  });

  it('names one of a later payload, and a text annotated by another app', () => {
    expect(ready(withTotal({ ...totalBlock, version: 3, data: 'unread' })).locked).toEqual([{ blockId: 'total', type: 'invoice.total', reason: 'newer' }]);
    expect(ready(letter(), {}).locked).toEqual([{ blockId: 'p1', type: 'invoice.due', reason: 'unknown' }, { blockId: 'total', type: 'invoice.total', reason: 'unknown' }]);
    // What every object inherits is no extension.
    expect(ready({ ...letter(), blocks: [{ ...stranger, type: 'a.b' }] }, { extensions: Object.create({ 'a.b': total }) }).locked).toHaveLength(1);
  });

  it('refuses a change that drops or alters one, not one that moves it', () => {
    const at = (blocks: Block[]) => checkChange(source, { ...source, blocks }, host).map(({ code, blockId, path }) => [code, blockId, path]);
    const rest = letter().blocks;
    expect(at([structuredClone(stranger), ...rest.slice(1)])).toEqual([]);
    expect(at([...rest, { data: stranger.data, version: 4, type: 'other.map', kind: 'extension', id: 'map' }])).toEqual([]);
    expect(at(rest)).toEqual([['locked', 'map', 'blocks']]);
    expect(at([...rest, { ...stranger, data: { places: [] } }])).toEqual([['locked', 'map', 'blocks[5]']]);
    expect(checkChange(source, { ...source, blocks: [...rest, stranger, stranger] }, host)[0]).toMatchObject({ code: 'duplicate', path: 'blocks[6].id', blockId: 'map' });
  });

  it('refuses them from a clipboard, and leaves them out of a copy', () => {
    expect(checkBlocks([totalBlock], host)).toEqual([]);
    expect(checkBlocks([totalBlock, stranger], host)).toEqual([{ path: 'blocks[1]', blockId: 'map', code: 'locked', message: 'holds other.map, unknown to this host' }]);
    expect(checkBlocks('<p>', host)[0]).toMatchObject({ code: 'type', path: 'blocks' });
    let next = 0;
    const source = frozen([letter().blocks[1], totalBlock, stranger] as unknown as Json) as unknown as Block[];
    const { blocks, left } = copyBlocks(source, { ...host, newId: () => `n${++next}` });
    expect(blocks).toEqual([{ ...letter().blocks[1], id: 'n1' }, { ...totalBlock, id: 'n2', data: { ...totalBlock.data, rows: [{ ...totalBlock.data.rows[0], id: 'n3' }, { ...totalBlock.data.rows[1], id: 'n4' }] } }]);
    expect(left.map((item) => item.blockId)).toEqual(['map']);
    expect(checkDocument({ ...letter(), blocks: [...letter().blocks, ...copyBlocks(letter().blocks, host).blocks] }, host)).toEqual([]);
  });
});

describe('what is wrong, and where', () => {
  const cases: [string, (string | number)[], unknown, string[]][] = [
    ['a range past the text', ['blocks', 1, 'runs', 1, 'end'], 62, ['range blocks[1].runs[1].end']],
    ['a range over another', ['blocks', 1, 'runs', 1, 'start'], 4, ['overlap blocks[1].runs[1].start']],
    ['an empty range', ['blocks', 1, 'runs', 0, 'end'], 0, ['range blocks[1].runs[0].end']],
    ['half a unit', ['blocks', 1, 'runs', 0, 'start'], 0.5, ['value blocks[1].runs[0].start']],
    ['a style taken off instead of left out', ['blocks', 1, 'runs', 0, 'bold'], false, ['value blocks[1].runs[0].bold']],
    ['a quarter of a point', ['blocks', 1, 'runs', 1, 'pt'], 10.25, ['value blocks[1].runs[1].pt']],
    ['a font that is a style sheet', ['blocks', 1, 'runs', 1, 'font'], 'a;background:url(x)', ['value blocks[1].runs[1].font']],
    ['a paragraph that is not there', ['blocks', 1, 'layout', 1, 'index'], 3, ['range blocks[1].layout[1].index']],
    ['a paragraph told twice', ['blocks', 1, 'layout', 1, 'index'], 0, ['overlap blocks[1].layout[1].index']],
    ['an annotation with no namespace', ['blocks', 1, 'layout', 1, 'annotations'], { due: 1 }, ['value blocks[1].layout[1].annotations["due"]']],
    ['an annotation its host refuses', ['blocks', 1, 'layout', 1, 'annotations'], { 'invoice.due': 3 }, ['payload blocks[1].layout[1].annotations["invoice.due"]']],
    ['no paragraph', ['blocks', 2, 'paragraphs'], [], ['value blocks[2].paragraphs']],
    ['a paragraph with another line end', ['blocks', 2, 'paragraphs', 1], 'a\u2028b', ['value blocks[2].paragraphs[1]']],
    ['an id taken', ['blocks', 2, 'id'], 'p1', ['duplicate blocks[2].id']],
    ['no id', ['blocks', 2, 'id'], undefined, ['missing blocks[2].id']],
    ['an id with a space', ['blocks', 2, 'id'], 'p 2', ['value blocks[2].id']],
    ['a kind of a later version', ['blocks', 2, 'kind'], 'video', ['value blocks[2].kind']],
    ['a field of a later version', ['blocks', 2, 'columns'], 2, ['unknown-field blocks[2].columns']],
    ['a field every object inherits', ['blocks', 2, 'constructor'], 2, ['unknown-field blocks[2].constructor']],
    ['a block that is nothing', ['blocks', 2], null, ['type blocks[2]']],
    ['a short row', ['blocks', 3, 'rows', 1], ['a', 'b'], ['value blocks[3].rows[1]']],
    ['columns that do not make the table', ['blocks', 3, 'widths'], [40, 30, 20], ['value blocks[3].widths']],
    ['a height too few', ['blocks', 3, 'heights'], [null, 12], ['value blocks[3].heights']],
    ['words in a covered cell', ['blocks', 3, 'rows', 2, 0], 'x', ['value blocks[3].rows[2][0]']],
    ['a picture in a covered cell', ['blocks', 3, 'pictures', 0, 'column'], 0, ['value blocks[3].pictures[0]']],
    ['joined cells over others', ['blocks', 3, 'merges', 1], { row: 1, column: 0, rows: 1, columns: 1 }, ['value blocks[3].merges[1]']],
    ['joined cells past the table', ['blocks', 3, 'merges', 1, 'rows'], 3, ['range blocks[3].merges[1]']],
    ['a header joined to a row', ['blocks', 3, 'merges', 0], { row: 0, column: 2, rows: 2, columns: 1 }, ['value blocks[3].merges[0]']],
    ['two joins of one cell', ['blocks', 3, 'merges', 0], { row: 2, column: 0, rows: 1, columns: 2 }, ['value blocks[3].rows[2][1]', 'overlap blocks[3].merges[1]']],
    ['a shade past the table', ['blocks', 3, 'shading', 0, 'row'], 3, ['range blocks[3].shading[0]']],
    ['a range past a cell', ['blocks', 3, 'formats', 0, 'runs', 0, 'end'], 10, ['range blocks[3].formats[0].runs[0].end']],
    ['a page break in a cell', ['blocks', 3, 'formats', 0, 'layout', 0, 'pageBreak'], true, ['unknown-field blocks[3].formats[0].layout[0].pageBreak']],
    ['a picture that is a script', ['blocks', 0, 'src'], 'javascript:alert(1)', ['asset blocks[0].src']],
    ['a picture that can hold one', ['blocks', 0, 'src'], 'data:image/svg+xml;base64,AAAA', ['asset blocks[0].src']],
    ['text beside a centred picture', ['blocks', 0, 'align'], 'center', ['value blocks[0].wrap']],
    ['a picture cut away', ['blocks', 0, 'crop', 'left'], 95, ['value blocks[0].crop']],
    ['a payload its host refuses', ['blocks', 4, 'data', 'rows', 1, 'cents'], 1.5, ['payload blocks[4].data.rows[1].cents']],
    ['a payload its host cannot read', ['blocks', 4, 'data'], null, ['payload blocks[4].data']],
    ['an extension with no namespace', ['blocks', 4, 'type'], 'total', ['value blocks[4].type']],
    ['a default size of none', ['defaults'], { pt: 0 }, ['value defaults.pt']],
    ['a default font that is a style sheet', ['defaults'], { font: 'a"}' }, ['value defaults.font']],
    ['margins that meet', ['page', 'margins', 'left'], 185, ['value page.margins']],
    ['a header of two lines', ['page', 'header'], 'a\nb', ['value page.header']],
    ['an unknown sheet', ['page', 'size'], 'Letter', ['type page.size']],
    ['no page', ['page'], undefined, ['missing page']],
    ['a revision kept in it', ['revision'], 4, ['unknown-field revision']],
  ];
  for (const [name, path, value, expected] of cases) it(`${name}`, () => { expect(found(changed(path, value))).toEqual(expected); });

  it('says the block too', () => {
    expect(checkDocument(changed(['blocks', 2, 'paragraphs', 0], 4), host)).toEqual([{ path: 'blocks[2].paragraphs[0]', blockId: 'p2', code: 'type', message: 'must be a text' }]);
    expect(checkDocument(changed(['language'], ''), host)[0]).not.toHaveProperty('blockId');
  });

  it('takes only what JSON gives back', () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    for (const data of [undefined, Number.NaN, Infinity, 1n, () => 1, Symbol('x'), new Date(0), new Map(), { a: undefined }, Array(2), loop, [loop]]) {
      expect(checkDocument({ ...letter(), blocks: [{ ...totalBlock, type: 'other.map', data }] }, host).map((item) => item.path.slice(0, 14))).toEqual(['blocks[0].data']);
    }
    const deep = `${'['.repeat(5000)}${']'.repeat(5000)}`;
    expect(openDocument(JSON.stringify(withTotal({ ...totalBlock, data: 0 })).replace('"data":0', `"data":${deep}`), host).status).toBe('invalid');
  });

  it('still refuses once it has enough to say', () => {
    const many = { ...letter(), blocks: Array.from({ length: 200 }, (_, index) => ({ id: `x${index}`, kind: 'table' })) };
    expect(checkDocument(many, host)).toHaveLength(50);
    expect(checkBlocks([...many.blocks, stubTable()], host)).toHaveLength(50);
  });
  const stubTable = () => ({ id: 'last', kind: 'table', rows: [['a']], align: ['left'], header: false, formats: [{ row: 0, column: 0, runs: [{}] }], merges: [{}] });
});

describe('a change of a long document', () => {
  it('reads again only what is new, and counts all of it', () => {
    let reads = 0;
    const counting: EditorHost = { ...host, resolveAsset: (src) => { reads++; return src; } };
    const before = letter();
    const blocks = before.blocks.map((block) => (block.id === 'p2' ? { ...block, paragraphs: ['جديد', ''] } as Block : block));
    expect(checkChange(before, { ...before, blocks }, counting)).toEqual([]);
    expect(reads).toBe(0);
    // Wherever a limit falls that the document kept to, it is found where a whole reading finds it.
    const places = (problems: { code: string; path: string }[]) => problems.map(({ code, path }) => `${code} ${/^blocks(?:\[\d+\])?/u.exec(path)}`);
    const longer = { ...before, blocks: [...blocks, ...blocks.flatMap((block) => (block.kind === 'extension' ? [] : [{ ...block, id: `${block.id}-2` }]))] };
    for (const name of ['blocks', 'paragraphs', 'characters', 'runs', 'pictures'] as const) {
      let passed = 0;
      for (let most = 1; most < 400; most++) {
        const limited = { ...host, limits: { [name]: most } };
        if (checkDocument(before, limited).length) continue;
        const whole = places(checkDocument(longer, limited));
        expect(places(checkChange(before, longer, limited))).toEqual(whole);
        passed += whole.length;
      }
      expect([name, passed > 0]).toEqual([name, true]);
    }
    expect(checkChange(before, { ...before, blocks: [...blocks, { id: 'bad', kind: 'text', paragraphs: [] }] }, host)).toHaveLength(1);
  });
});

describe('what a host decides', () => {
  it('its limits, each said once where it is passed', () => {
    const over = (limits: EditorHost['limits']) => found(letter(), { ...host, limits });
    expect(over({ blocks: 4 })).toEqual(['limit blocks']);
    expect(over({ paragraphs: 4 })).toEqual(['limit blocks[2].paragraphs']);
    expect(over({ characters: 55 })).toEqual(['limit blocks[1].paragraphs[2]']);
    expect(over({ runs: 2 })).toEqual(['limit blocks[3].formats[0].runs']);
    expect(over({ tableRows: 2 })).toEqual(['limit blocks[3].rows']);
    expect(over({ tableColumns: 2 })).toEqual(['limit blocks[3].align']);
    expect(over({ cellCharacters: 8 })).toEqual(['limit blocks[3].rows[1][0]']);
    expect(over({ pictures: 2 })).toEqual(['limit blocks[3].pictures[1].src']);
    expect(over({ assetCharacters: 10 })).toContain('limit blocks[0].src');
    expect(over({ payloadCharacters: 50 })).toEqual(['limit blocks[4].data']);
  });

  it('its pictures', () => {
    const library: EditorHost = { ...host, resolveAsset: (src) => (src.startsWith('asset:') ? `/files/${src.slice(6)}` : null) };
    expect(found(changed(['blocks', 0, 'src'], 'asset:logo'), library)).toEqual(['asset blocks[3].pictures[0].src', 'asset blocks[3].pictures[1].src']);
    expect(found({ ...letter(), blocks: [{ id: 'a', kind: 'image', src: PICTURE, width: 10, ratio: 1, align: 'left' }] }, {})).toEqual([]);
  });
});
