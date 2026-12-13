import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STALE, latestOnly } from '../public/lib/latest.js';

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
};

test('an older answer that arrives late is marked stale', async () => {
  const run = latestOnly();
  const slow = deferred();
  const fast = deferred();
  const first = run(() => slow.promise);
  const second = run(() => fast.promise);
  fast.resolve('new');
  slow.resolve('old');
  assert.equal(await second, 'new');
  assert.equal(await first, STALE);
});

test('a single call gets its answer', async () => {
  const run = latestOnly();
  assert.equal(await run(async () => 42), 42);
});

test('a failure in the newest call is passed on', async () => {
  const run = latestOnly();
  await assert.rejects(run(async () => { throw new Error('boom'); }), /boom/);
});

test('a failure in an older call is just stale', async () => {
  const run = latestOnly();
  const slow = deferred();
  const first = run(() => slow.promise.then(() => { throw new Error('old'); }));
  const second = run(async () => 'new');
  slow.resolve();
  assert.equal(await first, STALE);
  assert.equal(await second, 'new');
});
