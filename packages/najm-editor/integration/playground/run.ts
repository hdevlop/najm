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
 * (`/editor/write`) on a phone with its keyboard open and at a tablet's widths,
 * and its File menu with a Word file written in Word (`test/fixtures/w3-word.docx`).
 * `--word <folder>`: the copy saved for Word is kept there, to be opened in Word.
 */
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const at = process.argv.indexOf('--url');
const base = (at < 0 ? 'http://127.0.0.1:3000' : process.argv[at + 1]).replace(/\/$/u, '');
const keepAt = process.argv.indexOf('--word');
const keepIn = keepAt < 0 ? null : process.argv[keepAt + 1];
const browser = await chromium.launch();
const notes = new Set<string>();
let failed = 0;
async function check(name: string, body: () => Promise<void>) {
  if (process.env.ONLY && !name.includes(process.env.ONLY)) return;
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
  // With the ribbon, Ctrl+P shows the pages first.
  await page.keyboard.press('Control+p');
  await page.getByRole('dialog', { name: 'Print preview' }).getByRole('button', { name: 'Print', exact: true }).click();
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

async function writing(width: number, height: number, locale = 'fr', phone = true, id = 'sample') {
  const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'], ...(phone ? { hasTouch: true, isMobile: true } : {}) });
  await context.addInitScript(([l, i]) => { if (!sessionStorage.getItem('set')) { sessionStorage.setItem('set', '1'); localStorage.setItem('najm-write:settings', JSON.stringify({ id: i, theme: 'light', locale: l })); } }, [locale, id]);
  if (phone) await context.addInitScript(KEYBOARD);
  await context.addInitScript(() => { if (window !== window.top) window.print = () => { (window.top as Window & { sent?: string }).sent = document.documentElement.outerHTML; window.dispatchEvent(new Event('afterprint')); }; });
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
      const { page, noise, close } = await writing(width, 800, locale, false, `folded-${locale}`);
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
      if (locale === 'fr') {
        // The Paste choices, in the Clipboard group put away: opened in it, chosen, as one step.
        const sheet = page.locator('.ne-sheet');
        await sheet.click();
        await page.keyboard.type('texte');
        await page.waitForFunction(() => document.querySelector('.ne-strip [role=status]')?.textContent === 'Enregistré', null, { timeout: 10_000 });
        await page.evaluate(() => navigator.clipboard.writeText(' collé'));
        const group = ribbon.getByRole('button', { name: 'Presse-papiers', exact: true });
        assert.equal(await group.count(), 1, 'the Clipboard group put away');
        await group.click();
        await ribbon.locator('[title="Options de collage"]').click();
        const choices = page.locator('.ne-popup.ne-menu [role=menuitem]:visible');
        assert.deepEqual(await choices.allInnerTexts(), ['Conserver la mise en forme', 'Fusionner avec la mise en forme de destination', 'Conserver uniquement le texte']);
        await choices.filter({ hasText: 'Conserver uniquement le texte' }).click();
        await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.includes('texte collé'));
        assert.equal(await page.locator('.ne-popup').count(), 0, 'closed with the choice');
        await page.keyboard.press('Control+z');
        await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.trim() === 'texte');
      }
      assert.deepEqual(noise, []);
      await close();
    }
  });
}

const FIXTURES = new URL('../../test/fixtures/', import.meta.url);
const fixture = (name: string) => readFileSync(new URL(name, FIXTURES));

