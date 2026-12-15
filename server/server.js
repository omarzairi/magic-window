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

const ART_HOST = /^https:\/\/([a-z0-9-]+\.)*(scdn\.co|spotifycdn\.com)\//;
const MAX_BODY = 4096;

function readJson(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > MAX_BODY) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(body)); } catch { resolve(null); }
    });
    req.on('error', () => resolve(null));
  });
}

/** What the floating bubble shows, posted by the window and read by the bubble helper. */
function updateBubble(bubble, data) {
  const next = { ...bubble };
  if ('image' in data) next.image = typeof data.image === 'string' && ART_HOST.test(data.image) ? data.image.slice(0, 500) : '';
  if ('music' in data) next.music = typeof data.music === 'string' && ART_HOST.test(data.music) ? data.music.slice(0, 500) : '';
  if (typeof data.playing === 'boolean') next.playing = data.playing;
  if (typeof data.musicPlaying === 'boolean') next.musicPlaying = data.musicPlaying;
  if (typeof data.title === 'string') next.title = data.title.slice(0, 200);
  return next;
}

export function createServer({ rootDir, hub }) {
  let bubble = { image: '', music: '', playing: false, musicPlaying: false, title: '', summons: 0 };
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
    if (pathname === '/bubble' && req.method === 'GET') return sendJson(res, 200, bubble);
    if (pathname === '/bubble' && req.method === 'POST') {
      // JSON only: a page on another site can't send that to us without a preflight we never answer.
      if (!String(req.headers['content-type']).startsWith('application/json')) return sendJson(res, 415, { error: 'json only' });
      const data = await readJson(req);
      if (!data || typeof data !== 'object') return sendJson(res, 400, { error: 'bad json' });
      bubble = updateBubble(bubble, data);
      return sendJson(res, 200, bubble);
    }
    // Commands from the launcher and the media-key helper, relayed to open windows.
    const command = { '/summon': 'summon', '/toggle': 'toggle', '/stop': 'stop' }[pathname];
    if (req.method === 'POST' && command) {
      if (command === 'summon') bubble = { ...bubble, summons: bubble.summons + 1 };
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
