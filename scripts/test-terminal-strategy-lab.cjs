/* Strategy Lab math: plain-English rule parser, event-driven backtest fills, optimizer and pattern forecaster. */
const fs = require('fs');
global.window = {FynxTerminalPlugins: []};
global.document = {head: {append() {}}};
const stubEl = () => ({style: {}, append() {}, set textContent(v) {}});
const T = {el: stubEl, btn: stubEl, svg: stubEl, $: () => null, panel: stubEl, setText() {}, store: {get: () => null, set() {}}, empty() {}, finite: v => typeof v === 'number' && Number.isFinite(v), report() {},
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: [], PAGE_NAMES: [], TABBED: new Set(), DESK_ORDER: ['all', 'world'], DESK_DEFS: {all: {}}};
for (const f of ['quantlab.js', 'quantlab-research.js', 'quantlab-strategy.js']) eval(fs.readFileSync(require('path').join(__dirname, '..', 'assets/js/terminal', f), 'utf8'));
for (const f of window.FynxTerminalPlugins) f(T, null);
const S = T.StrategyLab; let fail = 0; const ok = (c, m) => { if (!c || process.env.VERBOSE) console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
// ---- parser
const R1 = S.parseRules('Buy when the price crosses above the 200-day moving average and RSI 14 is below 70. Sell when the close is below the 50 day sma. Stop 2 ATR. Take profit 15%. Max hold 30 days.');
ok(R1.long.t === 'and' && R1.long.l.op === 'XA' && R1.long.l.b.name === 'sma' && R1.long.l.b.args[0] === 200 && R1.long.r.a.name === 'rsi' && R1.long.r.op === '<', 'english entry parsed');
ok(R1.exitLong.op === '<' && R1.exitLong.b.args[0] === 50 && R1.stop.atr === 2 && Math.abs(R1.target.pct - 0.15) < 1e-12 && R1.maxHold === 30, 'exit/stop/target/hold parsed');
const R2 = S.parseRules('Buy when close > highest(55). Sell when close < lowest(20).'); ok(R2.long.b.name === 'highest' && R2.exitLong.b.args[0] === 20, 'breakout parsed');
const R3 = S.parseRules('buy when close > upper bollinger band or roc(20) > 5%'); ok(R3.long.t === 'or' && R3.long.l.b.name === 'bbupper' && R3.long.r.b.pct, 'or + bollinger + percent');
let e1 = ''; try { S.parseRules('Buy when banana > 5'); } catch (e) { e1 = e.message; } ok(/Unknown indicator/.test(e1), 'unknown indicator message: ' + e1.slice(0, 50));
let e2 = ''; try { S.parseRules('Sell when rsi(14) > 70'); } catch (e) { e2 = e.message; } ok(/entry rule/.test(e2), 'missing entry message');
ok(S.parseRules('Buy when close > sma(200)').exitLongImplicit, 'implicit exit');
// ---- engine on synthetic bars
const N = 400, B = {o: [], h: [], l: [], c: [], v: [], t: [], day: []}; let p = 100;
for (let i = 0; i < N; i++) { const o = p * (1 + 0.001 * Math.sin(i)); p = o * (1 + 0.01 * Math.sin(i / 7) + 0.002); B.o.push(o); B.c.push(p); B.h.push(Math.max(o, p) * 1.003); B.l.push(Math.min(o, p) * 0.997); B.v.push(1000); B.t.push(i * 86400); B.day.push('2020-' + String(1 + Math.floor(i / 31) % 12).padStart(2, '0') + '-01'); }
const bt = S.backtest(B, S.parseRules('Buy when close > 0'), {feeBps: 0, slipBps: 0, sizing: 'full', allowShort: false, ann: 252});
const first = bt.trades.length ? bt.trades[0] : null;
ok(first && first.entryI === bt.start + 1 && Math.abs(first.entry - B.o[bt.start + 1]) < 1e-9, 'signal at close fills at next open');
ok(Math.abs(bt.eq[N - 1] - B.c[N - 1] / B.o[bt.start + 1]) < 1e-9, 'always-long equity = price path from first fill');
const btc = S.backtest(B, S.parseRules('Buy when close > 0'), {feeBps: 10, slipBps: 0, sizing: 'full', allowShort: false, ann: 252});
ok(Math.abs(btc.eq[N - 1] - bt.eq[N - 1] / 1.001) < 1e-9, 'entry cost charged once (10 bp)');
// gap through stop fills at the open
const G = JSON.parse(JSON.stringify(B)); const k = 100; G.o[k + 2] = G.c[k + 1] * 0.5; G.l[k + 2] = G.o[k + 2] * 0.99; G.h[k + 2] = G.o[k + 2] * 1.01; G.c[k + 2] = G.o[k + 2];
const RS = S.parseRules('Buy when close > 0. Stop 5%.'); const gb = S.backtest(G, RS, {feeBps: 0, slipBps: 0, sizing: 'full', allowShort: false, ann: 252});
const st = gb.trades.find(t => t.why === 'stop' && t.exitI === k + 2); ok(st && Math.abs(st.exit - G.o[st.exitI]) < 1e-9 && st.exit < st.entry * 0.95, 'gap below stop fills at open, not at the stop');
// long/short flip
const ls = S.backtest(B, S.parseRules('Buy when roc(10) > 0. Short when roc(10) < 0.'), {feeBps: 0, slipBps: 0, sizing: 'full', allowShort: true, ann: 252});
ok(ls.trades.some(t => t.side < 0) && ls.trades.some(t => t.side > 0), 'long and short trades both occur');
const perf = S.perf(bt.eq, bt.start, N - 1, 252); ok(perf && perf.psr > 0.9 && perf.mdd <= 0, 'perf + PSR computed: ' + perf.psr.toFixed(3));
if (typeof S.backtestSlippageStress !== 'function') ok(false, 'BTEST exposes the local slippage stress comparison');
else {
  const R = S.parseRules('Buy when close > 0. Max hold 5 days.');
  const opt = {feeBps: 1, slipBps: 2, sizing: 'full', allowShort: false, ann: 252};
  const baseline = S.backtest(B, R, opt), independent = S.backtest(B, R, {...opt, slipBps: 12});
  const cut = 280, end = B.c.length - 1, snapshot = Array.from(baseline.eq);
  const result = S.backtestSlippageStress(B, R, opt, baseline.eq, cut, end);
  ok(Math.abs(result.base - (baseline.eq[end] / baseline.eq[cut] - 1)) < 1e-12 &&
    Math.abs(result.stressed - (independent.eq[end] / independent.eq[cut] - 1)) < 1e-12,
    'stress uses the same completed backtest, rules and cut with only 10 added bp of slippage per fill');
  ok(result.stressed < result.base && opt.slipBps === 2 && baseline.eq.every((v,i)=>Object.is(v,snapshot[i])),
    'higher simulated friction reduces this active test result without changing settings or original equity');
  const noTrades = S.parseRules('Buy when close < 0');
  const flat = S.backtest(B, noTrades, opt);
  const neutral = S.backtestSlippageStress(B, noTrades, opt, flat.eq, cut, end);
  ok(neutral.base === 0 && neutral.stressed === 0, 'no trades carry no artificial slippage drag');
  const invalid = Float64Array.from(baseline.eq); invalid[cut] = 0;
  ok(S.backtestSlippageStress(B, R, opt, invalid, cut, end) === null &&
    S.backtestSlippageStress(B, R, {...opt, slipBps:-2}, baseline.eq, cut, end) === null,
    'unusable or nonphysical comparison yields no invented result');
}
// Evidence is confined to the existing out-of-sample split and matches its max drawdown.
const curve = [20, 200, 50, 100, 120, 120, 90, 95, 120, 150, 121, 152];
const worst = S.worstDrawdownEpisode(curve, 3, 11).episode;
ok(worst.peak === 5 && worst.trough === 6 && worst.recovered === 8 && Math.abs(worst.depth + .25) < 1e-12,
  'OOS drawdown excludes older peaks; equal highs use the last peak before the drop, and a return to it counts as recovery');
ok(worst.depth === S.perf(curve, 3, 11, 252).mdd, 'episode depth matches the existing out-of-sample maximum');
const unfinished = S.worstDrawdownEpisode([100, 84, 105, 70, 77], 0, 4).episode;
ok(unfinished.peak === 2 && unfinished.trough === 3 && unfinished.recovered === null, 'deepest unrecovered drop stays open at the final bar');
ok(S.worstDrawdownEpisode([100, 100, 104], 0, 2).episode === null &&
  S.worstDrawdownEpisode([100, NaN, 99], 0, 2) === null &&
  S.worstDrawdownEpisode([0, -1], 0, 1) === null,
  'no drawdown and unusable history are distinct and no dates are invented');
// CSV covers the whole simulation, not the UI's last 40 rows.
const closed = {side: -1, entryI: 0, exitI: 1, entry: 10, exit: 12, bars: 1, ret: -0.2, why: 'stop'};
const open = {...closed, side: 1, open: true};
const csv = S.tradeCsv([...Array(42).fill(closed), open], B.t, 'EURUSD=X', '1d').trimEnd().split('\r\n');
ok(csv.length === 44 && csv[42].startsWith('42,EURUSD=X,1d,short,closed'), 'exports all 43 rows, in trade order');
ok(csv[1].endsWith('1970-01-02T00:00:00.000Z,12,1,-20,stop'), 'UTC bar and negative numeric return survive export');
ok(csv[43] === '43,EURUSD=X,1d,long,open,1970-01-01T00:00:00.000Z,10,,,1,,', 'open trades never receive invented exit fills or realized returns');
const shielded = S.tradeCsv([{...closed, why: 'a,"b"'}], [], '=FORMULA', '1d').split('\r\n')[1];
ok(shielded.startsWith("1,'=FORMULA,") && shielded.endsWith('"a,""b"""') && !shielded.includes('Invalid Date'), 'quotes text, protects formulas, and blanks invalid timestamps');
// ---- optimizer
const w = S.projCapped([0.9, 0.5, -0.2, 0.1], 0.4); ok(Math.abs(w.reduce((a, b) => a + b) - 1) < 1e-6 && Math.max(...w) <= 0.4 + 1e-9 && Math.min(...w) >= 0, 'capped simplex projection ' + w.map(x => x.toFixed(3)));
const Sd = [[1, 0], [0, 4]]; const mvw = S.minVarLambda(Sd, [0, 0], 1, 0); ok(Math.abs(mvw[0] - 0.8) < 1e-4, 'min variance 0.8/0.2: ' + mvw.map(x => x.toFixed(4)));
const ew = S.erc([[1, 0, 0], [0, 4, 0], [0, 0, 9]]); ok(Math.abs(ew[0] - 6 / 11) < 1e-6 && Math.abs(ew[2] - 2 / 11) < 1e-6, 'ERC = inverse vol on diagonal ' + ew.map(x => x.toFixed(4)));
const blk = [[1, .9, .9, 0], [.9, 1, .9, 0], [.9, .9, 1, 0], [0, 0, 0, 1]]; const h = S.hrp(blk); ok(Math.abs(h.w.reduce((a, b) => a + b) - 1) < 1e-9 && h.w[3] > 0.45, 'HRP gives the lone uncorrelated asset ~half: ' + h.w.map(x => x.toFixed(3)));
let s = 9; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, gs = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const X = Array.from({length: 10}, () => Array.from({length: 60}, () => 0.01 * gs()));
const lw = S.covEstimate(X, 'lw'); ok(lw.delta > 0 && lw.delta <= 1, 'Ledoit-Wolf shrinkage in (0,1]: ' + lw.delta.toFixed(3));
const contributions = S.optimizerRiskShares([[.04,0],[0,.01]], [.5,.5]);
ok(Math.abs(contributions[0] - .8) < 1e-12 && Math.abs(contributions[1] - .2) < 1e-12,
  'equal allocations can carry unequally modeled risk (80% and 20%)');
const hedged = S.optimizerRiskShares([[.04,-.016],[-.016,.01]], [.5,.5]);
ok(hedged[0] > 1 && hedged[1] < 0 && Math.abs(hedged.reduce((a,b)=>a+b,0) - 1) < 1e-12,
  'negative variance contribution stays signed and revised shares reconcile to one');
ok(S.optimizerRiskShares([[1,-1],[-1,1]], [.5,.5]) === null &&
  S.optimizerRiskShares([[1,NaN],[0,1]], [.5,.5]) === null, 'zero variance and invalid covariance cannot imply zero contributions');
const symbols = ['A', 'B', 'C', 'D'];
const balanced = S.optimizerConcentration([.25, .25, .25, .25], symbols, 'minvar', .2);
ok(balanced.effective === 4 && balanced.largest === .25 && balanced.leaders.length === 4 &&
  balanced.cap === .25 && balanced.raised, 'equal weights and the feasible cap floor are shown correctly');
const tilted = S.optimizerConcentration([.7, .1, .1, .1], symbols, 'hrp', .2);
ok(Math.abs(tilted.effective - 1 / .52) < 1e-9 && Math.abs(tilted.largest - .7) < 1e-9 && tilted.leaders[0] === 'A' &&
  tilted.cap === null && !tilted.raised, 'concentration distinguishes a large allocation and a method without a cap');
ok(S.optimizerConcentration([1, 0], ['A', 'B'], 'maxsharpe', 1).cap === null &&
  S.optimizerConcentration([.5, .5], ['A', 'B'], 'maxdiv', .5).raised === false, 'no-cap and exact feasible-cap selections are distinct');
ok(S.optimizerConcentration([0, 0], ['A', 'B'], 'ew', .5) === null &&
  S.optimizerConcentration([.3, NaN], ['A', 'B'], 'ew', .5) === null, 'invalid weights never show fabricated concentration');
// ---- forecaster: a periodic series is forecastable; check no look-ahead in candidate set
const P = {o: [], h: [], l: [], c: [], v: [], t: [], day: []}; let q = 100;
for (let i = 0; i < 1500; i++) { const o = q; q = o * Math.exp(0.01 * Math.sin(2 * Math.PI * i / 25)); P.o.push(o); P.c.push(q); P.h.push(Math.max(o, q) * 1.001); P.l.push(Math.min(o, q) * 0.999); P.v.push(100); P.t.push(i); P.day.push('d' + i); }
const FE = S.features(P, 20); const f = S.forecastAt(P, FE, 1499, 20, 10, 30);
ok(f && f.analogs.every(e => e <= 1499 - 10), 'analogs only use windows whose future is known');
const analogRows = S.fcastAnalogRows(P, f, 10);
ok(analogRows.length === 5 && analogRows.every((x, i) => x.rank === i + 1 && x.match === f.analogs[i] && x.outcome === f.analogs[i] + 10 && x.outcome <= 1499), 'evidence preserves similarity order and correct end-of-horizon candles');
ok(analogRows.every((x, i) => Math.abs(x.actual - (P.c[x.outcome] / P.c[x.match] - 1)) < 1e-12 && Math.abs(x.scaled - Math.expm1(f.paths[i][9])) < 1e-12), 'historical close returns and volatility-scaled fan endpoints are separate');
const sparseRows = S.fcastAnalogRows({c: [100, 90]}, {analogs: [0], paths: [[Math.log(0.8)]]}, 1);
ok(sparseRows.length === 1 && Math.abs(sparseRows[0].actual + 0.1) < 1e-12 && Math.abs(sparseRows[0].scaled + 0.2) < 1e-12, 'a short ranking cannot invent rows or replace a real scaled return with actual return');

const outcomes = S.fcastBandOutcomes([
  {actual: -.05, lo: -.03, hi: .03}, {actual: -.03, lo: -.03, hi: .03}, {actual: 0, lo: 0, hi: 0},
  {actual: .03, lo: -.03, hi: .03}, {actual: .031, lo: -.03, hi: .03},
  {actual: .01, lo: NaN, hi: .03}, {actual: .01, lo: .03, hi: -.03}, {actual: Infinity, lo: -.03, hi: .03}
]);
ok(outcomes.below === 1 && outcomes.inside === 3 && outcomes.above === 1 && outcomes.unavailable === 3 &&
  outcomes.usable === 5, 'forecast band audit preserves both signed tails, exact inclusive edges, and unavailable data');
ok(S.fcastBandOutcomes([]).usable === 0, 'no forecast trials do not become zero coverage');

let hits = 0, n = 0; for (let t = 600; t <= 1489; t += 10) { const g = S.forecastAt(P, FE, t, 20, 10, 30); if (!g) continue; n++; if ((g.q50[9] > 0) === (Math.log(P.c[t + 10] / P.c[t]) > 0)) hits++; }
ok(hits / n > 0.9, 'periodic pattern forecast hit rate ' + (hits / n).toFixed(2));
// FINSABER-style significance: identical to buy & hold, a planted edge, random positions
{
  let z = 99; const rnd = () => { z = (z * 16807) % 2147483647; return z / 2147483647; }, gs = () => Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const n = 1500, bh = new Float64Array(n), eqE = new Float64Array(n), eqR = new Float64Array(n), posAll = new Int8Array(n).fill(1), posR = new Int8Array(n); bh[0] = eqE[0] = eqR[0] = 1;
  for (let i = 1; i < n; i++) { const r = 0.0003 + 0.01 * gs(); bh[i] = bh[i - 1] * (1 + r); eqE[i] = eqE[i - 1] * (1 + r + 0.0015); posR[i - 1] = rnd() < 0.5 ? 1 : 0; eqR[i] = eqR[i - 1] * (1 + posR[i - 1] * r); }
  const same = S.significance(bh, bh, posAll, 0, n - 1, 252), edge = S.significance(eqE, bh, posAll, 0, n - 1, 252), rnd2 = S.significance(eqR, bh, posR, 0, n - 1, 252);
  ok(Math.abs(same.excess) < 1e-12 && same.pExcess > 0.3 && Math.abs(same.gap) < 1e-9, `same as buy & hold: no edge (p ${same.pExcess.toFixed(2)})`);
  ok(edge.pExcess < 0.01 && edge.gapLo > 0 && edge.pGap < 0.01, `planted edge detected: p ${edge.pExcess.toFixed(4)}, Sharpe gap ${edge.gap.toFixed(2)} [${edge.gapLo.toFixed(2)}, ${edge.gapHi.toFixed(2)}]`);
  ok(rnd2.pExcess > 0.05 && rnd2.randPct > 0.02 && rnd2.randPct < 0.98, `random positions are not significant (p ${rnd2.pExcess.toFixed(2)}, timing percentile ${(rnd2.randPct * 100).toFixed(0)})`);
}
ok(T.DESK_DEFS.strategy?.slots.length === 4 && T.RENDER.btest && T.RENDER.optim && T.RENDER.fcast, 'registered');

// ---- BTEST exit breakdown counts filled trades and keeps the out-of-sample entry boundary.
{
  const input = [
    {entryI: 4, exitI: 7, why: 'stop', ret: -.05}, {entryI: 5, exitI: 5, why: 'signal', ret: 0},
    {entryI: 6, exitI: 8, why: 'time', ret: .04}, {entryI: 9, exitI: 11, why: 'time', ret: -.02},
    {entryI: 7, exitI: 9, why: 'target', ret: .3, open: true}, {entryI: 9, exitI: 10, why: 'target', ret: NaN},
    {entryI: 9, exitI: 8, why: 'target', ret: .2}, {entryI: 7, exitI: null, why: 'stop', ret: -.02}, null
  ];
  ok(typeof S.tradeExitBreakdown === 'function', 'BTEST exposes a closed-trade exit breakdown');
  if (S.tradeExitBreakdown) {
    const all = S.tradeExitBreakdown(input);
    const brief = rows => rows.map(({label, count, wins, flat}) => [label, count, wins, flat]);
    ok(JSON.stringify(brief(all)) === JSON.stringify([['Rule signal', 1, 0, 1], ['Stop', 1, 0, 0], ['Max hold', 2, 1, 0]]), 'BTEST groups closed returns, treating flat as neither win nor loss');
    ok(all[1].mean === -.05 && Math.abs(all[2].mean - .01) < 1e-12, 'BTEST reports the mean signed filled return');
    ok(JSON.stringify(brief(S.tradeExitBreakdown(input, 5))) === JSON.stringify([['Rule signal', 1, 0, 1], ['Max hold', 2, 1, 0]]), 'BTEST includes exact split entry and excludes a pre-split entry closed later');
    ok(!S.tradeExitBreakdown(input, 10).length && !S.tradeExitBreakdown([]).length, 'BTEST empty sample does not manufacture results');
    const extra = S.tradeExitBreakdown([{entryI: 0, exitI: 0, why: 'target', ret: -.01},
      {entryI: 1, exitI: 1, why: 'stop', ret: .01}, {entryI: 2, exitI: 3, why: 'new-reason', ret: 0}]);
    ok(JSON.stringify(brief(extra)) === JSON.stringify([['Stop', 1, 1, 0], ['Profit target', 1, 0, 0], ['Other', 1, 0, 1]]), 'BTEST uses the actual return sign regardless of the exit label');
  }
}

// Closed trade side is independent of the held-out entry cutoff and the return sign.
{
  const trade = (side, entryI, exitI, why, ret, extra) => ({side, entryI, exitI, why, ret, ...extra});
  const sample = [
    trade(1, 4, 8, 'stop', -.03), trade(-1, 4, 8, 'time', .02),
    trade(1, 5, 7, 'target', .05), trade(-1, 5, 5, 'stop', -.015),
    trade(-1, 6, 8, 'target', .04, {open: true}), trade(1, 7, 8, 'signal', 0),
    trade(-1, 8, 7, 'target', .04)
  ];
  const brief = rows => JSON.stringify(rows.map(({label, count, wins, flat, mean}) => [label, count, wins, flat, mean]));
  ok(brief(S.tradeExitBreakdown(sample, 5, 1)) === JSON.stringify([['Rule signal', 1, 0, 1, 0], ['Profit target', 1, 1, 0, .05]]), 'BTEST isolates long exits at or after the split');
  ok(brief(S.tradeExitBreakdown(sample, 5, -1)) === JSON.stringify([['Stop', 1, 0, 0, -.015]]), 'BTEST isolates short exits, excluding open and invalid trades');
  ok(S.tradeExitBreakdown(sample, 7, -1).length === 0, 'BTEST returns no rows for an empty direction and sample');
}

// Monthly comparison: same post-split starting value for both series.
{
  const days = ['2025-01-01', '2025-01-29', '2025-01-31', '2025-02-03', '2025-02-28', '2025-04-01'];
  const strategy = [5, 100, 110, 100, 99, 99], bench = [15, 100, 102, 100, 102, 102];
  const rows = S.monthlyOutOfSample(days, strategy, bench, 1);
  const near = (a, b) => typeof a === 'number' && Math.abs(a - b) < 1e-10;
  ok(rows.length === 3 && rows[0].start === days[1] && rows[0].steps === 1 &&
    near(rows[0].strategy, .10) && near(rows[0].benchmark, .02) && near(rows[0].delta, .08), 'monthly comparison excludes pre-split gains');
  ok(rows[1].start === days[2] && rows[1].end === days[4] && rows[1].steps === 2 &&
    near(rows[1].strategy, -.10) && rows[1].benchmark === 0 && near(rows[1].delta, -.10), 'next month uses the previous observed close');
  ok(rows[2].month === '2025-04' && rows[2].delta === 0, 'no fabricated month for missing bars, real zero retained');
  const missing = S.monthlyOutOfSample(days, [...strategy.slice(0,3), NaN, 99, 99], bench, 1);
  ok(missing[1].strategy === null && missing[1].benchmark === null && missing[1].delta === null &&
    missing[2].delta === 0, 'unavailable pairs leave dashes without suppressing later valid rows');
  ok(S.monthlyOutOfSample(days, strategy, bench, 5).length === 0 &&
    S.monthlyOutOfSample(days, strategy, bench, 2, 99).length === 0, 'empty or invalid split returns no rows');
  ok(S.monthlyOutOfSample(['2025-02-01','2025-01-31'], [100,110], [100,100], 0).length === 0,
    'invalid chronology is not reported as a monthly result');
  const hourly = S.monthlyOutOfSample(['2025-01-31','2025-01-31','2025-02-01'], [100,102,0], [100,102,106], 0);
  ok(hourly[0].steps === 1 && hourly[0].delta === 0 && hourly[1].strategy === -1, 'hourly dates can repeat and ending at zero is a real loss');
}

{
  const measure = curve => S.optimizerDrawdownTime(curve, curve.map((_, i) => i));
  const open = measure([0.98, 1, 1.2, 1.19, 1.18, 1.2, 1.22, 1.1, 1.06, 0.97]);
  ok(open.observed === 10 && open.below === 6 && open.longest === 3 && open.current === 3, 'OPTIM time below peak includes an initial loss and an unfinished stretch');
  const recovered = measure([1.2, 1.1, 1.15, 1.2, 1.2 - 1e-14]);
  ok(recovered.below === 2 && recovered.longest === 2 && recovered.current === 0, 'equal highs end a drawdown stretch without counting numeric noise');
  const rising = measure([1, 1.1, 1.2]);
  ok(rising.below === 0 && rising.longest === 0 && rising.current === 0, 'all-time high every session is a real zero');
  ok(measure([0, 0]).current === 2, 'zero equity is below the initial dollar');
  ok(measure([]) === null && measure([1, NaN]) === null && measure([1, -1]) === null &&
    S.optimizerDrawdownTime([1, 2], [0]) === null, 'missing, malformed and mismatched curves stay unavailable');
}

if (!fail) console.log('Strategy Lab: rule parser, next-bar fills, gap stops, costs, optimizer and forecaster checks passed.');
process.exit(fail ? 1 : 0);
