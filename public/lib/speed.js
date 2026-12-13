// Podcast playback speed. Spotify's Web Playback SDK has no speed setting, so the
// small extension in /extension runs inside the SDK's player frame, announces
// itself with 'mw-speed-ready', and applies whatever rate this page sends it.

export const SPEEDS = [0.5, 0.8, 1, 1.2, 1.5, 1.8, 2, 2.5, 3, 3.5];
export const SDK_ORIGIN = 'https://sdk.scdn.co';

export function normalizeSpeed(value) {
  const n = Number(value);
  return SPEEDS.includes(n) ? n : 1;
}

export const formatSpeed = (rate) => `${rate}x`;

export function createSpeedBridge({ win = window, rate = 1 } = {}) {
  let frame = null;
  let current = normalizeSpeed(rate);
  const waiting = [];
  const send = () => frame?.postMessage({ type: 'mw-speed', rate: current }, SDK_ORIGIN);

  win.addEventListener('message', (event) => {
    if (event.origin !== SDK_ORIGIN || event.data?.type !== 'mw-speed-ready') return;
    const first = !frame;
    frame = event.source;
    send();
    if (first) waiting.splice(0).forEach((cb) => cb());
  });

  return {
    get available() { return Boolean(frame); },
    get rate() { return current; },
    onAvailable(cb) { if (frame) cb(); else waiting.push(cb); },
    setRate(value) {
      current = normalizeSpeed(value);
      send();
      return current;
    },
  };
}
