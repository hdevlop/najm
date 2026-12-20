import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import manifest from '../package.json';

/**
 * The built package, installed by name in a folder outside the repository:
 * neither a path alias nor a hoisted dependency can stand in for what it
 * lacks. Run the build first, as `bun run test` at the root does.
 */
const root = resolve(import.meta.dir, '..');
const tsc = Bun.resolveSync('typescript/bin/tsc', root);
let consumer = '';

const run = (...command: string[]) => {
  const { exitCode, stdout, stderr } = Bun.spawnSync([process.execPath, ...command], { cwd: consumer });
  return { exitCode, output: `${stdout}${stderr}`.trim() };
};

beforeAll(() => {
  if (!existsSync(join(root, 'dist/index.js'))) throw new Error('najm-editor is not built: run `bun run --cwd packages/najm-editor build` first');
  consumer = mkdtempSync(join(tmpdir(), 'najm-editor-'));
  const installed = join(consumer, 'node_modules/najm-editor');
  mkdirSync(installed, { recursive: true });
  for (const file of ['package.json', ...manifest.files]) cpSync(join(root, file), join(installed, file), { recursive: true });
  writeFileSync(join(consumer, 'package.json'), '{ "type": "module" }');
});
afterAll(() => { if (consumer) rmSync(consumer, { recursive: true, force: true }); });

describe('the built package', () => {
  it('has every file its exports name', () => {
    const named = Object.values(manifest.exports).flatMap((entry) => (typeof entry === 'string' ? [entry] : Object.values(entry)));
    for (const file of named) expect(existsSync(join(consumer, 'node_modules/najm-editor', file)) ? 'there' : file).toBe('there');
  });

  it('is one module that imports nothing and is no client entry', () => {
    const code = readFileSync(join(root, 'dist/index.js'), 'utf8');
    expect(new Bun.Transpiler({ loader: 'js' }).scanImports(code)).toEqual([]);
    expect(code).not.toContain('use client');
  });

  it('works by its name in a script with no browser', () => {
    writeFileSync(join(consumer, 'headless.mjs'), `
      import * as editor from 'najm-editor';
      const letter = editor.createDocument({ language: 'fr', blocks: [
        { id: 'p1', kind: 'text', paragraphs: ['Objet', 'مرحبا'], layout: [{ index: 1, direction: 'rtl' }] },
        { id: 'sum', kind: 'extension', type: 'invoice.total', version: 1, data: { cents: 900 } }] });
      const opened = editor.openDocument(editor.serializeDocument(letter));
      console.log(JSON.stringify({
        names: Object.keys(editor).sort(), browser: typeof window + ' ' + typeof document,
        tokens: editor.mathTokens('س^2 + 3/4').map(({ kind, start, end }) => [kind, start, end]),
        same: JSON.stringify(opened.document) === JSON.stringify(letter), locked: opened.locked,
      }));`);
    const { exitCode, output } = run('headless.mjs');
    expect(output).toBe(JSON.stringify({
      names: [
        'DEFAULT_LIMITS', 'DEFAULT_MARGINS', 'DocumentError', 'HIGHLIGHTS', 'SCHEMA_VERSION', 'TEXT_SIZES', 'caretStop', 'checkBlocks', 'checkChange', 'checkDocument',
        'copyBlocks', 'createDocument', 'lockedBlocks', 'mathTokens', 'openDocument', 'pageGeometry', 'paragraphsOf', 'resolveAsset', 'serializeDocument', 'textOf',
      ],
      browser: 'undefined undefined', tokens: [['power', 1, 3], ['fraction', 6, 9]],
      same: true, locked: [{ blockId: 'sum', type: 'invoice.total', reason: 'unknown' }],
    }));
    expect(exitCode).toBe(0);
  });

  it('refuses a file it does not export', () => {
    writeFileSync(join(consumer, 'deep.mjs'), "import 'najm-editor/dist/index.js';");
    expect(run('deep.mjs').exitCode).not.toBe(0);
  });

  for (const resolution of ['bundler', 'nodenext']) {
    it(`gives its types to an app without DOM or React ones (${resolution})`, () => {
      writeFileSync(join(consumer, 'consumer.ts'), `
        import { createDocument, mathTokens, openDocument, type EditorHost, type MathPart, type MathToken } from 'najm-editor';
        const tokens: MathToken[] = mathTokens('3/4');
        export const parts: MathPart[] = tokens.flatMap((token) => (token.kind === 'fraction' ? [token.num, token.den] : []));
        const host: EditorHost = { extensions: { 'invoice.total': { version: 1, check: (data) => (typeof data === 'number' ? [] : [{ message: 'a number' }]) } } };
        const opened = openDocument('{}', host);
        export const blocks: string[] = opened.status === 'ready' ? opened.document.blocks.map((block) => block.id) : [];
        // @ts-expect-error A document has a language.
        createDocument({});
        // @ts-expect-error Read only once it is known to be ready.
        opened.document;
        // @ts-expect-error A number is not a text.
        mathTokens(3);
        // @ts-expect-error No browser here: the types would otherwise hide a missing one.
        document.title;`);
      writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
        compilerOptions: { target: 'ES2022', lib: ['ES2022'], types: [], strict: true, noEmit: true, skipLibCheck: false, module: resolution === 'bundler' ? 'ESNext' : 'NodeNext', moduleResolution: resolution },
        files: ['consumer.ts'],
      }));
      expect(run(tsc, '-p', 'tsconfig.json')).toEqual({ exitCode: 0, output: '' });
    }, 30_000);
  }
});
