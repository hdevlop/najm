/**
 * The release check of `najm-editor`: one archive, installed by Bun in folders
 * of their own outside the repository, as applications would install it.
 *
 *   bun packages/najm-editor/integration/consumers/run.ts [--tarball <file.tgz>] [--results <file.json>] [--react 19|18] [--keep]
 *
 * Without `--tarball` the built package is packed first (`npm pack`). It checks
 * what the archive holds, then:
 *   - a script on Bun and Node, with no React, browser, server or Najm package;
 *   - a React app with React 19.2 and 18.2: its types, a production build, its
 *     first bundle, and the editor driven in Chromium.
 * Each consumer is written from `../../examples` and installed from the
 * archive alone: no workspace, alias or hoisted package can stand in for it.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';

const packageRoot = resolve(import.meta.dir, '../..');
const examples = join(packageRoot, 'examples');
const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8')) as { name: string; version: string };
const argument = (name: string) => { const at = process.argv.indexOf(name); return at < 0 ? undefined : process.argv[at + 1]; };
const keep = process.argv.includes('--keep');
/** The versions a consumer pins: its React, and types of the same major. */
const REACT = {
  19: { react: '19.2.4', types: '19.2.14', domTypes: '19.2.3' },
  18: { react: '18.2.0', types: '18.3.28', domTypes: '18.3.7' },
} as const;
const reacts = (argument('--react') ? [argument('--react')!] : ['19', '18']).map((major) => REACT[major as unknown as keyof typeof REACT] ?? fail(`No React ${major} here`));
const results: Record<string, unknown>[] = [];
const folders: string[] = [];

function fail(message: string): never { throw new Error(message); }

/** Folders outside the repository, cleared of what a parent shell could lend them. */
function folder(name: string) {
  const made = mkdtempSync(join(tmpdir(), `najm-editor-${name}-`));
  const way = relative(packageRoot, made);
  // On another drive, as GitHub's Windows has it, there is no way from one to the other.
  assert.ok(way.startsWith('..') || isAbsolute(way), 'outside the repository');
  folders.push(made);
  return made;
}
const ENV_KEPT = /^(PATH|Path|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|SystemRoot|SYSTEMROOT|ComSpec|PATHEXT|windir|PROGRAMFILES|ProgramFiles.*|ProgramData|XDG_.*|LANG|LC_.*|TERM|CI|PLAYWRIGHT_BROWSERS_PATH|BUN_INSTALL|BUN_INSTALL_CACHE_DIR|HTTPS?_PROXY|NO_PROXY|https?_proxy|no_proxy|NODE_EXTRA_CA_CERTS)$/u;
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => ENV_KEPT.test(name))) as Record<string, string>;

function run(cwd: string, command: string[], { ok = true }: { ok?: boolean } = {}) {
  const started = performance.now();
  const { exitCode, stdout, stderr } = Bun.spawnSync(command, { cwd, env: { ...env, NODE_ENV: 'production' }, stdout: 'pipe', stderr: 'pipe' });
  const output = `${stdout}${stderr}`.trim();
  if (ok && exitCode !== 0) fail(`${command.join(' ')} failed in ${cwd}:\n${output}`);
  return { exitCode, output, ms: Math.round(performance.now() - started) };
}
const which = (name: string) => Bun.which(name);

/** A consumer written from an example, its dependency the archive. */
function consumer(name: string, example: string, dependencies: Record<string, string>, devDependencies: Record<string, string> = {}) {
  const dir = folder(name);
  cpSync(join(examples, example), dir, { recursive: true, filter: (from) => !/[\\/](node_modules|dist)$|\.out\.docx$|result\.json$/u.test(from) });
  const own = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ ...own, dependencies: { ...own.dependencies, ...dependencies, 'najm-editor': `file:${tarball}` }, devDependencies: { ...own.devDependencies, ...devDependencies } }, null, 2));
  run(dir, [process.execPath, 'install', '--no-save']);
  const installed = JSON.parse(readFileSync(join(dir, 'node_modules/najm-editor/package.json'), 'utf8'));
  assert.equal(installed.version, manifest.version);
  return dir;
}

