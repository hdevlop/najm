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

  /** Every file an entry loads, and what they ask of other packages. */
  function graph(entry: string) {
    const files = new Set<string>();
    const packages = new Set<string>();
    const read = (file: string) => {
      if (files.has(file)) return;
      files.add(file);
      for (const { path } of new Bun.Transpiler({ loader: 'js' }).scanImports(readFileSync(join(root, 'dist', file), 'utf8'))) {
        if (path.startsWith('./')) read(path.slice(2));
        else packages.add(path);
      }
    };
    read(entry);
    return { files: [...files], packages: [...packages].sort() };
  }
  const client = (file: string) => readFileSync(join(root, 'dist', file), 'utf8').includes('use client');

  it('keeps React out of the root, which asks for no package and is no client entry', () => {
    const { files, packages } = graph('index.js');
    expect(packages).toEqual([]);
    expect(files.filter(client)).toEqual([]);
    expect(files).not.toContain('react.js');
    expect(files).not.toContain('docx.js');
  });

  it('keeps Word conversion in an entry of its own, over the same core, without React', () => {
    const { files, packages } = graph('docx.js');
    expect(packages).toEqual(['fflate']);
    expect(files.filter(client)).toEqual([]);
    const core = new Set(graph('index.js').files);
    expect(files.some((file) => core.has(file))).toBe(true);
    // What the two others load holds nothing of it.
    for (const file of new Set([...core, ...graph('react.js').files])) expect(readFileSync(join(root, 'dist', file), 'utf8')).not.toMatch(/wordprocessingml|PK\\x|fflate/u);
  });

  it('gives React a client entry over the same core', () => {
    const { files, packages } = graph('react.js');
    expect(packages).toEqual(['react', 'react/jsx-runtime']);
    expect(files.filter(client)).toEqual(['react.js']);
    expect(readFileSync(join(root, 'dist/react.js'), 'utf8')).toStartWith("'use client';");
    expect(files.some((file) => file !== 'react.js' && graph('index.js').files.includes(file))).toBe(true);
  });

  it('has its styles, kept when a bundler drops what nothing uses', () => {
    expect(readFileSync(join(root, 'dist/styles.css'), 'utf8')).toBe(readFileSync(join(root, 'src/styles.css'), 'utf8'));
    expect(manifest.sideEffects).toEqual(['./dist/styles.css']);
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
        'DEFAULT_LIMITS', 'DEFAULT_MARGINS', 'DocumentError', 'EMPTY_HISTORY', 'HIGHLIGHTS', 'INDENT_MOST_PT', 'INDENT_STEP_PT', 'MOST_TABS', 'SCHEMA_VERSION', 'TAB_KINDS', 'TAB_LEADERS', 'TEXT_SIZES', 'addBrackets', 'addStructure',
        'addWords', 'applyCommand', 'assetsIn', 'caretStop', 'cellSides', 'checkBlocks', 'checkChange', 'checkDocument', 'clipboardText', 'copyBlocks', 'copySelection',
        'countSelection', 'createDocument', 'dealPages', 'decodeAsset', 'describeLook', 'encodeAsset', 'equationAt', 'equationProblem', 'eraseBefore', 'findInDocument', 'indentFields', 'joinedLines', 'keepHistory', 'leftToRight', 'linesAt', 'loadAsset', 'lockedBlocks',
        'matchFrom', 'mathExpressions', 'mathTokens', 'openDocument', 'openHistory', 'pageGeometry', 'pageNumber', 'pageRoom', 'paragraphIndents', 'paragraphsOf', 'pictureSize', 'pictureState', 'placeEquation', 'readEquation',
        'recordStep', 'redoStep', 'resolveAsset', 'selectAll', 'selectionState', 'serializeDocument', 'settleSelection', 'stepSelection', 'tableState', 'textOf',
        'turnedLines', 'typeWords', 'undoStep', 'writeEquation',
      ],
      browser: 'undefined undefined', tokens: [['power', 1, 3], ['fraction', 6, 9]],
      same: true, locked: [{ blockId: 'sum', type: 'invoice.total', reason: 'unknown' }],
    }));
    expect(exitCode).toBe(0);
  });

  it('reads and writes a Word file in a script with no browser', () => {
    cpSync(resolve(root, '../../node_modules/fflate'), join(consumer, 'node_modules/fflate'), { recursive: true, dereference: true });
    writeFileSync(join(consumer, 'word.mjs'), `
      import { createDocument } from 'najm-editor';
      import * as word from 'najm-editor/docx';
      const letter = createDocument({ language: 'ar', blocks: [{ id: 'p1', kind: 'text', paragraphs: ['مرحبا 3/4', 'Objet : x^2'] }] });
      const { bytes, notices } = await word.exportDocx(letter);
      const back = await word.importDocx(bytes);
      const refused = await word.importDocx(new Uint8Array(9)).catch((error) => [error instanceof word.DocxError, error.reason]);
      console.log(JSON.stringify([Object.keys(word).sort(), notices, back.document.language, back.document.blocks[0].paragraphs, back.notices.map((notice) => notice.kind), refused]));`);
    expect(run('word.mjs')).toEqual({ exitCode: 0, output: JSON.stringify([['DEFAULT_DOCX_LIMITS', 'DocxError', 'exportDocx', 'importDocx'], [], 'ar', ['مرحبا 3/4', 'Objet : x^2'], ['mathConverted'], [true, 'notDocx']]) });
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
        import { exportDocx, importDocx, type DocxNotice, type ImportOptions } from 'najm-editor/docx';
        const options: ImportOptions = { host, signal: { aborted: false }, preparePicture: ({ bytes, mediaType }) => ({ bytes, mediaType }) };
        export const words = async (file: Uint8Array): Promise<DocxNotice[]> => { const { document: read, notices } = await importDocx(file, options); return [...notices, ...(await exportDocx(read)).notices]; };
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

  it('draws a document on a server, its types known to a React app', () => {
    for (const name of ['react', 'react-dom', 'scheduler', 'csstype', '@types/react', '@types/react-dom']) {
      cpSync(resolve(root, '../../node_modules', name), join(consumer, 'node_modules', name), { recursive: true, dereference: true });
    }
    writeFileSync(join(consumer, 'letter.tsx'), `
      import { createDocument, type EditorDocument } from 'najm-editor';
      import { NDocumentEditor, type DocumentChange, type NDocumentEditorHandle } from 'najm-editor/react';
      import 'najm-editor/styles.css';
      import { useRef, useState } from 'react';
      export function Letter() {
        const [value, setValue] = useState(() => createDocument({ language: 'fr', blocks: [{ id: 'p1', kind: 'text', paragraphs: ['Objet : 3/4'] }] }));
        const editor = useRef<NDocumentEditorHandle>(null);
        const change = (next: EditorDocument, { base, operation }: DocumentChange) => (operation === 'paste' && base.blocks.length > 9 ? false : setValue(next));
        return <><NDocumentEditor ref={editor} value={value} onChange={change} locale="ar" /><NDocumentEditor value={value} onChange={setValue} readOnly /></>;
      }
      // @ts-expect-error A document is needed.
      export const none = <NDocumentEditor />;`);
    writeFileSync(join(consumer, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { target: 'ES2022', lib: ['ES2022', 'DOM'], types: [], jsx: 'react-jsx', strict: true, noEmit: true, skipLibCheck: false, module: 'ESNext', moduleResolution: 'bundler' }, files: ['letter.tsx'],
    }));
    expect(run(tsc, '-p', 'tsconfig.json')).toEqual({ exitCode: 0, output: '' });
    writeFileSync(join(consumer, 'server.mjs'), `
      import { createElement } from 'react';
      import { renderToString } from 'react-dom/server';
      import { createDocument } from 'najm-editor';
      import { NDocumentEditor } from 'najm-editor/react';
      const value = createDocument({ language: 'ar', blocks: [{ id: 'p1', kind: 'text', paragraphs: ['مرحبا 3/4'] }] });
      const html = [false, true].map((readOnly) => renderToString(createElement(NDocumentEditor, { value, readOnly, locale: 'fr' })));
      console.log(JSON.stringify([typeof window, ...html.map((text) => [text.includes('مرحبا'), /contenteditable="false"[^>]*data-ne-field/iu.test(text), text.includes('Gras'), text.includes('ne-frac')])]));`);
    // Its texts are closed until its scripts run: what was written before would be lost.
    expect(run('server.mjs')).toEqual({ exitCode: 0, output: JSON.stringify(['undefined', [true, true, true, true], [true, false, false, true]]) });
  }, 60_000);
});
