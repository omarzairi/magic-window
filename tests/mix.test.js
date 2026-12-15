import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MIX, createFader, fadeSteps, loadMix, musicTarget, saveMix, swapFocus, withDuck, withMusicLevel,
} from '../public/lib/mix.js';
import { createMemoryStorage } from './helpers/memory-storage.js';

const mix = { podcast: 70, musicUnder: 20, musicAlone: 60, duck: true };

test('with auto-duck the music sits under the podcast and fills the gaps', () => {
  assert.equal(musicTarget(mix, true), 20);
  assert.equal(musicTarget(mix, false), 60);
  assert.equal(musicTarget({ ...mix, duck: false }, true), null);
});

test('the music slider sets the level for what is happening now', () => {
  assert.deepEqual(withMusicLevel(mix, 25, true), { ...mix, musicUnder: 25 });
  assert.deepEqual(withMusicLevel(mix, 80, false), { ...mix, musicAlone: 80 });
  assert.deepEqual(withMusicLevel({ ...mix, duck: false }, 40, true), { ...mix, duck: false, musicUnder: 40, musicAlone: 40 });
});

test('turning auto-duck on keeps saved levels, or ducks to about a third', () => {
  assert.deepEqual(withDuck({ ...mix, duck: false }, true, 90), mix);
  const flat = { podcast: 70, musicUnder: 50, musicAlone: 50, duck: false };
  assert.deepEqual(withDuck(flat, true, 60), { podcast: 70, musicUnder: 21, musicAlone: 60, duck: true });
  assert.deepEqual(withDuck(mix, false, 20), { ...mix, duck: false });
});

test('swap focus trades the podcast level with the music level under it', () => {
  assert.deepEqual(swapFocus(mix), { ...mix, podcast: 20, musicUnder: 70 });
  assert.deepEqual(swapFocus({ ...mix, duck: false }), { podcast: 20, musicUnder: 70, musicAlone: 70, duck: false });
});

test('the mix is saved, and a missing or damaged one falls back to defaults', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadMix(storage), DEFAULT_MIX);
  saveMix(storage, mix);
  assert.deepEqual(loadMix(storage), mix);
  assert.deepEqual(loadMix(createMemoryStorage({ 'mw.mix': '{"podcast":"loud"' })), DEFAULT_MIX);
  assert.deepEqual(loadMix(createMemoryStorage({ 'mw.mix': '{"podcast":150,"duck":false}' })), { ...DEFAULT_MIX, podcast: 100, duck: false });
});

test('fadeSteps eases to the target in whole percents', () => {
  const steps = fadeSteps(60, 20, 5);
  assert.equal(steps.at(-1), 20);
  assert.ok(steps.every((v, i) => i === 0 || v < steps[i - 1]), `not falling: ${steps}`);
  assert.deepEqual(fadeSteps(30, 30, 5), []);
  assert.deepEqual(fadeSteps(30, 31, 5), [31]);
});

test('a new fade replaces the one still running', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const applied = [];
  const fader = createFader({ apply: (v) => applied.push(v), stepMs: 100, steps: 4 });
  fader.fadeTo(0, 100);
  t.mock.timers.tick(100);
  fader.fadeTo(applied.at(-1), 10);
  for (let i = 0; i < 10; i += 1) t.mock.timers.tick(100);
  assert.equal(applied.at(-1), 10);
  assert.ok(!applied.includes(100), `old fade kept going: ${applied}`);
});
