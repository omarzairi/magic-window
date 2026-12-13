import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { contentType, resolveStaticPath } from './static.js';
import { createSummonHub } from './summon-hub.js';

export const HOST = '127.0.0.1';
export const PORT = 8888;

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function notFound(res) {
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
  res.end('Not found');
}

export function createServer({ rootDir, hub }) {
  return http.createServer(async (req, res) => {
    // Use the raw path: WHATWG URL parsing would silently collapse "%2e%2e".
    const pathname = req.url.split('?')[0];

    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { app: 'magic-window', clients: hub.count() });
    }
    if (req.method === 'GET' && pathname === '/events') {
      res.writeHead(200, {
        'content-type': 'text/event-stream',
        'cache-control': 'no-store',
        connection: 'keep-alive',
      });
      res.write(': ok\n\n');
      hub.add(res);
      return;
    }
    // Commands from the launcher and the media-key helper, relayed to open windows.
    const command = { '/summon': 'summon', '/toggle': 'toggle', '/stop': 'stop' }[pathname];
    if (req.method === 'POST' && command) {
      return sendJson(res, 200, { delivered: hub.broadcast(command) });
    }
    if (req.method !== 'GET') {
      res.writeHead(405, { allow: 'GET' });
      return res.end();
    }

    const filePath = resolveStaticPath(rootDir, pathname);
    if (!filePath) return notFound(res);
    try {
      const body = await readFile(filePath);
      res.writeHead(200, { 'content-type': contentType(filePath), 'cache-control': 'no-store' });
      res.end(body);
    } catch {
      notFound(res);
    }
  });
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const server = createServer({ rootDir, hub: createSummonHub() });
  server.on('error', (err) => {
    console.error(`Magic Window server could not start: ${err.message}`);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => console.log(`Magic Window server on http://${HOST}:${PORT}`));
}
