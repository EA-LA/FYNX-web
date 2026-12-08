// Release surprise worksheet (site-qa run 136): hand-worked examples, an independent
// check of the scaling, validation, the saved log and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const D = require('../assets/js/data-surprise.js');

const near = (a, b, eps = 1e-4) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const base = { unit: 'rate', higher: 'strong', consensus: 1.5, actual: 2.0, prior: 1.2, revised: null, rangeLow: null, rangeHigh: null, past: [] };

test('lesson example: 2.0% vs 1.5% is +0.5 percentage points, stronger', () => {
  const r = D.analyse(base);
  assert.equal(r.surprise, 0.5);
  assert.equal(r.dir, 'stronger');
  assert.equal(r.change, 0.8); // 2.0 - 1.2
  assert.equal(r.revision, null);
  assert.equal(r.range, null);
  assert.equal(r.scaled, null);
  const fmt = (v) => v.toFixed(1);
  const sg = (v) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v));
  const text = D.explain(base, r, fmt, sg).join(' ');
  assert.match(text, /\+0\.5 percentage points/);
  assert.match(text, /not "0\.5%"/);
  assert.match(text, /release itself was 2\.0%/);
});

test('jobs example: beat by 30, prior revised down 40, net -10, scaled vs 8 past surprises', () => {
  const r = D.analyse({ unit: 'level', higher: 'strong', consensus: 180, actual: 210, prior: 150, revised: 110, rangeLow: 140, rangeHigh: 220, past: [-40, 25, 60, -15, 35, -70, 10, 45] });
  assert.equal(r.surprise, 30);
  assert.equal(r.revision, -40);
  assert.equal(r.revisionDir, 'weaker');
  assert.equal(r.twoPeriod, -10);
  assert.equal(r.change, 100); // 210 - revised 110
  assert.equal(r.range.pos, 'inside');
  // mean 6.25, sum of squared deviations 13987.5, sample variance 1998.2143, sd 44.7014
  near(r.scaled.mean, 6.25);
  near(r.scaled.sd, 44.70139);
  near(r.scaled.z, 0.67112);
  assert.equal(r.scaled.size, 'ordinary');
  assert.equal(r.scaled.biggerThan, 3); // 25, -15, 10
  assert.deepEqual(r.flags.sort(), ['inside-range', 'mixed-revision', 'two-period-flips']);
});

test('inflation example: above consensus, below prior, top edge of range counts as inside', () => {
  const r = D.analyse({ ...base, consensus: 3.1, actual: 3.2, prior: 3.4, rangeLow: 3.0, rangeHigh: 3.2, past: [0.1, -0.1, 0, 0.2, -0.1, 0.1] });
  assert.equal(r.surprise, 0.1);
  assert.equal(r.change, -0.2);
  assert.equal(r.range.pos, 'inside');
  assert.ok(r.flags.includes('beat-vs-prior'));
  assert.equal(r.twoPeriod, null); // rates: no two-period sum
});

test('unemployment: higher means weaker; outside every forecast', () => {
  const r = D.analyse({ ...base, higher: 'weak', consensus: 4.1, actual: 4.3, prior: 4.1, revised: 4.2, rangeLow: 4.0, rangeHigh: 4.2, past: [0.1, -0.1, 0, 0.1, -0.1, 0.2, 0] });
  assert.equal(r.surprise, 0.2);
  assert.equal(r.dir, 'weaker');
  assert.equal(r.revision, 0.1);
  assert.equal(r.revisionDir, 'weaker');
  assert.equal(r.range.pos, 'above');
  assert.equal(r.range.outsideBy, 0.1);
  assert.equal(r.change, 0.1);
  assert.ok(!r.flags.includes('mixed-revision'));
  assert.ok(r.flags.includes('outside-range'));
  // past mean 0.2/7 = 0.028571; SS = 0.08 - 7 x 0.028571^2 = 0.0742857; sd = sqrt(SS/6) = 0.111270; z = 1.79743
  near(r.scaled.z, 1.79743);
  assert.equal(r.scaled.size, 'large');
  assert.equal(r.scaled.biggerThan, 6); // all but the 0.2 tie
});

