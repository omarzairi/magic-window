import { AuthError, createAuth } from './lib/auth.js';
import { createApi } from './lib/spotify-api.js';
import { checkAccounts } from './lib/accounts.js';
import { createMagicPlayer } from './lib/player.js';
import { runTakeover } from './lib/takeover.js';
import { debounce } from './lib/debounce.js';
import { parseEpisodeInput } from './lib/links.js';
import { startEpisode } from './lib/start-episode.js';
import { decideStop, decideToggle } from './lib/toggle.js';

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
    return startMain({ auth, mainApi, magicApi, me });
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
const STATE_POLL_MS = 10_000;

const MAIN_TEMPLATE = `
  <section id="player">
    <div class="now">
      <div class="art" id="art"></div>
      <div class="meta">
        <div class="title" id="epTitle">Nothing playing yet</div>
        <div class="show" id="epShow">Pick a show below, or take over what Spotify is playing.</div>
      </div>
    </div>
    <div class="seek">
      <span class="time" id="tCur">0:00</span>
      <input type="range" id="seek" min="0" max="1000" value="0" aria-label="Seek" disabled>
      <span class="time" id="tDur">0:00</span>
    </div>
    <div class="transport">
      <button class="icon-btn" id="back15" aria-label="Back 15 seconds">&#8722;15</button>
      <button class="play" id="play" aria-label="Play or pause">&#9654;</button>
      <button class="icon-btn" id="fwd15" aria-label="Forward 15 seconds">+15</button>
    </div>
    <div class="mixer">
      <div class="slider">
        <span class="lbl">Podcast</span>
        <input type="range" id="podVol" min="0" max="100" aria-label="Podcast volume">
        <span class="val" id="podVolVal">70%</span>
      </div>
      <div class="slider">
        <span class="lbl">Music</span>
        <input type="range" id="musVol" min="0" max="100" value="50" aria-label="Music volume">
        <span class="val" id="musVolVal">&mdash;</span>
        <span class="hint" id="musHint" hidden>Play something in Spotify to control its volume here.</span>
      </div>
    </div>
    <div class="takeover-row">
      <button class="btn" id="takeover">Take over</button>
      <div class="status" id="status"></div>
    </div>
  </section>
  <nav id="tabs"></nav>
  <section id="list"></section>
`;

const fmtTime = (ms) => {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
};
const noneMessage = () => "Nothing to take over — Spotify isn't playing a podcast.";
const takeoverError = (err) => (err?.status === 404
  ? 'Could not reach the player. Try again in a moment.'
  : `Take over failed: ${err?.message || 'unknown error'}`);

