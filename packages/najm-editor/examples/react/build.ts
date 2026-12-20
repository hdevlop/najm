// A production build, as an application would make: minified, split, for browsers.
import { copyFileSync, rmSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
const built = await Bun.build({
  entrypoints: ['./main.tsx'], outdir: 'dist', target: 'browser', splitting: true, minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
});
if (!built.success) throw new AggregateError(built.logs, 'The example does not build');
copyFileSync('index.html', 'dist/index.html');
for (const output of built.outputs) console.log(`${output.kind.padEnd(10)} ${output.path.split(/[\\/]/u).pop()} ${output.size} bytes`);
