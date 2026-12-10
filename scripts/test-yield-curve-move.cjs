// Yield curve move worksheet (site-qa run 141): the lesson's worked example, naming every
// kind of move, inversion and butterfly notes, an independent random check, validation,
// saved state and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const Y = require('../assets/js/yield-curve-move.js');

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const raw = (v, s = '1.9', l = '8') => ({ y2a: v[0], y10a: v[1], y5a: v[2], y2b: v[3], y10b: v[4], y5b: v[5], durShort: s, durLong: l });
const run = (v, s, l) => { const x = Y.readInputs(raw(v, s, l)); assert.equal(x.error, undefined, x.error); return { x, r: Y.analyse(x) }; };

test('lesson worked example: 4.0/4.5 -> 4.4/4.5 flattens +50 bp to +10 bp', () => {
  const { x, r } = run(Y.PRESETS.lesson.v);
  assert.equal(r.before, 50);
  assert.equal(r.after, 10);
  assert.equal(r.change, -40);
  assert.equal(r.d2, 40);
  assert.equal(r.d10, 0);
  assert.equal(r.move.label, 'Bear flattener');
  near(r.rows[0].shortPct, -1.9 * 0.4);
  near(r.rows[0].longPct, 0);
  assert.equal(r.flyChange, undefined);
  const note = Y.explain(x, r).join(' ');
  assert.match(note, /spread went from \+50 bp to \+10 bp \(−40 bp\)/);
  assert.match(note, /two-year yield rose more/);
  assert.match(note, /still upward-sloping/);
  assert.match(note, /about −0\.76%/);
});

test('practice scenarios: parallel, steepening and flattening rows', () => {
  const { r } = run(Y.PRESETS.lesson.v, '2', '9');
  assert.deepEqual(r.rows.map((q) => q.label), ['Bear flattener', 'Roughly parallel rise', 'Bear steepener', 'Bear flattener']);
  near(r.rows[1].shortPct, -1); near(r.rows[1].longPct, -4.5);
  near(r.rows[2].shortPct, 0); near(r.rows[2].longPct, -4.5);
  near(r.rows[3].shortPct, -0.8); near(r.rows[3].longPct, 0);
  assert.equal(r.rows[1].spread, 0);
  assert.equal(r.rows[2].spread, 50);
  assert.equal(r.rows[3].spread, -40);
});

test('names each kind of move', () => {
  const cases = [
    [-50, -10, 'Bull steepener'], [10, 40, 'Bear steepener'], [-10, -40, 'Bull flattener'], [40, 0, 'Bear flattener'],
    [0, -30, 'Bull flattener'], [-20, 15, 'Steepening twist'], [20, -15, 'Flattening twist'], [25, 28, 'Roughly parallel rise'],
    [-30, -27, 'Roughly parallel fall'], [0.4, -0.3, 'Little change'], [0, 50, 'Bear steepener'], [-40, 0, 'Bull steepener'],
  ];
  for (const [d2, d10, label] of cases) assert.equal(Y.classify(d2, d10).label, label, `${d2}/${d10}`);
});

test('dis-inversion and butterfly from the bull steepener preset', () => {
  const { x, r } = run(Y.PRESETS.bullSteep.v);
  assert.equal(r.before, -30);
  assert.equal(r.after, 10);
  assert.equal(r.disinverted, true);
  assert.equal(r.move.label, 'Bull steepener');
  assert.equal(r.flyBefore, -40);
  assert.equal(r.flyAfter, -40);
  const note = Y.explain(x, r).join(' ');
  assert.match(note, /no longer inverted.*two-year falling did most of it/);
  assert.match(note, /moved in line with the ends/);
});

test('inversion and a cheapening middle', () => {
  const { x, r } = run(['4.0', '4.2', '4.0', '4.5', '4.3', '4.6']);
  assert.equal(r.inverted, true);
  assert.equal(r.flyBefore, -20);
  assert.equal(r.flyAfter, 40);
  assert.equal(r.d5, 60);
  const note = Y.explain(x, r).join(' ');
  assert.match(note, /The curve inverted/);
  assert.match(note, /middle cheapened \(rose relative to the ends\) by 60 bp/);
});

