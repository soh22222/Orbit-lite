const test = require('node:test');
const assert = require('node:assert');
const W = require('../src/overlap/window');

const h = (n) => n * 60;
const person = (id, offsetHours, start = 9, end = 18) => ({
  id,
  name: id,
  offsetMin: offsetHours * 60,
  start: h(start),
  end: h(end),
});

test('Seoul and Berlin share one hour', () => {
  const people = [person('seoul', 9), person('berlin', 1)];
  const r = W.findWindows(people);
  assert.equal(r.everyone, true);
  assert.equal(r.windows.length, 1);
  assert.equal(W.localRange(r.windows[0], 9 * 60), '17:00–18:00');
  assert.equal(W.localRange(r.windows[0], 60), '09:00–10:00');
});

test('Seoul and San Francisco overlap across midnight UTC', () => {
  const people = [person('seoul', 9), person('sf', -8)];
  const r = W.findWindows(people);
  assert.equal(r.everyone, true);
  assert.equal(r.windows.length, 1);
  assert.equal(W.localRange(r.windows[0], 9 * 60), '09:00–11:00');
  assert.equal(W.localRange(r.windows[0], -8 * 60), '16:00–18:00');
});

test('no time for all three returns best pairs and who is missing', () => {
  const people = [person('seoul', 9), person('berlin', 1), person('sf', -8)];
  const r = W.findWindows(people);
  assert.equal(r.everyone, false);
  assert.equal(r.best, 2);
  assert.ok(r.windows.length >= 2);
  for (const w of r.windows) assert.equal(w.missing.length, 1);
});

test('half-hour time zones and custom hours', () => {
  const people = [person('mumbai', 5.5, 10, 19), person('london', 0)];
  const r = W.findWindows(people);
  assert.equal(W.localRange(r.windows[0], 0), '09:00–13:30');
});

test('overnight working hours', () => {
  assert.equal(W.isWorking(h(23), h(22), h(6)), true);
  assert.equal(W.isWorking(h(12), h(22), h(6)), false);
});

test('timing: open now vs opens later', () => {
  const window = { startUtc: h(8), endUtc: h(9) };
  const during = W.timing(window, new Date('2026-12-05T08:30:00Z'));
  assert.deepEqual([during.openNow, during.minutesLeft], [true, 30]);
  const before = W.timing(window, new Date('2026-12-05T06:00:00Z'));
  assert.deepEqual([before.openNow, before.startsIn], [false, 120]);
  const after = W.timing(window, new Date('2026-12-05T10:00:00Z'));
  assert.equal(after.startsIn, 22 * 60);
});

test('parseHours accepts common formats', () => {
  assert.deepEqual(W.parseHours('9-18'), { start: 540, end: 1080 });
  assert.deepEqual(W.parseHours('9:30 - 17:30'), { start: 570, end: 1050 });
  assert.deepEqual(W.parseHours('22~6'), { start: 1320, end: 360 });
  assert.deepEqual(W.parseHours('9 to 24'), { start: 540, end: 1440 });
  assert.equal(W.parseHours('nine'), null);
  assert.equal(W.parseHours('9-9'), null);
  assert.equal(W.parseHours('9:75-18'), null);
});

test('placeName', () => {
  assert.equal(W.placeName('America/Los_Angeles'), 'Los Angeles');
  assert.equal(W.placeName(undefined), 'UTC');
});
