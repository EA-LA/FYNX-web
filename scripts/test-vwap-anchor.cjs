// Institutional Footprints lesson VWAP box (site-qa run 151). Expected values worked by hand:
// VWAP = sum(price x volume) / sum(volume) from the anchor row; simple average ignores volume.
const test = require('node:test');
const assert = require('node:assert/strict');
const V = require('../assets/js/vwap-anchor.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);

test('lesson worked example: 10 @ 100 and 30 @ 102 give VWAP 101.50, simple average 101', () => {
  const r = V.analyse({ text: '100 10\n102 30', anchorA: 1, anchorB: 2, step: '' });
  close(r.a.vwap, 101.5); close(r.b.vwap, 102); close(r.simple, 101);
  assert.equal(r.a.volume, 40); assert.equal(r.dp, 2);
  assert.deepEqual(r.a.running, [100, 101.5]); assert.deepEqual(r.b.running, [null, 102]);
  assert.equal(r.big.row, 2); close(r.big.share, 0.75);
  const text = V.explain(r);
  assert.match(text, /moves VWAP from 101\.50 to 102\.00 \(\+0\.50, \+0\.49%\)/);
  assert.match(text, /simple average of the prices from anchor A is 101\.00/);
});

test('event preset: anchor at the event, last price between the two VWAPs', () => {
  const p = V.PRESETS.event;
  const r = V.analyse({ text: p.text, anchorA: p.a, anchorB: p.b, step: p.step });
  close(r.a.vwap, 1707830 / 34200, 1e-9); close(r.b.vwap, 1143475 / 23000, 1e-9);
  close(r.simple, 50.1);
  assert.ok(r.a.diff < 0 && r.b.diff > 0);
  assert.match(V.explain(r), /below VWAP from anchor A but above VWAP from anchor B/);
  // 0.25 bands: 49.50-49.75 holds 49.70 (9000) + 49.55 (6000)
  assert.equal(r.profile.top.length, 1); close(r.profile.top[0].low, 49.5); assert.equal(r.profile.top[0].volume, 15000);
  close(r.profile.buckets.reduce((s, b) => s + b.volume, 0), 34200);
});

test('parsing: labels, thousands separators, tabs, comments and errors', () => {
  const p = V.parseRows('# header\n09:30\t$20.10\t3,000\nopen auction; 20.2; 1,250,000\n20.3, 15');
  assert.deepEqual(p.rows.map((x) => [x.label, x.price, x.volume]), [['09:30', 20.1, 3000], ['open auction', 20.2, 1250000], ['Row 3', 20.3, 15]]);
  assert.match(V.parseRows('100').error, /Line 1: enter a price and a volume/);
  assert.match(V.parseRows('x 0 10').error, /price .* above 0/);
  assert.match(V.parseRows('100 -5').error, /volume .* 0 or more/);
  assert.match(V.parseRows('').error, /at least one trade/);
  assert.match(V.parseRows(Array(61).fill('1 1').join('\n')).error, /at most 60/);
  assert.match(V.analyse({ text: '100 10\n101 0', anchorA: 1, anchorB: 2 }).error, /no volume from anchor B/);
  assert.match(V.analyse({ text: '100 10', anchorA: 1, anchorB: 3 }).error, /anchor B between row 1 and row 1/);
  assert.match(V.analyse({ text: '100 10', anchorA: 1, anchorB: 1, step: '-1' }).error, /price step/);
  assert.match(V.explain(V.analyse({ text: '100 10\n101 10', anchorA: 1, anchorB: 1 })), /Both anchors start at row 1/);
});

test('random tables match an independent VWAP', () => {
  let seed = 151;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 300; k++) {
    const n = 1 + Math.floor(rnd() * 30);
    const rows = Array.from({ length: n }, () => [Math.round((10 + rnd() * 90) * 100) / 100, Math.floor(rnd() * 5000)]);
    rows[n - 1][1] += 1;
    const a = 1 + Math.floor(rnd() * n), b = 1 + Math.floor(rnd() * n);
    const r = V.analyse({ text: rows.map((x) => x.join(' ')).join('\n'), anchorA: a, anchorB: b, step: '0.5' });
    for (const [anchor, got] of [[a, r.a.vwap], [b, r.b.vwap]]) {
      let pv = 0, v = 0;
      for (let i = anchor - 1; i < n; i++) { pv += rows[i][0] * rows[i][1]; v += rows[i][1]; }
      close(got, pv / v, 1e-8);
      const lo = Math.min(...rows.slice(anchor - 1).filter((x) => x[1] > 0).map((x) => x[0]));
      const hi = Math.max(...rows.slice(anchor - 1).filter((x) => x[1] > 0).map((x) => x[0]));
      assert.ok(got >= lo - 1e-9 && got <= hi + 1e-9);
    }
    close(r.profile.total, rows.reduce((s, x) => s + x[1], 0), 1e-6);
  }
});