test('negative growth, miss, below range; in-line and flat past surprises', () => {
  const r = D.analyse({ ...base, consensus: -0.2, actual: -0.6, prior: 0.3, rangeLow: -0.5, rangeHigh: 0.1 });
  assert.equal(r.surprise, -0.4);
  assert.equal(r.dir, 'weaker');
  assert.equal(r.range.pos, 'below');
  assert.equal(r.range.outsideBy, 0.1);
  const inl = D.analyse({ ...base, actual: 1.5 });
  assert.equal(inl.dir, 'inline');
  assert.equal(inl.surprise, 0);
  const flat = D.analyse({ ...base, past: [0.1, 0.1, 0.1] });
  assert.equal(flat.scaled.z, null);
});

test('independent check of the scaling on 400 random releases', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let i = 0; i < 400; i++) {
    const n = 3 + Math.floor(rnd() * 20);
    const past = Array.from({ length: n }, () => Math.round((rnd() - 0.5) * 2000) / 10);
    const consensus = Math.round((rnd() - 0.3) * 5000) / 10;
    const actual = Math.round((consensus + (rnd() - 0.5) * 300) * 10) / 10;
    const r = D.analyse({ ...base, unit: 'level', consensus, actual, past });
    // Welford's running variance, a different route from the two-pass formula.
    let m = 0, s2 = 0;
    past.forEach((x, k) => { const d = x - m; m += d / (k + 1); s2 += d * (x - m); });
    const sd = Math.sqrt(s2 / (n - 1));
    const S = actual - consensus;
    near(r.surprise, S, 1e-6);
    if (sd > 0) near(r.scaled.z, S / sd, 1e-5);
    let bigger = 0; for (const x of past) if (Math.abs(x) < Math.abs(S) - 1e-9) bigger += 1;
    assert.equal(r.scaled.biggerThan, bigger);
  }
});

test('parsing and validation', () => {
  assert.equal(D.parseNumber('2.0%'), 2);
  assert.equal(D.parseNumber('−0.3'), -0.3);
  assert.equal(D.parseNumber('+1,250'), 1250);
  assert.ok(Number.isNaN(D.parseNumber('abc')));
  assert.equal(D.parseOptional('  '), null);
  assert.deepEqual(D.parseList('0.2, -0.1; 0.3  0'), [0.2, -0.1, 0.3, 0]);
  assert.ok(Number.isNaN(D.parseList('1,200 x')[2]));
  assert.equal(D.decimalsOf('2.0', '1.25%', '3'), 2);
  assert.match(D.validate({ ...base, consensus: NaN }), /consensus/);
  assert.match(D.validate({ ...base, revised: 1.1, prior: null }), /prior as first published/);
  assert.match(D.validate({ ...base, rangeLow: 1 }), /both ends/);
  assert.match(D.validate({ ...base, rangeLow: 2, rangeHigh: 1 }), /lowest forecast/);
  assert.match(D.validate({ ...base, rangeLow: 1.6, rangeHigh: 2 }), /consensus should sit inside/);
  assert.match(D.validate({ ...base, past: [0.1, 0.2] }), /at least 3/);
  assert.match(D.validate({ ...base, past: [0.1, NaN, 0.2] }), /plain numbers/);
  assert.equal(D.validate(base), '');
});

test('log: summary, CSV, storage failures', () => {
  const log = [
    { note: 'A "q"', unit: 'rate', higher: 'strong', consensus: 1.5, actual: 2, prior: 1.2, revised: null, surprise: 0.5, revision: null, z: 1.5, dir: 'stronger', mixed: false },
    { note: '', unit: 'level', higher: 'strong', consensus: 180, actual: 210, prior: 150, revised: 110, surprise: 30, revision: -40, z: -0.5, dir: 'stronger', mixed: true },
    { note: 'C', unit: 'rate', higher: 'weak', consensus: 4.1, actual: 4.1, prior: null, revised: null, surprise: 0, revision: null, z: null, dir: 'inline', mixed: false },
  ];
  const s = D.summarise(log);
  assert.deepEqual(s.counts, { stronger: 2, weaker: 0, inline: 1 });
  assert.equal(s.mixed, 1);
  assert.equal(s.avgAbsZ, 1);
  const csv = D.toCSV(log).split('\n');
  assert.equal(csv.length, 4);
  assert.match(csv[1], /^"A ""q""",rate,stronger,1\.5,2,1\.2,,0\.5,,1\.5,/);
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  assert.equal(D.saveLog(mem, log), true);
  assert.equal(D.loadLog(mem).length, 3);
  assert.equal(D.saveLog({ setItem() { throw new Error('quota'); } }, log), false);
  assert.equal(D.saveLog(null, log), false);
  assert.deepEqual(D.loadLog({ getItem() { return '{bad'; } }), []);
  assert.deepEqual(D.loadLog({ getItem() { return JSON.stringify([{ dir: 'nope', surprise: 1 }]); } }), []);
});

