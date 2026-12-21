/**
 * The editor in the Najm playground under Next.js: its pages `/editor` and
 * `/editor/invoice`, served by a playground already started, in development
 * (`bun run playground:next`) or for production (`bun run playground:next:prod`).
 *
 *   bun packages/najm-editor/integration/playground/run.ts [--url http://127.0.0.1:3000]
 *
 * It checks the client boundary (drawn on the server, then taken over), two
 * editors, the first press and keys, a phone's width, that the styles the
 * page was built with touch nothing outside an editor, and the writing screen
 * (`/editor/write`) on a phone with its keyboard open and at a tablet's widths.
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
    if (path.endsWith('invoice')) await page.locator('.ne-dock select.ne-tab-list').waitFor();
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

/** A phone's own visual viewport, which a keyboard can cover: `keyboard(px)` opens one of that height. */
const KEYBOARD = () => {
  const fake = Object.assign(new EventTarget(), { covered: 0 });
  const sides: Record<string, () => number> = { height: () => innerHeight - fake.covered, width: () => innerWidth, offsetTop: () => 0, offsetLeft: () => 0, pageTop: () => scrollY, pageLeft: () => scrollX, scale: () => 1 };
  for (const [key, get] of Object.entries(sides)) Object.defineProperty(fake, key, { get });
  Object.defineProperty(window, 'visualViewport', { get: () => fake, configurable: true });
  (window as unknown as { keyboard: (tall: number) => void }).keyboard = (tall) => { fake.covered = tall; fake.dispatchEvent(new Event('resize')); };
};

/** A step that says which it was when it fails. */
async function step<T>(name: string, run: Promise<T>) {
  try { return await run; } catch (error) { throw new Error(`${name}: ${error instanceof Error ? error.message.split('\n')[0] : error}`); }
}