await check('the File menu and Word: a file written in Word looked at, cancelled, then put in its place; a paste, a table, a picture, a copy for Word read again; nothing sent anywhere', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false, 'w3');
  const sheet = page.locator('.ne-sheet');
  const ribbon = page.locator('.ne-ribbon');
  /** The document as kept by the page, once it is saved. */
  const kept = async () => {
    await page.waitForFunction(() => /Enregistré/u.test(document.querySelector('.ne-strip')!.textContent!), null, { timeout: 10_000 });
    const text = await page.evaluate(() => localStorage.getItem('najm-write:doc:w3'));
    return JSON.parse(JSON.parse(text!).text) as { blocks: { id: string; kind: string; paragraphs?: string[]; rows?: string[][]; merges?: unknown[]; layout?: { index: number; list?: string; direction?: string }[]; runs?: { start: number; end: number; underline?: true; bold?: true }[]; width?: number }[] };
  };
  const words = async () => (await kept()).blocks.flatMap((block) => block.paragraphs ?? block.rows?.flat() ?? []).join('\n');
  // Everything the page asks of a server from here: none takes the document, none goes elsewhere.
  const asked: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() !== 'GET' || request.postData() || url.origin !== new URL(base).origin) asked.push(`${request.method()} ${request.url()}`);
  });
  const menu = async (item: string | RegExp) => {
    await ribbon.getByRole('button', { name: 'Fichier' }).click();
    await page.getByRole('menu', { name: 'Fichier' }).getByRole('menuitem', { name: item }).click();
  };
  const openWord = async (file: { name: string; mimeType: string; buffer: Buffer }) => {
    const chooser = page.waitForEvent('filechooser');
    await menu(/Ouvrir un fichier Word/u);
    await (await chooser).setFiles(file);
  };
  const docx = { name: 'w3-word.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: fixture('w3-word.docx') };

  await step('a draft', (async () => {
    await sheet.click();
    await page.keyboard.type('Brouillon à garder.');
    assert.match(await words(), /^Brouillon à garder\.$/u);
  })());
  const draft = await kept();

  await step('a Word file looked at, then cancelled: the draft as it was', (async () => {
    await openWord(docx);
    const dialog = page.getByRole('dialog', { name: /Ouvrir · w3-word\.docx/u });
    await dialog.waitFor();
    await dialog.getByText('Contrôle de mathématiques').first().waitFor();
    assert.match(await dialog.innerText(), /الكمية[\s\S]*Cahier/u);
    assert.match(await dialog.innerText(), /Rien n’est perdu|Laissé de côté|À vérifier|Conservé autrement/u);
    await dialog.getByRole('button', { name: 'Annuler' }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.deepEqual(await kept(), draft);
  })());

  await step('then put in its place: its heading, lists, Arabic, equation, table and picture, one step to undo', (async () => {
    await openWord(docx);
    const dialog = page.getByRole('dialog', { name: /Ouvrir · w3-word\.docx/u });
    await dialog.getByRole('button', { name: 'Remplacer le document' }).click();
    await dialog.waitFor({ state: 'detached' });
    await page.getByRole('status').filter({ hasText: 'Document remplacé' }).waitFor();
    const { blocks } = await kept();
    const text = await words();
    for (const part of ['Contrôle de mathématiques', 'Premier point', 'Question deux', 'أجب عن الأسئلة التالية.', 'Article', 'الكمية', 'Fin du devoir.']) assert.ok(text.includes(part), `${part} is missing: ${text}`);
    const layouts = blocks.flatMap((block) => block.layout ?? []);
    assert.ok(layouts.some((item) => item.list === 'bullet') && layouts.some((item) => item.list === 'number'), 'the lists');
    // A direction its words give already is not written: the Arabic line is drawn from the right by them.
    assert.ok(!layouts.some((item) => item.direction === 'ltr'), 'a line made left to right');
    assert.equal(await sheet.getByText('أجب عن الأسئلة التالية.').evaluate((item) => getComputedStyle(item).direction), 'rtl', 'the Arabic line');
    assert.ok(blocks.some((block) => block.kind === 'image'), 'the picture');
    assert.ok(/a\s*\+\s*b/u.test(text), `the equation: ${text}`);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await kept(), draft, 'one step back is the draft');
    await page.keyboard.press('Control+y');
    assert.ok((await words()).includes('Contrôle de mathématiques'));
  })());

  await step('an old .doc is said to be one, and changes nothing', (async () => {
    const before = await kept();
    await openWord({ name: 'ancien.doc', mimeType: 'application/msword', buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, ...new Array(504).fill(0)]) });
    await page.getByRole('alert').filter({ hasText: '.doc' }).waitFor();
    assert.deepEqual(await kept(), before);
  })());

  await step('a paste from Word: the line under its word only, one step to undo', (async () => {
    await sheet.getByText('Fin du devoir.').click();
    await page.keyboard.press('End');
    const before = await kept();
    await page.evaluate(() => navigator.clipboard.write([new ClipboardItem({
      'text/html': new Blob(['<html><body><!--StartFragment--><p class=MsoNormal><span style="font-family:Arial">Le mot <u>souligné</u> seul.</span></p><!--EndFragment--></body></html>'], { type: 'text/html' }),
      'text/plain': new Blob(['Le mot souligné seul.'], { type: 'text/plain' }),
    })]));
    await ribbon.getByRole('tab', { name: 'Accueil' }).click();
    await ribbon.getByRole('button', { name: 'Coller', exact: true }).click();
    await sheet.getByText('souligné', { exact: true }).waitFor();
    const { blocks } = await kept();
    const last = blocks.findLast((block) => block.paragraphs?.some((line) => line.includes('souligné')))!;
    const all = last.paragraphs!.join('\n');
    assert.deepEqual(last.runs!.filter((run) => run.underline).map((run) => all.slice(run.start, run.end)), ['souligné']);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await kept(), before);
  })());

  await step('a 3 × 3 table at the caret, two cells merged, a picture made larger', (async () => {
    const tables = async () => (await kept()).blocks.filter((block) => block.kind === 'table');
    const had = (await tables()).map((block) => block.id);
    await sheet.getByText('Fin du devoir.').click();
    await page.keyboard.press('End');
    await ribbon.getByRole('tab', { name: 'Insertion' }).click();
    await ribbon.getByRole('button', { name: 'Tableau', exact: true }).click();
    const cell = page.locator('.ne-grid > span').nth(2 * 10 + 2);
    await cell.hover();
    assert.equal(await page.locator('.ne-grid-size').innerText(), 'Tableau 3 × 3');
    await cell.click();
    const made = (await tables()).find((block) => !had.includes(block.id))!;
    assert.deepEqual([made.rows!.length, made.rows![0].length], [3, 3]);
    await sheet.locator(`[data-block="${made.id}"] [data-cell="0:0"]`).click();
    await page.keyboard.press('Shift+ArrowRight');
    await ribbon.getByRole('button', { name: 'Fusionner les cellules' }).click();
    assert.equal((await tables()).find((block) => block.id === made.id)!.merges!.length, 1);
    await sheet.getByText('Fin du devoir.').click();
    await page.keyboard.press('End');
    await ribbon.getByRole('tab', { name: 'Insertion' }).click();
    const chooser = page.waitForEvent('filechooser');
    await ribbon.getByRole('button', { name: 'Insérer une image' }).click();
    await (await chooser).setFiles({ name: 'flag.png', mimeType: 'image/png', buffer: fixture('flag.png') });
    await page.waitForFunction(() => document.querySelectorAll('.ne-sheet img').length >= 2);
    const pictures = async () => (await kept()).blocks.filter((block) => block.kind === 'image');
    const [, added] = await pictures();
    await sheet.locator(`[data-block="${added.id}"]`).click();
    await ribbon.getByRole('button', { name: 'Image plus grande' }).click();
    const [, larger] = await pictures();
    assert.ok(larger.width! > added.width!, `${added.width} → ${larger.width}`);
  })());

  let copy: Buffer | null = null;
  await step('a copy for Word, under the document’s name, read again in the editor', (async () => {
    const saved = page.waitForEvent('download');
    await menu('Enregistrer une copie Word');
    const download = await saved;
    assert.equal(download.suggestedFilename(), 'Sans titre.docx');
    copy = readFileSync(await download.path());
    if (keepIn) writeFileSync(join(keepIn, 'w3-copy.docx'), copy);
    const before = await kept();
    await menu('Nouveau document');
    await sheet.click();
    await openWord({ name: 'Sans titre.docx', mimeType: docx.mimeType, buffer: copy });
    const dialog = page.getByRole('dialog', { name: /Ouvrir · Sans titre\.docx/u });
    await dialog.getByRole('button', { name: 'Remplacer le document' }).click();
    await dialog.waitFor({ state: 'detached' });
    const again = await kept();
    const kinds = (blocks: typeof again.blocks) => blocks.map((block) => block.kind).filter((kind) => kind !== 'text');
    assert.deepEqual(kinds(again.blocks), kinds(before.blocks), 'tables and pictures in the same order');
    assert.ok(again.blocks.some((block) => block.kind === 'table' && (block.merges?.length ?? 0) === 1), 'the merged cells');
    assert.ok((await words()).includes('Contrôle de mathématiques'));
  })());

  assert.deepEqual(asked, [], 'something was sent');
  assert.deepEqual(noise, []);
  await close();
});

