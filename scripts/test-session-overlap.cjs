#!/usr/bin/env node
'use strict';
// Session clock worksheet on the London and New York Session Playbook lesson (site-qa run 145).
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const S = require('../assets/js/session-overlap.js');

const raw = (v, tz) => { const o = {}; S.FIELDS.forEach((k, i) => { o[k] = v[i] == null ? '' : v[i]; }); o.tz = tz || ''; return o; };
const iso = (t) => new Date(t).toISOString().slice(0, 16);

// Independent clock-change rules (in force since 2007 in the US, 1996 in the UK).
const nthSunday = (y, m, n) => { const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return 1 + ((7 - first) % 7) + 7 * (n - 1); };
const lastSunday = (y, m) => { const last = new Date(Date.UTC(y, m, 0)); return last.getUTCDate() - last.getUTCDay(); };
function nyOffset(t) { // hours ahead of UTC
  const y = new Date(t).getUTCFullYear();
  const on = Date.UTC(y, 2, nthSunday(y, 3, 2), 7), off = Date.UTC(y, 10, nthSunday(y, 11, 1), 6);
  return t >= on && t < off ? -4 : -5;
}
function lonOffset(t) {
  const y = new Date(t).getUTCFullYear();
  const on = Date.UTC(y, 2, lastSunday(y, 3), 1), off = Date.UTC(y, 9, lastSunday(y, 10), 1);
  return t >= on && t < off ? 1 : 0;
}

test('lesson example: January vs mid-March 2026 (US clocks changed, UK not yet)', () => {
  const x = S.readInputs(raw(S.PRESETS.lesson.v, 'UTC'), 'UTC');
  const [a, b] = S.analyse(x).days;
  assert.equal(a.gap, 5); assert.equal(b.gap, 4);
  assert.equal(iso(a.overlap.start), '2026-01-14T13:00'); assert.equal(iso(a.overlap.end), '2026-01-14T17:00');
  assert.equal(a.overlap.minutes, 240); assert.equal(b.overlap.minutes, 300);
  assert.equal(iso(a.rel.t), '2026-01-14T13:30'); assert.equal(iso(b.rel.t), '2026-03-18T12:30');
  assert.ok(a.rel.inOverlap && b.rel.inOverlap);
  const text = S.explain(x, S.analyse(x)).join(' ');
  assert.match(text, /5 hours apart/); assert.match(text, /4 hours apart/);
  assert.match(text, /13:30 UTC \(13:30 London\) on the first date and 12:30 UTC \(12:30 London\) on the second/);
});

test('mismatch weeks match the independent rules for 2024-2030', () => {
  const expect = { 2024: ['3-10..3-30', '10-27..11-2'], 2026: ['3-8..3-28', '10-25..10-31'], 2027: ['3-14..3-27', '10-31..11-6'], 2030: ['3-10..3-30', '10-27..11-2'] };
  for (let y = 2024; y <= 2030; y++) {
    const runs = S.mismatchWeeks(y).map((r) => `${r.from.m}-${r.from.d}..${r.to.m}-${r.to.d}`);
    const days = [];
    for (let t = Date.UTC(y, 0, 1, 12); t < Date.UTC(y + 1, 0, 1); t += 864e5) if (lonOffset(t) - nyOffset(t) !== 5) days.push(t);
    assert.equal(S.mismatchWeeks(y).reduce((n, r) => n + (Date.UTC(y, r.to.m - 1, r.to.d) - Date.UTC(y, r.from.m - 1, r.from.d)) / 864e5 + 1, 0), days.length, String(y));
    if (expect[y]) assert.deepEqual(runs, expect[y], String(y));
    for (const r of S.mismatchWeeks(y)) assert.equal(r.gap, 4);
  }
});

