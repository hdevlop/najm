import { copyFile, readFile, writeFile } from 'node:fs/promises';
import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts', react: 'src/react/index.tsx', docx: 'src/docx/index.ts' },
  format: ['esm'],
  target: 'es2022',
  platform: 'neutral',
  clean: false,
  // The entries share one core: a document, an error or a limit is the same thing in all.
  splitting: true,
  treeshake: true,
  sourcemap: false,
  bundle: true,
  dts: { compilerOptions: { jsx: 'react-jsx', lib: ['ES2023', 'DOM', 'DOM.Iterable'], types: ['react'] } },
  outDir: 'dist',
  outExtension: () => ({ js: '.js' }),
  external: ['react', 'react-dom', 'react/jsx-runtime'],
  // Said here, not in tsconfig.json, which is the core's and knows no JSX: left out, the bundle calls a React it never imports.
  esbuildOptions(options) { options.jsx = 'automatic'; },
  async onSuccess() {
    await copyFile('src/styles.css', 'dist/styles.css');
    await writeFile('dist/styles.css.d.ts', 'export {};\n');
    // Bundling drops a module's directives. The React entry alone is a client one.
    const code = await readFile('dist/react.js', 'utf8');
    if (!code.startsWith("'use client'")) await writeFile('dist/react.js', `'use client';\n${code}`);
  },
});