await check('the writing screen keeps what is written: nothing for a blank page, a reload at once, a save refused then retried, a template untouched, a Word file asked in another document', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false, 'keep');
  const sheet = page.locator('.ne-sheet');
  const ribbon = page.locator('.ne-ribbon');
  const said = () => page.locator('.ne-strip [role=status]').innerText();
  const retry = page.locator('.ne-strip').getByRole('button', { name: 'Réessayer', exact: true });
  const menu = async (item: string | RegExp) => {
    await ribbon.getByRole('button', { name: 'Fichier' }).click();
    await page.getByRole('menu', { name: 'Fichier' }).getByRole('menuitem', { name: item }).first().click();
  };
  const saved = () => page.waitForFunction(() => document.querySelector('.ne-strip [role=status]')?.textContent === 'Enregistré', null, { timeout: 10_000 });
  const reload = async () => {
    await page.reload({ waitUntil: 'networkidle', timeout: 180_000 });
    await sheet.waitFor();
    await page.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await page.waitForTimeout(300);
  };
  const stored = () => page.evaluate(() => Object.keys(localStorage).filter((key) => /^najm-write:(doc|unsaved):/u.test(key)).sort());
  const kept = (id: string) => page.evaluate((key) => JSON.parse(localStorage.getItem(`najm-write:doc:${key}`) ?? 'null') as { text: string; title: string } | null, id);
  const full = (on: boolean) => page.evaluate((value) => { (window as unknown as { full?: boolean }).full = value; }, on);

  await step('a blank page opened, then reloaded: nothing written', (async () => {
    assert.deepEqual(await stored(), []);
    await reload();
    assert.deepEqual(await stored(), []);
  })());

  await step('reloaded at once after an edit: the edit is there', (async () => {
    await sheet.click();
    await page.keyboard.type('Version 1');
    await page.keyboard.press('Control+s');
    await saved();
    await page.keyboard.type(' et 2');
    await reload();
    assert.equal((await sheet.innerText()).trim(), 'Version 1 et 2');
    assert.equal(await said(), 'Enregistré');
    assert.match((await kept('keep'))!.text, /Version 1 et 2/u);
    assert.deepEqual(await stored(), ['najm-write:doc:keep']);
  })());

  await step('a save and a name refused: said, with Retry, and the draft stays open; retried, kept through a switch and a reload', (async () => {
    // The browser refusing to keep a document, as when it is full: the rest of the page's keys still kept.
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key: string, value: string) {
        if ((window as unknown as { full?: boolean }).full && key.startsWith('najm-write:doc:')) throw new DOMException('Storage full', 'QuotaExceededError');
        return set.call(this, key, value);
      };
    });
    await full(true);
    await sheet.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.type(' et 3');
    await retry.waitFor({ timeout: 5000 });
    assert.equal(await said(), 'Échec de l’enregistrement');
    await page.getByRole('textbox', { name: 'Nom du document' }).fill('Gardé');
    await menu('Nouveau document');
    await page.waitForTimeout(300);
    assert.match(await sheet.innerText(), /Version 1 et 2 et 3/u, 'another document took its place');
    assert.equal(await retry.count(), 1);
    assert.equal((await kept('keep'))!.title, 'Sans titre');
    await full(false);
    await retry.click();
    await saved();
    assert.equal(await retry.count(), 0);
    assert.deepEqual([JSON.parse((await kept('keep'))!.text).blocks[0].paragraphs[0], (await kept('keep'))!.title], ['Version 1 et 2 et 3', 'Gardé']);
    await menu('Nouveau document');
    await page.waitForFunction(() => !document.querySelector('.ne-sheet')!.textContent!.includes('Version'));
    await menu(/Gardé/u);
    await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.includes('Version 1 et 2 et 3'));
    await reload();
    assert.equal((await sheet.innerText()).trim(), 'Version 1 et 2 et 3');
  })());

  await step('a template untouched: the same again after a reload, and from the recent documents', (async () => {
    await menu('Devoir bilingue (exemple)');
    await sheet.getByText('Mathématiques').first().waitFor();
    await saved();
    const first = (await sheet.innerText()).slice(0, 80);
    await reload();
    assert.equal((await sheet.innerText()).slice(0, 80), first);
    await menu('Nouveau document');
    await page.waitForFunction(() => !document.querySelector('.ne-sheet')!.textContent!.includes('Mathématiques'));
    await menu(/Mathématiques · 6e A/u);
    await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.includes('Mathématiques'));
    assert.equal((await sheet.innerText()).slice(0, 80), first);
  })());

  await step('a Word file asked in one document, read once another is shown, back to the first included: offered to neither; asked again, it goes in at the caret, one step to undo', (async () => {
    const docx = { name: 'w3-word.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: fixture('w3-word.docx') };
    const openWord = async () => {
      const chooser = page.waitForEvent('filechooser');
      await menu(/Ouvrir un fichier Word/u);
      await (await chooser).setFiles(docx);
    };
    const slow = () => page.evaluate(() => {
      const read = File.prototype.arrayBuffer;
      File.prototype.arrayBuffer = async function () {
        await new Promise<void>((done) => { (window as unknown as { resume?: () => void }).resume = done; });
        File.prototype.arrayBuffer = read;
        return read.call(this);
      };
    });
    const release = async () => {
      await page.evaluate(() => { const own = window as unknown as { resume?: () => void }; own.resume?.(); own.resume = undefined; });
      await page.waitForTimeout(1500);
    };
    const offered = () => page.getByRole('dialog', { name: /w3-word/u }).count();
    const template = (await sheet.innerText()).slice(0, 80);
    // In the template, then a new document: not offered there.
    await slow();
    await openWord();
    await page.waitForFunction(() => Boolean((window as unknown as { resume?: () => void }).resume));
    await menu('Nouveau document');
    await page.waitForFunction(() => !document.querySelector('.ne-sheet')!.textContent!.includes('Mathématiques'));
    await sheet.click();
    await page.keyboard.type('Brouillon B');
    await release();
    assert.equal(await offered(), 0, 'offered to another document');
    assert.equal((await sheet.innerText()).trim(), 'Brouillon B');
    // In B, then the template, then B again: not offered to B either.
    await slow();
    await openWord();
    await page.waitForFunction(() => Boolean((window as unknown as { resume?: () => void }).resume));
    await menu(/Mathématiques · 6e A/u);
    await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.includes('Mathématiques'));
    await menu(/Sans titre/u);
    await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.includes('Brouillon B'));
    await release();
    assert.equal(await offered(), 0, 'offered after going and coming back');
    assert.equal((await sheet.innerText()).trim(), 'Brouillon B');
    // Asked in the template and read there: inserted at the caret, one step to undo.
    await menu(/Mathématiques · 6e A/u);
    await page.waitForFunction(() => document.querySelector('.ne-sheet')!.textContent!.includes('Mathématiques'));
    await sheet.getByText('Mathématiques').first().click();
    await page.keyboard.press('Control+End');
    await openWord();
    const dialog = page.getByRole('dialog', { name: /Ouvrir · w3-word\.docx/u });
    await dialog.getByRole('button', { name: 'Insérer au curseur' }).click();
    await dialog.waitFor({ state: 'detached' });
    assert.match(await sheet.innerText(), /Contrôle de mathématiques/u);
    assert.equal((await sheet.innerText()).slice(0, 80), template);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => !document.querySelector('.ne-sheet')!.textContent!.includes('Contrôle de mathématiques'));
  })());

  assert.deepEqual(noise, []);
  await close();
});

