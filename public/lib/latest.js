export const STALE = Symbol('stale');

/**
 * Wraps async calls so only the newest one's answer counts: an older call that
 * finishes later resolves to STALE (even if it failed), so search-as-you-type
 * never shows results for text the user has already changed.
 */
export function latestOnly() {
  let newest = 0;
  return async (fn) => {
    const mine = ++newest;
    try {
      const result = await fn();
      return mine === newest ? result : STALE;
    } catch (err) {
      if (mine !== newest) return STALE;
      throw err;
    }
  };
}
