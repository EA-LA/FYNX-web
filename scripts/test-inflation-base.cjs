// Trading Around Inflation Data lesson box (site-qa run 148). Expected values worked
// independently with 40-digit decimal arithmetic: annual = (prod(1 + m/100) - 1) x 100;
// next annual drops the oldest month and adds the tested one.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const B = require('../assets/js/inflation-base.js');

const close = (a, b, tol = 5e-7) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const falls = [0.6, 0.5, 0.5, 0.4, 0.3, 0.3, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2];

test('annual rate falls while prices still rise (base effect)', () => {
  const r = B.analyse({ months: falls, next: 0.2, target: null });
  close(r.annual, 3.865666);
  close(r.nextAnnual, 3.452682);
  close(r.threeMonth, 2.426577);
  close(r.latestAnnualised, 2.426577);
  assert.equal(r.dropping, 0.6);
  assert.ok(r.change < 0);
  // Testing the month dropping out leaves the annual rate unchanged.
  const same = r.rows.find((x) => x.tags.includes('same'));
  close(same.x, 0.6); close(same.annual, r.annual); close(same.change, 0, 1e-9);
  const flat = r.rows.find((x) => x.tags.includes('flat'));
  assert.equal(flat.x, 0);
  assert.ok(r.rows.find((x) => x.tags.includes('test')).x === 0.2);
  for (let k = 1; k < r.rows.length; k++) assert.ok(r.rows[k].x > r.rows[k - 1].x && r.rows[k].annual > r.rows[k - 1].annual);
});

test('steady months, low base and target presets', () => {
  const s = B.analyse({ months: Array(12).fill(0.2), next: 0.2, target: 2 });
  close(s.annual, 2.426577); close(s.nextAnnual, 2.426577); close(s.needed, -0.217304);
  close(s.rows.find((x) => x.tags.includes('target')).annual, 2);
  // test and "same as dropping out" collapse into one row
  const t = s.rows.find((x) => x.tags.includes('test'));
  assert.deepEqual(t.tags.sort(), ['same', 'test']);
  const low = B.analyse({ months: [-0.1, 0, 0.1, 0.2, 0.2, 0.2, 0.2, 0.3, 0.3, 0.3, 0.3, 0.3], next: 0.3, target: null });
  close(low.annual, 2.323436); close(low.nextAnnual, 2.733140); close(low.threeMonth, 3.659998);
  assert.equal(low.needed, null);
  const up = B.analyse({ months: [0.1, 0.1, 0.1, 0.1, 0.2, 0.2, 0.1, 0.1, 0.2, 0.4, 0.4, 0.5], next: 0.4, target: 3 });
  close(up.annual, 2.527677); close(up.nextAnnual, 2.834953); close(up.threeMonth, 5.325602); close(up.needed, 0.561139);
});

test('matches an index-level calculation on random months', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 300; n++) {
    const months = Array.from({ length: 12 }, () => Math.round((rnd() * 2.4 - 0.8) * 10) / 10);
    const next = Math.round((rnd() * 2 - 0.5) * 10) / 10;
    const levels = [100];
    for (const m of [...months, next]) levels.push(levels[levels.length - 1] * (1 + m / 100));
    const r = B.analyse({ months, next, target: null });
    close(r.annual, (levels[12] / levels[0] - 1) * 100, 1e-8);
    close(r.nextAnnual, (levels[13] / levels[1] - 1) * 100, 1e-8);
    assert.equal(Math.sign(Math.round(r.change * 1e8)), Math.sign(Math.round((next - months[0]) * 1e8)));
  }
});

test('parsing and validation', () => {
  assert.deepEqual(B.parseList('0.3, -0.1; +.2\n0.4%  −0.2').values, [0.3, -0.1, 0.2, 0.4, -0.2]);
  assert.equal(B.parseList('0.3 abc').bad, 'abc');
  assert.match(B.validate({ months: [0.1, 0.2], bad: null, next: 0.2, target: null }), /exactly 12.*you entered 2/);
  assert.match(B.validate({ months: [], bad: '0,3x', next: 0.2, target: null }), /not a number/);
  assert.match(B.validate({ months: [...falls.slice(0, 11), 12], bad: null, next: 0.2, target: null }), /Month 12/);
  assert.match(B.validate({ months: falls, bad: null, next: NaN, target: null }), /next month/);
  assert.match(B.validate({ months: falls, bad: null, next: 0.2, target: NaN }), /annual rate to compare/);
  assert.equal(B.validate({ months: falls, bad: null, next: 0.2, target: null }), '');
  assert.equal(B.parseNumber('−0.4'), -0.4);
  assert.equal(B.parseOptional('  '), null);
  assert.equal(B.pct(-0.0001), '0.00%');
  assert.equal(B.pct(-1.234), '−1.23%');
});

test('lesson page and generator config carry the same box; no URL writes', () => {
  const route = '/learn/lessons/bonds/trading-around-inflation-data.html';
  const cfg = require('../content/lesson-tools.cjs')[route];
  const page = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.ok(page.includes(cfg.html), 'lesson page box matches content/lesson-tools.cjs');
  assert.ok(page.includes(cfg.head));
  assert.ok(page.includes('<a href="#ibBox">Try the numbers</a>'));
  const src = readFileSync(join(__dirname, '..', 'assets/js/inflation-base.js'), 'utf8');
  assert.ok(!/history\.(replace|push)State|location\.(search|hash)\s*=/.test(src));
  for (const id of ['ibMonths', 'ibNext', 'ibTarget', 'ibStatus', 'ibResult', 'ibBody', 'ibNote', 'ibCount', 'ibAnnual', 'ibPace', 'ibNextAnnual']) assert.ok(cfg.html.includes(`id="${id}"`), id);
});
