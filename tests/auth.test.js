import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeFromVerifier, randomString } from '../public/lib/pkce.js';
import { AuthError, REDIRECT_URI, SCOPES, buildAuthorizeUrl, createAuth } from '../public/lib/auth.js';
import { fakeFetch, jsonResponse } from './helpers/fake-fetch.js';
import { createMemoryStorage } from './helpers/memory-storage.js';

const NOW = 1_000_000;
const TOKEN_URL = 'https://accounts.spotify.com/api/token';

function storedTokens(expiresAt) {
  return createMemoryStorage({
    'mw.clientId': 'cid',
    'mw.tokens.magic': JSON.stringify({ accessToken: 'AT', refreshToken: 'RT', expiresAt }),
  });
}

test('challenge matches RFC 7636 example', async () => {
  assert.equal(
    await challengeFromVerifier('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'),
    'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
  );
});

test('randomString has the requested length and only unreserved characters', () => {
  const value = randomString(64);
  assert.equal(value.length, 64);
  assert.match(value, /^[A-Za-z0-9\-._~]+$/);
});

test('scopes match the design exactly', () => {
  assert.equal(REDIRECT_URI, 'http://127.0.0.1:8888/callback');
  assert.equal(SCOPES.main, 'user-read-playback-state user-modify-playback-state user-read-currently-playing user-library-read user-read-playback-position');
  assert.equal(SCOPES.magic, 'streaming user-read-email user-read-private user-read-playback-state user-modify-playback-state user-read-playback-position');
});

test('authorize URL carries PKCE, role scopes, redirect and show_dialog', () => {
  const url = new URL(buildAuthorizeUrl({ clientId: 'cid', role: 'magic', challenge: 'chal', state: 'st' }));
  assert.equal(url.origin + url.pathname, 'https://accounts.spotify.com/authorize');
  const p = url.searchParams;
  assert.equal(p.get('response_type'), 'code');
  assert.equal(p.get('client_id'), 'cid');
  assert.equal(p.get('scope'), SCOPES.magic);
  assert.equal(p.get('redirect_uri'), REDIRECT_URI);
  assert.equal(p.get('code_challenge_method'), 'S256');
  assert.equal(p.get('code_challenge'), 'chal');
  assert.equal(p.get('state'), 'st');
  assert.equal(p.get('show_dialog'), 'true');
});

test('completeLogin exchanges code with verifier and stores tokens for the role in state', async () => {
  const storage = createMemoryStorage();
  const fetch = fakeFetch(() => jsonResponse(200, { access_token: 'AT', refresh_token: 'RT', expires_in: 3600 }));
  const auth = createAuth({ storage, fetchImpl: fetch, now: () => NOW });
  auth.setClientId('cid');

  const loginUrl = new URL(await auth.beginLogin('magic'));
  const state = loginUrl.searchParams.get('state');
  assert.equal(await auth.completeLogin('the-code', state), 'magic');

  const [call] = fetch.calls;
  assert.equal(call.url, TOKEN_URL);
  assert.equal(call.init.method, 'POST');
  const body = new URLSearchParams(call.init.body);
  assert.equal(body.get('grant_type'), 'authorization_code');
  assert.equal(body.get('code'), 'the-code');
  assert.equal(body.get('redirect_uri'), REDIRECT_URI);
  assert.equal(body.get('client_id'), 'cid');
  assert.equal(await challengeFromVerifier(body.get('code_verifier')), loginUrl.searchParams.get('code_challenge'));

  assert.deepEqual(JSON.parse(storage.getItem('mw.tokens.magic')), {
    accessToken: 'AT', refreshToken: 'RT', expiresAt: NOW + 3_600_000,
  });
  assert.equal(storage.getItem(`mw.pkce.${state}`), null);
  assert.equal(auth.isLoggedIn('magic'), true);
  assert.equal(auth.isLoggedIn('main'), false);
});

test('completeLogin rejects an unknown state', async () => {
  const auth = createAuth({ storage: createMemoryStorage({ 'mw.clientId': 'cid' }), fetchImpl: fakeFetch(() => { throw new Error('no fetch'); }) });
  await assert.rejects(auth.completeLogin('code', 'unknown'), (e) => e instanceof AuthError && e.code === 'bad-state');
});

test('getAccessToken without a login throws not-logged-in', async () => {
  const auth = createAuth({ storage: createMemoryStorage({ 'mw.clientId': 'cid' }), fetchImpl: fakeFetch(() => { throw new Error('no fetch'); }) });
  await assert.rejects(auth.getAccessToken('main'), (e) => e instanceof AuthError && e.code === 'not-logged-in');
});

test('getAccessToken returns stored token while more than 60 s remain', async () => {
  const fetch = fakeFetch(() => { throw new Error('should not refresh'); });
  const auth = createAuth({ storage: storedTokens(NOW + 61_000), fetchImpl: fetch, now: () => NOW });
  assert.equal(await auth.getAccessToken('magic'), 'AT');
  assert.equal(fetch.calls.length, 0);
});

test('getAccessToken refreshes near expiry and keeps old refresh token', async () => {
  const storage = storedTokens(NOW + 59_000);
  const fetch = fakeFetch(() => jsonResponse(200, { access_token: 'AT2', expires_in: 3600 }));
  const auth = createAuth({ storage, fetchImpl: fetch, now: () => NOW });

  assert.equal(await auth.getAccessToken('magic'), 'AT2');
  const body = new URLSearchParams(fetch.calls[0].init.body);
  assert.equal(fetch.calls[0].url, TOKEN_URL);
  assert.equal(body.get('grant_type'), 'refresh_token');
  assert.equal(body.get('refresh_token'), 'RT');
  assert.equal(body.get('client_id'), 'cid');
  assert.deepEqual(JSON.parse(storage.getItem('mw.tokens.magic')), {
    accessToken: 'AT2', refreshToken: 'RT', expiresAt: NOW + 3_600_000,
  });
});

test('getAccessToken stores a rotated refresh token', async () => {
  const storage = storedTokens(NOW);
  const fetch = fakeFetch(() => jsonResponse(200, { access_token: 'AT2', refresh_token: 'RT2', expires_in: 3600 }));
  const auth = createAuth({ storage, fetchImpl: fetch, now: () => NOW });
  await auth.getAccessToken('magic');
  assert.equal(JSON.parse(storage.getItem('mw.tokens.magic')).refreshToken, 'RT2');
});

test('concurrent getAccessToken calls share one refresh', async () => {
  const fetch = fakeFetch(() => jsonResponse(200, { access_token: 'AT2', expires_in: 3600 }));
  const auth = createAuth({ storage: storedTokens(NOW), fetchImpl: fetch, now: () => NOW });
  const [a, b] = await Promise.all([auth.getAccessToken('magic'), auth.getAccessToken('magic')]);
  assert.equal(a, 'AT2');
  assert.equal(b, 'AT2');
  assert.equal(fetch.calls.length, 1);
});

test('invalid_grant on refresh logs the role out and throws login-expired', async () => {
  const storage = storedTokens(NOW);
  const fetch = fakeFetch(() => jsonResponse(400, { error: 'invalid_grant', error_description: 'Refresh token revoked' }));
  const auth = createAuth({ storage, fetchImpl: fetch, now: () => NOW });
  await assert.rejects(auth.getAccessToken('magic'), (e) => e instanceof AuthError && e.code === 'login-expired');
  assert.equal(auth.isLoggedIn('magic'), false);
  assert.equal(storage.getItem('mw.tokens.magic'), null);
});
