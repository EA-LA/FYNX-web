/* OPTLAB: Black-76 pricing, implied-volatility inversion, put–call parity forwards and the four pricing models on a
 * synthetic option chain with a known smile and term structure. */
const fs = require('fs'), path = require('path');
global.window = {FynxTerminalPlugins: [], FynxMLCore: require('../assets/js/terminal/mllab-core.js')}; global.document = {head: {append() {}}};
const stub = () => ({style: {}, append() {}});
const T = {el: stub, btn: stub, svg: stub, $: () => null, panel: stub, setText() {}, store: {get: () => null, set() {}}, empty() {}, finite: v => typeof v === 'number' && Number.isFinite(v), report() {}, S: {}, PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: [['AI lab', []]], PAGE_NAMES: [], DESK_DEFS: {all: {}}, DESK_ORDER: [], TABBED: new Set(), premium() {}};
const pages = {}; for (const f of ['quantlab.js', 'quantlab-research.js', 'optlab.js']) eval(fs.readFileSync(path.join(__dirname, '..', 'assets/js/terminal', f), 'utf8'));
for (const f of window.FynxTerminalPlugins) f(T, {add: (n, l, r) => { pages[n] = r; }, setHead() {}, rerender() {}});
let fail = 0; const ok = (c, m) => { if (!c || process.env.VERBOSE) console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const O = T.OptLab;
ok(pages.optlab && pages.ivsurf && T.RENDER.optlab && T.PAGE_NAMES.includes('OPTLAB'), 'OPTLAB page, aliases and panel registered');
// Black-76: put–call parity and a textbook value (F = K = 100, σ = 20%, T = 1, no discounting: 7.9656)
const c = O.black(100, 100, 1, 0.2, 1, true), p = O.black(100, 100, 1, 0.2, 1, false);
ok(Math.abs(c - 7.9656) < 1e-3 && Math.abs(c - p) < 1e-9, 'Black-76 at the money: ' + c.toFixed(4));
const D = Math.exp(-0.043 * 0.25), c2 = O.black(105, 100, 0.25, 0.3, D, true), p2 = O.black(105, 100, 0.25, 0.3, D, false);
ok(Math.abs((c2 - p2) - D * (105 - 100)) < 1e-9, 'put–call parity C − P = D(F − K)');
ok([0.08, 0.2, 0.55, 1.4].every(s => Math.abs(O.implied(O.black(100, 92, 0.1, s, D, false), 100, 92, 0.1, D, false) - s) < 1e-6), 'implied volatility inverts Black-76');
// synthetic chain: smile σ = atm(T) − 0.4k + 1.5k², spreads of ±2% of price (min 1 cent)
const spot = 500, r = 0.043, smileIV = (k, Tm) => 0.16 + 0.05 * Math.exp(-Tm * 20) - 0.4 * k + 1.5 * k * k;
const expiries = [3, 7, 10, 14, 21, 30, 45, 60].map((dte, j) => {
  const Tm = dte / 365, Dd = Math.exp(-r * Tm), F = spot * Math.exp((r - 0.013) * Tm), chain = [];
  for (let i = -10; i <= 10; i++) { const K = Math.round(spot * (1 + i * 0.01)), k = Math.log(K / F), s = smileIV(k, Tm), q = (call) => { const px = O.black(F, K, Tm, s, Dd, call), h = Math.max(0.01, px * 0.02); return {bid: +(px - h).toFixed(4), ask: +(px + h).toFixed(4), iv: s, delta: 0, volume: 10, oi: 100}; }; chain.push({strike: K, call: q(true), put: q(false)}); }
  return {date: `2026-12-${String(j + 1).padStart(2, '0')}`, dte, chain};
});
const a = O.analyse({symbol: 'TEST', price: spot, expiries});
ok(a.exps.length === 8 && Math.abs(a.exps[3].F - spot * Math.exp((0.043 - 0.013) * 14 / 365)) < 0.05, `forward from put–call parity: ${a.exps[3].F.toFixed(3)}`);
ok(a.quotes.every(q => q.call === (q.K >= q.F)) && a.train.length + a.test.length === a.quotes.length && a.test.length > 30, `${a.quotes.length} out-of-the-money quotes, ${a.test.length} held out`);
const S = a.sc;
ok(S.quad.inside > 0.9 && S.nn.inside > 0.6 && S.flat.inside < 0.3 && S.nn.ivRmse < S.term.ivRmse && S.term.ivRmse < S.flat.ivRmse, `in spread: flat ${(S.flat.inside * 100).toFixed(0)}%, term ${(S.term.inside * 100).toFixed(0)}%, quadratic ${(S.quad.inside * 100).toFixed(0)}%, neural net ${(S.nn.inside * 100).toFixed(0)}%`);
const evaluation = a.exps.map(e => [e.date, a.evaluation.get(e.date)]);
const flatDecemberCalls = a.evaluation.get('2026-12-03').sides.calls.scores.flat;
const call515 = flatDecemberCalls.misses.find(q => q.strike === 515);
ok(a.test.some(q => q.exp === '2026-12-03' && q.K === 515 && q.call) &&
  !!call515 && call515.below && Math.abs(call515.price - 1.2684378730317403) < 1e-8 &&
  Math.abs(call515.distance - 0.02286212696825962) < 1e-8,
  'inspector gives the evaluation price (below bid), not the all-data refit (inside)');
for (const [date, bucket] of evaluation.filter(([, b]) => b)) {
  for (const [side, row] of [['all', bucket], ...Object.entries(bucket.sides)]) {
    if (!row) continue;
    for (const {insideCount, outside, unavailable, misses} of Object.values(row.scores)) {
      ok(insideCount + outside + unavailable === row.n && misses.length === Math.min(outside, 5), 'complete evaluation counts and top-five cap');
      ok(misses.every((m, i) => (i === 0 || misses[i - 1].distance >= m.distance) &&
        (side === 'all' || m.call === (side === 'calls')) &&
        a.test.some(q => q.exp === date && q.K === m.strike && q.call === m.call)), 'sorted, held-out and scoped to selected expiry/side');
    }
  }
}
const exact = {F:100,K:100,Tm:1,D:1,call:true,mid:c,iv:0.2,bid:c,ask:c};
const nearExact = {...exact, bid:c + 0.5e-9, ask:c + 1};
const modelsAtBoundary = Object.fromEntries(Object.keys(S).map(k => [k, () => 0.2]));
ok(O.score(modelsAtBoundary, [exact, nearExact], true).flat.outside === 0,
  'equality and sub-epsilon rounding both remain inside');
const directionalSet = [exact, nearExact, ...Array(6).fill({...exact,bid:c+0.02,ask:c+0.04}),
  ...Array(4).fill({...exact,bid:c-0.04,ask:c-0.02}), {...exact,F:Infinity}];
const band = O.score(modelsAtBoundary,directionalSet,true).flat;
ok(band.insideCount === 2 && band.belowBid === 6 && band.aboveAsk === 4 && band.unavailable === 1
  && band.outside === 10 && band.misses.length === 5,
  'directional counts include the whole held-out sample, not just the five ranked misses');
// A narrow quote can rank first by widths even when its dollar miss is outside the top five.
const wide = Array(6).fill({...exact, bid:c+0.5, ask:c+2.5});
const narrow = {...exact, bid:c+0.2, ask:c+0.25};
const locked = {...exact, bid:c+0.6, ask:c+0.6};
const nearLocked = {...exact, bid:c+0.15, ask:c+0.15+0.5e-9};
const ranked = O.score(modelsAtBoundary,[...wide,narrow,locked,nearLocked,exact,{...exact,F:Infinity}],true).flat;
ok(ranked.outside === 9 && ranked.insideCount === 1 && ranked.unavailable === 1 &&
  ranked.misses[0].bid === locked.bid && !ranked.misses.some(q => q.bid === narrow.bid),
  'original dollar rank and counts are unchanged, including locked quotes');
ok(ranked.relativeCount === 7 && ranked.relativeMisses.length === 5 &&
  ranked.relativeMisses[0].bid === narrow.bid && Math.abs(ranked.relativeMisses[0].spreadWidths-4) < 1e-10 &&
  ranked.relativeMisses.slice(1).every(q => Math.abs(q.spreadWidths-0.25) < 1e-10),
  'width rank is chosen before the five-row cap and excludes unusable widths');
const lockedOnly = O.score(modelsAtBoundary,[locked],true).flat;
ok(lockedOnly.outside === 1 && lockedOnly.relativeCount === 0 && lockedOnly.relativeMisses.length === 0,
  'locked-only misses remain countable without a normalized rank');
ok(O.score(modelsAtBoundary,[exact],true).flat.relativeMisses.length === 0,
  'inside-spread evaluations never appear in a normalized miss list');
const summaryClose = (a, b) => Math.abs(a - b) < 1e-9;
ok(summaryClose(ranked.medianDollarMiss, 0.5) && summaryClose(ranked.medianWidthMiss, 0.25),
  'median size summarizes all usable misses without counting inside or unavailable quotes');
const manySmaller = Array(6).fill({...exact,bid:c+0.1,ask:c+0.2});
const fewLarger = Array(5).fill({...exact,bid:c+0.5,ask:c+0.6});
const whole = O.score(modelsAtBoundary,[...manySmaller,...fewLarger,exact],true).flat;
ok(whole.misses.length === 5 && whole.misses.every(q => summaryClose(q.distance,0.5)) &&
  summaryClose(whole.medianDollarMiss,0.1) && summaryClose(whole.medianWidthMiss,1),
  'median uses all 11 misses, including the six omitted by the largest-five table');
const even = O.score(modelsAtBoundary,[{...exact,bid:c+0.1,ask:c+0.2},{...exact,bid:c+0.5,ask:c+0.6}],true).flat;
ok(summaryClose(even.medianDollarMiss,0.3) && summaryClose(even.medianWidthMiss,3),
  'even-sample medians use the midpoint of the two middle observations');
ok(summaryClose(lockedOnly.medianDollarMiss,0.6) && lockedOnly.medianWidthMiss === null,
  'locked spread contributes dollars, but no width median');
const noMiss = O.score(modelsAtBoundary,[exact,{...exact,F:Infinity}],true).flat;
ok(noMiss.medianDollarMiss === null && noMiss.medianWidthMiss === null,
  'no usable misses leave both medians unavailable, never zero');
ok(!Object.hasOwn(O.score(modelsAtBoundary,[exact]).flat,'medianDollarMiss'),
  'ordinary training/evaluation does not compute the misses summary');
for (const [,bucket] of evaluation) {
 if(!bucket) continue;
 for(const model of Object.keys(S)){
  const all=bucket.scores[model], parts=Object.values(bucket.sides).filter(Boolean);
  ok(all.belowBid + all.aboveAsk === all.outside
   && all.belowBid === parts.reduce((n,p)=>n+p.scores[model].belowBid,0)
   && all.aboveAsk === parts.reduce((n,p)=>n+p.scores[model].aboveAsk,0),
   'directional counts reconcile across call and put filters');
 }
}
const onlyAbove = {...exact,bid:c-0.03,ask:c-0.01};
const biased = O.score(modelsAtBoundary,[...wide,narrow,locked,onlyAbove,exact,{...exact,F:Infinity}],true).flat;
ok(biased.misses.every(m => m.below) && biased.direction.above.outside === 1
  && biased.direction.above.misses.length === 1 && !biased.direction.above.misses[0].below,
  'direction ranks the full subset before capping: an above-ask miss omitted from the default five remains visible');
ok(biased.direction.below.outside === 8 && biased.direction.below.relativeCount === 7
  && biased.direction.below.relativeMisses[0].bid === narrow.bid && summaryClose(biased.direction.below.medianDollarMiss,0.5)
  && summaryClose(biased.direction.above.medianDollarMiss,0.01),
  'direction combines with width ranks and computes medians from its own full sample');
const emptyDirection = O.score(modelsAtBoundary,[locked,exact],true).flat.direction;
ok(emptyDirection.below.outside === 1 && emptyDirection.below.relativeCount === 0 && emptyDirection.below.medianWidthMiss === null
  && emptyDirection.above.outside === 0 && emptyDirection.above.misses.length === 0 && emptyDirection.above.medianDollarMiss === null,
  'locked widths and empty directions remain distinct');
ok(!Object.hasOwn(O.score(modelsAtBoundary,[exact]).flat,'direction'), 'uninspected evaluations do not collect directional rows');
const badPriceModels = Object.fromEntries(Object.keys(S).map(k => [k, () => Infinity]));
ok(O.score(badPriceModels, [{...exact, F:Infinity}], true).flat.unavailable === 1,
  'unusable model prices do not fabricate an outside quote');
ok(evaluation.reduce((n, [, row]) => n + (row?.n || 0), 0) === a.test.length, 'expiry evaluation uses the evaluation subset only');
for (const model of Object.keys(S)) {
  const withQuotes = evaluation.map(([, row]) => row).filter(Boolean);
  const inSpread = withQuotes.reduce((n, row) => n + row.scores[model].insideCount, 0);
  const sse = withQuotes.reduce((n, row) => n + row.n * row.scores[model].rmse ** 2, 0);
  ok(inSpread === S[model].insideCount && Math.abs(Math.sqrt(sse / a.test.length) - S[model].rmse) < 1e-9, model + ' expiry counts and squared errors reconcile to global evaluation');
}
for (const [date, row] of evaluation.filter(([, row]) => row)) {
  const test = a.test.filter(q => q.exp === date);
  for (const [side, wantCall] of [['calls', true], ['puts', false]]) {
    const expected = test.filter(q => q.call === wantCall).length;
    ok((row.sides[side]?.n || 0) === expected && (!expected ? row.sides[side] === null : true), date + ' ' + side + ' counts held-out quotes only');
  }
  for (const model of Object.keys(S)) {
    const parts = Object.values(row.sides).filter(Boolean);
    const count = parts.reduce((n, part) => n + part.scores[model].insideCount, 0);
    const sse = parts.reduce((n, part) => n + part.n * part.scores[model].rmse ** 2, 0);
    ok(count === row.scores[model].insideCount && Math.abs(Math.sqrt(sse / row.n) - row.scores[model].rmse) < 1e-9, date + ' ' + model + ' side spread hits and squared errors reconcile');
  }
}
const shifted = [0, 1, 2, 3, 4, 5].map(j => ({...expiries[6], date: '2027-01-0' + (j + 1), chain: expiries[6].chain.slice(8, 13)}));
const sparse = O.analyse({symbol: 'SPARSE', price: spot, expiries: shifted});
const high = O.black(100, 100, 1, 0.3, 1, true);
const pairs = O.score({...modelsAtBoundary, term: () => 0.3}, [
  {...exact, bid: high, ask: high}, exact, {...exact, bid: c, ask: high},
  {...exact, bid: high + 1, ask: high + 2}, {...exact, F: Infinity}
], true).term.paired;
ok(pairs && pairs.modelOnly === 1 && pairs.flatOnly === 1 && pairs.bothInside === 1 && pairs.bothOutside === 1 && pairs.unavailable === 1,
  'paired comparison separates changed outcomes, unchanged outcomes and unusable prices');
ok(O.score(modelsAtBoundary, [nearExact], true).quad.paired?.bothInside === 1,
  'paired comparison keeps an equal or near-boundary price inside');
const trainingFit = O.fitModels(a.train, a.exps);
const priceFrom = (key, q) => O.black(q.F, q.K, q.Tm, trainingFit[key](q), q.D, q.call);
for (const [date, bucket] of evaluation.filter(([, row]) => row)) {
  for (const [side, row] of [['all', bucket], ...Object.entries(bucket.sides)]) {
    if (!row) continue;
    const selected = a.test.filter(q => q.exp === date && (side === 'all' || q.call === (side === 'calls')));
    for (const key of ['term', 'quad', 'nn']) {
      const expected = {modelOnly: 0, flatOnly: 0, bothInside: 0, bothOutside: 0, unavailable: 0};
      for (const q of selected) {
        const f = priceFrom('flat', q), m = priceFrom(key, q);
        const inBand = p => p >= q.bid - 1e-9 && p <= q.ask + 1e-9;
        const category = !Number.isFinite(f) || !Number.isFinite(m) ? 'unavailable' :
          inBand(m) ? (inBand(f) ? 'bothInside' : 'modelOnly') : (inBand(f) ? 'flatOnly' : 'bothOutside');
        expected[category]++;
      }
      const actual = row.scores[key].paired;
      ok(actual && Object.keys(expected).every(k => actual[k] === expected[k]), date + ' ' + side + ' ' + key + ' matches paired training-fit prices');
    }
  }
}
ok([...sparse.evaluation.values()].some(row => row && Object.values(row.sides).includes(null)), 'one-sided held-out group remains unavailable');
ok(sparse.exps.some(e => !sparse.test.some(q => q.exp === e.date) && sparse.evaluation.get(e.date) === null), 'no evaluation quotes is unavailable, not zero model error');
// Test both boundaries with exact integer strikes and all three outcomes.
const distanceSample = [
  [98, 'inside'], [102, 'outside'], [95, 'inside'], [105, 'unavailable'], [94, 'outside'], [106, 'unavailable']
].map(([K, kind]) => {
  const call = K >= 100, mid = O.black(100, K, 0.25, 0.3, 1, call);
  return {F: 100, K, D: kind === 'unavailable' ? NaN : 1, Tm: 0.25, iv: 0.3, call, mid,
    bid: kind === 'outside' ? mid + 0.01 : mid - 0.001, ask: mid + 0.02};
});
const perQuoteModel = Object.fromEntries(['flat', 'term', 'quad', 'nn'].map(k => [k, q => q.iv]));
const expectedBands = [{inside: 1, outside: 1, unavailable: 0}, {inside: 1, outside: 0, unavailable: 1}, {inside: 0, outside: 1, unavailable: 1}];
const scoredDistance = O.score(perQuoteModel, distanceSample, true);
for (const [key, score] of Object.entries(scoredDistance)) {
  ok(JSON.stringify(score.strikeBands) === JSON.stringify(expectedBands), key + ' strike bands separate exact 2% and 5%, misses, and unavailable prices');
}
const bandTotal = rs => rs.reduce((n, b) => n + b.inside + b.outside + b.unavailable, 0);
for (const row of a.evaluation.values()) {
  if (!row) continue;
  for (const group of [row, ...Object.values(row.sides)].filter(Boolean)) {
    ok(Object.values(group.scores).every(result =>
      bandTotal(result.strikeBands) === group.n &&
      result.strikeBands.reduce((n, b) => n + b.inside, 0) === result.insideCount &&
      result.strikeBands.reduce((n, b) => n + b.outside, 0) === result.outside &&
      result.strikeBands.reduce((n, b) => n + b.unavailable, 0) === result.unavailable
    ), 'strike totals reconcile within an expiry and side');
  }
}
ok(!Object.hasOwn(O.score(perQuoteModel, distanceSample).flat, 'strikeBands'), 'ordinary evaluation scoring does not compute the diagnostic');
console.log(fail ? `${fail} options lab check(s) failed` : 'Options lab: Black-76, implied volatility, parity forwards and model ranking checks passed');
process.exit(fail ? 1 : 0);
