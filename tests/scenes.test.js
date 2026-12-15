import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createScenes, sceneName, pickChapter } from '../public/lib/scenes.js';
import { createMemoryStorage } from './helpers/memory-storage.js';

const scene = (name) => ({ name, podcast: null, music: { uri: 'spotify:playlist:p', name: 'Lo-fi', image: '' }, mix: {}, speed: 1 });

test('scenes are saved newest first and can be removed', () => {
  const storage = createMemoryStorage();
  const scenes = createScenes({ storage });
  const a = scenes.add(scene('Study'));
  scenes.add(scene('Sleep'));
  assert.deepEqual(scenes.list().map((s) => s.name), ['Sleep', 'Study']);
  assert.ok(a.id);
  scenes.remove(a.id);
  assert.deepEqual(createScenes({ storage }).list().map((s) => s.name), ['Sleep']);
});

test('a damaged scene list starts empty', () => {
  assert.deepEqual(createScenes({ storage: createMemoryStorage({ 'mw.scenes': 'nope' }) }).list(), []);
});

test('sceneName joins what plays', () => {
  assert.equal(sceneName({ show: 'Huberman Lab' }, { name: 'Lo-fi' }), 'Huberman Lab + Lo-fi');
  assert.equal(sceneName(null, { name: 'Lo-fi' }), 'Lo-fi');
  assert.equal(sceneName({ show: '', title: 'Chapter 3' }, null), 'Chapter 3');
  assert.equal(sceneName(null, null), 'My scene');
});

test('pickChapter continues a book where it is furthest along', () => {
  const ch = (id, resume) => ({ uri: `spotify:episode:${id}`, resume_point: resume });
  const done = { fully_played: true, resume_position_ms: 0 };
  const half = { fully_played: false, resume_position_ms: 5000 };
  assert.equal(pickChapter([ch('a', done), ch('b', half), ch('c', null)], 'spotify:episode:a'), 1);
  assert.equal(pickChapter([ch('a', done), ch('b', done), ch('c', null)], 'spotify:episode:a'), 2);
  assert.equal(pickChapter([ch('a', null), ch('b', null)], 'spotify:episode:b'), 1);
  assert.equal(pickChapter([ch('a', null)], 'spotify:episode:zz'), 0);
});
