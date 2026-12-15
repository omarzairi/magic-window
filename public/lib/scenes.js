const KEY = 'mw.scenes';
const MAX_SCENES = 12;

function load(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter((s) => s && typeof s.id === 'string') : [];
  } catch {
    return [];
  }
}

/**
 * Saved setups: { id, name, podcast, music, mix, speed }. podcast is
 * { uri, kind, bookId, title, show, image } and music is { uri, name, image }; either may be null.
 */
export function createScenes({ storage, onChange = () => {} }) {
  let items = load(storage);
  const commit = (next) => {
    items = next;
    storage.setItem(KEY, JSON.stringify(items));
    onChange(items.slice());
  };
  return {
    list: () => items.slice(),
    add(scene) {
      const saved = { ...scene, id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}` };
      commit([saved, ...items].slice(0, MAX_SCENES));
      return saved;
    },
    remove: (id) => commit(items.filter((s) => s.id !== id)),
  };
}

/** "Huberman Lab + Lo-fi", or whichever half exists. */
export function sceneName(podcast, music) {
  const parts = [podcast && (podcast.show || podcast.title), music?.name].filter(Boolean);
  return parts.length ? parts.join(' + ') : 'My scene';
}

/** Where to continue a book: a chapter in progress, else the one after the last finished, else the saved one. */
export function pickChapter(chapters, savedUri) {
  let inProgress = -1;
  let lastDone = -1;
  chapters.forEach((ch, i) => {
    const resume = ch.resume_point;
    if (resume?.fully_played) lastDone = i;
    else if (resume?.resume_position_ms > 0) inProgress = i;
  });
  if (inProgress !== -1) return inProgress;
  if (lastDone !== -1 && lastDone + 1 < chapters.length) return lastDone + 1;
  return Math.max(0, chapters.findIndex((ch) => ch.uri === savedUri));
}
