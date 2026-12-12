// site-qa run 154: Cross-Market Confirmation lesson box (assets/js/cross-market.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const C = require('../assets/js/cross-market.js');

const mk = (name, expect, kind, t0, v0, t1, v1) => ({ name, expect, kind, t0, v0, t1, v1 });
const blank = mk('', 'up', 'price', '', '', '', '');

test('lesson example: all three agree, hand-checked moves', () => {
  const r = C.analyse(C.PRESETS.lesson);
  assert.equal(r.error, undefined);
  // 5000 -> 5040 = +0.8%; 4.20 -> 4.27 = +7 bp; 110.50 -> 110.05 = -0.4072...%
  assert.equal(r.rows[0].move, 0.8);
  assert.equal(r.rows[1].move, 7);
  assert.ok(Math.abs(r.rows[2].move - (-0.45 / 110.5 * 100)) < 1e-9);
  assert.deepEqual(r.rows.map((x) => x.verdict), ['confirms', 'confirms', 'confirms']);
  assert.equal(r.summary, 'agree');
  assert.equal(C.moveText(r.rows[1]), '+7.0 bp');
  assert.equal(C.moveText(r.rows[2]), '−0.41%');
  assert.match(C.explain(r), /not independent proof/);
});

test('mixed and misaligned presets', () => {
  const m = C.analyse(C.PRESETS.mixed);
  // yield 4.20 -> 4.13 = -7 bp against an expected rise; dollar 104 -> 103.70 = -0.288% expected fall
  assert.deepEqual(m.rows.map((x) => x.verdict), ['confirms', 'contradicts', 'confirms']);
  assert.equal(m.summary, 'mixed');
  assert.match(C.explain(m), /alternative explanation/);
  const a = C.analyse(C.PRESETS.misaligned);
  assert.equal(a.rows.length, 2);
  assert.equal(a.rows[1].verdict, 'misaligned');
  assert.equal(a.rows[1].off1, -60);
  assert.equal(C.timingText(a.rows[1]), 'end 60 min earlier');
  assert.equal(a.summary, 'align-first');
});

test('thresholds, gap edges and idea-market outcomes', () => {
  const base = (v1, t1 = '15:30', min) => C.analyse({ minPct: min, markets: [mk('A', 'up', 'price', '09:30', '100', '15:30', '101'), mk('B', 'up', 'price', '09:30', '100', t1, v1), blank] });
  assert.equal(base('100.10').rows[1].verdict, 'confirms'); // exactly 0.10% counts
  assert.equal(base('100.09').rows[1].verdict, 'small');
  assert.equal(base('99.9').rows[1].verdict, 'contradicts');
  assert.equal(base('100', '15:30', '0').rows[1].verdict, 'small'); // no move never confirms
  assert.equal(base('101', '15:35').rows[1].verdict, 'confirms'); // 5 min gap allowed
  assert.equal(base('101', '15:36').rows[1].verdict, 'misaligned');
  const ideaDown = C.analyse({ markets: [mk('A', 'up', 'price', '09:00', '100', '10:00', '99'), mk('B', 'up', 'yield', '09:00', '4', '10:00', '4.05'), blank] });
  assert.equal(ideaDown.summary, 'idea-failed');
  const quiet = C.analyse({ markets: [mk('A', 'down', 'price', '09:00', '100', '10:00', '99'), mk('B', 'up', 'yield', '09:00', '4', '10:00', '4.01'), blank] });
  assert.equal(quiet.rows[1].move, 1);
  assert.equal(quiet.summary, 'quiet');
});

test('validation messages', () => {
  const one = (m, o = {}) => C.analyse({ ...o, markets: [mk('A', 'up', 'price', '09:00', '100', '10:00', '101'), m, blank] });
  assert.match(one(mk('B', 'up', 'price', '', '1', '10:00', '2')).error, /B: enter a start and an end time/);
  assert.match(one(mk('B', 'up', 'price', '10:00', '1', '09:00', '2')).error, /end time must be after/);
  assert.match(one(mk('B', 'up', 'price', '09:00', '0', '10:00', '2')).error, /above 0/);
  assert.match(one(mk('B', 'up', 'yield', '09:00', 'abc', '10:00', '2')).error, /yields in percent/);
  assert.match(one(blank).error, /Market 2: enter a start/); // market 2 is required
  assert.match(one(mk('B', 'up', 'price', '09:00', '1', '10:00', '2'), { gap: '-1' }).error, /time gap/);
  assert.match(one(mk('B', 'up', 'price', '09:00', '1', '10:00', '2'), { minBp: 'x' }).error, /yield move/);
  assert.equal(one(mk('B', 'up', 'price', '09:00', '1,000', '10:00', '1,010')).rows[1].move, 1);
  assert.equal(C.parseTime('24:00'), NaN);
  assert.equal(C.parseTime('9:05'), 545);
});

test('random windows match an independent calculation', () => {
  let seed = 154;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 400; k++) {
    const kind = rnd() < 0.5 ? 'price' : 'yield';
    const v0 = kind === 'price' ? 50 + Math.round(rnd() * 5000) / 10 : 1 + Math.round(rnd() * 500) / 100;
    const v1 = kind === 'price' ? v0 + Math.round((rnd() - 0.5) * 200) / 100 : Math.round((v0 + (rnd() - 0.5) * 0.2) * 100) / 100;
    const expect = rnd() < 0.5 ? 'up' : 'down';
    const off = Math.floor(rnd() * 12);
    const r = C.analyse({ markets: [mk('A', 'up', 'price', '09:00', '100', '12:00', '102'), mk('B', expect, kind, '09:00', String(v0), `12:${String(off).padStart(2, '0')}`, String(v1)), blank] });
    const move = kind === 'price' ? (v1 - v0) / v0 * 100 : (v1 - v0) * 100;
    const min = kind === 'price' ? 0.1 : 2;
    const sign = expect === 'up' ? 1 : -1;
    const mv = Math.round(move * 1e9) / 1e9;
    const want = off > 5 ? 'misaligned' : Math.abs(mv) < min || mv === 0 ? 'small' : Math.sign(mv) === sign ? 'confirms' : 'contradicts';
    assert.ok(Math.abs(r.rows[1].move - move) < 1e-8);
    assert.equal(r.rows[1].verdict, want, JSON.stringify({ kind, v0, v1, expect, off }));
    assert.ok(C.explain(r).length > 40);
  }
});

test('lesson page contains the generator html and head for this box', () => {
  const tool = require('../content/lesson-tools.cjs')['/learn/lessons/futures/cross-market-confirmation.html'];
  const page = fs.readFileSync(path.join(__dirname, '../learn/lessons/futures/cross-market-confirmation.html'), 'utf8');
  assert.ok(page.includes(tool.html)); assert.ok(page.includes(tool.head));
  assert.ok(page.includes('<a href="#cmBox">Try it</a>'));
  assert.ok(!/localStorage[\s\S]*location\.(search|hash)\s*=/.test(fs.readFileSync(path.join(__dirname, '../assets/js/cross-market.js'), 'utf8')));
});
