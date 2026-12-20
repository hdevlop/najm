/**
 * The React editor as a person uses it, in a real browser, from the built
 * package: `bun run build && bun run test:browser`.
 * REACT_ROOT=<folder with another react and react-dom> checks that version,
 * HEADED=1 shows the browser, and words after the command name the checks.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium, type CDPSession } from 'playwright-core';
import type { Block, DocumentSelection, EditorDocument, ImageBlock, TableBlock, TextBlock } from '../../src';
import type { Page as Fixture, Shown } from './fixture';

const root = resolve(import.meta.dir, '../..');
const dist = (file: string) => resolve(root, 'dist', file);
if (!existsSync(dist('react.js'))) throw new Error('Build the package first: bun run build');
const reactRoot = resolve(process.env.REACT_ROOT ?? root);

const built = await Bun.build({
  entrypoints: [resolve(import.meta.dir, 'fixture.tsx')], target: 'browser', define: { 'process.env.NODE_ENV': '"development"' },
  plugins: [{
    name: 'built-package',
    setup(build) {
      build.onResolve({ filter: /\/src(\/react)?$/u }, ({ path }) => ({ path: dist(path.endsWith('react') ? 'react.js' : 'index.js') }));
      build.onResolve({ filter: /^(react|react-dom|scheduler)(\/.*)?$/u }, ({ path }) => ({ path: Bun.resolveSync(path, reactRoot) }));
    },
  }],
});
if (!built.success) throw new AggregateError(built.logs, 'The fixture does not build');
const script = await built.outputs[0].text();
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/fixture.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (pathname === '/styles.css') return new Response(readFileSync(dist('styles.css')), { headers: { 'content-type': 'text/css' } });
    if (pathname !== '/') return new Response(null, { status: 404 });
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><link rel="stylesheet" href="/styles.css"><style>body{margin:0}#root{display:flex;flex-wrap:wrap}section{flex:1 1 0;min-width:0}</style><div id="root"></div><script src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
  },
});

const browser = await chromium.launch({ headless: !process.env.HEADED });
const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
const page = await context.newPage();
const ime: CDPSession = await context.newCDPSession(page);
const noise: string[] = [];
page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) noise.push(message.text()); });
page.on('pageerror', (error) => noise.push(String(error)));
page.on('request', (request) => { if (!request.url().startsWith(server.url.href) && !request.url().startsWith('data:')) noise.push(`asked ${request.url()}`); });
await page.goto(server.url.href);

// ---- What the checks say ------------------------------------------------------

declare const window: Window & { page: Fixture };
const text = (id: string, paragraphs: string[], more: Partial<TextBlock> = {}): TextBlock => ({ id, kind: 'text', paragraphs, ...more });
const doc = (blocks: Block[], more: Partial<EditorDocument> = {}): EditorDocument => ({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks, ...more });
const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const image: Block = { id: 'logo', kind: 'image', src: PICTURE, width: 30, ratio: 2, align: 'left' };
const table: Block = { id: 'grid', kind: 'table', rows: [['Article', 'الكمية'], ['Papier 3/4', '2']], align: ['left', 'center'], header: true };
const sample = () => doc([
  text('p1', ['Objet de la réunion', 'Une moitié, 1/2 + x^2, reste.', 'مرحبا بكم'], { layout: [{ index: 0, title: true }, { index: 1, list: 'number' }] }),
  image, table, text('p2', ['Cordialement']),
]);

// As texts: a document's types are too deep for what `evaluate` works out of them.
const show = (editors: Record<string, Shown>, options?: { strict?: boolean }) => page.evaluate(([list, how]) => window.page.show(JSON.parse(list), how), [JSON.stringify(editors), options] as const);
/** Once what was asked for is drawn. */
const settled = () => page.evaluate(() => new Promise<void>((done) => { requestAnimationFrame(() => setTimeout(done)); }));
const valueOf = async (name = 'a') => { await settled(); return JSON.parse(await page.evaluate((key) => JSON.stringify(window.page.places[key].value), name)) as EditorDocument; };
const block = async <T extends Block = TextBlock>(id: string, name = 'a') => (await valueOf(name)).blocks.find((item) => item.id === id) as T;
/** Another document from outside. */
const set = (next: EditorDocument) => page.evaluate((document) => window.page.places.a.set(JSON.parse(document)), JSON.stringify(next));
const stateOf = (name = 'a') => page.evaluate((key) => window.page.places[key].editor.getState(), name);
const placeOf = (name = 'a') => page.evaluate((key) => { const { changes, refused, based } = window.page.places[key]; return { operations: changes.map((change) => change.operation), refused, based }; }, name);
const select = (selection: DocumentSelection, name = 'a') => page.evaluate(([key, where]) => window.page.places[key].editor.focus(JSON.parse(where)), [name, JSON.stringify(selection)] as const);
const focus = (blockId: string, start: number, end = start, name = 'a') => select({ blockId, start, end }, name);
const range = (a: [string, number], b: [string, number]): DocumentSelection => ({ anchor: { blockId: a[0], offset: a[1] }, focus: { blockId: b[0], offset: b[1] } });
const field = (id: string, name = 'a') => page.locator(`#${name} [data-block="${id}"]`);
const button = (label: string, name = 'a') => page.locator(`#${name} .ne-toolbar`).getByRole('button', { name: label, exact: true });
/** What the browser has selected, as the field's own words. */
const selected = () => page.evaluate(() => getSelection()!.toString());
/** Where the selection is: words of a text, a range as its two ends, cells, or a place beside a block. */
const at = async (name = 'a') => {
  const { selection } = await stateOf(name);
  if (!selection) return null;
  if ('start' in selection) return [selection.blockId, selection.start, selection.end];
  if ('anchor' in selection) return [selection.anchor, selection.focus].flatMap((point) => [point.blockId, point.whole ? 'whole' : point.offset]);
  return 'cells' in selection ? [selection.blockId, selection.cells.row, selection.cells.column, selection.cells.rows, selection.cells.columns] : ['before', selection.before];
};
const focused = () => page.evaluate(() => document.activeElement?.closest('section')?.id);
/** An input method writing step by step, then keeping its last words. */
async function compose(...steps: string[]) {
  for (const step of steps) await ime.send('Input.imeSetComposition', { text: step, selectionStart: step.length, selectionEnd: step.length });
  await ime.send('Input.insertText', { text: steps.at(-1)! });
}
/** The sheet as a reader has it: what is drawn, without what says it can be written. */
const drawn = async (name = 'a') => { await settled(); return page.evaluate((key) => Array.from(document.querySelectorAll(`#${key} .ne-sheet > [data-block]`), (item) => item.innerHTML), name); };

