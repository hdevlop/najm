/**
 * The React editor as a person uses it, in a real browser, from the built
 * package: `bun run build && bun run test:browser`.
 * REACT_ROOT=<folder with another react and react-dom> checks that version,
 * HEADED=1 shows the browser, and words after the command name the checks.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drawShapes } from '../../src/docx/shape';
import { chromium, type CDPSession } from 'playwright-core';
import type { Block, DocumentPoint, DocumentSelection, EditorDocument, ImageBlock, TableBlock, TextBlock } from '../../src';
import type { NamedStyle } from '../../src/react';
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
/**
 * The pages are counted as Times New Roman fills them. Liberation Serif, which stands in for it on Linux, is
 * as wide in Latin letters and has no Arabic ones: whatever font then draws them is 11 to 28 % wider, and a
 * document takes a page more. FreeSerif, installed with Playwright's browsers, is within 3 %.
 */
const TIMES = process.platform === 'linux' ? '@font-face{font-family:"Times New Roman";src:local("FreeSerif");unicode-range:U+0600-06FF}' : '';
const server = Bun.serve({
  port: 0, hostname: '127.0.0.1',
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === '/fixture.js') return new Response(script, { headers: { 'content-type': 'text/javascript' } });
    if (pathname === '/styles.css') return new Response(TIMES + readFileSync(dist('styles.css'), 'utf8'), { headers: { 'content-type': 'text/css' } });
    if (pathname !== '/') return new Response(null, { status: 404 });
    return new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="icon" href="data:,"><link rel="stylesheet" href="/styles.css"><style>body{margin:0}#root{display:flex;flex-wrap:wrap}section{flex:1 1 0;min-width:0}</style><div id="root"></div><script src="/fixture.js"></script>', { headers: { 'content-type': 'text/html' } });
  },
});

const browser = await chromium.launch({ headless: !process.env.HEADED });
const context = await browser.newContext({ viewport: { width: 1400, height: 1000 }, permissions: ['clipboard-read', 'clipboard-write'] });
// The printer window is the browser's own: what would go to it is kept instead.
await context.addInitScript(() => { if (window !== window.top) window.print = () => { const top = window.top as Window & { sent?: string; prints?: number }; top.sent = `<!doctype html>${document.documentElement.outerHTML}`; top.prints = (top.prints ?? 0) + 1; window.dispatchEvent(new Event('afterprint')); }; });
const page = await context.newPage();
const ime: CDPSession = await context.newCDPSession(page);
const noise: string[] = [];
page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) noise.push(message.text()); });
page.setDefaultTimeout(Number(process.env.WAIT ?? 30000));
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
const field = (id: string, name = 'a') => page.locator(`#${name} .ne-sheet [data-block="${id}"]`);
const button = (label: string, name = 'a') => page.locator(`#${name} .ne-toolbar`).getByRole('button', { name: label, exact: true });
/** What the browser has selected, as the field's own words. */
const selected = () => page.evaluate(() => getSelection()!.toString());
/** Where the selection is: words of a text or of a cell, a picture in one, a range as its two ends, cells, or a place beside a block. */
const at = async (name = 'a') => {
  const { selection } = await stateOf(name);
  if (!selection) return null;
  if ('picture' in selection) return [selection.blockId, `${selection.cell.row}:${selection.cell.column}`, 'picture', selection.picture];
  if ('start' in selection) return [selection.blockId, ...(selection.cell ? [`${selection.cell.row}:${selection.cell.column}`] : []), selection.start, selection.end];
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
const drawn = async (name = 'a') => { await settled(); return page.evaluate((key) => Array.from(document.querySelectorAll(`#${key} .ne-sheet > [data-block]`), (item) => item.innerHTML.replace(/<div class="ne-cell"[^>]*>((?:<div data-paragraph.*?<\/div>)+)<\/div>/gu, '$1')), name); };

const wanted = process.argv.slice(2).join(' ').toLowerCase();
/** `SHARD=2/4`: this run's share of the checks, for several at once, each with its own server and browser. */
const [ofShares, shares] = (process.env.SHARD ?? '1/1').split('/').map(Number);
assert.ok(ofShares >= 1 && ofShares <= shares, 'SHARD is one of its shares, as 2/4');
let inTurn = 0;
const failed: string[] = [];
let passed = 0;
async function check(name: string, run: () => Promise<void>) {
  if (wanted && !name.toLowerCase().includes(wanted)) return;
  if (inTurn++ % shares !== ofShares - 1) return;
  noise.length = 0;
  // A copy the check before left unread is not this one's.
  await page.evaluate(() => { delete (window as unknown as { sent?: string }).sent; });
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
    const field = document.querySelector<HTMLElement>('#a .ne-sheet [data-block=p2]')!;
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
    const words = document.querySelector('#a .ne-sheet [data-block=p2] span')!.firstChild!;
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
  assert.deepEqual(await page.locator('#a .ne-sheet [data-marker]').evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.marker)), ['1.', '2.']);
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
  // Through the table, its first column.
  const ways: unknown[][] = [];
  for (let step = 0; step < 3; step++) { await page.keyboard.press('ArrowDown'); ways.push((await at())!.slice(0, 2)); }
  assert.deepEqual([ways.slice(0, 2), ways[2][0]], [[['grid', '0:0'], ['grid', '1:0']], 'q']);
  for (let step = 0; step < 3; step++) await page.keyboard.press('ArrowUp');
  const back = (await at())!;
  assert.ok(back[0] === 'p' && Number(back[1]) >= 5, `${back}`);
  // Midway in a paragraph: on its last line, the next press leaves.
  await focus('p', 1);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual((await at())![0], 'p');
  await page.keyboard.press('ArrowDown');
  assert.deepEqual((await at())!.slice(0, 2), ['grid', '0:0']);
  await focus('p', 7);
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
    const sheet = document.querySelector('#b .ne-sheet [data-block=p2]')!;
    const data = new DataTransfer();
    data.setData('text/plain', 'dropped');
    for (const type of ['dragover', 'drop']) sheet.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
    sheet.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    return [editor.format({ toggle: 'bold' }), editor.insertText('x'), editor.undo(), editor.redo(), editor.getState()];
  });
  assert.deepEqual(answers, [false, false, false, false, { readOnly: true, canUndo: false, canRedo: false, selection: null, text: null, selected: null, table: null, picture: null, pages: 1, extension: null }]);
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
  assert.deepEqual(await page.evaluate(() => ['a', 'b'].map((name) => document.querySelector(`#${name} .ne-sheet [data-block=p2]`)!.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true })))), [false, false]);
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
  const paragraphs = (name: string) => page.locator(`#${name} .ne-sheet [data-block=p1] [data-paragraph]`).evaluateAll((items) => items.map((item) => getComputedStyle(item).direction));
  assert.deepEqual([await paragraphs('a'), await paragraphs('b')], [['ltr', 'ltr', 'rtl'], ['ltr', 'ltr', 'rtl']]);
  // A new paragraph goes its document's way until its words say theirs.
  await focus('p2', 12, 12, 'b');
  await page.keyboard.press('Enter');
  const last = page.locator('#b .ne-sheet [data-block=p2] [data-paragraph]').last();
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
  await page.locator('#a .ne-sheet[data-view=flow]').waitFor();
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
  assert.equal(await page.locator('#a .ne-sheet [data-block=logo][data-selected]').count(), 1);
  await page.keyboard.press('Control+x');
  assert.equal((await valueOf()).blocks.length, 3);
  await select({ blockId: 'fr', start: 7, end: 7 });
  await page.keyboard.press('Control+v');
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => item.kind), ['text', 'image', 'text', 'table', 'text']);
  assert.equal((blocks[1] as ImageBlock).src, PICTURE);
  for (let step = 0; step < 2; step++) await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), two());

  const cell = (place: string) => page.locator(`#a .ne-sheet [data-block=grid] [data-cell="${place}"]`).boundingBox().then((box) => ({ x: box!.x + 5, y: box!.y + 5 }));
  await drag(await cell('0:1'), await cell('1:1'));
  assert.deepEqual(await at(), ['grid', 0, 1, 2, 1]);
  assert.equal(await page.locator('#a .ne-sheet [data-cell][data-selected]').count(), 2);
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
  await page.locator('#a .ne-sheet img').waitFor();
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

await check('an edit is saved with its own document, never with the one shown after it', async () => {
  const saves = () => page.evaluate(() => window.page.saver.saves.map(({ doc, value }) => `${doc}:${value}`));
  const set = (next: { doc?: 'A' | 'B'; value?: string; enabled?: boolean }) => page.evaluate((change) => window.page.saver.set(change), next);
  const wait = () => page.waitForTimeout(150);
  for (const strict of [false, true]) {
    // Written in A, then B shown at once with saving off: A's edit goes to A, and B gets nothing.
    for (const keyed of [true, false]) {
      await page.evaluate(([first, inStrict]) => window.page.showSaver(first, { strict: inStrict }), [{ doc: 'A', value: 'a0', enabled: true, keyed }, strict] as const);
      await set({ value: 'a1' });
      await set({ doc: 'B', value: 'b0', enabled: false });
      await wait();
      assert.deepEqual(await saves(), ['A:a1'], `keyed ${keyed}, strict ${strict}`);
    }
    // The same with saving on in B: B starts saved, and its own edits go to it.
    await page.evaluate((inStrict) => window.page.showSaver({ doc: 'A', value: 'a0', enabled: true, keyed: true }, { strict: inStrict }), strict);
    await set({ value: 'a1' });
    await set({ doc: 'B', value: 'b0' });
    await wait();
    assert.deepEqual([await saves(), await page.evaluate(() => window.page.saver.autosave!.status)], [['A:a1'], 'saved']);
    // Read the synchronous render before the 30 ms timer can fire between Playwright calls.
    assert.equal(await page.evaluate(() => {
      window.page.saver.set({ value: 'b1' });
      return window.page.saver.autosave!.status;
    }), 'dirty');
    await wait();
    assert.deepEqual(await saves(), ['A:a1', 'B:b1']);
  }
});

await check('a document left and come back to keeps its saves in order: the last one sent is the last one kept', async () => {
  const set = (next: { doc?: 'A' | 'B'; value?: string }) => page.evaluate((change) => window.page.saver.set(change), next);
  const saver = () => page.evaluate(() => ({ saves: window.page.saver.saves.map(({ doc, value }) => `${doc}:${value}`), done: [...window.page.saver.done], status: window.page.saver.autosave!.status }));
  await page.evaluate(() => window.page.showSaver({ doc: 'A', value: 'a0', enabled: true, keyed: true }, { hold: true }));
  await set({ value: 'a1' });
  await page.waitForFunction(() => window.page.saver.saves.length === 1);
  // To B and straight back to A, written in again while A's first save is on its way.
  await set({ doc: 'B', value: 'b0' });
  await set({ doc: 'A', value: 'a1' });
  await set({ value: 'a2' });
  await page.waitForTimeout(200);
  assert.deepEqual((await saver()).saves, ['A:a1'], 'the second waits for the first');
  await page.evaluate(() => window.page.saver.answer());
  await page.waitForFunction(() => window.page.saver.saves.length === 2);
  await page.evaluate(() => window.page.saver.answer());
  await page.waitForFunction(() => window.page.saver.done.length === 2);
  await settled();
  assert.deepEqual(await saver(), { saves: ['A:a1', 'A:a2'], done: ['A:a1', 'A:a2'], status: 'saved' });
});

await check('a change that brings a block the host does not know can be undone, and one it keeps is not replaced by it', async () => {
  const box = (label: string, version = 1) => ({ id: 'box', kind: 'extension' as const, type: 'sample.box', version, data: { label } });
  const first = doc([text('p', ['Avant']), box('libre')]);
  await show({ a: { value: first } });
  const replace = (next: EditorDocument) => page.evaluate((other) => window.page.places.a.editor.run({ type: 'replaceDocument', document: JSON.parse(other) }), JSON.stringify(next));
  assert.equal(await replace(doc([text('p', ['Après']), box('libre', 2)])), true);
  assert.equal((await stateOf()).canUndo, true);
  await page.evaluate(() => window.page.places.a.editor.undo());
  assert.deepEqual(await valueOf(), first, 'undone');
  // A box its host keeps is not replaced by one of a version it does not know.
  const kept = doc([text('p', ['Avant']), box('fixed')]);
  await show({ a: { value: kept } });
  assert.equal(await replace(doc([text('p', ['Avant']), box('fixed', 2)])), false);
  assert.deepEqual([await valueOf(), (await asked()).saves, await page.evaluate(() => window.page.places.a.refused)], [kept, 0, ['kept']]);
});

await check('another document in the same editor brings none of the last one’s steps', async () => {
  const set = (next: EditorDocument) => page.evaluate((other) => window.page.places.a.set(JSON.parse(other)), JSON.stringify(next));
  const words = async () => (await block('p')).paragraphs[0];
  // B with the same block ids as A.
  await show({ a: { value: doc([text('p', ['Document A'])]) } });
  await focus('p', 10);
  await page.keyboard.type(' écrit');
  await set(doc([text('p', ['Document B'])]));
  await page.keyboard.press('Control+z');
  assert.deepEqual([await words(), (await stateOf()).canUndo], ['Document B', false], 'other words');
  // B the same as A is now, word for word (a copy, or two blank ones), named so by the host: its own steps too.
  const named = (id: string, next: EditorDocument) => page.evaluate(([name, other]) => window.page.places.a.setDocument(name, JSON.parse(other)), [id, JSON.stringify(next)] as const);
  await show({ a: { value: doc([text('p', ['Même'])]), documentId: 'A' } });
  await focus('p', 4);
  await page.keyboard.type(' texte');
  // A itself in other objects, as a host that stores it as JSON gives it back: its steps stay.
  await named('A', doc([text('p', ['Même texte'])]));
  assert.equal((await stateOf()).canUndo, true, 'A again');
  await named('B', doc([text('p', ['Même texte'])]));
  await page.keyboard.press('Control+z');
  assert.deepEqual([await words(), (await stateOf()).canUndo], ['Même texte', false], 'named B');
  // Back to A by its name: a document of its own again, with nothing of B's.
  await focus('p', 10);
  await page.keyboard.type('?');
  assert.equal(await words(), 'Même texte?');
  await named('A', doc([text('p', ['Même texte'])]));
  await page.keyboard.press('Control+z');
  assert.deepEqual([await words(), (await stateOf()).canUndo], ['Même texte', false], 'A after B');
});

await check('left with a save on its way and come back to, a document never has an older value kept after a newer one', async () => {
  const set = (next: { doc?: 'A' | 'B'; value?: string }) => page.evaluate((change) => window.page.saver.set(change), next);
  for (const remount of [false, true]) {
    await page.evaluate((own) => window.page.showSaver({ doc: 'A', value: 'a0', enabled: true, keyed: true, remount: own }, { hold: true }), remount);
    await set({ value: 'a1' });
    await page.waitForFunction(() => window.page.saver.saves.length === 1);
    // Written while A1 is on its way, then B, then A again as it is, written in once more.
    await set({ value: 'a2' });
    await set({ doc: 'B', value: 'b0' });
    await set({ doc: 'A', value: 'a2' });
    await set({ value: 'a3' });
    // Every save answered as it comes, the oldest first.
    for (let turn = 0; turn < 8; turn++) {
      await page.waitForTimeout(120);
      if (!(await page.evaluate(() => window.page.saver.waiting.length))) break;
      await page.evaluate(() => window.page.saver.answer());
    }
    const done = await page.evaluate(() => [...window.page.saver.done]);
    assert.equal(done.at(-1), 'A:a3', `remount ${remount}: ${done.join(' → ')}`);
    assert.ok(!done.slice(done.indexOf('A:a3')).includes('A:a2'), done.join(' → '));
  }
});

await check('a document opened again from an older copy keeps what was written here, and says it', async () => {
  const set = (next: { doc?: 'A' | 'B'; value?: string; mount?: number }) => page.evaluate((change) => window.page.saver.set(change), next);
  const state = () => page.evaluate(() => { const { status, dirty, draft } = window.page.saver.autosave!; return { status, dirty, draft }; });
  for (const remount of [false, true]) {
    await page.evaluate((own) => window.page.showSaver({ doc: 'A', value: 'a0', enabled: true, keyed: true, remount: own }, { hold: true }), remount);
    await set({ value: 'a1' });
    await page.waitForFunction(() => window.page.saver.saves.length === 1);
    await set({ value: 'a2' });
    await set({ doc: 'B', value: 'b0' });
    // A opened again with what the server had before both saves came.
    await set({ doc: 'A', value: 'a0' });
    assert.deepEqual(await state(), { status: 'saving', dirty: true, draft: 'a2' }, `remount ${remount}`);
    for (let turn = 0; turn < 6; turn++) {
      await page.waitForTimeout(120);
      if (!(await page.evaluate(() => window.page.saver.waiting.length))) break;
      await page.evaluate(() => window.page.saver.answer());
    }
    const done = await page.evaluate(() => [...window.page.saver.done]);
    assert.deepEqual(done, ['A:a1', 'A:a2'], `remount ${remount}`);
    // Saved, and still not what is shown: the host is told, to show it.
    assert.deepEqual(await state(), { status: 'saved', dirty: false, draft: 'a2' });
    // Shown, it is the document again; written over the older copy instead, that is what is saved.
    await set({ value: 'a2' });
    assert.equal((await state()).draft, undefined);
  }
});

await check('an editor taken away does nothing more, whatever is kept of it', async () => {
  const words = async () => (await block('p')).paragraphs[0];
  // Its steps kept by the host, drawn anew for each document.
  await show({ a: { value: doc([text('p', ['Texte A'])]), documentId: 'A', ownSteps: true, remount: true } });
  await focus('p', 7);
  await page.keyboard.type('!');
  assert.equal(await words(), 'Texte A!');
  await page.evaluate(() => { (window as unknown as { old?: unknown }).old = window.page.places.a.editor; });
  await page.evaluate((other) => window.page.places.a.setDocument('B', JSON.parse(other)), JSON.stringify(doc([text('p', ['Texte B'])])));
  await page.waitForFunction(() => window.page.places.a.editor !== (window as unknown as { old: unknown }).old);
  const told = (await placeOf()).operations.length;
  const answers = await page.evaluate(async () => {
    const old = (window as unknown as { old: import('../../src/react').NDocumentEditorHandle }).old;
    const late = <T,>(promise: Promise<T>) => Promise.race([promise, new Promise<string>((done) => { setTimeout(() => done('waiting'), 3000); })]);
    return [old.undo(), old.redo(), old.insertText('x'), old.run({ type: 'insertText', text: 'y' }), await late(old.print()), await late(old.insertPicture(new Blob()))];
  });
  assert.deepEqual(answers, [false, false, false, false, false, false]);
  assert.deepEqual([await words(), (await placeOf()).operations.length], ['Texte B', told], 'B is untouched, the host told nothing');
  // B's own editor works.
  await focus('p', 7);
  await page.keyboard.type('?');
  assert.equal(await words(), 'Texte B?');
});

await check('saving turned off while a save is on its way still sends what was written before', async () => {
  const set = (next: { value?: string; enabled?: boolean }) => page.evaluate((change) => window.page.saver.set(change), next);
  for (const keyed of [false, true]) {
    await page.evaluate((own) => window.page.showSaver({ doc: 'A', value: 'Original', enabled: true, keyed: own }, { hold: true }), keyed);
    await set({ value: 'Original!' });
    await page.waitForFunction(() => window.page.saver.saves.length === 1);
    await set({ value: 'Original! next' });
    await set({ enabled: false });
    for (let turn = 0; turn < 6; turn++) {
      await page.waitForTimeout(120);
      if (!(await page.evaluate(() => window.page.saver.waiting.length))) break;
      await page.evaluate(() => window.page.saver.answer());
    }
    assert.deepEqual(await page.evaluate(() => [...window.page.saver.done]), ['A:Original!', 'A:Original! next'], `keyed ${keyed}`);
    assert.equal(await page.evaluate(() => window.page.saver.autosave!.status), 'saved');
    // Written after it turned off: kept for `flush`, not sent by itself.
    await set({ value: 'later' });
    await page.waitForTimeout(200);
    assert.deepEqual([await page.evaluate(() => window.page.saver.saves.length), await page.evaluate(() => window.page.saver.autosave!.status)], [2, 'dirty']);
  }
});

await check('a flush on its way when saving turns off sends nothing written after', async () => {
  const set = (next: { value?: string; enabled?: boolean }) => page.evaluate((change) => window.page.saver.set(change), next);
  for (const keyed of [false, true]) {
    await page.evaluate((own) => window.page.showSaver({ doc: 'A', value: 'Original', enabled: true, keyed: own }, { hold: true }), keyed);
    await set({ value: 'Original!' });
    const flushed = page.evaluate(() => window.page.saver.autosave!.flush());
    await page.waitForFunction(() => window.page.saver.saves.length === 1);
    await set({ enabled: false });
    await set({ value: 'Original! offline' });
    await page.evaluate(() => window.page.saver.answer());
    await page.waitForTimeout(200);
    // Only what was shown when it was asked was ever sent.
    assert.deepEqual(await page.evaluate(() => window.page.saver.saves.map(({ value }) => value)), ['Original!'], `keyed ${keyed}`);
    assert.equal(await flushed, false, `keyed ${keyed}: not everything is saved`);
    assert.deepEqual([await page.evaluate(() => [...window.page.saver.done]), await page.evaluate(() => window.page.saver.autosave!.status)], [['A:Original!'], 'dirty'], `keyed ${keyed}`);
    // Asked again: what is shown now is sent.
    const again = page.evaluate(() => window.page.saver.autosave!.flush());
    await page.waitForFunction(() => window.page.saver.waiting.length === 1);
    await page.evaluate(() => window.page.saver.answer());
    assert.equal(await again, true);
    assert.deepEqual(await page.evaluate(() => [...window.page.saver.done]), ['A:Original!', 'A:Original! offline']);
  }
});

await check('an undo back to what was saved, then another document, is saved too', async () => {
  const set = (next: { doc?: 'A' | 'B'; value?: string }) => page.evaluate((change) => window.page.saver.set(change), next);
  for (const remount of [false, true]) {
    await page.evaluate((own) => window.page.showSaver({ doc: 'A', value: 'Original', enabled: true, keyed: true, remount: own }, { hold: true }), remount);
    await set({ value: 'Original!' });
    await page.waitForFunction(() => window.page.saver.saves.length === 1);
    // Undone while it is saved, then B.
    await set({ value: 'Original' });
    await set({ doc: 'B', value: 'b0' });
    for (let turn = 0; turn < 6; turn++) {
      await page.waitForTimeout(120);
      if (!(await page.evaluate(() => window.page.saver.waiting.length))) break;
      await page.evaluate(() => window.page.saver.answer());
    }
    assert.deepEqual(await page.evaluate(() => [...window.page.saver.done]), ['A:Original!', 'A:Original'], `remount ${remount}`);
  }
});

await check('a save refused after its editor was drawn anew is said to the new one', async () => {
  const set = (next: { doc?: 'A' | 'B'; value?: string; mount?: number }) => page.evaluate((change) => window.page.saver.set(change), next);
  const state = () => page.evaluate(() => { const { status, dirty } = window.page.saver.autosave!; return { status, dirty }; });
  await page.evaluate(() => window.page.showSaver({ doc: 'A', value: 'a0', enabled: true, keyed: true, remount: true }, { hold: true }));
  await set({ value: 'a1' });
  await page.waitForFunction(() => window.page.saver.saves.length === 1);
  // Drawn anew for the same document while its save is on its way, then the save is refused.
  await set({ mount: 1 });
  assert.deepEqual(await state(), { status: 'saving', dirty: true });
  await page.evaluate(() => window.page.saver.refuse());
  await page.waitForFunction(() => window.page.saver.autosave!.status === 'failed');
  assert.equal((await state()).dirty, true);
  // Tried again from the new one: sent again, and saved once it is kept.
  const flushed = page.evaluate(() => window.page.saver.autosave!.flush());
  await page.waitForFunction(() => window.page.saver.waiting.length === 1);
  await page.evaluate(() => window.page.saver.answer());
  assert.equal(await flushed, true);
  assert.deepEqual([await state(), await page.evaluate(() => window.page.saver.done)], [{ status: 'saved', dirty: false }, ['A:a1']]);
});

await check('a host that changes its rules has the same document read again', async () => {
  await show({ a: { value: doc([text('p', ['Six mots ici'])]) } });
  await focus('p', 3);
  await page.evaluate(() => window.page.places.a.setHost({ limits: { characters: 4 } }));
  await settled();
  assert.equal(await page.locator('#a .ne-invalid').count(), 1, 'it is said to be wrong');
  await page.keyboard.type('x');
  assert.deepEqual([await page.evaluate(() => window.page.places.a.changes.length), (await block('p')).paragraphs[0]], [0, 'Six mots ici']);
});

await check('mathematics can be turned off', async () => {
  const value = doc([text('p', ['Le 3/4 et x^2']), table]);
  await show({ a: { value, math: false }, b: { value } });
  assert.deepEqual([await page.locator('#a .ne-sheet .ne-frac').count(), await page.locator('#b .ne-sheet .ne-frac').count()], [0, 2]);
  await focus('p', 6);
  await page.keyboard.press('Backspace');
  assert.equal((await block('p')).paragraphs[0], 'Le 3/ et x^2');
});

// ---- Tables, pictures and moves ---------------------------------------------------

const DOTS = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGM4YWPzH4YZkDkArV0Ne3wTlfEAAAAASUVORK5CYII=';
const cellField = (place: string, name = 'a') => page.locator(`#${name} .ne-sheet [data-cell="${place}"] .ne-cell`);
const inCell = (row: number, column: number, start: number, end = start, name = 'a') => select({ blockId: 'grid', cell: { row, column }, start, end }, name);
const grid = (name = 'a') => block<TableBlock>('grid', name);
/** The middle of what is there, once it is drawn: a grip comes a little after what it is for. */
const centre = async (selector: string, name = 'a') => {
  const target = page.locator(`#${name} ${/^(?:\[data-|\.ne-frame)/u.test(selector) ? '.ne-sheet ' : ''}${selector}`);
  await target.waitFor({ state: 'visible' });
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, ...{ box } };
};
/** Pressed, taken in steps to another place, and let go there unless told otherwise. */
async function carry(from: { x: number; y: number }, to: { x: number; y: number }, end: 'up' | 'Escape' | 'held' = 'up') {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 6 });
  await settled();
  if (end === 'Escape') await page.keyboard.press('Escape');
  if (end !== 'held') await page.mouse.up();
  await settled();
}
/** The same with a finger. */
async function slide(from: { x: number; y: number }, to: { x: number; y: number }) {
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number }[]) => ime.send('Input.dispatchTouchEvent', { type, touchPoints: points });
  await touch('touchStart', [from]);
  for (let step = 1; step <= 5; step++) await touch('touchMove', [{ x: from.x + ((to.x - from.x) * step) / 5, y: from.y + ((to.y - from.y) * step) / 5 }]);
  await settled();
  await touch('touchEnd', []);
  await settled();
}

await check('a cell is written in as a text is', async () => {
  await show({ a: { value: sample() } });
  await cellField('1:1').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' x^2');
  assert.equal((await grid()).rows[1][1], '2 x^2');
  assert.equal(await page.locator('#a .ne-sheet [data-cell="1:1"] sup').innerText(), '2');
  await compose('م', 'مر');
  await page.keyboard.press('Enter');
  await page.keyboard.type('fin');
  assert.equal((await grid()).rows[1][1], '2 x^2مر\nfin');
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+b');
  assert.deepEqual((await grid()).formats, [{ row: 1, column: 1, runs: [{ start: 8, end: 11, bold: true }] }]);
  await button('Center').click();
  assert.deepEqual((await grid()).formats![0].layout, [{ index: 1, align: 'center' }]);
  assert.deepEqual(await at(), ['grid', '1:1', 8, 11]);
  while ((await stateOf()).canUndo) await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), sample());

  // Words, pasted and found there.
  await inCell(0, 0, 0, 7);
  await page.keyboard.press('Control+x');
  await inCell(1, 1, 1);
  await page.keyboard.press('Control+v');
  assert.deepEqual((await grid()).rows, [['', 'الكمية'], ['Papier 3/4', '2Article']]);
  await page.keyboard.press('Control+f');
  await page.keyboard.type('papier');
  await page.keyboard.press('Escape');
  assert.deepEqual(await at(), ['grid', '1:0', 0, 6]);
  await page.keyboard.type('Carton');
  assert.equal((await grid()).rows[1][0], 'Carton 3/4');
});

await check('the keys go from cell to cell, over several, and out', async () => {
  await show({ a: { value: doc([text('p', ['Avant']), table, text('q', ['Après'])]) } });
  await inCell(0, 0, 7);
  await page.keyboard.press('Tab');
  assert.deepEqual([await at(), await selected()], [['grid', '0:1', 0, 6], 'الكمية']);
  await page.keyboard.press('Shift+Tab');
  assert.deepEqual(await at(), ['grid', '0:0', 0, 7]);
  // An Arabic cell ends on its left, and the next column is on the right.
  await inCell(0, 0, 7);
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await at(), ['grid', '0:1', 0, 0]);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual((await at())!.slice(0, 2), ['grid', '1:1']);
  await page.keyboard.press('ArrowDown');
  assert.deepEqual(await at(), ['q', 5, 5]);
  await inCell(0, 0, 2);
  await page.keyboard.press('ArrowUp');
  const above = (await at())!;
  assert.ok(above[0] === 'p' && Number(above[1]) < 5, `${above}`);
  // Tab after the last cell: a row more, undone at once.
  await inCell(1, 1, 1);
  await page.keyboard.press('Tab');
  assert.deepEqual([(await grid()).rows.length, await at()], [3, ['grid', '2:0', 0, 0]]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await grid(), table as TableBlock);
  // Shift: out of the words, over the cells, then the whole table.
  await inCell(0, 0, 7);
  await page.keyboard.press('Shift+ArrowRight');
  assert.deepEqual(await at(), ['grid', 0, 0, 1, 2]);
  await page.keyboard.press('Shift+ArrowDown');
  assert.deepEqual(await at(), ['grid', 0, 0, 2, 2]);
  await page.keyboard.press('Shift+ArrowLeft');
  assert.deepEqual(await at(), ['grid', 0, 0, 2, 1]);
  await page.keyboard.press('Shift+ArrowDown');
  assert.deepEqual(await at(), ['grid', 'whole', 'grid', 'whole']);
  await inCell(1, 0, 2);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+a');
  assert.deepEqual(await at(), ['grid', 'whole', 'grid', 'whole']);
  await inCell(1, 0, 2);
  await page.keyboard.press('Escape');
  assert.deepEqual(await at(), ['q', 0, 0]);
});

await check('a table is made and changed from the bar, each change one step', async () => {
  await show({ a: { value: doc([text('p', ['Avant', 'Après'])]) } });
  await focus('p', 5);
  await button('Insert a table').click();
  const dialog = page.getByRole('dialog', { name: 'Insert a table' });
  await dialog.getByLabel('Columns').fill('2');
  await page.keyboard.press('Enter');
  const { blocks } = await valueOf();
  assert.deepEqual(blocks.map((item) => item.kind), ['text', 'table', 'text']);
  const { id } = blocks[1];
  const own = () => block<TableBlock>(id);
  assert.deepEqual([(await own()).rows, (await own()).header], [[['', ''], ['', ''], ['', '']], true]);
  for (const words of ['Désignation', 'المبلغ', 'un', 'deux', 'trois']) { await page.keyboard.type(words); await page.keyboard.press('Tab'); }
  await page.keyboard.type('quatre');
  assert.deepEqual((await own()).rows, [['Désignation', 'المبلغ'], ['un', 'deux'], ['trois', 'quatre']]);

  await button('Select more').click();
  await page.keyboard.press('Shift+ArrowUp');
  assert.deepEqual(await at(), [id, 1, 1, 2, 1]);
  await button('Merge cells').click();
  assert.deepEqual([(await own()).merges, (await own()).rows[1][1]], [[{ row: 1, column: 1, rows: 2, columns: 1 }], 'deux\nquatre']);
  assert.equal(await page.locator('#a .ne-sheet [data-cell="1:1"]').getAttribute('rowspan'), '2');
  await button('Split cell').click();
  assert.equal((await own()).merges, undefined);
  await page.keyboard.press('Control+z');
  await page.locator('#a .ne-tools').getByLabel('Shading').selectOption({ label: 'Light yellow' });
  await page.locator('#a .ne-tools').getByLabel('Borders').selectOption('rows');
  await button('Header row').click();
  assert.deepEqual([(await own()).shading, (await own()).borders, (await own()).header], [[{ row: 1, column: 1, color: 'fef3c7' }], 'rows', false]);
  // Its keys, from the words themselves.
  await page.keyboard.press('Alt+Shift+ArrowRight');
  await page.keyboard.press('Alt+Shift+ArrowRight');
  assert.deepEqual((await own()).widths, [40, 60]);
  await button('Taller row').click();
  assert.ok((await own()).heights![1]! > 4);
  await button('Even columns').click();
  await page.keyboard.press('Alt+ArrowUp');
  assert.deepEqual((await valueOf()).blocks.map((item) => item.kind), ['table', 'text']);
  assert.deepEqual((await block('p')).paragraphs, ['Avant', 'Après']);
  await page.keyboard.press('Alt+F10');
  assert.equal(await page.evaluate(() => document.activeElement!.getAttribute('aria-label')), 'Add a row above');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement!.className), 'ne-cell');
  await button('Delete table').click();
  assert.deepEqual((await valueOf()).blocks, [text('p', ['Avant', 'Après'])]);
  while ((await stateOf()).canUndo) await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, [text('p', ['Avant', 'Après'])]);
  assert.deepEqual((await placeOf()).refused, []);
});

await check('the lines of a table are dragged, shown as they go, and given up with Escape', async () => {
  for (const language of ['fr', 'ar']) {
    const value = doc([text('p', ['Un']), table, text('q', ['Deux'])], { language });
    await show({ a: { value } });
    await focus('p', 1);
    const { box } = await centre('[data-cell="1:0"]');
    const right = language === 'fr';
    // The line between the two columns, and ten per cent of the table towards the second.
    const line = { x: right ? box.x + box.width - 1 : box.x + 1, y: box.y + box.height / 2 };
    const to = { x: line.x + (right ? 1 : -1) * box.width * 0.2, y: line.y };
    await page.mouse.move(line.x, line.y);
    await settled();
    assert.equal(await page.locator('#a .ne-sheet').getAttribute('data-line'), 'column');
    await carry(line, to, 'held');
    assert.deepEqual([await page.locator('#a .ne-sheet col').first().getAttribute('style'), (await grid()).widths], ['width: 60%;', undefined]);
    await page.keyboard.press('Escape');
    // Let go a while later: that click is still the drag's.
    await settled();
    await page.mouse.up();
    assert.deepEqual(await at(), ['p', 1, 1]);
    assert.deepEqual([await page.locator('#a .ne-sheet col').first().getAttribute('style'), await valueOf()], ['width: 50%;', value]);
    await carry(line, to);
    assert.deepEqual((await grid()).widths, [60, 40]);
    // The caret stays where it was.
    assert.deepEqual(await at(), ['p', 1, 1]);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await valueOf(), value);
  }
  const { box } = await centre('[data-cell="0:0"]');
  await carry({ x: box.x + 20, y: box.y + box.height - 1 }, { x: box.x + 20, y: box.y + box.height + 60 });
  const tall = (await grid()).heights!;
  assert.ok(Math.abs(tall[0]! - (box.height + 61) / (96 / 25.4)) < 1 && tall[1] === null, JSON.stringify(tall));
  await inCell(1, 0, 0);
  const grip = await centre('.ne-handle-row');
  await slide(grip, { x: grip.x, y: grip.y + 40 });
  assert.ok((await grid()).heights![1]! > 15, JSON.stringify([(await grid()).heights, grip]));
});

