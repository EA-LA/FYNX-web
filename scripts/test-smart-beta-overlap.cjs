// Smart-Beta Fund Comparison lesson box (site-qa run 149). Expected values worked by
// hand from the made-up preset lists, and on random lists against an independent
// integer (basis-point) calculation: overlap = sum min(a, b) over shared names,
// effective names = 10000 / sum(w^2), your mix = s x a + (1 - s) x b.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const B = require('../assets/js/smart-beta-overlap.js');

const close = (a, b, tol = 1e-7) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const run = (p, split) => B.analyse({ labelA: p.labelA, labelB: p.labelB, a: B.parseHoldings(p.a.join('\n')), b: B.parseHoldings(p.b.join('\n')), split: split == null ? Number(p.split) : split });

test('two quality funds (hand-worked)', () => {
  const r = run(B.PRESETS.quality);
  // Shared: A min(9,7)=7, B min(8,3)=3, C 6, E 6, G min(5,4)=4, H min(4,5)=4 -> 30
  close(r.overlap, 30);
  assert.equal(r.shared.length, 6);
  close(r.A.total, 57); close(r.B.total, 51);
  close(r.A.top5, 36); close(r.B.top5, 30); // 9+8+7+6+6, 7+6+6+6+5
  close(r.A.effective, 10000 / 357); // 81+64+49+36+36+25+25+16+16+9
  close(r.B.effective, 10000 / 273); // 49+36+36+36+25+25+25+16+16+9
  assert.ok(r.A.effectiveIsCap && r.B.effectiveIsCap);
  assert.equal(r.mix.top.name, 'Company A'); close(r.mix.top.weight, 8);
  const tech = r.sectors.find((s) => s.name === 'Technology');
  close(tech.a, 23); close(tech.b, 10); close(tech.mix, 16.5); close(tech.gap, -13);
  const rest = r.sectors[r.sectors.length - 1];
  assert.equal(rest.name, 'Not listed'); close(rest.a, 43); close(rest.b, 49); close(rest.mix, 46);
  // sectors plus unlisted add up to 100% for each fund and the mix
  for (const f of ['a', 'b', 'mix']) close(r.sectors.reduce((t, s) => t + s[f], 0), 100, 1e-6);
  assert.equal(r.biggestGap.name, 'Technology');
  const note = B.explain(r);
  assert.match(note, /6 companies appear in both lists/);
  assert.match(note, /30\.0% of each fund/);
  assert.match(note, /Technology: Quality \(profit\) holds 13\.0 percentage points more/);
  assert.match(note, /Company A at 8\.0% of your money, because both funds own it/);
});

test('value vs low volatility and near copies', () => {
  const v = run(B.PRESETS.value);
  close(v.overlap, 10); // P min(9,4)=4, S min(7,3)=3, Y min(3,6)=3
  close(v.mix.top.weight, 0.6 * 9 + 0.4 * 4);
  assert.equal(v.topSectorA.name, 'Financials'); close(v.topSectorA.a, 36);
  assert.match(B.explain(v), /Value puts 36\.0% in Financials/);
  const c = run(B.PRESETS.copies);
  close(c.overlap, 53);
  assert.match(B.explain(c), /more than half/);
  // Split 100% in A: the mix is fund A.
  const all = run(B.PRESETS.copies, 100);
  close(all.mix.top.weight, 12); close(all.mix.effective, all.A.effective);
  const none = run(B.PRESETS.copies, 0);
  close(none.mix.effective, none.B.effective);
});

test('matches an independent basis-point calculation on random lists', () => {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const sectors = ['Tech', 'Health', 'Energy', 'Banks', ''];
  for (let n = 0; n < 300; n++) {
    const make = () => {
      const k = 1 + Math.floor(rnd() * 15), rows = [];
      let left = 10000;
      for (let i = 0; i < k && left > 0; i++) {
        const bp = Math.min(left, 1 + Math.floor(rnd() * 1500));
        left -= bp;
        rows.push({ name: `Co ${Math.floor(rnd() * 20)}`, bp, sector: sectors[Math.floor(rnd() * sectors.length)] });
      }
      return rows;
    };
    const a = make(), b = make();
    const splitPct = Math.floor(rnd() * 101);
    const lines = (rows) => rows.map((r) => `${r.name}, ${(r.bp / 100).toFixed(2)}${r.sector ? ', ' + r.sector : ''}`).join('\n');
    const r = B.analyse({ a: B.parseHoldings(lines(a)), b: B.parseHoldings(lines(b)), split: splitPct });
    assert.equal(r.error, undefined);
    // independent: merge by name in basis points
    const merge = (rows) => rows.reduce((m, x) => m.set(x.name, (m.get(x.name) || 0) + x.bp), new Map());
    const ma = merge(a), mb = merge(b);
    let ov = 0;
    for (const [k, w] of ma) if (mb.has(k)) ov += Math.min(w, mb.get(k));
    close(r.overlap, ov / 100, 1e-8);
    const sq = (m) => [...m.values()].reduce((t, w) => t + w * w, 0);
    close(r.A.effective, 1e8 / sq(ma), 1e-6);
    const names = new Set([...ma.keys(), ...mb.keys()]);
    let mixSq = 0, mixTop = 0;
    for (const k of names) {
      const c = (splitPct * (ma.get(k) || 0) + (100 - splitPct) * (mb.get(k) || 0)) / 100; // bp
      mixSq += c * c; mixTop = Math.max(mixTop, c);
    }
    close(r.mix.top.weight, mixTop / 100, 1e-8);
    close(r.mix.effective, 1e8 / mixSq, 1e-6);
    for (const f of ['a', 'b', 'mix']) close(r.sectors.reduce((t, s) => t + s[f], 0), 100, 1e-6);
  }
});