async function writing(width: number, height: number, locale = 'fr', phone = true) {
  const context = await browser.newContext({ viewport: { width, height }, ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await context.addInitScript(([l]) => { localStorage.setItem('najm-write:settings', JSON.stringify({ id: 'sample', theme: 'light', locale: l })); }, [locale]);
  if (phone) await context.addInitScript(KEYBOARD);
  const page = await context.newPage();
  const noise: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error' && !/WebSocket|_next\/hmr|webpack-hmr|api\/theme/u.test(message.text())) noise.push(message.text()); });
  page.on('pageerror', (error) => noise.push(String(error)));
  await page.goto(`${base}/editor/write`, { waitUntil: 'networkidle', timeout: 180_000 });
  await page.locator('.ne-sheet').waitFor();
  // Next's own badge in development stands over the corner of the page.
  await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  return { page, noise, close: () => context.close() };
}

for (const width of [360, 412]) {
  await check(`writing on a phone ${width} px wide: type, right to left, a picture, a cell, undo, A4 and back`, async () => {
    const { page, noise, close } = await writing(width, 780);
    const dock = page.locator('.ne-dock');
    const sheet = page.locator('.ne-sheet');
    const kept = () => page.evaluate(() => localStorage.getItem('najm-write:doc:sample'));
    await sheet.getByText('Je pose et j’effectue les opérations suivantes.').tap();
    await page.keyboard.press('End');
    await page.keyboard.type(' Écrit au téléphone.');
    // The keyboard opens: the tools stand over it, the line over them.
    await page.evaluate(() => (window as unknown as { keyboard: (tall: number) => void }).keyboard(300));
    await page.waitForTimeout(200);
    const [foot, top, line] = await page.evaluate(() => {
      const tools = document.querySelector('.ne-dock')!.getBoundingClientRect();
      const range = getSelection()!.getRangeAt(0).getBoundingClientRect();
      return [tools.bottom, tools.top, range.bottom];
    });
    assert.ok(Math.abs(foot - (780 - 300)) <= 1 && line <= top, `${foot} ${top} ${line}`);
    // The next paragraph, right to left.
    await page.keyboard.press('Enter');
    await dock.getByRole('button', { name: 'Plus' }).tap();
    await dock.getByRole('tab', { name: 'Paragraphe' }).tap();
    await dock.getByRole('button', { name: 'De droite à gauche' }).tap();
    await dock.getByRole('button', { name: 'Fermer' }).tap();
    await page.keyboard.type('مرحبا بكم');
    const arabic = await sheet.getByText('مرحبا بكم').evaluate((item) => getComputedStyle(item.closest('[dir], p, div')!).direction);
    assert.equal(arabic, 'rtl');
    assert.equal(await sheet.getByText('Écrit au téléphone.').evaluate((item) => getComputedStyle(item).direction), 'ltr', 'the paragraph before stays as it was');
    // A picture, from a file.
    const pictures = await sheet.locator('img').count();
    await dock.getByRole('button', { name: 'Insérer' }).tap();
    const asked = page.waitForEvent('filechooser');
    await dock.getByRole('button', { name: 'Insérer une image' }).tap();
    await (await asked).setFiles({ name: 'a.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAYAAACddGYaAAAAEUlEQVR4nGM4YWPzH4YZkDkArV0Ne3wTlfEAAAAASUVORK5CYII=', 'base64') });
    await step('the picture', page.waitForFunction((count) => document.querySelectorAll('.ne-sheet img').length > count, pictures));
    // A cell, then undone.
    const cell = sheet.locator('[data-block="ex1-table"] [data-cell="1:1"]');
    await cell.tap();
    await page.keyboard.type('312');
    await step('typed in the cell', page.waitForFunction(() => document.querySelector('.ne-sheet [data-block="ex1-table"] [data-cell="1:1"]')!.textContent!.includes('312')));
    await dock.getByRole('button', { name: 'Annuler' }).tap();
    await step('undone', page.waitForFunction(() => !document.querySelector('.ne-sheet [data-block="ex1-table"] [data-cell="1:1"]')!.textContent!.includes('312')));
    // A word selected, then the A4 pages and back: the same word, the same pages, nothing saved by looking.
    await sheet.getByText('Écrit au téléphone.').dblclick({ position: { x: 4, y: 8 } });
    const word = await page.evaluate(() => getSelection()!.toString());
    assert.ok(word.trim().length > 1, word);
    await page.waitForTimeout(1200);
    const before = await kept();
    const views = page.locator('.ne-below');
    await views.getByRole('button', { name: 'Aperçu A4' }).tap();
    await page.locator('.ne-sheet[data-view=pages]').waitFor();
    await step('the pages', page.waitForFunction(() => document.querySelectorAll('.ne-bands .ne-edge').length > 0));
    const pages = await page.locator('.ne-bands .ne-edge').count();
    await views.getByRole('button', { name: 'Écriture' }).tap();
    await page.locator('.ne-sheet[data-view=flow]').waitFor();
    assert.equal(await page.evaluate(() => getSelection()!.toString()), word, 'the same words selected');
    await views.getByRole('button', { name: 'Aperçu A4' }).tap();
    await step('the pages again', page.waitForFunction(() => document.querySelectorAll('.ne-bands .ne-edge').length > 0));
    assert.equal(await page.locator('.ne-bands .ne-edge').count(), pages);
    await page.waitForTimeout(1200);
    assert.equal(await kept(), before, 'looking saved nothing');
    assert.ok(before?.includes('Écrit au téléphone.') && before.includes('مرحبا بكم'), 'what was written is kept');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    assert.deepEqual(noise, []);
    await close();
  });
}

for (const width of [768, 1024]) {
  await check(`${width} px wide: groups folded in order, French names whole, Arabic menus mirrored`, async () => {
    for (const locale of ['fr', 'ar']) {
      const { page, noise, close } = await writing(width, 800, locale, false);
      const ribbon = page.locator('.ne-ribbon');
      await ribbon.locator('.ne-panel').waitFor();
      assert.equal(await page.locator('.ne-dock').count(), 0, 'the ribbon, not the phone’s tools');
      const clipped = await ribbon.locator('.ne-group-name, .ne-group[data-folded] > button span, [role=tab]').evaluateAll((all) => all.filter((item) => item.scrollWidth > item.clientWidth + 1).map((item) => item.textContent));
      assert.deepEqual(clipped, [], `${locale}: names cut`);
      const rows = await ribbon.locator('.ne-panel').evaluate((panel) => panel.scrollHeight <= panel.clientHeight + 1);
      assert.equal(rows, true, `${locale}: two rows, not three`);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      const folded = ribbon.locator('.ne-group[data-folded] > button');
      if (width === 768) assert.ok(await folded.count() > 0, 'some put away at 768');
      if (await folded.count()) {
        await folded.first().click();
        const [button, popup] = await Promise.all([folded.first().evaluate((item) => item.getBoundingClientRect().toJSON()), ribbon.locator('.ne-popup').evaluate((item) => item.getBoundingClientRect().toJSON())]);
        assert.ok(popup.left >= 0 && popup.right <= width, `${locale}: inside the window`);
        if (locale === 'ar') assert.ok(Math.abs(popup.right - button.right) <= 2, `mirrored: ${popup.right} ${button.right}`);
        else assert.ok(Math.abs(popup.left - button.left) <= 2, `${popup.left} ${button.left}`);
        await page.keyboard.press('Escape');
      }
      assert.deepEqual(noise, []);
      await close();
    }
  });
}

await browser.close();
for (const note of notes) console.log(`note  ${note}`);
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