await check('the page made predictable: margins and orientation undone, zooms that move nothing, the ruler, navigation, focus and back; a preview, then paper', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false, 'w4');
  const ribbon = page.locator('.ne-ribbon');
  const tab = (name: string) => ribbon.getByRole('tab', { name, exact: true }).click();
  const tool = (name: string) => ribbon.locator('.ne-panel').getByRole('button', { name, exact: true });
  // The document open now, under the id the page gave it.
  const saved = () => page.evaluate(() => localStorage.getItem(`najm-write:doc:${JSON.parse(localStorage.getItem('najm-write:settings')!).id}`));
  await step('a document of two pages and more', (async () => {
    await page.locator('.ne-sheet').click();
    await ribbon.getByRole('button', { name: 'Fichier' }).click();
    await page.getByRole('menu', { name: 'Fichier' }).getByRole('menuitem', { name: /Devoir bilingue/u }).click();
    await page.waitForFunction(() => document.querySelectorAll('.ne-bands .ne-edge').length >= 2, null, { timeout: 15_000 });
    await page.locator('.ne-sheet [data-ne-field]').first().click();
    await page.keyboard.press('End');
    await page.keyboard.type('.');
    await page.waitForFunction(() => /Enregistré/u.test(document.querySelector('.ne-strip')!.textContent!), null, { timeout: 10_000 });
    await page.waitForFunction(() => { const id = JSON.parse(localStorage.getItem('najm-write:settings')!).id; return localStorage.getItem(`najm-write:doc:${id}`) !== null; }, null, { timeout: 10_000 });
  })());
  const sheetsOf = () => page.evaluate(() => {
    const sheet = document.querySelector('.ne-sheet')!;
    const scale = sheet.getBoundingClientRect().width / (sheet as HTMLElement).offsetWidth;
    const edges = [...document.querySelectorAll('.ne-bands .ne-edge')].map((edge) => (edge as HTMLElement).offsetTop);
    return [...sheet.querySelectorAll(':scope > [data-block]')].map((block) => `${(block as HTMLElement).dataset.block}:${edges.filter((edge) => edge <= (block.getBoundingClientRect().top - sheet.getBoundingClientRect().top) / scale + 1).length}`);
  });
  await step('Mise en page: landscape, then back by one undo', (async () => {
    await tab('Mise en page');
    await tool('Orientation').click();
    await page.getByRole('menuitemradio', { name: 'Paysage' }).click();
    await page.waitForFunction(() => document.querySelector<HTMLElement>('.ne-board')!.offsetWidth > 1000);
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelector<HTMLElement>('.ne-board')!.offsetWidth < 1000);
    await page.waitForFunction(() => /Enregistré/u.test(document.querySelector('.ne-strip')!.textContent!), null, { timeout: 10_000 });
    assert.equal(JSON.parse(JSON.parse((await saved())!).text).page.orientation, 'portrait');
  })());
  const before = await saved();
  const first = await sheetsOf();
  await step('Affichage: 100 %, 150 % and one page leave every block on its page', (async () => {
    await tab('Affichage');
    for (const zoom of ['100 %', 'Zoom avant', 'Une page']) {
      await tool(zoom).click();
      await page.waitForTimeout(300);
      assert.deepEqual(await sheetsOf(), first, zoom);
    }
    await page.locator('.ne-zoom input[type=range]').fill('150');
    await page.waitForTimeout(300);
    assert.deepEqual(await sheetsOf(), first, '150 %');
    await page.locator('.ne-zoom .ne-percent').click();
  })());
  await step('the ruler, the navigation pane, focus and back', (async () => {
    await tool('Règle').click();
    assert.match((await page.locator('.ne-ruler').getAttribute('aria-label'))!, /^Règle : zone d’écriture de 160 mm, marges de 25 mm et 25 mm$/u);
    await tool('Navigation').click();
    const pane = page.locator('.ne-outline');
    await pane.getByRole('searchbox').fill('divisible');
    assert.ok(await pane.locator('section[aria-label=Résultats] li').count() >= 2);
    await pane.locator('section[aria-label=Résultats] li button').first().click();
    assert.equal(await page.evaluate(() => getSelection()!.toString()), 'divisible');
    await tool('Mode Focus').click();
    assert.equal(await ribbon.isVisible(), false);
    await page.keyboard.press('Escape');
    assert.equal(await ribbon.isVisible(), true);
    assert.equal(await saved(), before, 'seeing it another way saved something');
  })());
  await step('a preview, counted, then paper: the same pages, in a PDF', (async () => {
    const pages = await page.locator('.ne-bands .ne-edge').count();
    await page.keyboard.press('Control+p');
    const dialog = page.getByRole('dialog', { name: 'Aperçu avant impression' });
    await dialog.getByText(`${pages} pages`).waitFor();
    await dialog.getByRole('button', { name: 'Imprimer', exact: true }).click();
    await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
    const sent = await page.evaluate(() => (window as unknown as { sent: string }).sent);
    assert.doesNotMatch(sent.slice(sent.indexOf('<body')), /ne-ribbon|ne-status|ne-outline|ne-ruler|ne-dialog|contenteditable|ne-said/u);
    const paper = await page.context().newPage();
    await paper.setContent(sent, { waitUntil: 'load' });
    const pdf = await paper.pdf({ preferCSSPageSize: true });
    assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/gu)?.length, pages, 'pages in the PDF');
    await paper.close();
  })());
  assert.deepEqual(noise, []);
  await close();
});

