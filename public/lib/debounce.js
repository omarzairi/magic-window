/**
 * Call fn at most once per quiet period of `ms`, always with the latest args.
 * `.flush()` runs a pending call right away (e.g. when the user lets go of a slider).
 */
export function debounce(fn, ms) {
  let timer = null;
  let pendingArgs = null;

  function run() {
    timer = null;
    const args = pendingArgs;
    pendingArgs = null;
    fn(...args);
  }

  const debounced = (...args) => {
    pendingArgs = args;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  };
  debounced.flush = () => {
    if (timer === null) return;
    clearTimeout(timer);
    run();
  };
  return debounced;
}