const wanted = process.argv.slice(2).join(' ').toLowerCase();
const failed: string[] = [];
let passed = 0;
async function check(name: string, run: () => Promise<void>) {
  if (wanted && !name.toLowerCase().includes(wanted)) return;
  noise.length = 0;
  try {
    await run();
    assert.deepEqual(noise, [], 'the page says nothing and asks for nothing');
    passed++;
    console.log(`ok    ${name}`);
  } catch (error) {
    failed.push(name);
    console.log(`FAIL  ${name}\n${error instanceof Error ? error.message : error}`);
  }
  await page.setViewportSize({ width: 1400, height: 1000 });
}

// ---- The checks -----------------------------------------------------------------

await check('two editors of the same blocks keep to themselves', async () => {
  await show({ a: { value: sample() }, b: { value: sample(), locale: 'ar' } });
  await focus('p1', 9, 11);
  assert.equal(await selected(), 'la');
  await page.keyboard.press('Control+b');
  assert.deepEqual((await block('p1')).runs, [{ start: 9, end: 11, bold: true }]);
  assert.deepEqual(await valueOf('b'), sample());

  await field('p2', 'b').click();
  await page.keyboard.press('End');
  assert.equal(await focused(), 'b');
  await compose('م', 'مر', 'مرحبا');
  assert.equal((await block('p2', 'b')).paragraphs[0], 'Cordialementمرحبا');
  assert.equal(await field('p2', 'b').innerText(), 'Cordialementمرحبا');
  assert.deepEqual((await block('p1')).runs, [{ start: 9, end: 11, bold: true }]);
  // Each has its own caret, bar and steps.
  assert.deepEqual([await at('a'), await at('b')], [['p1', 9, 11], ['p2', 17, 17]]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf('b'), sample());
  assert.equal((await block('p1')).runs!.length, 1);
  assert.deepEqual([(await stateOf('a')).canUndo, (await stateOf('b')).canUndo, (await stateOf('b')).canRedo], [true, false, true]);
  // The other's bar, with the focus here: its own words again, and the focus goes to them.
  await button('Undo').click();
  assert.deepEqual(await valueOf(), sample());
  assert.deepEqual([await focused(), await selected()], ['a', 'la']);
  await button('إعادة', 'b').click();
  assert.equal((await block('p2', 'b')).paragraphs[0], 'Cordialementمرحبا');
  assert.equal((await placeOf('a')).based && (await placeOf('b')).based, true);
});

await check('typing is undone by stretches, and a pause parts them', async () => {
  await show({ a: { value: doc([text('p', ['Un'])]), history: { pause: 400 } } });
  await focus('p', 2);
  await page.keyboard.type(' deux');
  await page.waitForTimeout(600);
  await page.keyboard.type(' trois');
  for (let index = 0; index < 3; index++) await page.keyboard.press('Backspace');
  assert.deepEqual((await block('p')).paragraphs, ['Un deux tr']);
  const seen: string[] = [];
  while ((await stateOf()).canUndo) { await page.keyboard.press('Control+z'); seen.push((await block('p')).paragraphs[0]); }
  assert.deepEqual(seen, ['Un deux trois', 'Un deux', 'Un']);
  assert.deepEqual(await at(), ['p', 2, 2]);
  await page.keyboard.press('Control+y');
  await page.keyboard.press('Control+Shift+z');
  assert.deepEqual([(await block('p')).paragraphs[0], await at()], ['Un deux trois', ['p', 13, 13]]);
  await page.keyboard.type('!');
  assert.equal((await stateOf()).canRedo, false);
});

await check('words go where the caret is, with the style asked for', async () => {
  await show({ a: { value: doc([text('p', ['Un deux'])]) } });
  await focus('p', 2);
  await button('Bold').click();
  assert.equal(await button('Bold').getAttribute('aria-pressed'), 'true');
  await page.keyboard.type(' et');
  await page.keyboard.press('Control+b');
  await page.keyboard.type(' plus');
  assert.deepEqual(await block('p'), text('p', ['Un et plus deux'], { runs: [{ start: 2, end: 5, bold: true }] }));
  // With the Arabic layout on, the key of B writes « لا ».
  await focus('p', 0, 2);
  await page.evaluate(() => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'لا', keyCode: 66, ctrlKey: true, bubbles: true, cancelable: true })));
  assert.deepEqual((await block('p')).runs, [{ start: 0, end: 5, bold: true }]);
  await page.keyboard.press('Control+Space');
  assert.deepEqual((await block('p')).runs, [{ start: 2, end: 5, bold: true }]);
});

await check('a command given before the browser says what is selected is for what is selected', async () => {
  await show({ a: { value: sample() } });
  await focus('p1', 0);
  await stateOf();
  // All in one turn: `selectionchange` comes after it.
  await page.evaluate(() => {
    const field = document.querySelector<HTMLElement>('#a [data-block=p2]')!;
    field.focus();
    getSelection()!.setBaseAndExtent(field.querySelector('span')!.firstChild!, 0, field.querySelector('span')!.firstChild!, 4);
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', keyCode: 66, ctrlKey: true, bubbles: true, cancelable: true }));
    getSelection()!.setBaseAndExtent(field.querySelector('span')!.firstChild!, 6, field.querySelector('span')!.firstChild!, 8);
    window.page.places.a.editor.format({ toggle: 'italic' });
  });
  assert.deepEqual(await block('p2'), text('p2', ['Cordialement'], { runs: [{ start: 0, end: 4, bold: true }, { start: 6, end: 8, italic: true }] }));
  assert.equal((await block('p1')).runs, undefined);
});

await check('what the browser selected last stays, whatever is drawn for what it selected before', async () => {
  await show({ a: { value: sample() } });
  await field('p2').click();
  await stateOf();
  // A double click: the caret of its first press is told, then the word is selected before that is drawn.
  await page.evaluate(() => {
    const words = document.querySelector('#a [data-block=p2] span')!.firstChild!;
    getSelection()!.collapse(words, 3);
    document.dispatchEvent(new Event('selectionchange'));
    getSelection()!.setBaseAndExtent(words, 0, words, 12);
  });
  await settled();
  assert.equal(await selected(), 'Cordialement');
  await page.keyboard.press('Control+b');
  assert.deepEqual((await block('p2')).runs, [{ start: 0, end: 12, bold: true }]);
});

await check('paragraphs, soft breaks, lists and pages', async () => {
  await show({ a: { value: doc([text('p', ['Un'])]) } });
  await focus('p', 2);
  await button('Numbered list').click();
  await page.keyboard.press('Enter');
  await page.keyboard.type('Deux');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('suite');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  assert.deepEqual(await block('p'), text('p', ['Un', 'Deux\nsuite', ''], { layout: [{ index: 0, list: 'number' }, { index: 1, list: 'number' }] }));
  assert.deepEqual(await page.locator('#a [data-marker]').evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.marker)), ['1.', '2.']);
  await page.keyboard.type('Fin');
  await page.keyboard.press('Home');
  await page.keyboard.press('Control+Enter');
  assert.deepEqual((await block('p')).layout!.at(-1), { index: 2, pageBreak: true });
  await page.keyboard.press('Control+Enter');
  for (let index = 0; index < 2; index++) await page.keyboard.press('Backspace');
  assert.deepEqual((await block('p')).paragraphs, ['Un', 'Deux\nsuitFin']);
  assert.deepEqual(await at(), ['p', 12, 12]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Backspace');
  assert.equal((await placeOf()).based, true);
});

