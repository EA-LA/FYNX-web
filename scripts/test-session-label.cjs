// Opening drive vs balance day session labeller (site-qa run 135): hand-worked
// examples, an independent re-implementation over random sessions, validation,
// the saved log and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const S = require('../assets/js/session-label.js');

const rule = { minutes: 15, checkpoint: 60, k: 1, pointValue: 1, cost: 0 };
const sess = (high, low, sessionHigh, sessionLow, last, extra = {}) => ({ ...rule, high, low, sessionHigh, sessionLow, last, ...extra });

test('lesson presets get the expected labels and entries', () => {
  const failed = S.classify(sess(102, 100, 102.6, 100, 101.5));
  assert.equal(failed.label, 'failed-up');
  assert.equal(failed.width, 2);
  assert.equal(failed.up, 0.6);
  assert.equal(failed.upX, 0.3);
  assert.equal(failed.position, 75);
  assert.deepEqual(failed.entries.map((e) => [e.dir, e.price, e.points]), [['long', 102, -0.5]]);
  const drive = S.classify(sess(102, 100, 105.2, 100, 104.6));
  assert.equal(drive.label, 'drive-up');
  assert.equal(drive.entriesTotal, 2.6);
  const bal = S.classify(sess(102, 100, 102.5, 99.4, 100.9));
  assert.equal(bal.label, 'balance-two-sided');
  assert.equal(bal.entriesTotal, -2); // long 102 -> 100.9 = -1.10, short 100 -> 100.9 = -0.90
  const amb = S.classify(sess(102, 100, 103.1, 100, 102.8));
  assert.equal(amb.label, 'ambiguous');
  assert.equal(S.classify(sess(102, 100, 103.1, 100, 102.8, { k: 0.5 })).label, 'drive-up');
  assert.equal(S.classify(sess(102, 100, 102, 100, 101)).label, 'balance-inside');
  assert.equal(S.classify(sess(102, 100, 102, 97, 97.5)).label, 'drive-down');
  assert.equal(S.classify(sess(102, 100, 102, 99, 100)).label, 'failed-down'); // on the edge = inside
  assert.equal(S.classify(sess(102, 100, 103, 99, 102.5)).label, 'ambiguous');
  // costs and $ per point
  const c = S.classify(sess(102, 100, 105.2, 100, 104.6, { pointValue: 50, cost: 5 }));
  assert.equal(c.entries[0].dollars, 2.6 * 50 - 5);
});

test('independent check over random sessions', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const counts = {};
  for (let i = 0; i < 600; i++) {
    const L = 50 + Math.round(rnd() * 5000) / 100;
    const R = 1 + Math.round(rnd() * 400) / 100;
    const H = +(L + R).toFixed(2);
    const SH = rnd() < 0.4 ? H : +(H + Math.round(rnd() * 600) / 100).toFixed(2);
    const SL = rnd() < 0.4 ? L : +(L - Math.round(rnd() * 600) / 100).toFixed(2);
    const P = +(SL + Math.round(rnd() * Math.round((SH - SL) * 100)) / 100).toFixed(2);
    const k = [0.5, 1, 1.5][i % 3];
    const r = S.classify({ ...rule, k, high: H, low: L, sessionHigh: SH, sessionLow: SL, last: P });
    assert.ok(!r.error, r.error);
    // integer hundredths
    const c = (v) => Math.round(v * 100);
    const up = c(SH) - c(H), dn = c(L) - c(SL), T = Math.round(k * (c(H) - c(L)));
    const out = c(P) > c(H) ? 'up' : c(P) < c(L) ? 'dn' : 'in';
    let want;
    if (!up && !dn) want = 'balance-inside';
    else if (up && dn) want = out === 'in' ? 'balance-two-sided' : 'ambiguous';
    else if (up) want = out !== 'up' ? 'failed-up' : up >= T ? 'drive-up' : 'ambiguous';
    else want = out !== 'dn' ? 'failed-down' : dn >= T ? 'drive-down' : 'ambiguous';
    assert.equal(r.label, want, JSON.stringify({ H, L, SH, SL, P, k }));
    const cents = (up ? c(P) - c(H) : 0) + (dn ? c(L) - c(P) : 0);
    assert.ok(Math.abs(r.entriesTotal * 100 - cents) < 1e-6);
    counts[want] = (counts[want] || 0) + 1;
  }
  assert.equal(Object.keys(counts).length, 7, JSON.stringify(counts));
});

test('validation messages and parsing', () => {
  const ok = sess(102, 100, 102.6, 100, 101.5);
  assert.match(S.classify({ ...ok, high: 100 }).error, /high must be above/);
  assert.match(S.classify({ ...ok, sessionLow: 100.4 }).error, /session low/);
  assert.match(S.classify({ ...ok, sessionHigh: 101 }).error, /session high/);
  assert.match(S.classify({ ...ok, last: 103 }).error, /last price/);
  assert.match(S.classify({ ...ok, checkpoint: 15 }).error, /checkpoint/);
  assert.match(S.classify({ ...ok, minutes: 1.5 }).error, /opening interval/);
  assert.match(S.classify({ ...ok, k: 0 }).error, /multiple/);
  assert.match(S.classify({ ...ok, cost: -1 }).error, /round-trip cost/);
  assert.equal(S.parseNumber('1,5'), NaN);
  assert.equal(S.parseNumber('5,016.50'), 5016.5);
});