await check('a picture comes from a file, on the page and over and under a cell’s words', async () => {
  await show({ a: { value: sample() } });
  const file = { name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(DOTS.split(',')[1], 'base64') };
  const choose = async (given: typeof file) => {
    const asked = page.waitForEvent('filechooser');
    await page.locator('#a .ne-toolbar').getByRole('button', { name: 'Insert a picture' }).first().click();
    await (await asked).setFiles(given);
  };
  await inCell(1, 1, 0);
  await choose(file);
  await page.locator('#a .ne-sheet [data-cell="1:1"] img').waitFor();
  assert.deepEqual(await at(), ['grid', '1:1', 'picture', 0]);
  await page.keyboard.press('Escape');
  await page.keyboard.press('End');
  await choose(file);
  await page.locator('#a .ne-sheet [data-cell="1:1"] .ne-cell ~ .ne-cell-pictures img').waitFor();
  const { pictures } = await grid();
  assert.deepEqual(pictures!.map(({ row, column, below, ratio }) => [row, column, below, ratio]), [[1, 1, undefined, 1.5], [1, 1, true, 1.5]]);
  // Made larger by a finger, and one step larger by the keys.
  const corner = await centre('.ne-handle-size');
  await slide(corner, { x: corner.x + 60, y: corner.y });
  const sized = (await grid()).pictures![1].width;
  assert.ok(sized > pictures![1].width + 10, `${sized}`);
  await page.keyboard.press('Alt+Shift+ArrowRight');
  assert.equal((await grid()).pictures![1].width, sized + 5);
  await button('Picture under the words').click();
  assert.deepEqual((await grid()).pictures!.map((item) => item.below), [undefined, undefined]);
  await page.keyboard.press('Delete');
  assert.equal((await grid()).pictures!.length, 1);
  assert.equal((await grid()).rows[1][1], '2');

  await focus('p2', 12);
  await choose({ ...file, buffer: Buffer.from('no picture') });
  await page.waitForFunction(() => window.page.places.a.refused.length === 1);
  assert.deepEqual((await placeOf()).refused, ['unreadable']);
  await choose(file);
  await page.locator('#a .ne-sheet .ne-image').nth(1).waitFor();
  assert.deepEqual((await valueOf()).blocks.map((item) => item.kind), ['text', 'image', 'table', 'text', 'image']);
});

await check('a picture is sized, turned, set beside words and cut', async () => {
  const value = doc([{ ...image, src: DOTS, ratio: 1.5 } as Block, text('p', ['À côté de l’image', 'مرحبا'])]);
  await show({ a: { value } });
  await field('logo').locator('img').click();
  const own = () => block<ImageBlock>('logo');
  await button('Larger picture').click();
  assert.equal((await own()).width, 40);
  const corner = await centre('.ne-handle-size');
  const sheet = (await centre('[data-block=p]')).box.width;
  await carry(corner, { x: corner.x + sheet * 0.1, y: corner.y });
  assert.equal((await own()).width, 50);
  await button('Picture on the right').click();
  await button('Text beside the picture').click();
  assert.deepEqual([(await own()).wrap, (await own()).align], [true, 'right']);
  const [picture, words] = [(await centre('.ne-frame')).box, (await centre('[data-block=p] [data-paragraph="0"]')).box];
  assert.ok(Math.abs(picture.y - words.y) < 8, 'the words begin beside it');

  await button('Crop the picture').click();
  const dialog = page.getByRole('dialog', { name: 'Crop the picture' });
  await dialog.getByRole('slider', { name: 'Left edge' }).focus();
  for (let step = 0; step < 5; step++) await page.keyboard.press('Shift+ArrowRight');
  const bottom = (await dialog.locator('[data-crop=bottom]').boundingBox())!;
  const stage = (await dialog.locator('.ne-stage').boundingBox())!;
  await carry({ x: bottom.x + 11, y: bottom.y + 11 }, { x: bottom.x + 11, y: bottom.y + 11 - stage.height / 2 });
  await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
  const cut = await own();
  assert.ok(Math.abs(cut.crop!.bottom - 50) < 2 && cut.crop!.left === 25, JSON.stringify(cut.crop));
  assert.deepEqual([cut.src, Math.round(cut.width * 10) / 10], [DOTS, 37.5]);
  await button('Crop the picture').click();
  await page.keyboard.press('Escape');
  assert.deepEqual(await own(), cut);
  await button('Crop the picture').click();
  await dialog.getByRole('button', { name: 'Whole picture' }).click();
  await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
  assert.deepEqual([(await own()).crop, (await own()).width], [undefined, 50]);
  while ((await stateOf()).canUndo) await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value);
});

await check('things are dragged between paragraphs, a line showing where', async () => {
  const box: Block = { id: 'own', kind: 'extension', type: 'sample.box', version: 1, data: { label: 'fixed' } };
  const value = doc([text('p', ['Un', 'Deux', 'Trois']), image, table, text('q', ['Quatre', 'Cinq']), box]);
  await show({ a: { value } });
  const order = async () => (await valueOf()).blocks.map((item) => (item.kind === 'text' ? item.paragraphs.join() : item.id));
  const line = (await centre('[data-block=p] [data-paragraph="3"]')).box;
  const from = await centre('.ne-frame');
  await carry(from, { x: from.x + 4, y: line.y + 1 }, 'held');
  const drop = (await centre('.ne-drop')).box;
  assert.ok(Math.abs(drop.y - line.y) < 4, 'the line is between the two');
  assert.equal(await page.locator('#a .ne-drop').getAttribute('data-side'), 'left');
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.deepEqual([await valueOf(), await page.locator('#a .ne-drop').isVisible()], [value, false]);
  // To the right side as it goes.
  await carry(from, { x: line.x + line.width - 10, y: line.y + 1 });
  assert.deepEqual([await order(), (await block<ImageBlock>('logo')).align], [['Un', 'logo', 'Deux,Trois', 'grid', 'Quatre,Cinq', 'own'], 'right']);
  assert.deepEqual(await at(), ['logo', 'whole', 'logo', 'whole']);
  await page.keyboard.press('Control+z');

  // The table by its grip, with a finger: the place is a little over it.
  await inCell(1, 1, 1);
  const grip = await centre('.ne-handle-move');
  const last = (await centre('[data-block=q] [data-paragraph="7"]')).box;
  await slide(grip, { x: grip.x, y: last.y + 24 });
  assert.deepEqual([await order(), await at()], [['Un,Deux,Trois', 'logo', 'Quatre', 'grid', 'Cinq', 'own'], ['grid', '1:1', 1, 1]]);
  assert.deepEqual(await grid(), table as TableBlock);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value);
  // What its application keeps can be moved all the same; a paragraph goes by the keys.
  await field('own').click();
  await page.keyboard.press('Alt+ArrowUp');
  assert.deepEqual(await order(), ['Un,Deux,Trois', 'logo', 'grid', 'Quatre', 'own', 'Cinq']);
  await page.keyboard.press('Control+z');
  await focus('p', 4);
  await page.keyboard.press('Alt+Shift+ArrowUp');
  assert.deepEqual([await order(), await at()], [['Deux,Un,Trois', 'logo', 'grid', 'Quatre,Cinq', 'own'], ['p', 1, 1]]);
  // Dragged while the document changes: nothing is put where it no longer is.
  const now = await centre('.ne-frame');
  await carry(now, { x: now.x, y: now.y - 70 }, 'held');
  await set(doc([text('p', ['Neuf']), image]));
  await page.mouse.up();
  assert.deepEqual([await order(), (await placeOf()).refused], [['Neuf', 'logo'], ['stale']]);
});

await check('a picture that cannot be shown says so, and is not cut', async () => {
  await show({ a: { value: doc([{ ...image, src: 'stored:gone' } as Block, text('p', ['Un'])]), store: true } });
  await page.locator('#a .ne-sheet .ne-missing').waitFor();
  assert.equal(await page.locator('#a .ne-sheet .ne-missing').innerText(), 'This picture cannot be shown.');
  await page.locator('#a .ne-sheet .ne-missing').click();
  await button('Crop the picture').click();
  const dialog = page.getByRole('dialog', { name: 'Crop the picture' });
  assert.equal(await dialog.getByRole('alert').innerText(), 'This picture cannot be shown.');
  assert.equal(await dialog.getByRole('button', { name: 'Crop', exact: true }).isDisabled(), true);
  await page.keyboard.press('Escape');
  assert.deepEqual((await placeOf()).operations, []);
});

await check('a stored picture is let go once nothing holds it', async () => {
  await show({ a: { value: doc([text('p', ['Un'])]), store: true, history: { steps: 2, pause: 0 } } });
  const released = () => page.evaluate(() => window.page.places.a.released);
  const picture = { type: 'image/png', base64: DOTS.split(',')[1] };
  const answer = async (index: number) => { await page.waitForFunction((count) => window.page.places.a.stored.length > count, index); await page.evaluate((at) => window.page.places.a.stored[at](), index); await settled(); };
  // Given up while it is stored.
  await focus('p', 2);
  await paste({}, [picture]);
  await page.waitForFunction(() => window.page.places.a.stored.length === 1);
  await page.keyboard.type('!');
  await answer(0);
  assert.deepEqual(await released(), ['stored:1']);
  await paste({}, [picture]);
  await answer(1);
  await page.locator('#a .ne-sheet .ne-image').waitFor();
  const { id } = (await valueOf()).blocks.find((item) => item.kind === 'image')!;
  await select({ anchor: { blockId: id, whole: true }, focus: { blockId: id, whole: true } });
  await page.keyboard.press('Delete');
  assert.deepEqual(await released(), ['stored:1'], 'undo would bring it back');
  await page.keyboard.press('Control+z');
  assert.equal((await block<ImageBlock>(id)).src, 'stored:2');
  await page.keyboard.press('Control+y');
  await page.keyboard.type('a');
  assert.deepEqual(await released(), ['stored:1']);
  await page.waitForTimeout(5);
  await page.keyboard.type('b');
  await settled();
  assert.deepEqual(await released(), ['stored:1', 'stored:2']);
});

await check('over a table and in it, a paste given up changes nothing', async () => {
  const value = two();
  await show({ a: { value } });
  await inCell(1, 0, 6);
  await paste({ 'text/html': LOSES, 'text/plain': 'Gras' });
  await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
  assert.deepEqual([await valueOf(), await at()], [value, ['grid', '1:0', 6, 6]]);
  await paste({ 'text/html': CENTRE, 'text/plain': 'Gras' });
  assert.equal((await grid()).rows[1][0], 'PapierGras et rouge\nمرحبا 3/4');
  await page.keyboard.press('Control+z');
  // From a cell out of the table: the table with it. The press is close by the next column's grip.
  const start = (await cellField('1:1').boundingBox())!;
  await drag({ x: start.x + 4, y: start.y + 5 }, await boxOf('ar', 'شكرا').then(({ x, y }) => ({ x: x + 2, y: y + 8 })));
  const taken = await at();
  assert.deepEqual([taken![0], taken![1], taken![2]], ['grid', 'whole', 'ar']);
  await page.keyboard.press('Control+b');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value);
});

await check('a press finds its cell, its picture and, with Shift or a finger, the cells between', async () => {
  const value = doc([text('p', ['Un']), { ...table, pictures: [{ row: 0, column: 1, src: DOTS, ratio: 1.5, width: 20 }] } as Block]);
  await show({ a: { value } });
  // Beside the words, in the cell's own margin.
  const { box } = await centre('[data-cell="1:0"]');
  await page.mouse.click(box.x + box.width - 12, box.y + box.height - 6);
  assert.deepEqual((await at())!.slice(0, 2), ['grid', '1:0']);
  await page.locator('#a .ne-sheet [data-cell="0:1"] img').click();
  assert.deepEqual(await at(), ['grid', '0:1', 'picture', 0]);
  await page.keyboard.press('Control+c');
  await focus('p', 2);
  await page.keyboard.press('Control+v');
  assert.deepEqual((await valueOf()).blocks.map((item) => item.kind), ['text', 'image', 'table']);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value);

  const point = async (place: string) => { const { box: cell } = await centre(`[data-cell="${place}"]`); return { x: cell.x + 12, y: cell.y + cell.height - 12 }; };
  await inCell(0, 0, 3);
  await page.keyboard.down('Shift');
  const far = await point('1:1');
  await page.mouse.click(far.x, far.y);
  await page.keyboard.up('Shift');
  assert.deepEqual(await at(), ['grid', 0, 0, 2, 2]);
  await inCell(0, 0, 3);
  await button('Select more').click();
  assert.deepEqual(await at(), ['grid', 0, 0, 1, 1]);
  const below = await point('1:0');
  await page.locator('#a .ne-sheet [data-cell="1:0"]').dispatchEvent('click', { button: 0, clientX: below.x, clientY: below.y });
  assert.deepEqual(await at(), ['grid', 0, 0, 2, 1]);
  await button('Bold').click();
  assert.deepEqual((await grid()).formats!.map(({ row, column }) => [row, column]), [[0, 0], [1, 0]]);
});

await check('a crop is made with a finger', async () => {
  await show({ a: { value: doc([{ ...image, src: DOTS, ratio: 1.5 } as Block, text('p', ['Un'])]) } });
  await field('logo').locator('img').click();
  await button('Crop the picture').click();
  const dialog = page.getByRole('dialog', { name: 'Crop the picture' });
  const left = (await dialog.locator('[data-crop=left]').boundingBox())!;
  const stage = (await dialog.locator('.ne-stage').boundingBox())!;
  const from = { x: left.x + left.width / 2, y: left.y + left.height / 2 };
  await slide(from, { x: from.x + stage.width / 4, y: from.y });
  await dialog.getByRole('button', { name: 'Crop', exact: true }).click();
  assert.ok(Math.abs((await block<ImageBlock>('logo')).crop!.left - 25) < 2);
});

await check('read and printed, a sheet has no grips; on a phone, all of it fits', async () => {
  await show({ a: { value: two() }, b: { value: two(), readOnly: true } });
  await inCell(1, 1, 1);
  assert.deepEqual([await page.locator('#a .ne-handle:visible').count(), await page.locator('#b :is(.ne-handle, .ne-tools, [contenteditable=true])').count()], [3, 0]);
  const { box } = await centre('[data-cell="1:0"]', 'b');
  await carry({ x: box.x + box.width - 1, y: box.y + 8 }, { x: box.x + box.width + 60, y: box.y + 8 });
  assert.deepEqual([await valueOf('b'), (await placeOf('b')).operations], [two(), []]);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('#a :is(.ne-handle, .ne-tools, .ne-drop):visible').count(), 0);
  await page.emulateMedia({ media: 'screen' });
  await show({ a: { value: two() } });
  await page.setViewportSize({ width: 375, height: 667 });
  try {
    await inCell(0, 1, 2);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
    const tools = (await page.locator('#a .ne-tools').boundingBox())!;
    assert.ok(tools.y + tools.height <= 667 && tools.height < 120, JSON.stringify(tools));
    await button('Add a column after').click();
    assert.equal((await grid()).align.length, 3);
    await focus('fr', 3);
    await button('Insert a table').click();
    const dialog = (await page.getByRole('dialog').boundingBox())!;
    assert.ok(dialog.x >= 0 && dialog.x + dialog.width <= 375);
    await page.keyboard.press('Escape');
  } finally { await page.setViewportSize({ width: 1400, height: 1000 }); }
});

// ---- On pages ---------------------------------------------------------------------

const FRENCH = 'Le conseil s’est réuni pour examiner les comptes de l’exercice, la répartition des charges et le programme des travaux, puis a voté les résolutions suivantes. ';
const LINES = 'اجتمع المجلس لدراسة حسابات السنة وتوزيع التكاليف وبرنامج الأشغال المبرمجة في الربيع ثم صوت على القرارات التالية. ';
const SQUARE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';
/** Six pages: words cut in both languages, a table with its header on two, a picture beside words, a page break. */
const report = () => doc([
  text('t1', ['Compte rendu', ...Array.from({ length: 8 }, (_, index) => `P${index + 1} ${FRENCH.repeat(2 + (index % 3))}`), `Équation 3/4 + x^2 = y_1 ${FRENCH.repeat(3)}`], { layout: [{ index: 0, title: true, align: 'center' }, { index: 3, align: 'justify' }, { index: 6, align: 'justify', before: 12, after: 12 }] }),
  { id: 'g1', kind: 'table', header: true, align: ['left', 'center', 'left'], merges: [{ row: 3, column: 0, rows: 4, columns: 1 }], rows: [['Article', 'Qté', 'Note'], ...Array.from({ length: 24 }, (_, index) => [index > 2 && index < 6 ? '' : `Ligne ${index + 1}`, `n° ${index}`, index % 4 ? '—' : FRENCH.slice(0, 90)])] },
  { id: 'im', kind: 'image', src: SQUARE, width: 35, ratio: 2, align: 'left', wrap: true },
  text('t2', [`À côté. ${FRENCH.repeat(3)}`, LINES.repeat(5), `Nouvelle page ${FRENCH}`, 'un', 'deux'], { layout: [{ index: 2, pageBreak: true }, { index: 3, list: 'number' }, { index: 4, list: 'number' }] }),
  text('t3', Array.from({ length: 18 }, (_, index) => `Q${index + 1} ${(index % 2 ? LINES : FRENCH).repeat(3)}`)),
  { id: 'g2', kind: 'table', header: false, align: ['left', 'left'], rows: [['a', 'b'], ['c', 'd']] }, text('t4', ['Fin.']),
], { page: { size: 'A4', orientation: 'portrait', margins: { top: 25, right: 20, bottom: 25, left: 20 }, header: 'Société Exemple — شركة المثال', footer: 'Document de travail' } });

const textOfBlock = ({ paragraphs }: TextBlock) => paragraphs.join('\n');
/** Once the pages are laid out and put right. */
const paged = async (count?: number, name = 'a') => { await page.waitForFunction(([key, wanted]) => { const now = window.page.places[key].editor.getState().pages; return wanted === null ? now !== null : now === wanted; }, [name, count ?? null] as const, { timeout: 5000 }).catch(async () => assert.equal((await stateOf(name)).pages, count, 'the pages')); await settled(); };
const layoutOf = (name = 'a') => page.evaluate((key) => window.page.places[key].layouts.at(-1)!, name);
/** Every piece of words of a sheet and where it is drawn, from its top left: each once, a table's repeated header apart. */
const placesIn = (selector: string) => page.evaluate((root) => {
  const sheet = document.querySelector(root)!;
  const from = { top: sheet.getBoundingClientRect().top, left: (sheet.querySelector('.ne-page') ?? sheet).getBoundingClientRect().left };
  const seen = new Map<string, number>();
  return Array.from(sheet.querySelectorAll<HTMLElement>('[data-block] [data-offset]')).flatMap((item) => {
    const box = item.getClientRects()[0];
    const cell = item.closest<HTMLElement>('[data-cell]');
    if (!box?.height || !item.textContent || cell?.closest('thead')) return [];
    const { block } = item.closest<HTMLElement>('[data-block]')!.dataset;
    const key = cell ? `${block}/${cell.dataset.cell!.split(':')[1]} ${item.textContent}` : `${block}:${item.dataset.offset}`;
    seen.set(key, (seen.get(key) ?? 0) + 1);
    return [{ key: `${key} ${seen.get(key)}`, top: box.top - from.top, left: box.left - from.left, words: item.textContent }];
  });
}, selector);
/** The words of one sheet stand where those of the other do. */
function samePlaces(one: Awaited<ReturnType<typeof placesIn>>, other: typeof one, within = 0.6) {
  assert.deepEqual(one.map((item) => item.key), other.map((item) => item.key));
  const off = one.flatMap((item, index) => { const by = [item.top - other[index].top, item.left - other[index].left]; return by.some((value) => Math.abs(value) > within) ? [`${item.key} ${by}`] : []; });
  assert.deepEqual(off.slice(0, 5), []);
}
const showPages = (value: EditorDocument, more: object = {}) => page.evaluate(([document, how]) => window.page.showPages({ value: JSON.parse(document), ...JSON.parse(how) }), [JSON.stringify(value), JSON.stringify(more)] as const);

await check('a document that is not right is not printed, and no print waits for ever', async () => {
  const wrong = doc([text('x', ['a']), text('x', ['b'])]);
  await showPages(wrong);
  assert.equal(await page.evaluate(() => window.page.preview!.print().then(() => 'printed', (error: Error) => error.name)), 'DocumentError');
  await show({ a: { value: wrong } });
  assert.equal(await page.evaluate(() => Promise.race([window.page.places.a.editor.print(), new Promise((done) => { setTimeout(() => done('waiting'), 3000); })])), false);
  // Drawn twice over in strict mode, as Next.js does in development: it prints all the same.
  await show({ a: { value: doc([text('p', ['Une page'])]) } }, { strict: true });
  await page.evaluate(() => void window.page.places.a.editor.print());
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent);
  assert.match(await page.evaluate(() => { const own = window as unknown as { sent?: string }; const { sent } = own; delete own.sent; return sent!; }), /Une page/u);
  // Pages taken away while a print waits for them.
  await showPages(doc([text('p', ['Une page'])]));
  assert.equal(await page.evaluate(() => { const printing = window.page.preview!.print(); window.page.clear(); return printing.then(() => 'printed', (error: Error) => error.name); }), 'AbortError');
});
const previewed = (count: number) => page.locator(`.ne-page[data-page="${count}"]`).waitFor();
/** What was sent to the printer last, and forgets it. */
const printed = async () => {
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent);
  return page.evaluate(() => { const own = window as unknown as { sent?: string }; const { sent } = own; delete own.sent; return sent!; });
};

await check('the pages are the same where they are written, read and printed', async () => {
  const value = report();
  await show({ a: { value } });
  await paged(6);
  const written = await placesIn('.ne-sheet');
  const { pages, problems } = await layoutOf();
  assert.deepEqual(problems, []);
  assert.deepEqual([pages[0].map((slice) => slice.blockId), pages[0][0].from, pages[5].at(-1)], [['t1'], 0, { blockId: 't4', from: 0, to: null }]);
  // The header of the table that goes on, and what runs on each page.
  assert.deepEqual(await page.locator('#a .ne-bands .ne-again').evaluateAll((items) => items.map((item) => (item as HTMLElement).innerText.split(/\s+/u))), [['Article', 'Qté', 'Note']]);
  assert.deepEqual(await page.locator('#a .ne-bands .ne-number').allInnerTexts(), [1, 2, 3, 4, 5, 6].map((number) => `${number} / 6`));
  assert.deepEqual([await page.locator('#a .ne-bands .ne-head').count(), await valueOf(), (await placeOf()).operations], [6, value, []], 'nothing changed for it');

  await showPages(value);
  await previewed(6);
  samePlaces(written, await placesIn('.ne-pages'));
  assert.equal(await page.locator('#preview :is([contenteditable], button, input, .ne-handle, .ne-gap)').count(), 0);
  // Each paragraph once and whole, whatever page it is on.
  const words = (root: string) => page.evaluate((at) => { const all: Record<string, string> = {}; for (const item of document.querySelectorAll<HTMLElement>(`${at} .ne-text [data-offset]`)) { const { block } = item.closest<HTMLElement>('[data-block]')!.dataset; all[block!] = (all[block!] ?? '') + item.textContent; } return all; }, root);
  assert.deepEqual(await words('.ne-pages'), Object.fromEntries(value.blocks.flatMap((item) => (item.kind === 'text' ? [[item.id, item.paragraphs.join('')]] : []))));

  assert.deepEqual(await page.evaluate(() => window.page.preview!.print()), []);
  const html = await printed();
  const paper = await context.newPage();
  try {
    await paper.goto(server.url.href);
    await paper.setContent(html, { waitUntil: 'load' });
    await paper.evaluate(() => document.fonts.ready);
    const pdf = (await paper.pdf({ preferCSSPageSize: true })).toString('latin1');
    assert.equal(pdf.match(/\/Type \/Page\b/gu)?.length, 6);
    assert.deepEqual([...new Set(pdf.match(/\/MediaBox \[[^\]]+\]/gu))].length, 1);
  } finally { await paper.close(); }
  assert.equal(await page.locator('iframe').count(), 0, 'the frame is gone once it has printed');
});

await check('words typed at the turn of a page go on to it, and the caret with them', async () => {
  const value = report();
  await show({ a: { value } });
  await paged(6);
  const { pages } = await layoutOf();
  const turn = pages[1][0].from;
  const caretTop = () => page.evaluate(() => { const at = getSelection()!.getRangeAt(0).getClientRects(); const sheet = document.querySelector('.ne-sheet')!.getBoundingClientRect(); return at[at.length - 1].top - sheet.top; });
  await focus('t1', turn + 3);
  const second = 1122.52 + 20;
  assert.ok(await caretTop() > second, 'on the second page');
  await focus('t1', turn - 30);
  assert.ok(await caretTop() < second);
  // From the last line of one page to the first of the next, by the arrow.
  await page.keyboard.press('ArrowDown');
  assert.ok(await caretTop() > second);
  await page.keyboard.press('ArrowUp');
  assert.ok(await caretTop() < second);

  const words = 'Ajouté ici pour pousser la fin de la page plus bas. ';
  await page.keyboard.type(words.repeat(3));
  await settled();
  const now = textOfBlock(await block('t1'));
  assert.equal(now.replace(words.repeat(3), ''), textOfBlock(value.blocks[0] as TextBlock));
  assert.notEqual((await layoutOf()).pages[1][0].from, turn);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await valueOf(), (await stateOf()).canUndo], [value, false], 'one step, and none for the pages');

  // An input method across the turn, and a selection over it.
  await focus('t1', turn);
  await compose('م', 'مر', 'مرحبا');
  assert.equal(textOfBlock(await block('t1')).slice(turn, turn + 5), 'مرحبا');
  await page.keyboard.press('Control+z');
  await focus('t1', turn - 12, turn + 12);
  assert.equal((await selected()).replaceAll('\n', ''), textOfBlock(value.blocks[0] as TextBlock).slice(turn - 12, turn + 12));
  await page.keyboard.press('Control+b');
  assert.ok((await block('t1')).runs!.some((run) => run.start === turn - 12 && run.end === turn + 12));
});

await check('the cells of a table over two pages are written, sized and merged as on one', async () => {
  const value = report();
  await show({ a: { value } });
  await paged(6);
  const { pages } = await layoutOf();
  const [, , third] = pages;
  const { from } = third.find((slice) => slice.blockId === 'g1')!;
  assert.ok(from > 1);
  const inside = (row: number): DocumentSelection => ({ blockId: 'g1', cell: { row, column: 1 }, start: 0, end: 0 });
  await select(inside(from - 1));
  await page.keyboard.press('ArrowDown');
  assert.deepEqual((await at())!.slice(0, 2), ['g1', `${from}:1`], 'over the turn, to the next row');
  await page.keyboard.type('ok ');
  assert.match((await block<TableBlock>('g1')).rows[from][1], /ok /u);
  await page.keyboard.press('Control+z');
  // The turn comes to the row being written in, and goes: the keyboard stays there.
  await select(inside(from - 1));
  for (let line = 0; line < 12; line++) await page.keyboard.press('Enter');
  await page.keyboard.type('fin');
  await settled();
  assert.notEqual((await layoutOf()).pages[2].find((slice) => slice.blockId === 'g1')!.from, from);
  assert.match((await block<TableBlock>('g1')).rows[from - 1][1], /^\n{12}fin/u);
  while ((await stateOf()).canUndo) await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value);
  // Cells over the turn made one: a cell the page cuts, its words once.
  await select({ blockId: 'g1', cells: { row: from - 1, column: 1, rows: 2, columns: 1 } });
  await button('Merge cells').click();
  await settled();
  assert.deepEqual((await block<TableBlock>('g1')).merges?.at(-1), { row: from - 1, column: 1, rows: 2, columns: 1 });
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value);
  await select({ blockId: 'g1', cells: { row: from - 2, column: 1, rows: 4, columns: 1 } });
  assert.equal(await page.locator('#a .ne-sheet [data-cell][data-selected]').count(), 4);

  // Joined rows taller than a page are cut, and the preview cuts them at the same place.
  const tall: TableBlock = { id: 'g', kind: 'table', header: true, align: ['left', 'left'], rows: [['A', 'B'], ...Array.from({ length: 50 }, (_, index) => [index ? '' : 'Une seule cellule', `l ${index}`])], merges: [{ row: 1, column: 0, rows: 50, columns: 1 }] };
  await show({ a: { value: doc([tall, text('z', ['Fin'])]) } });
  await paged(2);
  assert.equal(await page.locator('#a .ne-cover').count(), 1);
  const written = await placesIn('.ne-sheet');
  await showPages(doc([tall, text('z', ['Fin'])]));
  await previewed(2);
  samePlaces(written, await placesIn('.ne-pages'));
});

await check('the pages follow the sheet, the fonts, the pictures and the words, and leave no step', async () => {
  const value = report();
  await show({ a: { value } });
  await paged(6);
  await button('Page setup').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Orientation').selectOption('landscape');
  await dialog.getByLabel('Left', { exact: true }).fill('150');
  await dialog.getByLabel('Right', { exact: true }).fill('150');
  assert.equal(await dialog.getByRole('alert').innerText(), 'These margins leave no room to write.');
  assert.equal(await dialog.getByRole('button', { name: 'Apply' }).isDisabled(), true);
  await dialog.getByLabel('Left', { exact: true }).fill('12.5');
  await dialog.getByLabel('Right', { exact: true }).fill('15');
  await dialog.getByLabel('Line at the foot').fill('صفحة');
  await dialog.getByLabel('Page numbers').selectOption('number');
  await page.keyboard.press('Enter');
  await settled();
  const { page: setup, blocks } = await valueOf();
  assert.deepEqual([setup, blocks], [{ ...value.page, orientation: 'landscape', margins: { top: 25, right: 15, bottom: 25, left: 12.5 }, footer: 'صفحة', numbers: 'number' }, value.blocks]);
  const wide = (await stateOf()).pages!;
  assert.deepEqual([(await placeOf()).operations, await page.locator('#a .ne-bands .ne-number').last().innerText(), Math.round((await page.locator('#a .ne-sheet').boundingBox())!.width)], [['page'], String(wide), 1123]);
  await page.keyboard.press('Control+z');
  await paged(6);
  assert.deepEqual(await valueOf(), value);

  // A font that arrives late, the size of the type, one paragraph less.
  const turns = async () => (await layoutOf()).pages.map((slices) => slices[0].from);
  const before = await turns();
  await page.addStyleTag({ content: '.najm-editor{--ne-size:15pt}' });
  await page.setViewportSize({ width: 1390, height: 1000 });
  await page.waitForFunction(() => window.page.places.a.editor.getState().pages! > 6);
  await page.evaluate(() => document.querySelector('style:last-of-type')!.remove());
  await page.waitForFunction(() => window.page.places.a.editor.getState().pages === 6);
  assert.deepEqual(await turns(), before);
  assert.deepEqual([(await stateOf()).canUndo, (await placeOf()).operations.length], [false, 2]);
  await set({ ...value, blocks: value.blocks.filter((item) => item.id !== 't3') });
  await paged(4);
});

await check('a page break, a heading of the host and a picture stand where the paper has them', async () => {
  const image = (id: string, more: Partial<ImageBlock> = {}): ImageBlock => ({ id, kind: 'image', src: SQUARE, width: 60, ratio: 1.5, align: 'center', ...more });
  const value = doc([text('a', Array.from({ length: 22 }, (_, index) => `Ligne ${index + 1}`)), image('one'), image('side', { width: 30, wrap: true, align: 'right' }), text('b', [`Beside ${FRENCH.repeat(6)}`, 'x']), text('c', ['Page', 'neuve'], { layout: [{ index: 0, pageBreak: true }] }), image('two')]);
  await show({ a: { value }, b: { value, view: 'flow' } });
  await paged();
  const written = await placesIn('.ne-sheet');
  const scale = (await page.locator('#a .ne-sheet').boundingBox())!.width / 793.6875;
  assert.ok(scale < 1);
  const tops = await page.locator('#a .ne-sheet .ne-frame').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top - item.closest('.ne-sheet')!.getBoundingClientRect().top));
  assert.deepEqual([(await stateOf('b')).pages, await page.locator('#b .ne-bands').count(), await field('c', 'b').locator('[data-page-break]').count()], [null, 0, 1]);
  await showPages(value);
  await previewed(3);
  samePlaces(written.map((item) => ({ ...item, top: item.top / scale, left: item.left / scale })), await placesIn('.ne-pages'), 1);
  const there = await page.locator('.ne-pages .ne-frame').evaluateAll((items) => items.map((item) => item.getBoundingClientRect().top - item.closest('.ne-pages')!.getBoundingClientRect().top));
  tops.forEach((top, index) => assert.ok(Math.abs(top / scale - there[index]) < 1, `${top / scale} ${there[index]}`));
});

await check('what does not fit a page is said, not cut, and asked about before printing', async () => {
  const rows = [['Court', 'a'], [Array.from({ length: 60 }, (_, index) => `ligne ${index}`).join('\n'), 'b']];
  const value = doc([text('p', ['Avant']), { id: 'big', kind: 'table', header: false, align: ['left', 'left'], rows }, { id: 'lost', kind: 'image', src: 'data:image/png;base64,AAAA', width: 20, ratio: 1, align: 'left' }, { id: 'other', kind: 'extension', type: 'other.app', version: 1, data: { secret: 'never said' } }]);
  await show({ a: { value } });
  await paged();
  assert.match(await page.locator('#a .ne-notice').innerText(), /Something on page 2 is taller than a page/u);
  await page.locator('#a .ne-notice button').click();
  assert.deepEqual(await at(), ['big', '1:0', 0, 0]);
  await page.keyboard.press('Control+p');
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog'));
  await dialog.waitFor();
  assert.deepEqual(await dialog.getByRole('listitem').allInnerTexts(), ['Taller than its page (page 2).', 'A picture cannot be shown (page 3).', 'Content this application cannot show (page 3).']);
  assert.equal(await page.evaluate(() => (window as unknown as { sent?: string }).sent), undefined);
  await dialog.getByRole('button', { name: 'Print anyway' }).click();
  const sent = await printed();
  assert.ok(sent.includes('ligne 59') && !sent.includes('never said') && !/contenteditable|ne-toolbar|ne-gap/u.test(sent.slice(sent.indexOf('<body'))));
  assert.equal(await dialog.count(), 0);
  assert.equal(await page.locator('#a .ne-away').count(), 0);
  // The answer to a host that asks: nothing was printed.
  await page.evaluate(() => { (window as unknown as { answer?: boolean }).answer = undefined; void window.page.places.a.editor.print().then((value) => { (window as unknown as { answer?: boolean }).answer = value; }); });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.waitForFunction(() => (window as unknown as { answer?: boolean }).answer === false);
});

await check('what is printed is what was asked, whatever is shown while it is made', async () => {
  const pupil = doc([text('p', ['Copie de l’élève'])]);
  const key = doc([text('p', ['Corrigé : la réponse est 42'])]);
  const answer = () => page.waitForFunction(() => (window as unknown as { answer?: unknown }).answer !== undefined).then(() => page.evaluate(() => (window as unknown as { answer?: unknown }).answer));
  // Nothing printed before is read for this: a print left over would say so here.
  const ask = async (run: string) => { assert.equal(await page.evaluate(() => (window as unknown as { sent?: string }).sent?.slice(0, 300)), undefined, 'a print left over from before'); return askNow(run); };
  const askNow = (run: string) => page.evaluate((how) => { const own = window as unknown as { answer?: unknown }; own.answer = undefined; const printing = how === 'pages' ? window.page.preview!.print() : window.page.places.a.editor.print(); void printing.then((value) => { own.answer = value; }, (error: Error) => { own.answer = error.name; }); }, run);
  // The pages: asked for the pupil's copy, then shown the key at once.
  await showPages(pupil);
  await ask('pages');
  await page.evaluate((other) => window.page.setPreview(JSON.parse(other)), JSON.stringify(key));
  assert.deepEqual(await answer(), []);
  // The words printed, not the whole page: an address of a style sheet may hold 42 (a port).
  const words = (html: string) => page.evaluate((whole) => new DOMParser().parseFromString(whole, 'text/html').body.textContent ?? '', html);
  let sent = await words(await printed());
  assert.ok(sent.includes('Copie de l’élève') && !sent.includes('42'), `the pages: the pupil’s copy, not the key: ${sent.slice(0, 300)}`);
  await settled();
  assert.match(await page.locator('#preview').innerText(), /Corrigé/u, 'the key is shown once it is printed');
  // The editor: the same, asked and then given the key.
  await show({ a: { value: pupil } });
  await ask('editor');
  await page.evaluate((other) => window.page.places.a.set(JSON.parse(other)), JSON.stringify(key));
  assert.equal(await answer(), true);
  sent = await words(await printed());
  assert.ok(sent.includes('Copie de l’élève') && !sent.includes('42'), `the editor: the pupil’s copy, not the key: ${sent.slice(0, 300)}`);
});

