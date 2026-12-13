import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../public/lib/spotify-api.js';
import { decideTakeover, runTakeover } from '../public/lib/takeover.js';

const URI = 'spotify:episode:4rOoJ6Egrf8K2IrywzwOMk';
const playingEpisode = {
  is_playing: true,
  currently_playing_type: 'episode',
  progress_ms: 123000,
  item: { uri: URI, name: 'Episode 12' },
};

function fakeAccounts({ current = playingEpisode, playOutcomes = [] } = {}) {
  const log = [];
  const waits = [];
  let plays = 0;
  const mainApi = {
    getCurrentlyPlaying: async () => { log.push('main.getCurrentlyPlaying'); return current; },
    pause: async () => { log.push('main.pause'); },
    resume: async () => { log.push('main.resume'); },
  };
  const magicApi = {
    play: async (...args) => {
      log.push(['magic.play', ...args]);
      const outcome = playOutcomes[plays++];
      if (outcome instanceof Error) throw outcome;
    },
  };
  const wait = async (ms) => { waits.push(ms); };
  return { log, waits, mainApi, magicApi, wait };
}

test('idle, paused and songs are not taken over', () => {
  assert.deepEqual(decideTakeover(null), { action: 'none', reason: 'idle' });
  assert.deepEqual(decideTakeover({ ...playingEpisode, is_playing: false }), { action: 'none', reason: 'paused' });
  assert.deepEqual(
    decideTakeover({ ...playingEpisode, currently_playing_type: 'track', item: { uri: 'spotify:track:x', name: 'Song' } }),
    { action: 'none', reason: 'not-podcast' },
  );
  assert.deepEqual(decideTakeover({ ...playingEpisode, item: null }), { action: 'none', reason: 'not-podcast' });
});

test('a playing episode is taken over at its position', () => {
  assert.deepEqual(decideTakeover(playingEpisode), {
    action: 'takeover', uri: URI, positionMs: 123000, title: 'Episode 12',
  });
});

test('runTakeover pauses main before playing on magic', async () => {
  const { log, mainApi, magicApi, wait } = fakeAccounts();
  const decision = await runTakeover({ mainApi, magicApi, deviceId: 'dev', wait });
  assert.equal(decision.action, 'takeover');
  assert.deepEqual(log, ['main.getCurrentlyPlaying', 'main.pause', ['magic.play', 'dev', URI, 123000]]);
});

test('runTakeover leaves main alone when there is nothing to take over', async () => {
  const { log, mainApi, magicApi, wait } = fakeAccounts({ current: null });
  assert.deepEqual(await runTakeover({ mainApi, magicApi, deviceId: 'dev', wait }), { action: 'none', reason: 'idle' });
  assert.deepEqual(log, ['main.getCurrentlyPlaying']);
});

test('runTakeover resumes main when magic play fails', async () => {
  const { log, mainApi, magicApi, wait } = fakeAccounts({ playOutcomes: [new ApiError(500, 'Server error', null)] });
  await assert.rejects(runTakeover({ mainApi, magicApi, deviceId: 'dev', wait }), (e) => e.status === 500);
  assert.deepEqual(log.at(-1), 'main.resume');
  assert.equal(log.filter((entry) => entry === 'main.resume').length, 1);
});

test('runTakeover survives the device-not-registered 404', async () => {
  const { log, waits, mainApi, magicApi, wait } = fakeAccounts({
    playOutcomes: [new ApiError(404, 'Device not found', null), undefined],
  });
  const decision = await runTakeover({ mainApi, magicApi, deviceId: 'dev', wait });
  assert.equal(decision.action, 'takeover');
  assert.deepEqual(waits, [1000]);
  assert.equal(log.filter((entry) => entry[0] === 'magic.play').length, 2);
  assert.ok(!log.includes('main.resume'));
});