test('300 random dates and session hours agree with an independent calculation', () => {
  let seed = 145;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let i = 0; i < 300; i++) {
    const y = 2020 + rnd(11), m = 1 + rnd(12), d = 1 + rnd(28);
    const ls = 300 + rnd(8) * 60, le = ls + 360 + rnd(6) * 60, ns = 360 + rnd(6) * 60 + 30 * rnd(2), ne = ns + 300 + rnd(6) * 60;
    const hm = (v) => `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`;
    const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const x = S.readInputs(raw([date, '', hm(ls), hm(le), hm(ns), hm(ne), '08:30'], 'Asia/Tokyo'), 'UTC');
    assert.ok(!x.error, x.error);
    const q = S.analyse(x).days[0];
    const noon = Date.UTC(y, m - 1, d, 12);
    const lo = lonOffset(noon), no = nyOffset(noon);
    const base = Date.UTC(y, m - 1, d);
    const L = [base + (ls - lo * 60) * 6e4, base + (le - lo * 60) * 6e4], N = [base + (ns - no * 60) * 6e4, base + (ne - no * 60) * 6e4];
    assert.equal(q.lon.start, L[0], date); assert.equal(q.lon.end, L[1], date);
    assert.equal(q.ny.start, N[0], date); assert.equal(q.ny.end, N[1], date);
    const os = Math.max(L[0], N[0]), oe = Math.min(L[1], N[1]);
    assert.equal(q.overlap ? q.overlap.minutes : 0, oe > os ? (oe - os) / 6e4 : 0, date);
    assert.equal(q.rel.t, base + (510 - no * 60) * 6e4, date);
    assert.equal(q.offsets.you, 540);
  }
});

test('clock changes: skipped and repeated hours, and overnight sessions', () => {
  const sk = S.zonedToUtc({ y: 2026, m: 3, d: 8 }, 150, S.NY); // 02:30 does not exist in New York
  assert.equal(iso(sk.t), '2026-03-08T07:30'); assert.equal(sk.shifted, true);
  const rep = S.zonedToUtc({ y: 2026, m: 11, d: 1 }, 90, S.NY); // 01:30 happens twice; first one (EDT)
  assert.equal(iso(rep.t), '2026-11-01T05:30'); assert.equal(rep.shifted, false);
  const x = S.readInputs(raw(['2026-06-10', '', '22:00', '06:00', '08:00', '17:00', ''], 'UTC'), 'UTC');
  const q = S.analyse(x).days[0];
  assert.equal(iso(q.lon.start), '2026-06-10T21:00'); assert.equal(iso(q.lon.end), '2026-06-11T05:00');
  assert.equal(q.overlap, null);
  assert.equal(q.rel, undefined);
  assert.deepEqual(S.clock(q.lon.end, 'UTC', q.date), { text: '05:00', day: 1 });
  assert.equal(S.utcLabel(-300), 'UTC−5'); assert.equal(S.utcLabel(330), 'UTC+5:30'); assert.equal(S.utcLabel(0), 'UTC');
});

test('input parsing and validation', () => {
  assert.equal(S.parseTime('8'), 480); assert.equal(S.parseTime('8:30'), 510); assert.equal(S.parseTime('0830'), 510); assert.equal(S.parseTime('08.30'), 510);
  assert.ok(Number.isNaN(S.parseTime('24:00'))); assert.ok(Number.isNaN(S.parseTime('7:5')));
  assert.equal(S.parseDate('2026-02-29'), null); assert.deepEqual(S.parseDate('2028-02-29'), { y: 2028, m: 2, d: 29 });
  const base = S.PRESETS.lesson.v.slice();
  const bad = (i, v, tz) => { const a = base.slice(); a[i] = v; return S.readInputs(raw(a, tz), 'UTC').error; };
  assert.match(bad(0, ''), /first date/); assert.match(bad(0, '14/01/2026'), /first date/); assert.deepEqual(S.parseDate('2026/10/28'), { y: 2026, m: 10, d: 28 });
  assert.match(bad(1, '2026-13-01'), /second date/);
  assert.match(bad(2, 'abc'), /London session start/); assert.match(bad(5, '25:00'), /New York session end/);
  assert.match(bad(3, '08:00'), /London session needs different/);
  assert.match(bad(6, '9pm'), /release time/);
  assert.match(bad(0, '2026-01-14', 'Not/AZone'), /time zone/);
  const a = base.slice(); a[1] = ''; a[6] = '';
  const x = S.readInputs(raw(a), 'Europe/Paris');
  assert.equal(x.dates.length, 1); assert.equal(x.rel, null); assert.equal(x.tz, 'Europe/Paris'); assert.equal(x.deviceTz, true);
  assert.match(S.explain(x, S.analyse(x))[0], /Add a second date/);
  const same = S.readInputs(raw(['2026-01-14', '2026-02-11', '08:00', '17:00', '08:00', '17:00', '08:30'], 'UTC'), 'UTC');
  const st = S.explain(same, S.analyse(same)).join(' ');
  assert.match(st, /Both dates have London and New York 5 hours apart/); assert.match(st, /on both dates/);
});

