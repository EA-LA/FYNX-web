// site-qa run 155: Top-Down Multi-Timeframe lesson box (assets/js/mtf-plan.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const M = require('../assets/js/mtf-plan.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('plan fits: hand-checked EURUSD long', () => {
  const r = M.analyse(M.PRESETS.fits);
  assert.equal(r.error, undefined);
  // 1.0850 - 1.0830 = 20 pips; 1.0890 - 1.0850 = 40 pips; 2R
  assert.equal(r.risk, 20); assert.equal(r.reward, 40); assert.equal(r.rr, 2);
  near(r.rows[2].stopX, 20 / 6); near(r.rows[0].targetX, 40 / 70);
  assert.equal(r.pos, 50); // (1.0850 - 1.0780) / (1.0920 - 1.0780)
  assert.equal(r.room, 70); assert.equal(r.roomR, 3.5);
  assert.equal(r.pastEdge, false); assert.equal(r.stopTight, false); assert.equal(r.targetFar, false);
  assert.equal(r.align, 'with'); assert.equal(r.issues, 0);
  assert.match(M.explain(r), /one observation, not two confirmations/);
  assert.equal(M.pipText(r.risk), '20 pips');
});

test('stop too tight: USDJPY short with 0.01 pips', () => {
  const r = M.analyse(M.PRESETS.tight);
  assert.equal(r.risk, 8); assert.equal(r.reward, 40); assert.equal(r.rr, 5);
  near(r.rows[2].stopX, 8 / 9);
  assert.equal(r.stopTight, true); assert.equal(r.issues, 1);
  assert.equal(r.room, 120); // 151.40 - 150.20
  assert.match(M.reading(r, r.rows[2]), /under your 1\.00× floor/);
  assert.match(M.explain(r), /do not tighten it/);
});

test('daily level in the way and against the daily bias', () => {
  const r = M.analyse(M.PRESETS.edge);
  assert.equal(r.risk, 25); assert.equal(r.reward, 90); assert.equal(r.rr, 3.6);
  assert.equal(r.room, 40); assert.equal(r.roomR, 1.6); assert.equal(r.pastEdge, true);
  assert.equal(r.targetFar, true); // 90 / 85 > 1
  assert.equal(r.align, 'against'); assert.equal(r.issues, 2);
  assert.match(M.rangeText(r), /40 pips away \(1\.60R\)/);
  assert.match(M.explain(r), /1\.60R, not 3\.60R/);
});

test('validation and edge cases', () => {
  const base = { ...M.PRESETS.fits };
  assert.match(M.analyse({ ...base, stop: '1.0860' }).error, /stop must be below/);
  assert.match(M.analyse({ ...base, side: 'short' }).error, /stop must be above/);
  assert.match(M.analyse({ ...base, high: '1.0700' }).error, /high must be above/);
  assert.match(M.analyse({ ...base, atrM15: '0' }).error, /M15 ATR/);
  assert.match(M.analyse({ ...base, entry: 'abc' }).error, /Entry/);
  assert.match(M.analyse({ ...base, maxTarget: '0' }).error, /Largest target/);
  // entry above the daily range for a long: no edge ahead
  const b = M.analyse({ ...base, entry: '1.0930', stop: '1.0910', target: '1.0970' });
  assert.equal(b.beyond, true); assert.equal(b.room, null); assert.equal(b.pastEdge, false);
  assert.match(M.rangeText(b), /already past the daily range high/);
  // floor of 0 switches the tight-stop check off; blank thresholds default to 1
  assert.equal(M.analyse({ ...M.PRESETS.tight, minStop: '0' }).stopTight, false);
  assert.equal(M.analyse({ ...M.PRESETS.tight, minStop: '', maxTarget: '' }).stopTight, true);
  // range bias and a target exactly at the edge is not past it
  const e = M.analyse({ ...base, bias: 'range', target: '1.0920' });
  assert.equal(e.align, 'range'); assert.equal(e.pastEdge, false);
  assert.equal(M.parseNumber('1,234.5'), 1234.5);
});

