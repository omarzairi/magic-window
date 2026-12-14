import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../public/lib/spotify-api.js';
import { playOnMagic, startEpisode } from '../public/lib/start-episode.js';

const ID = '4rOoJ6Egrf8K2IrywzwOMk';
const URI = `spotify:episode:${ID}`;

function recordingPlayer(outcomes) {
  const calls = [];
  return {
    calls,
    play: async (...args) => {
      calls.push(args);
      const outcome = outcomes[calls.length - 1];
      if (outcome instanceof Error) throw outcome;
    },
  };
}

function recordingWait() {
  const waits = [];
  const wait = async (ms) => { waits.push(ms); };
  wait.waits = waits;
  return wait;
}

test('startEpisode plays at the furthest point even if one lookup fails', async () => {
  const lookups = [];
  const mainApi = { getEpisode: async (id) => { lookups.push(['main', id]); throw new ApiError(500, 'boom', null); } };
  const magicApi = {
    ...recordingPlayer([]),
    getEpisode: async (id) => {
      lookups.push(['magic', id]);
      return { resume_point: { fully_played: false, resume_position_ms: 7000 } };
    },
  };

  const result = await startEpisode({ mainApi, magicApi, deviceId: 'dev', episodeUri: URI, wait: recordingWait() });

  assert.deepEqual(result, { positionMs: 7000 });
  assert.deepEqual(lookups.sort(), [['magic', ID], ['main', ID]]);
  assert.deepEqual(magicApi.calls, [['dev', URI, 7000]]);
});

test('playOnMagic retries once after 1 s on 404 then succeeds', async () => {
  const magicApi = recordingPlayer([new ApiError(404, 'Device not found', null), undefined]);
  const wait = recordingWait();
  await playOnMagic({ magicApi, deviceId: 'dev', uri: URI, positionMs: 500, wait });
  assert.deepEqual(wait.waits, [1000]);
  assert.equal(magicApi.calls.length, 2);
  assert.deepEqual(magicApi.calls[1], ['dev', URI, 500]);
});

test('playOnMagic gives up when the retry also fails', async () => {
  const magicApi = recordingPlayer([new ApiError(404, 'Device not found', null), new ApiError(404, 'Device not found', null)]);
  await assert.rejects(
    playOnMagic({ magicApi, deviceId: 'dev', uri: URI, positionMs: 0, wait: recordingWait() }),
    (e) => e.status === 404,
  );
  assert.equal(magicApi.calls.length, 2);
});

test('playOnMagic does not retry other errors', async () => {
  const magicApi = recordingPlayer([new ApiError(403, 'Premium required', null)]);
  const wait = recordingWait();
  await assert.rejects(
    playOnMagic({ magicApi, deviceId: 'dev', uri: URI, positionMs: 0, wait }),
    (e) => e.status === 403,
  );
  assert.equal(magicApi.calls.length, 1);
  assert.deepEqual(wait.waits, []);
});

test('startEpisode reads a chapter resume point and queues the chapters after it', async () => {
  const lookups = [];
  const chapterApi = (who, ms) => ({
    getEpisode: async () => { throw new Error('chapters are not episodes'); },
    getChapter: async (id) => {
      lookups.push([who, id]);
      return { resume_point: { fully_played: false, resume_position_ms: ms } };
    },
  });
  const mainApi = chapterApi('main', 90_000);
  const magicApi = { ...recordingPlayer([]), ...chapterApi('magic', 3000) };

  const result = await startEpisode({
    mainApi, magicApi, deviceId: 'dev', episodeUri: URI, kind: 'chapter',
    then: ['spotify:episode:next1', 'spotify:episode:next2'], wait: recordingWait(),
  });

  assert.deepEqual(result, { positionMs: 90_000 });
  assert.deepEqual(lookups.sort(), [['magic', ID], ['main', ID]]);
  assert.deepEqual(magicApi.calls, [['dev', [URI, 'spotify:episode:next1', 'spotify:episode:next2'], 90_000]]);
});
