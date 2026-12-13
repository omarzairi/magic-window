import { test } from 'node:test';
import assert from 'node:assert/strict';
import { debounce } from '../public/lib/debounce.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('rapid calls send only the last value', async () => {
  const calls = [];
  const d = debounce((v) => calls.push(v), 20);
  d(10); d(40); d(73);
  await sleep(40);
  assert.deepEqual(calls, [73]);
});

test('flush sends the pending value immediately', async () => {
  const calls = [];
  const d = debounce((v) => calls.push(v), 1000);
  d(5);
  d.flush();
  assert.deepEqual(calls, [5]);
  await sleep(10);
  assert.deepEqual(calls, [5]); // not sent twice
});

test('flush with nothing pending does nothing', () => {
  const calls = [];
  const d = debounce((v) => calls.push(v), 20);
  d.flush();
  assert.deepEqual(calls, []);
});
