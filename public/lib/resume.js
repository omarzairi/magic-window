/**
 * Where to start an episode: wherever the user got furthest on either account.
 * A finished episode (on either account) starts over from the beginning.
 * Resume points are Spotify's { fully_played, resume_position_ms } objects.
 */
export function pickStartPosition(mainResume, magicResume) {
  const points = [mainResume, magicResume].filter(Boolean);
  if (points.some((point) => point.fully_played)) return 0;
  return Math.max(0, ...points.map((point) => point.resume_position_ms ?? 0));
}