await check('an editor closed while it asks about printing answers that nothing was printed', async () => {
  const rows = [['Court', 'a'], [Array.from({ length: 60 }, (_, index) => `ligne ${index}`).join('\n'), 'b']];
  await show({ a: { value: doc([text('p', ['Avant']), { id: 'big', kind: 'table', header: false, align: ['left', 'left'], rows }]) } });
  await paged();
  await page.evaluate(() => { const own = window as unknown as { answer?: boolean }; own.answer = undefined; void window.page.places.a.editor.print().then((value) => { own.answer = value; }); });
  await page.getByRole('alertdialog').or(page.getByRole('dialog')).waitFor();
  await page.evaluate(() => window.page.clear());
  await page.waitForFunction(() => (window as unknown as { answer?: boolean }).answer === false, null, { timeout: 5000 });

  // Closed in the same turn as it was asked, before anything was drawn for it.
  for (const value of [doc([text('p', ['Avant'])]), doc([text('p', ['Avant']), { id: 'big', kind: 'table', header: false, align: ['left', 'left'], rows }])]) {
    await show({ a: { value } });
    await paged();
    await page.evaluate(() => { const own = window as unknown as { answer?: boolean }; own.answer = undefined; void window.page.places.a.editor.print().then((printed) => { own.answer = printed; }); window.page.clear(); });
    await page.waitForFunction(() => (window as unknown as { answer?: boolean }).answer === false, null, { timeout: 5000 });
  }
});

await check('what is printed has the host’s name and marks, and nothing of the editor', async () => {
  const value = report();
  await show({ a: { value, title: 'Compte rendu 12', mark: true, plainFirst: true, zoom: 0.7 } });
  await paged(6);
  assert.equal(await page.locator('#a .ne-bands .ne-head').count(), 5, 'the first page has none');
  assert.equal(Math.round((await page.locator('#a .ne-sheet').boundingBox())!.width), 556);
  await focus('t1', 4, 20);
  await button('Print').click();
  const sent = await printed();
  assert.match(sent, /<title>Compte rendu 12<\/title>/u);
  assert.equal(sent.match(/COPIE \d of 6/gu)?.length, 6);
  assert.ok(!sent.includes('scale(') && !sent.includes('New page'), 'at its own size');
  assert.deepEqual([await selected(), await focused()], ['te rendu\nP1 Le c'.slice(0, (await selected()).length), 'a']);
  // Where printing is not allowed, the key is the browser's and the button is gone.
  await show({ a: { value: sample(), permissions: { print: false } }, b: { value: sample(), readOnly: true } });
  assert.equal(await button('Print').count(), 0);
  await page.locator('#b .ne-sheet').click();
  await page.keyboard.press('Control+p');
  assert.match(await printed(), /Objet de la réunion/u);
});

await check('zoom and narrow screens change what is seen, not the pages', async () => {
  const value = report();
  await show({ a: { value } });
  await paged(6);
  const wide = (await layoutOf()).pages;
  await page.setViewportSize({ width: 620, height: 800 });
  await page.waitForFunction(() => document.querySelector('.ne-sheet')!.getBoundingClientRect().width < 700);
  await settled();
  assert.deepEqual([(await layoutOf()).pages, await page.evaluate(() => document.documentElement.scrollWidth)], [wide, 620]);
  // A press and the grips find their place on a sheet made smaller.
  await field('t1').getByText(/^P2/u).scrollIntoViewIfNeeded(); // The check before may have left the page scrolled.
  const word = (await field('t1').getByText(/^P2/u).boundingBox())!;
  await page.mouse.click(word.x + 1, word.y + 4);
  assert.equal((await at())![1], textOfBlock(value.blocks[0] as TextBlock).indexOf('P2'));
  await select({ anchor: { blockId: 'g2', whole: true }, focus: { blockId: 'g2', whole: true } });
  // The grip is drawn after the selection, and placed a frame later: measured once it stays still.
  await page.locator('#a .ne-handle-move').waitFor({ state: 'visible' });
  await page.waitForFunction(() => new Promise((done) => {
    const box = () => JSON.stringify(document.querySelector('#a .ne-handle-move')?.getBoundingClientRect());
    const first = box();
    requestAnimationFrame(() => requestAnimationFrame(() => done(first === box())));
  }));
  const [grip, grid] = [(await centre('.ne-handle-move')).box, (await page.locator('#a .ne-sheet [data-block=g2] table').boundingBox())!];
  assert.ok(Math.abs(grip.x + grip.width / 2 - grid.x) < 24 && Math.abs(grip.y + grip.height / 2 - grid.y) < 24, JSON.stringify([grip, grid]));
  await page.setViewportSize({ width: 375, height: 700 });
  await page.locator('#a .ne-sheet[data-view=flow]').waitFor();
  assert.deepEqual([(await stateOf()).pages, await page.evaluate(() => document.documentElement.scrollWidth)], [null, 375]);
  // Asked for, the pages are there on a phone too, taken sideways.
  await show({ a: { value, view: 'pages', zoom: 1 } });
  await paged(6);
  assert.deepEqual([(await layoutOf()).pages, await page.evaluate(() => document.documentElement.scrollWidth)], [wide, 375]);
});

// ---- The ribbon, and blocks of the host's ------------------------------------------

const ribbon = (name = 'a') => page.locator(`#${name} .ne-ribbon`);
const tool = (label: string, name = 'a') => ribbon(name).locator('.ne-panel').getByRole('button', { name: label, exact: true });
const tabs = async (name = 'a') => (await settled(), ribbon(name)).getByRole('tab').evaluateAll((all) => all.map((tab) => `${tab.textContent}${tab.getAttribute('aria-selected') === 'true' ? '*' : ''}`));
const active = () => page.evaluate(() => { const item = document.activeElement!; return item.getAttribute('aria-label') ?? item.getAttribute('role') ?? item.textContent; });

await check('shape gallery: draw, format, undo, reopen and exchange a drawing with Word', async () => {
  const { drawingOf } = await import('../../src/document/drawing');
  const { exportDocx, importDocx } = await import('../../src/docx');
  const before = doc([text('p', ['Exercice 1', 'Trace un rectangle.'])]);
  await show({ a: { value: before, locale: 'fr', ribbon: true, ruler: true, view: 'pages', layout: 'fill', height: 760 } });
  await focus('p', 10);
  const insert = () => ribbon().getByRole('tab', { name: 'Insertion' }).click();
  await insert();
  await tool('Formes').click();
  const gallery = page.locator('#a .ne-gallery');
  assert.equal(await gallery.locator('[data-kind]').count(), 39);
  if (process.env.SHAPE_SHOTS) await page.screenshot({ path: process.env.SHAPE_SHOTS + '/gallery.png' });
  await gallery.getByRole('button', { name: 'Rectangle', exact: true }).click();
  const box = (await page.locator('#a .ne-sheet').first().boundingBox())!;
  await page.mouse.move(box.x + 125, box.y + 220);
  await page.mouse.down();
  await page.mouse.move(box.x + 305, box.y + 320, { steps: 6 });
  await page.mouse.up();
  const first = (await valueOf()).blocks.find((b) => b.kind === 'image');
  assert.ok(first && first.align === 'left');
  assert.equal(drawingOf(first.src)?.kind, 'rect');
  if (process.env.SHAPE_SHOTS) await page.screenshot({ path: process.env.SHAPE_SHOTS + '/drawn.png' });
  await tool('Modifier la forme').click({ timeout: 2400 });
  const form = page.locator('#a .ne-shape-form');
  await form.locator('textarea').fill('École مدرسة');
  await form.getByLabel(/Rotation/u).fill('35');
  await form.getByLabel(/Opacité/u).fill('60');
  if (process.env.SHAPE_SHOTS) await page.screenshot({ path: process.env.SHAPE_SHOTS + '/format.png' });
  await form.locator('[type=submit]').click();
  const edited = await valueOf();
  const shape = edited.blocks.find((b) => b.kind === 'image')!;
  assert.deepEqual(drawingOf(shape.src), { ...drawingOf(first.src), angle: 35, opacity: 60, text: 'École مدرسة' });
  await page.evaluate(() => void window.page.places.a.editor.print());
  assert.ok((await printed()).includes(shape.src), 'the printed copy contains the edited picture');
  if (process.env.SHAPE_SHOTS) await Bun.write(process.env.SHAPE_SHOTS + '/drawing.json', JSON.stringify(shape));
  await page.keyboard.press('Control+z');
  assert.equal((await valueOf()).blocks.find((b) => b.kind === 'image')?.src, first.src);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, before.blocks);
  const bytes = (await exportDocx(edited)).bytes;
  const back = await importDocx(bytes);
  const saved = back.document.blocks.find((b) => b.kind === 'image');
  assert.ok(saved);
  assert.deepEqual(drawingOf(saved.src), drawingOf(shape.src));
  const opened = await page.evaluate(file => window.page.openWord(file), Array.from(bytes));
  assert.deepEqual(drawingOf(opened.blocks.find(b => b.kind === 'image')?.src), drawingOf(shape.src));
  await show({ a: { value: opened, ribbon: true } });
  await page.locator('#a .ne-sheet .ne-frame img').first().dblclick();
  assert.equal(await form.locator('textarea').inputValue({ timeout: 2000 }), 'École مدرسة');
  await page.keyboard.press('Escape');
});

await check('a drawn shape is framed as large as it is, pulled, turned and put where it is let go', async () => {
  const { drawingOf } = await import('../../src/document/drawing');
  const near = (a: number, b: number, by: number, said: string) => assert.ok(Math.abs(a - b) <= by, `${said}: ${a}, ${b}`);
  for (const [language, locale] of [['fr', 'en'], ['ar', 'ar']] as const) {
    const before = doc([text('p', [language === 'ar' ? 'الرياضيات' : 'Exercice 1'])], { language });
    await show({ a: { value: before, locale, ribbon: true, ruler: true, view: 'pages', layout: 'fill', height: 980 } });
    await focus('p', 2);
    const draw = async (kind: string, from: [number, number], to: [number, number]) => {
      await ribbon().getByRole('tab').nth(1).click();
      await page.locator('#a .ne-panel .ne-shape-picker>button').first().click();
      await page.locator(`#a .ne-gallery [data-kind=${kind}]`).last().click();
      const sheet = (await page.locator('#a .ne-sheet').boundingBox())!;
      await carry({ x: sheet.x + from[0], y: sheet.y + from[1] }, { x: sheet.x + to[0], y: sheet.y + to[1] });
      await settled();
      return sheet;
    };
    const shown = async () => { await settled(); return (await page.locator('#a .ne-sheet .ne-frame').last().boundingBox())!; };
    const shape = async () => (await valueOf()).blocks.findLast((item) => item.kind === 'image') as ImageBlock;
    const grip = async (name: string) => (await centre(`.ne-shape-box>[data-grip=${name}]`));

    // Where it was drawn, on the blank under the words.
    const sheet = await draw('down', [250, 300], [400, 420]);
    let box = await shown();
    near(box.x - sheet.x, 250, 4, 'its left'); near(box.y - sheet.y, 300, 4, 'its top'); near(box.width, 150, 6, 'its width');
    const frame = (await centre('.ne-shape-box')).box;
    near(frame.x, box.x, 1.5, 'the frame begins with it'); near(frame.width, box.width, 1.5, 'and is as wide');
    assert.deepEqual([await page.locator('#a .ne-handle-size').isVisible(), await page.locator('#a .ne-handle-move').isVisible()], [false, false]);
    if (process.env.SHAPE_SHOTS) await page.screenshot({ path: `${process.env.SHAPE_SHOTS}/frame-${language}.png` });

    // One side alone, the one across from it held; then a corner, the proportions kept with Shift.
    const east = await grip('e');
    await carry(east, { x: east.x + 80, y: east.y });
    let next = await shown();
    near(next.width, box.width + 80, 6, 'wider'); near(next.height, box.height, 4, 'as tall'); near(next.x, box.x, 2, 'its left held');
    const west = await grip('w');
    await carry(west, { x: west.x - 40, y: west.y });
    near((await shown()).x + (await shown()).width, next.x + next.width, 2, 'its right held');
    next = await shown();
    const north = await grip('n');
    await carry(north, { x: north.x, y: north.y - 50 });
    near((await shown()).y, next.y - 50, 4, 'its top goes up'); near((await shown()).y + (await shown()).height, next.y + next.height, 5, 'its foot held');
    next = await shown();
    const corner = await grip('se');
    await page.keyboard.down('Shift');
    await carry(corner, { x: corner.x + 60, y: corner.y + 5 });
    await page.keyboard.up('Shift');
    near((await shown()).width / (await shown()).height, next.width / next.height, 0.04, 'the same proportions');

    // Carried by itself to anywhere on the blank, and to the middle when it is close.
    next = await shown();
    const middle = { x: next.x + next.width / 2, y: next.y + next.height / 2 };
    await carry(middle, { x: middle.x - 60, y: middle.y + 200 });
    near((await shown()).x, next.x - 60, 3, 'goes across'); near((await shown()).y, next.y + 200, 4, 'and down');
    assert.equal((await placeOf()).operations.at(-1), 'move');
    await page.keyboard.press('Control+z');
    near((await shown()).y, next.y, 1.5, 'one step to undo');
    await page.keyboard.press('Control+y');

    const turn = await grip('turn');
    const about = await shown();
    await carry(turn, { x: about.x + about.width / 2 + 200, y: about.y + about.height / 2 + 2 });
    assert.equal(drawingOf((await shape()).src)!.angle, 90);
    near((await shown()).width, about.height, 8, 'turned, at the same scale');
    near((await shown()).x + (await shown()).width / 2, about.x + about.width / 2, 5, 'about its middle');

    // Over the words: between them, a line showing where; Escape gives it up.
    const was = await valueOf();
    const from = await shown();
    const words = (await field('p').boundingBox())!;
    const start = { x: from.x + from.width / 2, y: from.y + from.height / 2 };
    const over = { x: start.x, y: words.y - 4 + from.height / 2 };
    await carry(start, over, 'held');
    assert.equal(await page.locator('#a .ne-drop').isVisible(), true);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    assert.deepEqual(await valueOf(), was);
    await carry(start, over);
    assert.deepEqual((await valueOf()).blocks.map((item) => item.kind), ['image', 'text']);
    assert.equal((await shape()).inset?.top ?? 0, 0);
    await page.keyboard.press('Delete');
    assert.deepEqual((await valueOf()).blocks, before.blocks);
  }
});

await check('a drawn line is pulled by its two ends, and a shape in a cell by its frame', async () => {
  const { drawingOf } = await import('../../src/document/drawing');
  await show({ a: { value: doc([text('p', ['Un'])]), ribbon: true, view: 'pages', layout: 'fill', height: 980 } });
  await focus('p', 2);
  await ribbon().getByRole('tab', { name: 'Insert' }).click();
  await tool('Shapes').click();
  await page.locator('#a .ne-gallery [data-kind=arrow]').click();
  const sheet = (await page.locator('#a .ne-sheet').boundingBox())!;
  await carry({ x: sheet.x + 200, y: sheet.y + 300 }, { x: sheet.x + 400, y: sheet.y + 300 });
  assert.equal(await page.locator('#a .ne-shape-box>span:visible').count(), 2);
  const [start, end] = [await centre('.ne-shape-box>[data-grip=start]'), await centre('.ne-shape-box>[data-grip=end]')];
  await carry(end, { x: start.x + 150, y: start.y + 150 });
  const image = (await valueOf()).blocks.find((item) => item.kind === 'image') as ImageBlock;
  const line = drawingOf(image.src)!;
  assert.ok(Math.abs(line.angle - 45) <= 2 && Math.abs(line.width - 212) < 12, JSON.stringify(line));
  const held = await centre('.ne-shape-box>[data-grip=start]');
  assert.ok(Math.abs(held.x - start.x) < 6 && Math.abs(held.y - start.y) < 6, JSON.stringify([start, held]));

  await show({ a: { value: doc([{ ...table, rows: [['a', 'b'], ['c', 'd']], pictures: [{ row: 0, column: 0, src: image.src, ratio: image.ratio, width: 30 }] } as Block, text('p', ['Un'])]), ribbon: true } });
  await page.locator('#a .ne-sheet [data-cell="0:0"] img').click();
  const last = await centre('.ne-shape-box>[data-grip=end]');
  await carry(last, { x: last.x - 30, y: last.y - 30 });
  const { pictures } = await grid();
  assert.ok(pictures![0].width < 28, `${pictures![0].width}`);
});

await check('shape gallery: keyboard, recent shapes, locked drawing and cancelling a text box', async () => {
  const before = doc([text('p', ['Type here'])]);
  await show({ a: { value: before, ribbon: true } });
  await focus('p', 4);
  const insert = () => ribbon().getByRole('tab', { name: 'Insert' }).click();
  await insert();
  await tool('Text Box').click();
  await page.locator('#a .ne-draw-hint button').first().click();
  await page.locator('#a .ne-shape-form textarea').fill('Cancelled');
  await page.keyboard.press('Escape');
  assert.deepEqual((await valueOf()).blocks, before.blocks);
  await insert();
  await tool('Shapes').click();
  const gallery = page.locator('#a .ne-gallery');
  await gallery.locator('[data-kind=oval]').press('Enter');
  assert.equal((await valueOf()).blocks.filter((b) => b.kind === 'image').length, 1);
  await insert();
  await tool('Shapes').click();
  assert.equal(await gallery.locator('section').first().locator('strong').innerText(), 'Recently Used Shapes');
  if (process.env.SHAPE_SHOTS) await page.screenshot({ path: process.env.SHAPE_SHOTS + '/recent.png' });
  await gallery.locator('.ne-lock').click();
  await gallery.locator('[data-kind=star]').click();
  for (const x of [75, 140]) await page.locator('#a .ne-sheet').first().click({ position: { x, y: 64 } });
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.ne-draw-hint').count(), 0);
  assert.equal((await valueOf()).blocks.filter((b) => b.kind === 'image').length, 3);
});

await check('shape gallery: an Arabic phone can insert a text box and keep its text', async () => {
  const { drawingOf } = await import('../../src/document/drawing');
  await page.setViewportSize({ width: 390, height: 740 });
  await show({ a: { value: doc([text('p', ['الرياضيات'])], { language: 'ar' }), locale: 'ar', ribbon: true, layout: 'fill', height: 720 } });
  await focus('p', 0);
  await page.locator('#a .ne-insert').click({ timeout: 2500 });
  await page.locator('#a .ne-drawer .ne-shape-picker>button').click({ timeout: 2500 });
  const gallery = page.locator('#a .ne-gallery');
  await settled();
  if (process.env.SHAPE_SHOTS) await page.screenshot({ path: process.env.SHAPE_SHOTS + '/phone.png' });
  assert.ok(await gallery.evaluate((node) => { const b = node.getBoundingClientRect(); return b.left >= 0 && b.right <= innerWidth && b.top >= 0 && b.bottom <= innerHeight; }));
  await gallery.locator('[data-kind=box]').click({ timeout: 2500 });
  await page.locator('#a .ne-draw-hint button').first().click({ timeout: 2500 });
  const form = page.locator('#a .ne-shape-form');
  await form.locator('textarea').fill('التمرين الأول');
  await form.locator('[type=submit]').click();
  const image = (await valueOf()).blocks.find((b) => b.kind === 'image');
  assert.equal(drawingOf(image?.src)?.text, 'التمرين الأول');
});

await check('the ribbon: tabs, two rows of groups, keys, and a tab for what is selected', async () => {
  await show({ a: { value: sample(), ribbon: true } });
  assert.deepEqual(await tabs(), ['Home*', 'Insert', 'Layout', 'Review', 'View']);
  assert.equal(await page.locator('#a .ne-tools').count(), 0, 'the bottom bar is the contextual tabs');
  assert.deepEqual(await ribbon().locator('.ne-group-name').allInnerTexts(), ['History', 'Clipboard', 'Font', 'Paragraph', 'Styles', 'Editing']);
  await focus('p2', 0, 4);
  await tool('Bold').click();
  assert.deepEqual([(await block('p2')).runs, await focused(), await selected()], [[{ start: 0, end: 4, bold: true }], 'a', 'Cord']);
  // From the words to the tabs, along them, into the tools and back to the words.
  await page.keyboard.press('Alt+F10');
  assert.equal(await active(), 'tab');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual([await tabs(), await page.evaluate(() => document.activeElement!.textContent)], [['Home', 'Insert*', 'Layout', 'Review', 'View'], 'Insert']);
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  assert.deepEqual(await tabs(), ['Home*', 'Insert', 'Layout', 'Review', 'View'], 'round to the first');
  await page.keyboard.press('ArrowDown');
  assert.equal(await active(), 'Undo');
  await page.keyboard.press('ArrowRight');
  assert.equal(await active(), 'Paste');
  await page.keyboard.press('Escape');
  assert.deepEqual([await focused(), await at()], ['a', ['p2', 0, 4]]);
  // What is selected brings its tab, and takes it away.
  await select({ blockId: 'grid', cells: { row: 1, column: 0, rows: 1, columns: 2 } });
  assert.deepEqual(await tabs(), ['Home', 'Insert', 'Layout', 'Review', 'View', 'Table*']);
  await tool('Add a row below').click();
  assert.equal((await block<TableBlock>('grid')).rows.length, 3);
  await select({ anchor: { blockId: 'logo', whole: true }, focus: { blockId: 'logo', whole: true } });
  assert.deepEqual(await tabs(), ['Home', 'Insert', 'Layout', 'Review', 'View', 'Picture*']);
  await focus('p2', 1);
  assert.deepEqual(await tabs(), ['Home*', 'Insert', 'Layout', 'Review', 'View']);
  // Folded, a tab shows its tools over the page for a moment.
  await page.keyboard.press('Control+F1');
  assert.equal(await ribbon().locator('.ne-panel').count(), 0);
  await ribbon().getByRole('tab', { name: 'Insert' }).click();
  assert.equal(await ribbon().locator('.ne-panel[data-peek]').count(), 1);
  await tool('New page').click();
  assert.equal((await stateOf()).canUndo, true);
  await page.locator('#a .ne-sheet [data-block=p1]').click();
  assert.equal(await ribbon().locator('.ne-panel').count(), 0);
  await page.keyboard.press('Control+F1');
  assert.equal(await ribbon().locator('.ne-panel:not([data-peek])').count(), 1);
  assert.equal(await ribbon().getByRole('button', { name: 'Collapse the ribbon' }).getAttribute('aria-pressed'), 'true');
});

await check('the ribbon puts away groups for want of room, and is one row on a phone', async () => {
  await show({ a: { value: sample(), ribbon: true }, b: { value: sample(), ribbon: true, readOnly: true } });
  assert.equal(await ribbon('b').count(), 0, 'nothing to write, no ribbon');
  await show({ a: { value: sample(), ribbon: true, locale: 'ar' } });
  assert.deepEqual(await tabs(), ['الرئيسية*', 'إدراج', 'تخطيط', 'مراجعة', 'عرض']);
  await focus('p2', 1);
  await select({ blockId: 'grid', cells: { row: 1, column: 0, rows: 1, columns: 1 } });
  await page.setViewportSize({ width: 640, height: 900 });
  await page.waitForFunction(() => document.querySelectorAll('#a .ne-group[data-folded]').length > 0);
  const folded = ribbon().locator('.ne-group[data-folded] > button').first();
  const name = await folded.innerText();
  assert.ok(name.length > 1, name);
  await folded.click();
  const popup = ribbon().locator('.ne-popup');
  assert.ok(await popup.getByRole('button').count() > 0);
  await page.keyboard.press('Escape');
  assert.deepEqual([await popup.count(), await focused(), await at()], [0, 'a', ['grid', 1, 0, 1, 1]], 'closed, the cells still selected');
  // By the keys, its first tool takes the focus, and Escape gives it back to the button.
  await folded.focus();
  await page.keyboard.press('Enter');
  assert.equal(await popup.locator(':focus').count(), 1);
  await page.keyboard.press('Escape');
  assert.deepEqual([await popup.count(), await folded.evaluate((item) => item === document.activeElement)], [0, true]);
  await page.setViewportSize({ width: 375, height: 700 });
  const dock = page.locator('#a .ne-dock');
  await dock.locator('select.ne-tab-list').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  await dock.locator('select.ne-tab-list').selectOption('insert');
  const rows = await dock.locator('.ne-dock-tools').evaluate((panel) => new Set(Array.from(panel.querySelectorAll('button'), (item) => Math.round(item.getBoundingClientRect().top))).size);
  assert.deepEqual([rows, await page.evaluate(() => document.documentElement.scrollWidth)], [1, 375], 'one row of tools at the foot');
  // Wide again, it is the ribbon again.
  await page.setViewportSize({ width: 1300, height: 900 });
  await ribbon().getByRole('tab').first().waitFor();
  assert.equal(await ribbon().locator('.ne-group[data-folded]').count(), 0);
});

await check('two ribbons, French and Arabic: each tab names the panel shown in its own editor, and none a panel gone', async () => {
  await show({ a: { value: sample(), ribbon: true, locale: 'fr' }, b: { value: sample(), ribbon: true, locale: 'ar' } });
  const links = (name: string) => page.evaluate((key) => {
    const editor = document.getElementById(key)!;
    const tabs = Array.from(editor.querySelectorAll<HTMLElement>('[role=tab]'));
    const list = editor.querySelector<HTMLSelectElement>('select.ne-tab-list');
    const panel = editor.querySelector<HTMLElement>('[role=tabpanel]');
    const target = (id: string | null) => (id ? document.getElementById(id) : null);
    const naming = [...tabs, ...(list ? [list] : [])].filter((item) => item.hasAttribute('aria-controls'));
    return {
      panel: panel?.id ?? null,
      seen: Boolean(panel && panel.getBoundingClientRect().height > 0),
      selected: tabs.find((tab) => tab.getAttribute('aria-selected') === 'true')?.textContent ?? list?.selectedOptions[0]?.textContent ?? null,
      label: panel && (panel.getAttribute('aria-label') ?? target(panel.getAttribute('aria-labelledby'))?.textContent ?? null),
      // Each tab or list that names a panel names this one, in this editor.
      dangling: naming.filter((item) => { const to = target(item.getAttribute('aria-controls')); return !to || to !== panel || !editor.contains(to); }).length,
      controls: naming.length,
    };
  }, name);
  const both = async () => ({ a: await links('a'), b: await links('b') });
  let now = await both();
  assert.notEqual(now.a.panel, now.b.panel, 'one id for two panels');
  assert.deepEqual([now.a.selected, now.a.label, now.a.seen, now.a.dangling], ['Accueil', 'Accueil', true, 0], JSON.stringify(now.a));
  assert.deepEqual([now.b.selected, now.b.label, now.b.seen, now.b.dangling], ['الرئيسية', 'الرئيسية', true, 0], JSON.stringify(now.b));
  await ribbon('b').getByRole('tab', { name: 'إدراج' }).click();
  await ribbon('a').getByRole('tab', { name: 'Mise en page' }).click();
  now = await both();
  assert.deepEqual([now.a.selected, now.a.label, now.a.dangling, now.b.selected, now.b.label, now.b.dangling], ['Mise en page', 'Mise en page', 0, 'إدراج', 'إدراج', 0], JSON.stringify(now));
  // Folded, there is no panel, and no tab says there is one.
  await ribbon('a').getByRole('button', { name: 'Réduire le ruban' }).click();
  now = await both();
  assert.deepEqual([now.a.panel, now.a.controls, now.b.seen, now.b.dangling], [null, 0, true, 0], JSON.stringify(now));
  // Narrow, a list of the tabs names the panel, and the panel is named as the tab chosen.
  await page.setViewportSize({ width: 375, height: 800 });
  await page.locator('#b .ne-dock select.ne-tab-list').waitFor();
  await page.locator('#b .ne-dock select.ne-tab-list').selectOption('layout');
  now = await both();
  assert.deepEqual([now.b.selected, now.b.label, now.b.seen, now.b.dangling, now.b.controls], ['تخطيط', 'تخطيط', true, 0, 1], JSON.stringify(now.b));
  await page.setViewportSize({ width: 1300, height: 900 });
});

// ---- W1: the Home tab ---------------------------------------------------------------

const home = (label: string, role: 'combobox' | 'button' = 'combobox') => ribbon().locator('.ne-panel').getByRole(role, { name: label, exact: true });
const WORDS = ['Classez par ordre décroissant les nombres.', 'رتب الأعداد ترتيبا تنازليا'];
const writing = () => doc([text('w', WORDS, { layout: [{ index: 0, before: 6, after: 12 }] }), table]);
const from = WORDS[0].indexOf('ordre décroissant');
const to = from + 'ordre décroissant'.length;
const runsOf = async (id = 'w') => (await block(id)).runs ?? [];

