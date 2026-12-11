// Scenario Planning Before Releases lesson box (site-qa run 147). Expected values worked by hand:
// in line when |actual - consensus| <= band (edges in line); above/below outside it;
// with an underlying measure, agreeing readings give that row and any disagreement gives "mixed".
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const S = require('../assets/js/scenario-plan.js');

const base = { consensus: 3.0, band: 0.1, coreConsensus: 3.1, coreBand: 0.1, actual: 3.2, coreActual: 2.9, maxSpread: 3, spread: 2 };

test('lesson example: hot headline, cool core is mixed', () => {
  const r = S.analyse(base);
  assert.equal(r.headRead, 'above');
  assert.equal(r.coreRead, 'below');
  assert.equal(r.scenario, 'mixed');
  assert.equal(r.unclear, false);
  assert.equal(r.headGap, 0.2);
  assert.equal(r.coreGap, -0.2);
  assert.deepEqual(r.head, { lo: 2.9, hi: 3.1 });
  assert.deepEqual(r.core, { lo: 3, hi: 3.2 });
});

test('band edges count as in line (floating point safe)', () => {
  assert.equal(S.read(3.1, 3.0, 0.1), 'inline');
  assert.equal(S.read(2.9, 3.0, 0.1), 'inline');
  assert.equal(S.read(3.11, 3.0, 0.1), 'above');
  assert.equal(S.read(0.3, 0.1, 0.2), 'inline'); // 0.3 - 0.1 = 0.19999999999999998 in floats
  assert.equal(S.read(-0.4, -0.2, 0.1), 'below');
  assert.equal(S.read(5, 5, 0), 'inline');
  assert.equal(S.read(5.01, 5, 0), 'above');
});

test('combining headline and underlying', () => {
  assert.equal(S.combine('above', null), 'above');
  assert.equal(S.combine('above', 'above'), 'above');
  assert.equal(S.combine('inline', 'inline'), 'inline');
  assert.equal(S.combine('inline', 'below'), 'mixed');
  assert.equal(S.combine('below', 'above'), 'mixed');
});

test('jobs beat with a wide spread, headline only; before the release', () => {
  const j = S.analyse({ consensus: 150, band: 25, coreConsensus: null, coreBand: null, actual: 210, coreActual: null, maxSpread: 3, spread: 6 });
  assert.equal(j.scenario, 'above');
  assert.equal(j.coreRead, null);
  assert.equal(j.unclear, true);
  const wait = S.analyse({ ...base, actual: null, coreActual: null, spread: null });
  assert.equal(wait.released, false);
  assert.equal(wait.scenario, null);
  assert.equal(wait.unclear, null);
  const partial = S.analyse({ ...base, coreActual: null });
  assert.equal(partial.scenario, 'above'); // underlying not entered yet: headline reading only
  assert.equal(S.analyse({ ...base, spread: 3 }).unclear, false); // equal to the limit is not wider
});

test('validation', () => {
  assert.match(S.analyse({ ...base, consensus: NaN }).error, /headline consensus/);
  assert.match(S.analyse({ ...base, band: -1 }).error, /in line/);
  assert.match(S.analyse({ ...base, coreBand: null }).error, /both/);
  assert.match(S.analyse({ ...base, coreConsensus: null, coreBand: null }).error, /underlying consensus and band/);
  assert.match(S.analyse({ ...base, actual: NaN }).error, /published headline/);
  assert.match(S.analyse({ ...base, maxSpread: -1 }).error, /widest spread/);
  assert.equal(S.parseNumber('−0.2'), -0.2);
  assert.equal(S.parseNumber('3.2%'), 3.2);
  assert.equal(S.parseNumber('1,250'), 1250);
  assert.ok(Number.isNaN(S.parseNumber('3..2')));
  assert.equal(S.parseOptional('  '), null);
});

test('review flags empty rows and numbers on the odds', () => {
  const plans = {};
  for (const k of S.KEYS) plans[k] = { plan: 'No action', stop: '' };
  assert.deepEqual(S.review(plans), { missing: [], odds: [] });
  plans.unclear.plan = '';
  plans.above.plan = '70% chance yields rise';
  plans.below.stop = 'the probability changes';
  const r = S.review(plans);
  assert.deepEqual(r.missing, ['unclear']);
  assert.deepEqual(r.odds, ['above', 'below']);
  plans.above.plan = 'yields up 0.1% and hold';
  assert.deepEqual(S.review(plans).odds, ['below']);
});

test('condition text uses the thresholds and the direction words', () => {
  const r = S.analyse(base);
  assert.equal(S.conditionText('above', r, 'rate', 'strong'), 'headline above 3.1% and underlying above 3.2% (hotter or stronger)');
  assert.equal(S.conditionText('inline', r, 'rate', 'strong'), 'headline from 2.9% to 3.1% and underlying from 3% to 3.2%');
  const u = S.analyse({ consensus: 4.1, band: 0, coreConsensus: null, coreBand: null, actual: 4.3, coreActual: null, maxSpread: null, spread: null });
  assert.equal(S.conditionText('above', u, 'rate', 'weak'), 'headline above 4.1% (weaker)');
  assert.equal(S.conditionText('inline', u, 'rate', 'weak'), 'headline exactly 4.1%');
  assert.equal(S.conditionText('below', S.analyse({ ...base, consensus: -0.5, coreConsensus: null, coreBand: null, coreActual: null }), 'level', 'strong'), 'headline below −0.6 (cooler or weaker)');
});

test('300 random releases match an integer-unit calculation', () => {
  let seed = 147;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 300; n++) {
    // Work in hundredths as integers so the reference has no float error.
    const c = Math.round(rnd() * 1000) - 300, b = Math.round(rnd() * 30), a = c + Math.round(rnd() * 80) - 40;
    const cc = Math.round(rnd() * 1000) - 300, cb = Math.round(rnd() * 30), ca = cc + Math.round(rnd() * 80) - 40;
    const ref = (x, y, z) => (x - y > z ? 'above' : x - y < -z ? 'below' : 'inline');
    const rh = ref(a, c, b), rc = ref(ca, cc, cb);
    const r = S.analyse({ consensus: c / 100, band: b / 100, coreConsensus: cc / 100, coreBand: cb / 100, actual: a / 100, coreActual: ca / 100, maxSpread: null, spread: null });
    assert.equal(r.headRead, rh, `head ${a}/${c}/${b}`);
    assert.equal(r.coreRead, rc, `core ${ca}/${cc}/${cb}`);
    assert.equal(r.scenario, rh === rc ? rh : 'mixed');
  }
});

test('lesson page carries the generator box and loads the script', () => {
  const tools = require('../content/lesson-tools.cjs');
  const route = '/learn/lessons/economy/scenario-planning-before-releases.html';
  const tool = tools[route];
  assert.ok(tool && tool.html.includes('id="spBox"'));
  const page = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.ok(page.includes(tool.html), 'page has the same box html as content/lesson-tools.cjs');
  assert.ok(page.includes(tool.head), 'page loads the box css and script');
  assert.ok(page.includes('<a href="#spBox">Try it</a>'));
  assert.ok(!/replaceState|pushState|location\.(search|hash)\s*=/.test(readFileSync(join(__dirname, '..', 'assets/js/scenario-plan.js'), 'utf8')));
});
