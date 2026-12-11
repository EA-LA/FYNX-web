'use strict';
// Issue #84: the API status monitor records gaps between published probes so stale periods stay visible.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {freshness, recordGap} = require('../.github/scripts/api-status.cjs');

const at = iso => Date.parse(iso);

test('gap is measured from the last published probe', () => {
  assert.deepEqual(freshness('2026-12-09T12:57:42Z', at('2026-12-09T13:57:42Z')), {gap_minutes: 60, stale: false});
  assert.deepEqual(freshness('2026-12-09T12:57:42Z', at('2026-12-10T02:51:36Z')), {gap_minutes: 834, stale: true});
  assert.deepEqual(freshness(undefined, at('2026-12-10T00:00:00Z')), {gap_minutes: null, stale: false});
  assert.deepEqual(freshness('not a date', at('2026-12-10T00:00:00Z')), {gap_minutes: null, stale: false});
});

test('exactly six hours is not yet stale, matching the status page threshold', () => {
  assert.equal(freshness('2026-12-10T00:00:00Z', at('2026-12-10T06:00:00Z')).stale, false);
  assert.equal(freshness('2026-12-10T00:00:00Z', at('2026-12-10T06:01:00Z')).stale, true);
});

test('stale gaps are recorded newest first and bounded', () => {
  const state = {};
  let prev = '2026-12-01T00:00:00Z';
  for (let i = 1; i <= 25; i++) {
    const now = new Date(at(prev) + 7 * 3600000).toISOString();
    recordGap(state, prev, now, freshness(prev, at(now)));
    prev = now;
  }
  assert.equal(state.monitor.gaps.length, 20);
  assert.equal(state.monitor.gaps[0].to, prev);
  assert.equal(state.monitor.gaps[0].minutes, 420);
  assert.equal(state.monitor.stale_after_hours, 6);
});

test('a fresh probe updates the last gap but adds no stale entry', () => {
  const state = {monitor: {gaps: [{from: 'a', to: 'b', minutes: 500}]}};
  recordGap(state, '2026-12-10T00:00:00Z', '2026-12-10T01:00:00Z', freshness('2026-12-10T00:00:00Z', at('2026-12-10T01:00:00Z')));
  assert.equal(state.monitor.gap_minutes, 60);
  assert.equal(state.monitor.gaps.length, 1);
});

test('backstop only dispatches the lightweight probe and never secrets or deep checks', () => {
  const yml = fs.readFileSync(path.join(__dirname, '../.github/workflows/api-status-backstop.yml'), 'utf8');
  assert.match(yml, /gh workflow run api-status\.yml .* -f mode=probe/);
  assert.doesNotMatch(yml, /secrets\.|mode=deep|SMOKE/);
  assert.match(yml, /MAX_AGE_MINUTES: '70'/);
});