await check('whole characters are deleted, whatever they are made of', async () => {
  await show({ a: { value: doc([text('p', ['كِتَاب 👨‍👩‍👧 é'])]) } });
  await focus('p', 16);
  const after: string[] = [];
  for (const key of ['Backspace', 'Backspace']) { await page.keyboard.press(key); after.push((await block('p')).paragraphs[0]); }
  await focus('p', 0);
  await page.keyboard.press('Delete');
  after.push((await block('p')).paragraphs[0]);
  assert.deepEqual(after, ['كِتَاب 👨‍👩‍👧é', 'كِتَاب é', 'تَاب é']);
});

await check('an input method writes over a selection and in mathematics', async () => {
  await show({ a: { value: doc([text('p', ['Soit 3/4 ici'], { runs: [{ start: 9, end: 12, italic: true }] })]) } });
  await focus('p', 9, 12);
  await compose('l', 'là');
  assert.deepEqual(await block('p'), text('p', ['Soit 3/4 là'], { runs: [{ start: 9, end: 11, italic: true }] }));
  // Between the fraction's figures: drawn again as one.
  await focus('p', 8);
  await compose('٢');
  assert.equal((await block('p')).paragraphs[0], 'Soit 3/4٢ là');
  assert.equal(await field('p').textContent(), 'Soit 3/4٢ là');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.equal((await block('p')).paragraphs[0], 'Soit 3/4 ici');
  // Given up: nothing is written.
  await focus('p', 4);
  await ime.send('Input.imeSetComposition', { text: 'x', selectionStart: 1, selectionEnd: 1 });
  await ime.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  assert.equal((await block('p')).paragraphs[0], 'Soit 3/4 ici');
  await focus('p', 4);
  await page.keyboard.type('s');
  assert.equal((await block('p')).paragraphs[0], 'Soits 3/4 ici');
});

for (const answer of ['refuse', 'ignore'] as const) {
  await check(`a host that ${answer}s a change has nothing changed`, async () => {
    await show({ a: { value: sample(), answer } });
    const before = await drawn();
    await focus('p2', 4, 6);
    await page.keyboard.type('x');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Control+b');
    await focus('p2', 4, 6);
    await compose('é');
    assert.deepEqual([await valueOf(), await drawn(), await at()], [sample(), before, ['p2', 4, 6]]);
    assert.equal(await selected(), 'ia');
    assert.equal((await stateOf()).canUndo, false);
    assert.deepEqual((await placeOf()).operations, ['write', 'write', 'format', 'write']);
  });
}

await check('what the document cannot hold is said, not written', async () => {
  await show({ a: { value: doc([text('p', ['1234'])]), limits: { characters: 6 } } });
  await focus('p', 4);
  await page.keyboard.type('5678');
  assert.equal((await block('p')).paragraphs[0], '123456');
  assert.deepEqual((await placeOf()).refused, ['limit', 'limit']);
  await page.keyboard.press('Backspace');
  assert.equal((await block('p')).paragraphs[0], '12345');
});

await check('a text begins in an empty document, and beside what is none', async () => {
  await show({ a: { value: doc([]) } });
  await page.locator('#a .ne-gap').click();
  await page.keyboard.type('Bonjour');
  await page.keyboard.press('Enter');
  await page.keyboard.type('à tous');
  const [written] = (await valueOf()).blocks as TextBlock[];
  assert.deepEqual(written.paragraphs, ['Bonjour', 'à tous']);
  while ((await stateOf()).canUndo) await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, []);
  // The same place again, its caret still there.
  await page.keyboard.type('Non');
  assert.deepEqual((await valueOf()).blocks, [{ ...written, paragraphs: ['Non'] }]);

  await show({ a: { value: doc([image, table]) } });
  assert.equal(await page.locator('#a .ne-gap').count(), 3);
  await page.locator('#a .ne-gap').nth(1).click();
  await compose('ب', 'بين');
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => item.kind), ['image', 'text', 'table']);
  assert.deepEqual((blocks[1] as TextBlock).paragraphs, ['بين']);
});

await check('the arrows go from one text to the next', async () => {
  await show({ a: { value: doc([text('p', ['Un', 'Deux']), table, text('q', ['Trois'])]) } });
  await focus('p', 7);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await at(), ['q', 0, 0]);
  await page.keyboard.press('ArrowUp');
  assert.deepEqual(await at(), ['p', 7, 7]);
  await page.keyboard.press('Control+a');
  assert.deepEqual(await at(), ['p', 0, 7]);
  // The mouse selects across paragraphs, and the keys write over it.
  const [from, to] = await Promise.all(['Un', 'Deux'].map((words) => field('p').getByText(words, { exact: true }).boundingBox()));
  await page.mouse.move(from!.x + 1, from!.y + 8);
  await page.mouse.down();
  await page.mouse.move(to!.x + to!.width, to!.y + 8, { steps: 4 });
  await page.mouse.up();
  assert.deepEqual(await at(), ['p', 0, 7]);
  await page.keyboard.type('X');
  assert.deepEqual((await block('p')).paragraphs, ['X']);
});

await check('plain copy, cut and paste', async () => {
  await show({ a: { value: sample() } });
  await focus('p1', 0, 49);
  await page.keyboard.press('Control+c');
  assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), 'Objet de la réunion\nUne moitié, 1/2 + x^2, reste.');
  await focus('p2', 12);
  await page.keyboard.press('Control+v');
  // A title keeps its own paragraph.
  assert.deepEqual((await block('p2')).paragraphs, ['Cordialement', 'Objet de la réunion', 'Une moitié, 1/2 + x^2, reste.']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+Shift+v');
  assert.deepEqual(await block('p2'), text('p2', ['CordialementObjet de la réunion', 'Une moitié, 1/2 + x^2, reste.']));
  await focus('p2', 0, 12);
  await page.keyboard.press('Control+x');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Cordialement');
  assert.equal((await block('p2')).paragraphs[0], 'Objet de la réunion');
  assert.deepEqual((await placeOf()).operations, ['paste', 'undo', 'paste', 'delete']);
});

