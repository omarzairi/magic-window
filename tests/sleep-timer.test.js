import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSleepTimer } from '../public/lib/sleep-timer.js';

const MIN = 60_000;

function setup(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const fired = [];
  const timer = createSleepTimer({ onFire: () => fired.push(Date.now()) });
  return { timer, fired };
}

test('fires once the chosen minutes have passed', (t) => {
  const { timer, fired } = setup(t);
  timer.setMinutes(15);
  t.mock.timers.tick(15 * MIN - 1);
  assert.equal(fired.length, 0);
  t.mock.timers.tick(1);
  assert.equal(fired.length, 1);
  assert.equal(timer.mode, null);
});

test('counts down the time left', (t) => {
  const { timer } = setup(t);
  timer.setMinutes(5);
  t.mock.timers.tick(2 * MIN);
  assert.equal(timer.remainingMs(), 3 * MIN);
});

test('clear cancels the timer', (t) => {
  const { timer, fired } = setup(t);
  timer.setMinutes(5);
  timer.clear();
  t.mock.timers.tick(10 * MIN);
  assert.equal(fired.length, 0);
  assert.equal(timer.mode, null);
  assert.equal(timer.remainingMs(), 0);
});

test('choosing a new time replaces the old one', (t) => {
  const { timer, fired } = setup(t);
  timer.setMinutes(5);
  timer.setMinutes(30);
  t.mock.timers.tick(5 * MIN);
  assert.equal(fired.length, 0);
  t.mock.timers.tick(25 * MIN);
  assert.equal(fired.length, 1);
});

test('end of episode follows the time left in the episode', (t) => {
  const { timer, fired } = setup(t);
  timer.setEndOfEpisode(10 * MIN, true);
  assert.equal(timer.mode, 'end');
  timer.updateEpisode(4 * MIN, true); // the listener skipped ahead
  t.mock.timers.tick(4 * MIN);
  assert.equal(fired.length, 1);
});

test('end of episode waits while the podcast is paused', (t) => {
  const { timer, fired } = setup(t);
  timer.setEndOfEpisode(2 * MIN, true);
  timer.updateEpisode(1 * MIN, false);
  t.mock.timers.tick(30 * MIN);
  assert.equal(fired.length, 0);
  assert.equal(timer.mode, 'end');
  timer.updateEpisode(1 * MIN, true);
  t.mock.timers.tick(1 * MIN);
  assert.equal(fired.length, 1);
});

test('episode updates do nothing to a minutes timer', (t) => {
  const { timer, fired } = setup(t);
  timer.setMinutes(10);
  timer.updateEpisode(1 * MIN, true);
  t.mock.timers.tick(1 * MIN);
  assert.equal(fired.length, 0);
});
