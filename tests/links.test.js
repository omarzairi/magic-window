import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEpisodeInput } from '../public/lib/links.js';

const ID = '4rOoJ6Egrf8K2IrywzwOMk';
const URI = `spotify:episode:${ID}`;

test('accepts open.spotify.com episode links with ?si=', () => {
  assert.equal(parseEpisodeInput(`https://open.spotify.com/episode/${ID}?si=a1b2c3d4e5`), URI);
});

test('accepts /intl-xx/ paths, spotify:episode URIs and surrounding spaces', () => {
  assert.equal(parseEpisodeInput(`https://open.spotify.com/intl-de/episode/${ID}`), URI);
  assert.equal(parseEpisodeInput(URI), URI);
  assert.equal(parseEpisodeInput(`  https://open.spotify.com/episode/${ID}  \n`), URI);
  assert.equal(parseEpisodeInput(`open.spotify.com/episode/${ID}`), URI);
});

test('rejects show and track links, spotify.link short links and junk', () => {
  for (const input of [
    `https://open.spotify.com/show/${ID}`,
    `https://open.spotify.com/track/${ID}`,
    'https://spotify.link/aBcD3fGh1',
    `https://evil.example/open.spotify.com/episode/${ID}`,
    'https://open.spotify.com/episode/tooShort',
    'hello',
    '',
  ]) {
    assert.equal(parseEpisodeInput(input), null, input);
  }
});
