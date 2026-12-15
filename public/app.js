import { AuthError, createAuth } from './lib/auth.js';
import { createApi } from './lib/spotify-api.js';
import { checkAccounts } from './lib/accounts.js';
import { createMagicPlayer } from './lib/player.js';
import { runTakeover } from './lib/takeover.js';
import { debounce } from './lib/debounce.js';
import { playOnMagic, startEpisode } from './lib/start-episode.js';
import { decideStop, decideToggle } from './lib/toggle.js';
import { SPEEDS, createSpeedBridge, formatSpeed } from './lib/speed.js';
import { SLEEP_CHOICES, createSleepTimer } from './lib/sleep-timer.js';
import { describeEpisode, describeMusic } from './lib/now-playing.js';
import { createQueue } from './lib/queue.js';
import { endedNaturally } from './lib/advance.js';
import { createScenes, pickChapter, sceneName } from './lib/scenes.js';
import { createFader, loadMix, musicTarget, saveMix, swapFocus, withDuck, withMusicLevel } from './lib/mix.js';
import { icon } from './ui/icons.js';
import { attachMenu } from './ui/menu.js';
import { buildLibrary } from './ui/library.js';
import { artTint } from './ui/tint.js';
import { addResizeGrip } from './ui/resize.js';

const $ = (id) => document.getElementById(id);
const cap = (s) => s[0].toUpperCase() + s.slice(1);

const screens = { loading: $('loading'), setup: $('setup'), main: $('main') };
function show(name) {
  for (const [key, el] of Object.entries(screens)) el.hidden = key !== name;
}

const auth = createAuth({ storage: localStorage });
const mainApi = createApi({ getToken: () => auth.getAccessToken('main') });
const magicApi = createApi({ getToken: () => auth.getAccessToken('magic') });

const me = { main: null, magic: null }; // cached getMe() per role

// One SSE connection for the whole page life, so the launcher counts this window
// as "open" (and can summon it) even on the loading/setup screen, before login.
// This is what stops a second press of the shortcut from opening a duplicate window.
let onSummon = () => {};
let onToggle = () => {};
let onStop = () => {};
const summonStream = new EventSource('/events');
summonStream.addEventListener('summon', () => onSummon());
summonStream.addEventListener('toggle', () => onToggle());
summonStream.addEventListener('stop', () => onStop());

const setNotice = (msg = '') => { $('setupNotice').textContent = msg; };

/* ---------- setup screen ---------- */
function refreshSetup() {
  const hasClient = Boolean(auth.getClientId());
  if (auth.getClientId() && !$('clientId').value) $('clientId').value = auth.getClientId();
  for (const role of ['main', 'magic']) {
    const connected = Boolean(me[role]);
    $(`${role}Name`).textContent = connected ? (me[role].display_name || me[role].id) : 'Not connected';
    $(`${role}Name`).classList.toggle('empty', !connected);
    $(`${role}Tick`).hidden = !connected;
    const btn = $(`login${cap(role)}`);
    btn.disabled = !hasClient;
    btn.textContent = connected ? 'Reconnect' : 'Log in';
  }
}

async function loadMe(role, api) {
  if (!auth.isLoggedIn(role)) { me[role] = null; return; }
  try {
    me[role] = await api.getMe();
  } catch (err) {
    me[role] = null;
    if (err instanceof AuthError && err.code === 'login-expired') auth.logout(role);
  }
}

function decideScreen() {
  if (me.main && me.magic) {
    const verdict = checkAccounts(me.main, me.magic);
    if (!verdict.ok) {
      auth.logout('magic');
      me.magic = null;
      setNotice(verdict.message);
      refreshSetup();
      return show('setup');
    }
    setNotice('');
    show('main');
    return startMain();
  }
  refreshSetup();
  show('setup');
}

$('saveClient').onclick = () => {
  const value = $('clientId').value.trim();
  if (!value) return setNotice('Paste your Client ID first.');
  auth.setClientId(value);
  setNotice('');
  refreshSetup();
};
for (const role of ['main', 'magic']) {
  $(`login${cap(role)}`).onclick = async () => {
    try {
      location.href = await auth.beginLogin(role);
    } catch (err) {
      setNotice(err.message);
    }
  };
}