await check('a reader reads: no key, paste, drop or command writes', async () => {
  await show({ a: { value: sample() }, b: { value: sample(), readOnly: true } });
  // The same words drawn the same way, without a place to write.
  assert.deepEqual(await drawn('b'), await drawn('a'));
  assert.equal(await page.locator('#b [contenteditable], #b .ne-toolbar, #b .ne-gap').count(), 0);
  await field('p2', 'b').dblclick();
  assert.equal(await selected(), 'Cordialement');
  await page.keyboard.press('Control+c');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Cordialement');
  for (const key of ['x', 'Enter', 'Delete', 'Control+b', 'Control+v', 'Control+x', 'Control+Enter', 'Control+z']) await page.keyboard.press(key);
  const answers = await page.evaluate(() => {
    const { editor } = window.page.places.b;
    editor.focus({ blockId: 'p2', start: 0, end: 4 });
    const sheet = document.querySelector('#b [data-block=p2]')!;
    const data = new DataTransfer();
    data.setData('text/plain', 'dropped');
    for (const type of ['dragover', 'drop']) sheet.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    sheet.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return [editor.format({ toggle: 'bold' }), editor.insertText('x'), editor.undo(), editor.redo(), editor.getState()];
  });
  assert.deepEqual(answers, [false, false, false, false, { readOnly: true, canUndo: false, canRedo: false, selection: null, text: null, selected: null }]);
  assert.deepEqual([await valueOf('b'), (await placeOf('b')).operations], [sample(), []]);
});

await check('copying can be refused', async () => {
  await page.evaluate(() => navigator.clipboard.writeText('before'));
  await show({ a: { value: sample(), permissions: { copy: false } }, b: { value: sample(), readOnly: true, permissions: { copy: false } } });
  await field('p2', 'b').dblclick();
  await page.keyboard.press('Control+c');
  await focus('p2', 0, 12);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+x');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'before');
  assert.deepEqual(await page.evaluate(() => ['a', 'b'].map((name) => document.querySelector(`#${name} [data-block=p2]`)!.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true })))), [false, false]);
  assert.deepEqual(await valueOf(), sample());
});

await check('a block of another app is kept, said and not written in', async () => {
  const foreign: Block = { id: 'total', kind: 'extension', type: 'invoice.total', version: 2, data: { secret: 'not shown' } };
  const value = doc([text('locked', ['Échéance'], { layout: [{ index: 0, annotations: { 'invoice.due': 'demain' } }] }), foreign, text('p', ['Fin'], { layout: [{ index: 0, annotations: { 'sample.mark': 1 } }] })]);
  await show({ a: { value } });
  assert.equal(await field('locked').getAttribute('contenteditable'), null);
  assert.match(await field('total').innerText(), /cannot be shown here.*invoice\.total/u);
  assert.doesNotMatch(await page.locator('#a').innerText(), /secret|not shown/u);
  await focus('p', 3);
  await page.keyboard.press('Enter');
  await page.keyboard.type('!');
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.slice(0, 2), value.blocks.slice(0, 2));
  assert.deepEqual(blocks[2], text('p', ['Fin', '!'], { layout: [{ index: 0, annotations: { 'sample.mark': 1 } }] }));
});

await check('the letter comes back from its JSON, and a new one starts anew', async () => {
  await show({ a: { value: sample() } });
  await focus('p2', 12);
  await page.keyboard.type(',');
  const [value, before] = [await valueOf(), await drawn()];
  // The same document in other objects: the steps and the caret stay.
  await set(JSON.parse(JSON.stringify(value)));
  assert.deepEqual([await drawn(), await at(), (await stateOf()).canUndo], [before, ['p2', 13, 13], true]);
  await set(doc([text('p2', ['Court'])]));
  assert.deepEqual([await at(), (await stateOf()).canUndo], [['p2', 5, 5], false]);
  await page.keyboard.type('!');
  assert.equal((await block('p2')).paragraphs[0], 'Court!');
  await show({ a: { value } });
  assert.deepEqual(await drawn(), before);
});

await check('what is no document is said, and nothing is made from it', async () => {
  await show({ a: { value: { ...sample(), blocks: [text('p', [])] } } });
  assert.match(await page.locator('#a [role=alert]').innerText(), /cannot be shown.*paragraphs/u);
  assert.deepEqual(await page.evaluate(() => { const { editor } = window.page.places.a; editor.focus(); return [editor.insertText('x'), editor.undo(), editor.getState().text]; }), [false, false, null]);
  await set(doc([text('p', ['Bon'])]));
  await focus('p', 3);
  await page.keyboard.type('!');
  assert.equal((await block('p')).paragraphs[0], 'Bon!');
});

await check('Strict Mode mounts it twice, and leaves nothing behind', async () => {
  await page.evaluate(() => window.page.clear());
  const before = await page.evaluate(() => window.page.listeners);
  await show({ a: { value: sample() }, b: { value: sample() } }, { strict: true });
  await focus('p2', 12);
  await page.keyboard.type(' !');
  await compose('é');
  await focus('p2', 0, 4, 'b');
  await page.keyboard.press('Control+i');
  assert.deepEqual([(await block('p2')).paragraphs[0], (await block('p2', 'b')).runs], ['Cordialement !é', [{ start: 0, end: 4, italic: true }]]);
  assert.deepEqual((await placeOf()).operations, ['write', 'write', 'write']);
  await focus('p2', 15);
  await page.keyboard.press('Control+z');
  assert.equal((await block('p2')).paragraphs[0], 'Cordialement');
  // Taken away in the middle of a word.
  await ime.send('Input.imeSetComposition', { text: 'x', selectionStart: 1, selectionEnd: 1 });
  await page.evaluate(() => window.page.clear());
  assert.equal(await page.evaluate(() => window.page.listeners), before);
  await show({ a: { value: sample() } });
  await focus('p2', 0);
  await page.keyboard.type('a');
  assert.equal((await block('p2')).paragraphs[0], 'aCordialement');
});

await check('the languages of the editor, the document and a paragraph are three', async () => {
  await show({ a: { value: sample(), locale: 'ar-MA', messages: { bold: 'سميك' } }, b: { value: { ...sample(), language: 'ar' }, locale: 'xx' } });
  const directions = (name: string) => page.evaluate((key) => [`#${key} .najm-editor`, `#${key} .ne-sheet`].map((item) => getComputedStyle(document.querySelector(item)!).direction), name);
  assert.deepEqual([await directions('a'), await directions('b')], [['rtl', 'ltr'], ['ltr', 'rtl']]);
  assert.equal(await button('سميك').count() + await button('مائل').count() + await button('Italic', 'b').count(), 3);
  const paragraphs = (name: string) => page.locator(`#${name} [data-block=p1] [data-paragraph]`).evaluateAll((items) => items.map((item) => getComputedStyle(item).direction));
  assert.deepEqual([await paragraphs('a'), await paragraphs('b')], [['ltr', 'ltr', 'rtl'], ['ltr', 'ltr', 'rtl']]);
  // A new paragraph goes its document's way until its words say theirs.
  await focus('p2', 12, 12, 'b');
  await page.keyboard.press('Enter');
  const last = page.locator('#b [data-block=p2] [data-paragraph]').last();
  assert.equal(await last.evaluate((item) => getComputedStyle(item).direction), 'rtl');
  await page.keyboard.type('Oui');
  assert.equal(await last.evaluate((item) => getComputedStyle(item).direction), 'ltr');
  await button('Right to left', 'b').click();
  assert.deepEqual((await block('p2', 'b')).layout, [{ index: 1, direction: 'rtl' }]);
});