test('log: summary, mixed rules, CSV, storage failures', () => {
  const mk = (label, k = 1, entriesTotal = 0) => ({ note: 'a"b', minutes: 15, checkpoint: 60, k, high: 102, low: 100, sessionHigh: 103, sessionLow: 100, last: 101, label, upX: 0.5, dnX: 0, hasEntries: true, entriesTotal });
  const s = S.summarise([mk('drive-up', 1, 2.6), mk('failed-up', 1, -0.5), mk('ambiguous', 0.5, 0.8)]);
  assert.deepEqual(s.counts, { drive: 1, balance: 0, failed: 1, ambiguous: 1 });
  assert.equal(s.entriesTotal, 2.9);
  assert.equal(s.mixed, true);
  assert.equal(S.summarise([mk('drive-up'), mk('balance-inside')]).mixed, false);
  const csv = S.toCSV([mk('drive-up')]).split('\n');
  assert.equal(csv.length, 2);
  assert.match(csv[1], /^"a""b",15,60,1,/);
  const mem = { v: null, getItem() { return this.v; }, setItem(k, v) { this.v = v; } };
  assert.equal(S.saveLog(mem, [mk('drive-up')]), true);
  assert.equal(S.loadLog(mem).length, 1);
  mem.v = '{bad json';
  assert.deepEqual(S.loadLog(mem), []);
  mem.v = JSON.stringify([{ label: 'nope' }, mk('failed-down')]);
  assert.equal(S.loadLog(mem).length, 1);
  assert.equal(S.saveLog({ setItem() { throw new Error('quota'); } }, []), false);
  assert.deepEqual(S.loadLog(null), []);
  assert.equal(S.saveLog(null, []), false);
});

test('lesson page carries the box, its TOC link and assets; config matches', () => {
  const route = '/learn/lessons/futures/opening-drive-vs-balance-day.html';
  const html = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.match(html, /<a href="#odbBox">Try the numbers<\/a><a href="#practice">/);
  assert.match(html, /<\/section><form class="lesson-tool" id="odbBox"[\s\S]*<\/form><section id="practice">/);
  assert.match(html, /\/assets\/js\/session-label\.js\?v=[\w-]+" defer/);
  for (const id of ['odbMinutes', 'odbCheckpoint', 'odbK', 'odbHigh', 'odbLow', 'odbSessHigh', 'odbSessLow', 'odbLast', 'odbPoint', 'odbCost', 'odbSession', 'odbStatus', 'odbResult', 'odbLabel', 'odbLabelSub', 'odbRange', 'odbRangeSub', 'odbUp', 'odbUpSub', 'odbDn', 'odbDnSub', 'odbPos', 'odbPosSub', 'odbEntries', 'odbNote', 'odbAdd', 'odbUndo', 'odbCopy', 'odbClear', 'odbSaveMsg', 'odbLogSummary', 'odbLogWrap', 'odbLogBody']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  // every preset is a valid session under the default rule
  for (const m of html.matchAll(/data-odb-preset="([^"]+)"/g)) {
    const [high, low, sessionHigh, sessionLow, last] = m[1].split('|').map(Number);
    assert.ok(!S.classify({ ...rule, high, low, sessionHigh, sessionLow, last }).error, m[1]);
  }
  const entry = require('../content/lesson-tools.cjs')[route];
  assert.ok(entry && html.includes(entry.html) && html.includes(entry.head));
});

test('session log reports unavailable storage on add, undo and clear', () => {
  const vm = require('node:vm');
  const source = readFileSync(join(__dirname, '../assets/js/session-label.js'), 'utf8');
  for (const mode of ['missing', 'blocked', 'working']) {
    const nodes = new Map();
    const make = () => ({ value: '', textContent: '', hidden: false, disabled: false,
      handlers: {}, addEventListener(type, cb) { this.handlers[type] = cb; },
      setAttribute() {}, appendChild() {}, querySelectorAll() { return []; } });
    const get = id => { if (!nodes.has(id)) nodes.set(id, make()); return nodes.get(id); };
    for (const [id, value] of Object.entries({ odbMinutes: 15, odbCheckpoint: 60, odbHigh: 102,
      odbLow: 100, odbSessHigh: 103, odbSessLow: 100, odbLast: 101, odbK: 1 })) get(id).value = String(value);
    const storage = { value: null, getItem() { return this.value; }, setItem(k, v) {
      if (mode === 'blocked') throw new Error('quota'); this.value = v;
    } };
    const window = {};
    Object.defineProperty(window, 'localStorage', { get() {
      if (mode === 'missing') throw new Error('unavailable'); return storage;
    } });
    vm.runInNewContext(source, { window, document: { readyState: 'complete', getElementById: get, createElement: make }, confirm: () => true });
    const click = id => get(id).handlers.click();
    click('odbAdd');
    assert.match(get('odbSaveMsg').textContent, mode === 'working' ? /^Saved session/ : /this visit only/);
    click('odbUndo');
    assert.match(get('odbSaveMsg').textContent, mode === 'working' ? /^Removed the last/ : /this visit only/);
    click('odbAdd');
    click('odbClear');
    assert.match(get('odbSaveMsg').textContent, mode === 'working' ? /^Log cleared/ : /this visit only/);
    assert.equal(get('odbLogWrap').hidden, true);
    if (mode === 'working') assert.equal(storage.value, '[]');
  }
});