/* ---------- boot ---------- */
async function boot() {
  const params = new URLSearchParams(location.search);
  if (params.has('code')) {
    try {
      await auth.completeLogin(params.get('code'), params.get('state'));
    } catch (err) {
      setNotice(err.message);
    }
    history.replaceState(null, '', '/');
  } else if (params.has('error')) {
    setNotice('That login was cancelled. Try again.');
    history.replaceState(null, '', '/');
  }
  await Promise.all([loadMe('main', mainApi), loadMe('magic', magicApi)]);
  decideScreen();
}

/* ---------- main view ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PODCAST_VOL_KEY = 'mw.podcastVolume';
const SPEED_KEY = 'mw.speed';
const LAST_EPISODE_KEY = 'mw.lastEpisode';
const MUSIC_POLL_MS = 5_000;
const SAVE_EVERY_MS = 10_000;
const QUEUE_GRACE_MS = 8_000; // after you start something, an "end" is your doing, not the episode's
const CHAPTERS_AHEAD = 50; // chapters handed to Spotify at once, counting the one that starts

// Created before the player loads, so it hears the speed extension announce itself.
const speed = createSpeedBridge({ rate: localStorage.getItem(SPEED_KEY) ?? 1 });

const MAIN_TEMPLATE = `
  <section id="player" aria-label="Podcast">
    <div class="now">
      <div class="art" id="art"></div>
      <div class="meta">
        <div class="title" id="epTitle">Nothing playing yet</div>
        <div class="sub" id="epShow">Pick a show below, or play a podcast in Spotify and press Ctrl+Alt+P.</div>
      </div>
    </div>
    <div class="seek">
      <span class="time" id="tCur">0:00</span>
      <input type="range" id="seek" min="0" max="1000" value="0" aria-label="Seek" disabled>
      <span class="time" id="tDur">0:00</span>
    </div>
    <div class="transport">
      <div class="pop start"><button class="speed-btn" id="speedBtn" disabled>1x</button></div>
      <button class="icon-btn" id="back15" aria-label="Back 15 seconds">${icon('back15', 28)}</button>
      <button class="play" id="play" aria-label="Play podcast and music">${icon('play', 22)}</button>
      <button class="icon-btn" id="fwd15" aria-label="Forward 15 seconds">${icon('fwd15', 28)}</button>
      <div class="pop end">
        <button class="icon-btn" id="sleepBtn" aria-label="Sleep timer">${icon('moon', 20)}</button>
        <span class="sleep-left" id="sleepLeft" aria-hidden="true"></span>
      </div>
    </div>
    <div class="vol">
      <button class="icon-btn" id="podMute"></button>
      <input type="range" id="podVol" min="0" max="100" aria-label="Podcast volume">
      <span class="val" id="podVolVal">70%</span>
    </div>
  </section>
  <section class="music" aria-label="Music in Spotify">
    <div class="music-row">
      <div class="cover" id="musArt">${icon('note', 20)}</div>
      <div class="meta">
        <div class="line1" id="musTitle">Nothing playing in Spotify</div>
        <div class="sub" id="musSub">Play music in the Spotify app.</div>
      </div>
      <div class="music-ctl">
        <button class="btn small" id="moveHere" hidden>Move here</button>
        <button class="icon-btn" id="musPrev" aria-label="Previous track" disabled>${icon('prev', 16)}</button>
        <button class="mini-play" id="musPlay" aria-label="Play music" disabled>${icon('play', 14)}</button>
        <button class="icon-btn" id="musNext" aria-label="Next track" disabled>${icon('next', 16)}</button>
      </div>
    </div>
    <div class="vol">
      <button class="icon-btn" id="musMute"></button>
      <input type="range" id="musVol" min="0" max="100" value="50" aria-label="Music volume" disabled>
      <span class="val" id="musVolVal">–</span>
    </div>
    <div class="mix-row">
      <button class="pill-toggle" id="duckBtn" aria-pressed="false"
        title="Music fades down while the podcast plays and back up when it pauses">${icon('duck', 15)}<span>Auto-duck</span></button>
      <span class="mix-hint" id="mixHint"></span>
      <button class="pill-toggle" id="swapBtn" title="Swap which one plays in front">${icon('swap', 15)}<span>Swap</span></button>
    </div>
  </section>
  <nav id="tabs" aria-label="Find a podcast"></nav>
  <section id="list"></section>
  <div id="toast" role="status" aria-live="polite" hidden></div>
`;

const fmtTime = (ms) => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
};

/** Sliders show their filled part like Spotify's; CSS reads --fill. */
function paintRange(range) {
  const min = Number(range.min) || 0;
  const max = Number(range.max) || 100;
  const pct = max > min ? ((Number(range.value) - min) / (max - min)) * 100 : 0;
  range.style.setProperty('--fill', `${pct}%`);
}

