import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickStartPosition } from '../public/lib/resume.js';

const partly = (ms) => ({ fully_played: false, resume_position_ms: ms });

test('starts from 0 when no resume point or either is fully played', () => {
  assert.equal(pickStartPosition(undefined, undefined), 0);
  assert.equal(pickStartPosition({ fully_played: true, resume_position_ms: 0 }, partly(9000)), 0);
  assert.equal(pickStartPosition(partly(9000), { fully_played: true, resume_position_ms: 0 }), 0);
});

test('starts from the furthest resume point across accounts', () => {
  assert.equal(pickStartPosition(partly(1000), partly(5000)), 5000);
  assert.equal(pickStartPosition(partly(8000), partly(5000)), 8000);
  assert.equal(pickStartPosition(undefined, partly(2000)), 2000);
});
