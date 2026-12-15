const KEY = 'mw.mix';
const DUCK_SHARE = 0.35; // when first turned on, music under a podcast plays at about a third

/**
 * How loud each side plays. With auto-duck on, music sits at musicUnder while the podcast
 * plays and comes back up to musicAlone when it pauses. Levels are percents.
 */
export const DEFAULT_MIX = Object.freeze({ podcast: 70, musicUnder: 20, musicAlone: 60, duck: true });

const level = (value, fallback) => (Number.isFinite(value) ? Math.min(100, Math.max(0, Math.round(value))) : fallback);

export function loadMix(storage) {
  let saved = null;
  try {
    saved = JSON.parse(storage.getItem(KEY));
  } catch {
    saved = null;
  }
  if (!saved || typeof saved !== 'object') return { ...DEFAULT_MIX };
  return {
    podcast: level(saved.podcast, DEFAULT_MIX.podcast),
    musicUnder: level(saved.musicUnder, DEFAULT_MIX.musicUnder),
    musicAlone: level(saved.musicAlone, DEFAULT_MIX.musicAlone),
    duck: typeof saved.duck === 'boolean' ? saved.duck : DEFAULT_MIX.duck,
  };
}

export const saveMix = (storage, mix) => storage.setItem(KEY, JSON.stringify(mix));

/** The music level to fade to, or null when auto-duck is off and the music is left alone. */
export const musicTarget = (mix, podcastPlaying) => {
  if (!mix.duck) return null;
  return podcastPlaying ? mix.musicUnder : mix.musicAlone;
};

/** The music slider moved: it sets the level for the situation right now. */
export function withMusicLevel(mix, value, podcastPlaying) {
  if (!mix.duck) return { ...mix, musicUnder: value, musicAlone: value };
  return podcastPlaying ? { ...mix, musicUnder: value } : { ...mix, musicAlone: value };
}

export function withDuck(mix, on, musicNow) {
  if (!on) return { ...mix, duck: false };
  if (mix.musicUnder < mix.musicAlone) return { ...mix, duck: true };
  const alone = level(musicNow, mix.musicAlone);
  return { ...mix, duck: true, musicAlone: alone, musicUnder: Math.round(alone * DUCK_SHARE) };
}

/** Put the music in front and the podcast behind it, or back again. */
export function swapFocus(mix) {
  const swapped = { ...mix, podcast: mix.musicUnder, musicUnder: mix.podcast };
  return mix.duck ? swapped : { ...swapped, musicAlone: mix.podcast };
}

const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2);

/** Whole-percent steps from `from` to `to` (excluding `from`), eased in and out. */
export function fadeSteps(from, to, count) {
  const steps = [];
  for (let i = 1; i <= count; i += 1) {
    const value = Math.round(from + (to - from) * ease(i / count));
    if (value !== (steps.at(-1) ?? from)) steps.push(value);
  }
  return steps;
}

/** Runs one fade at a time; starting a new fade cancels the old one. */
export function createFader({ apply, stepMs, steps }) {
  let timer = null;
  const cancel = () => { clearTimeout(timer); timer = null; };
  return {
    cancel,
    fadeTo(from, to) {
      cancel();
      const queue = fadeSteps(from, to, steps);
      const next = () => {
        const value = queue.shift();
        if (value === undefined) return;
        apply(value);
        timer = queue.length ? setTimeout(next, stepMs) : null;
      };
      next();
    },
  };
}
