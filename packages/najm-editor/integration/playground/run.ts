/**
 * The editor in the Najm playground under Next.js: its pages `/editor` and
 * `/editor/invoice`, served by a playground already started, in development
 * (`bun run playground:next`) or for production (`bun run playground:next:prod`).
 *
 *   bun packages/najm-editor/integration/playground/run.ts [--url http://127.0.0.1:3000]
 *
 * It checks the client boundary (drawn on the server, then taken over), two
 * editors, the first press and keys, a phone's width, and that the styles the
 * page was built with touch nothing outside an editor.
 */
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const at = process.argv.indexOf('--url');
const base = (at < 0 ? 'http://127.0.0.1:3000' : process.argv[at + 1]).replace(/\/$/u, '');
const browser = await chromium.launch();
const notes = new Set<string>();
let failed = 0;
async function check(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok    ${name}`); } catch (error) { failed++; console.log(`FAIL  ${name}\n${error instanceof Error ? error.message : error}`); }
}
async function open(path: string, width = 1400) {
  const context = await browser.newContext({ viewport: { width, height: 950 } });
  await context.addInitScript(() => { if (window !== window.top) window.print = () => { (window.top as Window & { sent?: string }).sent = document.documentElement.outerHTML; window.dispatchEvent(new Event('afterprint')); }; });
  const page = await context.newPage();
  const noise: string[] = [];
  page.on('console', (message) => {
    const text = message.text();
    if (message.type() !== 'error' || /WebSocket|_next\/hmr|webpack-hmr|api\/theme/u.test(text)) return;
    // Known in the playground, not in the editor: now and then the tree above a page hydrates
    // differently (an id drawn at the top of the page moves too), and every id below it moves.
    if (/^A tree hydrated but some attributes/u.test(text) && /_R_\w+_/u.test(text)) { notes.add('the playground hydrated the tree above a page differently (ids above the editor moved)'); return; }
    noise.push(text);
  });
  page.on('pageerror', (error) => noise.push(String(error)));
  await page.goto(`${base}${path}`, { waitUntil: 'networkidle', timeout: 180_000 });
  return { page, noise, close: () => context.close() };
}

await check('drawn on the server, then taken over in the browser', async () => {
  for (const path of ['/editor', '/editor/invoice']) {
    const html = await (await fetch(`${base}${path}`)).text();
    assert.match(html, /class="najm-editor/u, `${path} has the editor in its first HTML`);
  }
  const { page, noise, close } = await open('/editor');
  assert.equal(await page.locator('.ne-sheet').count(), 2);
  assert.equal(await page.locator('[contenteditable=true]').count() > 0, true, 'it can be written in');
  assert.deepEqual(noise, []);
  await close();
});

await check('two editors: the first press writes in the one pressed, each keeps its keys', async () => {
  const { page, noise, close } = await open('/editor');
  const [one, two] = [page.locator('section[aria-label="letter-1"]'), page.locator('section[aria-label="letter-2"]')];
  const before = await two.locator('.ne-sheet').innerText();
  const field = one.locator('.ne-sheet .ne-text').first();
  await field.click();
  await page.keyboard.press('Control+End');
  await page.keyboard.type(' Écrit ici.');
  assert.match(await one.locator('.ne-sheet').innerText(), /Écrit ici\./u);
  assert.equal(await two.locator('.ne-sheet').innerText(), before);
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('Control+b');
  assert.ok(await one.locator('.ne-sheet').evaluate((sheet) => Array.from(sheet.querySelectorAll('*')).some((item) => item.textContent?.includes('Écrit ici') && Number(getComputedStyle(item).fontWeight) >= 700)), 'bold by its key');
  await page.keyboard.press('Control+z');
  await page.keyboard.press('Control+z');
  assert.doesNotMatch(await one.locator('.ne-sheet').innerText(), /Écrit ici/u);
  assert.equal(await two.locator('.ne-sheet').innerText(), before);
  assert.deepEqual(noise, []);
  await close();
});

await check('on a phone: its bar and its ribbon fit the screen', async () => {
  for (const path of ['/editor', '/editor/invoice']) {
    const { page, noise, close } = await open(path, 375);
    await page.locator('.ne-sheet[data-view=flow]').first().waitFor();
    if (path.endsWith('invoice')) await page.locator('.ne-ribbon select.ne-tab-list').waitFor();
    else assert.ok(await page.locator('.ne-toolbar').count() > 0);
    const field = page.locator('.ne-sheet .ne-text').first();
    await field.tap().catch(() => field.click());
    await page.keyboard.type('x');
    assert.deepEqual(noise, []);
    await close();
  }
});

await check('the styles touch nothing outside an editor', async () => {
  const { page, close } = await open('/editor/invoice');
  // The page's own stylesheet may style its own block: what it names is not the package's.
  const own = ['invoice-total', 'data-type="invoice.total"'];
  const outside = await page.evaluate((own) => {
    const wrong: string[] = [];
    const walk = (rules: CSSRuleList) => {
      for (const rule of Array.from(rules)) {
        if (rule instanceof CSSStyleRule && /(^|[\s,>+~(])\.ne-|najm-editor/u.test(rule.selectorText)) {
          const parts: string[] = [];
          let depth = 0, start = 0;
          for (let i = 0; i < rule.selectorText.length; i++) {
            const c = rule.selectorText[i];
            if (c === '(') depth++;
            else if (c === ')') depth--;
            else if (c === ',' && depth === 0) { parts.push(rule.selectorText.slice(start, i)); start = i + 1; }
          }
          parts.push(rule.selectorText.slice(start));
          for (const part of parts.map((item) => item.trim())) if (!part.includes('.najm-editor') && !part.startsWith('.ne-print-frame') && !own.some((name) => part.includes(name))) wrong.push(part);
        } else if ('cssRules' in rule) walk((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of Array.from(document.styleSheets)) { try { walk(sheet.cssRules); } catch { /* another origin */ } }
    return wrong;
  }, own);
  assert.deepEqual(outside, []);
  await close();
});

await check('the invoice block: its action, one step back, and on paper', async () => {
  const { page, noise, close } = await open('/editor/invoice');
  const sheet = page.locator('.ne-sheet');
  const tool = (name: string) => page.locator('.ne-ribbon .ne-panel').getByRole('button', { name, exact: true });
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Insert' }).click();
  await sheet.getByText('Payment within 30 days').click();
  await tool('Invoice total').click();
  assert.equal(await sheet.locator('.invoice-total').count(), 2);
  await tool('Undo').click();
  assert.equal(await sheet.locator('.invoice-total').count(), 1);
  await sheet.getByText('Payment within 30 days').click();
  await page.keyboard.press('Control+p');
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  assert.match(await page.evaluate(() => (window as unknown as { sent: string }).sent), /class="invoice-total"/u);
  assert.deepEqual(noise, []);
  await close();
});

await browser.close();
for (const note of notes) console.log(`note  ${note}`);
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
