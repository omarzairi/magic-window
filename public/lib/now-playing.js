/** The smallest image at least minSize wide, else the largest one, else ''. */
export function pickImage(images, minSize) {
  const sorted = [...(images || [])].sort((a, b) => (a.width || 0) - (b.width || 0));
  if (!sorted.length) return '';
  return (sorted.find((img) => (img.width || 0) >= minSize) || sorted[sorted.length - 1]).url;
}

const COVER_PX = 120; // covers show at ~48 px, so this stays sharp on high-DPI screens

/** What the main account's Spotify is playing, ready for the music card (or null). */
export function describeMusic(state) {
  const item = state?.item;
  if (!state?.device || !item) return null;
  const isEpisode = item.type === 'episode';
  return {
    title: item.name || '',
    subtitle: isEpisode ? (item.show?.name || '') : (item.artists || []).map((a) => a.name).join(', '),
    image: pickImage(isEpisode ? item.images : item.album?.images, COVER_PX),
    playing: Boolean(state.is_playing),
    volume: state.device.volume_percent ?? null,
    isEpisode,
  };
}

/** The episode loaded in the magic player (an SDK state), saved so it can be continued later. */
export function describeEpisode(state) {
  const track = state?.track_window?.current_track;
  if (!track) return null;
  return {
    uri: track.uri,
    title: track.name || '',
    show: track.album?.name || (track.artists || []).map((a) => a.name).join(', '),
    image: pickImage(track.album?.images, COVER_PX),
    positionMs: state.position || 0,
    durationMs: state.duration || 0,
  };
}
