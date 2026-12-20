import { defineConfig } from 'tsup';

export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm'],
  target: 'es2022',
  platform: 'neutral',
  clean: false,
  splitting: false,
  treeshake: true,
  sourcemap: false,
  bundle: true,
  dts: true,
  outDir: 'dist',
  outExtension: () => ({ js: '.js' }),
});
