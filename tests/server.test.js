import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from '../server/server.js';
import { createSummonHub } from '../server/summon-hub.js';

const INDEX = '<!doctype html><title>Magic Window</title>';
let server;
let port;
let workDir;

before(async () => {
  workDir = await mkdtemp(join(tmpdir(), 'mw-server-'));
  const rootDir = join(workDir, 'public');
  await mkdir(rootDir);
  await writeFile(join(rootDir, 'index.html'), INDEX);
  await writeFile(join(workDir, 'secret.txt'), 'do not serve');
  server = createServer({ rootDir, hub: createSummonHub() });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
});

after(async () => {
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  await rm(workDir, { recursive: true, force: true });
});

function request(method, path) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function getJson(path) {
  const res = await request('GET', path);
  assert.equal(res.status, 200);
  return JSON.parse(res.body);
}

function openEvents() {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path: '/events' }, (res) => {
      res.setEncoding('utf8');
      const stream = { res, req, text: '' };
      res.on('data', (chunk) => { stream.text += chunk; });
      res.once('data', () => resolve(stream));
    });
    req.on('error', reject);
  });
}

async function waitFor(predicate, timeoutMs = 1000) {
  const start = Date.now();
  while (!(await predicate())) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('health reports app name and client count', async () => {
  assert.deepEqual(await getJson('/health'), { app: 'magic-window', clients: 0 });
});

test('serves index.html for / and /callback', async () => {
  for (const path of ['/', '/callback?code=abc&state=xyz']) {
    const res = await request('GET', path);
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /^text\/html/);
    assert.equal(res.body, INDEX);
  }
});

test('rejects path traversal', async () => {
  const res = await request('GET', '/%2e%2e/secret.txt');
  assert.equal(res.status, 404);
  assert.doesNotMatch(res.body, /do not serve/);
});

test('summon reaches connected event clients', async () => {
  const stream = await openEvents();
  try {
    const res = await request('POST', '/summon');
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { delivered: 1 });
    await waitFor(() => stream.text.includes('event: summon\n'));
  } finally {
    stream.req.destroy();
  }
});

test('toggle reaches connected event clients', async () => {
  const stream = await openEvents();
  try {
    const res = await request('POST', '/toggle');
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { delivered: 1 });
    await waitFor(() => stream.text.includes('event: toggle\n'));
  } finally {
    stream.req.destroy();
  }
});

test('stop reaches connected event clients', async () => {
  const stream = await openEvents();
  try {
    const res = await request('POST', '/stop');
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { delivered: 1 });
    await waitFor(() => stream.text.includes('event: stop\n'));
  } finally {
    stream.req.destroy();
  }
});

test('health counts open event streams and forgets closed ones', async () => {
  const stream = await openEvents();
  assert.equal((await getJson('/health')).clients, 1);
  stream.req.destroy();
  await waitFor(async () => (await getJson('/health')).clients === 0);
});

test('bubble state is stored from JSON, keeps only Spotify art and counts summons', async () => {
  const base = `http://127.0.0.1:${port}`;
  const post = (body, type = 'application/json') => fetch(`${base}/bubble`, {
    method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body),
  });
  assert.equal((await post({ image: 'https://i.scdn.co/image/ab', playing: true, title: 'Ep' })).status, 200);
  assert.equal((await post({ image: 'https://evil.example/x.png' })).status, 200);
  assert.equal((await post({ playing: false }, 'text/plain')).status, 415);
  const { summons } = await (await fetch(`${base}/bubble`)).json();
  await fetch(`${base}/summon`, { method: 'POST' });
  const state = await (await fetch(`${base}/bubble`)).json();
  assert.deepEqual(state, { image: '', music: '', playing: true, musicPlaying: false, title: 'Ep', summons: summons + 1 });
});
