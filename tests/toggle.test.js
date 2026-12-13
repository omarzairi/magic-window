import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideStop, decideToggle } from '../public/lib/toggle.js';

const podcast = (loaded, playing) => ({ loaded, playing });
const music = (active, playing) => ({ active, playing });

test('toggle pauses both when both are playing', () => {
  assert.deepEqual(decideToggle({ podcast: podcast(true, true), music: music(true, true) }),
    { podcast: 'pause', music: 'pause' });
});

test('toggle pauses only what is playing when one side is playing', () => {
  assert.deepEqual(decideToggle({ podcast: podcast(true, false), music: music(true, true) }),
    { podcast: null, music: 'pause' });
  assert.deepEqual(decideToggle({ podcast: podcast(true, true), music: music(false, false) }),
    { podcast: 'pause', music: null });
});

test('toggle resumes both when nothing is playing', () => {
  assert.deepEqual(decideToggle({ podcast: podcast(true, false), music: music(true, false) }),
    { podcast: 'resume', music: 'resume' });
});

test('toggle resumes only the side that has something to play', () => {
  assert.deepEqual(decideToggle({ podcast: podcast(false, false), music: music(true, false) }),
    { podcast: null, music: 'resume' });
});

test('toggle does nothing when neither side has anything loaded', () => {
  assert.deepEqual(decideToggle({ podcast: podcast(false, false), music: music(false, false) }),
    { podcast: null, music: null });
});

test('stop pauses whatever is playing and never resumes', () => {
  assert.deepEqual(decideStop({ podcast: podcast(true, true), music: music(true, true) }),
    { podcast: 'pause', music: 'pause' });
  assert.deepEqual(decideStop({ podcast: podcast(true, false), music: music(true, false) }),
    { podcast: null, music: null });
});