test('independent check: 300 random moves', () => {
  let seed = 141;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const r2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
  for (let k = 0; k < 300; k++) {
    const v = [r2(rnd() * 6), r2(rnd() * 6), r2(rnd() * 6), r2(rnd() * 6), r2(rnd() * 6), r2(rnd() * 6)];
    const ds = (1 + rnd() * 3).toFixed(1), dl = (5 + rnd() * 12).toFixed(1);
    const { r } = run(v, ds, dl);
    const n = v.map((t) => Math.round(Number(t) * 100)); // whole basis points
    assert.equal(r.d2, n[3] - n[0]);
    assert.equal(r.d10, n[4] - n[1]);
    assert.equal(r.before, n[1] - n[0]);
    assert.equal(r.after, n[4] - n[3]);
    assert.equal(r.change, (n[4] - n[3]) - (n[1] - n[0]));
    assert.equal(r.flyAfter - r.flyBefore, r.flyChange);
    assert.equal(r.flyAfter, 2 * n[5] - n[3] - n[4]);
    near(r.rows[0].shortPct, -Number(ds) * (n[3] - n[0]) / 100, 1e-9);
    near(r.rows[0].longPct, -Number(dl) * (n[4] - n[1]) / 100, 1e-9);
    const L = r.move.label;
    if (Math.abs(r.change) >= 5) assert.match(L, r.change > 0 ? /Steep/i : /Flat/i);
    if (/^Bull/.test(L)) assert.ok(Math.min(r.d2, r.d10) < 0 && Math.max(r.d2, r.d10) <= 0);
    if (/^Bear/.test(L)) assert.ok(Math.max(r.d2, r.d10) > 0 && Math.min(r.d2, r.d10) >= 0);
    if (/twist/.test(L)) assert.ok(r.d2 * r.d10 < 0);
  }
});

