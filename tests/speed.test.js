import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SDK_ORIGIN, createSpeedBridge, formatSpeed, normalizeSpeed } from '../public/lib/speed.js';

function fakeFrame() {
  const sent = [];
  return { sent, postMessage: (data, origin) => sent.push({ data, origin }) };
}

function announce(win, { origin = SDK_ORIGIN, source = fakeFrame(), type = 'mw-speed-ready' } = {}) {
  const event = new Event('message');
  Object.assign(event, { origin, source, data: { type } });
  win.dispatchEvent(event);
  return source;
}

test('normalizeSpeed keeps the speeds Spotify offers and falls back to 1', () => {
  assert.equal(normalizeSpeed(1.5), 1.5);
  assert.equal(normalizeSpeed('2'), 2);
  assert.equal(normalizeSpeed(7), 1);
  assert.equal(normalizeSpeed('fast'), 1);
});

test('formatSpeed reads like Spotify', () => {
  assert.equal(formatSpeed(1), '1x');
  assert.equal(formatSpeed(1.5), '1.5x');
});

test('the bridge is unavailable until the player frame announces itself', () => {
  const win = new EventTarget();
  const bridge = createSpeedBridge({ win });
  assert.equal(bridge.available, false);
  announce(win);
  assert.equal(bridge.available, true);
});

test('the bridge ignores announcements from any other origin', () => {
  const win = new EventTarget();
  const bridge = createSpeedBridge({ win });
  announce(win, { origin: 'https://evil.example' });
  assert.equal(bridge.available, false);
});

test('the bridge sends the saved speed as soon as the frame is ready', () => {
  const win = new EventTarget();
  createSpeedBridge({ win, rate: 1.5 });
  const frame = announce(win);
  assert.deepEqual(frame.sent, [{ data: { type: 'mw-speed', rate: 1.5 }, origin: SDK_ORIGIN }]);
});

test('setRate normalizes and sends the new speed to the frame', () => {
  const win = new EventTarget();
  const bridge = createSpeedBridge({ win });
  const frame = announce(win);
  assert.equal(bridge.setRate(2), 2);
  assert.equal(bridge.setRate(9), 1);
  assert.deepEqual(frame.sent.slice(1).map((m) => m.data.rate), [2, 1]);
  assert.equal(bridge.rate, 1);
});

test('onAvailable fires once, even for listeners added after the frame is ready', () => {
  const win = new EventTarget();
  const bridge = createSpeedBridge({ win });
  let early = 0;
  let late = 0;
  bridge.onAvailable(() => { early += 1; });
  announce(win);
  announce(win);
  bridge.onAvailable(() => { late += 1; });
  assert.deepEqual([early, late], [1, 1]);
});
