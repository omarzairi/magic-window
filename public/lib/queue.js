const KEY = 'mw.queue';

function load(storage) {
  try {
    const saved = JSON.parse(storage.getItem(KEY));
    return Array.isArray(saved) ? saved.filter((item) => typeof item?.uri === 'string') : [];
  } catch {
    return []; // a damaged queue is not worth an error: start over
  }
}

/**
 * The podcast "up next" list, saved so it survives closing the window.
 * Items are { uri, kind: 'episode' | 'chapter', title, show, image, durationMs }.
 */
export function createQueue({ storage, onChange = () => {} }) {
  let items = load(storage);
  const list = () => items.slice();
  const indexOf = (uri) => items.findIndex((item) => item.uri === uri);

  function commit(next) {
    items = next;
    storage.setItem(KEY, JSON.stringify(items));
    onChange(list());
  }

  return {
    list,
    get size() { return items.length; },
    has: (uri) => indexOf(uri) !== -1,
    add(item) {
      if (indexOf(item.uri) !== -1) return false;
      commit([...items, item]);
      return true;
    },
    remove(uri) {
      if (indexOf(uri) !== -1) commit(items.filter((item) => item.uri !== uri));
    },
    move(uri, delta) {
      const from = indexOf(uri);
      const to = Math.min(items.length - 1, Math.max(0, from + delta));
      if (from === -1 || from === to) return;
      const next = items.slice();
      next.splice(to, 0, ...next.splice(from, 1));
      commit(next);
    },
    shift() {
      if (!items.length) return null;
      const [first, ...rest] = items;
      commit(rest);
      return first;
    },
    clear() {
      if (items.length) commit([]);
    },
  };
}
