// Runs inside Spotify's player frame (sdk.scdn.co) and applies the playback speed
// the Magic Window page asks for to the frame's audio. Only the Magic Window page
// can talk to it, and it only loads in the Magic Window's own Edge profile.
(() => {
  if (window.top === window) return; // only the embedded player frame
  const PAGE_ORIGIN = 'http://127.0.0.1:8888';
  let rate = 1;
  const media = new Set();

  const apply = (el) => {
    if (el.defaultPlaybackRate !== rate) el.defaultPlaybackRate = rate;
    if (el.playbackRate !== rate) el.playbackRate = rate;
  };

  const watch = (el) => {
    if (!media.has(el)) {
      media.add(el);
      // the player resets the rate whenever it loads new audio, so put it back
      for (const type of ['loadedmetadata', 'play', 'ratechange']) el.addEventListener(type, () => apply(el));
    }
    apply(el);
  };

  // The player's media element may never be attached to the page, so catch it
  // when it starts playing.
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function playWithRate(...args) {
    watch(this);
    return play.apply(this, args);
  };

  window.addEventListener('message', (event) => {
    if (event.origin !== PAGE_ORIGIN || event.data?.type !== 'mw-speed') return;
    rate = Number(event.data.rate) || 1;
    document.querySelectorAll('audio, video').forEach(watch);
    media.forEach(apply);
  });

  window.parent.postMessage({ type: 'mw-speed-ready' }, PAGE_ORIGIN);
})();