await check('Home: a font, a size, underline and highlight on « ordre décroissant » alone, each undone once', async () => {
  await show({ a: { value: writing(), ribbon: true, saving: {} } });
  // Looking around saves nothing: a list, a palette, a menu, a folded ribbon and another tab.
  await focus('w', from, to);
  await home('Font').click();
  await page.keyboard.press('ArrowDown');
  await ribbon().locator('[role=listbox]').waitFor();
  await page.keyboard.press('Escape');
  await home('Highlight colours', 'button').click();
  await page.keyboard.press('Escape');
  await home('Paste options', 'button').click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+F1');
  await page.keyboard.press('Control+F1');
  await ribbon().getByRole('tab', { name: 'Layout' }).click();
  await ribbon().getByRole('tab', { name: 'Home' }).click();
  assert.deepEqual([(await placeOf()).operations, (await asked()).saves], [[], 0], 'looking is not writing');
  const steps: unknown[] = [await runsOf()];
  const kept = async () => { assert.deepEqual([await focused(), await at()], ['a', ['w', from, to]], 'the words still selected, and typing still goes to them'); steps.push(await runsOf()); };
  await focus('w', from, to);
  await home('Font').click();
  await home('Font').fill('arial');
  await page.keyboard.press('Enter');
  await kept();
  await home('Font size').click();
  await home('Font size').fill('11,5');
  await page.keyboard.press('Enter');
  await kept();
  // Words that are no size, and Escape, leave the size as it was.
  for (const [typed, key] of [['onze', 'Enter'], ['20', 'Escape']] as const) {
    await home('Font size').click();
    await home('Font size').fill(typed);
    await page.keyboard.press(key);
    assert.deepEqual([await runsOf(), await home('Font size').inputValue()], [steps.at(-1), '11.5'], typed);
  }
  await focus('w', from, to);
  await home('Underline', 'button').click();
  await kept();
  await home('Highlight: Yellow', 'button').click();
  await kept();
  assert.deepEqual(await runsOf(), [{ start: from, end: to, font: 'Arial', pt: 11.5, underline: true, highlight: 'yellow' }]);
  assert.deepEqual([await home('Font').inputValue(), await home('Font size').inputValue(), await home('Underline', 'button').getAttribute('aria-pressed')], ['Arial', '11.5', 'true'], 'the values at the caret');
  // In Word, and back.
  const { exportDocx, importDocx } = await import('../../src/docx');
  const back = (await importDocx((await exportDocx(await valueOf())).bytes)).document.blocks.find((item) => item.kind === 'text') as TextBlock;
  assert.deepEqual([back.paragraphs, back.runs, back.layout?.[0]], [WORDS, [{ start: from, end: to, font: 'Arial', pt: 11.5, underline: true, highlight: 'yellow' }], { index: 0, before: 6, after: 12 }]);
  // Each undo takes back one change.
  const written = await valueOf();
  await focus('w', from, to);
  for (let step = steps.length - 2; step >= 0; step--) {
    await page.keyboard.press('Control+z');
    assert.deepEqual(await runsOf(), steps[step], `undo to step ${step}`);
  }
  // Opened again, it is the same.
  await show({ a: { value: written, ribbon: true } });
  assert.deepEqual(await runsOf(), steps.at(-1));
  assert.equal(await field('w').locator('span', { hasText: 'ordre décroissant' }).last().evaluate((span) => getComputedStyle(span).fontFamily.split(',')[0].replace(/"/g, '')), 'Arial');
});

await check('Home: an Arabic paragraph made right to left and right aligned, then a cell and two paragraphs', async () => {
  await show({ a: { value: writing(), ribbon: true } });
  const arabic = WORDS[0].length + 1;
  await focus('w', arabic + 3);
  await home('Right to left', 'button').click();
  await home('Align right', 'button').click();
  assert.deepEqual([(await block('w')).layout, await focused(), await at()], [[{ index: 0, before: 6, after: 12 }, { index: 1, direction: 'rtl', align: 'right' }], 'a', ['w', arabic + 3, arabic + 3]]);
  assert.equal(await page.locator('#a .najm-editor').first().evaluate((root) => getComputedStyle(root).direction), 'ltr', 'the tools stay as they were');
  // Inside a cell: only its words.
  await select({ blockId: 'grid', cell: { row: 1, column: 0 }, start: 0, end: 6 });
  await home('Font size').click();
  await home('Font size').fill('14');
  await page.keyboard.press('Enter');
  await home('Highlight: Yellow', 'button').click();
  const cell = async () => (await block<TableBlock>('grid')).formats?.find((one) => one.row === 1 && one.column === 0)?.runs;
  assert.deepEqual([await cell(), await at()], [[{ start: 0, end: 6, pt: 14, highlight: 'yellow' }], ['grid', '1:0', 0, 6]]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await cell(), [{ start: 0, end: 6, pt: 14 }]);
  await page.keyboard.press('Control+z');
  assert.equal(await cell(), undefined);
  // Across two paragraphs, one step.
  await select(range(['w', from], ['w', arabic + 3]));
  await home('Bold', 'button').click();
  assert.deepEqual(await runsOf(), [{ start: from, end: arabic + 3, bold: true }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await runsOf(), []);
});

await check('Home: the three spacings and Automatic keep 6 pt before and 12 pt after, through undo, redo and Word', async () => {
  await show({ a: { value: writing(), ribbon: true } });
  await focus('w', 3);
  const spacing = home('Line spacing');
  const first = async () => (await block('w')).layout?.[0];
  for (const value of ['compact', 'normal', 'airy'] as const) {
    await spacing.selectOption(value);
    assert.deepEqual(await first(), { index: 0, before: 6, after: 12, spacing: value });
  }
  await spacing.selectOption('');
  assert.deepEqual(await first(), { index: 0, before: 6, after: 12 }, 'Automatic: the document’s own again');
  await focus('w', 3);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await first(), { index: 0, before: 6, after: 12, spacing: 'airy' });
  await page.keyboard.press('Control+y');
  assert.deepEqual(await first(), { index: 0, before: 6, after: 12 });
  await page.keyboard.press('Control+z');
  const { exportDocx, importDocx } = await import('../../src/docx');
  const back = (await importDocx((await exportDocx(await valueOf())).bytes)).document.blocks.find((item) => item.kind === 'text') as TextBlock;
  assert.deepEqual(back.layout?.[0], { index: 0, before: 6, after: 12, spacing: 'airy' });
});

await check('Home: the painter, the font’s states, a bare caret, the clipboard, the fields’ widths and what folds first', async () => {
  const fonts = { 'Times New Roman': 'serif', Arial: 'sans-serif' };
  const value = doc([text('w', WORDS, { runs: [{ start: 0, end: 7, font: 'Lost Sans' }, { start: 8, end: 11, font: 'Arial', pt: 11.5 }] })]);
  await show({ a: { value, ribbon: true, fonts } });
  const state = async () => [await home('Font').inputValue(), await home('Font').evaluate((input) => input.closest('.ne-combo')!.getAttribute('data-state'))];
  await focus('w', 3);
  assert.deepEqual(await state(), ['Lost Sans', 'missing'], 'a font not offered here is said');
  await focus('w', 9);
  assert.deepEqual(await state(), ['Arial', 'set']);
  await focus('w', 20);
  assert.deepEqual([...(await state()), await home('Font size').evaluate((input) => input.closest('.ne-combo')!.getAttribute('data-state'))], ['Times New Roman', 'inherited', 'inherited'], 'the document’s own');
  await focus('w', 0, 11);
  assert.deepEqual([...(await state()), await home('Font').getAttribute('placeholder')], ['', 'mixed', '—']);
  // Larger, from 11.5 points, is the next size in the list.
  await focus('w', 8, 11);
  await home('Larger text', 'button').click();
  assert.deepEqual((await runsOf()).at(-1), { start: 8, end: 11, font: 'Arial', pt: 12 });
  // At a bare caret, bold is for what is typed next.
  await focus('w', WORDS[0].length);
  await home('Bold', 'button').click();
  assert.equal(await home('Bold', 'button').getAttribute('aria-pressed'), 'true');
  await page.keyboard.type('!');
  assert.deepEqual((await runsOf()).at(-1), { start: WORDS[0].length, end: WORDS[0].length + 1, bold: true });
  // The painter: what « par » looks like, once, onto the word double-clicked.
  await focus('w', 8, 11);
  await home('Format painter', 'button').click();
  assert.equal(await page.locator('#a .ne-sheet[data-painting]').count(), 1);
  const word = (wanted: string) => field('w').evaluate((element, find) => {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = node.textContent!.indexOf(find);
      if (at < 0) continue;
      const range = document.createRange(); range.setStart(node, at + 1); range.setEnd(node, at + 2);
      const box = range.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    throw new Error(find);
  }, wanted);
  const spot = await word('nombres');
  await page.mouse.dblclick(spot.x, spot.y);
  const nombres = WORDS[0].indexOf('nombres');
  assert.deepEqual((await runsOf()).find((run) => run.start === nombres), { start: nombres, end: nombres + 'nombres'.length, font: 'Arial', pt: 12 });
  assert.equal(await page.locator('#a .ne-sheet[data-painting]').count(), 0, 'once, then done');
  // Copied and pasted by the buttons.
  await focus('w', 0, 7);
  await home('Copy', 'button').click();
  await focus('w', WORDS[0].length + 1);
  await home('Paste', 'button').click();
  await page.waitForFunction(() => window.page.places.a.value.blocks[0].kind === 'text' && window.page.places.a.value.blocks[0].paragraphs.join('').includes('Classez!Classez') === false && window.page.places.a.value.blocks[0].paragraphs.join('\n').split('Classez').length === 3);
  assert.equal(await focused(), 'a');
  // The fields’ widths, two rows and no third, and what goes first for want of room.
  const width = async (label: string) => Math.round((await home(label).evaluate((input) => input.closest('.ne-combo')!.getBoundingClientRect().width)));
  const [font, size] = [await width('Font'), await width('Font size')];
  assert.ok(font >= 140 && font <= 160 && size >= 48 && size <= 60, `${font} ${size}`);
  const ORDER = ['Editing', 'Clipboard', 'Styles', 'Paragraph'];
  let most = 0;
  for (const wide of [1400, 1200, 1100, 1000, 950, 900, 850, 800]) {
    await page.setViewportSize({ width: wide, height: 900 });
    await settled(); await settled();
    if (await ribbon().locator('select.ne-tab-list').count()) break;
    const folded = (await ribbon().locator('.ne-group[data-folded] > button').allInnerTexts()).map((name) => name.trim());
    assert.deepEqual([...folded].sort(), ORDER.slice(0, folded.length).sort(), `${wide}: the first to go are the first put away`);
    most = Math.max(most, folded.length);
    const rows = await ribbon().locator('.ne-panel .ne-group[role=group]').evaluateAll((groups) => Math.max(...groups.map((group) => new Set(Array.from(group.querySelectorAll('button, input, select'), (item) => Math.round(item.getBoundingClientRect().top))).size)));
    assert.ok(rows <= 3, `${wide}: ${rows} rows of tools`);
    assert.equal(await ribbon().locator('.ne-panel').evaluate((panel) => panel.scrollHeight <= panel.clientHeight + 1), true, `${wide}: no third row`);
    for (const label of ['Font', 'Font size']) assert.equal(await home(label).isVisible(), true, `${wide}: ${label}`);
    for (const label of ['Bold', 'Italic', 'Underline']) assert.equal(await home(label, 'button').isVisible(), true, `${wide}: ${label}`);
  }
  assert.ok(most >= 2, String(most));
  await page.setViewportSize({ width: 1400, height: 1000 });
});

// ---- W2: writing on a phone ---------------------------------------------------------

const dock = (name = 'a') => page.locator(`#${name} .ne-dock`);
const drawer = (name = 'a') => dock(name).locator('.ne-drawer');
const many = () => doc([...Array.from({ length: 30 }, (_, index) => text(`p${index}`, [`Paragraphe ${index} : quelques mots pour remplir une ligne entière, puis une autre sur un téléphone.`])), { ...table, id: 'grid' }]);

await check('a phone: the tools at the foot, big enough for a finger, and More in three parts that say what they change', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  await show({ a: { value: writing(), ribbon: true, layout: 'fill', height: 740 } });
  await dock().waitFor();
  const small = await dock().locator('.ne-dock-head, .ne-dock-tools').evaluateAll((rows) => rows.flatMap((row) => Array.from(row.querySelectorAll('button, select'), (item) => { const box = item.getBoundingClientRect(); return [Math.min(box.width, box.height), item.getAttribute('aria-label') ?? item.className] as const; })).filter(([size]) => size < 44));
  assert.deepEqual(small, [], 'each tool a finger wide');
  const [foot, section] = await Promise.all([dock().evaluate((item) => item.getBoundingClientRect().bottom), page.locator('#a').evaluate((item) => item.getBoundingClientRect().bottom)]);
  assert.ok(Math.abs(foot - section) <= 1, `${foot} ${section}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360);
  // More: the words first, and what each part changes said before it is changed.
  await focus('w', 3);
  await dock().getByRole('button', { name: 'More' }).click();
  const scope = () => drawer().locator('.ne-scope').innerText();
  // Said again once the sheet is drawn for the new selection.
  const says = (words: string) => drawer().locator('.ne-scope', { hasText: words }).waitFor({ timeout: 5000 }).then(() => words);
  assert.deepEqual([await drawer().getByRole('tab', { selected: true }).innerText(), await scope()], ['Text', 'What you type next']);
  await focus('w', from, to);
  assert.equal(await says('The words selected'), await scope());
  await drawer().getByRole('tab', { name: 'Paragraph' }).click();
  assert.equal(await says('The paragraphs selected'), await scope());
  await drawer().getByRole('button', { name: 'Right to left' }).click();
  assert.deepEqual([(await block('w')).layout?.[0], await at()], [{ index: 0, before: 6, after: 12, direction: 'rtl' }, ['w', from, to]]);
  await drawer().getByRole('tab', { name: 'Page' }).click();
  assert.deepEqual([await scope(), await drawer().locator('.ne-scope[data-whole]').count()], ['The whole document', 1]);
  await page.keyboard.press('Escape');
  assert.equal(await drawer().count(), 0);
  // The size from a list, not typed over the page.
  await dock().getByRole('combobox', { name: 'Font size' }).selectOption('14');
  assert.deepEqual([await runsOf(), await at()], [[{ start: from, end: to, pt: 14 }], ['w', from, to]]);
  // Insert: a picture from a file.
  await focus('w', WORDS[0].length);
  await dock().getByRole('button', { name: 'Insert' }).click();
  const asked = page.waitForEvent('filechooser');
  await drawer().getByRole('button', { name: 'Insert a picture' }).click();
  await (await asked).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(DOTS.split(',')[1], 'base64') });
  await page.waitForFunction(() => window.page.places.a.value.blocks.some((block) => block.kind === 'image'));
  // Narrower, the lists go to More first.
  const shown = () => dock().locator('.ne-dock-tools > *').count();
  const wide = await shown();
  await page.setViewportSize({ width: 320, height: 740 });
  await settled();
  assert.ok(await shown() < wide, `${await shown()} of ${wide}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  await page.setViewportSize({ width: 1400, height: 1000 });
});

await check('a phone: a keyboard over the foot, the tools over it and the line written over them', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  // The browser's own is the page's: one that a keyboard can cover, as on a phone.
  const faked = await page.evaluate(() => {
    const fake = Object.assign(new EventTarget(), { covered: 0 });
    const sides: Record<string, () => number> = { height: () => innerHeight - fake.covered, width: () => innerWidth, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX, scale: () => 1 };
    for (const [key, get] of Object.entries(sides)) Object.defineProperty(fake, key, { get });
    try { Object.defineProperty(window, 'visualViewport', { get: () => fake, configurable: true }); } catch { return false; }
    (window as unknown as { keyboard: (tall: number) => void }).keyboard = (tall) => { fake.covered = tall; fake.dispatchEvent(new Event('resize')); };
    return window.visualViewport === (fake as unknown);
  });
  assert.equal(faked, true, 'a visual viewport of the page’s own');
  try {
    await show({ a: { value: many(), ribbon: true, layout: 'fill', height: 740 } });
    await dock().waitFor();
    await focus('p12', 20);
    const caret = () => page.evaluate(() => { const range = getSelection()!.getRangeAt(0).cloneRange(); range.collapse(false); const box = range.getBoundingClientRect(); return box.height ? box.bottom : range.startContainer.parentElement!.getBoundingClientRect().bottom; });
    const top = () => dock().evaluate((item) => item.getBoundingClientRect().top);
    await page.evaluate(() => (window as unknown as { keyboard: (tall: number) => void }).keyboard(300));
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#a .najm-editor')!).getPropertyValue('--ne-keyboard') === '300px');
    await settled(); await settled();
    const [foot, line] = [await dock().evaluate((item) => item.getBoundingClientRect().bottom), await caret()];
    assert.ok(Math.abs(foot - (740 - 300)) <= 1, `the tools over the keyboard: ${foot}`);
    assert.ok(line <= await top(), `the line over the tools: ${line} ${await top()}`);
    // A sheet of tools opened: the line still in sight, over it.
    await dock().getByRole('button', { name: 'More' }).click();
    await settled(); await settled(); await settled();
    assert.ok(await caret() <= await top(), `over the sheet: ${await caret()} ${await top()}`);
    await page.keyboard.press('Escape');
    await page.evaluate(() => (window as unknown as { keyboard: (tall: number) => void }).keyboard(0));
    await settled();
    assert.ok(Math.abs(await dock().evaluate((item) => item.getBoundingClientRect().bottom) - 740) <= 1);
  } finally {
    await page.evaluate(() => { delete (window as { visualViewport?: unknown }).visualViewport; });
    await page.setViewportSize({ width: 1400, height: 1000 });
  }
});

await check('a phone: a wide table scrolls inside itself, its cells in their order, the page not', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  const cells = ['Nom', 'Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi'];
  const wide: Block = { id: 'week', kind: 'table', rows: [cells, cells.map((_, index) => (index === 2 ? '' : String(index)))], align: cells.map(() => 'left' as const), header: true, merges: [{ row: 1, column: 1, rows: 1, columns: 2 }] };
  await show({ a: { value: doc([text('w', ['Avant le tableau.']), wide]), ribbon: true, layout: 'fill', height: 740 } });
  const table = page.locator('#a .ne-sheet [data-block=week]');
  const [inner, room] = await table.evaluate((item) => [item.scrollWidth, item.clientWidth]);
  assert.ok(inner > room + 50, `${inner} ${room}`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 360, await page.evaluate(() => Array.from(document.querySelectorAll('#a *')).filter((item) => item.getBoundingClientRect().right > 361 && !item.closest('.ne-table')).map((item) => `${item.tagName}.${item.className}`).slice(0, 6).join(' ')));
  assert.deepEqual(await table.locator('th').allInnerTexts(), cells);
  assert.equal(await table.locator('[data-cell="1:1"]').getAttribute('colspan'), '2');
  // Scrolled, the grip of the cell the caret is in follows it.
  await select({ blockId: 'week', cell: { row: 1, column: 5 }, start: 0, end: 0 });
  await table.evaluate((item) => { item.scrollLeft = item.scrollWidth; });
  await settled();
  const [grip, cell] = await Promise.all([page.locator('#a .ne-handle-row').evaluate((item) => item.getBoundingClientRect().left + item.getBoundingClientRect().width / 2), table.locator('[data-cell="1:5"]').evaluate((item) => (item.getBoundingClientRect().left + item.getBoundingClientRect().right) / 2)]);
  assert.ok(Math.abs(grip - cell) < 4, `${grip} ${cell}`);
  await page.setViewportSize({ width: 1400, height: 1000 });
});

await check('writing and the A4 pages: the same place, the same selection, the same pages, nothing written', async () => {
  await page.setViewportSize({ width: 360, height: 740 });
  await show({ a: { value: many(), ribbon: true, layout: 'fill', height: 740, view: 'flow' } });
  const desk = page.locator('#a .ne-desk');
  const topOf = (id: string) => page.evaluate((key) => { const desk = document.querySelector('#a .ne-desk')!.getBoundingClientRect().top; return Math.round(document.querySelector(`#a .ne-sheet > [data-block="${key}"]`)!.getBoundingClientRect().top - desk); }, id);
  await desk.evaluate((item) => { item.scrollTop = (item.querySelector('[data-block="p15"]') as HTMLElement).offsetTop; });
  await settled(); await settled();
  const seen = async (id: string) => { const top = await topOf(id); return top > -40 && top < 200; };
  assert.equal(await seen('p15'), true);
  const view = (next: 'flow' | 'pages') => page.evaluate((to) => window.page.places.a.setView(to), next);
  await view('pages');
  await page.waitForFunction(() => (window.page.places.a.editor.getState().pages ?? 0) > 1);
  await settled(); await settled();
  const pages = (await stateOf()).pages;
  assert.equal(await seen('p15'), true, `on the pages, ${await topOf('p15')}`);
  await view('flow');
  await settled(); await settled();
  assert.equal(await seen('p15'), true, `written again, ${await topOf('p15')}`);
  // With the caret in the words, the caret is what stays in sight; then the pages are as many.
  const caretSeen = () => page.evaluate(() => { const desk = document.querySelector('#a .ne-desk')!.getBoundingClientRect(); const box = getSelection()!.getRangeAt(0).getBoundingClientRect(); return box.top >= desk.top && box.bottom <= desk.bottom; });
  await focus('p25', 4, 10);
  await view('pages');
  await page.waitForFunction(() => (window.page.places.a.editor.getState().pages ?? 0) > 1);
  await settled(); await settled();
  assert.deepEqual([await at(), (await stateOf()).pages, await caretSeen()], [['p25', 4, 10], pages, true]);
  await view('flow');
  await settled();
  assert.deepEqual([await at(), await caretSeen(), (await placeOf()).operations], [['p25', 4, 10], true, []]);
  await page.setViewportSize({ width: 1400, height: 1000 });
});

await check('a picture still being read when the reader goes on: it goes where asked, and what they selected since stays', async () => {
  await show({ a: { value: writing(), store: true } });
  await focus('w', 5);
  const asked = page.waitForEvent('filechooser');
  await page.locator('#a .ne-toolbar').getByRole('button', { name: 'Insert a picture' }).first().click();
  await (await asked).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from(DOTS.split(',')[1], 'base64') });
  await page.waitForFunction(() => window.page.places.a.stored.length === 1);
  // A tap into the table meanwhile.
  await select({ blockId: 'grid', cell: { row: 1, column: 0 }, start: 2, end: 2 });
  await page.evaluate(() => window.page.places.a.stored[0]());
  await page.waitForFunction(() => window.page.places.a.value.blocks.some((block) => block.kind === 'image'));
  assert.deepEqual([(await valueOf()).blocks.map((item) => item.kind), await at()], [['text', 'image', 'text', 'table'], ['grid', '1:0', 2, 2]]);
  await page.keyboard.type('X');
  assert.equal((await block<TableBlock>('grid')).rows[1][0], 'PaXpier 3/4');
});

await check('a press in a cell where the browser put no caret: the editor puts it there, and the keys go in', async () => {
  await show({ a: { value: sample() } });
  await select({ anchor: { blockId: 'logo', whole: true }, focus: { blockId: 'logo', whole: true } });
  // As a tap on an empty line can be: the click alone, the caret left where it was.
  await page.locator('#a .ne-sheet [data-cell="1:0"] .ne-cell').evaluate((field) => {
    const box = field.getBoundingClientRect();
    field.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: box.left + 4, clientY: box.top + box.height / 2 }));
  });
  assert.deepEqual((await at())?.slice(0, 2), ['grid', '1:0']);
  await page.keyboard.type('X');
  assert.match((await block<TableBlock>('grid')).rows[1][0], /X/u);
});

// ---- File, Insert, Paste, Review and the tabs of what is selected (W3) ----------------

/** The words each run of a text covers, with what it sets. */
const wordsOfRuns = (block: TextBlock) => (block.runs ?? []).map(({ start, end, ...style }) => ({ words: textOfBlock(block).slice(start, end), ...style }));

await check('Insert: a table from the grid, its size said as it grows, by the pointer and by the keys; the dialog for any other', async () => {
  const value = doc([text('p', ['Avant', 'Après'])]);
  await show({ a: { value, ribbon: true } });
  await focus('p', 5);
  await ribbon().getByRole('tab', { name: 'Insert' }).click();
  await tool('Table').click();
  const menu = page.locator('.ne-grid-menu');
  const cell = (row: number, column: number) => menu.locator('.ne-grid > span').nth(row * 10 + column);
  await cell(0, 1).hover();
  assert.equal(await menu.locator('output').innerText(), '2 × 1 table');
  await cell(2, 2).hover();
  assert.deepEqual([await menu.locator('output').innerText(), await menu.locator('[data-on]').count()], ['3 × 3 table', 9]);
  await cell(2, 2).click();
  assert.equal(await menu.count(), 0, 'the grid stays open');
  const put = await valueOf();
  const grid = put.blocks.find((item) => item.kind === 'table') as TableBlock;
  assert.deepEqual([grid.rows.length, grid.rows[0].length, grid.header, put.blocks.map((item) => item.kind)], [3, 3, false, ['text', 'table', 'text']]);
  assert.deepEqual([textOfBlock(put.blocks[0] as TextBlock), textOfBlock(put.blocks[2] as TextBlock)], ['Avant', 'Après'], 'not at the caret');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), value, 'more than one step');
  // By the keys: the grid has them, the arrows stretch it, Enter puts it in. The pointer is elsewhere.
  await page.mouse.move(1, 990);
  await focus('p', 5);
  await tool('Table').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.className), 'ne-grid');
  for (const key of ['ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowRight', 'ArrowLeft']) await page.keyboard.press(key);
  assert.equal(await menu.locator('output').innerText(), '3 × 2 table');
  await page.keyboard.press('Enter');
  const keyed = (await valueOf()).blocks.find((item) => item.kind === 'table') as TableBlock;
  assert.deepEqual([keyed.rows.length, keyed.rows[0].length], [2, 3]);
  await page.keyboard.press('Control+z');
  // Any other size: the dialog, from the grid by Tab. The words drawn with their caret first, as a person's next key finds them.
  await focus('p', 5);
  await settled();
  await tool('Table').focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  assert.equal(await active(), 'menuitem');
  await page.keyboard.press('Enter');
  const dialog = page.locator('#a dialog[open]');
  assert.equal(await dialog.locator('p').first().innerText(), 'Insert a table');
  await dialog.getByLabel('Rows').fill('12');
  await dialog.getByLabel('Columns').fill('4');
  await dialog.getByRole('button', { name: 'Insert' }).click();
  const typed = (await valueOf()).blocks.find((item) => item.kind === 'table') as TableBlock;
  assert.deepEqual([typed.rows.length, typed.rows[0].length, typed.header], [12, 4, true]);
});

await check('Paste: the formatting kept, the destination’s, or the words alone, each one step; a clipboard the page may not read says Ctrl+V', async () => {
  const value = doc([text('p', ['Note : fin'], { runs: [{ start: 0, end: 10, font: 'Georgia', pt: 14 }] })]);
  await show({ a: { value, ribbon: true } });
  const html = '<html><body><!--StartFragment--><p class=MsoNormal><span style="font-family:Arial;font-size:16pt;color:#FF0000"><b>Gras</b> et <u>souligné</u> ici</span></p><!--EndFragment--></body></html>';
  const copy = () => page.evaluate((words) => navigator.clipboard.write([new ClipboardItem({
    'text/html': new Blob([words], { type: 'text/html' }), 'text/plain': new Blob(['Gras et souligné ici'], { type: 'text/plain' }),
  })]), html);
  const pasteBy = async (option: string | null) => {
    await focus('p', 7);
    if (option) {
      await ribbon().getByRole('button', { name: 'Paste options' }).click();
      await page.getByRole('menuitem', { name: option }).click();
    } else await tool('Paste').click();
    await page.waitForFunction(() => window.page.places.a.changes.length > 0);
    const pasted = await block('p');
    await page.keyboard.press('Control+z');
    assert.deepEqual(await valueOf(), value, `${option}: more than one step`);
    await page.evaluate(() => { window.page.places.a.changes.length = 0; });
    return { words: textOfBlock(pasted), runs: wordsOfRuns(pasted) };
  };
  // The clipboard is written to by a page that has the focus.
  await page.bringToFront();
  await focus('p', 7);
  await copy();
  const kept = await pasteBy(null);
  assert.equal(kept.words, 'Note : Gras et souligné icifin');
  assert.deepEqual(kept.runs.filter((run) => run.underline).map((run) => run.words), ['souligné'], 'the line under the words is not where it was');
  assert.deepEqual(kept.runs.filter((run) => run.bold).map((run) => run.words), ['Gras']);
  assert.ok(kept.runs.some((run) => run.font === 'Arial' && run.pt === 16 && run.color === 'ff0000'), JSON.stringify(kept.runs));
  const merged = await pasteBy('Match the destination formatting');
  assert.equal(merged.words, kept.words);
  assert.deepEqual(merged.runs.filter((run) => run.underline).map((run) => run.words), ['souligné']);
  assert.deepEqual(merged.runs.filter((run) => run.bold).map((run) => run.words), ['Gras']);
  assert.ok(merged.runs.every((run) => run.font === 'Georgia' && run.pt === 14 && !run.color), JSON.stringify(merged.runs));
  const bare = await pasteBy('Keep the text only');
  assert.equal(bare.words, kept.words);
  assert.ok(bare.runs.every((run) => !run.bold && !run.underline && run.font !== 'Arial'), JSON.stringify(bare.runs));
  // Not let to read the clipboard: nothing changes, and the keys are said.
  await context.clearPermissions();
  try {
    await focus('p', 7);
    await tool('Paste').click();
    await page.locator('#a .ne-notice').waitFor();
    assert.match(await page.locator('#a .ne-notice').innerText(), /press Ctrl\+V/);
    assert.deepEqual(await valueOf(), value);
  } finally {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  }
});

await check('File: the host’s actions, Print at their foot, its recent documents and templates only when given, and its keys', async () => {
  await show({ a: { value: sample(), ribbon: true, fileMenu: {} } });
  const file = ribbon().getByRole('button', { name: 'File' });
  assert.equal(await page.evaluate(() => {
    const button = document.querySelector('#a .ne-file button')!;
    return Boolean(button.compareDocumentPosition(document.querySelector('#a [role=tablist]')!) & Node.DOCUMENT_POSITION_FOLLOWING);
  }), true, 'File is not before the tabs');
  await focus('p2', 0);
  await file.click();
  const menu = page.getByRole('menu', { name: 'File' });
  const keys = () => menu.getByRole('menuitem').evaluateAll((all) => all.map((item) => `${item.getAttribute('data-key')}${(item as HTMLButtonElement).disabled ? '-' : ''}`));
  assert.deepEqual(await keys(), ['new', 'open', 'save-', 'print']);
  assert.equal(await menu.getByRole('group').count(), 1, 'recent or templates the host has none of');
  await menu.getByRole('menuitem', { name: /^New/ }).click();
  assert.deepEqual([await page.evaluate(() => window.page.places.a.ran), await menu.count()], [['new'], 0]);
  // By the keys: the first one, past what cannot be used, round, and back to the button.
  await file.focus();
  await page.keyboard.press('Enter');
  const name = () => page.evaluate(() => document.activeElement?.getAttribute('data-key'));
  assert.equal(await name(), 'new');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  assert.equal(await name(), 'print', 'Save now cannot be used: it is passed');
  await page.keyboard.press('ArrowDown');
  assert.equal(await name(), 'new');
  await page.keyboard.press('End');
  assert.equal(await name(), 'print');
  await page.keyboard.press('Escape');
  assert.deepEqual([await menu.count(), await active()], [0, 'File']);
  // With recent documents and templates, and the host's own Print.
  await show({ a: { value: sample(), ribbon: true, fileMenu: { recent: true, templates: true, print: false } } });
  await ribbon().getByRole('button', { name: 'File' }).click();
  assert.deepEqual(await menu.getByRole('group').evaluateAll((all) => all.map((group) => group.getAttribute('aria-label'))), ['File', 'Recent', 'Templates']);
  assert.deepEqual(await keys(), ['new', 'open', 'save-', 'r1', 't1']);
  assert.match(await menu.getByRole('menuitem', { name: /Letter/ }).innerText(), /yesterday/);
  await menu.getByRole('menuitem', { name: /Letter/ }).click();
  assert.deepEqual(await page.evaluate(() => window.page.places.a.ran), ['recent:r1']);
});

await check('Review: find and replace from its tab and by Ctrl+F and Ctrl+H, the word found brought into view, Escape back to it; the keys listed; the host’s checks', async () => {
  const lines = Array.from({ length: 70 }, (_, index) => (index === 60 ? 'Le mot caché est ici.' : `Ligne ${index + 1}`));
  await show({ a: { value: doc([text('p', lines)]), ribbon: true, layout: 'fill', height: 520, checks: true } });
  await focus('p', 0);
  await ribbon().getByRole('tab', { name: 'Review' }).click();
  assert.deepEqual(await ribbon().locator('.ne-group-name').allInnerTexts(), ['History', 'Editing', 'Checks', 'Help']);
  await tool('Find').click();
  const find = page.locator('#a .ne-find');
  await page.keyboard.type('caché');
  assert.equal(await find.locator('output').innerText(), '1 / 1');
  // In view: the words found, in the room the pages scroll in.
  const seen = () => page.evaluate(() => {
    const desk = document.querySelector('#a .ne-desk')!.getBoundingClientRect();
    const words = [...document.querySelectorAll('#a .ne-sheet [data-block="p"] *')].find((item) => item.textContent === 'Le mot caché est ici.')!.getBoundingClientRect();
    return words.top >= desk.top && words.bottom <= desk.bottom;
  });
  await page.waitForTimeout(200);
  assert.equal(await seen(), true, 'the word found is out of sight');
  await page.keyboard.press('Escape');
  assert.deepEqual([await find.count(), await focused(), await selected()], [0, 'a', 'caché']);
  // Ctrl+H, the words to put in too; Escape leaves the selection on what was found.
  await focus('p', 0);
  await page.keyboard.press('Control+h');
  await find.getByLabel('Find').fill('caché');
  await find.getByLabel('Replace with').fill('trouvé');
  await find.getByRole('button', { name: 'Replace', exact: true }).click();
  assert.match(textOfBlock(await block('p')), /Le mot trouvé est ici\./);
  await page.keyboard.press('Escape');
  assert.equal(await focused(), 'a');
  // The keys, from the tab and by Ctrl+/.
  await tool('Keyboard shortcuts').click();
  const dialog = page.locator('#a dialog[open]');
  assert.equal(await dialog.locator('p').first().innerText(), 'Keyboard shortcuts');
  assert.match(await dialog.innerText(), /Ctrl\+F\s+Find[\s\S]*Ctrl\+H\s+Replace[\s\S]*Ctrl\+\/\s+Keyboard shortcuts/);
  await page.keyboard.press('Escape');
  assert.deepEqual([await dialog.count(), await focused()], [0, 'a']);
  await page.keyboard.press('Control+/');
  await dialog.getByRole('button', { name: 'Close' }).click();
  assert.equal(await dialog.count(), 0);
  // The host's check.
  await tool('Check the points').click();
  assert.deepEqual(await page.evaluate(() => window.page.places.a.ran), ['check:points']);
});

await check('Layout: margins, orientation, size and page numbers said exactly, each one step undone; the dialog for others; header and footer by a double click', async () => {
  await show({ a: { value: report(), ribbon: true, status: true } });
  await paged(6);
  await focus('t1', 2);
  await ribbon().getByRole('tab', { name: 'Layout' }).click();
  assert.deepEqual(await ribbon().locator('.ne-group-name').allInnerTexts(), ['History', 'Page', 'Paragraph', 'Header and footer', 'Print']);
  const menu = page.locator('.ne-ways-menu');
  const choices = () => menu.locator('[role=menuitemradio]').evaluateAll((items) => items.map((item) => `${item.getAttribute('aria-checked') === 'true' ? '✓' : ''}${item.querySelector('span:not(.ne-check)')!.textContent}`));
  // Its own margins, 25 and 20 mm: none of Word's is checked, and each says its sizes.
  await tool('Margins').click();
  assert.deepEqual(await choices(), ['Normal25 mm on each side', 'Narrow12.7 mm on each side', 'ModerateTop 25.4, bottom 25.4, left 19.1, right 19.1 mm', 'WideTop 25.4, bottom 25.4, left 50.8, right 50.8 mm']);
  await menu.getByRole('menuitemradio', { name: /Narrow/u }).click();
  assert.deepEqual((await valueOf()).page.margins, { top: 12.7, right: 12.7, bottom: 12.7, left: 12.7 });
  await tool('Margins').click();
  assert.equal((await choices())[1], '✓Narrow12.7 mm on each side');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).page.margins, { top: 25, right: 20, bottom: 25, left: 20 });
  // By the keys: the menu opens on what is checked.
  await tool('Orientation').focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-key')), 'portrait');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  assert.equal((await valueOf()).page.orientation, 'landscape');
  await paged();
  await page.keyboard.press('Control+z');
  assert.equal((await valueOf()).page.orientation, 'portrait');
  await tool('Size').click();
  assert.deepEqual(await choices(), ['✓A4210 × 297 mm', 'A5148 × 210 mm', 'Letter215.9 × 279.4 mm']);
  await menu.getByRole('menuitem', { name: 'More paper sizes…' }).click();
  const dialog = page.locator('#a dialog[open]');
  assert.equal(await dialog.locator('p').first().innerText(), 'Page setup');
  await page.keyboard.press('Escape');
  await tool('Page numbers').click();
  await menu.getByRole('menuitemradio', { name: '1', exact: true }).click();
  assert.equal((await valueOf()).page.numbers, 'number');
  await page.keyboard.press('Control+z');
  // The top of the second page, and the foot of the first, twice clicked: their lines in the dialog.
  await paged(6);
  const sheetAt = (y: 'top' | 'foot', index: number) => page.evaluate(([where, at]) => {
    const sheet = document.querySelector('#a .ne-sheet')!.getBoundingClientRect();
    const place = window.page.places.a.layouts.at(-1)!;
    const edge = document.querySelectorAll('#a .ne-bands .ne-edge')[at] as HTMLElement;
    edge.scrollIntoView({ block: where === 'top' ? 'start' : 'end' });
    window.scrollBy(0, where === 'top' ? -200 : 200);
    const box = edge.getBoundingClientRect();
    void place;
    return { x: sheet.left + sheet.width / 2, y: where === 'top' ? box.top + 30 : box.bottom - 30 };
  }, [y, index] as const);
  let spot = await sheetAt('top', 1);
  await page.mouse.dblclick(spot.x, spot.y);
  assert.equal(await page.evaluate(() => document.activeElement?.closest('label')?.firstChild?.textContent), 'Line at the top');
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Devoir surveillé');
  await page.keyboard.press('Enter');
  assert.equal((await valueOf()).page.header, 'Devoir surveillé');
  spot = await sheetAt('foot', 0);
  await page.mouse.dblclick(spot.x, spot.y);
  assert.equal(await page.evaluate(() => document.activeElement?.closest('label')?.firstChild?.textContent), 'Line at the foot');
  await page.keyboard.press('Escape');
  assert.equal(await dialog.count(), 0);
  // Read only: a double click opens nothing.
  await show({ a: { value: report(), readOnly: true } });
  await paged(6);
  spot = await sheetAt('top', 1);
  await page.mouse.dblclick(spot.x, spot.y);
  assert.equal(await dialog.count(), 0);
});

await check('View: pages or writing, zoom by steps, 100%, page width, one page and the status bar; the same blocks on the same pages at every zoom; the ruler; focus mode and back by Escape', async () => {
  await show({ a: { value: report(), ribbon: true, status: true, layout: 'fill', height: 640 } });
  await paged(6);
  const { pages } = await layoutOf();
  await focus('t1', 3);
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  assert.deepEqual(await ribbon().locator('.ne-group-name').allInnerTexts(), ['Views', 'Zoom', 'Show', 'Focus']);
  const scaleOf = () => page.evaluate(() => { const board = document.querySelector<HTMLElement>('#a .ne-board')!; return Math.round(board.getBoundingClientRect().width / board.offsetWidth * 100); });
  const percent = () => page.locator('#a .ne-zoom .ne-percent').innerText();
  // Where each block is drawn, on which sheet: the same at every zoom.
  const sheetsOf = () => page.evaluate(() => {
    const sheet = document.querySelector('#a .ne-sheet')!;
    const scale = sheet.getBoundingClientRect().width / (sheet as HTMLElement).offsetWidth;
    const edges = [...document.querySelectorAll('#a .ne-bands .ne-edge')].map((edge) => (edge as HTMLElement).offsetTop);
    return [...sheet.querySelectorAll(':scope > [data-block]')].map((block) => {
      const top = (block.getBoundingClientRect().top - sheet.getBoundingClientRect().top) / scale;
      return `${(block as HTMLElement).dataset.block}:${edges.filter((edge) => edge <= top + 1).length}`;
    });
  });
  const first = await sheetsOf();
  await tool('100%').click();
  assert.deepEqual([await scaleOf(), await percent()], [100, '100 %']);
  await tool('Zoom out').click();
  await tool('Zoom out').click();
  assert.deepEqual([await scaleOf(), await percent()], [80, '80 %']);
  await settled();
  assert.deepEqual([await sheetsOf(), (await layoutOf()).pages], [first, pages], 'the same pages at 80 %');
  await page.locator('#a .ne-zoom input[type=range]').fill('150');
  assert.deepEqual([await scaleOf(), await percent()], [150, '150 %']);
  await settled();
  assert.deepEqual([await sheetsOf(), (await layoutOf()).pages], [first, pages], 'the same pages at 150 %');
  // One page: a whole sheet in the room the pages scroll in.
  await tool('One page').click();
  assert.equal(await page.evaluate(() => {
    const desk = document.querySelector('#a .ne-desk')!.getBoundingClientRect();
    const edge = document.querySelector('#a .ne-bands .ne-edge')!.getBoundingClientRect();
    return edge.height <= desk.height && edge.width <= desk.width;
  }), true);
  // Back to the page's width from the status bar.
  await page.locator('#a .ne-zoom .ne-percent').click();
  assert.equal(await tool('Page width').getAttribute('aria-pressed'), 'true');
  // The writing view, and back.
  await tool('Writing').click();
  assert.equal(await page.locator('#a .ne-sheet').getAttribute('data-view'), 'flow');
  assert.equal(await tool('Ruler').isDisabled(), true);
  await tool('Pages').click();
  await paged(6);
  // The ruler: the sheet's width, its margins said.
  await tool('Ruler').click();
  const ruler = page.locator('#a .ne-ruler');
  assert.equal(await ruler.getAttribute('aria-label'), 'Ruler: writing 170 mm wide, margins of 20 mm and 20 mm');
  assert.ok(Math.abs((await ruler.boundingBox())!.width - (await page.locator('#a .ne-board').boundingBox())!.width) <= 3);
  assert.equal(await ruler.locator('.ne-cm').count(), 21);
  assert.deepEqual(await valueOf(), report(), 'nothing in the View tab changes the document');
  // Focus: the tools and the status bar away, the words still written; Escape brings them back.
  await focus('t1', 3);
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  await tool('Focus').click();
  assert.deepEqual([await ribbon().isVisible(), await page.locator('#a .ne-status').isVisible(), await page.locator('#a .ne-leave-focus').isVisible(), await focused()], [false, false, true, 'a']);
  await page.keyboard.type('X');
  assert.match(textOfBlock(await block('t1')), /^ComXpte/u);
  await page.keyboard.press('Escape');
  // Back as it was: the View tab still chosen.
  assert.deepEqual([await ribbon().isVisible(), await page.locator('#a .ne-status').isVisible(), await focused(), await ribbon().getByRole('tab', { name: 'View', exact: true }).getAttribute('aria-selected')], [true, true, 'a', 'true']);
  await tool('Focus').click();
  await page.locator('#a .ne-leave-focus').click();
  assert.deepEqual([await ribbon().isVisible(), await page.evaluate(() => window.page.places.a.ran)], [true, ['focus:true', 'focus:false', 'focus:true', 'focus:false']]);
});

