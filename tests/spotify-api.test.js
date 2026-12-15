import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createApi } from '../public/lib/spotify-api.js';
import { fakeFetch, jsonResponse } from './helpers/fake-fetch.js';

const BASE = 'https://api.spotify.com/v1';

function apiWith(handler) {
  const fetch = fakeFetch(handler);
  const api = createApi({ getToken: async () => 'TOKEN', fetchImpl: fetch });
  return { api, fetch };
}

test('sends the bearer token', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { id: 'me' }));
  assert.deepEqual(await api.getMe(), { id: 'me' });
  assert.equal(fetch.calls[0].url, `${BASE}/me`);
  assert.equal(fetch.calls[0].init.method, 'GET');
  assert.equal(fetch.calls[0].init.headers.authorization, 'Bearer TOKEN');
});

test('returns null on 204', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  assert.equal(await api.getCurrentlyPlaying(), null);
  assert.equal(fetch.calls[0].url, `${BASE}/me/player/currently-playing?additional_types=episode`);
});

test('throws ApiError with status and retryAfter on 429', async () => {
  const { api } = apiWith(() => jsonResponse(429, { error: { status: 429, message: 'API rate limit exceeded' } }, { 'retry-after': '3' }));
  await assert.rejects(api.pause(), (e) => e instanceof ApiError && e.status === 429 && e.retryAfter === 3
    && e.message === 'API rate limit exceeded');
});

test('pause and resume use the player endpoints without a body', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.pause();
  await api.resume();
  assert.deepEqual(fetch.calls.map((c) => [c.init.method, c.url, c.init.body]), [
    ['PUT', `${BASE}/me/player/pause`, undefined],
    ['PUT', `${BASE}/me/player/play`, undefined],
  ]);
});

test('next and previous skip on the active device', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.next();
  await api.previous();
  assert.deepEqual(fetch.calls.map((c) => [c.init.method, c.url, c.init.body]), [
    ['POST', `${BASE}/me/player/next`, undefined],
    ['POST', `${BASE}/me/player/previous`, undefined],
  ]);
});

test('setVolume clamps and rounds', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.setVolume(104.6);
  await api.setVolume(-3);
  await api.setVolume(41.6);
  assert.deepEqual(fetch.calls.map((c) => c.url), [
    `${BASE}/me/player/volume?volume_percent=100`,
    `${BASE}/me/player/volume?volume_percent=0`,
    `${BASE}/me/player/volume?volume_percent=42`,
  ]);
});

test('play sends device id, uri and rounded position', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.play('dev 1', 'spotify:episode:abc', 12345.7);
  const [call] = fetch.calls;
  assert.equal(call.init.method, 'PUT');
  assert.equal(call.url, `${BASE}/me/player/play?device_id=dev+1`);
  assert.equal(call.init.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(call.init.body), { uris: ['spotify:episode:abc'], position_ms: 12346 });
});

test('play never sends a negative position', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.play('dev', 'spotify:episode:abc', -50);
  assert.equal(JSON.parse(fetch.calls[0].init.body).position_ms, 0);
});

test('getSavedShows unwraps shows', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { items: [{ show: { id: 's1' } }, { show: { id: 's2' } }] }));
  assert.deepEqual(await api.getSavedShows(), [{ id: 's1' }, { id: 's2' }]);
  assert.equal(fetch.calls[0].url, `${BASE}/me/shows?limit=50`);
});

test('getShowEpisodes and getEpisode use the token market', async () => {
  const { api, fetch } = apiWith((url) => jsonResponse(200, url.includes('/shows/')
    ? { items: [{ id: 'e1' }, null] }
    : { id: 'e9' }));
  assert.deepEqual(await api.getShowEpisodes('s1'), [{ id: 'e1' }]);
  assert.deepEqual(await api.getEpisode('e9'), { id: 'e9' });
  assert.deepEqual(fetch.calls.map((c) => c.url), [
    `${BASE}/shows/s1/episodes?limit=50&market=from_token`,
    `${BASE}/episodes/e9?market=from_token`,
  ]);
});

test('getPlaybackState asks for episodes too', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { device: { volume_percent: 30 } }));
  assert.equal((await api.getPlaybackState()).device.volume_percent, 30);
  assert.equal(fetch.calls[0].url, `${BASE}/me/player?additional_types=episode`);
});