await check('a host draws its own bar, with fields of its own', async () => {
  await show({ a: { value: sample(), ownBar: true, fonts: { fancy: 'Georgia, serif' } } });
  await focus('p2', 0, 4);
  await page.locator('#a .own input').fill('Bonjour');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+b');
  assert.deepEqual(await valueOf(), sample());
  assert.deepEqual((await stateOf()).selection, { blockId: 'p2', start: 0, end: 4 });
  await page.locator('#a .own button').click();
  assert.deepEqual((await block('p2')).runs, [{ start: 0, end: 4, color: 'c00000' }]);
  assert.deepEqual([await focused(), await selected(), await page.locator('#a .own button').innerText()], ['a', 'Cord', 'red true']);
  await page.evaluate(() => { const { editor } = window.page.places.a; editor.format({ font: 'fancy' }); editor.insertText('Re'); });
  assert.deepEqual(await block('p2'), text('p2', ['Reialement'], { runs: [{ start: 0, end: 2, color: 'c00000', font: 'fancy' }] }));
  assert.match(await field('p2').locator('span').first().evaluate((item) => getComputedStyle(item).fontFamily), /^Georgia/u);
});

await check('it looks as the document says, on a phone too', async () => {
  const value = { ...sample(), defaults: { font: 'Courier New', pt: 14 } };
  await show({ a: { value } });
  const look = await page.evaluate(() => {
    const of = (item: string) => getComputedStyle(document.querySelector(`#a ${item}`)!);
    return [of('.ne-sheet').fontFamily, of('.ne-sheet').fontSize, of('.ne-sheet').width, of('.ne-frac').display, of('[data-marker]').position].map((item) => item.replaceAll('"', ''));
  });
  assert.match(look[0], /^Courier New/u);
  assert.deepEqual([...look.slice(1, 3).map((item) => Math.round(parseFloat(item) * 10) / 10), ...look.slice(3)], [18.7, 793.7, 'inline-flex', 'relative']);
  await page.setViewportSize({ width: 360, height: 740 });
  assert.deepEqual(await page.evaluate(() => [document.documentElement.scrollWidth, document.querySelector('.ne-sheet')!.getBoundingClientRect().width]), [360, 360]);
  await focus('p2', 12);
  await page.keyboard.type('.');
  assert.equal(await field('p2').evaluate((item) => { const box = item.getBoundingClientRect(); return box.top >= 0 && box.bottom <= innerHeight; }), true, 'what is written is in sight');
});

// ---- Over several blocks --------------------------------------------------------

const ARABIC = 'مرحبا بكم في الاجتماع';
const two = () => doc([text('fr', ['Bonjour à tous, merci.'], { runs: [{ start: 0, end: 7, bold: true }] }), table, image, text('ar', [ARABIC, 'شكرا'], { layout: [{ index: 0, direction: 'rtl' }, { index: 1, direction: 'rtl' }] })], { language: 'fr' });
/** A clipboard as another program leaves it, pasted where the keyboard is. */
const paste = (data: Record<string, string>, files: { type: string; base64: string }[] = []) => page.evaluate(([items, own]) => {
  const transfer = new DataTransfer();
  for (const [type, value] of Object.entries(items)) transfer.setData(type, value);
  for (const { type, base64 } of own) transfer.items.add(new File([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], 'picture', { type }));
  document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer, bubbles: true, cancelable: true }));
}, [data, files] as const);
/** What a place has asked or been given. */
const asked = () => page.evaluate(() => { const { asked, stored, saves } = window.page.places.a; return { asked: [...asked], stored: stored.length, saves: saves.length }; });
const boxOf = async (id: string, words?: string) => (words ? field(id).getByText(words) : field(id)).first().boundingBox().then((box) => box!);
async function drag(from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await settled();
  await page.mouse.up();
}

await check('from a French paragraph to an Arabic one: replaced, undone and redone once each', async () => {
  for (const back of [false, true]) {
    await show({ a: { value: two() } });
    const [french, arabic] = [await boxOf('fr', ' à tous, merci.'), await boxOf('ar', ARABIC)];
    const ends = [{ x: french.x + 1, y: french.y + 8 }, { x: arabic.x + 1, y: arabic.y + 8 }];
    if (back) ends.reverse();
    await drag(ends[0], ends[1]);
    const taken = back ? ['ar', ARABIC.length, 'fr', 7] : ['fr', 7, 'ar', ARABIC.length];
    assert.deepEqual(await at(), taken);
    assert.deepEqual((await stateOf()).selected, { paragraphs: 2, tables: 1, pictures: 1, others: 0 });
    assert.equal(await page.locator('#a .ne-said').innerText(), 'Selected: Paragraphs 2, Tables 1, Pictures 1');
    assert.deepEqual(await page.evaluate(() => [CSS.highlights.get('ne-range')!.size, document.querySelectorAll('#a [data-selected]').length]), [2, 2]);
    await page.keyboard.type('؛');
    const written = await valueOf();
    assert.deepEqual(written.blocks.map((item) => item.id), ['fr']);
    assert.deepEqual((written.blocks[0] as TextBlock).paragraphs, ['Bonjour؛', 'شكرا']);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await valueOf(), two());
    assert.deepEqual(await at(), taken);
    assert.equal((await stateOf()).canUndo, false);
    await page.keyboard.press('Control+y');
    assert.deepEqual(await valueOf(), written);
    await page.keyboard.type('!');
    assert.equal((await block('fr')).paragraphs[0], 'Bonjour؛!');
  }
});

await check('an input method writes over what several blocks hold', async () => {
  await show({ a: { value: two() } });
  await select(range(['fr', 7], ['ar', 5]));
  assert.equal(await page.evaluate(() => document.activeElement!.className), 'ne-holder');
  await compose('ن', 'نع', 'نعم');
  assert.deepEqual((await valueOf()).blocks.map((item) => (item as TextBlock).paragraphs), [['Bonjourنعم بكم في الاجتماع', 'شكرا']]);
  await compose('ل', 'لا');
  assert.equal((await block('fr')).paragraphs[0], 'Bonjourنعملا بكم في الاجتماع');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), two());
  // Given up: nothing is written, and the selection is there.
  await ime.send('Input.imeSetComposition', { text: 'x', selectionStart: 1, selectionEnd: 1 });
  await ime.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 });
  assert.deepEqual(await valueOf(), two());
  assert.deepEqual(await at(), ['fr', 7, 'ar', 5]);
  await page.keyboard.press('Delete');
  assert.equal((await block('fr')).paragraphs[0], 'Bonjour بكم في الاجتماع');
});

