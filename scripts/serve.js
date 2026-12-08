// A small static server for working on Docket locally: npm start
// Service workers need http://localhost or HTTPS, so opening index.html as a
// file does not give you offline support. This does. The browser checks in
// tests/browser start it on a free port.
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
};

/** A server for Docket's folder. Call .listen(port) on it. */
export function createDocketServer() {
  return createServer(async (request, response) => {
    try {
      const { pathname } = new URL(request.url || '/', 'http://localhost');
      let file = normalize(join(root, decodeURIComponent(pathname)));
      if (!file.startsWith(root.endsWith(sep) ? root : root + sep) && file !== root) {
        response.writeHead(403).end('Forbidden');
        return;
      }
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      response.writeHead(200, {
        'Content-Type': types[extname(file)] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
      });
      response.end(body);
    } catch {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    }
  });
}

// npm start
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 8000;
  createDocketServer().listen(port, () => {
    console.log(`Docket is running at http://localhost:${port}/`);
  });
}