async function startMain() {
  $('main').innerHTML = MAIN_TEMPLATE;
  const el = (id) => document.getElementById(id);

  let player;
  try {
    const startVol = Number(localStorage.getItem(PODCAST_VOL_KEY) ?? 70);
    el('podVol').value = startVol;
    el('podVolVal').textContent = `${startVol}%`;
    player = await createMagicPlayer({ getToken: () => auth.getAccessToken('magic'), volume: startVol / 100 });
  } catch (err) {
    el('status').textContent = `Player error: ${err.message}`;
    el('status').className = 'status bad';
    return;
  }

  const ctx = { auth, mainApi, magicApi, player, deviceId: player.deviceId };

  // status line: take-over messages are "sticky" for a few seconds over the poll's Spotify line
  let statusStickyUntil = 0;
  function setStatus(text, kind = '', stickyMs = 0) {
    el('status').textContent = text;
    el('status').className = `status ${kind}`.trim();
    if (stickyMs) statusStickyUntil = Date.now() + stickyMs;
  }

  /* ----- podcast transport + now playing ----- */
  const playback = { positionMs: 0, durationMs: 0, paused: true, since: Date.now() };
  let seeking = false;

  player.onState((state) => {
    if (!state) return;
    const track = state.track_window?.current_track;
    if (track) {
      el('epTitle').textContent = track.name || 'Playing';
      el('epShow').textContent = track.album?.name || track.artists?.map((a) => a.name).join(', ') || '';
      const img = track.album?.images?.[0]?.url;
      el('art').style.backgroundImage = img ? `url("${img}")` : '';
    }
    playback.durationMs = state.duration || 0;
    playback.positionMs = state.position || 0;
    playback.paused = state.paused;
    playback.since = Date.now();
    el('play').innerHTML = state.paused ? '&#9654;' : '&#10073;&#10073;';
    el('play').classList.toggle('on', !state.paused);
    el('seek').disabled = !playback.durationMs;
    el('tDur').textContent = fmtTime(playback.durationMs);
  });
  player.onError((_kind, message) => setStatus(message, 'bad', 6000));

  // Master play/pause: if anything is playing, pause it all; otherwise play both.
  // The media keys reach this through the background helper (POST /toggle and
  // /stop); the play button and the OS media controls call it directly.
  let lastMusicState = null; // from the last poll, used if a fresh read fails
  async function readSides() {
    const [podState, musicState] = await Promise.all([
      player.getState().catch(() => null),
      mainApi.getPlaybackState().catch(() => lastMusicState),
    ]);
    return {
      podcast: { loaded: Boolean(podState?.track_window?.current_track), playing: Boolean(podState && !podState.paused) },
      music: { active: Boolean(musicState?.device && musicState?.item), playing: Boolean(musicState?.is_playing) },
    };
  }
  async function applySides(plan) {
    const jobs = [];
    if (plan.podcast === 'pause') jobs.push(player.pause());
    if (plan.podcast === 'resume') jobs.push(player.resume());
    if (plan.music === 'pause') jobs.push(mainApi.pause());
    if (plan.music === 'resume') jobs.push(mainApi.resume());
    await Promise.allSettled(jobs);
    setTimeout(pollMain, 700);
  }
  const toggleBoth = async () => applySides(decideToggle(await readSides()));
  const stopBoth = async () => applySides(decideStop(await readSides()));
  onToggle = () => toggleBoth();
  onStop = () => stopBoth();
  if ('mediaSession' in navigator) {
    navigator.mediaSession.setActionHandler('play', () => toggleBoth());
    navigator.mediaSession.setActionHandler('pause', () => toggleBoth());
    navigator.mediaSession.setActionHandler('stop', () => stopBoth());
  }

  // smooth-ish seek bar between state events
  setInterval(() => {
    if (seeking || !playback.durationMs) return;
    const pos = playback.paused ? playback.positionMs : playback.positionMs + (Date.now() - playback.since);
    const clamped = Math.min(pos, playback.durationMs);
    el('seek').max = playback.durationMs;
    el('seek').value = clamped;
    el('tCur').textContent = fmtTime(clamped);
  }, 500);

  el('play').onclick = () => toggleBoth();
  el('back15').onclick = () => player.skip(-15_000);
  el('fwd15').onclick = () => player.skip(15_000);
  el('seek').oninput = () => { seeking = true; el('tCur').textContent = fmtTime(Number(el('seek').value)); };
  el('seek').onchange = () => { player.seek(Number(el('seek').value)); seeking = false; };

  /* ----- podcast volume ----- */
  el('podVol').oninput = (e) => {
    const v = Number(e.target.value);
    player.setVolume(v / 100);
    el('podVolVal').textContent = `${v}%`;
    localStorage.setItem(PODCAST_VOL_KEY, v);
  };

  /* ----- music volume (main account via Web API) ----- */
  let musicDragging = false;
  const pushMusicVolume = debounce((v) => { mainApi.setVolume(v).catch(() => {}); }, 250);
  function setMusicEnabled(enabled, percent) {
    el('musVol').disabled = !enabled;
    el('musHint').hidden = enabled;
    if (enabled && percent != null && !musicDragging) {
      el('musVol').value = percent;
      el('musVolVal').textContent = `${percent}%`;
    } else if (!enabled) {
      el('musVolVal').textContent = '—';
    }
  }
  el('musVol').oninput = (e) => {
    musicDragging = true;
    const v = Number(e.target.value);
    el('musVolVal').textContent = `${v}%`;
    pushMusicVolume(v);
  };
  el('musVol').onchange = () => { pushMusicVolume.flush(); musicDragging = false; };

  /* ----- main-account poll: music slider + Spotify now line ----- */
  async function pollMain() {
    if (document.visibilityState !== 'visible') return;
    try {
      const state = await mainApi.getPlaybackState();
      lastMusicState = state;
      const device = state?.device;
      setMusicEnabled(Boolean(device), device?.volume_percent);
      if (Date.now() > statusStickyUntil) {
        const track = state?.item;
        setStatus(track ? `Spotify: ${track.name}` : '');
      }
    } catch {
      setMusicEnabled(false);
    }
  }
  pollMain();
  setInterval(pollMain, STATE_POLL_MS);

  /* ----- take over + summon ----- */
  async function doTakeover(loud) {
    try {
      const decision = await runTakeover({ mainApi, magicApi, deviceId: ctx.deviceId, wait: sleep });
      if (decision.action === 'takeover') {
        setStatus(`Moved “${decision.title}” here — Spotify is free for music.`, 'good', 8000);
      } else if (loud) {
        setStatus(noneMessage(), '', 6000);
      }
    } catch (err) {
      setStatus(takeoverError(err), 'bad', 8000);
    }
  }
  el('takeover').onclick = () => doTakeover(true);

  onSummon = () => doTakeover(false);

  async function playEpisodeUri(uri, label) {
    setStatus(`Starting ${label || 'episode'}…`);
    try {
      await startEpisode({ mainApi, magicApi, deviceId: ctx.deviceId, episodeUri: uri, wait: sleep });
    } catch (err) {
      setStatus(`Couldn't play that: ${err.message}`, 'bad', 8000);
    }
  }
  ctx.playEpisodeUri = playEpisodeUri;

  buildLibrary(ctx);
  await doTakeover(false); // on open, grab a podcast the main account is already playing
}