await check('Navigation: the headings, the words looked for and the host’s lines each go to their place; closing puts the caret back', async () => {
  const value = doc([
    text('a1', ['Exercice 1', 'Calculez la somme.'], { layout: [{ index: 0, title: true }] }),
    text('a2', ['Exercice 2', 'Trouvez le mot caché.'], { layout: [{ index: 0, title: true }] }),
    { id: 'g', kind: 'table', header: false, align: ['left', 'left'], rows: [['un mot', 'deux']] },
  ]);
  const groups = [{ key: 'check', label: 'To check', items: [{ key: 'q2', label: 'Exercise 2 has no points', detail: 'Exercice 2', blockId: 'a2', tone: 'warning' as const }] }];
  await show({ a: { value, ribbon: true, outline: { groups } } });
  await focus('a1', 3);
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  await tool('Navigation').click();
  const pane = page.locator('#a .ne-outline');
  assert.deepEqual(await pane.locator('section').evaluateAll((all) => all.map((section) => `${section.getAttribute('aria-label')}: ${[...section.querySelectorAll('li')].map((item) => (item as HTMLElement).innerText.replace(/\s+/gu, ' ')).join(' | ')}`)),
    ['Headings: Exercice 1 | Exercice 2', 'To check: Exercise 2 has no points Exercice 2']);
  await pane.getByRole('button', { name: 'Exercice 2', exact: true }).click();
  assert.deepEqual([await focused(), (await stateOf()).selection], ['a', { blockId: 'a2', start: 0, end: 0 }]);
  await pane.getByRole('searchbox').fill('mot');
  assert.deepEqual(await pane.locator('section[aria-label=Results] li').allInnerTexts(), ['Trouvez le mot caché.', 'un mot']);
  await pane.locator('section[aria-label=Results] li button').nth(1).click();
  assert.deepEqual([await focused(), await selected()], ['a', 'mot']);
  // Escape from the text, once there: the pane goes, the words chosen stay selected.
  await page.keyboard.press('Escape');
  assert.deepEqual([await pane.count(), await focused(), await selected()], [0, 'a', 'mot']);
  await tool('Navigation').click();
  await pane.getByRole('searchbox').fill('mot');
  await pane.getByRole('button', { name: /no points/u }).click();
  assert.deepEqual((await stateOf()).selection, { blockId: 'a2', start: 0, end: 0 });
  // Escape in the pane closes it, the caret where it was.
  await focus('a1', 5);
  await pane.getByRole('searchbox').focus();
  await page.keyboard.press('Escape');
  assert.deepEqual([await pane.count(), await focused(), (await stateOf()).selection], [0, 'a', { blockId: 'a1', start: 5, end: 5 }]);
  // Offered or not by the host.
  await show({ a: { value, ribbon: true, outline: false } });
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  assert.equal(await tool('Navigation').count(), 0);
});

await check('Print: a preview with its pages counted and what they are; what was asked is printed, the copy or the key, whatever is shown meanwhile; problems said first', async () => {
  const pupil = doc([text('p', ['Copie de l’élève', 'Question 1 : …'])]);
  const key = doc([text('p', ['Corrigé', 'Question 1 : la réponse est 42'])]);
  const words = (html: string) => page.evaluate((whole) => new DOMParser().parseFromString(whole, 'text/html').body.textContent ?? '', html);
  const answer = () => page.waitForFunction(() => (window as unknown as { answer?: unknown }).answer !== undefined).then(() => page.evaluate(() => (window as unknown as { answer?: unknown }).answer));
  const ask = (copy: 'pupil' | 'key') => page.evaluate(([which, one]) => { const own = window as unknown as { answer?: unknown }; own.answer = undefined; void window.page.places.a.editor.print({ preview: true, document: JSON.parse(one), label: which === 'pupil' ? 'Copie de l’élève' : 'Corrigé' }).then((value) => { own.answer = value; }); }, [copy, JSON.stringify(copy === 'pupil' ? pupil : key)] as const);
  await show({ a: { value: pupil, ribbon: true } });
  const dialog = page.locator('#a dialog[open]');
  // The pupil's copy asked for, the key shown at once.
  await ask('pupil');
  await dialog.locator('.ne-page').first().waitFor();
  await page.evaluate((other) => window.page.places.a.set(JSON.parse(other)), JSON.stringify(key));
  // Counted once laid out.
  await page.waitForFunction(() => /1 page/u.test(document.querySelector('#a dialog[open] .ne-print-about')?.textContent ?? ''));
  assert.match(await dialog.locator('.ne-print-about').innerText(), /Copie de l’élève\s+1 page/u);
  assert.doesNotMatch(await dialog.locator('.ne-print-pages').innerText(), /42/u);
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  assert.equal(await answer(), true);
  let sent = await printed();
  let body = await words(sent);
  assert.ok(body.includes('Copie de l’élève') && !body.includes('42'), `the pupil’s copy, not the key: ${body.slice(0, 200)}`);
  assert.doesNotMatch(sent.slice(sent.indexOf('<body')), /ne-ribbon|ne-toolbar|ne-status|ne-dialog|ne-print-about|contenteditable|ne-said/u);
  // The other way: the key asked for, the pupil's copy shown.
  await ask('key');
  await dialog.locator('.ne-page').first().waitFor();
  await page.evaluate((other) => window.page.places.a.set(JSON.parse(other)), JSON.stringify(pupil));
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  assert.equal(await answer(), true);
  body = await words(await printed());
  assert.ok(body.includes('42') && !body.includes('Copie de l’élève'), `the key: ${body.slice(0, 200)}`);
  // Ctrl+P with the ribbon: the document shown, previewed, counted; cancelled, nothing printed.
  await show({ a: { value: report(), ribbon: true } });
  await paged(6);
  await focus('t1', 0);
  await page.keyboard.press('Control+p');
  await dialog.locator('.ne-page').first().waitFor();
  await page.waitForFunction(() => /6 pages/u.test(document.querySelector('#a dialog[open] .ne-print-about')?.textContent ?? ''));
  await page.keyboard.press('Escape');
  assert.deepEqual([await dialog.count(), await page.evaluate(() => (window as unknown as { sent?: string }).sent)], [0, undefined]);
  // What will not print as it should, said before anything is sent.
  await show({ a: { value: doc([text('p', ['Avant']), { id: 'lost', kind: 'image', src: 'data:image/png;base64,AAAA', width: 20, ratio: 1, align: 'left' }]), ribbon: true } });
  await page.evaluate(() => { const own = window as unknown as { answer?: unknown }; own.answer = undefined; void window.page.places.a.editor.print({ preview: true }).then((value) => { own.answer = value; }); });
  await dialog.getByRole('alert').waitFor();
  assert.deepEqual([await dialog.getByRole('alert').locator('li').allInnerTexts(), await page.evaluate(() => (window as unknown as { sent?: string }).sent)], [['A picture cannot be shown (page 1).'], undefined]);
  await dialog.getByRole('button', { name: 'Print anyway' }).click();
  assert.equal(await answer(), true);
  await printed();
});

await check('W4 review: a print cancelled sends nothing and closes no other preview; one print for two clicks or two Enters; the caret back after printing', async () => {
  const prints = () => page.evaluate(() => (window as unknown as { prints?: number }).prints ?? 0);
  const answer = () => page.waitForFunction(() => (window as unknown as { answer?: unknown }).answer !== undefined).then(() => page.evaluate(() => (window as unknown as { answer?: unknown }).answer));
  const ask = () => page.evaluate(() => { const own = window as unknown as { answer?: unknown }; own.answer = undefined; void window.page.places.a.editor.print({ preview: true }).then((value) => { own.answer = value; }); });
  const dialog = page.locator('#a dialog[open]');
  const counted = () => page.waitForFunction(() => /page/u.test(document.querySelector('#a dialog[open] .ne-print-about')?.textContent ?? ''));
  // A style the print frame waits for, held back until A is cancelled and B shown.
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  let asked = false;
  const slow = `${server.url.href}slow-print.css`;
  await page.route(slow, async (route) => { if (route.request().frame() !== page.mainFrame()) { asked = true; await held; } await route.fulfill({ contentType: 'text/css', body: '/* slow */' }).catch(() => undefined); });
  await page.addStyleTag({ url: slow });
  try {
    const before = await prints();
    await show({ a: { value: doc([text('p', ['Brouillon A'])]), ribbon: true } });
    await ask();
    await counted();
    await dialog.getByRole('button', { name: 'Print', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('iframe.ne-print-frame'));
    for (let wait = 0; !asked && wait < 50; wait++) await page.waitForTimeout(50);
    assert.equal(asked, true, 'the frame waits for the style');
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.deepEqual([await answer(), await page.locator('iframe.ne-print-frame').count()], [false, 0]);
    await page.evaluate((other) => window.page.places.a.set(JSON.parse(other)), JSON.stringify(doc([text('p', ['Brouillon B'])])));
    await ask();
    await counted();
    release();
    await page.waitForTimeout(600);
    assert.deepEqual([await prints(), await dialog.count(), await dialog.locator('.ne-print-pages').innerText().then((words) => words.includes('Brouillon B'))], [before, 1, true]);
    await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    assert.equal(await answer(), false);
  } finally {
    release();
    await page.unroute(slow);
    await page.evaluate((url) => document.querySelector(`link[href="${url}"], style[data-slow]`)?.remove(), slow);
    await page.evaluate(() => document.querySelectorAll('link').forEach((link) => { if (link.href.endsWith('slow-print.css')) link.remove(); }));
  }
  // Two clicks, then two Enters: one print each time.
  for (const twice of ['click', 'enter'] as const) {
    await show({ a: { value: doc([text('p', ['Une fois'])]), ribbon: true } });
    const before = await prints();
    await ask();
    await counted();
    const send = dialog.getByRole('button', { name: 'Print', exact: true });
    if (twice === 'click') await send.dblclick();
    else { await send.focus(); await page.keyboard.press('Enter'); await page.keyboard.press('Enter'); }
    assert.equal(await answer(), true);
    await page.waitForTimeout(300);
    assert.equal(await prints() - before, 1, twice);
  }
  // Printed from Ctrl+P: the next key writes where the caret was.
  await show({ a: { value: doc([text('p', ['Alpha'])]), ribbon: true } });
  await focus('p', 5);
  await page.keyboard.press('Control+p');
  await counted();
  await dialog.getByRole('button', { name: 'Print', exact: true }).click();
  await printed();
  await page.waitForTimeout(300);
  await page.keyboard.type('Bravo');
  assert.deepEqual([await focused(), (await block('p')).paragraphs], ['a', ['AlphaBravo']]);
});

await check('ruler review: the ruler’s margins are the sheet’s at 80, 100 and 150 %, scrolled across, the interface and the page either way', async () => {
  for (const [locale, language] of [['en', 'fr'], ['ar', 'fr'], ['ar', 'ar'], ['en', 'ar']] as const) {
    await show({ a: { value: { ...report(), language }, ribbon: true, status: true, layout: 'fill', height: 640, locale, ruler: true } });
    await paged(6);
    for (const zoom of ['80', '100', '150']) {
      await page.locator('#a .ne-zoom input[type=range]').fill(zoom);
      await settled();
      for (const across of [0, 400]) {
        await page.locator('#a .ne-desk').evaluate((desk, x) => { desk.scrollLeft = getComputedStyle(desk).direction === 'rtl' ? -x : x; }, across);
        const [left, right, width] = await page.evaluate(() => {
          const sheet = document.querySelector<HTMLElement>('#a .ne-sheet')!;
          const box = sheet.getBoundingClientRect();
          const scale = box.width / sheet.offsetWidth;
          const style = getComputedStyle(sheet);
          const [start, end] = [...document.querySelectorAll('#a .ne-ruler .ne-ruler-margin')].map((margin) => margin.getBoundingClientRect()).sort((a, b) => a.left - b.left);
          const ruler = document.querySelector('#a .ne-ruler')!.getBoundingClientRect();
          return [start.right - (box.left + parseFloat(style.paddingLeft) * scale), end.left - (box.right - parseFloat(style.paddingRight) * scale), ruler.width - box.width];
        });
        const said = `${locale} interface, ${language} page, ${zoom} %, ${across} px across`;
        assert.ok(Math.abs(left) <= 1 && Math.abs(right) <= 1 && Math.abs(width) <= 1, `${said}: ${left.toFixed(1)}, ${right.toFixed(1)}, ${width.toFixed(1)} px`);
      }
    }
  }
});

await check('the vertical ruler: beside each sheet, its margins the sheet’s, at every zoom and scrolled; never over the words; still when the pages go across; only in page view; nothing changed', async () => {
  for (const locale of ['en', 'ar'] as const) {
    await show({ a: { value: report(), ribbon: true, status: true, layout: 'fill', height: 640, locale, ruler: true } });
    await paged(6);
    const ruler = page.locator('#a .ne-vruler');
    if (locale === 'en') assert.equal(await ruler.locator('.ne-vruler-pages').getAttribute('aria-label'), 'Vertical ruler: writing 247 mm high, margins of 25 mm and 25 mm');
    for (const zoom of ['80', '100', '150']) {
      await page.locator('#a .ne-zoom input[type=range]').fill(zoom);
      await settled();
      for (const down of [0, 1500]) {
        await page.locator('#a .ne-desk').evaluate((desk, y) => { desk.scrollTop = y; }, down);
        await page.waitForTimeout(50);
        const seen = await page.evaluate(() => {
          const edges = [...document.querySelectorAll('#a .ne-bands .ne-edge')].map((edge) => edge.getBoundingClientRect());
          const sheets = [...document.querySelectorAll('#a .ne-vruler-page')].map((sheet) => sheet.getBoundingClientRect());
          const first = document.querySelector('#a .ne-vruler-page .ne-ruler-margin')!.getBoundingClientRect();
          const words = document.querySelector('#a .ne-sheet > [data-block]')!.getBoundingClientRect();
          const column = document.querySelector('#a .ne-vruler')!.getBoundingClientRect();
          const desk = document.querySelector('#a .ne-desk')!.getBoundingClientRect();
          return {
            count: [edges.length, sheets.length],
            off: Math.max(...edges.map((edge, at) => Math.max(Math.abs(edge.top - sheets[at].top), Math.abs(edge.height - sheets[at].height)))),
            // The first sheet's top margin ends where its words begin.
            margin: first.bottom - words.top,
            // Its own column, at the interface's start.
            beside: getComputedStyle(document.querySelector('#a .najm-editor')!).direction === 'rtl' ? column.left - desk.right : desk.left - column.right,
          };
        });
        const said = `${locale}, ${zoom} %, ${down} px down`;
        assert.equal(seen.count[0], seen.count[1], said);
        assert.ok(seen.off <= 1, `${said}: ${seen.off} px off`);
        if (!down) assert.ok(Math.abs(seen.margin) <= 1, `${said}: margin ${seen.margin} px`);
        assert.ok(seen.beside >= -0.5 && seen.beside <= 1.5, `${said}: ${seen.beside} px beside the pages`);
      }
    }
    // Across: the pages go, the ruler stays.
    const x = () => ruler.evaluate((column) => column.getBoundingClientRect().left);
    const before = await x();
    await page.locator('#a .ne-desk').evaluate((desk) => { desk.scrollLeft = getComputedStyle(desk).direction === 'rtl' ? -300 : 300; });
    assert.equal(await x(), before);
  }
  // In an editor the page itself scrolls: level with the sheets all the same.
  await show({ a: { value: report(), ribbon: true, ruler: true } });
  await paged(6);
  await page.evaluate(() => window.scrollTo(0, 1800));
  await page.waitForTimeout(50);
  assert.ok(await page.evaluate(() => {
    const edges = [...document.querySelectorAll('#a .ne-bands .ne-edge')].map((edge) => edge.getBoundingClientRect().top);
    const sheets = [...document.querySelectorAll('#a .ne-vruler-page')].map((sheet) => sheet.getBoundingClientRect().top);
    return edges.length === sheets.length && edges.every((top, at) => Math.abs(top - sheets[at]) <= 1);
  }), 'the page scrolled');
  await page.evaluate(() => window.scrollTo(0, 0));
  // Page width keeps both rulers beside the sheet, none of it hidden.
  await show({ a: { value: report(), ribbon: true, status: true, layout: 'fill', height: 640, ruler: true } });
  await paged(6);
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  await tool('Page width').click();
  await settled();
  assert.equal(await page.locator('#a .ne-desk').evaluate((desk) => desk.scrollWidth <= desk.clientWidth), true);
  // Off, and in the writing view: gone, the document as it was.
  await focus('t1', 3);
  await tool('Ruler').click();
  assert.deepEqual([await page.locator('#a .ne-vruler').count(), await page.locator('#a .ne-ruler').count()], [0, 0]);
  await tool('Ruler').click();
  await tool('Writing').click();
  assert.equal(await page.locator('#a .ne-vruler').count(), 0);
  assert.deepEqual(await valueOf(), report());
  // Shown again with the caret in the words: it is where it was.
  await tool('Pages').click();
  await paged(6);
  await focus('t1', 3);
  await tool('Ruler').click();
  await page.keyboard.type('Z');
  assert.equal((await block('t1')).paragraphs.join('\n')[3], 'Z');
});

await check('margins dragged on the rulers: a dotted guide and the size while it moves, one step to undo on letting go, Escape gives it up, never past the page; by the sheet’s side in an Arabic page; the caret kept', async () => {
  const PX_MM = 96 / 25.4;
  const marginsOf = async () => (await valueOf()).page.margins;
  // The report's: 25 mm over and under, 20 mm at the sides.
  const first = report().page.margins!;
  assert.deepEqual(first, { top: 25, right: 20, bottom: 25, left: 20 });
  /** A grip dragged by `by` pixels across or down; `then` before letting go. */
  const drag = async (grip: ReturnType<typeof page.locator>, by: number, then?: () => Promise<void>) => {
    const box = (await grip.boundingBox())!;
    const across = (await grip.getAttribute('data-side'))!.match(/left|right/u);
    // Across, between the indent markers above and below, as in Word.
    const [x, y] = [box.x + box.width / 2, across ? box.y + 9 : box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(across ? x + by / 2 : x, across ? y : y + by / 2, { steps: 3 });
    await page.mouse.move(across ? x + by : x, across ? y : y + by, { steps: 3 });
    await then?.();
    await page.mouse.up();
    await settled();
  };
  await show({ a: { value: report(), ribbon: true, status: true, layout: 'fill', height: 640, ruler: true } });
  await paged(6);
  await focus('t1', 3);
  const left = page.locator('#a .ne-ruler .ne-margin-grip[data-side=left]');
  // 38 px right at 100 %: ten millimetres more, the size said on the way.
  await drag(left, 10 * PX_MM, async () => {
    assert.equal(await page.locator('#a .ne-guide').count(), 1);
    assert.equal(await page.locator('#a .ne-guide-said').innerText(), 'Left 3.0 cm');
  });
  assert.equal(await page.locator('#a .ne-guide').count(), 0);
  assert.deepEqual(await marginsOf(), { ...first, left: 30 });
  // The caret is where it was.
  await page.keyboard.type('Z');
  assert.equal((await block('t1')).paragraphs.join('\n')[3], 'Z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await marginsOf(), first, 'one step undoes it');
  // Escape gives it up.
  await drag(left, 20 * PX_MM, async () => { await page.keyboard.press('Escape'); });
  assert.deepEqual(await marginsOf(), first);
  // Never past a centimetre left to write in, nor under nothing.
  await drag(left, 400 * PX_MM);
  assert.equal((await marginsOf())!.left, 210 - 20 - 10);
  await page.keyboard.press('Control+z');
  await drag(left, -100 * PX_MM);
  assert.equal((await marginsOf())!.left, 0);
  await page.keyboard.press('Control+z');
  // At 150 %, the bottom of the second sheet on the vertical ruler: up by ten millimetres.
  await page.locator('#a .ne-zoom input[type=range]').fill('150');
  await settled();
  // Its foot brought into sight: the ruler follows the pages there.
  await page.locator('#a .ne-desk').evaluate((desk) => {
    const second = desk.querySelectorAll('.ne-bands .ne-edge')[1].getBoundingClientRect();
    desk.scrollTop += second.bottom - desk.getBoundingClientRect().bottom + 150;
  });
  await page.waitForTimeout(50);
  await drag(page.locator('#a .ne-vruler-page').nth(1).locator('.ne-margin-grip[data-side=bottom]'), -10 * PX_MM * 1.5);
  assert.deepEqual(await marginsOf(), { ...first, bottom: 35 });
  // An Arabic page: the grip at the sheet's right is its right margin, whichever way it is read.
  await show({ a: { value: { ...report(), language: 'ar' }, ribbon: true, layout: 'fill', height: 640, ruler: true } });
  await paged(6);
  await drag(page.locator('#a .ne-ruler .ne-margin-grip[data-side=right]'), -10 * PX_MM);
  assert.deepEqual(await marginsOf(), { ...first, right: 30 });
  // Read only: nothing to drag.
  await show({ a: { value: report(), readOnly: true, ruler: true, view: 'pages' } });
  assert.equal(await page.locator('#a .ne-margin-grip').count(), 0);
});

await check('indent markers on the ruler: the first line, hanging, both and the end of the paragraph at the caret, each one step to undo, the guide naming it; Escape gives it up; an Arabic paragraph from its right; none in a table or read only', async () => {
  const PX_MM = 96 / 25.4;
  /** Millimetres said as an indent is: in points, to the twentieth. */
  const pt = (mm: number) => Math.round((mm * 72) / 25.4 * 20) / 20;
  const indentsOf = async (index = 1) => {
    const { indent, indentStart, indentEnd, firstLine } = ((await block('t1')).layout ?? []).find((each) => each.index === index) ?? {};
    return { indent, indentStart, indentEnd, firstLine };
  };
  const none = { indent: undefined, indentStart: undefined, indentEnd: undefined, firstLine: undefined };
  const marker = (which: string) => page.locator(`#a .ne-ruler .ne-indent[data-marker=${which}]`);
  /** A marker dragged by `by` pixels across; `then` before letting go. */
  const drag = async (which: string, by: number, then?: () => Promise<void>) => {
    const box = (await marker(which).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + by / 2, y, { steps: 3 });
    await page.mouse.move(x + by, y, { steps: 3 });
    await then?.();
    await page.mouse.up();
    await settled();
  };
  const at = async (which: string) => { const box = (await marker(which).boundingBox())!; return box.x + box.width / 2; };
  await show({ a: { value: report(), ribbon: true, status: true, layout: 'fill', height: 640, ruler: true } });
  await paged(6);
  // The caret in « P1 », the second paragraph.
  const p1 = 'Compte rendu\n'.length + 3;
  await focus('t1', p1);
  assert.equal(await page.locator('#a .ne-ruler .ne-indent').count(), 4);
  assert.deepEqual(await indentsOf(), none);
  // Every marker at the left margin's edge, 20 mm in, the end at the right one's.
  const sheet = await page.locator('#a .ne-ruler').boundingBox();
  for (const which of ['first', 'hanging', 'both']) assert.ok(Math.abs(await at(which) - sheet!.x - 20 * PX_MM) < 1, which);
  assert.ok(Math.abs(await at('end') - sheet!.x - (210 - 20) * PX_MM) < 1, 'end');
  // The first line ten millimetres in, said on the way.
  await drag('first', 10 * PX_MM, async () => {
    assert.equal(await page.locator('#a .ne-guide').count(), 1);
    assert.equal(await page.locator('#a .ne-guide-said').innerText(), 'First line indent 1.0 cm');
  });
  assert.equal(await page.locator('#a .ne-guide').count(), 0);
  assert.deepEqual(await indentsOf(), { ...none, firstLine: pt(10) });
  // Drawn so: the first line's words begin ten millimetres in.
  const indentDrawn = () => page.locator('#a [data-block=t1] [data-paragraph]').nth(1).evaluate((item) => parseFloat(getComputedStyle(item).textIndent));
  assert.ok(Math.abs(await indentDrawn() - 10 * PX_MM) < 0.5);
  // The caret is where it was.
  await page.keyboard.type('Z');
  assert.equal((await block('t1')).paragraphs[1][3], 'Z');
  await page.keyboard.press('Control+z');
  // The hanging marker: the other lines ten millimetres further in, the first line staying where it is.
  await drag('hanging', 20 * PX_MM);
  assert.deepEqual(await indentsOf(), { ...none, indentStart: pt(20), firstLine: pt(10) - pt(20) });
  // The square: both, five millimetres back.
  await drag('both', -5 * PX_MM);
  assert.deepEqual(await indentsOf(), { ...none, indentStart: pt(15), firstLine: pt(10) - pt(20) });
  // The end, twenty millimetres in from the right.
  await drag('end', -20 * PX_MM);
  assert.deepEqual(await indentsOf(), { ...none, indentStart: pt(15), firstLine: pt(10) - pt(20), indentEnd: pt(20) });
  // Escape gives it up.
  await drag('both', 30 * PX_MM, async () => { await page.keyboard.press('Escape'); });
  assert.equal((await indentsOf()).indentStart, pt(15));
  // Each was one step: four undone, none is left; the title above was never touched.
  for (let step = 0; step < 4; step += 1) await page.keyboard.press('Control+z');
  await settled();
  assert.deepEqual(await indentsOf(), none);
  assert.deepEqual(await indentsOf(0), none);
  // Several paragraphs selected: the marker moves what it moves on each.
  const [title, first] = (await block('t1')).paragraphs;
  await focus('t1', p1, title.length + 1 + first.length + 1 + 2);
  await drag('both', 10 * PX_MM);
  assert.equal((await indentsOf(1)).indentStart, pt(10), 'the first selected');
  assert.equal((await indentsOf(2)).indentStart, pt(10), 'the second selected');
  // An Arabic paragraph: its start is at the right; the square dragged left goes further in.
  const arabic = report();
  const t1 = arabic.blocks[0] as TextBlock;
  t1.layout = [...(t1.layout ?? []), { index: 1, direction: 'rtl' as const }].sort((one, other) => one.index - other.index);
  await show({ a: { value: arabic, ribbon: true, layout: 'fill', height: 640, ruler: true } });
  await paged(6);
  await focus('t1', p1);
  const right = (await page.locator('#a .ne-ruler').boundingBox())!;
  assert.ok(Math.abs(await at('both') - right.x - (210 - 20) * PX_MM) < 1, 'from the right');
  await drag('both', -10 * PX_MM, async () => {
    assert.equal(await page.locator('#a .ne-guide-said').innerText(), 'Right indent 1.0 cm');
  });
  assert.equal((await indentsOf()).indentStart, pt(10), 'arabic');
  // In a table's cell, none; read only, none.
  await select({ blockId: 'g1', cell: { row: 1, column: 0 }, start: 0, end: 0 });
  assert.equal(await page.locator('#a .ne-indent').count(), 0);
  await show({ a: { value: report(), readOnly: true, ruler: true, view: 'pages' } });
  assert.equal(await page.locator('#a .ne-indent').count(), 0);
});

await check('tab stops on the ruler: the kind chosen where the rulers meet; a press places one, dragged it moves, off the ruler it goes, each one step to undo; Escape gives it up; on every paragraph selected, each keeping its others; an Arabic line’s from its right; at 150 %; none in a table or read only', async () => {
  const PX_MM = 96 / 25.4;
  const pt = (mm: number) => Math.round((mm * 72) / 25.4 * 20) / 20;
  const words = () => doc([
    text('t', ['Nom\tPrénom', 'Total\t12,50', 'Fin'], { layout: [{ index: 1, tabs: [{ at: pt(100), kind: 'end', leader: 'dot' }] }] }),
    { id: 'g', kind: 'table', rows: [['a\tb', 'c']], align: ['left', 'left'], header: false },
  ]);
  const tabsOf = async (index = 0) => (await block('t')).layout?.find((each) => each.index === index)?.tabs;
  const ruler = page.locator('#a .ne-ruler');
  const stops = page.locator('#a .ne-ruler .ne-stop');
  const selector = page.locator('#a .ne-tab-selector');
  const said = () => page.locator('#a .ne-guide-said').innerText();
  let zoom = 1;
  /** The screen's place of `mm` across the sheet, in the ruler's free part. */
  const place = async (mm: number) => { const box = (await ruler.boundingBox())!; return { x: box.x + mm * PX_MM * zoom, y: box.y + 8 }; };
  const press = async (mm: number, then?: () => Promise<void>) => { const { x, y } = await place(mm); await page.mouse.move(x, y); await page.mouse.down(); await then?.(); await page.mouse.up(); await settled(); };
  const drag = async (which: number, by: number, down = 0, then?: () => Promise<void>) => {
    const box = (await stops.nth(which).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + (by * PX_MM * zoom) / 2, y, { steps: 3 });
    await page.mouse.move(x + by * PX_MM * zoom, y + down, { steps: 3 });
    await then?.();
    await page.mouse.up();
    await settled();
  };
  await show({ a: { value: words(), ribbon: true, status: true, layout: 'fill', height: 640, ruler: true } });
  await focus('t', 2);
  // Level with the ruler, in the vertical one's column.
  const [corner, across, down] = [(await selector.boundingBox())!, (await ruler.boundingBox())!, (await page.locator('#a .ne-vruler').boundingBox())!];
  assert.ok(Math.abs(corner.y - across.y) < 1 && Math.abs(corner.height - across.height) < 1, `level: ${corner.y} ${across.y}`);
  assert.ok(corner.x >= down.x - 0.5 && corner.x + corner.width <= down.x + down.width + 0.5, 'in the column');
  // A left one, 50 mm from the margin at 25 mm: said while it is held, then there; the words after the tab at it.
  await press(75, async () => assert.equal(await said(), 'Left tab 5.0 cm'));
  assert.deepEqual(await tabsOf(), [{ at: pt(50), kind: 'start' }]);
  assert.equal(await page.locator('#a .ne-guide').count(), 0);
  const drawnAt = await page.evaluate(() => {
    const paragraph = document.querySelector('#a [data-block="t"] [data-paragraph]')!;
    return paragraph.querySelector('.ne-tab')!.getBoundingClientRect().right - paragraph.getBoundingClientRect().left;
  });
  assert.ok(Math.abs(drawnAt - 50 * PX_MM) < 1, `drawn at ${drawnAt}`);
  // The caret is where it was.
  await page.keyboard.type('Z');
  assert.equal((await block('t')).paragraphs[0], 'NoZm\tPrénom');
  await page.keyboard.press('Control+z');
  // Moved twenty millimetres; undone and done again, one step each.
  await drag(0, 20, 0, async () => assert.equal(await said(), 'Left tab 7.0 cm'));
  assert.deepEqual(await tabsOf(), [{ at: pt(70), kind: 'start' }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await tabsOf(), [{ at: pt(50), kind: 'start' }]);
  await page.keyboard.press('Control+y');
  assert.deepEqual(await tabsOf(), [{ at: pt(70), kind: 'start' }]);
  // A press alone, and Escape on the way, change nothing.
  await drag(0, 0);
  await drag(0, 30, 0, async () => { await page.keyboard.press('Escape'); });
  assert.deepEqual(await tabsOf(), [{ at: pt(70), kind: 'start' }]);
  // Off the ruler: said, gone, and back with one undo.
  await drag(0, 0, 60, async () => { assert.equal(await said(), 'Remove the tab'); assert.equal(await stops.count(), 0); });
  assert.equal(await tabsOf(), undefined);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await tabsOf(), [{ at: pt(70), kind: 'start' }]);
  // Each kind in Word's order, the caret kept; one of each placed.
  assert.equal(await selector.getAttribute('aria-label'), 'Tab type, Left tab');
  for (const [index, [kind, name]] of ([['center', 'Center tab'], ['end', 'Right tab'], ['decimal', 'Decimal tab'], ['bar', 'Bar tab']] as const).entries()) {
    await selector.click();
    assert.equal(await selector.getAttribute('aria-label'), `Tab type, ${name}`);
    await press(25 + 85 + index * 15);
    assert.deepEqual((await tabsOf())!.at(-1), { at: pt(85 + index * 15), kind });
  }
  assert.equal(await stops.count(), 5);
  assert.equal(await focused(), 'a');
  await selector.click();
  assert.equal(await selector.getAttribute('aria-label'), 'Tab type, Left tab');
  // The margins take none, and two quick presses open no dialog of the page's.
  await press(10);
  await press(200);
  assert.equal(await stops.count(), 5);
  await page.mouse.dblclick((await place(60)).x, (await place(60)).y);
  assert.equal(await page.locator('[role=dialog], dialog[open]').count(), 0);
  // Two paragraphs: a stop only one has is faint; one placed is on both, moved it keeps its dots, each keeps its others.
  await show({ a: { value: words(), ribbon: true, status: true, layout: 'fill', height: 640, ruler: true } });
  await focus('t', 0, 'Nom\tPrénom\nTo'.length);
  assert.equal(await page.locator('#a .ne-stop[data-partly]').count(), 1);
  await press(25 + 40);
  assert.deepEqual([await tabsOf(0), await tabsOf(1), await tabsOf(2)], [[{ at: pt(40), kind: 'start' }], [{ at: pt(40), kind: 'start' }, { at: pt(100), kind: 'end', leader: 'dot' }], undefined]);
  await drag(1, 10);
  assert.deepEqual([await tabsOf(0), await tabsOf(1)], Array(2).fill([{ at: pt(40), kind: 'start' }, { at: pt(110), kind: 'end', leader: 'dot' }]));
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, words().blocks, 'two steps undo both');
  // At 150 %, the same millimetres.
  await page.locator('#a .ne-zoom input[type=range]').fill('150');
  await settled();
  zoom = 1.5;
  await focus('t', 2);
  await page.locator('#a .ne-desk').evaluate((desk) => { desk.scrollLeft = 0; });
  await press(25 + 60);
  assert.deepEqual(await tabsOf(), [{ at: pt(60), kind: 'start' }]);
  zoom = 1;
  // An Arabic page: counted from the right, the usual stop is Word's right one; dragged left, further in.
  await show({ a: { value: doc([text('t', ['الاسم\tاللقب'])], { language: 'ar' }), ribbon: true, layout: 'fill', height: 640, ruler: true } });
  await focus('t', 2);
  assert.equal(await selector.getAttribute('aria-label'), 'Tab type, Right tab');
  await press(210 - 25 - 30, async () => assert.equal(await said(), 'Right tab 3.0 cm'));
  assert.deepEqual(await tabsOf(), [{ at: pt(30), kind: 'start' }]);
  await drag(0, -15);
  assert.deepEqual(await tabsOf(), [{ at: pt(45), kind: 'start' }]);
  // A French document can contain Arabic paragraphs. The scale and the
  // dragged marker count from the same side when the caret changes lines.
  await show({ a: { value: doc([text('t', ['الاسم', 'Nom'])]), ribbon: true, layout: 'fill', height: 640, ruler: true } });
  await focus('t', 1);
  const tick = async (mm: number) => ruler.evaluate((element, mm) => {
    const x = element.getBoundingClientRect().left + mm * 96 / 25.4;
    return Array.from(element.querySelectorAll('.ne-cm')).find((node) => Math.abs(node.getBoundingClientRect().left - x) < 1)?.textContent;
  }, mm);
  assert.equal(await tick(75), '11');
  await press(75);
  assert.deepEqual(await tabsOf(), [{ at: pt(110), kind: 'start' }]);
  await focus('t', 7);
  assert.equal(await tick(75), '5');
  // In a table's cell and read only, nothing to place.
  await show({ a: { value: words(), ribbon: true, layout: 'fill', height: 640, ruler: true } });
  await select({ blockId: 'g', cell: { row: 0, column: 0 }, start: 0, end: 0 });
  await press(75);
  assert.equal(await stops.count(), 0);
  assert.deepEqual((await valueOf()).blocks, words().blocks);
  await show({ a: { value: words(), readOnly: true, ruler: true, view: 'pages' } });
  assert.deepEqual([await stops.count(), await selector.count()], [0, 0]);
});

await check('Tab in a text types a tab, one step to undo, up to the paragraph’s stop; over several paragraphs it moves them in, their words kept; Shift+Tab leaves the text; in a table, the next cell', async () => {
  await show({ a: { value: doc([text('t', ['Nom', 'Date', 'Fin'], { layout: [{ index: 0, tabs: [{ at: 144, kind: 'start' }] }] }), { id: 'g', kind: 'table', rows: [['a', 'b']], align: ['left', 'left'], header: false }]) } });
  await focus('t', 3);
  await page.keyboard.press('Tab');
  await page.keyboard.type('Prénom');
  assert.equal((await block('t')).paragraphs[0], 'Nom\tPrénom');
  const across = await field('t').evaluate((item) => item.querySelector('.ne-tab')!.getBoundingClientRect().right - item.getBoundingClientRect().left);
  assert.ok(Math.abs(across - 192) < 1, `${across} for 192`);
  await page.keyboard.press('Control+z');
  assert.equal((await block('t')).paragraphs[0], 'Nom');
  // One word selected goes, as with any key; paragraphs do not.
  await focus('t', 0, 3);
  await page.keyboard.press('Tab');
  assert.equal((await block('t')).paragraphs[0], '\t');
  await page.keyboard.press('Control+z');
  await focus('t', 0, 6);
  await page.keyboard.press('Tab');
  assert.deepEqual((await block('t')).paragraphs, ['Nom', 'Date', 'Fin']);
  assert.deepEqual((await block('t')).layout?.map(({ index, indent }) => [index, indent]), [[0, 1], [1, 1]]);
  const before = await valueOf();
  await page.keyboard.press('Shift+Tab');
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-block="t"]'))), false);
  assert.deepEqual(await valueOf(), before);
  await select({ blockId: 'g', cell: { row: 0, column: 0 }, start: 0, end: 0 });
  await page.keyboard.press('Tab');
  await settled();
  assert.deepEqual((await at())!.slice(0, 2), ['g', '0:1']);
});

await check('Tab indents a selection across text blocks without losing either end', async () => {
  const before = doc([text('first', ['One']), text('last', ['Two'])]);
  await show({ a: { value: before } });
  await select(range(['first', 0], ['last', 3]));
  await page.keyboard.press('Tab');
  assert.deepEqual((await valueOf()).blocks.map((part) => (part as TextBlock).layout), [[{ index: 0, indent: 1 }], [{ index: 0, indent: 1 }]]);
  assert.deepEqual(await at(), ['first', 0, 'last', 3]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, before.blocks);
});

await check('W4 review: one page fits under the ruler; every result of a search can be reached, the count is of them all', async () => {
  await show({ a: { value: report(), ribbon: true, status: true, layout: 'fill', height: 640 } });
  await paged(6);
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  const below = () => page.evaluate(() => document.querySelector('#a .ne-bands .ne-edge')!.getBoundingClientRect().bottom - document.querySelector('#a .ne-desk')!.getBoundingClientRect().bottom);
  await tool('One page').click();
  await tool('Ruler').click();
  await settled();
  assert.ok(await below() <= 1, `the ruler on: ${await below()} px below`);
  await tool('Ruler').click();
  await settled();
  assert.ok(await below() <= 1, `the ruler off: ${await below()} px below`);
  // 83 found: all counted, 50 drawn, the rest when asked, the last reached.
  await show({ a: { value: doc([text('q', Array.from({ length: 83 }, (_, at) => `Question ${at + 1}`))]), ribbon: true } });
  await focus('q', 0);
  await ribbon().getByRole('tab', { name: 'View', exact: true }).click();
  await tool('Navigation').click();
  const pane = page.locator('#a .ne-outline');
  await pane.getByRole('searchbox').fill('Question');
  const results = pane.locator('section[aria-label=Results]');
  assert.deepEqual([await results.locator('h3 span').innerText(), await results.locator('li').count()], ['83', 50]);
  await results.getByRole('button', { name: 'Show 33 more' }).click();
  assert.deepEqual([await results.locator('li').count(), await results.getByRole('button', { name: /more/u }).count()], [83, 0]);
  await results.locator('li button').last().click();
  const last = (await stateOf()).selection as { blockId: string; start: number; end: number };
  const words = (await block('q')).paragraphs.join('\n');
  assert.equal(words.slice(last.start, last.end + 3), 'Question 83');
});

await check('line spacing said exactly: Word’s lines from the menu, any height from the dialog, one step each; an older step kept; cells; the pages counted at that height; pasted as said', async () => {
  const many = Array.from({ length: 40 }, (_, at) => `Ligne ${at + 1} d’un devoir assez longue pour être une ligne.`);
  await show({ a: { value: doc([text('p', many, { layout: [{ index: 0, spacing: 'airy' }] }), { id: 'g', kind: 'table', header: false, align: ['left', 'left'], rows: [['a', 'b']] }]), ribbon: true } });
  const spacing = () => ribbon().locator('.ne-panel select[aria-label="Line spacing"]');
  const layoutOfP = async () => (await block('p')).layout;
  const height = () => field('p').locator('[data-paragraph]').first().evaluate((line) => [parseFloat(getComputedStyle(line).lineHeight) / parseFloat(getComputedStyle(line).fontSize)].map((share) => Math.round(share * 1000) / 1000)[0]);
  // An older step: shown and drawn as before.
  await focus('p', 3);
  assert.deepEqual([await spacing().inputValue(), await height()], ['airy', 2]);
  assert.deepEqual(await spacing().locator('option').allInnerTexts(), ['Automatic', 'Narrow', 'Normal', 'Wide', '1.0', '1.15', '1.5', '2.0', 'Line spacing options…']);
  await spacing().selectOption('lines:1.5');
  assert.deepEqual([(await layoutOfP())?.[0], await height()], [{ index: 0, lineSpacing: { lines: 1.5 } }, 1.725]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await layoutOfP())?.[0], { index: 0, spacing: 'airy' });
  // The dialog: a wrong height said and refused, then the room around and an exact height, one step.
  await spacing().selectOption('more');
  const dialog = page.locator('#a dialog[open]');
  assert.equal(await dialog.locator('p').first().innerText(), 'Paragraph');
  await dialog.locator('select[name=way]').selectOption('pt');
  assert.equal(await dialog.locator('input[name=at]').inputValue(), '14');
  await dialog.locator('input[name=at]').fill('500');
  assert.deepEqual([await dialog.getByRole('button', { name: 'Apply' }).isDisabled(), await dialog.getByRole('alert').innerText()], [true, 'From 1 to 400']);
  await dialog.locator('input[name=at]').fill('18,5');
  await dialog.locator('input[name=before]').fill('6');
  await dialog.locator('input[name=after]').fill('3');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  assert.deepEqual([await dialog.count(), await focused(), (await layoutOfP())?.[0]], [0, 'a', { index: 0, before: 6, after: 3, lineSpacing: { pt: 18.5 } }]);
  assert.deepEqual([await spacing().inputValue(), await spacing().locator('option:checked').innerText()], ['pt:18.5', 'Exactly 18.5 pt']);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await layoutOfP())?.[0], { index: 0, spacing: 'airy' });
  // Escape: nothing changed.
  await spacing().selectOption('more');
  await page.keyboard.press('Escape');
  assert.deepEqual([await dialog.count(), (await layoutOfP())?.[0]], [0, { index: 0, spacing: 'airy' }]);
  // Cells.
  const cell = (place: string) => page.locator(`#a .ne-sheet [data-block=g] [data-cell="${place}"]`).boundingBox().then((box) => ({ x: box!.x + 5, y: box!.y + 5 }));
  await field('g').scrollIntoViewIfNeeded();
  await drag(await cell('0:0'), await cell('0:1'));
  assert.deepEqual(await at(), ['g', 0, 0, 1, 2]);
  await ribbon().getByRole('tab', { name: 'Home', exact: true }).click();
  await spacing().selectOption('lines:2');
  assert.deepEqual((await block<TableBlock>('g')).formats, [{ row: 0, column: 0, layout: [{ index: 0, lineSpacing: { lines: 2 } }] }, { row: 0, column: 1, layout: [{ index: 0, lineSpacing: { lines: 2 } }] }]);
  await page.keyboard.press('Escape');
  // The pages are counted at the height drawn.
  await show({ a: { value: doc([text('p', many)]) } });
  await page.waitForFunction(() => document.querySelectorAll('#a .ne-bands .ne-edge').length > 0);
  await settled();
  const fewer = (await layoutOf()).pages.length;
  await show({ a: { value: doc([text('p', many, { layout: many.map((_, index) => ({ index, lineSpacing: { pt: 40 } })) })]) } });
  await page.waitForFunction(() => document.querySelectorAll('#a .ne-bands .ne-edge').length > 1);
  const more = (await layoutOf()).pages.length;
  assert.ok(more > fewer, `${fewer} then ${more} pages`);
  // Pasted: as said, a step where it is one.
  await show({ a: { value: doc([text('p', ['x'])]) } });
  await focus('p', 1);
  // The first joins the paragraph it is pasted in, which keeps its own.
  await paste({ 'text/html': '<p>Un</p><p style="line-height:1.725">Deux</p><p style="line-height:18pt">Trois</p><p style="line-height:2">Quatre</p>', 'text/plain': 'Un\nDeux\nTrois\nQuatre' });
  assert.deepEqual((await layoutOfP())?.map(({ index, lineSpacing, spacing: step }) => [index, lineSpacing ?? step]), [[1, { lines: 1.5 }], [2, { pt: 18 }], [3, 'airy']]);
});