test('lesson page carries the box, its TOC link and assets; config matches', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/economy/how-markets-react-to-data-surprises.html'), 'utf8');
  assert.match(html, /<a href="#dsBox">Try the numbers<\/a><a href="#practice">/);
  assert.match(html, /<\/section><form class="lesson-tool" id="dsBox"[\s\S]*<\/form><section id="practice">/);
  assert.match(html, /\/assets\/js\/data-surprise\.js\?v=[\w-]+" defer/);
  for (const id of ['dsName', 'dsUnit', 'dsHigher', 'dsConsensus', 'dsLow', 'dsHigh', 'dsPrior', 'dsPast', 'dsActual', 'dsRevised', 'dsStatus', 'dsResult', 'dsSurprise', 'dsRange', 'dsRev', 'dsChange', 'dsZ', 'dsNote', 'dsTimeline', 'dsAdd', 'dsUndo', 'dsCopy', 'dsClear', 'dsLogBody', 'dsLogWrap', 'dsLogSummary', 'dsSaveMsg']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const cfg = require('../content/lesson-tools.cjs');
  const entry = cfg['/learn/lessons/economy/how-markets-react-to-data-surprises.html'];
  assert.ok(entry && html.includes(entry.html) && html.includes(entry.head));
});


test('release numbers reject ambiguous spacing and repeated signs without changing valid formats', () => {
  for (const raw of ['1 250', '1\t2', '1\n2', '1 .5', '- 1', '+-1', '+−1', '++1', '1, 250', '1,5', '1%2', '2%%']) {
    assert.ok(Number.isNaN(D.parseNumber(raw)), raw);
    assert.ok(Number.isNaN(D.parseOptional(raw)), raw);
  }
  for (const [raw, value] of [[' +1,250.50 % ', 1250.5], ['−0.3', -0.3], ['+.5', 0.5], ['-1,000', -1000], ['2.0%', 2], ['0', 0]]) {
    assert.equal(D.parseNumber(raw), value, raw);
  }
  assert.equal(D.decimalsOf('1.250 %'), 3);
  assert.equal(D.parseOptional('   '), null);
  assert.deepEqual(D.parseList('+1; −2 .5'), [1, -2, 0.5]);
  for (const token of ['+-2', '+−2', '++2', '--2']) {
    const past = D.parseList('1, ' + token + ', 3');
    assert.ok(Number.isNaN(past[1]), token);
    assert.match(D.validate({ ...base, past }), /plain numbers/);
  }
  assert.match(D.validate({ ...base, actual: D.parseNumber('1 250') }), /actual published number/);
});

test('saved release log recovers from invalid precision without rewriting storage', () => {
  const entries = [
    { dir: 'stronger', surprise: 0.125, dp: 999, note: 'Keep this release' },
    { dir: 'weaker', surprise: -0.5, dp: -1 },
    { dir: 'inline', surprise: 0, dp: 'bad' },
    { dir: 'stronger', surprise: 0.25, dp: 2 },
    { dir: 'inline', surprise: 0 },
  ];
  const raw = JSON.stringify(entries);
  const rows = D.loadLog({ getItem: () => raw, setItem: () => assert.fail('load must not write storage') });
  assert.deepEqual(rows, entries.map((e, i) => i < 3 ? { ...e, dp: 4 } : e));
  for (const e of rows) {
    const d = e.dp || 0;
    assert.doesNotThrow(() => Math.abs(e.surprise).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }));
  }
});

test('saved release log accepts only known reading directions', () => {
  const entries = ['constructor', '__proto__', 'toString', ['stronger'], 'stronger', 'weaker', 'inline'].map(dir => ({ dir, surprise: 1 }));
  const rows = D.loadLog({ getItem: () => JSON.stringify(entries) });
  assert.deepEqual(rows.map(e => e.dir), ['stronger', 'weaker', 'inline']);
  assert.deepEqual(D.summarise(rows).counts, { stronger: 1, weaker: 1, inline: 1 });
});
