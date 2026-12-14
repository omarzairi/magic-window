import { ApiError } from './spotify-api.js';
import { pickStartPosition } from './resume.js';

const DEVICE_RETRY_MS = 1000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Play an episode on the magic window's player. A freshly registered player can
 * briefly be unknown to Spotify (404), so a 404 is retried once after a second.
 */
export async function playOnMagic({ magicApi, deviceId, uri, positionMs, wait = sleep }) {
  try {
    await magicApi.play(deviceId, uri, positionMs);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 404) throw err;
    await wait(DEVICE_RETRY_MS);
    await magicApi.play(deviceId, uri, positionMs);
  }
}

async function resumePoint(api, kind, id) {
  try {
    return (await (kind === 'chapter' ? api.getChapter(id) : api.getEpisode(id)))?.resume_point;
  } catch {
    return undefined; // a failed lookup just means "no resume point from this account"
  }
}

/**
 * Start an episode (or an audiobook chapter, kind 'chapter') in the magic window from wherever
 * the user got furthest on either account. Uris in `then` play after it, in order.
 */
export async function startEpisode({ mainApi, magicApi, deviceId, episodeUri, kind = 'episode', then = [], wait }) {
  const id = episodeUri.split(':').pop();
  const [mainResume, magicResume] = await Promise.all([
    resumePoint(mainApi, kind, id),
    resumePoint(magicApi, kind, id),
  ]);
  const positionMs = pickStartPosition(mainResume, magicResume);
  const uri = then.length ? [episodeUri, ...then] : episodeUri;
  await playOnMagic({ magicApi, deviceId, uri, positionMs, wait });
  return { positionMs };
}