await check('line spacing said exactly: the whole sample at 2.0 then exactly 20 pt, the pages counted the same in the editor, the preview and the PDF', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  const spacing = page.locator('.ne-ribbon .ne-panel select[aria-label="Interligne"]');
  const counted = () => page.evaluate(() => Number(/sur (\d+)/u.exec(document.querySelector('.ne-status')!.textContent!)?.[1] ?? 0));
  await page.locator('.ne-sheet').getByText('Je pose et j’effectue les opérations suivantes.').click();
  const before = await counted();
  await page.keyboard.press('Control+a');
  await spacing.selectOption('lines:2');
  await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.ne-sheet [data-paragraph]')!).lineHeight) > 30, null, { timeout: 10_000 });
  await spacing.selectOption('more');
  const dialog = page.getByRole('dialog', { name: 'Paragraphe', exact: true });
  await dialog.locator('select[name=way]').selectOption('pt');
  await dialog.locator('input[name=at]').fill('20');
  await dialog.getByRole('button', { name: 'Appliquer' }).click();
  await page.waitForTimeout(600);
  const pages = await counted();
  assert.ok(pages >= before && pages > 0, `${before} then ${pages} pages`);
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByText(`${pages} pages`).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  const sent = await page.evaluate(() => (window as unknown as { sent: string }).sent);
  assert.match(sent, /line-height: 20pt/u);
  const paper = await page.context().newPage();
  await paper.setContent(sent, { waitUntil: 'load' });
  const pdf = await paper.pdf({ preferCSSPageSize: true });
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/gu)?.length, pages, 'pages in the PDF');
  await paper.close();
  assert.deepEqual(noise, []);
  await close();
});

await check('formatting marks and a box: the marks change no line nor page and are never printed; a boxed instruction is printed in its box, with its shading', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  const counted = () => page.evaluate(() => Number(/sur (\d+)/u.exec(document.querySelector('.ne-status')!.textContent!)?.[1] ?? 0));
  const tops = () => page.locator('.ne-sheet [data-paragraph]').evaluateAll((all) => all.map((item) => Math.round(item.getBoundingClientRect().top)).join());
  const instruction = page.locator('.ne-sheet').getByText('Je range les nombres par ordre décroissant.');
  await instruction.click();
  const [before, pages] = [await tops(), await counted()];
  await page.keyboard.press('Control+Shift+8');
  await page.locator('.ne-sheet .ne-mark-end').first().waitFor({ state: 'attached' });
  assert.deepEqual([await tops(), await counted()], [before, pages]);
  // Home › Paragraphe: the box, then its shading.
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Encadrer', exact: true }).click();
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Accueil', exact: true }).click();
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Couleurs de trame', exact: true }).click();
  await page.locator('.ne-palette').getByRole('button', { name: 'Jaune clair', exact: true }).click();
  const boxed = page.locator('.ne-sheet td').filter({ hasText: 'Je range les nombres par ordre décroissant.' });
  assert.equal(await boxed.evaluate((cell) => getComputedStyle(cell).backgroundColor), 'rgb(254, 243, 199)');
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  const sent = await page.evaluate(() => (window as unknown as { sent: string }).sent);
  assert.doesNotMatch(sent, /ne-mark/u);
  const paper = await page.context().newPage();
  await paper.setContent(sent, { waitUntil: 'load' });
  assert.equal(await paper.locator('td').filter({ hasText: 'Je range les nombres par ordre décroissant.' }).evaluate((cell) => getComputedStyle(cell).backgroundColor), 'rgb(254, 243, 199)');
  await paper.close();
  assert.deepEqual(noise, []);
  await close();
});

