import { AuthError, createAuth } from './lib/auth.js';
import { createApi } from './lib/spotify-api.js';
import { checkAccounts } from './lib/accounts.js';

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

// Filled in by Task 8 (player) and Task 9 (tabs).
function startMain() {
  $('main').innerHTML = '<div class="list-empty">You’re connected. The player is coming next.</div>';
}

boot();