await check('a style for what is selected, from the bar or the keys, and for the first key', async () => {
  await show({ a: { value: two() } });
  await select(range(['fr', 8], ['ar', 5]));
  await button('Italic').click();
  assert.deepEqual([(await block('fr')).runs, (await block('ar')).runs], [[{ start: 0, end: 7, bold: true }, { start: 8, end: 22, italic: true }], [{ start: 0, end: 5, italic: true }]]);
  assert.deepEqual(await at(), ['fr', 8, 'ar', 5]);
  await page.keyboard.press('Control+i');
  assert.deepEqual(await valueOf(), two());
  // A list opened from the bar, which has the keyboard meanwhile.
  await page.locator('#a .ne-toolbar select').selectOption('airy');
  assert.deepEqual([(await block('fr')).layout, (await block('ar')).layout?.[0]], [[{ index: 0, spacing: 'airy' }], { index: 0, direction: 'rtl', spacing: 'airy' }]);
  assert.deepEqual(await at(), ['fr', 8, 'ar', 5]);
  await page.keyboard.press('Control+m');
  assert.equal((await block('fr')).layout![0].indent, 1);
  await button('Decrease indent').click();
  assert.equal((await block('fr')).layout![0].indent, undefined);

  for (const [press, style] of [['Control+b', { bold: true }], ['Control+u', { underline: true }]] as const) {
    await show({ a: { value: doc([text('p', ['مرحبا'])]) } });
    await focus('p', 5);
    await page.keyboard.press(press);
    await compose('ا', 'اه');
    await page.keyboard.type('!');
    assert.deepEqual(await block('p'), text('p', ['مرحبااه!'], { runs: [{ start: 5, end: 8, ...style }] }));
  }
});

await check('a thing is taken whole, and cells by the rectangle', async () => {
  await show({ a: { value: two() } });
  await field('logo').locator('img').click();
  assert.deepEqual(await at(), ['logo', 'whole', 'logo', 'whole']);
  assert.equal(await page.locator('#a [data-block=logo][data-selected]').count(), 1);
  await page.keyboard.press('Control+x');
  assert.equal((await valueOf()).blocks.length, 3);
  await select({ blockId: 'fr', start: 7, end: 7 });
  await page.keyboard.press('Control+v');
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => item.kind), ['text', 'image', 'text', 'table', 'text']);
  assert.equal((blocks[1] as ImageBlock).src, PICTURE);
  for (let step = 0; step < 2; step++) await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), two());

  const cell = (place: string) => page.locator(`#a [data-block=grid] [data-cell="${place}"]`).boundingBox().then((box) => ({ x: box!.x + 5, y: box!.y + 5 }));
  await drag(await cell('0:1'), await cell('1:1'));
  assert.deepEqual(await at(), ['grid', 0, 1, 2, 1]);
  assert.equal(await page.locator('#a [data-cell][data-selected]').count(), 2);
  await button('Bold').click();
  assert.deepEqual((await block<TableBlock>('grid')).formats, [{ row: 0, column: 1, runs: [{ start: 0, end: 6, bold: true }] }, { row: 1, column: 1, runs: [{ start: 0, end: 1, bold: true }] }]);
  await page.keyboard.press('Delete');
  assert.deepEqual((await block<TableBlock>('grid')).rows, [['Article', ''], ['Papier 3/4', '']]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), two());
});

await check('the keys take a selection over the blocks and back', async () => {
  await show({ a: { value: two() } });
  await focus('fr', 20);
  for (let step = 0; step < 2; step++) await page.keyboard.press('Shift+ArrowRight');
  assert.deepEqual(await at(), ['fr', 20, 22]);
  await page.keyboard.press('Shift+ArrowRight');
  assert.deepEqual((await at())!.slice(0, 3), ['fr', 20, 'grid']);
  await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Shift+ArrowRight');
  assert.equal((await at())![2], 'ar');
  // In Arabic the line goes on to the left.
  const before = (await at())![3] as number;
  await page.keyboard.press('Shift+ArrowLeft');
  assert.equal((await at())![3], before + 1);
  await page.keyboard.press('Shift+ArrowRight');
  assert.equal((await at())![3], before);
  for (let step = 0; step < 4 && (await at())!.length > 3; step++) await page.keyboard.press('Shift+ArrowUp');
  assert.equal((await at())!.length, 3, 'back in its text, the selection is its own');

  await focus('fr', 3);
  await page.keyboard.press('Control+a');
  assert.deepEqual(await at(), ['fr', 0, 22]);
  await page.keyboard.press('Control+a');
  assert.deepEqual(await at(), ['fr', 0, 'ar', 26]);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await at(), ['ar', 26, 26]);
  await select(range(['fr', 7], ['ar', 5]));
  await page.keyboard.press('Escape');
  assert.deepEqual(await at(), ['ar', 5, 5]);
  // A click with Shift, and one without.
  await focus('fr', 2);
  const arabic = await boxOf('ar', 'شكرا');
  await page.keyboard.down('Shift');
  await page.mouse.click(arabic.x + 1, arabic.y + 8);
  await page.keyboard.up('Shift');
  assert.deepEqual(await at(), ['fr', 2, 'ar', 26]);
  await page.mouse.click(arabic.x + 1, arabic.y + 8);
  assert.deepEqual(await at(), ['ar', 26, 26]);
  // The keys of a page reading to its edge delete past it.
  await focus('ar', 0);
  await page.keyboard.press('Backspace');
  assert.deepEqual([(await valueOf()).blocks.length, (await at())![0]], [4, 'logo'], 'a thing is selected before it is deleted');
  await page.keyboard.press('Backspace');
  assert.deepEqual((await valueOf()).blocks.map((item) => item.id), ['fr', 'grid', 'ar']);
});

await check('by touch, a selection is taken further from the bar, and to a tap', async () => {
  await show({ a: { value: two() } });
  await focus('fr', 3);
  await button('Select more').click();
  assert.deepEqual(await at(), ['fr', 0, 'fr', 22]);
  await button('Select more').click();
  assert.deepEqual((await at())!.slice(2), ['grid', 'whole']);
  await field('ar').getByText('شكرا').dispatchEvent('click', { button: 0, ...(await boxOf('ar', 'شكرا').then(({ x, y }) => ({ clientX: x + 2, clientY: y + 8 }))) });
  assert.deepEqual(await at(), ['fr', 0, 'ar', 26]);
  await button('Bold').click();
  assert.equal((await block('ar')).runs?.[0].bold, true);
});