await check('rulers: Affichage › Règle shows both, the vertical one beside the sheet and level with it; neither is printed', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Affichage', exact: true }).click();
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Règle', exact: true }).click();
  await page.locator('.ne-vruler-page').first().waitFor();
  const [off, beside] = await page.evaluate(() => {
    const sheet = document.querySelector('.ne-bands .ne-edge')!.getBoundingClientRect();
    const ruler = document.querySelector('.ne-vruler-page')!.getBoundingClientRect();
    return [Math.abs(sheet.top - ruler.top), document.querySelector('.ne-desk')!.getBoundingClientRect().left - document.querySelector('.ne-vruler')!.getBoundingClientRect().right];
  });
  assert.ok(off <= 1 && beside >= -0.5 && beside <= 1.5, `${off} px off, ${beside} px beside`);
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(await preview.locator('.ne-ruler, .ne-vruler').count(), 0);
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  assert.doesNotMatch(await page.evaluate(() => (window as unknown as { sent: string }).sent), /ne-v?ruler/u);
  assert.deepEqual(noise, []);
  await close();
});

await check('margins dragged: the left margin on the ruler, ten millimetres more, the pages laid out again, printed so, one step to undo', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Affichage', exact: true }).click();
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Règle', exact: true }).click();
  const grip = page.locator('.ne-ruler .ne-margin-grip[data-side=left]');
  const box = (await grip.boundingBox())!;
  const left = async () => page.evaluate(() => getComputedStyle(document.querySelector('.ne-sheet')!).getPropertyValue('--ne-page-left').trim());
  assert.equal(await left(), '25mm');
  // Between the indent markers above and below, as in Word.
  await page.mouse.move(box.x + box.width / 2, box.y + 9);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10 * 96 / 25.4, box.y + 9, { steps: 5 });
  assert.equal(await page.locator('.ne-guide-said').innerText(), 'Gauche 3,5 cm');
  await page.mouse.up();
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ne-sheet')!).getPropertyValue('--ne-page-left').trim() === '35mm', null, { timeout: 5000 });
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  assert.match(await page.evaluate(() => (window as unknown as { sent: string }).sent), /--ne-page-left:\s*35mm/u);
  await page.locator('.ne-sheet').click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.ne-sheet')!).getPropertyValue('--ne-page-left').trim() === '25mm', null, { timeout: 5000 });
  assert.deepEqual(noise, []);
  await close();
});

await check('indent markers: the first line of a paragraph ten millimetres in on the ruler, drawn so, printed so, one step to undo', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Affichage', exact: true }).click();
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Règle', exact: true }).click();
  const paragraph = page.locator('.ne-sheet [data-paragraph]').filter({ hasText: 'Je range les nombres par ordre décroissant.' }).first();
  await paragraph.click();
  const marker = page.locator('.ne-ruler .ne-indent[data-marker=first]');
  await marker.waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.ne-ruler .ne-indent').count(), 4);
  const box = (await marker.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 10 * 96 / 25.4, box.y + box.height / 2, { steps: 5 });
  assert.equal(await page.locator('.ne-guide-said').innerText(), 'Retrait de première ligne 1,0 cm');
  await page.mouse.up();
  const drawn = () => paragraph.evaluate((item) => getComputedStyle(item).textIndent);
  await page.waitForFunction((item) => getComputedStyle(item!).textIndent !== '0px', await paragraph.elementHandle(), { timeout: 5000 });
  assert.ok(Math.abs(parseFloat(await drawn()) - 10 * 96 / 25.4) < 0.5, await drawn());
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  assert.match(await page.evaluate(() => (window as unknown as { sent: string }).sent), /text-indent:\s*28\.35pt/u);
  await paragraph.click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction((item) => getComputedStyle(item!).textIndent === '0px', await paragraph.elementHandle(), { timeout: 5000 });
  assert.deepEqual(noise, []);
  await close();
});

await check('indents typed in centimetres: left 1,5 hanging 0,75 and a right one in the paragraph’s dialog, seen in its preview, drawn and printed so, one step to undo', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  const paragraph = page.locator('.ne-sheet [data-paragraph]').filter({ hasText: 'Je range les nombres par ordre décroissant.' }).first();
  await paragraph.click();
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Mise en page', exact: true }).click();
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Options de paragraphe…', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Paragraphe', exact: true });
  await dialog.getByLabel('Retrait à gauche (cm)').fill('1,5');
  await dialog.getByLabel('Retrait à droite (cm)').fill('2');
  await dialog.getByLabel('Spécial').selectOption({ label: 'Retrait négatif' });
  await dialog.locator('input[name=by]').fill('0,75');
  const lengths = (line: Element) => { const style = getComputedStyle(line); return [style.marginLeft, style.marginRight, style.textIndent].map((px) => Math.round((parseFloat(px) * 25.4) / 96 * 10) / 100); };
  assert.deepEqual(await dialog.locator('.ne-preview [data-paragraph]').evaluate(lengths), [2.25, 2, -0.75]);
  assert.ok((await dialog.locator('.ne-preview').innerText()).includes('Je range les nombres'));
  assert.deepEqual(await paragraph.evaluate(lengths), [0, 0, 0], 'nothing changed before it is applied');
  await dialog.getByRole('button', { name: 'Appliquer' }).click();
  await page.waitForFunction((item) => getComputedStyle(item!).textIndent !== '0px', await paragraph.elementHandle(), { timeout: 5000 });
  assert.deepEqual(await paragraph.evaluate(lengths), [2.25, 2, -0.75]);
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  assert.match(await page.evaluate(() => (window as unknown as { sent: string }).sent), /margin-inline:\s*63\.8pt 56\.7pt;[^"]*text-indent:\s*-21\.25pt|text-indent:\s*-21\.25pt;[^"]*margin-inline:\s*63\.8pt 56\.7pt/u);
  await paragraph.click();
  await page.keyboard.press('Control+z');
  await page.waitForFunction((item) => getComputedStyle(item!).textIndent === '0px', await paragraph.elementHandle(), { timeout: 5000 });
  assert.deepEqual(await paragraph.evaluate(lengths), [0, 0, 0]);
  assert.deepEqual(noise, []);
  await close();
});