test('search encodes the query and drops null items', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, {
    shows: { items: [{ id: 's1' }, null] },
    episodes: { items: [null, { id: 'e1' }] },
  }));
  assert.deepEqual(await api.search('rock & roll'), { shows: [{ id: 's1' }], episodes: [{ id: 'e1' }], audiobooks: [] });
  assert.equal(fetch.calls[0].url, `${BASE}/search?q=rock+%26+roll&type=show%2Cepisode%2Caudiobook&limit=10&market=from_token`);
});

test('play sends a list of uris so the rest of a book follows', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.play('dev', ['spotify:episode:c1', 'spotify:episode:c2'], 0);
  assert.deepEqual(JSON.parse(fetch.calls[0].init.body).uris, ['spotify:episode:c1', 'spotify:episode:c2']);
});

test('getSavedAudiobooks reads the library and unwraps wrapped items', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { items: [{ id: 'b1' }, { audiobook: { id: 'b2' } }, null] }));
  assert.deepEqual(await api.getSavedAudiobooks(), [{ id: 'b1' }, { id: 'b2' }]);
  assert.equal(fetch.calls[0].url, `${BASE}/me/audiobooks?limit=50`);
});

test('getAudiobookChapters follows pages until the last one', async () => {
  const { api, fetch } = apiWith((url) => jsonResponse(200, url.includes('offset=0')
    ? { items: [{ id: 'c1' }, null], next: `${BASE}/audiobooks/b1/chapters?offset=50` }
    : { items: [{ id: 'c2' }], next: null }));
  assert.deepEqual(await api.getAudiobookChapters('b1'), [{ id: 'c1' }, { id: 'c2' }]);
  assert.deepEqual(fetch.calls.map((c) => c.url), [
    `${BASE}/audiobooks/b1/chapters?limit=50&offset=0&market=from_token`,
    `${BASE}/audiobooks/b1/chapters?limit=50&offset=50&market=from_token`,
  ]);
});

test('getChapter uses the token market', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { id: 'c9' }));
  assert.deepEqual(await api.getChapter('c9'), { id: 'c9' });
  assert.equal(fetch.calls[0].url, `${BASE}/chapters/c9?market=from_token`);
});

test('search also finds audiobooks', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, {
    shows: { items: [] }, episodes: { items: [] }, audiobooks: { items: [{ id: 'b1' }, null] },
  }));
  assert.deepEqual((await api.search('dune')).audiobooks, [{ id: 'b1' }]);
  assert.equal(fetch.calls[0].url, `${BASE}/search?q=dune&type=show%2Cepisode%2Caudiobook&limit=10&market=from_token`);
});

test('getDevices lists the account devices', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { devices: [{ id: 'd1', type: 'Computer' }] }));
  assert.deepEqual(await api.getDevices(), [{ id: 'd1', type: 'Computer' }]);
  assert.equal(fetch.calls[0].url, `${BASE}/me/player/devices`);
});

test('playMusic starts a playlist as a context and a single track by uri', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(204));
  await api.playMusic('spotify:playlist:p1');
  await api.playMusic('spotify:track:t1', 'dev 2');
  assert.deepEqual(fetch.calls.map((c) => [c.url, JSON.parse(c.init.body)]), [
    [`${BASE}/me/player/play`, { context_uri: 'spotify:playlist:p1' }],
    [`${BASE}/me/player/play?device_id=dev+2`, { uris: ['spotify:track:t1'] }],
  ]);
});

test('getContextInfo names playlists, albums and artists, and skips the rest', async () => {
  const { api, fetch } = apiWith(() => jsonResponse(200, { name: 'Lo-fi', images: [{ url: 'u', width: 300 }] }));
  assert.deepEqual(await api.getContextInfo('spotify:playlist:p1'), { name: 'Lo-fi', image: 'u' });
  await api.getContextInfo('spotify:album:a1');
  await api.getContextInfo('spotify:artist:r1');
  assert.equal(await api.getContextInfo('spotify:user:me:collection'), null);
  assert.deepEqual(fetch.calls.map((c) => c.url), [
    `${BASE}/playlists/p1?fields=name%2Cimages`,
    `${BASE}/albums/a1`,
    `${BASE}/artists/r1`,
  ]);
});
