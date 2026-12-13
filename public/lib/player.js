const SDK_SRC = 'https://sdk.scdn.co/spotify-player.js';
let sdkLoading = null;

function loadSdk() {
  if (window.Spotify) return Promise.resolve();
  if (sdkLoading) return sdkLoading;
  sdkLoading = new Promise((resolve, reject) => {
    const previous = window.onSpotifyWebPlaybackSDKReady;
    window.onSpotifyWebPlaybackSDKReady = () => { previous?.(); resolve(); };
    const script = document.createElement('script');
    script.src = SDK_SRC;
    script.async = true;
    script.onerror = () => reject(new Error('Could not load the Spotify player. Check your connection.'));
    document.head.append(script);
  });
  return sdkLoading;
}

const SDK_ERRORS = ['initialization_error', 'authentication_error', 'account_error', 'playback_error'];

/**
 * Start the Web Playback SDK player for the magic (second) account.
 * Resolves once the player is "ready" with its device id.
 */
export async function createMagicPlayer({ getToken, volume = 0.7 }) {
  await loadSdk();
  const stateListeners = [];
  const errorListeners = [];

  const player = new window.Spotify.Player({
    name: 'Magic Window',
    getOAuthToken: (cb) => { getToken().then(cb, () => {}); },
    volume,
  });

  for (const kind of SDK_ERRORS) {
    player.addListener(kind, (e) => errorListeners.forEach((cb) => cb(kind, e?.message || kind)));
  }
  player.addListener('player_state_changed', (state) => stateListeners.forEach((cb) => cb(state)));

  const ready = new Promise((resolve, reject) => {
    player.addListener('ready', ({ device_id }) => resolve(device_id));
    for (const kind of ['initialization_error', 'authentication_error', 'account_error']) {
      player.addListener(kind, ({ message }) => reject(new Error(message)));
    }
  });

  if (!(await player.connect())) throw new Error('The player could not connect to Spotify.');
  const deviceId = await ready;

  return {
    deviceId,
    togglePlay: () => player.togglePlay(),
    getState: () => player.getCurrentState(),
    pause: () => player.pause(),
    resume: () => player.resume(),
    seek: (ms) => player.seek(Math.max(0, ms)),
    skip: async (deltaMs) => {
      const state = await player.getCurrentState();
      if (state) await player.seek(Math.max(0, state.position + deltaMs));
    },
    setVolume: (fraction) => player.setVolume(Math.min(1, Math.max(0, fraction))),
    onState: (cb) => stateListeners.push(cb),
    onError: (cb) => errorListeners.push(cb),
  };
}