let failed = 0;
async function check(name: string, body: () => Promise<Record<string, unknown> | void>) {
  const started = performance.now();
  try {
    const detail = (await body()) ?? {};
    results.push({ name, passed: true, ms: Math.round(performance.now() - started), ...detail });
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    results.push({ name, passed: false, error: error instanceof Error ? error.message : String(error) });
    console.log(`FAIL  ${name}\n${error instanceof Error ? error.message : error}`);
  }
}

// ---- The archive -------------------------------------------------------------

let tarball = argument('--tarball') ? resolve(argument('--tarball')!) : '';
if (!tarball) {
  if (!existsSync(join(packageRoot, 'dist/index.js'))) fail('Build the package first: bun run --cwd packages/najm-editor build');
  const into = folder('pack');
  const packed = run(packageRoot, ['npm', 'pack', '--json', '--pack-destination', into]);
  const [{ filename }] = JSON.parse(packed.output.slice(packed.output.indexOf('[')));
  tarball = join(into, filename.replace(/^@[^/]+\//u, '').replace('/', '-'));
}
assert.ok(existsSync(tarball), `no archive at ${tarball}`);
const bytes = readFileSync(tarball);
const sha256 = createHash('sha256').update(bytes).digest('hex');
const sidecar = `${tarball}.commit`;
const commit = existsSync(sidecar) ? readFileSync(sidecar, 'utf8').trim() : null;
console.log(`archive ${tarball}\nsha256  ${sha256}\ncommit  ${commit ?? '(no sidecar: packed here)'}\n`);

/** A gzipped tar's files: name and bytes. */
function untar(gzipped: Uint8Array) {
  const data = gunzipSync(gzipped);
  const files = new Map<string, Buffer>();
  for (let at = 0; at + 512 <= data.length;) {
    const header = data.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const text = (from: number, length: number) => header.subarray(from, from + length).toString('utf8').replace(/\0.*$/su, '');
    const name = (text(345, 155) ? `${text(345, 155)}/` : '') + text(0, 100);
    const size = parseInt(text(124, 12).trim() || '0', 8);
    const type = text(156, 1);
    if (type === '0' || type === '') files.set(name, data.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
}

await check('the archive holds the package and nothing else', async () => {
  const files = untar(bytes);
  const names = Array.from(files.keys()).map((name) => name.replace(/^package\//u, '')).sort();
  for (const needed of ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE', 'dist/index.js', 'dist/index.d.ts', 'dist/react.js', 'dist/react.d.ts', 'dist/docx.js', 'dist/docx.d.ts', 'dist/styles.css', 'dist/styles.css.d.ts']) {
    assert.ok(names.includes(needed), `${needed} is missing`);
  }
  const stray = names.filter((name) => !/^(package\.json|README\.md|CHANGELOG\.md|LICENSE|dist\/[^/]+\.(js|d\.ts|css))$/u.test(name));
  assert.deepEqual(stray, [], 'tests, examples, sources, maps or fixtures');
  const packed = JSON.parse(files.get('package/package.json')!.toString('utf8'));
  const ranges = Object.entries({ ...packed.dependencies, ...packed.peerDependencies, ...packed.optionalDependencies }) as [string, string][];
  assert.deepEqual(ranges.filter(([, range]) => /^(workspace|file|link|portal|git|github):|^\.|^\//u.test(range)), [], 'unresolved references');
  assert.deepEqual(Object.keys(packed.dependencies ?? {}), ['fflate']);
  assert.deepEqual(Object.keys(packed.exports), ['.', './react', './docx', './styles.css', './package.json']);
  // No machine, person, secret or private application in what is shipped.
  const leaks: string[] = [];
  for (const [name, content] of files) {
    const text = content.toString('utf8');
    for (const pattern of [/[A-Z]:\\\\?(Users|Documents)/u, /\/Users\/\w+|\/home\/\w+/u, /Desktop[\\/]/u, /@sms\/|\bSchool\b|apps\/dashboard/u, /BEGIN [A-Z ]*PRIVATE KEY|npm_[A-Za-z0-9]{30,}|ghp_[A-Za-z0-9]{30,}|AKIA[0-9A-Z]{16}/u, /sourceMappingURL/u]) {
      const found = text.match(pattern);
      if (found) leaks.push(`${name}: ${found[0]}`);
    }
  }
  assert.deepEqual(leaks, []);
  return { files: names.length, bytes: bytes.length, packedVersion: packed.version, private: Boolean(packed.private) };
});

// ---- A script with no browser and no React ---------------------------------------

await check('a script on Bun and Node: JSON checked, the bilingual letter to Word and back', async () => {
  const dir = consumer('headless', 'headless', {});
  assert.ok(!existsSync(join(dir, 'node_modules/react')) && !existsSync(join(dir, 'node_modules/react-dom')), 'React is not installed');
  const installed = readdirSync(join(dir, 'node_modules')).filter((name) => !name.startsWith('.')).sort();
  const bun = run(dir, [process.execPath, 'check.mjs']);
  const ran = [`bun ${Bun.version}`];
  const node = which('node');
  if (node) { run(dir, [node, 'check.mjs']); ran.push(`node ${run(dir, [node, '--version']).output}`); }
  const types = run(dir, [process.execPath, 'node_modules/typescript/bin/tsc', '-p', 'tsconfig.json']);
  assert.equal(types.output, '');
  // Its files are reached by the names it exports, and by no other.
  for (const deep of ['najm-editor/dist/index.js', 'najm-editor/src/index.ts', 'najm-editor/dist/chunk-x.js']) {
    writeFileSync(join(dir, 'deep.mjs'), `await import('${deep}');`);
    assert.notEqual(run(dir, [process.execPath, 'deep.mjs'], { ok: false }).exitCode, 0, `${deep} resolves`);
    if (node) assert.notEqual(run(dir, [node, 'deep.mjs'], { ok: false }).exitCode, 0, `${deep} resolves in Node`);
  }
  return { runtimes: ran, installed, output: bun.output.split('\n').filter((line) => line.startsWith('ok') || line.startsWith('    ')) };
});

// ---- A React app, built for production and used in a browser -------------------------

const browser = await chromium.launch();
const chromiumVersion = browser.version();
for (const version of reacts) {
  await check(`a React ${version.react} app: its types, a production build, and the editor in a browser`, async () => {
    const dir = consumer(`react${version.react.split('.')[0]}`, 'react', { react: version.react, 'react-dom': version.react }, { '@types/react': version.types, '@types/react-dom': version.domTypes });
    const reactCopies = findAll(join(dir, 'node_modules'), 'react/package.json');
    assert.equal(reactCopies.length, 1, `one React: ${reactCopies}`);
    const types = run(dir, [process.execPath, 'node_modules/typescript/bin/tsc', '-p', 'tsconfig.json']);
    assert.equal(types.output, '');
    run(dir, [process.execPath, 'build.ts']);
    const bundle = inspect(join(dir, 'dist'));
    const server = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: (request) => serveFrom(join(dir, 'dist'), request) });
    try {
      const used = await drive(browser, server.url.href, bundle);
      return { react: version.react, bundle, ...used };
    } finally {
      server.stop(true);
    }
  });
}
await browser.close();

function findAll(root: string, ending: string): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (path.replaceAll('\\', '/').endsWith(`/${ending}`) && JSON.parse(readFileSync(path, 'utf8')).name === ending.split('/')[0]) found.push(relative(root, path));
    }
  };
  walk(root);
  return found;
}

/** The first bundle, as the page loads it, and what comes only later. */
function inspect(dist: string) {
  const all = readdirSync(dist).filter((name) => name.endsWith('.js'));
  const code = new Map(all.map((name) => [name, readFileSync(join(dist, name), 'utf8')]));
  const first = new Set<string>();
  const follow = (name: string) => {
    if (first.has(name)) return;
    first.add(name);
    // Static imports only: `import("./x.js")` is what comes later.
    for (const [, from, bare] of code.get(name)!.matchAll(/(?:import|export)[^'"();]*?from\s*["']\.\/([^"']+\.js)["']|import\s*["']\.\/([^"']+\.js)["']/gu)) follow(from ?? bare);
  };
  follow('main.js');
  /** Word's archive and its XML: what only a Word action needs. */
  const word = (text: string) => text.includes('word/document.xml') || text.includes('invalid zip data');
  const later = all.filter((name) => !first.has(name));
  assert.ok(![...first].some((name) => word(code.get(name)!)), 'Word conversion is in the first bundle');
  assert.ok(later.some((name) => word(code.get(name)!)), 'Word conversion is in a chunk of its own');
  const css = readdirSync(dist).filter((name) => name.endsWith('.css')).map((name) => readFileSync(join(dist, name), 'utf8')).join('\n');
  assert.ok(css.includes('.najm-editor') && css.includes('.shop-total'), 'the editor and the page have their styles');
  const size = (names: Iterable<string>) => Array.from(names).reduce((sum, name) => sum + statSync(join(dist, name)).size, 0);
  return { first: [...first].sort(), later: later.sort(), firstBytes: size(first), laterBytes: size(later), gzippedFirst: [...first].reduce((sum, name) => sum + Bun.gzipSync(code.get(name)!).length, 0) };
}

function serveFrom(root: string, request: Request) {
  const path = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/u, '') || 'index.html';
  const file = resolve(root, path);
  if (!file.startsWith(root) || !existsSync(file)) return new Response('Not found', { status: 404 });
  return new Response(Bun.file(file));
}

/** The editor used as a person would: written in, its block changed, saved, opened again, printed, saved for Word, on a phone. */
async function drive(launched: typeof browser, url: string, bundle: ReturnType<typeof inspect>) {
  const context = await launched.newContext({ viewport: { width: 1300, height: 950 }, acceptDownloads: true });
  await context.addInitScript(() => { if (window !== window.top) window.print = () => { (window.top as Window & { sent?: string }).sent = document.documentElement.outerHTML; window.dispatchEvent(new Event('afterprint')); }; });
  const page = await context.newPage();
  const noise: string[] = [];
  const loaded: string[] = [];
  page.on('console', (message) => { if (['error', 'warning'].includes(message.type())) noise.push(message.text()); });
  page.on('pageerror', (error) => noise.push(String(error)));
  page.on('request', (request) => { if (!request.url().startsWith(url)) noise.push(`asked ${request.url()}`); else loaded.push(new URL(request.url()).pathname.slice(1)); });
  await page.goto(url, { waitUntil: 'networkidle' });
  const sheet = page.locator('.ne-sheet');
  await sheet.waitFor();
  const tool = (name: string) => page.locator('.ne-ribbon .ne-panel').getByRole('button', { name, exact: true });
  assert.deepEqual(loaded.filter((name) => name.endsWith('.js')).sort(), bundle.first, 'the page loads its first bundle only');
  // Its styles are there, and the page's are not changed by them.
  assert.equal(await page.locator('.ne-ribbon').evaluate((item) => getComputedStyle(item).borderTopStyle), 'solid');
  assert.equal(await page.locator('nav button').first().evaluate((item) => getComputedStyle(item).paddingLeft), '10px');

  await sheet.getByText('Please deliver').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' Thank you.');
  await page.keyboard.press('Shift+Home');
  await tool('Bold').click();
  // The application's block: drawn by it, changed in its own field, one step to undo.
  const total = sheet.locator('.shop-total');
  assert.equal(await total.locator('[data-total]').innerText(), '€21.49');
  await total.click({ position: { x: 3, y: 3 } });
  await sheet.getByLabel('Item 1').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' A4');
  assert.equal(await sheet.getByLabel('Item 1').inputValue(), 'Paper A4');
  await tool('Undo').click();
  const label = () => total.locator('td').first().evaluate((cell) => cell.querySelector('input')?.value ?? cell.textContent);
  assert.equal(await label(), 'Paper', 'the words typed were one step');
  await tool('Redo').click();
  await page.locator('.ne-ribbon').getByRole('tab', { name: 'Insert' }).click();
  assert.equal(await tool('Insert a total').count(), 1);
  await sheet.getByText('Best regards').click();
  await page.keyboard.press('Alt+Shift+T');
  assert.equal(await sheet.locator('.shop-total').count(), 2);
  await tool('Undo').click();
  assert.equal(await sheet.locator('.shop-total').count(), 1);

  // Saved, and opened again as it was.
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  assert.equal(await page.locator('output').innerText(), 'saved');
  await page.getByRole('button', { name: 'Reopen' }).click();
  await sheet.waitFor();
  assert.equal(await page.locator('output').innerText(), 'saved');
  const kept = JSON.parse((await page.evaluate(() => localStorage.getItem('najm-editor-example')))!);
  assert.ok(kept.blocks[0].runs?.some((run: { bold?: boolean }) => run.bold), 'the bold words were kept');
  assert.equal(kept.blocks[0].paragraphs[1], 'Please deliver before Friday. A discount of 3/4 applies. Thank you.');
  assert.match(await sheet.innerText(), /Thank you\./u);
  assert.equal(await sheet.getByText('Paper A4').count(), 1);

  // Printed as it is drawn.
  await page.getByRole('button', { name: 'Print' }).click();
  await page.waitForFunction(() => (window as unknown as { sent?: string }).sent, null, { timeout: 15000 });
  const sent = await page.evaluate(() => (window as unknown as { sent: string }).sent);
  assert.match(sent, /class="shop-total" data-mode="print"/u);
  assert.match(sent, /Thank you\./u);
  assert.ok(!sent.includes('ne-ribbon'), 'no ribbon on paper');

  // Saved for Word: the conversion loads now, and only now.
  const before = loaded.length;
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save for Word' }).click();
  const file = readFileSync(await (await download).path());
  const fetched = loaded.slice(before).filter((name) => name.endsWith('.js'));
  assert.ok(fetched.length > 0 && fetched.every((name) => bundle.later.includes(name)), `loaded for Word: ${fetched}`);
  const docx = zipNames(file);
  assert.ok(docx.includes('word/document.xml'));

  // On a phone: one row of tools, nothing wider than the screen.
  await page.setViewportSize({ width: 375, height: 760 });
  await page.locator('.ne-ribbon select.ne-tab-list').waitFor();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375);
  assert.deepEqual(noise, [], 'the page said nothing and asked for nothing outside it');
  await context.close();
  return { loadedForWord: fetched, wordBytes: file.length };
}

/** The names in a ZIP, from its central directory. */
function zipNames(zip: Uint8Array): string[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const names: string[] = [];
  for (let index = 0; index < count; index++) {
    const length = view.getUint16(at + 28, true);
    names.push(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + length)));
    at += 46 + length + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return names;
}

// ---- What is kept ---------------------------------------------------------------

const report = {
  package: `${manifest.name}@${manifest.version}`, tarball, sha256, commit, checkedAt: new Date().toISOString(),
  bun: Bun.version, platform: `${process.platform} ${process.arch}`, chromium: chromiumVersion, checks: results,
};
const where = argument('--results');
if (where) { mkdirSync(resolve(where, '..'), { recursive: true }); writeFileSync(where, `${JSON.stringify(report, null, 2)}\n`); console.log(`\nresults ${where}`); }
if (!keep) for (const made of folders) rmSync(made, { recursive: true, force: true });
console.log(`\n${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
