import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import manifest from '../package.json';

/**
 * The root entry runs anywhere: a server, a script, a worker. A global of the
 * browser or of a runtime does not compile in it (tsconfig.json has none of
 * their types); this refuses what would still reach outside it.
 */
const source = resolve(import.meta.dir, '../src');
const all = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/u.test(file)).map((file) => join(source, file));
const view = resolve(source, 'react');
const isView = (file: string) => !relative(view, file).startsWith('..');
/** Word conversion is loaded when it is asked for: nothing else leads to it. */
const word = resolve(source, 'docx');
const isWord = (file: string) => !relative(word, file).startsWith('..');
const files = all.filter((file) => !isView(file));
const transpilers = { ts: new Bun.Transpiler({ loader: 'ts' }), tsx: new Bun.Transpiler({ loader: 'tsx' }) };
/** What a file asks for. The transpiler drops type imports and adds its own JSX one: the first are read from the text. */
function asked(file: string) {
  const text = readFileSync(file, 'utf8');
  return [...transpilers[file.endsWith('.tsx') ? 'tsx' : 'ts'].scanImports(text).map((item) => item.path).filter((path) => !path.startsWith('react/jsx')),
    ...[...text.matchAll(/^(?:import|export)\b[^;'"]*\bfrom\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gmu)].map((match) => match[1] ?? match[2])];
}

describe('the portable core', () => {
  it('imports its own files only, and one package for Word’s archives', () => {
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      for (const path of asked(file)) {
        const target = resolve(dirname(file), path);
        if (path === 'fflate' && isWord(file)) continue;
        const own = path.startsWith('.') && !relative(source, target).startsWith('..') && !isView(target) && (!isWord(target) || isWord(file));
        expect(own ? 'its own' : `${relative(source, file)} imports ${path}`).toBe('its own');
      }
    }
  });

  it('asks for no types its consumer may not have', () => {
    for (const file of files) expect(readFileSync(file, 'utf8')).not.toMatch(/\/\/\/\s*<reference|@ts-(?:ignore|nocheck|expect-error)/u);
  });

  it('depends on no package but the one of Word’s archives: React is for the view alone, and optional', () => {
    expect(Object.keys(manifest.dependencies)).toEqual(['fflate']);
    expect(Object.keys(manifest.peerDependencies)).toEqual(['react', 'react-dom']);
    expect(manifest.peerDependenciesMeta).toEqual({ react: { optional: true }, 'react-dom': { optional: true } });
  });
});

describe('the React view', () => {
  it('imports React and the package’s own files', () => {
    const others = all.filter(isView).flatMap((file) => asked(file).filter((path) => path !== 'react' && (!path.startsWith('.') || relative(source, resolve(dirname(file), path)).startsWith('..') || isWord(resolve(dirname(file), path)))));
    expect(others).toEqual([]);
  });

  it('keeps nothing of an editor outside it', () => {
    // A `let` of a module would be shared by every editor on the page.
    for (const file of all.filter(isView)) expect(readFileSync(file, 'utf8')).not.toMatch(/^(?:export )?(?:let|var) /mu);
    // Shared on purpose, by what they are about and never by editor: the last copy (clipboard/paste.ts), and the order of a document's saves by its key (autosave.ts).
  });

  it('styles nothing outside an editor', () => {
    const css = readFileSync(join(source, 'styles.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//gu, '');
    const selectors = [...css.matchAll(/(?:^|[{}])\s*([^{}@]+)\{/gu)].map((match) => match[1].trim());
    expect(selectors.length).toBeGreaterThan(40);
    expect(selectors.filter((selector) => !/^\.najm-editor\b/u.test(selector))).toEqual([]);
  });
});
