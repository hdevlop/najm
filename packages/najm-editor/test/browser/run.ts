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
import type { Block, EditorDocument, TextBlock } from '../../src';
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
const focus = (blockId: string, start: number, end = start, name = 'a') => page.evaluate(([key, at]) => window.page.places[key].editor.focus(at), [name, { blockId, start, end }] as const);
const field = (id: string, name = 'a') => page.locator(`#${name} [data-block="${id}"]`);
const button = (label: string, name = 'a') => page.locator(`#${name} .ne-toolbar`).getByRole('button', { name: label, exact: true });
/** What the browser has selected, as the field's own words. */
const selected = () => page.evaluate(() => getSelection()!.toString());
const at = async (name = 'a') => { const { selection } = await stateOf(name); return selection && [selection.blockId, selection.start, selection.end]; };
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
  assert.deepEqual((await block('p2')).paragraphs, ['CordialementObjet de la réunion', 'Une moitié, 1/2 + x^2, reste.']);
  await focus('p2', 0, 12);
  await page.keyboard.press('Control+x');
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Cordialement');
  assert.equal((await block('p2')).paragraphs[0], 'Objet de la réunion');
  assert.deepEqual((await placeOf()).operations, ['paste', 'delete']);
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
  assert.deepEqual(answers, [false, false, false, false, { readOnly: true, canUndo: false, canRedo: false, selection: null, text: null }]);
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

const react = await page.evaluate(() => window.page.react);
await browser.close();
await server.stop(true);
console.log(`\n${passed} passed, ${failed.length} failed, with React ${react}`);
process.exit(failed.length ? 1 : 0);
