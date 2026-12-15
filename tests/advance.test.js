import { test } from 'node:test';
import assert from 'node:assert/strict';
import { endedNaturally } from '../public/lib/advance.js';

const A = 'spotify:episode:a';
const B = 'spotify:episode:b';
const nearEnd = { uri: A, paused: false, positionMs: 3_598_000, durationMs: 3_600_000, nextUri: null };

test('an episode that runs out and resets to the start has ended', () => {
  assert.equal(endedNaturally(nearEnd, { uri: A, paused: true, positionMs: 0, durationMs: 3_600_000 }), true);
});

test('an episode that stops on its last second has ended', () => {
  assert.equal(endedNaturally(nearEnd, { uri: A, paused: true, positionMs: 3_600_000, durationMs: 3_600_000 }), true);
});

test('pausing in the middle is not an end', () => {
  const middle = { ...nearEnd, positionMs: 1_000_000 };
  assert.equal(endedNaturally(middle, { uri: A, paused: true, positionMs: 1_000_000, durationMs: 3_600_000 }), false);
});

test('something else starting right at the end, like autoplay, counts as an end', () => {
  assert.equal(endedNaturally(nearEnd, { uri: B, paused: false, positionMs: 0, durationMs: 60_000 }), true);
});

test('Spotify moving on to the chapter it was handed is not an end', () => {
  assert.equal(endedNaturally({ ...nearEnd, nextUri: B }, { uri: B, paused: false, positionMs: 0, durationMs: 60_000 }), false);
});

test('a paused episode, or one the player let go of, never ends on its own', () => {
  assert.equal(endedNaturally({ ...nearEnd, paused: true }, { uri: A, paused: true, positionMs: 0, durationMs: 3_600_000 }), false);
  assert.equal(endedNaturally(nearEnd, null), false);
  assert.equal(endedNaturally(null, { uri: A, paused: true, positionMs: 0, durationMs: 1 }), false);
});
