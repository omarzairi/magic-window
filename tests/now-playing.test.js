import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeMusic, pickImage } from '../public/lib/now-playing.js';

const images = [
  { url: 'big', width: 640, height: 640 },
  { url: 'mid', width: 300, height: 300 },
  { url: 'small', width: 64, height: 64 },
];

test('pickImage takes the smallest image that is still big enough', () => {
  assert.equal(pickImage(images, 120), 'mid');
  assert.equal(pickImage(images, 48), 'small');
});

test('pickImage falls back to the largest image, or empty when there are none', () => {
  assert.equal(pickImage(images, 1000), 'big');
  assert.equal(pickImage([], 64), '');
  assert.equal(pickImage(undefined, 64), '');
});

test('describeMusic describes a track with its artists and cover', () => {
  const state = {
    is_playing: true,
    device: { volume_percent: 40 },
    item: { type: 'track', name: 'Song', artists: [{ name: 'A' }, { name: 'B' }], album: { images } },
  };
  assert.deepEqual(describeMusic(state), {
    title: 'Song', subtitle: 'A, B', image: 'mid', playing: true, volume: 40,
  });
});

test('describeMusic describes an episode with its show name', () => {
  const state = {
    is_playing: false,
    device: { volume_percent: 10 },
    item: { type: 'episode', name: 'Ep', show: { name: 'The Show' }, images },
  };
  assert.deepEqual(describeMusic(state), {
    title: 'Ep', subtitle: 'The Show', image: 'mid', playing: false, volume: 10,
  });
});

test('describeMusic is null without an active device or anything loaded', () => {
  assert.equal(describeMusic(null), null);
  assert.equal(describeMusic({ device: { volume_percent: 5 }, item: null }), null);
  assert.equal(describeMusic({ device: null, item: { type: 'track', name: 'x' } }), null);
});