await check('a picture over the words takes no room, is pressed where it is seen and lets the words be written under it, on the sheet, the pages and with a finger', async () => {
  const drawn = drawShapes([{ x: 0, y: 0, width: 300, height: 150, angle: 0, mirrored: false, outline: { from: [0, 150], to: [300, 0], head: null, tail: null }, fill: null, opacity: 1, stroke: { color: 'c00000', weight: 2 } }]);
  const line: ImageBlock = { id: 'line', kind: 'image', src: `data:image/png;base64,${Buffer.from(drawn.bytes).toString('base64')}`, width: 50, ratio: 2, align: 'left', inset: { left: 20, top: 5 }, over: 'front' };
  const words = [text('a', ['Avant']), text('b', ['Tracez la ligne ici', '', '', '', '(d) la réponse'])];
  const boxes = async () => (await settled(), page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('#a .ne-sheet > [data-block]'), (item) => {
    const { left, top, width, height } = (item.querySelector('.ne-frame') ?? item).getBoundingClientRect();
    return [(item as HTMLElement).dataset.block, { left, top, width, height }];
  }))) as Promise<Record<string, { left: number; top: number; width: number; height: number }>>);
  await show({ a: { value: doc(words), ribbon: true } });
  const plain = await boxes();
  await show({ a: { value: doc([words[0], line, words[1]]), ribbon: true } });
  const seen = await boxes();
  assert.deepEqual([seen.a, seen.b], [plain.a, plain.b], 'the words have not moved');
  const near = (one: number, other: number, by = 1) => assert.ok(Math.abs(one - other) < by, `${one} is not ${other}`);
  near(seen.line.top - seen.b.top, (5 * 96) / 25.4, 1.5);
  near(seen.line.left - seen.b.left, seen.b.width / 5);
  // Where nothing of it is seen the words are written; on the line, it is taken.
  const place = { x: seen.line.left + 20, y: seen.line.top + 15 };
  await page.mouse.click(place.x, place.y);
  await page.keyboard.type('Ici');
  assert.ok((await block('b')).paragraphs.join('').includes('Ici'), JSON.stringify((await block('b')).paragraphs));
  await page.mouse.click(seen.line.left + seen.line.width / 2, seen.line.top + seen.line.height / 2);
  const tool = ribbon().getByRole('button', { name: 'Over the text', exact: true });
  assert.equal(await tool.getAttribute('aria-pressed'), 'true');
  // It is carried over the words before its own, and they stay where they are.
  const middle = { x: seen.line.left + seen.line.width / 2, y: seen.line.top + seen.line.height / 2 };
  await carry(middle, { x: middle.x + 40, y: middle.y + 30 });
  const moved = await boxes();
  near(moved.line.left - seen.line.left, 40, 3);
  near(moved.line.top - seen.line.top, 30, 4);
  near(moved.b.top, seen.b.top);
  assert.equal((await block<ImageBlock>('line')).over, 'front');
  // Pages and paper show it where the sheet does.
  const value = await valueOf();
  await showPages(value);
  await previewed(1);
  const there = await page.evaluate(() => { const [frame, words] = ['.ne-page .ne-frame', '.ne-page [data-block=b]'].map((name) => document.querySelector(name)!.getBoundingClientRect()); return [frame.left - words.left, frame.top - words.top, frame.width].map((part) => part / words.width); });
  [moved.line.left - moved.b.left, moved.line.top - moved.b.top, moved.line.width].forEach((part, index) => near(there[index] * moved.b.width, part, 2));
  // On its own again, it has its room.
  await show({ a: { value, ribbon: true } });
  await page.mouse.click(moved.line.left + moved.line.width / 2, moved.line.top + moved.line.height / 2);
  await tool.click();
  assert.equal((await block<ImageBlock>('line')).over, undefined);
  assert.ok((await boxes()).b.top - moved.b.top > 100);
  await page.keyboard.press('Control+z');
  assert.equal((await block<ImageBlock>('line')).over, 'front');
  // An upright line of Word's has clear room beside it: its grips are at its ends, and pulled it grows by as much.
  const upright = drawShapes([{ x: 0, y: 0, width: 0, height: 200, angle: 0, mirrored: false, outline: { from: [0, 0], to: [0, 200], head: null, tail: null }, fill: null, opacity: 1, stroke: { color: '000000', weight: 2 } }], { narrow: 30 });
  await show({ a: { value: doc([words[0], { ...line, src: `data:image/png;base64,${Buffer.from(upright.bytes).toString('base64')}`, width: 5, ratio: upright.width / upright.height }, words[1]]), ribbon: true } });
  const tall = (await boxes()).line;
  await page.mouse.click(tall.left + tall.width / 2, tall.top + tall.height / 2);
  const ends = async () => (await page.locator('#a .ne-shape-box > :not([hidden])').evaluateAll((grips) => grips.map((grip) => { const box = grip.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; }))).sort((one, other) => one[1] - other[1]);
  const [high, low] = [(await ends())[0], (await ends()).at(-1)!];
  near(low[1] - high[1], tall.height, 14);
  await carry({ x: low[0], y: low[1] }, { x: low[0], y: low[1] + 60 });
  near((await boxes()).line.height, tall.height + 60, 14);
  // Behind the words, they are written over it.
  await show({ a: { value: doc([words[0], { ...line, over: 'behind' }, words[1]]), ribbon: true } });
  const behind = await boxes();
  assert.equal(await page.evaluate(([x, y]) => Boolean(document.elementFromPoint(x, y)?.closest('[data-block=b]')), [behind.line.left + behind.line.width / 2, behind.line.top + behind.line.height / 2]), true);
  // A finger beside the line writes; on it, takes it.
  await show({ a: { value: doc([words[0], line, words[1]]), touch: true } as never });
  const again = await boxes();
  const tap = async (x: number, y: number) => { await ime.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await ime.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await settled(); await page.waitForTimeout(80); };
  await tap(again.line.left + 20, again.line.top + 15);
  assert.equal(await page.evaluate(() => Boolean(document.activeElement?.closest('[data-block=b]'))), true, 'the finger writes');
  await tap(again.line.left + again.line.width / 2, again.line.top + again.line.height / 2 + 3);
  assert.equal(await page.evaluate(() => (window.page.places.a.editor.getState().selection as { anchor?: { blockId: string } }).anchor?.blockId), 'line', 'the finger takes it');
});

await check('a picture at the foot of its page stands there on the sheet, on the pages and in print, what follows with it, the next page where it was', async () => {
  const lines = (count: number, name: string) => Array.from({ length: count }, (_, index) => `${name} ${index + 1}`);
  const picture = { id: 'low', kind: 'image' as const, src: SQUARE, width: 30, ratio: 2, align: 'right' as const, foot: true as const, border: { width: 3, color: '000000', shadow: true as const } };
  const value = doc([text('a', lines(10, 'Ligne')), picture, text('b', ['Dessous']), text('c', lines(5, 'Suite'), { layout: [{ index: 0, pageBreak: true }] })]);
  const plain = { ...value, blocks: value.blocks.map((block) => (block.kind === 'image' ? { ...block, foot: undefined } : block)) };
  await show({ a: { value: JSON.parse(JSON.stringify(plain)), ribbon: true } });
  await paged(2);
  const tops = async () => (await settled(), page.evaluate(() => Object.fromEntries(Array.from(document.querySelectorAll('#a .ne-sheet > [data-block]'), (item) => [(item as HTMLElement).dataset.block, (item.querySelector('.ne-frame, [data-paragraph]') ?? item).getBoundingClientRect().top]))));
  const before = await tops();
  await show({ a: { value, ribbon: true } });
  await paged(2);
  const after = await tops();
  assert.ok(after.low - before.low > 100, `${before.low} then ${after.low}`);
  // What follows it goes with it; the next page has not moved.
  assert.ok(Math.abs((after.b - after.low) - (before.b - before.low)) < 1.5, JSON.stringify([before, after]));
  assert.ok(Math.abs(after.c - before.c) < 1.5, JSON.stringify([before, after]));
  // On the page as printed, it ends at the last of the writing's height, inside its page.
  await showPages(value);
  await previewed(2);
  const measured = await page.evaluate(() => {
    const sheet = document.querySelector('.ne-page[data-page="1"]')!;
    const box = sheet.getBoundingClientRect();
    const foot = parseFloat(getComputedStyle(sheet).paddingBottom);
    const last = sheet.querySelector('[data-block=b]')!.getBoundingClientRect();
    const frame = getComputedStyle(sheet.querySelector('.ne-frame')!);
    return { left: box.bottom - foot - last.bottom, tall: box.height, ratio: 297 * 96 / 25.4, line: frame.outlineWidth, shadow: frame.boxShadow };
  });
  assert.ok(measured.left >= 0 && measured.left < 20, JSON.stringify(measured));
  assert.ok(Math.abs(measured.tall - measured.ratio) < 1, JSON.stringify(measured));
  assert.equal(measured.line, '4px');
  // All of the line is seen, the half over the picture too: read from what is drawn, 3 pt high over its top edge.
  const top = await page.locator('.ne-page .ne-frame').evaluate((frame) => { const box = frame.getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y }; });
  const strip = await page.screenshot({ clip: { x: Math.round(top.x), y: Math.round(top.y) - 6, width: 1, height: 12 } });
  const dark = await page.evaluate(async (data) => {
    const image = new Image(); image.src = `data:image/png;base64,${data}`; await image.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 12 }); const draw = canvas.getContext('2d', { willReadFrequently: true })!; draw.drawImage(image, 0, 0);
    return Array.from({ length: 12 }, (_, y) => draw.getImageData(0, y, 1, 1).data.slice(0, 3).every((part) => part < 90)).filter(Boolean).length;
  }, strip.toString('base64'));
  assert.ok(dark >= 3 && dark <= 5, `${dark} px of the line are seen`);
  assert.notEqual(measured.shadow, 'none');
  // Its tools say it, and take it back up in one step.
  await show({ a: { value, ribbon: true } });
  await paged(2);
  await page.locator('#a .ne-sheet [data-block=low] img').click();
  const tool = ribbon().getByRole('button', { name: 'At the foot of the page', exact: true });
  assert.equal(await tool.getAttribute('aria-pressed'), 'true');
  await tool.click();
  assert.equal((await block<ImageBlock>('low')).foot, undefined);
  assert.ok(Math.abs((await tops()).c - (await tops()).b) > 100);
  await ribbon().getByRole('button', { name: 'Frame around the picture', exact: true }).click();
  assert.equal((await block<ImageBlock>('low')).border, undefined);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await block('low'), picture);
});

await check('a table with a look has its own lines, margins and heights, on the sheet and on its pages; another is as before', async () => {
  const grid = { kind: 'table' as const, align: ['left' as const, 'left' as const], rows: [['Titre', 'Deux'], ['Un\nmot', 'x']], header: true };
  const looked = {
    ...grid, id: 'g', look: { outside: { width: 3, color: 'ff0000' }, inside: { width: 1.5, color: '0000ff' }, padding: { top: 1, end: 2, bottom: 3, start: 4 }, vertical: 'middle' as const },
    cellLooks: [{ row: 1, column: 0, lines: { end: null } }, { row: 1, column: 1, lines: { start: null }, vertical: 'bottom' as const }],
  };
  const value = doc([looked, { ...grid, id: 'h' }]);
  const seen = (scope: string) => page.locator(`${scope} [data-block=g] :is(th,td)`).evaluateAll((cells) => cells.map((cell) => {
    const { borderTopWidth, borderTopColor, borderRightStyle, borderLeftStyle, paddingTop, paddingLeft, paddingRight, paddingBottom, verticalAlign, backgroundColor } = getComputedStyle(cell);
    return [Math.round(parseFloat(borderTopWidth) * 0.75 * 10) / 10, borderTopColor, borderLeftStyle, borderRightStyle, [paddingTop, paddingRight, paddingBottom, paddingLeft].map((side) => Math.round(parseFloat(side) * 25.4 / 96)).join(' '), verticalAlign, backgroundColor];
  }));
  const [red, blue, clear] = ['rgb(255, 0, 0)', 'rgb(0, 0, 255)', 'rgba(0, 0, 0, 0)'];
  const wanted = [
    [3, red, 'solid', 'solid', '1 2 3 4', 'middle', clear], [3, red, 'solid', 'solid', '1 2 3 4', 'middle', clear],
    [1.5, blue, 'solid', 'none', '1 2 3 4', 'middle', clear], [1.5, blue, 'none', 'solid', '1 2 3 4', 'bottom', clear],
  ];
  await show({ a: { value } });
  assert.deepEqual(await seen('#a .ne-sheet'), wanted);
  assert.deepEqual(await page.locator('#a [data-block=h] th').first().evaluate((cell) => [getComputedStyle(cell).borderTopColor, getComputedStyle(cell).backgroundColor]), ['rgb(71, 85, 105)', 'rgb(241, 245, 249)']);
  await showPages(value);
  await previewed(1);
  assert.deepEqual(await seen('#preview .ne-pages'), wanted);
});

await check('a page is as tall on paper as it was measured, with a table placed on another page: a full one takes one sheet', async () => {
  const picture = { id: 'low', kind: 'image' as const, src: SQUARE, width: 30, ratio: 2, align: 'right' as const, foot: true as const };
  const grid = { id: 'g', kind: 'table' as const, header: false, align: ['left' as const], rows: [['Une case']], placement: { left: 10, width: 60, padding: 1 } };
  const some = (id: string, first = false): Block[] => [text(id, [`Ligne ${id}`], first ? { layout: [{ index: 0, pageBreak: true }] } : {}), { ...picture, id: `${id}x`, foot: undefined }].map((block) => JSON.parse(JSON.stringify(block)));
  await showPages(doc([text('a', ['Avant']), grid, ...some('b', true), ...some('c'), ...some('d'), ...some('e'), picture]));
  await previewed(2);
  const tall = await page.locator('.ne-page').evaluateAll((sheets) => sheets.map((sheet) => sheet.getBoundingClientRect().height * 25.4 / 96));
  assert.ok(tall.every((height) => Math.abs(height - 297) < 0.5), `The sheets are ${tall.join(' and ')} mm tall`);
});

await check('a paragraph kept with the next goes to its page with it, written, read and printed; ticked in the paragraph options, one step, never in a cell', async () => {
  const long = Array.from({ length: 34 }, (_, index) => `Ligne ${index + 1}`);
  const value = doc([
    text('a', [...long, '6) Je trace :', 'La droite (d1).', ''], { layout: [{ index: 34, keepNext: true }, { index: 35, keepNext: true }, { index: 36, keepNext: true }] }),
    { id: 'drawn', kind: 'image', src: SQUARE, width: 90, ratio: 1, align: 'center' }, text('z', ['Fin']),
    { id: 'g', kind: 'table', header: false, align: ['left'], rows: [['Une case']] },
  ]);
  await show({ a: { value, ribbon: true } });
  await paged(2);
  const offset = long.join('\n').length + 1;
  const parts = (pages: readonly (readonly { blockId: string; from: number; to: number | null }[])[]) => pages.map((page) => page.map(({ blockId, from, to }) => [blockId, from, to]));
  assert.deepEqual(parts((await layoutOf()).pages), [[['a', 0, offset]], [['a', offset, null], ['drawn', 0, null], ['z', 0, null], ['g', 0, null]]]);
  await showPages(value);
  await previewed(2);
  assert.match(await page.locator('.ne-page[data-page="2"]').innerText(), /^\s*6\) Je trace/u);
  assert.doesNotMatch(await page.locator('.ne-page[data-page="1"]').innerText(), /Je trace/u);
  await show({ a: { value, ribbon: true } });
  await paged(2);

  // Unticked for all three, the title stays where the page has room; undone in one step.
  await focus('a', offset + 1, offset + 25);
  const open = async () => { await ribbon().getByRole('tab', { name: 'Layout', exact: true }).click(); await ribbon().getByRole('button', { name: 'Paragraph options…' }).click(); };
  const dialog = page.locator('#a dialog[open]');
  const keep = dialog.getByRole('checkbox', { name: 'Keep with next' });
  await open();
  assert.ok(await keep.isChecked());
  await keep.uncheck();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  assert.deepEqual((await block('a')).layout, [{ index: 36, keepNext: true }]);
  assert.ok((await layoutOf()).pages[1][0].from > offset);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await block('a')).layout?.map(({ index }) => index), [34, 35, 36]);
  // Some of them: neither, until it is ticked.
  await focus('a', offset - 3, offset + 3);
  await open();
  assert.equal(await keep.evaluate((box: HTMLInputElement) => box.indeterminate), true);
  await keep.check();
  await dialog.getByRole('button', { name: 'Apply' }).click();
  assert.deepEqual((await block('a')).layout?.map(({ index }) => index), [33, 34, 35, 36]);
  // Enter at its end: the next paragraph is not kept too.
  await focus('a', offset + '6) Je trace :'.length);
  await page.keyboard.press('Enter');
  assert.deepEqual((await block('a')).layout?.map(({ index }) => index), [33, 34, 36, 37]);
  await select({ blockId: 'g', cell: { row: 0, column: 0 }, start: 0, end: 0 });
  await open();
  assert.equal(await keep.count(), 0);
  await page.keyboard.press('Escape');
});

await check('indents typed in centimetres: left, right, first line and hanging as Word says them; the preview as it is typed; one step; several paragraphs keep what is not typed; Arabic; a cell; a phone', async () => {
  const cm = 72 / 2.54;
  const near = (value: number | undefined, wanted: number, what: string) => assert.ok(value !== undefined && Math.abs(value - wanted * cm) <= 0.026, `${what}: ${value} for ${wanted * cm}`);
  const long = 'Une phrase assez longue pour aller sur plusieurs lignes de la page, et montrer où chacune commence et où elle finit, comme dans une lettre.';
  await show({ a: { value: doc([text('p', [long, 'Deux.', 'Trois.'], { layout: [{ index: 1, indent: 1, before: 6 }] }), text('ar', ['جملة عربية طويلة بما يكفي لتمتد على أكثر من سطر واحد في الصفحة حتى نرى أين تبدأ وأين تنتهي.']), text('e', ['']), { id: 'g', kind: 'table', header: false, align: ['left', 'left'], rows: [['a', 'b']] }]), ribbon: true } });
  const dialog = page.locator('#a dialog[open]');
  const open = async () => { await ribbon().getByRole('tab', { name: 'Layout', exact: true }).click(); await ribbon().getByRole('button', { name: 'Paragraph options…' }).click(); };
  const input = (name: string) => dialog.locator(`input[name=${name}]`);
  const apply = dialog.getByRole('button', { name: 'Apply' });
  const layoutOf = async (index: number, id = 'p') => (await block(id)).layout?.find((item) => item.index === index);
  // Where the lines of a paragraph begin and end, in points of the page, whatever it is drawn at.
  const lines = (scope: string) => page.evaluate((where) => {
    const box = document.querySelector<HTMLElement>(where)!;
    const scale = box.getBoundingClientRect().width / box.offsetWidth;
    const style = getComputedStyle(box);
    return { start: parseFloat(style.marginInlineStart) * 0.75, end: parseFloat(style.marginInlineEnd) * 0.75, first: parseFloat(style.textIndent) * 0.75, before: parseFloat(style.marginBlockStart) * 0.75, scale };
  }, scope);
  const PREVIEW = '#a dialog[open] .ne-preview [data-paragraph]';

  await focus('p', 5);
  await open();
  assert.deepEqual(await Promise.all(['outer', 'end', 'by', 'before', 'after'].map((name) => input(name).inputValue())), ['0', '0', '', '0', '0']);
  assert.deepEqual([await dialog.locator('select[name=special]').inputValue(), await input('by').isDisabled()], ['none', true]);
  await dialog.locator('.ne-preview', { hasText: 'Une phrase assez longue' }).waitFor();
  // Word's bibliography: left 0,5 and hanging 0,75, the first line at the one, the others past it.
  await input('outer').fill('0,5');
  await input('end').fill('1.25');
  await dialog.locator('select[name=special]').selectOption('hanging');
  assert.equal(await input('by').inputValue(), '1.27', 'Word’s length to begin with');
  await input('by').fill('0,75');
  await input('before').fill('4.5');
  const seen = await lines(PREVIEW);
  near(seen.start, 1.25, 'the preview’s start'); near(seen.end, 1.25, 'its end'); near(seen.first, -0.75, 'its first line');
  assert.ok(seen.before === 4.5 && seen.scale < 0.6, JSON.stringify(seen));
  assert.equal(await layoutOf(0), undefined, 'nothing changed yet');
  await apply.click();
  const typed = await layoutOf(0);
  near(typed?.indentStart, 1.25, 'start'); near(typed?.indentEnd, 1.25, 'end'); near(typed?.firstLine, -0.75, 'first line');
  assert.deepEqual([typed?.before, await layoutOf(1), await focused()], [4.5, { index: 1, indent: 1, before: 6 }, 'a']);
  const drawn = await lines('#a .ne-sheet [data-block=p] [data-paragraph]');
  assert.deepEqual([drawn.start, drawn.end, drawn.first].map(Math.round), [seen.start, seen.end, seen.first].map(Math.round), 'drawn as the preview was');
  // Opened again: the same numbers. One step to undo.
  await open();
  assert.deepEqual(await Promise.all(['outer', 'end', 'by', 'before'].map((name) => input(name).inputValue())), ['0.5', '1.25', '0.75', '4.5']);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+z');
  assert.equal(await layoutOf(0), undefined);
  await page.keyboard.press('Control+y');
  assert.deepEqual(await layoutOf(0), typed);

  // Several, not alike: empty where they differ, and only what is typed is set.
  await focus('p', 0, long.length + 12);
  await open();
  assert.deepEqual(await Promise.all(['outer', 'end', 'before', 'after'].map((name) => input(name).inputValue())), ['', '', '', '0']);
  assert.deepEqual([await input('outer').getAttribute('placeholder'), await dialog.locator('select[name=special]').inputValue(), await apply.isEnabled()], ['—', 'mixed', true]);
  await input('after').fill('9');
  await apply.click();
  assert.deepEqual([await layoutOf(0), await layoutOf(1), await layoutOf(2)], [{ ...typed, after: 9 }, { index: 1, indent: 1, before: 6, after: 9 }, { index: 2, after: 9 }]);
  await open();
  await input('outer').fill('1.27');
  await apply.click();
  const [one, two] = [await layoutOf(0), await layoutOf(1)];
  near(one?.indentStart, 2.02, 'a hanging one keeps how far it hangs'); near(one?.firstLine, -0.75, 'and its first line');
  assert.deepEqual(two, { index: 1, indent: 1, before: 6, after: 9 });

  // Too far: said, and refused; the margin's edge is not.
  await focus('p', 2);
  await open();
  await input('outer').fill('30');
  assert.deepEqual([await apply.isDisabled(), await dialog.getByRole('alert').innerText()], [true, 'From -2.5 to 13']);
  // The field that is wrong is the one said to be, whatever else was typed.
  await input('by').fill('0,5');
  assert.deepEqual([await dialog.getByRole('alert').count(), await input('by').getAttribute('aria-invalid')], [1, null]);
  // Too much together: every one typed is part of it.
  await input('outer').fill('8');
  await input('end').fill('8');
  assert.equal(await dialog.getByRole('alert').count(), 3);
  await input('end').fill('1.25');
  await input('outer').fill('-2,51');
  assert.ok(await apply.isDisabled());
  await input('outer').fill('-2,5');
  assert.ok(await apply.isEnabled());
  await input('outer').fill('un');
  assert.ok(await apply.isDisabled());
  await page.keyboard.press('Escape');
  assert.deepEqual(await layoutOf(0), one);

  // An Arabic paragraph: its start is the right of the sheet.
  await focus('ar', 3);
  await open();
  assert.match(await dialog.locator('label:has(input[name=outer])').innerText(), /^Right indent \(cm\)/u);
  await input('outer').fill('2');
  await dialog.locator('select[name=special]').selectOption('first');
  const right = await page.evaluate((where) => { const line = document.querySelector<HTMLElement>(where)!; const style = getComputedStyle(line); return [style.direction, parseFloat(style.marginRight) > 70, parseFloat(style.marginLeft)]; }, PREVIEW);
  assert.deepEqual(right, ['rtl', true, 0]);
  await apply.click();
  near((await layoutOf(0, 'ar'))?.indentStart, 2, 'Arabic start');
  assert.equal((await layoutOf(0, 'ar'))?.firstLine, 36);

  // An empty paragraph: words to show it by, none written. A cell: the width it has.
  await focus('e', 0);
  await open();
  // Drawn once the dialog, open, has its width.
  await dialog.locator('.ne-preview', { hasText: 'Sample text' }).waitFor();
  await input('outer').fill('1.27');
  await apply.click();
  assert.deepEqual([(await block('e')).paragraphs, await layoutOf(0, 'e')], [[''], { index: 0, indent: 1 }]);
  await select({ blockId: 'g', cell: { row: 0, column: 1 }, start: 0, end: 0 });
  await open();
  await input('outer').fill('8');
  assert.equal(await dialog.getByRole('alert').innerText(), 'From 0 to 6.66');
  await input('outer').fill('7');
  assert.ok(await apply.isDisabled(), 'the padding and borders leave less than a centimetre');
  await input('outer').fill('1.27');
  await apply.click();
  assert.deepEqual((await block<TableBlock>('g')).formats, [{ row: 0, column: 1, layout: [{ index: 0, indent: 1 }] }]);

  // On a phone the dialog and its preview are inside the screen.
  await page.setViewportSize({ width: 360, height: 640 });
  try {
    await show({ a: { value: doc([text('p', [long])]), ribbon: false } });
    await focus('p', 5);
    await page.evaluate(() => (document.querySelector('#a') as HTMLElement).scrollIntoView());
    await page.evaluate(() => window.page.places.a.editor.open('paragraph'));
    await dialog.waitFor({ timeout: 3000 });
    const fits = await dialog.evaluate((box) => { const { left, right, top, bottom } = box.getBoundingClientRect(); return [left >= 0, right <= innerWidth, top >= 0, bottom <= innerHeight, box.scrollWidth <= box.clientWidth]; });
    assert.deepEqual(fits, [true, true, true, true, true]);
    await page.keyboard.press('Escape');
  } finally { await page.setViewportSize({ width: 1400, height: 1000 }); }
});

