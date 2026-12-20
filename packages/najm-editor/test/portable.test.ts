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
const files = readdirSync(source, { recursive: true, encoding: 'utf8' }).filter((file) => /\.tsx?$/u.test(file)).map((file) => join(source, file));
const transpiler = new Bun.Transpiler({ loader: 'ts' });

describe('the portable core', () => {
  it('imports its own files only', () => {
    expect(files.length).toBeGreaterThan(1);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      // The transpiler drops type imports: those are read from the text.
      const asked = [...transpiler.scanImports(text).map((item) => item.path), ...[...text.matchAll(/\bfrom\s*['"]([^'"]+)['"]|\bimport\(\s*['"]([^'"]+)['"]/gu)].map((match) => match[1] ?? match[2])];
      for (const path of asked) {
        const own = path.startsWith('.') && !relative(source, resolve(dirname(file), path)).startsWith('..');
        expect(own ? 'its own' : `${relative(source, file)} imports ${path}`).toBe('its own');
      }
    }
  });

  it('asks for no types its consumer may not have', () => {
    for (const file of files) expect(readFileSync(file, 'utf8')).not.toMatch(/\/\/\/\s*<reference|@ts-(?:ignore|nocheck|expect-error)/u);
  });

  it('depends on no package', () => {
    const { dependencies = {}, peerDependencies = {} } = manifest as { dependencies?: object; peerDependencies?: object };
    expect({ ...dependencies, ...peerDependencies }).toEqual({});
  });
});