function readLastEpisode() {
  try {
    const ep = JSON.parse(localStorage.getItem(LAST_EPISODE_KEY));
    return ep?.uri ? ep : null;
  } catch {
    return null;
  }
}

const musicError = (err) => {
  if (err?.status === 404) return 'Open Spotify and play something first.';
  if (err?.status === 403) return 'Spotify didn’t allow that right now.';
  return `Spotify didn’t respond: ${err?.message || 'unknown error'}`;
};

/** A speaker button that mutes its slider and brings the old level back. */
function wireMute(btn, range, label) {
  let before = 50;
  const paint = () => {
    const muted = Number(range.value) === 0;
    btn.innerHTML = icon(muted ? 'muted' : 'volume', 18);
    btn.setAttribute('aria-label', `${muted ? 'Unmute' : 'Mute'} ${label}`);
    btn.disabled = range.disabled;
  };
  btn.onclick = () => {
    const value = Number(range.value);
    if (value > 0) before = value;
    range.value = value > 0 ? 0 : before;
    range.dispatchEvent(new Event('input'));
    range.dispatchEvent(new Event('change'));
  };
  range.addEventListener('input', paint);
  paint();
  return paint;
}

async function startMain() {
  $('main').innerHTML = MAIN_TEMPLATE;
  addResizeGrip(document.body);
  const el = (id) => document.getElementById(id);

  let toastTimer = null;
  function toast(text, ms = 4000) {
    const box = el('toast');
    box.textContent = text;
    box.hidden = false;
    box.classList.remove('show');
    void box.offsetWidth; // restart the entrance animation
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { box.hidden = true; }, ms);
  }

  let mix = loadMix(localStorage);
  if (localStorage.getItem('mw.mix') === null && localStorage.getItem(PODCAST_VOL_KEY) !== null) {
    mix = { ...mix, podcast: Number(localStorage.getItem(PODCAST_VOL_KEY)) }; // keep the level set before mixes existed
  }
  const startVol = mix.podcast;
  el('podVol').value = startVol;
  el('podVolVal').textContent = `${startVol}%`;
  paintRange(el('podVol'));

  let player;
  try {
    player = await createMagicPlayer({ getToken: () => auth.getAccessToken('magic'), volume: startVol / 100 });
  } catch (err) {
    el('epTitle').textContent = 'The player couldn’t start';
    el('epShow').textContent = err.message;
    return;
  }
  const { deviceId } = player;

  /* ----- state ----- */
  const playback = { loaded: false, positionMs: 0, durationMs: 0, paused: true, since: Date.now() };
  let pending = readLastEpisode(); // last time's episode, shown until something else plays
  let current = null; // the episode loaded in the player
  let music = null; // what Spotify (main account) is playing
  let lastMusicState = null;
  let seeking = false;
  let musicDragging = false;
  let lastSavedAt = 0;
  let shownArt = null;
  let sleepChoice = null;
  let library = null;
  let source = { kind: 'episode', bookId: null }; // what the last thing we started was
  const scenes = createScenes({ storage: localStorage });
  let nextUri = null; // what Spotify says plays after the current item
  let queueHeldUntil = 0; // started something, or the sleep timer stopped play: don't advance
  const queue = createQueue({ storage: localStorage, onChange: () => library?.queueChanged() });

  const positionNow = () => (playback.paused || !playback.loaded
    ? playback.positionMs
    : Math.min(playback.durationMs, playback.positionMs + (Date.now() - playback.since) * speed.rate));
  const msLeft = () => Math.max(0, playback.durationMs - positionNow()) / speed.rate;
  const podcastPlaying = () => playback.loaded && !playback.paused;

  const sleepTimer = createSleepTimer({
    onFire: () => {
      sleepChoice = null;
      queueHeldUntil = Date.now() + 15_000; // the sleep timer's pause is not an episode ending
      stopBoth();
      paintSleep();
      toast('Sleep timer ended. Everything is paused.', 6000);
    },
  });

  /* ----- podcast: now playing + seek ----- */
  function showEpisode(ep) {
    el('epTitle').textContent = ep.title || 'Playing';
    el('epShow').textContent = ep.show || '';
    if (ep.image === shownArt) return;
    shownArt = ep.image;
    el('art').style.backgroundImage = ep.image ? `url("${ep.image}")` : '';
    artTint(ep.image).then((tint) => {
      if (shownArt === ep.image) el('player').style.setProperty('--tint', tint || '#2a2a2a');
    });
  }

  function paintSeek(pos) {
    el('seek').max = Math.max(1, playback.durationMs);
    el('seek').value = pos;
    el('tCur').textContent = fmtTime(pos);
    el('tDur').textContent = fmtTime(playback.durationMs);
    paintRange(el('seek'));
  }

  // The big button is the master: it shows "pause" while anything is playing.
  function paintPlay() {
    const anyPlaying = podcastPlaying() || Boolean(music?.playing);
    el('play').innerHTML = icon(anyPlaying ? 'pause' : 'play', 22);
    el('play').setAttribute('aria-label', anyPlaying ? 'Pause podcast and music' : 'Play podcast and music');
    reportBubble();
  }

  // Tells the floating bubble what to show: the podcast's art, else the song's.
  let bubbleSent = '';
  function reportBubble() {
    const ep = current || pending;
    const body = JSON.stringify({
      image: ep?.image || '', music: music?.image || '', playing: podcastPlaying(),
      musicPlaying: Boolean(music?.playing), title: ep?.title || music?.title || '',
    });
    if (body === bubbleSent) return;
    bubbleSent = body;
    fetch('/bubble', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => {});
  }

  function saveLast(force = false) {
    if (!current || (!force && Date.now() - lastSavedAt < SAVE_EVERY_MS)) return;
    lastSavedAt = Date.now();
    localStorage.setItem(LAST_EPISODE_KEY, JSON.stringify({ ...current, positionMs: positionNow() }));
  }

  if (pending) {
    showEpisode(pending);
    playback.durationMs = pending.durationMs;
    playback.positionMs = pending.positionMs;
    paintSeek(pending.positionMs);
  }

  player.onState((state) => {
    if (!state) return;
    const ep = describeEpisode(state);
    const before = current && playback.loaded
      ? { uri: current.uri, paused: playback.paused, positionMs: positionNow(), durationMs: playback.durationMs, nextUri }
      : null;
    const now = ep && { uri: ep.uri, paused: state.paused, positionMs: state.position || 0, durationMs: state.duration || 0 };
    nextUri = state.track_window?.next_tracks?.[0]?.uri || null;
    if (endedNaturally(before, now)) setTimeout(advanceQueue, 0);
    Object.assign(playback, {
      loaded: Boolean(ep),
      durationMs: state.duration || 0,
      positionMs: state.position || 0,
      paused: state.paused,
      since: Date.now(),
    });
    if (ep) {
      current = { ...ep, kind: source.kind, bookId: source.bookId };
      pending = null;
      showEpisode(ep);
      saveLast(true);
    }
    el('seek').disabled = !playback.loaded;
    if (!seeking) paintSeek(positionNow());
    sleepTimer.updateEpisode(msLeft(), podcastPlaying());
    paintPlay();
    applyDuck();
  });
  player.onError((_kind, message) => toast(message, 6000));
  window.addEventListener('pagehide', () => saveLast(true));

  setInterval(() => {
    if (!seeking && playback.loaded) paintSeek(positionNow());
    if (podcastPlaying()) saveLast();
    paintSleep();
  }, 500);

  el('back15').onclick = () => player.skip(-15_000);
  el('fwd15').onclick = () => player.skip(15_000);
  el('seek').oninput = () => {
    seeking = true;
    el('tCur').textContent = fmtTime(Number(el('seek').value));
    paintRange(el('seek'));
  };
  el('seek').onchange = () => {
    player.seek(Number(el('seek').value));
    seeking = false;
  };

  /* ----- podcast volume ----- */
  function paintPodcastVolume(v) {
    el('podVol').value = v;
    el('podVolVal').textContent = `${v}%`;
    paintRange(el('podVol'));
  }
  const podcastFader = createFader({
    apply: (v) => { player.setVolume(v / 100); paintPodcastVolume(v); },
    stepMs: 40,
    steps: 14,
  });
  el('podVol').oninput = (e) => {
    const v = Number(e.target.value);
    podcastFader.cancel();
    player.setVolume(v / 100);
    paintPodcastVolume(v);
    mix = { ...mix, podcast: v };
    saveMix(localStorage, mix);
  };
  wireMute(el('podMute'), el('podVol'), 'podcast');

  /* ----- speed ----- */
  const speedBtn = el('speedBtn');
  function paintSpeed() {
    speedBtn.textContent = formatSpeed(speed.rate);
    speedBtn.classList.toggle('on', speed.rate !== 1);
  }
  function setSpeed(rate) {
    playback.positionMs = positionNow();
    playback.since = Date.now();
    speed.setRate(rate);
    localStorage.setItem(SPEED_KEY, String(speed.rate));
    paintSpeed();
    sleepTimer.updateEpisode(msLeft(), podcastPlaying());
  }
  paintSpeed();
  speedBtn.title = 'To change speed, close this window and open it again with Ctrl+Alt+P.';
  speed.onAvailable(() => {
    speedBtn.disabled = false;
    speedBtn.title = 'Playback speed';
  });
  attachMenu(speedBtn, {
    getHeader: () => 'Playback speed',
    getItems: () => SPEEDS.map((rate) => ({
      label: formatSpeed(rate), selected: rate === speed.rate, onSelect: () => setSpeed(rate),
    })),
  });

  /* ----- sleep timer ----- */
  function paintSleep() {
    const on = Boolean(sleepTimer.mode);
    const minutesLeft = Math.ceil(sleepTimer.remainingMs() / 60000);
    el('sleepBtn').classList.toggle('on', on);
    el('sleepLeft').textContent = sleepTimer.mode === 'minutes' ? `${minutesLeft}m` : '';
    el('sleepBtn').setAttribute('aria-label', !on ? 'Sleep timer'
      : sleepTimer.mode === 'end' ? 'Sleep timer: end of episode' : `Sleep timer: ${minutesLeft} min left`);
  }
  function setSleep(choice) {
    sleepChoice = choice;
    if (choice.end) sleepTimer.setEndOfEpisode(msLeft(), podcastPlaying());
    else sleepTimer.setMinutes(choice.minutes);
    paintSleep();
    toast(choice.end ? 'Sleep timer set for the end of this episode.' : `Sleep timer set for ${choice.label}.`);
  }
  attachMenu(el('sleepBtn'), {
    align: 'right',
    getHeader: () => {
      if (sleepTimer.mode === 'minutes') return `Stops in ${fmtTime(sleepTimer.remainingMs())}`;
      if (sleepTimer.mode === 'end') return 'Stops at the end of this episode';
      return 'Sleep timer';
    },
    getItems: () => [
      ...SLEEP_CHOICES.map((choice) => ({
        label: choice.label, selected: choice === sleepChoice, onSelect: () => setSleep(choice),
      })),
      ...(sleepTimer.mode ? [{
        label: 'Turn off timer',
        onSelect: () => {
          sleepTimer.clear();
          sleepChoice = null;
          paintSleep();
          toast('Sleep timer turned off.');
        },
      }] : []),
    ],
  });

  /* ----- music (main account, through the Web API) ----- */
  const pushMusicVolume = debounce((v) => { mainApi.setVolume(v).catch(() => {}); }, 250);
  const paintMusicMute = wireMute(el('musMute'), el('musVol'), 'music');

  function paintMusic(next) {
    music = next;
    el('musTitle').textContent = music ? music.title : 'Nothing playing in Spotify';
    el('musSub').textContent = music ? music.subtitle : 'Play music in the Spotify app.';
    el('musArt').style.backgroundImage = music?.image ? `url("${music.image}")` : '';
    el('musArt').classList.toggle('has-art', Boolean(music?.image));
    el('musPlay').innerHTML = icon(music?.playing ? 'pause' : 'play', 14);
    el('musPlay').setAttribute('aria-label', music?.playing ? 'Pause music' : 'Play music');
    for (const id of ['musPrev', 'musPlay', 'musNext']) el(id).disabled = !music;
    el('musPrev').hidden = Boolean(music?.isEpisode);
    el('musNext').hidden = Boolean(music?.isEpisode);
    el('moveHere').hidden = !music?.isEpisode;
    const range = el('musVol');
    range.disabled = !music || music.volume === null;
    if (range.disabled) {
      el('musVolVal').textContent = '–';
    } else if (!musicDragging) {
      range.value = music.volume;
      el('musVolVal').textContent = `${music.volume}%`;
    }
    paintRange(range);
    paintMusicMute();
    paintPlay();
  }

  // Keeps polling while the bubble is closed (the page counts as hidden then) so the bubble follows the music.
  async function pollMain() {
    try {
      lastMusicState = await mainApi.getPlaybackState();
      paintMusic(describeMusic(lastMusicState));
    } catch {
      // keep showing the last known state; the next poll tries again
    }
  }

  el('musVol').oninput = (e) => {
    musicDragging = true;
    const v = Number(e.target.value);
    musicFader.cancel();
    el('musVolVal').textContent = `${v}%`;
    paintRange(e.target);
    pushMusicVolume(v);
    mix = withMusicLevel(mix, v, podcastPlaying());
    saveMix(localStorage, mix);
  };

  /* ----- the mix: auto-duck and swap ----- */
  // Music volume changes go through Spotify's servers, so fades use fewer, slower steps.
  const musicFader = createFader({
    apply: (v) => {
      mainApi.setVolume(v).catch(() => {});
      if (!music) return;
      music = { ...music, volume: v };
      if (!musicDragging) {
        el('musVol').value = v;
        el('musVolVal').textContent = `${v}%`;
        paintRange(el('musVol'));
      }
    },
    stepMs: 180,
    steps: 6,
  });
  function fadeMusicTo(target) {
    if (target === null || !music || music.volume === null || music.volume === target) return;
    if (document.visibilityState !== 'visible') musicFader.fadeTo(target, target); // hidden pages run timers slowly
    else musicFader.fadeTo(music.volume, target);
  }

  function paintMix() {
    el('duckBtn').setAttribute('aria-pressed', String(mix.duck));
    const inFront = mix.podcast >= mix.musicUnder ? 'Podcast in front' : 'Music in front';
    el('mixHint').textContent = mix.duck ? `${inFront} · music ${podcastPlaying() ? 'under the podcast' : 'on its own'}` : inFront;
    el('musVol').setAttribute('aria-label', mix.duck && podcastPlaying() ? 'Music volume under the podcast' : 'Music volume');
  }

  let duckedFor = false; // whether the music level was last set for a playing podcast
  function applyDuck() {
    const playing = podcastPlaying();
    paintMix();
    if (playing === duckedFor) return;
    duckedFor = playing;
    fadeMusicTo(musicTarget(mix, playing));
  }

  el('duckBtn').onclick = () => {
    mix = withDuck(mix, !mix.duck, music?.volume ?? undefined);
    saveMix(localStorage, mix);
    duckedFor = podcastPlaying();
    fadeMusicTo(musicTarget(mix, duckedFor));
    paintMix();
    toast(mix.duck ? 'Auto-duck on. Music fades down while the podcast plays.' : 'Auto-duck off.');
  };

  el('swapBtn').onclick = () => {
    const before = mix;
    mix = swapFocus(mix);
    saveMix(localStorage, mix);
    podcastFader.fadeTo(before.podcast, mix.podcast);
    fadeMusicTo(musicTarget(mix, podcastPlaying()) ?? mix.musicUnder);
    paintMix();
  };
  paintMix();
  el('musVol').onchange = () => {
    pushMusicVolume.flush();
    musicDragging = false;
  };

  async function musicAction(call, optimistic) {
    if (optimistic && music) paintMusic({ ...music, ...optimistic });
    try {
      await call();
    } catch (err) {
      toast(musicError(err));
    }
    setTimeout(pollMain, 600);
  }
  el('musPlay').onclick = () => (music?.playing
    ? musicAction(() => mainApi.pause(), { playing: false })
    : musicAction(() => mainApi.resume(), { playing: true }));
  el('musPrev').onclick = () => musicAction(() => mainApi.previous());
  el('musNext').onclick = () => musicAction(() => mainApi.next());
  el('moveHere').onclick = () => doTakeover(true);

  pollMain();
  setInterval(pollMain, MUSIC_POLL_MS);
  document.addEventListener('visibilitychange', pollMain);

  /* ----- master play/pause and the media keys ----- */
  // If anything is playing, pause it all; otherwise play both. The media keys reach
  // this through the background helper (POST /toggle and /stop); the big play
  // button and the OS media controls call it directly.
  async function readSides() {
    const [podState, musicState] = await Promise.all([
      player.getState().catch(() => null),
      mainApi.getPlaybackState().catch(() => lastMusicState),
    ]);
    const inPlayer = Boolean(podState?.track_window?.current_track);
    return {
      podcast: { loaded: inPlayer || Boolean(pending), playing: inPlayer && !podState.paused },
      music: { active: Boolean(musicState?.device && musicState?.item), playing: Boolean(musicState?.is_playing) },
    };
  }

  async function resumePodcast() {
    if (playback.loaded || !pending) return player.resume();
    const ep = pending; // continue last time's episode where it stopped
    try {
      await playOnMagic({ magicApi, deviceId, uri: ep.uri, positionMs: ep.positionMs, wait: sleep });
    } catch (err) {
      toast(`Couldn’t continue “${ep.title}”: ${err.message}`, 6000);
    }
  }

  async function applySides(plan) {
    const jobs = [];
    if (plan.podcast === 'pause') jobs.push(player.pause());
    if (plan.podcast === 'resume') jobs.push(resumePodcast());
    if (plan.music === 'pause') jobs.push(mainApi.pause());
    if (plan.music === 'resume') jobs.push(mainApi.resume());
    await Promise.allSettled(jobs);
    setTimeout(pollMain, 700);
  }

  const toggleBoth = async () => applySides(decideToggle(await readSides()));
  const stopBoth = async () => applySides(decideStop(await readSides()));
  onToggle = () => toggleBoth();
  onStop = () => stopBoth();
  el('play').onclick = () => toggleBoth();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => toggleBoth());
    navigator.mediaSession.setActionHandler('pause', () => toggleBoth());
    navigator.mediaSession.setActionHandler('stop', () => stopBoth());
  }

  /* ----- take over + starting episodes ----- */
  async function doTakeover(loud) {
    holdQueue();
    source = { kind: 'episode', bookId: null };
    try {
      const decision = await runTakeover({ mainApi, magicApi, deviceId, wait: sleep });
      if (decision.action === 'takeover') toast(`Moved “${decision.title}” here. Spotify is free for music.`, 5000);
      else if (loud) toast('Spotify isn’t playing a podcast right now.');
    } catch (err) {
      toast(err?.status === 404
        ? 'Couldn’t reach the player. Try again in a moment.'
        : `Couldn’t move it here: ${err?.message || 'unknown error'}`, 6000);
    }
    setTimeout(pollMain, 700);
  }
  onSummon = () => doTakeover(false);

  /* ----- queue ----- */
  function holdQueue() { queueHeldUntil = Date.now() + QUEUE_GRACE_MS; }

  async function playQueued(item) {
    holdQueue();
    source = { kind: item.kind, bookId: item.bookId || null };
    queue.remove(item.uri);
    try {
      await startEpisode({ mainApi, magicApi, deviceId, episodeUri: item.uri, kind: item.kind, wait: sleep });
    } catch (err) {
      toast(`Couldn’t play “${item.title}”: ${err.message}`, 6000);
    }
  }

  function advanceQueue() {
    if (!queue.size || Date.now() < queueHeldUntil) return;
    const item = queue.list()[0];
    toast(`Up next: ${item.title}`);
    playQueued(item);
  }

  async function playEpisodeUri(uri) {
    holdQueue();
    source = { kind: 'episode', bookId: null };
    queue.remove(uri);
    try {
      await startEpisode({ mainApi, magicApi, deviceId, episodeUri: uri, wait: sleep });
    } catch (err) {
      toast(`Couldn’t play that: ${err.message}`, 6000);
    }
  }

  // Spotify plays the chapters after this one by itself, so a book keeps going.
  async function playChapter({ book, chapters, index }) {
    const then = chapters.slice(index + 1, index + CHAPTERS_AHEAD).map((ch) => ch.uri);
    holdQueue();
    source = { kind: 'chapter', bookId: book.id || null };
    queue.remove(chapters[index].uri);
    try {
      await startEpisode({ mainApi, magicApi, deviceId, episodeUri: chapters[index].uri, kind: 'chapter', then, wait: sleep });
    } catch (err) {
      toast(err?.status === 403
        ? `Spotify won’t play “${book.name}” on the second account. Audiobooks need a Premium plan in a country that sells them.`
        : `Couldn’t play that: ${err.message}`, 7000);
    }
  }

  /* ----- scenes ----- */
  async function captureScene() {
    const ep = current || pending;
    const podcast = ep
      ? { uri: ep.uri, kind: ep.kind || 'episode', bookId: ep.bookId || null, title: ep.title, show: ep.show, image: ep.image }
      : null;
    let musicPart = null;
    const item = lastMusicState?.item;
    if (item && item.type !== 'episode') {
      const uri = lastMusicState.context?.uri || item.uri;
      const info = await mainApi.getContextInfo(uri).catch(() => null);
      musicPart = { uri, name: info?.name || music?.title || 'Music', image: info?.image || music?.image || '' };
    }
    if (!podcast && !musicPart) return null;
    return { name: sceneName(podcast, musicPart), podcast, music: musicPart, mix: { ...mix }, speed: speed.rate };
  }

  async function startScenePodcast(p) {
    if (p.kind === 'chapter' && p.bookId) {
      const chapters = await magicApi.getAudiobookChapters(p.bookId)
        .catch(() => mainApi.getAudiobookChapters(p.bookId)).catch(() => []);
      if (chapters.length) {
        return playChapter({ book: { id: p.bookId, name: p.show || p.title }, chapters, index: pickChapter(chapters, p.uri) });
      }
    }
    return p.kind === 'chapter' ? playQueued(p) : playEpisodeUri(p.uri);
  }

  // Starts the scene's music in the Spotify app, waking the app's device if nothing is active.
  async function startSceneMusic(m, volume) {
    try {
      try {
        await mainApi.playMusic(m.uri);
      } catch (err) {
        if (err?.status !== 404) throw err;
        const devices = await mainApi.getDevices();
        const device = devices.find((d) => d.type === 'Computer') || devices[0];
        if (!device) { toast('Open the Spotify app so the scene can start your music.', 6000); return; }
        await mainApi.playMusic(m.uri, device.id);
      }
      await mainApi.setVolume(volume).catch(() => {});
    } catch (err) {
      toast(musicError(err), 6000);
    }
  }

  async function startScene(scene) {
    toast(`Starting “${scene.name}”`);
    mix = { ...mix, ...scene.mix };
    saveMix(localStorage, mix);
    podcastFader.cancel();
    player.setVolume(mix.podcast / 100);
    paintPodcastVolume(mix.podcast);
    if (scene.speed) setSpeed(scene.speed);
    duckedFor = Boolean(scene.podcast);
    await Promise.allSettled([
      scene.podcast ? startScenePodcast(scene.podcast) : null,
      scene.music ? startSceneMusic(scene.music, scene.podcast ? mix.musicUnder : mix.musicAlone) : null,
    ]);
    paintMix();
    setTimeout(pollMain, 800);
  }

  library = buildLibrary({
    mainApi, magicApi, playEpisodeUri, playChapter, queue, playQueued, scenes, captureScene, startScene,
  });
  await doTakeover(false); // on open, grab a podcast the main account is already playing
}

boot();