test('random plans match an independent calculation', () => {
  let seed = 155;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let i = 0; i < 300; i++) {
    const jpy = rnd() < 0.3;
    const pip = jpy ? 0.01 : 0.0001;
    const dp = jpy ? 2 : 4;
    const entry = jpy ? 140 + rnd() * 20 : 1 + rnd() * 0.5;
    const side = rnd() < 0.5 ? 'long' : 'short';
    const s = side === 'long' ? 1 : -1;
    const riskP = 3 + Math.floor(rnd() * 60), rewP = 3 + Math.floor(rnd() * 200);
    const lowP = Math.floor(rnd() * 150), highP = Math.floor(rnd() * 150) + 1;
    const fx = (v) => v.toFixed(dp);
    const e = Number(fx(entry));
    const inp = { side, pip: jpy ? '0.01' : '0.0001', bias: ['up', 'down', 'range'][Math.floor(rnd() * 3)],
      entry: fx(e), stop: fx(e - s * riskP * pip), target: fx(e + s * rewP * pip),
      high: fx(e + highP * pip), low: fx(e - lowP * pip),
      atrD1: String(20 + Math.floor(rnd() * 120)), atrH1: String(5 + Math.floor(rnd() * 30)), atrM15: String(2 + Math.floor(rnd() * 15)), minStop: '1', maxTarget: '1' };
    const r = M.analyse(inp);
    assert.equal(r.error, undefined, JSON.stringify(inp));
    near(r.risk, riskP, 1e-6); near(r.reward, rewP, 1e-6);
    near(r.rr, rewP / riskP, 1e-6);
    near(r.rows[2].stopX, riskP / Number(inp.atrM15), 1e-6);
    near(r.rows[0].targetX, rewP / Number(inp.atrD1), 1e-6);
    near(r.pos, lowP / (lowP + highP) * 100, 1e-6);
    const roomP = side === 'long' ? highP : lowP;
    if (roomP === 0) { assert.equal(r.beyond, true); continue; }
    near(r.room, roomP, 1e-6);
    assert.equal(r.pastEdge, rewP > roomP);
    assert.equal(r.stopTight, riskP < Number(inp.atrM15));
    assert.equal(r.targetFar, rewP > Number(inp.atrD1));
    assert.equal(r.align, inp.bias === 'range' ? 'range' : (inp.bias === 'up') === (side === 'long') ? 'with' : 'against');
    assert.ok(M.explain(r).length > 40);
  }
});

test('lesson page contains the generator html and head for this box', () => {
  const tool = require('../content/lesson-tools.cjs')['/learn/lessons/forex/top-down-multi-timeframe-setup.html'];
  const page = fs.readFileSync(path.join(__dirname, '../learn/lessons/forex/top-down-multi-timeframe-setup.html'), 'utf8');
  assert.ok(page.includes(tool.html)); assert.ok(page.includes(tool.head));
  assert.ok(page.includes('<a href="#mtBox">Try it</a>'));
  const src = fs.readFileSync(path.join(__dirname, '../assets/js/mtf-plan.js'), 'utf8');
  assert.ok(!/location\.(search|hash)\s*=|history\.(replace|push)State/.test(src));
});

test('range labels distinguish targets inside, at, and outside the daily range', () => {
  const base = { ...M.PRESETS.fits, atrD1: '500' };
  const cases = [
    [{ entry: '1.0930', stop: '1.0910', target: '1.0970' }, 'above'],
    [{ entry: '1.0740', stop: '1.0720', target: '1.0760' }, 'below'],
    [{ side: 'short', entry: '1.0770', stop: '1.0790', target: '1.0730' }, 'below'],
    [{ side: 'short', entry: '1.0960', stop: '1.0980', target: '1.0940' }, 'above'],
    [{ target: '1.0920' }, 'at the daily range high'],
    [{ side: 'short', stop: '1.0870', target: '1.0780' }, 'at the daily range low'],
    [{ target: '1.0890' }, 'inside'],
  ];
  for (const [input, location] of cases) {
    const r = M.analyse({ ...base, ...input });
    assert.equal(r.error, undefined);
    assert.equal(r.issues, 0);
    const label = location.startsWith('at ') ? 'target ' + location : 'target ' + location + ' the daily range';
    assert.equal(M.targetRangeText(r), label);
    assert.ok(M.explain(r).includes(label));
    assert.ok(M.explain(r).includes('selected ATR limits'));
    if (location.startsWith('at ')) assert.match(M.rangeText(r), /, at the target\.$/);
  }
  const boundary = M.analyse({ ...base, entry: '1.0920', stop: '1.0900', target: '1.0960' });
  assert.match(M.rangeText(boundary), /Entry is at the daily range high/);
  assert.equal(M.targetRangeText(boundary), 'target above the daily range');
});