await check('paragraph limits use every cell and each paragraph’s own indents, including Arabic input', async () => {
  const value = doc([text('p', ['One', 'Two'], { layout: [{ index: 0, indentEnd: 240 }, { index: 1, firstLine: 240 }] }), { ...table, widths: [80, 20] }]);
  await show({ a: { value, ribbon: true } });
  const dialog = page.locator('#a dialog[open]');
  const open = async () => {
    await ribbon().getByRole('tab', { name: 'Layout', exact: true }).click();
    await ribbon().getByRole('button', { name: 'Paragraph options…' }).click();
  };
  const outer = dialog.locator('input[name=outer]');
  const apply = dialog.getByRole('button', { name: 'Apply' });
  await select({ blockId: 'grid', cells: { row: 0, column: 0, rows: 1, columns: 2 } });
  await open();
  await outer.fill('5');
  assert.ok(await apply.isDisabled());
  await outer.fill('١٫٥');
  await apply.click();
  assert.deepEqual((await block<TableBlock>('grid')).formats?.map((cell) => cell.layout?.[0].indentStart), [42.5, 42.5]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, value.blocks);

  await focus('p', 0, 7);
  await open();
  await outer.fill('۱');
  await apply.click();
  assert.deepEqual((await block('p')).layout, [{ index: 0, indentStart: 28.35, indentEnd: 240 }, { index: 1, indentStart: 28.35, firstLine: 240 }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks, value.blocks);
});

await check('formatting marks: shown and hidden from the ribbon and Ctrl+Shift+8; the lines and the pages where they were; typed, selected, copied and printed as without', async () => {
  const value = report();
  await show({ a: { value, ribbon: true } });
  await paged(6);
  /** Where each line of each paragraph is drawn, and what the sheet's words are. */
  const lines = () => page.evaluate(() => {
    const sheet = document.querySelector('#a .ne-sheet')!;
    const top = sheet.getBoundingClientRect().top;
    return Array.from(sheet.querySelectorAll<HTMLElement>('[data-block] [data-paragraph]'), (paragraph) => {
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const rows = [...new Set(Array.from(range.getClientRects(), (rect) => Math.round(rect.bottom - top)))];
      return `${paragraph.closest<HTMLElement>('[data-block]')!.dataset.block}:${paragraph.dataset.paragraph} ${paragraph.textContent} ${rows.join(',')}`;
    });
  });
  const without = await lines();
  const pages = (await layoutOf()).pages;
  const marks = page.locator('#a .ne-sheet .ne-mark-end');
  assert.equal(await marks.count(), 0);
  await focus('t4', 0);
  await tool('Formatting marks').click();
  assert.equal(await tool('Formatting marks').getAttribute('aria-pressed'), 'true');
  assert.ok(await marks.count() > 30, 'a mark at each paragraph’s end');
  assert.ok(await page.locator('#a .ne-sheet .ne-mark-space').count() > 100, 'and on each space');
  // Taking no room, and adding nothing to the words: every line where it was, the same pages.
  assert.deepEqual(await lines(), without);
  await settled();
  assert.deepEqual((await layoutOf()).pages, pages);
  assert.deepEqual(await page.evaluate(() => getComputedStyle(document.querySelector('#a .ne-mark-end')!, '::after').content), '"¶"');
  // Typed and selected by the same offsets.
  await focus('t4', 4);
  await page.keyboard.type(' ok');
  assert.deepEqual([(await block('t4')).paragraphs, await at()], [['Fin. ok'], ['t4', 7, 7]]);
  await page.keyboard.press('Shift+Home');
  assert.deepEqual([await at(), await selected()], [['t4', 0, 7], 'Fin. ok']);
  await page.keyboard.press('Control+c');
  const copied = await page.evaluate(async () => { const [item] = await navigator.clipboard.read(); return [await (await item.getType('text/plain')).text(), await (await item.getType('text/html')).text()]; });
  assert.equal(copied[0], 'Fin. ok');
  assert.doesNotMatch(copied[1], /ne-mark|¶/u);
  // Printed without them.
  assert.equal(await page.evaluate(() => window.page.places.a.editor.print()), true);
  assert.doesNotMatch(await printed(), /ne-mark/u);
  // Word's keys, the Keyboard shortcuts list saying so.
  await page.keyboard.press('Control+Shift+Digit8');
  assert.deepEqual([await marks.count(), await tool('Formatting marks').getAttribute('aria-pressed')], [0, 'false']);
  await page.keyboard.press('Control+Shift+Digit8');
  assert.ok(await marks.count() > 30);
  // An empty paragraph, a soft break and a tab: each marked, and written in.
  await show({ a: { value: doc([text('e', ['', 'un\ndeux', 'a\tb\u00a0c'])]), marks: true } });
  assert.deepEqual(await page.locator('#a .ne-sheet [data-block=e] :is(.ne-mark-end, .ne-mark-soft, .ne-mark-tab, .ne-mark-nbsp)').evaluateAll((items) => items.map((item) => item.className)),
    ['ne-mark-end', 'ne-mark-soft', 'ne-mark-end', 'ne-tab ne-mark-tab', 'ne-mark-nbsp', 'ne-mark-end']);
  await focus('e', 0);
  await page.keyboard.type('x');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('y');
  assert.deepEqual([(await block('e')).paragraphs, await at()], [['x\ny', 'un\ndeux', 'a\tb\u00a0c'], ['e', 3, 3]]);
  // Shown or hidden, the caret stays where it is: the next key writes there.
  await focus('e', 5);
  await page.keyboard.press('Control+Shift+Digit8');
  await page.keyboard.type('!');
  await page.keyboard.press('Control+Shift+Digit8');
  await page.keyboard.type('?');
  assert.deepEqual([(await block('e')).paragraphs[1], await at()], ['u!?n\ndeux', ['e', 7, 7]]);
});

await check('a box around paragraphs: Box and Shading in Home › Paragraph, each one step undone; the box is a table of one cell, taken away by the same button', async () => {
  await show({ a: { value: doc([text('p', ['Exercice 1', 'Lis le texte.', 'Fin'], { runs: [{ start: 11, end: 14, bold: true }] })]), ribbon: true } });
  const box = () => tool('Box');
  await focus('p', 12);
  assert.deepEqual([await box().isEnabled(), await box().getAttribute('aria-pressed')], [true, 'false']);
  await box().click();
  const value = await valueOf();
  assert.deepEqual(value.blocks.map((item) => item.kind), ['text', 'table', 'text']);
  const framed = value.blocks[1] as TableBlock;
  assert.deepEqual([framed.rows, framed.borders, framed.formats], [[['Lis le texte.']], 'outside', [{ row: 0, column: 0, runs: [{ start: 0, end: 3, bold: true }] }]]);
  // The caret where it was, in the box; the button says it is one.
  assert.deepEqual([await at(), await box().getAttribute('aria-pressed'), await focused()], [[framed.id, '0:0', 1, 1], 'true', 'a']);
  await page.keyboard.type('x');
  assert.equal((await block<TableBlock>(framed.id)).rows[0][0], 'Lxis le texte.');
  // A colour for it.
  await ribbon().getByRole('tab', { name: 'Home', exact: true }).click();
  await tool('Shading colours').click();
  await page.locator('#a .ne-palette').getByRole('button', { name: 'Light yellow', exact: true }).click();
  assert.deepEqual((await block<TableBlock>(framed.id)).shading, [{ row: 0, column: 0, color: 'fef3c7' }]);
  await page.keyboard.press('Control+z');
  assert.equal((await block<TableBlock>(framed.id)).shading, undefined);
  // Taken away: the words back as a paragraph, the caret with them.
  await box().click();
  const back = await valueOf();
  assert.deepEqual(back.blocks.map((item) => item.kind === 'text' ? item.paragraphs : item.kind), [['Exercice 1'], ['Lxis le texte.'], ['Fin']]);
  assert.deepEqual([(await at())?.slice(1), await box().getAttribute('aria-pressed')], [[2, 2], 'false']);
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.deepEqual((await valueOf()).blocks.map((item) => item.kind), ['text']);
  // Shading words that have no box: one, of that colour.
  await focus('p', 0);
  await tool('Shading colours').click();
  await page.locator('#a .ne-palette').getByRole('button', { name: 'Light grey', exact: true }).click();
  const shaded = (await valueOf()).blocks[0] as TableBlock;
  assert.deepEqual([shaded.kind, shaded.rows, shaded.shading], ['table', [['Exercice 1']], [{ row: 0, column: 0, color: 'f1f5f9' }]]);
  // In a table of several cells, nothing to frame.
  await show({ a: { value: doc([{ id: 'g', kind: 'table', header: false, align: ['left', 'left'], rows: [['a', 'b']] }]), ribbon: true } });
  await select({ blockId: 'g', cell: { row: 0, column: 0 }, start: 0, end: 0 });
  await ribbon().getByRole('tab', { name: 'Home', exact: true }).click();
  assert.equal(await box().isEnabled(), false);
});

await check('struck through, under and over the line: from the ribbon, the keys and a paste, each one step undone, the line as high as before', async () => {
  await show({ a: { value: doc([text('w', ['H2O et le 1er'])]), ribbon: true } });
  const high = (await boxOf('w')).height;
  for (const name of ['Strikethrough', 'Subscript', 'Superscript']) assert.equal(await tool(name).isVisible(), true);
  await focus('w', 1, 2);
  await tool('Subscript').click();
  assert.deepEqual(await runsOf(), [{ start: 1, end: 2, script: 'sub' }]);
  assert.equal(await tool('Subscript').getAttribute('aria-pressed'), 'true');
  await tool('Superscript').click();
  assert.deepEqual(await runsOf(), [{ start: 1, end: 2, script: 'super' }]);
  assert.deepEqual([await tool('Subscript').getAttribute('aria-pressed'), await tool('Superscript').getAttribute('aria-pressed')], ['false', 'true']);
  // Smaller and raised, the line kept as it was: nothing moves on the page.
  const drawn = await field('w').getByText('2', { exact: true }).evaluate((item) => { const look = getComputedStyle(item); return [look.position, parseFloat(look.top) < 0, parseFloat(look.fontSize) < 16]; });
  assert.deepEqual(drawn, ['relative', true, true]);
  assert.equal((await boxOf('w')).height, high);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await runsOf(), [{ start: 1, end: 2, script: 'sub' }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await runsOf(), []);
  // Word's keys: Ctrl+Shift+= raises, Ctrl+= lowers, again takes it away.
  await focus('w', 11, 13);
  await page.keyboard.press('Control+Shift+Equal');
  assert.deepEqual(await runsOf(), [{ start: 11, end: 13, script: 'super' }]);
  await page.keyboard.press('Control+Equal');
  assert.deepEqual(await runsOf(), [{ start: 11, end: 13, script: 'sub' }]);
  await page.keyboard.press('Control+Equal');
  assert.deepEqual(await runsOf(), []);
  await focus('w', 4, 6);
  await tool('Strikethrough').click();
  assert.deepEqual(await runsOf(), [{ start: 4, end: 6, strike: true }]);
  assert.match(await field('w').getByText('et', { exact: true }).evaluate((item) => getComputedStyle(item).textDecorationLine), /line-through/u);
  await page.keyboard.press('Control+z');
  assert.deepEqual(await runsOf(), []);
  // Another program's words keep it.
  await focus('w', 13);
  await page.keyboard.type(' ');
  await paste({ 'text/html': '<p>x<sup>2</sup> <s>non</s> CO<span style="vertical-align:sub">2</span></p>', 'text/plain': 'x2 non CO2' });
  const { paragraphs, runs } = await block('w');
  assert.equal(paragraphs[0], 'H2O et le 1er x2 non CO2');
  assert.deepEqual(runs?.map(({ start, end, strike, script }) => [paragraphs[0].slice(start, end), strike ?? script]), [['2', 'super'], ['non', true], ['2', 'sub']]);
  await page.keyboard.press('Control+/');
  assert.match(await page.locator('#a dialog[open]').innerText(), /Ctrl\+=\s+Subscript\s+Ctrl\+Shift\+=\s+Superscript/u);
  await page.keyboard.press('Escape');
  // Printed as it is written.
  await showPages(await valueOf());
  await previewed(1);
  assert.deepEqual(await page.evaluate(() => window.page.preview!.print()), []);
  const sent = await printed();
  assert.match(sent, /text-decoration: line-through/u);
  assert.equal(sent.match(/position: relative; top: (?:-0\.5em|0\.22em)/gu)?.length, 2);
});

await check('a picture’s tab keeps its size, crop, wrap and moves together, taking it away apart; a table’s takes away last', async () => {
  await show({ a: { value: sample(), ribbon: true } });
  await select({ anchor: { blockId: 'logo', whole: true }, focus: { blockId: 'logo', whole: true } });
  // focus() requests the selection before React commits its contextual ribbon.
  await ribbon().getByRole('tab', { name: 'Picture', selected: true, exact: true }).waitFor();
  const groups = () => ribbon().locator('.ne-panel > .ne-group').evaluateAll((all) => all.map((group) => `${group.getAttribute('aria-label') ?? group.querySelector('.ne-group-name, button span')?.textContent}:${[...group.querySelectorAll('button')].map((item) => item.getAttribute('aria-label')).filter(Boolean).join(',')}`));
  assert.deepEqual(await groups(), [
    'History:Undo,Redo',
    'Size:Smaller picture,Larger picture,Crop the picture',
    'Position:Picture on the left,Picture in the middle,Picture on the right,Text beside the picture,Over the text,At the foot of the page,Frame around the picture',
    'Arrange:Move up,Move down',
    'Delete:Delete the picture',
  ]);
  await select({ blockId: 'grid', cells: { row: 0, column: 0, rows: 1, columns: 1 } });
  await ribbon().getByRole('tab', { name: 'Table', selected: true, exact: true }).waitFor();
  const names = (await groups()).map((group) => group.split(':')[0]);
  assert.deepEqual(names, ['History', 'Rows and columns', 'Merge cells', 'Size', 'Look', 'Arrange', 'Delete']);
});

await check('filling its room: the tools and the status bar stay, the pages alone scroll, and the grips follow them', async () => {
  const long = doc([text('p1', Array.from({ length: 60 }, (_, index) => `Ligne ${index + 1}`)), table, text('p2', ['Fin'])]);
  await show({ a: { value: long, ribbon: true, layout: 'fill', status: true, height: 520, zoom: 1 } });
  const place = () => page.evaluate(() => {
    const box = (selector: string) => document.querySelector(`#a ${selector}`)!.getBoundingClientRect();
    const desk = document.querySelector<HTMLElement>('#a .ne-desk')!;
    return { ribbon: box('.ne-ribbon').top, status: box('.ne-status').bottom, scrolls: desk.scrollHeight > desk.clientHeight, said: document.querySelector('#a .ne-status')!.textContent, page: document.scrollingElement!.scrollTop };
  });
  await page.locator('#a .ne-status').getByText(/^Page 1 of \d$/).waitFor();
  const first = await place();
  assert.equal(first.scrolls, true);
  // The table near the foot, scrolled to and chosen: its grip stands at its corner, wherever the pages have scrolled to.
  await page.locator('#a .ne-sheet table').evaluate((table) => table.scrollIntoView({ block: 'center' }));
  await select({ blockId: 'grid', cells: { row: 0, column: 0, rows: 1, columns: 1 } });
  await page.locator('#a .ne-handle-move').waitFor({ state: 'visible' });
  await settled();
  const grip = await page.evaluate(() => {
    const handle = document.querySelector('#a .ne-handle-move')!.getBoundingClientRect();
    const table = document.querySelector('#a .ne-sheet table')!.getBoundingClientRect();
    return { x: Math.round(handle.left + handle.width / 2 - table.left), y: Math.round(handle.bottom - table.top), scrolled: document.querySelector('#a .ne-desk')!.scrollTop };
  });
  assert.ok(grip.scrolled > 0, 'the table was not scrolled to');
  assert.ok(Math.abs(grip.x) <= 2 && Math.abs(grip.y) <= 2, JSON.stringify(grip));
  const last = await place();
  assert.deepEqual([last.ribbon, last.status, last.page], [first.ribbon, first.status, 0], 'something other than the pages moved');
  assert.match(last.said!, /Page [2-9] of [2-9]/);
});

const boxes = (label = 'total') => doc([text('p', ['Avant']), { id: 'box', kind: 'extension', type: 'sample.box', version: 1, data: { label } }, text('q', ['Après'])]);
await check('what was asked in one document, a dialog or a late update, changes nothing in the next', async () => {
  const label = async () => (await valueOf()).blocks[1].kind === 'extension' ? ((await valueOf()).blocks[1] as unknown as { data: { label: string } }).data.label : null;
  const named = (id: string, next: EditorDocument) => page.evaluate(([name, other]) => window.page.places.a.setDocument(name, JSON.parse(other)), [id, JSON.stringify(next)] as const);
  // The page setup of A, opened, then B shown: it is closed, and B keeps its own lines.
  await show({ a: { value: { ...boxes('A'), page: { size: 'A4', orientation: 'portrait', header: 'Tête A', footer: 'Pied A' } }, documentId: 'A', extended: true } });
  await button('Page setup').click();
  await page.getByRole('dialog').waitFor();
  await named('B', { ...boxes('B'), page: { size: 'A4', orientation: 'portrait', header: 'Tête B' } });
  await page.waitForTimeout(100);
  assert.equal(await page.getByRole('dialog').count(), 0, 'the dialog of A is closed');
  assert.deepEqual((await valueOf()).page, { size: 'A4', orientation: 'portrait', header: 'Tête B' });
  // A box of A, its update kept and called once B is shown, with a box of the same id: in the same
  // editor, and in one drawn anew for each document (`key`).
  for (const remount of [false, true]) {
    await show({ a: { value: boxes('A'), documentId: 'A', extended: true, remount } });
    await page.evaluate(() => { window.page.boxUpdates = {}; });
    await named('A', boxes('A'));
    await page.waitForFunction(() => Boolean(window.page.boxUpdates.A));
    await page.evaluate(() => { (window as unknown as { late?: unknown }).late = window.page.boxUpdates.A; });
    await named('B', boxes('B'));
    await page.waitForFunction(() => Boolean(window.page.boxUpdates.B));
    const told = (await placeOf()).operations.length;
    assert.equal(await page.evaluate(() => (window as unknown as { late: (data: { label: string }) => boolean }).late({ label: 'from A' })), false, `remount ${remount}`);
    assert.deepEqual([await label(), (await placeOf()).operations.length], ['B', told], `remount ${remount}: the host is told nothing`);
    // B's own update still works.
    assert.equal(await page.evaluate(() => window.page.boxUpdates.B({ label: 'B2' })), true, `remount ${remount}: B's own update`);
    assert.equal(await label(), 'B2');
  }
});

await check('a block of the host’s: drawn by it, changed as one step, with its tools, keys and tab', async () => {
  await show({ a: { value: boxes(), ribbon: true, extended: true } });
  const box = page.locator('#a .ne-sheet .box-view');
  assert.deepEqual([await box.innerText(), await box.getAttribute('data-mode')], ['total', 'edit']);
  // Its group on the Insert tab, its key anywhere in the words.
  await ribbon().getByRole('tab', { name: 'Insert' }).click();
  assert.ok((await ribbon().locator('.ne-group').allInnerTexts()).some((group) => group.includes('Insert a box') && group.endsWith('Box')));
  await focus('q', 5);
  await page.keyboard.press('Alt+Shift+B');
  let blocks = (await valueOf()).blocks;
  assert.deepEqual(blocks.map((item) => item.kind), ['text', 'extension', 'text', 'extension']);
  assert.ok(blocks[3].id !== 'new' && blocks[3].id !== 'box');
  await page.keyboard.press('Control+z');
  assert.deepEqual(await valueOf(), boxes());
  // Selected, it shows its own field and tab: what is written there is one step.
  await box.click({ position: { x: 2, y: 2 } });
  assert.deepEqual([(await stateOf()).extension, await tabs()], [{ blockId: 'box', type: 'sample.box', data: { label: 'total' } }, ['Home', 'Insert', 'Layout', 'Review', 'View', 'Box*']]);
  const input = page.locator('#a .ne-sheet').getByLabel('Box label');
  await input.click();
  await page.keyboard.press('End');
  await page.keyboard.type('s HT');
  assert.equal(await active(), 'Box label', 'the field keeps the keys');
  assert.deepEqual([(await block('box')).kind, ((await block('box')) as unknown as { data: Box }).data], ['extension', { label: 'totals HT' }]);
  assert.deepEqual((await placeOf()).operations.slice(-4), ['extension', 'extension', 'extension', 'extension']);
  await tool('Undo').click();
  assert.deepEqual(await valueOf(), boxes());
  await tool('Shout').click();
  assert.deepEqual(((await block('box')) as unknown as { data: Box }).data, { label: 'TOTAL' });
  await tool('Undo').click();
  // Copied with the rest and pasted, it is a box of its own.
  await select(range(['p', 0], ['q', 5]));
  await page.keyboard.press('Control+c');
  await focus('q', 5);
  await page.keyboard.press('Control+v');
  blocks = (await valueOf()).blocks;
  assert.equal(blocks.filter((item) => item.kind === 'extension').length, 2);
  assert.equal(new Set(blocks.map((item) => item.id)).size, blocks.length);
});

await check('a text that goes with a block of the host’s: the caret in it chooses the block, Home stays, and it is written as any other', async () => {
  const box: Block = { id: 'box', kind: 'extension', type: 'sample.box', version: 1, data: { label: 'one' } };
  await show({ a: { value: doc([text('before', ['Avant']), text('words', ['Une question']), box, text('after', ['Après'])]), extended: true, beside: true, ribbon: true } });
  const chosen = async (selection: DocumentSelection) => {
    await page.evaluate((at) => { window.page.places.a.editor.focus(at); }, selection);
    return (await stateOf()).extension?.blockId ?? null;
  };
  const tabs = () => page.locator('.ne-ribbon [role=tab]').evaluateAll((all) => all.map((tab) => [tab.textContent, tab.getAttribute('aria-selected')]).filter(([name, on]) => name === 'Box' || on === 'true'));
  const range = (from: DocumentPoint, to: DocumentPoint): DocumentSelection => ({ anchor: from, focus: to });
  assert.equal(await chosen({ blockId: 'before', start: 1, end: 1 }), null);
  assert.deepEqual(await tabs(), [['Home', 'true']]);
  assert.equal(await chosen({ blockId: 'words', start: 3, end: 3 }), 'box');
  assert.deepEqual(await tabs(), [['Home', 'true'], ['Box', 'false']]);
  await page.keyboard.type('!');
  assert.deepEqual((await block('words')).paragraphs, ['Une! question']);
  assert.equal((await stateOf()).extension?.blockId, 'box');
  // Its words and it are still it alone; a word of another text more, and it is not.
  assert.equal(await chosen(range({ blockId: 'words', offset: 2 }, { blockId: 'box', whole: true })), 'box');
  assert.equal(await chosen(range({ blockId: 'words', offset: 2 }, { blockId: 'after', offset: 1 })), null);
  assert.equal(await chosen(range({ blockId: 'before', offset: 2 }, { blockId: 'after', offset: 1 })), null);
});

await check('the host’s tools stand in the groups they name, two to a column, a number set by steps or as it is typed', async () => {
  const labelOf = async () => ((await block('box')) as unknown as { data: Box }).data.label;
  const ran = () => page.evaluate(() => window.page.places.a.ran.splice(0));
  await show({ a: { value: boxes('2'), ribbon: true, extended: 'grouped', locale: 'fr' } });
  await page.locator('#a .ne-sheet .box-view').click({ position: { x: 2, y: 2 } });
  await ribbon().getByRole('tab', { name: 'Box', selected: true, exact: true }).waitFor();
  assert.deepEqual(await ribbon().locator('.ne-group-name').allInnerTexts(), ['Historique', 'Content', 'Settings', 'Arrange', 'Box']);
  // In line: the tools of a column start at one place, those of a row at one height.
  const places = await ribbon().locator('.ne-group[aria-label=Content] button, .ne-group[aria-label=Arrange] button').evaluateAll((all) => Object.fromEntries(all.map((item) => { const box = item.getBoundingClientRect(); return [item.getAttribute('aria-label')!.split(' ')[0], [Math.round(box.left), Math.round(box.top), Math.round(box.width)]]; })));
  for (const [upper, lower] of [['Fill', 'Empty'], ['Copy', 'Move']]) assert.deepEqual([places[upper][0], places[upper][2]], [places[lower][0], places[lower][2]], `${upper} over ${lower}`);
  assert.ok(places.Fill[1] < places.Empty[1] && places.Colour[1] === places.Fill[1] && places.Colour[0] > places.Fill[0] && places.Store[1] === places.Copy[1]);
  // The short name is written, the whole one said and in the tooltip; an icon alone says it too.
  const store = tool('Store the box');
  assert.deepEqual([await store.innerText(), await store.getAttribute('title'), await tool('Colour the box').innerText()], ['S\nKeep', 'Store the box', 'C']);
  // A step each, to its bounds; the buttons keep the box selected.
  const size = ribbon().getByRole('spinbutton', { name: 'Size of the box', exact: true });
  await tool('Larger box').click();
  assert.deepEqual([await labelOf(), await size.inputValue(), await ran()], ['2.5', '2,5', ['stepped']]);
  // Typed, it is set at once, with a comma or a point, within its bounds; what is no number changes nothing.
  await size.fill('7,5');
  assert.deepEqual([await labelOf(), await ran()], ['7.5', ['typed']]);
  await size.fill('');
  await size.pressSequentially('x');
  assert.equal(await labelOf(), '7.5');
  await size.fill('99');
  assert.equal(await labelOf(), '20');
  assert.ok(await tool('Larger box').isDisabled());
  // The keyboard stays in it while its digits are typed.
  await size.fill('');
  await page.keyboard.type('12');
  assert.deepEqual([await labelOf(), await active()], ['12', 'Size of the box']);
  // Escape: as it was before it was typed, and the keyboard goes back to the page.
  await size.press('Escape');
  assert.deepEqual([await labelOf(), await size.inputValue(), await page.evaluate(() => Boolean(document.activeElement!.closest('.ne-toolbar')))], ['2.5', '2,5', false]);
  await size.focus();
  await size.press('ArrowDown');
  assert.equal(await labelOf(), '2');
  // Typed, then a click elsewhere on the page: it stays with the box it was typed for.
  await size.fill('4');
  await field('p').click();
  assert.equal(await labelOf(), '4');
  // Narrower, the last groups are put away first, never the first one or one of a single tool.
  await page.locator('#a .ne-sheet .box-view').click({ position: { x: 2, y: 2 } });
  await ribbon().getByRole('tab', { name: 'Box', selected: true, exact: true }).waitFor();
  await page.setViewportSize({ width: 680, height: 900 });
  await page.waitForFunction(() => document.querySelectorAll('#a .ne-group[data-folded]').length > 0);
  const folded = ribbon().locator('.ne-group[data-folded] > button');
  assert.equal((await folded.last().innerText()).trim(), 'Arrange');
  assert.ok(!(await folded.allInnerTexts()).some((name) => ['Content', 'Box'].includes(name.trim())));
  // Opened near the edge of the window, a group is whole in it: no name cut, or over the next.
  for (const button of await folded.all()) {
    await button.click();
    assert.deepEqual(await ribbon().locator('.ne-popup').evaluate((popup) => {
      const { left, right } = popup.getBoundingClientRect();
      const cut = Array.from(popup.querySelectorAll('button')).filter((item) => item.scrollWidth > item.clientWidth + 1).map((item) => item.textContent);
      return [left >= 0 && right <= document.documentElement.clientWidth, popup.scrollWidth > popup.clientWidth + 1, cut];
    }), [true, false, []], await button.innerText());
    await page.keyboard.press('Escape');
  }
  // Its tab, the last one, is in sight where the tabs have no room for all their names.
  const seen = await ribbon().locator('[role=tablist]').evaluate((list) => { list.style.maxWidth = '200px'; window.dispatchEvent(new Event('resize')); return list.scrollWidth > list.clientWidth; });
  assert.ok(seen);
  await ribbon().getByRole('tab', { name: 'Accueil', exact: true }).click();
  await ribbon().getByRole('tab', { name: 'Box', exact: true }).click();
  assert.ok(await ribbon().locator('[role=tablist]').evaluate((list) => list.querySelector('[aria-selected=true]')!.getBoundingClientRect().right <= list.getBoundingClientRect().right + 1), 'the tab chosen is in sight');
  // On a phone they are at the foot in the same order, and by their whole names in the sheet.
  await page.setViewportSize({ width: 390, height: 844 });
  const dock = page.locator('#a .ne-dock');
  await dock.waitFor();
  assert.equal(await dock.locator('.ne-dock-tools button').first().getAttribute('aria-label'), 'Fill the box');
  assert.ok(await dock.locator('.ne-dock-tools').evaluate((row) => row.scrollWidth <= row.clientWidth + 1), 'the row fits');
  await dock.locator('.ne-more').click();
  assert.deepEqual([await dock.locator('h3').allInnerTexts(), (await dock.locator('.ne-drawer').getByRole('button', { name: 'Store the box', exact: true }).innerText()).endsWith('Store the box')], [['Content', 'Settings', 'Arrange', 'Box'], true]);
  await dock.locator('.ne-drawer').getByRole('button', { name: 'Larger box', exact: true }).click();
  assert.equal(await labelOf(), '4.5');
});

await check('a tab of the host’s own is always there: a person who chose it keeps it, and one a selection opened gives the tab before back', async () => {
  const work = { tabs: [{ id: 'work', label: 'Work' }, { id: 'none', label: 'Nothing on it' }] };
  await show({ a: { value: boxes('one'), ribbon: work, extended: 'tabbed' } });
  const names = () => ribbon().getByRole('tab').allInnerTexts();
  // The browser says where the caret went a moment after the click.
  const on = async () => { await settled(); return ribbon().locator('[role=tab][aria-selected=true]').innerText(); };
  const choose = (name: string) => ribbon().getByRole('tab', { name, exact: true }).click();
  const groups = () => ribbon().locator('.ne-group-name').allInnerTexts();
  const box = () => page.locator('#a .ne-sheet .box-view').first().click({ position: { x: 2, y: 2 } });
  const labels = () => ribbon().locator('.ne-panel button').evaluateAll((all) => all.map((item) => item.getAttribute('aria-label')));
  // After the editor's own; one with no tool is not shown, and a box selected brings no other.
  const all = ['Home', 'Insert', 'Layout', 'Review', 'View', 'Work'];
  assert.deepEqual([await names(), await on()], [all, 'Home']);
  await choose('Insert');
  assert.equal(await tool('Insert a box').count(), 0, 'its tools are on the tab they name alone');
  await field('p').click();
  await box();
  assert.deepEqual([await names(), await on(), await groups()], [all, 'Work', ['History', 'Content', 'Structure', 'Box']]);
  // The box's first, with those of a group of the same name.
  assert.deepEqual((await labels()).slice(-4), ['Shout', 'Count', 'Insert a box', 'Plain']);
  // Opened by the selection: the tab before, once words are written again.
  await field('p').click();
  assert.equal(await on(), 'Insert');
  // Chosen by a person: it stays, over words and boxes, and its tools are those of what is selected.
  await choose('Work');
  assert.deepEqual(await groups(), ['History', 'Structure', 'Content', 'Box']);
  assert.equal(await tool('Shout').count(), 0);
  await box();
  await tool('Shout').click();
  assert.equal(((await block('box')) as unknown as { data: { label: string } }).data.label, 'ONE');
  await field('p').click();
  assert.equal(await on(), 'Work');
  await tool('Count').click();
  assert.deepEqual(await page.evaluate(() => window.page.places.a.ran), ['count']);
  // By the keys alone: to the tab, along its tools, and back to the words.
  await focus('p', 1);
  await page.keyboard.press('Alt+F10');
  assert.equal(await page.evaluate(() => document.activeElement!.textContent), 'Work');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await page.keyboard.type('!');
  assert.equal((await block('p') as TextBlock).paragraphs[0][1], '!');
  // One selected by a click on the box, then kept by a click on the tab itself.
  await choose('Home');
  await box();
  assert.equal(await on(), 'Work');
  await choose('Work');
  await field('p').click();
  assert.equal(await on(), 'Work');
  // On a phone it is in the list of the tabs, its tools at the foot and in a sheet.
  await page.setViewportSize({ width: 390, height: 844 });
  const dock = page.locator('#a .ne-dock');
  await dock.waitFor();
  assert.deepEqual(await dock.locator('.ne-tab-list option').allInnerTexts(), all);
  await dock.locator('.ne-more').click();
  assert.deepEqual(await dock.locator('h3').allInnerTexts(), ['Structure', 'Content', 'Box']);
  await page.setViewportSize({ width: 1400, height: 1000 });
  // A ribbon without that tab: its tools are in Insert, and a box selected has a tab of its own.
  await show({ a: { value: boxes('one'), ribbon: true, extended: 'tabbed' } });
  await box();
  assert.deepEqual([await names(), await on()], [[...all.slice(0, -1), 'Box'], 'Box']);
  await choose('Insert');
  assert.equal(await tool('Insert a box').count(), 1);
});

type Box = { label: string };
await check('a block of the host’s is read, printed and previewed as drawn, and kept when it cannot be', async () => {
  await show({ a: { value: boxes(), extended: true, readOnly: true }, b: { value: boxes(), extended: true } });
  assert.deepEqual(await page.locator('#a .ne-sheet .box-view').evaluate((item) => [item.getAttribute('data-mode'), item.querySelectorAll('input').length]), ['read', 0]);
  // The small bar has its tool too, and the tools of the box while it is selected.
  assert.equal(await button('Insert a box', 'b').count(), 1);
  await page.locator('#b .ne-sheet .box-view').click({ position: { x: 2, y: 2 } });
  assert.equal(await page.locator('#b .ne-tools').getByRole('button', { name: 'Shout' }).count(), 1);
  await page.evaluate(() => void window.page.places.b.editor.print());
  const sent = await printed();
  assert.match(sent, /class="box-view" data-mode="print"[^>]*><b>total<\/b><\/div>/u);
  assert.ok(!sent.includes('ne-unknown'));
  await showPages(boxes(), { extended: true });
  assert.equal(await page.locator('#preview .ne-page .box-view[data-mode=print]').innerText(), 'total');
  // Without its view, the words its definition gives; one that fails to draw leaves its data as it is.
  await show({ a: { value: boxes() }, b: { value: boxes('boom'), extended: true } });
  assert.equal(await page.locator('#a .ne-sheet .ne-extension-text').innerText(), '[total]');
  assert.equal(await page.locator('#b .ne-sheet .ne-extension .ne-unknown').count(), 1);
  noise.length = 0;
  await focus('q', 5, 5, 'b');
  await page.keyboard.type('!');
  assert.deepEqual((await block('box', 'b')), boxes('boom').blocks[1]);
  // A type the host does not know is kept, not drawn.
  const other = doc([text('p', ['Avant']), { id: 'x', kind: 'extension', type: 'other.thing', version: 1, data: { secret: 1 } }]);
  await show({ a: { value: other, extended: true } });
  assert.equal(await page.locator('#a .ne-sheet .ne-unknown').count(), 1);
  await focus('p', 5);
  await page.keyboard.type('!');
  assert.deepEqual((await valueOf()).blocks[1], other.blocks[1]);
});

// ---- The review of W0–W3: the Home tab, groups put away, a phone ---------------

const combo = (label: string) => ribbon().getByRole('combobox', { name: label, exact: true });
const tile = (label: string) => ribbon().locator('.ne-tiles').getByRole('button', { name: label, exact: true });
const inWords = () => page.evaluate(() => [document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable, getSelection()!.toString()] as const);
const STYLES = [
  { key: 'subtitle', label: 'Subtitle', preset: { style: { bold: true, pt: 13 } }, preview: { fontWeight: 700 } },
  { key: 'instruction', label: 'Instruction', preset: { style: { italic: true } }, preview: { fontStyle: 'italic' } },
] as const satisfies NamedStyle[];

await check('the font and its size: Escape gives the words back, selected as they were; a press elsewhere leaves them be', async () => {
  await show({ a: { value: sample(), ribbon: true } });
  const before = await valueOf();
  for (const [label, typed] of [['Font size', '18'], ['Font', 'Ari']] as const) {
    await focus('p2', 0, 12);
    await combo(label).click();
    await page.keyboard.type(typed);
    await page.keyboard.press('Escape');
    await settled();
    assert.deepEqual(await inWords(), [true, 'Cordialement'], label);
    // The next key is the words', not the field's.
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable), true, label);
  }
  assert.equal(await combo('Font size').inputValue(), '12');
  // Open, then a press outside the editor: closed, nothing set, the focus not taken back.
  await focus('p2', 0, 12);
  await combo('Font').click();
  await page.keyboard.type('Ari');
  await page.mouse.click(1390, 990);
  await settled();
  assert.equal(await page.locator('.ne-list').count(), 0);
  assert.equal((await inWords())[0], false);
  assert.deepEqual(await valueOf(), before);
});

