import { playOnMagic } from './start-episode.js';

/**
 * Decide from the main account's "currently playing" whether there's a podcast
 * to move into the magic window.
 */
export function decideTakeover(currentlyPlaying) {
  if (!currentlyPlaying) return { action: 'none', reason: 'idle' };
  if (!currentlyPlaying.is_playing) return { action: 'none', reason: 'paused' };
  const { item } = currentlyPlaying;
  if (currentlyPlaying.currently_playing_type !== 'episode' || !item) {
    return { action: 'none', reason: 'not-podcast' };
  }
  return { action: 'takeover', uri: item.uri, positionMs: currentlyPlaying.progress_ms ?? 0, title: item.name };
}

/**
 * Move a podcast the main account is playing into the magic window: pause main,
 * then play the same episode at the same spot on the magic player. If the magic
 * play fails, main is resumed so the user isn't left in silence.
 */
export async function runTakeover({ mainApi, magicApi, deviceId, wait }) {
  const decision = decideTakeover(await mainApi.getCurrentlyPlaying());
  if (decision.action !== 'takeover') return decision;

  await mainApi.pause();
  try {
    await playOnMagic({ magicApi, deviceId, uri: decision.uri, positionMs: decision.positionMs, wait });
  } catch (err) {
    try {
      await mainApi.resume();
    } catch {
      // keep the original error: it explains why the take-over failed
    }
    throw err;
  }
  return decision;
}
