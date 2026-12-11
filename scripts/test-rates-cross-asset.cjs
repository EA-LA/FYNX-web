// Rates Cross-Asset Impact lesson box (site-qa run 150). Expected values worked by hand:
// inflation compensation = nominal - real (bp); driver from real / nominal; reaction per
// 10 bp = asset % / nominal bp x 10.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const R = require('../assets/js/rates-cross-asset.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const ep = (nominal, real, window = '1m', stocks = null, currency = null, gold = null) => ({ nominal, real, window, stocks, currency, gold });

test('lesson worked example: same +25 bp, different drivers', () => {
  const r = R.analyse({ a: ep(25, 20, '1m', 1.2, 0.8, -1.5), b: ep(25, 3, '1m', -1.8, -0.3, 1.0) });
  assert.equal(r.a.breakeven, 5); assert.equal(r.b.breakeven, 22);
  assert.equal(r.a.driver, 'real'); assert.equal(r.b.driver, 'inflation');
  close(r.a.realShare, 0.8); close(r.b.realShare, 0.12);
  close(r.a.reactions[0].per10, 0.48); close(r.b.reactions[0].per10, -0.72);
  close(r.a.reactions[2].per10, -0.6); close(r.b.reactions[1].per10, -0.12);
  assert.ok(r.sameWindow && r.similarMove && r.differentDriver);
  assert.deepEqual(r.opposite, ['stocks', 'currency', 'gold']);
  const text = R.explain(r);
  assert.match(text, /similar in size, but the reasons differ/);
  assert.match(text, /moved the stock index, the home currency and gold in opposite directions/);
  assert.doesNotMatch(text, /windows differ/);
});

test('driver thresholds, falling yields, offsetting and flat moves', () => {
  assert.equal(R.driver(30, 20), 'real'); // exactly two-thirds
  assert.equal(R.driver(30, 10), 'inflation'); // exactly one-third
  assert.equal(R.driver(30, 15), 'both');
  assert.equal(R.driver(-20, -22), 'real'); // breakeven +2 partly offsets
  assert.equal(R.driver(20, -5), 'inflation'); // real fell, breakeven +25
  assert.equal(R.driver(2, 15), 'offsetting'); // breakeven -13
  assert.equal(R.driver(2, 5), 'flat');
  assert.equal(R.driver(-2.9, 0), 'flat');
  const r = R.analyse({ a: ep(2, 15, '1w', -0.9), b: ep(-20, -22, '1w', 1.6) });
  assert.equal(r.a.reactions[0].per10, null); // under 5 bp: not scaled
  close(r.b.reactions[0].per10, -0.8);
  assert.equal(r.a.realShare, null);
  assert.match(R.explain(r), /opposite directions: an unchanged yield/);
  assert.match(R.explain(r), /under 5 bp/);
});

test('presets: windows differ; random cases add up', () => {
  const p = R.PRESETS.windows;
  const r = R.analyse({ a: ep(+p[0], +p[1], p[2]), b: ep(+p[6], +p[7], p[8]) });
  assert.equal(r.sameWindow, false);
  assert.match(R.explain(r), /windows differ \(one day vs three months\)/);
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 300; n++) {
    const nom = Math.round((rnd() * 200 - 100) * 10) / 10, real = Math.round((rnd() * 200 - 100) * 10) / 10, s = Math.round((rnd() * 10 - 5) * 10) / 10;
    const e = R.episode(ep(nom, real, '1d', s));
    close(e.real + e.breakeven, nom, 1e-8);
    if (Math.abs(nom) >= 5) close(e.reactions[0].per10, (s * 10) / nom, 1e-8); else assert.equal(e.reactions[0].per10, null);
    const share = real / nom;
    const want = Math.abs(nom) < 3 ? (Math.abs(real) >= 10 && Math.abs(nom - real) >= 10 && Math.sign(real) !== Math.sign(nom - real) ? 'offsetting' : 'flat') : share >= 2 / 3 ? 'real' : share <= 1 / 3 ? 'inflation' : 'both';
    assert.equal(e.driver, want, `${nom}/${real}`);
  }
});

test('parsing, validation and formatting', () => {
  assert.equal(R.parseNumber('−12.5'), -12.5);
  assert.equal(R.parseNumber('+25bp'), 25);
  assert.equal(R.parseNumber('1.2%'), 1.2);
  assert.ok(Number.isNaN(R.parseNumber('1,2')));
  assert.equal(R.parseOptional(' '), null);
  assert.match(R.analyse({ a: ep(NaN, 1), b: ep(1, 1) }).error, /Episode A: enter the change in the nominal yield/);
  assert.match(R.analyse({ a: ep(1, 1), b: ep(1, 600) }).error, /Episode B: enter the change in the real/);
  assert.match(R.analyse({ a: ep(1, 1, 'x'), b: ep(1, 1) }).error, /observation window/);
  assert.match(R.analyse({ a: ep(1, 1, '1d', 80), b: ep(1, 1) }).error, /stock index change/);
  assert.equal(R.bp(-12.5), '−12.5 bp'); assert.equal(R.bp(25), '+25 bp'); assert.equal(R.bp(0.01), '0 bp');
  assert.equal(R.pct(-0.04), '0.0%'); assert.equal(R.pct(-1.25, 2), '−1.25%');
});

test('lesson page and generator config carry the same box; no URL writes', () => {
  const route = '/learn/lessons/bonds/rates-cross-asset-impact.html';
  const cfg = require('../content/lesson-tools.cjs')[route];
  const page = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.ok(page.includes(cfg.html), 'lesson page box matches content/lesson-tools.cjs');
  assert.ok(page.includes(cfg.head));
  assert.ok(page.includes('<a href="#rxBox">Try the numbers</a>'));
  const src = readFileSync(join(__dirname, '..', 'assets/js/rates-cross-asset.js'), 'utf8');
  assert.ok(!/history\.(replace|push)State|location\.(search|hash)\s*=/.test(src));
  for (const id of [...R.FIELDS, 'rxStatus', 'rxResult', 'rxBody', 'rxNote', 'rxDriverA', 'rxDriverB', 'rxDriverSubA', 'rxDriverSubB']) assert.ok(cfg.html.includes(`id="${id}"`), id);
  for (const key of Object.keys(R.PRESETS)) assert.ok(cfg.html.includes(`data-rx-preset="${key}"`), key);
});

test('opposite-sign parts are described as such', () => {
  const r = R.analyse({ a: ep(-12, 20), b: ep(-20, -22) });
  assert.equal(r.a.driver, 'inflation');
  const t = R.explain(r);
  assert.match(t, /Episode A the nominal yield fell 12 bp even though real yields went the other way \(\+20 bp\): inflation compensation did all of it and more \(−32 bp\)/);
  assert.match(t, /Episode B the nominal yield fell 20 bp: real yields moved even more \(−22 bp\) while inflation compensation went the other way \(\+2 bp\)/);
  assert.doesNotMatch(t, /moved only/);
});