// ---- The clipboard ----------------------------------------------------------------

const CENTRE = '<p style="text-align:center"><b>Gras</b> et <span style="color:#c00000">rouge</span></p><p dir="rtl">مرحبا</p>';
const LOSES = `${CENTRE}<p>Un objet <object data="x"></object></p>`;

await check('what is copied here comes back whole, and reads elsewhere', async () => {
  const box: Block = { id: 'own', kind: 'extension', type: 'sample.box', version: 1, data: { label: 'total' } };
  const value = { ...two(), blocks: [...two().blocks.slice(0, 2), box, ...two().blocks.slice(2)] };
  await show({ a: { value }, b: { value: doc([text('q', ['Fin'])]) } });
  await select(range(['fr', 0], ['ar', ARABIC.length]));
  await page.keyboard.press('Control+c');
  const copied = await page.evaluate(async () => { const [item] = await navigator.clipboard.read(); return [await (await item.getType('text/plain')).text(), await (await item.getType('text/html')).text()]; });
  assert.match(copied[0].replaceAll('\r\n', '\n'), /^Bonjour à tous, merci\.\nArticle\tالكمية\nPapier 3\/4\t2\n\[total\]\n/u);
  assert.match(copied[1], /<table/u);
  assert.match(copied[1], /<img/u);
  await focus('q', 3, 3, 'b');
  await page.keyboard.press('Control+v');
  const pasted = (await valueOf('b')).blocks;
  assert.deepEqual(pasted.map((item) => item.kind), ['text', 'table', 'extension', 'image', 'text']);
  assert.deepEqual((pasted[0] as TextBlock), text('q', ['Fin', 'Bonjour à tous, merci.'], { runs: [{ start: 4, end: 11, bold: true }] }));
  assert.deepEqual((pasted[2] as typeof box).data, box.data);
  assert.deepEqual((pasted.at(-1) as TextBlock).paragraphs, [ARABIC]);
  assert.equal(new Set(pasted.map((item) => item.id)).size, 5);
  assert.ok(pasted.slice(1).every((item) => !value.blocks.some((own) => own.id === item.id)), 'copies have ids of their own');
  // The same words from another program are only words; a name that is not this copy's says nothing.
  await focus('q', 0, 26, 'b');
  await paste({ 'text/plain': 'Bonjour', 'text/html': '<div data-najm-editor="forged">Bonjour</div>' });
  assert.equal((await block('q', 'b')).paragraphs[0], 'Bonjour');
});

await check('a rich paste given up changes nothing, and one agreed to is one step', async () => {
  await show({ a: { value: two() } });
  await select(range(['fr', 7], ['ar', ARABIC.length]));
  await paste({ 'text/html': LOSES, 'text/plain': 'Gras et rouge' });
  const dialog = page.getByRole('alertdialog');
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /cannot be read are left out/u);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual([await valueOf(), await at(), (await stateOf()).canUndo], [two(), ['fr', 7, 'ar', ARABIC.length], false]);

  await paste({ 'text/html': LOSES, 'text/plain': 'Gras et rouge' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  // Again, with what nothing is lost of.
  await settled();
  await paste({ 'text/html': CENTRE, 'text/plain': 'Gras et rouge' });
  assert.equal(await dialog.count(), 0);
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => (item as TextBlock).paragraphs), [['BonjourGras et rouge', 'مرحبا', 'شكرا']]);
  const written = blocks[0] as TextBlock;
  assert.deepEqual(written.runs, [{ start: 0, end: 11, bold: true }, { start: 15, end: 20, color: 'c00000' }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), two());

  await paste({ 'text/html': LOSES, 'text/plain': 'Gras et rouge' });
  await dialog.getByRole('button', { name: 'Paste anyway' }).click();
  assert.equal((await valueOf()).blocks.length, 1);
  await page.keyboard.type('!');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), two());
  assert.deepEqual((await placeOf()).refused, []);
});

await check('a paste whose place changed meanwhile, or that cannot be read, is refused', async () => {
  await show({ a: { value: two() } });
  await focus('fr', 7);
  await paste({ 'text/html': LOSES, 'text/plain': 'x' });
  await page.getByRole('alertdialog').waitFor();
  const other = { ...two(), blocks: [text('fr', ['Autre'])] };
  await set(other);
  await page.getByRole('alertdialog').waitFor({ state: 'detached' });
  assert.deepEqual(await valueOf(), other);
  await focus('fr', 5);
  await paste({ 'text/html': '<p><img src="https://example.com/secret.png"></p>' });
  await paste({});
  assert.deepEqual([await valueOf(), (await placeOf()).refused], [other, ['stale', 'unreadable', 'empty']]);
  // The host answers itself.
  await show({ a: { value: two(), confirm: false }, b: { value: two(), confirm: true } });
  for (const name of ['a', 'b']) {
    await focus('fr', 7, 7, name);
    await paste({ 'text/html': LOSES, 'text/plain': 'x' });
    await settled();
  }
  assert.deepEqual([await valueOf('a'), (await asked()).asked, (await placeOf('b')).operations], [two(), ['objects'], ['paste']]);
  assert.equal(await page.getByRole('alertdialog').count(), 0);
});

await check('pictures are read, kept by the host, and waited for', async () => {
  const base64 = PICTURE.split(',')[1];
  await show({ a: { value: doc([text('p', ['Avant après'])]) } });
  await focus('p', 5);
  await paste({}, [{ type: 'image/png', base64 }]);
  await page.locator('#a img').waitFor();
  let { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => item.kind), ['text', 'image', 'text']);
  assert.match((blocks[1] as ImageBlock).src, /^data:image\//u);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, [text('p', ['Avant après'])]);

  await show({ a: { value: doc([text('p', ['Avant après'])]), store: true } });
  await focus('p', 5);
  await paste({ 'text/html': `<p>Voici <img src="${PICTURE}" width="200" height="100"></p>`, 'text/plain': 'Voici' });
  await page.waitForFunction(() => window.page.places.a.stored.length === 1);
  assert.equal((await valueOf()).blocks.length, 1, 'nothing before the picture is kept');
  // Written meanwhile: what was chosen is no more, and the answer comes too late.
  await page.keyboard.type('!');
  await page.evaluate(() => window.page.places.a.stored[0]());
  await settled();
  assert.deepEqual([(await valueOf()).blocks, (await placeOf()).refused], [[text('p', ['Avant! après'])], ['stale']]);
});