await check('tab stops on the ruler: a right one placed ten centimetres in, the words after the tab up to it, printed so; moved, taken off the ruler, each one step to undo', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Affichage', exact: true }).click();
  await page.locator('.ne-ribbon .ne-panel').getByRole('button', { name: 'Règle', exact: true }).click();
  const paragraph = page.locator('.ne-sheet [data-paragraph]').filter({ hasText: 'Je range les nombres par ordre décroissant.' }).first();
  await paragraph.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Tab');
  await page.keyboard.type('/4');
  const selector = page.locator('.ne-tab-selector');
  for (const name of ['Tabulation centrée', 'Tabulation droite']) { await selector.click(); assert.equal(await selector.getAttribute('title'), name); }
  const ruler = (await page.locator('.ne-ruler').boundingBox())!;
  const mm = ruler.width / 210;
  const margin = (await page.locator('.ne-ruler .ne-margin-grip[data-side=left]').boundingBox())!;
  const [start, y] = [margin.x + margin.width / 2, ruler.y + 8];
  await page.mouse.move(start + 100 * mm, y);
  await page.mouse.down();
  assert.equal(await page.locator('.ne-guide-said').innerText(), 'Tabulation droite 10,0 cm');
  await page.mouse.up();
  /** Where the paragraph's words end, in millimetres from the margin. */
  const ends = () => paragraph.evaluate((item, [from, by]) => { const all = document.createRange(); all.selectNodeContents(item); return (Math.max(...Array.from(all.getClientRects(), (box) => box.right)) - from) / by; }, [start, mm] as const);
  const until = async (wanted: number) => { for (let tries = 0; tries < 50 && Math.abs(await ends() - wanted) > 0.4; tries++) await page.waitForTimeout(50); assert.ok(Math.abs(await ends() - wanted) <= 0.4, `${await ends()} for ${wanted}`); };
  await until(100);
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  assert.match(await page.evaluate(() => (window as unknown as { sent: string }).sent), /data-tabs="end:283\.45"/u);
  await paragraph.click();
  const drag = async (across: number, down: number) => {
    const box = (await page.locator('.ne-ruler .ne-stop').first().boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + across * mm, box.y + box.height / 2 + down, { steps: 5 });
    await page.mouse.up();
  };
  await drag(20, 0);
  await until(120);
  await drag(0, 80);
  await page.locator('.ne-ruler .ne-stop').waitFor({ state: 'detached', timeout: 5000 });
  await page.keyboard.press('Control+z');
  await until(120);
  await page.keyboard.press('Control+z');
  await until(100);
  assert.deepEqual(noise, []);
  await close();
});

await check('tab stops from Word: a form of dotted answer lines and marks lined up on their comma, drawn at their stops, the pages counted the same in the editor, the preview and the PDF', async () => {
  const { exportDocx } = await import('../../dist/docx.js');
  const lines = Array.from({ length: 70 }, (_, index) => (index % 2 ? `Question ${index}\t${index},50` : `Réponse ${index} :\t`));
  const layout = lines.map((_, index) => ({ index, tabs: index % 2 ? [{ at: 300, kind: 'decimal' as const }] : [{ at: 453.6, kind: 'end' as const, leader: 'dot' as const }] }));
  const { bytes } = await exportDocx({ schemaVersion: 1, language: 'fr', page: { size: 'A4', orientation: 'portrait' }, blocks: [{ id: 'form', kind: 'text', paragraphs: lines, layout }] });
  const { page, noise, close } = await writing(1366, 768, 'fr', false, 'tabs');
  const ribbon = page.locator('.ne-ribbon');
  const chooser = page.waitForEvent('filechooser');
  await ribbon.getByRole('button', { name: 'Fichier' }).click();
  await page.getByRole('menu', { name: 'Fichier' }).getByRole('menuitem', { name: /Ouvrir un fichier Word/u }).click();
  await (await chooser).setFiles({ name: 'formulaire.docx', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', buffer: Buffer.from(bytes) });
  const dialog = page.getByRole('dialog', { name: /Ouvrir · formulaire\.docx/u });
  assert.doesNotMatch(await dialog.innerText(), /taquets|tabulation/iu);
  await dialog.getByRole('button', { name: 'Remplacer le document' }).click();
  await dialog.waitFor({ state: 'detached' });
  // Each dotted line ends at its stop, 16 cm in; each mark's comma at its own, 300 pt in.
  const placed = () => page.evaluate(() => {
    const field = document.querySelector<HTMLElement>('.ne-sheet .ne-text')!;
    const room = field.getBoundingClientRect();
    const point = (96 / 72) * (room.width / field.offsetWidth);
    const paragraphs = Array.from(field.querySelectorAll<HTMLElement>(':scope > [data-paragraph]')).slice(0, 2);
    const dotted = paragraphs[0].querySelector<HTMLElement>('.ne-tab[data-leader=dot]')!.getBoundingClientRect();
    const words = Array.from(paragraphs[1].querySelectorAll('[data-offset]')).find((span) => span.textContent!.includes(','))!.firstChild!;
    const sign = document.createRange();
    sign.setStart(words, words.textContent!.indexOf(','));
    sign.setEnd(words, words.textContent!.indexOf(',') + 1);
    return { line: (dotted.right - room.left) / point, comma: (sign.getBoundingClientRect().left - room.left) / point };
  });
  await page.waitForFunction(() => document.querySelectorAll('.ne-sheet .ne-tab[data-leader=dot]').length >= 35, null, { timeout: 10_000 });
  const { line, comma } = await placed();
  assert.ok(Math.abs(line - 453.6) < 1 && Math.abs(comma - 300) < 1, `${line} and ${comma}`);
  const counted = () => page.evaluate(() => Number(/sur (\d+)/u.exec(document.querySelector('.ne-status')!.textContent!)?.[1] ?? 0));
  const pages = await counted();
  assert.ok(pages >= 2, `${pages} pages`);
  await page.keyboard.press('Control+p');
  const preview = page.getByRole('dialog', { name: 'Aperçu avant impression' });
  await preview.getByText(`${pages} pages`).waitFor({ timeout: 15_000 });
  await preview.getByRole('button', { name: 'Imprimer', exact: true }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 20_000 });
  const sent = await page.evaluate(() => (window as unknown as { sent: string }).sent);
  assert.equal(sent.match(/<span class="ne-tab"[^>]*style="[^"]*width: [1-9]/gu)?.length, 70, 'every tab printed with its width');
  const paper = await page.context().newPage();
  await paper.setContent(sent, { waitUntil: 'load' });
  const pdf = await paper.pdf({ preferCSSPageSize: true });
  assert.equal(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/gu)?.length, pages, 'pages in the PDF');
  await paper.close();
  assert.deepEqual(noise, []);
  await close();
});

