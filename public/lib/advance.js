export const END_WINDOW_MS = 4000;

/**
 * Did the player finish what it was playing by itself (so the queue may go on)?
 * prev: { uri, paused, positionMs, durationMs, nextUri } just before the new state, with
 *       positionMs carried forward to now; nextUri is what Spotify said would play next.
 * next: { uri, paused, positionMs, durationMs } from the new state, or null.
 */
export function endedNaturally(prev, next) {
  if (!prev?.uri || prev.paused || !prev.durationMs || !next) return false;
  if (prev.durationMs - prev.positionMs > END_WINDOW_MS) return false;
  if (next.uri !== prev.uri) return next.uri !== prev.nextUri; // Spotify's own next chapter is fine
  return next.paused && (next.positionMs < END_WINDOW_MS || next.durationMs - next.positionMs < 1000);
}
