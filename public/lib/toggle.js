// What the master play/pause (and the Stop key) should do to each side.
// podcast: { loaded, playing }  music: { active, playing }
// Each result is 'pause', 'resume' or null (leave that side alone).

const isPlaying = ({ podcast, music }) => ({
  podcast: podcast.loaded && podcast.playing,
  music: music.active && music.playing,
});

/** If anything is playing, pause what's playing; otherwise resume whatever can play. */
export function decideToggle(sides) {
  const playing = isPlaying(sides);
  if (playing.podcast || playing.music) return decideStop(sides);
  return {
    podcast: sides.podcast.loaded ? 'resume' : null,
    music: sides.music.active ? 'resume' : null,
  };
}

/** Pause whatever is playing; never start anything. */
export function decideStop(sides) {
  const playing = isPlaying(sides);
  return {
    podcast: playing.podcast ? 'pause' : null,
    music: playing.music ? 'pause' : null,
  };
}