await check('styles: Enter after a subtitle goes on in an instruction, typed in italics; after a title, in Normal', async () => {
  const { page, noise, close } = await writing(1366, 768, 'fr', false);
  const tile = (name: string) => page.locator('.ne-ribbon .ne-tiles').getByRole('button', { name, exact: true });
  const pressed = () => page.locator('.ne-ribbon .ne-tiles [aria-pressed=true]').innerText();
  const sheet = page.locator('.ne-sheet');
  await sheet.getByText('Je range les nombres par ordre décroissant.').click();
  await page.keyboard.press('End');
  await tile('Sous-titre').click();
  assert.equal(await pressed(), 'Sous-titre');
  await page.keyboard.press('Enter');
  assert.equal(await pressed(), 'Consigne');
  await page.keyboard.type('Écris chaque nombre en lettres.');
  const typed = sheet.locator('[data-paragraph]').filter({ hasText: 'Écris chaque nombre en lettres.' });
  assert.equal(await typed.locator('span', { hasText: 'Écris' }).first().evaluate((span) => getComputedStyle(span).fontStyle), 'italic');
  // A title: Enter goes on in Normal.
  await page.keyboard.press('Enter');
  await page.keyboard.type('Titre du devoir');
  await tile('Titre').click();
  await page.keyboard.press('Enter');
  assert.equal(await pressed(), 'Normal');
  assert.deepEqual(noise, []);
  await close();
});

for (const width of [360, 412]) {
  await check(`W4 review on a phone ${width} px wide: one view said by both switches, navigation leaves what it found in sight, every word of the bar fits in four languages`, async () => {
    for (const locale of ['fr', 'en', 'ar', 'es']) {
      const { page, noise, close } = await writing(width, 780, locale);
      await page.locator('.ne-dock select.ne-tab-list').selectOption('view');
      await page.waitForTimeout(300);
      const cut = await page.locator('.ne-dock-tools button').evaluateAll((all) => all.filter((button) => button.scrollWidth > button.clientWidth + 1 || button.getBoundingClientRect().width < 44).map((button) => (button as HTMLElement).title || button.textContent));
      assert.deepEqual(cut, [], `${locale}: cut or too small`);
      if (locale === 'fr') {
        const sheet = page.locator('.ne-sheet');
        const said = () => page.evaluate(() => [document.querySelector('.ne-below [aria-pressed=true]')?.textContent, document.querySelector<HTMLElement>('.ne-sheet')!.dataset.view]);
        await step('Affichage › Page: the switch says A4', (async () => {
          await page.locator('.ne-dock [title=Page]').first().tap();
          await page.waitForTimeout(300);
          assert.deepEqual(await said(), ['Aperçu A4', 'pages']);
        })());
        await step('Écriture: writing again', (async () => {
          await page.locator('.ne-below button').first().tap();
          await page.waitForTimeout(300);
          assert.deepEqual(await said(), ['Écriture', 'flow']);
        })());
        await step('a zoom goes to the pages: the switch says so too', (async () => {
          const one = page.locator('.ne-dock-tools [title="Une page"]');
          if (!await one.count()) { await page.locator('.ne-dock').getByRole('button', { name: 'Plus', exact: true }).tap(); await page.locator('.ne-drawer [title="Une page"]').tap(); } else await one.tap();
          await page.waitForTimeout(300);
          assert.deepEqual(await said(), ['Aperçu A4', 'pages']);
          await page.locator('.ne-below button').first().tap();
        })());
        await step('Navigation: the sheet goes, then the pane once a heading is chosen, the caret in sight', (async () => {
          await sheet.getByText('Je pose et j’effectue les opérations suivantes.').tap();
          await page.locator('.ne-dock').getByRole('button', { name: 'Plus', exact: true }).tap();
          await page.locator('.ne-drawer [title=Navigation]').tap();
          await page.waitForTimeout(300);
          assert.deepEqual([await page.locator('.ne-drawer').count(), await page.locator('.ne-outline').count()], [0, 1]);
          await page.locator('.ne-outline li button').first().tap();
          await page.waitForTimeout(400);
          const over = await page.evaluate(() => {
            const range = getSelection()!.getRangeAt(0).getBoundingClientRect();
            return document.elementFromPoint(range.x + 1, range.y + 2)?.closest('.ne-outline, .ne-drawer, .ne-dock')?.className ?? '';
          });
          assert.deepEqual([await page.locator('.ne-outline').count(), over], [0, '']);
        })());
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