test('saved state round trip and guards', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = raw(S.PRESETS.autumn.v, 'Asia/Tokyo');
  assert.equal(S.saveState(mem, state), true);
  assert.deepEqual(S.loadState(mem), state);
  assert.equal(S.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(S.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(S.loadState({ getItem() { return JSON.stringify({ d1: '2026-01-01' }); } }), null);
  for (const p of Object.values(S.PRESETS)) assert.equal(p.v.length, S.FIELDS.length - 1);
  for (const [z] of S.ZONES) assert.ok(S.validZone(z), z);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const route = '/learn/lessons/forex/london-and-new-york-session-playbook.html';
  const html = readFileSync(join(__dirname, '..' + route), 'utf8');
  const t = require('../content/lesson-tools.cjs')[route];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  assert.ok(html.includes(t.head), 'page has the generator head');
  assert.ok(html.includes('<a href="#soBox">Try the numbers</a>'));
  for (const k of S.FIELDS) assert.ok(html.includes(`id="so${k.charAt(0).toUpperCase() + k.slice(1)}"`), k);
  for (const id of ['soStatus', 'soGap', 'soOv', 'soRel2', 'soRows', 'soYouHead', 'soMismatch', 'soNote', 'soSaveMsg', 'soToday']) assert.ok(html.includes(`id="${id}"`), id);
});


function saveFeedbackFixture(source, execute) {
  const elements = {};
  const element = () => ({
    value: '', textContent: '', hidden: false, options: [{ textContent: '' }],
    listeners: {}, appendChild() {},
    addEventListener(name, fn) { this.listeners[name] = fn; },
    querySelectorAll() { return []; },
  });
  const get = (id) => elements[id] || (elements[id] = element());
  const values = { D1: '2026-01-14', D2: '', Ls: '08:00', Le: '17:00', Ns: '08:00', Ne: '17:00', Rel: '08:30', Tz: 'UTC' };
  for (const [key, value] of Object.entries(values)) get('so' + key).value = value;
  const store = { value: null, getItem() { return this.value; }, setItem(key, value) { this.value = value; } };
  const doc = { readyState: 'complete', getElementById: get, createElement: element, defaultView: { localStorage: store } };
  execute(source, doc);
  const change = () => get('soBox').listeners.input();
  change();
  const saved = store.value;
  get('soD1').value = 'bad';
  change();
  const invalid = get('soSaveMsg').textContent;
  const preserved = get('soResult').hidden && store.value === saved;
  get('soD1').value = '2026-02-01';
  change();
  return { invalid, preserved, recovered: JSON.parse(store.value).d1 === '2026-02-01' && get('soSaveMsg').textContent.startsWith('Saved') };
}

test('invalid edits clear the saved confirmation, preserve the previous snapshot and recover', () => {
  const source = readFileSync(join(__dirname, '../assets/js/session-overlap.js'), 'utf8');
  const result = saveFeedbackFixture(source, (code, document) => require('node:vm').runInNewContext(code, { document, module: { exports: {} } }));
  assert.match(result.invalid, /not saved/);
  assert.equal(result.preserved, true);
  assert.equal(result.recovered, true);
});

test('valid times immediately after New York spring-forward and fall-back are not shifted', () => {
  for (const [date, minutes, expected, zone = S.NY] of [
    [{ y: 2026, m: 3, d: 8 }, 195, '2026-03-08T07:15'],
    [{ y: 2026, m: 3, d: 8 }, 240, '2026-03-08T08:00'],
    [{ y: 2026, m: 11, d: 1 }, 135, '2026-11-01T07:15'],
    [{ y: 2026, m: 3, d: 29 }, 135, '2026-03-29T01:15', S.LON],
  ]) {
    const actual = S.zonedToUtc(date, minutes, zone);
    assert.equal(iso(actual.t), expected);
    assert.equal(actual.shifted, false);
  }
});

test('spring-forward sessions cannot end at or before their shifted start', () => {
  const cases = [
    ['2026-03-29', '', '01:45', '02:15', '08:00', '17:00', '', /London.*29 Mar 2026/],
    ['2026-03-29', '', '01:15', '02:15', '08:00', '17:00', '', /London.*29 Mar 2026/],
    ['2026-03-08', '', '08:00', '17:00', '02:45', '03:15', '', /New York.*8 Mar 2026/],
    ['2026-03-07', '2026-03-08', '08:00', '17:00', '02:15', '03:15', '', /New York.*8 Mar 2026/],
    ['2026-03-29', '', '01:15', '03:00', '08:00', '17:00', '', null],
    ['2026-03-08', '', '08:00', '17:00', '02:15', '04:00', '', null],
    ['2026-03-28', '', '22:00', '02:15', '08:00', '17:00', '', null],
  ];
  for (const [d1, d2, ls, le, ns, ne, rel, error] of cases) {
    const x = S.readInputs(raw([d1, d2, ls, le, ns, ne, rel], 'UTC'), 'UTC');
    if (error) {
      assert.match(x.error || '', error);
      assert.match(x.error, /ends at or before its start/);
    } else {
      assert.ok(!x.error, x.error);
      for (const q of S.analyse(x).days) {
        assert.ok(q.lon.end > q.lon.start);
        assert.ok(q.ny.end > q.ny.start);
      }
    }
  }
});

test('same noon offsets do not imply identical UTC sessions across a clock change', () => {
  const x = S.readInputs(raw(['2026-03-08', '2026-03-09', '00:00', '12:00', '00:00', '12:00', '00:30'], 'UTC'), 'UTC');
  const r = S.analyse(x);
  assert.deepEqual(r.days.map(q => q.overlap.minutes), [420, 480]);
  const text = S.explain(x, r).join(' ');
  assert.match(text, /At noon UTC on both dates/);
  assert.match(text, /7 h \(05:00–12:00 UTC\) to 8 h \(04:00–12:00 UTC\)/);
  assert.doesNotMatch(text, /sit at the same UTC times/);
});

test('overnight overlap and release explanations identify the next calendar day', () => {
  const x = S.readInputs(raw(['2026-01-14', '', '22:00', '06:00', '18:00', '23:00', '20:00'], 'UTC'), 'UTC');
  const text = S.explain(x, S.analyse(x)).join(' ');
  assert.match(text, /23:00–04:00 \(\+1d\) UTC/);
  assert.match(text, /01:00 \(\+1d\) UTC \(01:00 \(\+1d\) London\)/);
});

test('release outside the overlap identifies the correct session', () => {
  for (const [ls, le, ns, ne, rel, expected] of [
    ['08:00', '12:00', '08:00', '17:00', '10:00', /inside New York hours but outside the overlap/],
    ['08:00', '17:00', '08:00', '17:00', '05:00', /inside London hours but outside the overlap/],
    ['08:00', '17:00', '08:00', '17:00', '23:00', /outside both sessions/]
  ]) {
    const x = S.readInputs(raw(['2026-01-14', '', ls, le, ns, ne, rel], 'UTC'), 'UTC');
    assert.match(S.explain(x, S.analyse(x)).join(' '), expected);
  }
});