/* ---------- Your shows / Search / Link ---------- */
const TABS = [['shows', 'Your shows'], ['search', 'Search'], ['link', 'Link']];

const fmtDuration = (ms) => {
  const min = Math.round(ms / 60000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
};
const imageUrl = (item) => item?.images?.[0]?.url || '';

function listItem({ img, l1, l2, onClick }) {
  const btn = document.createElement('button');
  btn.className = 'list-item';
  btn.innerHTML = `<div class="thumb"></div><div class="lines"><div class="l1"></div><div class="l2"></div></div>`;
  if (img) btn.querySelector('.thumb').style.backgroundImage = `url("${img}")`;
  btn.querySelector('.l1').textContent = l1;
  btn.querySelector('.l2').textContent = l2 || '';
  btn.onclick = onClick;
  return btn;
}

function buildLibrary(ctx) {
  const tabsEl = document.getElementById('tabs');
  const listEl = document.getElementById('list');
  let active = 'shows';
  let savedShows = null; // cached for the window's life

  tabsEl.innerHTML = '';
  for (const [key, label] of TABS) {
    const btn = document.createElement('button');
    btn.className = 'tab';
    btn.textContent = label;
    btn.onclick = () => { active = key; render(); };
    tabsEl.append(btn);
  }

  const clear = () => { listEl.innerHTML = ''; };
  const message = (text) => {
    const div = document.createElement('div');
    div.className = 'list-empty';
    div.textContent = text;
    listEl.append(div);
  };
  const play = (ep) => ctx.playEpisodeUri(ep.uri, ep.name);

  function showEpisodes(show, episodes, backTo) {
    clear();
    const back = document.createElement('button');
    back.className = 'back';
    back.textContent = '‹ Back';
    back.onclick = backTo;
    listEl.append(back);
    if (!episodes.length) return message('No episodes here.');
    for (const ep of episodes) {
      listEl.append(listItem({
        img: imageUrl(ep) || imageUrl(show),
        l1: ep.name,
        l2: `${ep.release_date || ''}${ep.duration_ms ? ` · ${fmtDuration(ep.duration_ms)}` : ''}`,
        onClick: () => play(ep),
      }));
    }
  }

  async function openShow(show, backTo) {
    clear();
    message('Loading episodes…');
    try {
      const episodes = await ctx.mainApi.getShowEpisodes(show.id);
      showEpisodes(show, episodes, backTo);
    } catch {
      clear();
      message('Could not load episodes.');
    }
  }

  async function renderShows() {
    clear();
    message('Loading your shows…');
    try {
      if (!savedShows) savedShows = await ctx.mainApi.getSavedShows();
    } catch {
      clear();
      return message('Could not load your shows.');
    }
    clear();
    if (!savedShows.length) return message('No saved shows on your main account yet.');
    for (const show of savedShows) {
      listEl.append(listItem({
        img: imageUrl(show),
        l1: show.name,
        l2: show.publisher || '',
        onClick: () => openShow(show, renderShows),
      }));
    }
  }

  function renderSearch() {
    clear();
    const input = document.createElement('input');
    input.className = 'text-input';
    input.type = 'search';
    input.placeholder = 'Search podcasts and episodes';
    input.setAttribute('aria-label', 'Search');
    const results = document.createElement('div');
    results.style.marginTop = '10px';
    listEl.append(input, results);

    const run = debounce(async (query) => {
      if (!query.trim()) { results.innerHTML = ''; return; }
      try {
        const { shows, episodes } = await ctx.magicApi.search(query);
        results.innerHTML = '';
        if (!shows.length && !episodes.length) {
          const none = document.createElement('div');
          none.className = 'list-empty';
          none.textContent = 'Nothing found.';
          return results.append(none);
        }
        for (const show of shows) {
          results.append(listItem({ img: imageUrl(show), l1: show.name, l2: show.publisher || 'Show',
            onClick: () => openShow(show, renderSearch) }));
        }
        for (const ep of episodes) {
          results.append(listItem({ img: imageUrl(ep), l1: ep.name, l2: fmtDuration(ep.duration_ms || 0),
            onClick: () => play(ep) }));
        }
      } catch {
        results.innerHTML = '<div class="list-empty">Search failed. Try again.</div>';
      }
    }, 400);

    input.oninput = () => run(input.value);
    input.focus();
  }

  function renderLink() {
    clear();
    const input = document.createElement('input');
    input.className = 'text-input';
    input.type = 'text';
    input.placeholder = 'Paste a Spotify episode link';
    input.setAttribute('aria-label', 'Episode link');
    const go = document.createElement('button');
    go.className = 'btn primary';
    go.textContent = 'Play';
    const row = document.createElement('div');
    row.className = 'row';
    row.style.gap = '8px';
    row.append(input, go);
    const note = document.createElement('div');
    note.className = 'list-empty';
    note.style.textAlign = 'left';
    note.textContent = 'Opens any episode, even one that isn’t in your shows.';
    listEl.append(row, note);

    const submit = () => {
      const uri = parseEpisodeInput(input.value);
      if (!uri) { note.textContent = 'Paste a full open.spotify.com/episode/… link.'; return; }
      note.textContent = '';
      ctx.playEpisodeUri(uri);
    };
    go.onclick = submit;
    input.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
  }

  function render() {
    [...tabsEl.children].forEach((btn, i) => btn.setAttribute('aria-selected', String(TABS[i][0] === active)));
    if (active === 'shows') return renderShows();
    if (active === 'search') return renderSearch();
    return renderLink();
  }

  render();
}

boot();
