import { challengeFromVerifier, randomString } from './pkce.js';

export const REDIRECT_URI = 'http://127.0.0.1:8888/callback';

export const SCOPES = {
  main: 'user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-read-playback-position',
  magic: 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-playback-position',
};

const AUTHORIZE_URL = 'https://accounts.spotify.com/authorize';
const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const REFRESH_MARGIN_MS = 60_000;
const CLIENT_ID_KEY = 'mw.clientId';
const tokenKey = (role) => `mw.tokens.${role}`;
const pkceKey = (state) => `mw.pkce.${state}`;
const ROLE_NAMES = { main: 'main account', magic: 'second account' };

export class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

export function buildAuthorizeUrl({ clientId, role, challenge, state }) {
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: SCOPES[role],
    redirect_uri: REDIRECT_URI,
    code_challenge_method: 'S256',
    code_challenge: challenge,
    state,
    show_dialog: 'true',
  });
  return `${AUTHORIZE_URL}?${params}`;
}

/**
 * Two Spotify logins ("main" and "magic") kept in storage, with silent refresh.
 * storage: anything with getItem/setItem/removeItem (window.localStorage in the app).
 */
export function createAuth({ storage, fetchImpl = fetch, now = Date.now }) {
  const refreshing = new Map();

  function readTokens(role) {
    const raw = storage.getItem(tokenKey(role));
    return raw ? JSON.parse(raw) : null;
  }

  function saveTokens(role, data, previousRefreshToken) {
    const tokens = {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? previousRefreshToken,
      expiresAt: now() + data.expires_in * 1000,
    };
    storage.setItem(tokenKey(role), JSON.stringify(tokens));
    return tokens;
  }

  function requireClientId() {
    const clientId = storage.getItem(CLIENT_ID_KEY);
    if (!clientId) throw new AuthError('not-logged-in', 'Save your Spotify Client ID first.');
    return clientId;
  }

  async function requestToken(form) {
    const res = await fetchImpl(TOKEN_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error_description || data.error || `Spotify login failed (${res.status})`);
      err.oauthError = data.error;
      throw err;
    }
    return data;
  }

  async function refresh(role, tokens) {
    try {
      const data = await requestToken({
        grant_type: 'refresh_token',
        refresh_token: tokens.refreshToken,
        client_id: requireClientId(),
      });
      return saveTokens(role, data, tokens.refreshToken).accessToken;
    } catch (err) {
      if (err.oauthError === 'invalid_grant') {
        storage.removeItem(tokenKey(role));
        throw new AuthError('login-expired', `Your ${ROLE_NAMES[role]} needs to log in again.`);
      }
      throw err;
    }
  }

  return {
    getClientId: () => storage.getItem(CLIENT_ID_KEY),
    setClientId: (clientId) => storage.setItem(CLIENT_ID_KEY, clientId.trim()),

    /** Returns the Spotify URL to send the browser to. */
    async beginLogin(role) {
      const clientId = requireClientId();
      const verifier = randomString(64);
      const state = randomString(16);
      storage.setItem(pkceKey(state), JSON.stringify({ verifier, role }));
      return buildAuthorizeUrl({ clientId, role, challenge: await challengeFromVerifier(verifier), state });
    },

    /** Finishes a login from the /callback query; resolves to the role that logged in. */
    async completeLogin(code, state) {
      const raw = state ? storage.getItem(pkceKey(state)) : null;
      if (!raw) throw new AuthError('bad-state', 'That login was already used or is too old. Start it again.');
      storage.removeItem(pkceKey(state));
      const { verifier, role } = JSON.parse(raw);
      const data = await requestToken({
        grant_type: 'authorization_code',
        code,
        redirect_uri: REDIRECT_URI,
        client_id: requireClientId(),
        code_verifier: verifier,
      });
      saveTokens(role, data);
      return role;
    },

    async getAccessToken(role) {
      const tokens = readTokens(role);
      if (!tokens) throw new AuthError('not-logged-in', `Log in your ${ROLE_NAMES[role]} first.`);
      if (tokens.expiresAt - now() > REFRESH_MARGIN_MS) return tokens.accessToken;
      if (!refreshing.has(role)) {
        refreshing.set(role, refresh(role, tokens).finally(() => refreshing.delete(role)));
      }
      return refreshing.get(role);
    },

    isLoggedIn: (role) => readTokens(role) !== null,
    logout: (role) => storage.removeItem(tokenKey(role)),
  };
}