test('parsing and validation', () => {
  const p = B.parseHoldings('Company A, 6.5%, Technology\n\n  company  a ; 1\nApple Inc. 4.2%\nB\t3\tBanks, regional');
  assert.equal(p.bad, null);
  assert.deepEqual(p.rows.map((r) => [r.name, r.weight, r.sector]), [['Company A', 6.5, 'Technology'], ['company  a', 1, ''], ['Apple Inc.', 4.2, ''], ['B', 3, 'Banks, regional']]);
  assert.equal(B.keyOf('Company-A.'), B.keyOf('company a'));
  const s = B.summarise(p.rows);
  assert.equal(s.dupes, 1); close(s.holdings[0].weight, 7.5);
  assert.equal(B.parseHoldings('Company A\nCompany B, 2').bad.line, 1);
  assert.equal(B.parseHoldings('x, abc, Tech').bad.line, 1);
  assert.match(B.validateFund('Fund A', { rows: [], bad: null }), /at least one holding/);
  assert.match(B.validateFund('Fund A', B.parseHoldings('X, 60\nY, 41')), /add up to 101\.0%/);
  assert.equal(B.validateFund('Fund A', B.parseHoldings('X, 60\nY, 40.4')), '');
  assert.match(B.validateFund('Fund B', B.parseHoldings('X, 0')), /Fund B, line 1: the weight of X/);
  assert.match(B.validateFund('Fund B', B.parseHoldings('X, -2')), /above 0%/);
  const ok = B.parseHoldings('X, 10');
  assert.match(B.analyse({ a: ok, b: ok, split: 120 }).error, /between 0% and 100%/);
  assert.match(B.analyse({ a: ok, b: ok, split: NaN }).error, /share of your money/);
  const full = B.analyse({ a: B.parseHoldings('X, 50\nY, 50'), b: B.parseHoldings('X, 50\nZ, 50'), split: 50 });
  assert.equal(full.anyUnlisted, false); assert.equal(full.A.effectiveIsCap, false);
  close(full.overlap, 50); close(full.A.effective, 2); close(full.mix.effective, 10000 / (50 * 50 + 25 * 25 * 2));
  assert.ok(!full.sectors.some((x) => x.name === 'Not listed'));
  assert.equal(B.explain(B.analyse({ a: B.parseHoldings('X, 10'), b: B.parseHoldings('Y, 10'), split: 50 })).startsWith('Fund A and Fund B share none'), true);
});

test('lesson page and generator config carry the same box; no URL writes', () => {
  const route = '/learn/lessons/funds/smart-beta-fund-comparison.html';
  const cfg = require('../content/lesson-tools.cjs')[route];
  const page = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.ok(page.includes(cfg.html), 'lesson page box matches content/lesson-tools.cjs');
  assert.ok(page.includes(cfg.head));
  assert.ok(page.includes('<a href="#sbBox">Try it</a>'));
  const src = readFileSync(join(__dirname, '..', 'assets/js/smart-beta-overlap.js'), 'utf8');
  assert.ok(!/history\.(replace|push)State|location\.(search|hash)\s*=|innerHTML/.test(src));
  for (const id of ['sbLabelA', 'sbLabelB', 'sbHoldA', 'sbHoldB', 'sbSplit', 'sbStatus', 'sbResult', 'sbShared', 'sbSectors', 'sbNote', 'sbOverlap', 'sbConcA', 'sbConcB', 'sbMix']) assert.ok(cfg.html.includes(`id="${id}"`), id);
  // default textarea contents are the quality preset
  for (const line of B.PRESETS.quality.a) assert.ok(cfg.html.includes(line), line);
});
