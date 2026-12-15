import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createQueue } from '../public/lib/queue.js';
import { createMemoryStorage } from './helpers/memory-storage.js';

const ep = (n) => ({ uri: `spotify:episode:e${n}`, kind: 'episode', title: `Episode ${n}` });
const uris = (queue) => queue.list().map((item) => item.uri.slice(-2));

test('add puts episodes at the end and skips ones already queued', () => {
  const queue = createQueue({ storage: createMemoryStorage() });
  assert.equal(queue.add(ep(1)), true);
  assert.equal(queue.add(ep(2)), true);
  assert.equal(queue.add(ep(1)), false);
  assert.deepEqual(uris(queue), ['e1', 'e2']);
  assert.equal(queue.size, 2);
});

test('shift hands out the next episode and removes it', () => {
  const queue = createQueue({ storage: createMemoryStorage() });
  queue.add(ep(1));
  queue.add(ep(2));
  assert.equal(queue.shift().uri, 'spotify:episode:e1');
  assert.deepEqual(uris(queue), ['e2']);
  queue.shift();
  assert.equal(queue.shift(), null);
});

test('remove, move and clear edit the order', () => {
  const queue = createQueue({ storage: createMemoryStorage() });
  [1, 2, 3].forEach((n) => queue.add(ep(n)));
  queue.move('spotify:episode:e3', -1);
  assert.deepEqual(uris(queue), ['e1', 'e3', 'e2']);
  queue.move('spotify:episode:e1', -1); // already first: stays
  assert.deepEqual(uris(queue), ['e1', 'e3', 'e2']);
  queue.remove('spotify:episode:e3');
  assert.deepEqual(uris(queue), ['e1', 'e2']);
  queue.clear();
  assert.deepEqual(uris(queue), []);
});

test('the queue survives a restart and tells listeners about changes', () => {
  const storage = createMemoryStorage();
  const seen = [];
  const first = createQueue({ storage, onChange: (items) => seen.push(items.length) });
  first.add(ep(1));
  first.add(ep(2));
  first.remove('spotify:episode:e1');
  assert.deepEqual(seen, [1, 2, 1]);
  assert.deepEqual(uris(createQueue({ storage })), ['e2']);
});

test('a damaged saved queue starts empty', () => {
  const storage = createMemoryStorage({ 'mw.queue': '{not json' });
  assert.deepEqual(createQueue({ storage }).list(), []);
  const odd = createMemoryStorage({ 'mw.queue': JSON.stringify([null, { title: 'no uri' }, ep(4)]) });
  assert.deepEqual(uris(createQueue({ storage: odd })), ['e4']);
});