await check('a page of Word comes with its lists, its table and its pictures', async () => {
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><!--StartFragment-->
    <p class=MsoNormal style='text-indent:0'><b><u>Titre</u></b></p>
    <p class=MsoListParagraph style='mso-list:l0 level1 lfo1'><![if !supportLists]><span style='mso-list:Ignore'>1.<span>&nbsp; </span></span><![endif]>Premier</p>
    <table border=1><tr><td colspan=2><p>Haut</p></td></tr><tr><td><p>A</p></td><td><p>B</p></td></tr></table>
    <p class=MsoNormal dir=RTL>السؤال<o:p></o:p></p><!--EndFragment--></body></html>`;
  await show({ a: { value: doc([text('p', ['Fin'])]) } });
  await focus('p', 3);
  await paste({ 'text/html': html, 'text/plain': 'Titre' });
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => item.kind), ['text', 'table', 'text']);
  const [first, grid, last] = blocks as [TextBlock, TableBlock, TextBlock];
  assert.match(first.paragraphs.join('|'), /Titre\|Premier$/u);
  assert.equal(first.layout?.find((item) => item.index === first.paragraphs.length - 1)?.list, 'number');
  assert.deepEqual([grid.rows, grid.merges], [[['Haut', ''], ['A', 'B']], [{ row: 0, column: 0, rows: 1, columns: 2 }]]);
  assert.deepEqual(last.paragraphs, ['السؤال']);
});

// ---- Looking for words, steps and saving --------------------------------------------

await check('words are found everywhere, and others put in their place', async () => {
  const value = doc([text('p', ['Été, été et ete.']), { ...(table as TableBlock), rows: [['été', 'x'], ['y', 'z']], align: ['left', 'center'] }, text('q', ['Un été'])]);
  await show({ a: { value }, b: { value, readOnly: true } });
  await focus('p', 9);
  await page.keyboard.press('Control+f');
  const find = page.locator('#a .ne-find');
  await page.keyboard.type('été');
  const count = () => find.locator('output').innerText();
  const all = Number((await count()).split('/')[1]);
  assert.ok(all >= 4, await count());
  assert.deepEqual(await valueOf(), value, 'the words looked for are not written in the document');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Shift+Enter');
  await find.getByLabel('Match case').check();
  assert.ok(Number((await count()).split('/')[1]) < all);
  await find.getByLabel('Match case').uncheck();
  await page.keyboard.press('Control+h');
  await find.getByLabel('Replace with').fill('hiver');
  await find.getByRole('button', { name: 'Replace', exact: true }).click();
  assert.equal(Number((await count()).split('/')[1]), all - 1);
  await find.getByRole('button', { name: 'Replace all' }).click();
  assert.equal(await count(), `Replaced: ${all - 1}`);
  const { blocks } = await valueOf();
  assert.deepEqual([(blocks[1] as TableBlock).rows[0][0], (blocks[2] as TextBlock).paragraphs], ['hiver', ['Un hiver']]);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value, 'all replaced is one step');
  await find.getByRole('textbox', { name: 'Find' }).focus();
  await page.keyboard.press('Escape');
  assert.equal(await find.count(), 0);
  assert.equal(await focused(), 'a');

  await page.locator('#b .ne-sheet').click();
  await page.keyboard.press('Control+f');
  await page.keyboard.type('un été');
  assert.equal(await page.locator('#b .ne-find output').innerText(), '1 / 1');
  assert.deepEqual(await valueOf('b'), value);
});

await check('a host keeps the steps itself, and steps kept from before go on', async () => {
  await show({ a: { value: doc([text('p', ['Un'])]), ownSteps: true } });
  await focus('p', 2);
  await page.keyboard.type('!');
  await page.keyboard.press('Control+b');
  await page.keyboard.type('?');
  assert.deepEqual([(await stateOf()).canUndo, await page.evaluate(() => window.page.places.a.editor.getHistory().past.length)], [true, 0]);
  await button('Undo').click();
  assert.equal((await block('p')).paragraphs[0], 'Un!');
  await button('Redo').click();
  assert.deepEqual(await block('p'), text('p', ['Un!?'], { runs: [{ start: 3, end: 4, bold: true }] }));

  const key = (revision: string) => ({ scope: { app: 'test', account: '1', owner: 'x', document: 'd' }, revision });
  await show({ a: { value: two() } });
  await field('logo').locator('img').click();
  await page.keyboard.press('Delete');
  const after = await valueOf();
  const kept = await page.evaluate((own) => window.page.places.a.keep(own), key('7'));
  await show({ a: { value: after, kept: { text: kept, key: key('7') } }, b: { value: after, kept: { text: kept, key: key('8') } } });
  assert.deepEqual([(await stateOf('a')).canUndo, (await stateOf('b')).canUndo], [true, false]);
  await button('Undo').click();
  assert.deepEqual(await valueOf(), two());
});

await check('what could not be saved stays, and a late answer says nothing of what came after', async () => {
  await show({ a: { value: doc([text('p', [''])]), saving: { delay: 60, maxWait: 5000 } } });
  const status = () => page.evaluate(() => window.page.places.a.autosave!.status);
  const answer = async (index: number, right: boolean) => { await page.evaluate(([which, how]) => window.page.places.a.saves[which].answer(how), [index, right] as const); await settled(); };
  const saves = (count: number) => page.waitForFunction((wanted) => window.page.places.a.saves.length === wanted, count);
  const sent = (index: number) => page.evaluate((which) => JSON.stringify(window.page.places.a.saves[which].value.blocks[0]), index).then((value) => (JSON.parse(value) as TextBlock).paragraphs[0]);
  await focus('p', 0);
  assert.equal(await status(), 'saved');
  await page.keyboard.type('Un');
  assert.equal(await status(), 'dirty');
  await saves(1);
  assert.deepEqual([await status(), await sent(0)], ['saving', 'Un']);
  // Written while it is being saved, and refused.
  await page.keyboard.type(' deux');
  await answer(0, false);
  assert.deepEqual([await status(), (await block('p')).paragraphs[0], (await asked()).saves], ['failed', 'Un deux', 1]);
  await page.evaluate(() => void window.page.places.a.autosave!.flush());
  await saves(2);
  assert.equal(await sent(1), 'Un deux');
  await page.keyboard.type(' trois');
  await answer(1, true);
  assert.notEqual(await status(), 'saved', 'the answer is for what was sent');
  await saves(3);
  assert.equal(await sent(2), 'Un deux trois');
  await answer(2, true);
  assert.equal(await status(), 'saved');
});

await check('mathematics can be turned off', async () => {
  const value = doc([text('p', ['Le 3/4 et x^2']), table]);
  await show({ a: { value, math: false }, b: { value } });
  assert.deepEqual([await page.locator('#a .ne-frac').count(), await page.locator('#b .ne-frac').count()], [0, 2]);
  await focus('p', 6);
  await page.keyboard.press('Backspace');
  assert.equal((await block('p')).paragraphs[0], 'Le 3/ et x^2');
});

const react = await page.evaluate(() => window.page.react);
await browser.close();
await server.stop(true);
console.log(`\n${passed} passed, ${failed.length} failed, with React ${react}`);
process.exit(failed.length ? 1 : 0);