test('validation and parsing', () => {
  assert.equal(Y.parseNumber('4.25%', true), 4.25);
  assert.equal(Y.parseNumber('−0.1', true), -0.1);
  assert.ok(Number.isNaN(Y.parseNumber('4,25', true)));
  assert.ok(Number.isNaN(Y.parseNumber('-1', false)));
  const ok = ['4.0', '4.5', '', '4.4', '4.5', ''];
  assert.match(Y.readInputs(raw(['', '4.5', '', '4.4', '4.5', ''])).error, /two-year yield before/);
  assert.match(Y.readInputs(raw(['4', '60', '', '4.4', '4.5', ''])).error, /ten-year yield before as a percentage from −5 to 50/);
  assert.match(Y.readInputs(raw(['4', '4.5', '4.1', '4.4', '4.5', ''])).error, /five-year yield both before and after/);
  assert.match(Y.readInputs(raw(ok, 'x')).error, /short holding's modified duration/);
  assert.match(Y.readInputs(raw(ok, '2', '41')).error, /long holding's modified duration/);
  assert.equal(Y.readInputs(raw(['-0.5', '0.2', '', '-0.6', '0.1', ''])).error, undefined);
  assert.equal(Y.signedBp(0.04), '0 bp');
  assert.equal(Y.signedBp(-2.5), '−2.5 bp');
  assert.equal(Y.signedPct(-0.0001), '0.00%');
});

test('saved state round trip and storage failures', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = raw(['4.0', '4.5', '', '4.4', '4.5', '']);
  assert.equal(Y.saveState(mem, state), true);
  assert.deepEqual(Y.loadState(mem), state);
  assert.equal(Y.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(Y.saveState(null, state), false);
  assert.equal(Y.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(Y.loadState({ getItem() { return JSON.stringify({ y2a: '4' }); } }), null);
  assert.equal(Y.loadState({ getItem() { throw new Error('blocked'); } }), null);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/bonds/yield-curve-signals.html'), 'utf8');
  const t = require('../content/lesson-tools.cjs')['/learn/lessons/bonds/yield-curve-signals.html'];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  assert.ok(html.includes(t.head), 'page has the generator head');
  assert.ok(html.includes('<a href="#ycBox">Try the numbers</a>'));
  for (const id of ['ycY2a', 'ycY10a', 'ycY5a', 'ycY2b', 'ycY10b', 'ycY5b', 'ycDurS', 'ycDurL', 'ycStatus', 'ycMove', 'ycSpread', 'ycShort', 'ycLong', 'ycRows', 'ycNote', 'ycSaveMsg']) assert.ok(html.includes(`id="${id}"`), id);
});


test('small opposing moves are twists, not parallel rises or falls', () => {
  const cases = [
    [-2, 2, 'Steepening twist', 1],
    [2, -2, 'Flattening twist', -1],
    [-1, 1, 'Steepening twist', 1],
    [1, -1, 'Flattening twist', -1],
    [-2.5, 2.5, 'Steepening twist', 1],
  ];
  for (const [d2, d10, label, steeper] of cases) {
    const move = Y.classify(d2, d10);
    assert.equal(move.label, label);
    assert.equal(move.steeper, steeper);
    assert.equal(move.twist, true);
  }
  const { x, r } = run(['4.00', '4.50', '', '4.02', '4.48', '']);
  assert.equal(r.move.label, 'Flattening twist');
  assert.equal(r.change, -4);
  assert.match(Y.explain(x, r).join(' '), /opposite directions/);
  assert.equal(Y.classify(2, 3).label, 'Roughly parallel rise');
  assert.equal(Y.classify(-2, -3).label, 'Roughly parallel fall');
  assert.equal(Y.classify(-0.4, 0.4).label, 'Little change');
});

test('yield fields reject embedded spaces, misplaced and repeated percent signs', () => {
  const ok = ['4.0', '4.5', '', '4.4', '4.5', ''];
  for (const malformed of ['4 2', '4%2', '%42', '4.2%%', '4. 2', '− 4', '4\u00a02']) {
    assert.match(Y.readInputs(raw([malformed, ...ok.slice(1)])).error, /two-year yield before/, malformed);
  }
  assert.equal(Y.readInputs(raw(['  −0.5 % ', ...ok.slice(1)])).y2a, -0.5);
  assert.equal(Y.readInputs(raw(['+.5%', ...ok.slice(1)])).y2a, 0.5);
});

test('modified duration accepts decimal years but not percentage-marked or split inputs', () => {
  const ok = Y.PRESETS.lesson.v;
  for (const malformed of ['2%', '1 .9', '1.9 %', '%8']) {
    assert.match(Y.readInputs(raw(ok, malformed)).error, /short holding's modified duration/, malformed);
    assert.match(Y.readInputs(raw(ok, '1.9', malformed)).error, /long holding's modified duration/, malformed);
  }
  assert.equal(Y.readInputs(raw(ok, ' 1.9 ', '0')).durShort, 1.9);
  assert.equal(Y.readInputs(raw(ok, ' 1.9 ', '0')).durLong, 0);
});

test('parallel explanation respects the actual durations and separate yield changes', () => {
  const { x, r } = run(['4.0', '4.5', '', '4.20', '4.68', ''], '8', '8');
  assert.equal(r.move.key, 'parallel');
  assert.ok(Math.abs(r.rows[0].shortPct) > Math.abs(r.rows[0].longPct));
  const note = Y.explain(x, r).join(' ');
  assert.match(note, /each holding's modified duration and its own yield change/);
  assert.ok(!note.includes('Long-duration holdings still move more'));
});

test('equal opposing moves share credit for dis-inversion', () => {
  const { x, r } = run(['4.2', '4.0', '', '4.1', '4.1', '']);
  assert.equal(r.disinverted, true);
  assert.match(Y.explain(x, r).join(' '), /both contributed equally/);
  const shortLed = run(['4.2', '4.0', '', '4.0', '4.1', '']);
  assert.match(Y.explain(shortLed.x, shortLed.r).join(' '), /two-year falling did most/);
  const longLed = run(['4.2', '4.0', '', '4.1', '4.3', '']);
  assert.match(Y.explain(longLed.x, longLed.r).join(' '), /ten-year rising did most/);
});

test('flat-curve explanation matches the 10 bp classification boundary', () => {
  const { x, r } = run(['4.0', '4.1', '', '4.0', '4.09', '']);
  assert.equal(r.shapeBefore, 'upward-sloping');
  assert.equal(r.shapeAfter, 'flat');
  assert.match(Y.explain(x, r).join(' '), /0 to less than 10 bp/);
});
