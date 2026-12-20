// Serves the built example: bun serve.ts, then open the address it prints.
import { existsSync } from 'node:fs';
import { join, normalize } from 'node:path';

const root = join(import.meta.dir, 'dist');
const server = Bun.serve({
  port: Number(process.env.PORT ?? 0), hostname: '127.0.0.1',
  fetch(request) {
    const path = normalize(decodeURIComponent(new URL(request.url).pathname)).replace(/^[\\/]+/u, '');
    const file = join(root, path || 'index.html');
    if (!file.startsWith(root) || !existsSync(file)) return new Response('Not found', { status: 404 });
    return new Response(Bun.file(file));
  },
});
console.log(server.url.href);