await check('words typed in a field of the host’s: the tools for words are theirs, the paragraph’s are not, and the document’s come back after', async () => {
  await show({ a: { value: boxes(), ribbon: true, extended: true, hosted: true } });
  const ran = () => page.evaluate(() => window.page.places.a.ran);
  await page.locator('#a .ne-sheet .box-view').click({ position: { x: 2, y: 2 } });
  assert.deepEqual(await ribbon().locator('[role=tab][aria-selected=true]').innerText(), 'Box');
  const input = page.locator('#a .ne-sheet').getByLabel('Box label');
  await input.dblclick();
  // Home opens for its words, the box's tab still there; what is a paragraph's has nothing to act on.
  assert.equal(await ribbon().locator('[role=tab][aria-selected=true]').innerText(), 'Home');
  assert.ok((await tabs()).includes('Box'));
  for (const name of ['Bold', 'Strikethrough', 'Highlight: Yellow', 'Font colour: Dark red', 'Clear formatting', 'Copy', 'Format painter']) assert.ok(await tool(name).first().isEnabled(), name);
  for (const name of ['Bulleted list', 'Center', 'Increase indent']) assert.ok(!(await tool(name).first().isEnabled()), name);
  await tool('Bold').first().click();
  await tool('Highlight: Yellow').first().click();
  await tool('Font colour: Dark red').first().click();
  assert.equal(await active(), 'Box label', 'the field keeps the keyboard');
  assert.deepEqual(await ran(), ['{"toggle":"bold"}', '{"highlight":"yellow"}', '{"color":"c00000"}']);
  // A font chosen in its list, and the keyboard back in the field.
  await combo('Font').click();
  await page.keyboard.press('Control+a');
  await page.keyboard.type('Arial');
  await page.keyboard.press('Enter');
  assert.equal((await ran()).at(-1), '{"font":"Arial"}');
  assert.equal(await active(), 'Box label');
  assert.equal(await combo('Font').inputValue(), 'Arial');
  // Nothing of it is in the document or its steps.
  assert.deepEqual([await valueOf(), (await placeOf()).operations], [boxes(), []]);
  // Back in the document's words, they have the tools again.
  await focus('q', 0, 3);
  assert.ok(await tool('Center').first().isEnabled());
  await tool('Bold').first().click();
  assert.equal((await block('q')).runs?.[0]?.bold, true);
  assert.equal((await ran()).length, 4);
});

await check('Grow and Shrink: through Word’s sizes from the size drawn, inherited or set, in a title too', async () => {
  await show({ a: { value: sample(), ribbon: true } });
  await focus('p2', 0, 12);
  const sizes: string[] = [];
  for (let step = 0; step < 4; step++) { await tool('Larger text').first().click(); sizes.push(await combo('Font size').inputValue()); }
  await tool('Smaller text').first().click();
  sizes.push(await combo('Font size').inputValue());
  assert.deepEqual(sizes, ['14', '16', '18', '20', '18']);
  assert.deepEqual((await block('p2')).runs?.map(({ start, end, pt, size }) => ({ start, end, pt, size })), [{ start: 0, end: 12, pt: 18, size: undefined }]);
  // A title is drawn larger: it goes on from there.
  await focus('p1', 0, 6);
  assert.equal(await combo('Font size').inputValue(), '16');
  await tool('Larger text').first().click();
  assert.equal(await combo('Font size').inputValue(), '18');
});

await check('styles of paragraph: one replaces another, Normal takes back what they set, the rest stays, one step each; an empty line or cell types in the one chosen', async () => {
  const value = doc([
    text('p', ['Premier', ''], { runs: [{ start: 0, end: 7, color: 'c00000', underline: true }] }),
    { id: 'grid', kind: 'table', rows: [['', 'x']], align: ['left', 'left'], header: false } as TableBlock,
  ]);
  await show({ a: { value, ribbon: true, styles: STYLES } });
  const look = async () => (await block('p')).runs?.find((run) => run.start === 0);
  const pressed = () => ribbon().locator('.ne-tiles [aria-pressed=true]').innerText();
  await focus('p', 0, 7);
  await tile('Subtitle').click();
  assert.deepEqual([await pressed(), await look()], ['Subtitle', { start: 0, end: 7, color: 'c00000', underline: true, bold: true, pt: 13 }]);
  await tile('Normal').click();
  assert.deepEqual([await pressed(), await look()], ['Normal', { start: 0, end: 7, color: 'c00000', underline: true }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual([await pressed(), (await look())?.bold, (await look())?.pt], ['Subtitle', true, 13]);
  await tile('Title').click();
  assert.deepEqual([await pressed(), await look(), (await block('p')).layout?.[0]?.title], ['Title', { start: 0, end: 7, color: 'c00000', underline: true }, true]);
  await tile('Normal').click();
  assert.deepEqual([await pressed(), (await block('p')).layout ?? []], ['Normal', []]);
  // An empty line: no words to take it, the next ones typed do.
  await focus('p', 8);
  await tile('Instruction').click();
  assert.equal(await pressed(), 'Instruction');
  await page.keyboard.type('Consigne');
  assert.deepEqual((await block('p')).runs?.filter((run) => run.start >= 8), [{ start: 8, end: 16, italic: true }]);
  // An empty cell, the same.
  await select({ blockId: 'grid', cell: { row: 0, column: 0 }, start: 0, end: 0 });
  await tile('Subtitle').click();
  await page.keyboard.type('Ab');
  await select({ blockId: 'grid', cell: { row: 0, column: 0 }, start: 0, end: 2 });
  const { style } = (await stateOf()).text!;
  assert.deepEqual([style.bold, style.pt], [true, 13]);
});

await check('styles: a word of the writer’s own keeps its look; Enter at the end of a title goes on in Normal, in its middle a title on both sides; a style names the one after it', async () => {
  const styles: NamedStyle[] = [
    { key: 'subtitle', label: 'Subtitle', preset: { paragraph: { before: 12 }, style: { bold: true, pt: 13 } }, preview: { fontWeight: 700 }, next: 'instruction' },
    { key: 'instruction', label: 'Instruction', preset: { style: { italic: true } }, preview: { fontStyle: 'italic' }, next: 'instruction' },
  ];
  const value = doc([text('p', ['Lire le texte', 'Devoir'], { runs: [{ start: 0, end: 4, italic: true }], layout: [{ index: 1, title: true, align: 'center' }] })]);
  await show({ a: { value, ribbon: true, styles } });
  const pressed = () => ribbon().locator('.ne-tiles [aria-pressed=true]').innerText();
  // The italic word is the writer's: a subtitle, then Normal, leave it.
  await focus('p', 2);
  await tile('Subtitle').click();
  assert.deepEqual((await block('p')).runs?.filter((run) => run.start < 13).map(({ start, italic, bold }) => ({ start, italic, bold })), [{ start: 0, italic: true, bold: true }, { start: 4, italic: undefined, bold: true }]);
  // Enter at its end: the instruction it names next, in italics, without its spacing.
  await focus('p', 13);
  await page.keyboard.press('Enter');
  assert.equal(await pressed(), 'Instruction');
  await page.keyboard.type('Consigne');
  let now = await block('p');
  assert.deepEqual([now.paragraphs[1], now.layout?.find((item) => item.index === 1), now.runs?.find((run) => run.start === 14)?.italic], ['Consigne', undefined, true]);
  // Enter again: an instruction goes on as one.
  await page.keyboard.press('Enter');
  assert.equal(await pressed(), 'Instruction');
  await page.keyboard.press('Backspace');
  // Back through the steps: Enter into the next style is one of them.
  const back = async () => { await page.keyboard.press('Control+z'); return (await block('p')).paragraphs; };
  assert.deepEqual([await back(), await back(), await back(), await back()], [
    ['Lire le texte', 'Consigne', '', 'Devoir'], ['Lire le texte', 'Consigne', 'Devoir'], ['Lire le texte', '', 'Devoir'], ['Lire le texte', 'Devoir']]);
  assert.equal((await block('p')).layout?.[0]?.before, 12);
  // After a title, Normal, the centring the writer gave it going on; in its middle, a title on both sides.
  await focus('p', 20);
  await page.keyboard.press('Enter');
  assert.equal(await pressed(), 'Normal');
  now = await block('p');
  assert.deepEqual(now.layout?.filter((item) => item.index >= 1), [{ index: 1, title: true, align: 'center' }, { index: 2, align: 'center' }]);
  await page.keyboard.press('Control+z');
  await focus('p', 17);
  await page.keyboard.press('Enter');
  now = await block('p');
  assert.deepEqual([now.paragraphs.slice(1, 3), now.layout?.filter((item) => item.index >= 1)], [['Dev', 'oir'], [{ index: 1, title: true, align: 'center' }, { index: 2, title: true, align: 'center' }]]);
  assert.equal(await pressed(), 'Title');
});

// Where this page's ribbon puts the Clipboard away; the playground's, with more of its own, from 1024 px.
for (const width of [680, 768]) {
  await check(`a group put away at ${width} px: the menu of one of its tools opens in it, by pointer or keys, and a choice closes it as one step`, async () => {
    await page.setViewportSize({ width, height: 900 });
    try {
      await show({ a: { value: sample(), ribbon: true } });
      const before = await valueOf();
      await page.bringToFront();
      await page.evaluate(() => navigator.clipboard.writeText('collé'));
      const group = ribbon().getByRole('button', { name: 'Clipboard', exact: true });
      const choices = () => page.locator('.ne-popup.ne-menu [role=menuitem]:visible');
      const opened = async () => { await focus('p2', 12); if (await group.count()) await group.click(); };
      assert.equal(await group.count(), 1, 'the Clipboard group is put away');
      // By pointer.
      await opened();
      await ribbon().locator('[aria-label="Paste options"]').click();
      assert.deepEqual(await choices().allInnerTexts(), ['Keep the formatting', 'Match the destination formatting', 'Keep the text only']);
      await choices().filter({ hasText: 'Keep the text only' }).click();
      await page.waitForFunction(() => window.page.places.a.value.blocks.some((item) => item.kind === 'text' && item.paragraphs.join('').includes('collé')));
      assert.equal(await page.locator('.ne-popup').count(), 0, 'the group closed with the choice');
      await page.keyboard.press('Control+z');
      assert.deepEqual(await valueOf(), before, 'one step');
      // By keys: the arrow, then the menu's own.
      await opened();
      await ribbon().locator('[aria-label="Paste options"]').focus();
      await page.keyboard.press('Enter');
      await choices().first().waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('role')), 'menuitem');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForFunction(() => window.page.places.a.value.blocks.some((item) => item.kind === 'text' && item.paragraphs.join('').includes('collé')));
      assert.equal(await page.locator('.ne-popup').count(), 0);
      // Escape in its menu closes the menu, then the group.
      await opened();
      await ribbon().locator('[aria-label="Paste options"]').focus();
      await page.keyboard.press('Enter');
      await choices().first().waitFor();
      await page.keyboard.press('Escape');
      assert.deepEqual([await choices().count(), await page.locator('.ne-popup.ne-toolbar').count()], [0, 1]);
      await page.keyboard.press('Escape');
      assert.equal(await page.locator('.ne-popup').count(), 0);
    } finally {
      await page.setViewportSize({ width: 1400, height: 1000 });
    }
  });
}

for (const width of [360, 412]) {
  await check(`a phone ${width} px wide with its keyboard open: the font list over the keyboard, its last font reached by touch`, async () => {
    await page.setViewportSize({ width, height: 780 });
    const faked = await page.evaluate(() => {
      const fake = Object.assign(new EventTarget(), { covered: 0 });
      const sides: Record<string, () => number> = { height: () => innerHeight - fake.covered, width: () => innerWidth, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX, scale: () => 1 };
      for (const [key, get] of Object.entries(sides)) Object.defineProperty(fake, key, { get });
      try { Object.defineProperty(window, 'visualViewport', { get: () => fake, configurable: true }); } catch { return false; }
      (window as unknown as { keyboard: (tall: number) => void }).keyboard = (tall) => { fake.covered = tall; fake.dispatchEvent(new Event('resize')); };
      return window.visualViewport === (fake as unknown);
    });
    assert.equal(faked, true);
    try {
      const fonts = { 'Times New Roman': 'serif', Arial: 'sans-serif', Calibri: 'sans-serif', Cambria: 'serif', Georgia: 'serif', 'Comic Sans MS': 'cursive', 'Courier New': 'monospace', 'Traditional Arabic': 'serif', 'Simplified Arabic': 'sans-serif' };
      await show({ a: { value: writing(), ribbon: true, layout: 'fill', height: 780, fonts } });
      await dock().waitFor();
      await focus('w', 3);
      await page.evaluate(() => (window as unknown as { keyboard: (tall: number) => void }).keyboard(300));
      await settled();
      await dock().getByRole('button', { name: 'More' }).click();
      await drawer().locator('.ne-combo button').first().click();
      const list = page.locator('.ne-list');
      await list.waitFor();
      const seen = 780 - 300;
      const box = await list.evaluate((item) => { const { top, bottom } = item.getBoundingClientRect(); return { top, bottom }; });
      assert.ok(box.top >= 0 && box.bottom <= seen + 1, `the list from ${box.top} to ${box.bottom}, the keyboard from ${seen}`);
      const last = list.getByRole('option', { name: 'Simplified Arabic' });
      await last.scrollIntoViewIfNeeded();
      const end = await last.evaluate((item) => item.getBoundingClientRect().bottom);
      assert.ok(end <= seen + 1, `the last font at ${end}`);
      await last.click();
      assert.equal((await stateOf()).text?.style.font, 'Simplified Arabic', 'a caret: for the words typed next');
      await page.keyboard.type('ب');
      assert.ok((await block('w')).runs?.some((run) => run.font === 'Simplified Arabic'), 'the font chosen');
    } finally {
      await page.evaluate(() => { delete (window as { visualViewport?: unknown }).visualViewport; });
      await page.setViewportSize({ width: 1400, height: 1000 });
    }
  });
}

await check('writing and the A4 pages: in one long block, the paragraph read stays at the top, scrolled at once after a change of view included, nothing written', async () => {
  await page.setViewportSize({ width: 412, height: 780 });
  try {
    const long = doc([text('long', Array.from({ length: 100 }, (_, index) => `Paragraphe ${index + 1} avec du texte pour le devoir.`))]);
    await show({ a: { value: long, ribbon: true, layout: 'fill', height: 780, view: 'flow' } });
    const desk = page.locator('#a .ne-desk');
    const view = (next: 'flow' | 'pages') => page.evaluate((to) => window.page.places.a.setView(to), next);
    const topmost = () => page.evaluate(() => {
      const top = document.querySelector('#a .ne-desk')!.getBoundingClientRect().top;
      const first = Array.from(document.querySelectorAll('#a .ne-sheet [data-paragraph]')).find((item) => item.getBoundingClientRect().top >= top - 1)!;
      return Number(/\d+/u.exec(first.textContent!)![0]);
    });
    // Just after a change of view, while the pages would still be laid out: where the reader goes is kept.
    await view('pages');
    await settled();
    await view('flow');
    await settled();
    await desk.evaluate((item) => { item.scrollTop = 1060; });
    await settled(); await settled();
    const read = await topmost();
    assert.ok(read > 25, `${read}`);
    await view('pages');
    await page.waitForFunction(() => (window.page.places.a.editor.getState().pages ?? 0) > 1);
    await page.waitForTimeout(400);
    assert.ok(Math.abs(await topmost() - read) <= 2, `on the pages, ${await topmost()} for ${read}`);
    await view('flow');
    await page.waitForTimeout(400);
    assert.ok(Math.abs(await topmost() - read) <= 2, `written again, ${await topmost()} for ${read}`);
    assert.equal(await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.isContentEditable), false, 'focused');
    assert.deepEqual(await valueOf(), long);
  } finally {
    await page.setViewportSize({ width: 1400, height: 1000 });
  }
});

await check('an item’s number is as large as its first words, in their font, bold with them, in the same room: no word moves; in cells, in Arabic, in the preview and in print', async () => {
  const words = ['Seize points', 'Usuel', 'عنصر بالعربية', 'Petit', 'Grand pas'];
  const layout = words.map((_, index) => ({ index, list: index === 1 ? 'bullet' as const : 'number' as const }));
  const at = (index: number) => { const start = words.slice(0, index).join('\n').length + (index ? 1 : 0); return { start, end: start + words[index].length }; };
  const runs = [{ ...at(0), pt: 16, font: 'Courier New', bold: true as const }, { ...at(2), pt: 20 }, { ...at(3), pt: 7 }, { ...at(4), size: 'xlarge' as const }];
  const grid: TableBlock = { id: 'g', kind: 'table', header: false, align: ['left'], rows: [['Case']], formats: [{ row: 0, column: 0, runs: [{ start: 0, end: 4, pt: 16 }], layout: [{ index: 0, list: 'number' }] }] };
  const markers = (root: string) => page.evaluate((within) => Array.from(document.querySelectorAll<HTMLElement>(within + ' [data-marker]'), (item) => {
    const [own, mark] = [getComputedStyle(item), getComputedStyle(item, '::before')];
    return { size: parseFloat(mark.fontSize), weight: mark.fontWeight, font: mark.fontFamily.split(',')[0].replaceAll('"', ''), text: parseFloat(own.fontSize), width: parseFloat(mark.width), room: parseFloat(own.paddingInlineStart) };
  }), root);
  const sized = doc([text('p', words, { layout, runs }), grid]);
  await show({ a: { value: sized } });
  const drawn = await markers('#a .ne-sheet');
  const px = (pt: number) => (pt * 4) / 3;
  const near = (value: number, wanted: number, what: string) => assert.ok(Math.abs(value - wanted) < 0.1, `${what}: ${value} for ${wanted}`);
  assert.equal(drawn.length, 6);
  near(drawn[0].size, px(16), 'as its words');
  assert.equal(drawn[0].font, 'Courier New');
  assert.deepEqual(drawn.map(({ weight }) => weight), ['700', '400', '400', '400', '400', '400']);
  near(drawn[1].size, drawn[1].text, 'the text’s own');
  near(drawn[2].size, px(20), 'Arabic');
  near(drawn[3].size, drawn[3].text, 'never less than the text');
  assert.ok(drawn[4].size > drawn[4].text * 1.2, 'a step larger');
  near(drawn[5].size, px(16), 'in a cell');
  // The room it has is the text's, not its own: it ends before the words, whatever its size.
  for (const [index, { width, text: own, room }] of drawn.entries()) { near(width, own * (index === 5 ? 1.4 : 2.25), 'its room'); near(room, own * (index === 5 ? 1.9 : 2.8), 'its words’ place'); }
  // On its words' line: the same foot as a letter of theirs.
  const shot = await page.locator('#a .ne-sheet [data-block=p]').first().screenshot();
  if (process.env.MARK_SHOTS) await Bun.write(`${process.env.MARK_SHOTS}/marks.png`, shot);
  await paged();
  await showPages(sized);
  assert.deepEqual(await markers('.ne-pages'), drawn);
});

await check('indent lengths: on the paragraph’s sides in either direction, the first line apart, a list’s marker moved, in cells; the same pages written, read and printed; one command one undo step; pasted from Word as said', async () => {
  const long = 'Une ligne de devoir assez longue pour aller à la ligne plusieurs fois sur la page, avec des mots et encore des mots. '.repeat(2).trim();
  const arabic = 'هذا سطر طويل من الواجب يمتد على عدة أسطر في الصفحة مع كلمات كثيرة وكلمات أخرى أيضا. '.repeat(2).trim();
  const grid: TableBlock = { id: 'g', kind: 'table', header: false, align: ['left', 'left'], rows: [['Case\nretrait', 'b']], formats: [{ row: 0, column: 0, layout: [{ index: 1, indentStart: 9 }] }] };
  const said = [{ index: 0, indentStart: 54, indentEnd: 27, firstLine: -18 }, { index: 1, direction: 'rtl' as const, indentStart: 54, indentEnd: 27, firstLine: 18 }, { index: 2, list: 'bullet' as const, indentStart: 20, firstLine: -10 }, { index: 3, indent: 2 }];
  await show({ a: { value: doc([text('p', [long, arabic, long, 'Deux pas', 'Sans retrait'], { layout: said }), grid]) } });
  /** In CSS pixels of the sheet, whatever its zoom: each paragraph's box, its first and second lines' ends, its marker's place. */
  const geometry = () => page.evaluate(() => {
    const sheet = document.querySelector<HTMLElement>('#a .ne-sheet')!;
    const scale = sheet.getBoundingClientRect().width / sheet.offsetWidth;
    return Array.from(document.querySelectorAll<HTMLElement>('#a .ne-sheet [data-block=p] [data-paragraph]'), (paragraph) => {
      const box = paragraph.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(paragraph);
      const lines: { left: number; right: number; top: number }[] = [];
      for (const rect of range.getClientRects()) {
        if (!rect.width) continue;
        const line = lines.find((item) => Math.abs(item.top - rect.top) < 4);
        if (line) { line.left = Math.min(line.left, rect.left); line.right = Math.max(line.right, rect.right); } else lines.push({ left: rect.left, right: rect.right, top: rect.top });
      }
      const px = (value: number) => Math.round((value / scale) * 10) / 10;
      return { left: px(box.left), right: px(box.right), lines: lines.slice(0, 2).map((line) => [px(line.left), px(line.right)]), marker: parseFloat(getComputedStyle(paragraph, '::before').insetInlineStart) };
    });
  });
  const [p0, p1, p2, p3, plain] = await geometry();
  const near = (value: number, wanted: number, what: string) => assert.ok(Math.abs(value - wanted) <= 1, `${what}: ${value} for ${wanted}`);
  // A point is 4/3 of a pixel. From the left: the start 54 pt, the end 27 pt, the first line 18 pt out of the start.
  near(p0.left - plain.left, 72, 'start');
  near(plain.right - p0.right, 36, 'end');
  near(p0.lines[0][0] - p0.left, -24, 'hanging first line');
  near(p0.lines[1][0] - p0.left, 0, 'second line');
  // From the right in an Arabic line: its start on the right, its first line 18 pt further in.
  near(plain.right - p1.right, 72, 'Arabic start');
  near(p1.left - plain.left, 36, 'Arabic end');
  near(p1.right - p1.lines[0][1], 24, 'Arabic first line');
  near(p1.right - p1.lines[1][1], 0, 'Arabic second line');
  // A list's marker moves; its words begin where its other lines do.
  near(p2.marker, (-10 * 4) / 3, 'a list’s marker');
  near(p2.lines[0][0], p2.lines[1][0], 'a list’s lines');
  // An older step, as before: 1.27 cm each.
  near(p3.left - plain.left, 96, 'two steps');
  assert.equal(await field('g').locator('[data-paragraph]').nth(1).evaluate((item) => getComputedStyle(item).marginInlineStart), '12px');

  // Measured as drawn: an end indent makes more lines, more pages; the preview and the PDF count the same, every word where it was.
  const many = Array.from({ length: 40 }, (_, at) => `${at + 1}. ${long}`);
  await show({ a: { value: doc([text('m', many)]) } });
  await paged();
  const fewer = (await layoutOf()).pages.length;
  const indented = doc([text('m', many, { layout: many.map((_, index) => ({ index, indentStart: 36.5, indentEnd: 150, firstLine: -18.25 })) })]);
  await show({ a: { value: indented } });
  await page.waitForFunction((count) => (window.page.places.a.editor.getState().pages ?? 0) > count, fewer);
  await settled();
  const { pages, problems } = await layoutOf();
  assert.deepEqual(problems, []);
  assert.ok(pages.length > fewer, `${fewer} then ${pages.length} pages`);
  const written = await placesIn('.ne-sheet');
  await showPages(indented);
  await previewed(pages.length);
  samePlaces(written, await placesIn('.ne-pages'));
  assert.deepEqual(await page.evaluate(() => window.page.preview!.print()), []);
  const html = await printed();
  assert.match(html, /margin-inline: 36\.5pt 150pt; text-indent: -18\.25pt/u);
  // Where a page cuts a paragraph, its share on the next page begins no first line.
  assert.match(html, /<div data-paragraph="\d+" dir="ltr" style="margin-inline: 36\.5pt 150pt;">/u);
  const paper = await context.newPage();
  try {
    await paper.goto(server.url.href);
    await paper.setContent(html, { waitUntil: 'load' });
    await paper.evaluate(() => document.fonts.ready);
    assert.equal((await paper.pdf({ preferCSSPageSize: true })).toString('latin1').match(/\/Type \/Page\b/gu)?.length, pages.length);
  } finally { await paper.close(); }

  // One command over two paragraphs, undone as one; the indent button from a length to the next step; in cells the same.
  await show({ a: { value: doc([text('p', ['un', 'deux'], { layout: [{ index: 0, indent: 1 }] }), { ...grid, formats: undefined }]) } });
  await select(range(['p', 1], ['p', 5]));
  await page.evaluate(() => window.page.places.a.editor.format({ paragraph: { indentStart: 20, firstLine: -20 } }));
  assert.deepEqual((await block('p')).layout, [{ index: 0, indentStart: 20, firstLine: -20 }, { index: 1, indentStart: 20, firstLine: -20 }]);
  near(await field('p').locator('[data-paragraph]').first().evaluate((item) => parseFloat(getComputedStyle(item).textIndent)), (-20 * 4) / 3, 'drawn at once');
  await page.evaluate(() => window.page.places.a.editor.format({ indent: 1 }));
  assert.deepEqual((await block('p')).layout, [{ index: 0, indent: 1, firstLine: -20 }, { index: 1, indent: 1, firstLine: -20 }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await block('p')).layout, [{ index: 0, indentStart: 20, firstLine: -20 }, { index: 1, indentStart: 20, firstLine: -20 }]);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await block('p')).layout, [{ index: 0, indent: 1 }]);
  await select({ blockId: 'g', cells: { row: 0, column: 0, rows: 1, columns: 2 } });
  await page.evaluate(() => window.page.places.a.editor.format({ paragraph: { indentEnd: 9, firstLine: 9 } }));
  assert.deepEqual((await block<TableBlock>('g')).formats, [{ row: 0, column: 0, layout: [{ index: 0, indentEnd: 9, firstLine: 9 }, { index: 1, indentEnd: 9, firstLine: 9 }] }, { row: 0, column: 1, layout: [{ index: 0, indentEnd: 9, firstLine: 9 }] }]);
  await page.keyboard.press('Control+z');
  assert.equal((await block<TableBlock>('g')).formats, undefined);

  // Pasted from Word: as said, never rounded to a step; a whole step as one; the paragraph pasted in keeps its own.
  await show({ a: { value: doc([text('p', ['x'])]) } });
  await focus('p', 1);
  await paste({
    'text/html': '<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><p class=MsoNormal>Un</p><p class=MsoNormal style="margin-left:35.45pt;margin-right:14.2pt;text-indent:-17.7pt">Deux</p><p class=MsoNormal style="margin-left:1.27cm">Trois</p><p class=MsoNormal dir=rtl style="margin-right:36pt;text-indent:18pt">أربعة</p></body></html>',
    'text/plain': 'Un\nDeux\nTrois\nأربعة',
  });
  assert.deepEqual((await block('p')).layout?.map(({ index, indent, indentStart, indentEnd, firstLine }) => ({ index, indent, indentStart, indentEnd, firstLine })), [
    { index: 1, indent: undefined, indentStart: 35.45, indentEnd: 14.2, firstLine: -17.7 }, { index: 2, indent: 1, indentStart: undefined, indentEnd: undefined, firstLine: undefined }, { index: 3, indent: 1, indentStart: undefined, indentEnd: undefined, firstLine: 18 },
  ]);
});

await check('tabs at their stops, as Word: from, around, up to and on its decimal sign; the default ones past them; a hanging indent’s; an Arabic line’s from its right; leaders and bars; after typing, at any zoom, and printed', async () => {
  const value = doc([text('t', ['Nom\tPrénom', 'a\tCentre', '\tFin', 'Total\t12,50', 'x\ty', '1.\tSuite', 'الاسم\tاللقب', 'barre'], { layout: [
    { index: 0, tabs: [{ at: 72, kind: 'start', leader: 'dot' }] },
    { index: 1, tabs: [{ at: 200, kind: 'center' }] },
    { index: 2, tabs: [{ at: 400, kind: 'end' }] },
    { index: 3, tabs: [{ at: 300, kind: 'decimal' }] },
    { index: 5, indentStart: 54, firstLine: -54 },
    { index: 6, direction: 'rtl', tabs: [{ at: 72, kind: 'start' }] },
    { index: 7, tabs: [{ at: 100, kind: 'bar' }] },
  ] })]);
  /** Where the words after each paragraph's last tab stand, in points from the writing room's start in the paragraph's direction; the comma's start, and the bar's. */
  const places = () => page.evaluate(() => {
    const field = document.querySelector<HTMLElement>('#a .ne-sheet [data-block="t"]')!;
    const room = field.getBoundingClientRect();
    const point = (96 / 72) * (room.width / field.offsetWidth);
    return Array.from(field.querySelectorAll<HTMLElement>(':scope > [data-paragraph]'), (paragraph) => {
      const rightToLeft = getComputedStyle(paragraph).direction === 'rtl';
      const from = (x: number) => (rightToLeft ? room.right - x : x - room.left) / point;
      const bar = paragraph.querySelector('.ne-tab-bar')?.getBoundingClientRect();
      const tabs = paragraph.querySelectorAll('.ne-tab');
      if (!tabs.length) return { bar: bar && from(bar.left) };
      const after = document.createRange();
      after.setStartAfter(tabs[tabs.length - 1]);
      after.setEnd(paragraph, paragraph.childNodes.length);
      const boxes = Array.from(after.getClientRects()).filter((box) => box.width);
      const [left, right] = [Math.min(...boxes.map((box) => box.left)), Math.max(...boxes.map((box) => box.right))];
      const [start, end] = rightToLeft ? [from(right), from(left)] : [from(left), from(right)];
      const words = Array.from(paragraph.querySelectorAll('[data-offset]')).find((span) => span.textContent!.includes(','))?.firstChild;
      let comma: number | undefined;
      if (words) { const sign = document.createRange(); sign.setStart(words, words.textContent!.indexOf(',')); sign.setEnd(words, words.textContent!.indexOf(',') + 1); comma = from(sign.getBoundingClientRect().left); }
      return { start, end, comma, leader: (tabs[0] as HTMLElement).dataset.leader };
    });
  });
  const near = (actual: number | undefined, expected: number, what: string) => assert.ok(actual !== undefined && Math.abs(actual - expected) < 1, `${what}: ${actual} for ${expected}`);
  const expect = async (zoom: string) => {
    const [from, around, upTo, decimal, defaults, hanging, arabic, bar] = await places();
    near(from.start, 72, `${zoom} from its stop`);
    assert.equal(from.leader, 'dot');
    near(((around.start ?? 0) + (around.end ?? 0)) / 2, 200, `${zoom} around its stop`);
    near(upTo.end, 400, `${zoom} up to its stop`);
    near(decimal.comma, 300, `${zoom} its decimal sign on its stop`);
    near(defaults.start, 36, `${zoom} the next default stop`);
    near(hanging.start, 54, `${zoom} the hanging indent's stop`);
    near(arabic.start, 72, `${zoom} from its right`);
    near(bar.bar, 100, `${zoom} the bar`);
  };
  await show({ a: { value } });
  await settled();
  await expect('100%');
  // Words typed before a tab: what follows it stays at its stop.
  await focus('t', 0);
  await page.keyboard.type('Le ');
  await settled();
  assert.equal((await block('t')).paragraphs[0], 'Le Nom\tPrénom');
  near((await places())[0].start, 72, 'after typing');
  await show({ a: { value, zoom: 1.5 } });
  await settled();
  // Drawn half as large again: the stops with it.
  const scale = await field('t').evaluate((item) => item.getBoundingClientRect().width / (item as HTMLElement).offsetWidth);
  assert.ok(Math.abs(scale - 1.5) < 0.01, `zoom ${scale}`);
  await expect('150%');
  // Printed as drawn: the tab as wide.
  await show({ a: { value } });
  await settled();
  const drawn = await page.locator('#a .ne-sheet [data-block="t"] .ne-tab').first().evaluate((tab) => tab.style.width);
  await page.evaluate(() => void window.page.places.a.editor.print());
  const sent = await printed();
  assert.ok(Number.parseFloat(drawn) > 40, drawn);
  assert.ok(sent.includes(`width: ${drawn}`), 'printed as wide');
});

await check('a host’s mark of a paragraph: at its first line’s end, its words clear of it, either way; typed, copied, previewed and printed', async () => {
  const long = 'Observe la figure puis écris la réponse sur les lignes, sans oublier les unités de chaque mesure. '.repeat(3).trim();
  const noted = (index: number, value: number) => ({ index, annotations: { 'sample.mark': value } });
  const value = doc([
    text('t', [long, 'Sans marque', 'احسب المجموع'], { layout: [noted(0, 2), noted(2, 1)] }),
  ]);
  await show({ a: { value, noted: true } });
  await settled();
  const marks = (root: string) => page.evaluate((within) => Array.from(document.querySelectorAll<HTMLElement>(`${within} [data-note]`), (item) => {
    const range = document.createRange();
    range.selectNodeContents(item);
    const box = item.getBoundingClientRect();
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
    const rtl = getComputedStyle(item).direction === 'rtl';
    // The words' nearest reach to the edge the mark stands at.
    const clear = rtl ? Math.min(...rects.map((rect) => rect.left)) - box.left : box.right - Math.max(...rects.map((rect) => rect.right));
    // In the sheet's own pixels: it may be seen smaller. A space at a line's end hangs past it, as anywhere.
    const scale = box.width / item.offsetWidth;
    return { note: item.dataset.note, drawn: getComputedStyle(item, '::after').content, rtl, clear: clear / scale > 48, height: item.offsetHeight, words: item.textContent };
  }), root);
  const seen = await marks('#a .ne-sheet');
  assert.deepEqual(seen.map(({ note, drawn, rtl, clear }) => [note, drawn, rtl, clear]), [['(2 t0)', '"(2 t0)"', false, true], ['(1 t2)', '"(1 t2)"', true, true]]);
  // No part of the words, typed in or copied.
  await focus('t', long.length);
  await page.keyboard.type(' ok');
  assert.equal((await block('t')).paragraphs[0], `${long} ok`);
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  const copied = await page.evaluate(async () => { const [item] = await navigator.clipboard.read(); return `${await (await item.getType('text/plain')).text()}`; });
  assert.ok(copied.includes('Sans marque'));
  assert.doesNotMatch(copied, /\(2 t0\)/u);
  // Printed with it, and on the pages alone as on the sheet.
  assert.equal(await page.evaluate(() => window.page.places.a.editor.print()), true);
  assert.match(await printed(), /data-note="\(2 t0\)"/u);
  await page.evaluate((given) => window.page.showPages({ value: JSON.parse(given), noted: true }), JSON.stringify(value));
  await page.waitForFunction(() => document.querySelectorAll('#preview .ne-page [data-note]').length === 2);
  assert.deepEqual((await marks('#preview .ne-page')).map(({ note, clear, height }) => [note, clear, height]), seen.map(({ note, clear, height }) => [note, clear, height]));
  // None asked for, none drawn.
  await show({ a: { value } });
  assert.equal(await page.locator('#a [data-note]').count(), 0);
});

const react = await page.evaluate(() => window.page.react);
await browser.close();
await server.stop(true);
console.log(`\n${passed} passed, ${failed.length} failed, with React ${react}`);
process.exit(failed.length ? 1 : 0);
