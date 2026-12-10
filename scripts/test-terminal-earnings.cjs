/* EARNINGS: the event study places each release on the right session, measures returns against the S&P 500,
 * matches consensus surprises, and reads the next date and the options-implied move. */
const fs = require('fs'), path = require('path');
global.window = {FynxTerminalPlugins: []}; global.document = {head: {append() {}}}; global.location = {hostname: 'fynxfinance.com'};
const stubEl = () => ({style: {setProperty() {}}, append() {}});
const T = {el: stubEl, btn: stubEl, svg: stubEl, $: () => null, panel: stubEl, setText() {}, store: {get: () => null, set() {}}, empty() {}, finite: v => typeof v === 'number' && Number.isFinite(v), report() {},
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: [['AI lab', []]], PAGE_NAMES: [], TABBED: new Set(), DESK_ORDER: ['all'], DESK_DEFS: {all: {}}, premium() {}, S: {}};
const pages = {}; const PG = {add: (n, l, r) => { pages[n] = r; }, setHead() {}, rerender() {}};
for (const f of ['quantlab.js', 'quantlab-research.js', 'earnings.js']) eval(fs.readFileSync(path.join(__dirname, '..', 'assets/js/terminal', f), 'utf8'));
for (const f of window.FynxTerminalPlugins) f(T, PG);
let fail = 0; const ok = (c, m) => { if (!c || process.env.VERBOSE) console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
const E = T.Earnings, near = (a, b, e = 1e-9) => Math.abs(a - b) < e;
ok(pages.earnprev && pages.eventstudy && T.PANELS.earnprev && T.EXTRA_GROUPS[0][1].includes('earnprev'), 'EARNINGS page, aliases and AI-lab panel registered');

// 400 weekdays; the market drifts, the stock follows it plus planted jumps on known reaction days.
let rs = 9; const rnd = () => (rs = (rs * 16807) % 2147483647) / 2147483647 - 0.5;
const day = [], sc = [], mc = []; let t = Date.parse('2025-01-02T12:00:00Z'), m = 500, s = 100;
const jumps = {'2025-04-25': 0.06, '2025-07-25': -0.05, '2025-10-24': 0.08, '2026-01-26': 0.03, '2026-04-24': -0.04};
while (day.length < 400) { const d = new Date(t), w = d.getUTCDay(); t += 86400000; if (w === 0 || w === 6) continue; const iso = d.toISOString().slice(0, 10), mr = rnd() * 0.004; m *= Math.exp(mr); s *= Math.exp(mr + rnd() * 0.0004 + (jumps[iso] || 0)); day.push(iso); mc.push(m); sc.push(s); }
const B = {day, c: sc, v: day.map((d, i) => jumps[d] ? 3e6 : 1e6)}, SPY = {day, c: mc};
// Thursday after close → reaction Friday; Friday before open → same day.
const d = {releases: [
  {filed: '2025-04-24', session: 'after close', tone: {tone: 0.6, guidance: 'raised'}},
  {filed: '2025-07-25', session: 'before open', tone: {tone: -0.5, guidance: 'lowered'}},
  {filed: '2025-10-23', session: 'after close', tone: {tone: 0.7, guidance: 'raised'}},
  {filed: '2026-01-26', session: 'before open', tone: {tone: 0.3, guidance: 'maintained'}},
  {filed: '2026-04-23', session: 'after close', tone: {tone: -0.2, guidance: 'maintained'}}],
  surprises: [{date: '2025-10-23', eps: 1.2, consensus: 1.1, surprisePct: 9.1}, {date: '2025-07-25', eps: 0.9, consensus: 1, surprisePct: -10}, {date: '2026-01-27', eps: 1, consensus: 0.98, surprisePct: 2}]};
const st = E.study(d, B, SPY), byFiled = Object.fromEntries(st.rows.map(r => [r.filed, r]));
ok(st.rows.length === 5 && Object.values(byFiled).every(r => jumps[r.day] !== undefined), 'each release lands on its reaction session: ' + st.rows.map(r => r.filed + '→' + r.day).join(', '));
ok(st.rows.every(r => Math.abs(r.react - jumps[r.day]) < 0.002), 'reaction-day abnormal return recovers each planted jump (market move removed)');
ok(st.rows.every(r => Math.abs(r.car3 - jumps[r.day]) < 0.004 && Math.abs(r.drift) < 0.01), 'three-day CAR ≈ the jump; no drift afterwards');
ok(near(st.avgMove, (0.06 + 0.05 + 0.08 + 0.03 + 0.04) / 5, 0.006) && st.ups === 3, `average absolute move ±${(st.avgMove * 100).toFixed(2)}%, up after 3 of 5`);
ok(st.beats === 3 && st.beatN === 2 && byFiled['2026-01-26'].surprise?.surprisePct === 2 && near(st.beatReact, (0.08 + 0.03) / 2, 0.002) && near(st.missReact, -0.05, 0.002), 'surprises matched within four days; beat 2 of 3, reaction after beats vs misses');
ok(st.rows.every(r => near(r.volx, 3, 1e-9)), 'reaction-day volume vs the prior 20 days = 3×');
ok(Math.abs(st.avgPath[5] - mean5(st.rows.map(r => r.react))) < 0.004 && Math.abs(st.avgPath[4]) < 0.004, 'event-study path jumps at day 0, flat before');
// A matched close pair is needed at both ends of each one-session return.
const single = {releases: [d.releases[0]]}, iGap = st.rows[0].i0;
const withGap = E.study(single, B, {
  day: SPY.day.filter((_, i) => i !== iGap), c: SPY.c.filter((_, i) => i !== iGap)
});
const affected = withGap.rows[0];
ok(Number.isNaN(affected.react) && Number.isNaN(affected.car3) && Number.isNaN(affected.drift),
  'a missing benchmark close invalidates the adjacent one-session returns and any windows that require them');
ok(affected.path.slice(0,5).every(Number.isFinite) && affected.path.slice(5).every(Number.isNaN),
  'the cumulative curve ends at the gap instead of substituting a zero or resuming from an incomplete total');
ok(withGap.avgPath.slice(5).every(Number.isNaN), 'an incomplete cumulative path contributes nothing to the affected horizons');
const afterGap = E.study(single, B, {...SPY, c: SPY.c.map((v,i) => i === iGap - 3 ? 0 : v)}).rows[0];
ok(Number.isFinite(afterGap.react) && Number.isFinite(afterGap.drift) && Number.isFinite(afterGap.path[1]) &&
  afterGap.path.slice(2).every(Number.isNaN), 'independent fully matched windows remain available even when the cumulative chart ends earlier');
const stockGap = {...B, day:B.day.filter((_,i)=>i!==iGap-1), c:B.c.filter((_,i)=>i!==iGap-1)};
ok(Number.isNaN(E.study(single,stockGap,SPY).rows[0].react), 'different stock and benchmark starting dates are not compared');
const flat = E.study(single, {...B,c:B.c.map(()=>100)}, {...SPY,c:SPY.c.map(()=>100)}).rows[0];
ok(flat.react === 0 && flat.drift === 0 && flat.path.every(v=>v===0), 'a genuinely flat matched window still returns zero');
const cohort = E.releaseReactionSummary([
  {react:.04,drift:-.01}, {react:-.02,drift:.03}, {react:0,drift:0},
  {react:-.01,drift:NaN}, {react:Infinity,drift:null}
]);
ok(cohort.reaction.n===4 && near(cohort.reaction.median,-.005) && cohort.later.n===3 && cohort.later.median===0,
  'filtered cohort compares independently available samples and preserves real zero');
const unpriced = E.releaseReactionSummary([{react:null,drift:undefined}]);
ok(unpriced.reaction.n===0 && unpriced.reaction.median===null && unpriced.later.n===0 && unpriced.later.median===null,
  'unavailable results do not count as zero');
const filtered = E.releaseReactionSummary(st.rows.filter(r=>r.surprise?.surprisePct>0));
ok(filtered.reaction.n===2 && near(filtered.reaction.median,st.beatReact),
  'the same historical rows can be summarized after the caller filters the EPS group');
const continuation = E.releaseFollowThrough([
  {react:.04, drift:.01}, {react:.03, drift:-.02}, {react:-.02, drift:0},
  {react:1e-14, drift:-.02}, {react:0, drift:.015}, {react:-.01, drift:-.03},
  {react:0, drift:NaN}, {react:Infinity, drift:.03}, {react:null, drift:0}, {react:.04}
]);
ok(continuation.paired===6 && JSON.stringify(continuation.split)===JSON.stringify({
  above:{above:1,flat:0,below:1},flat:{above:1,flat:0,below:1},below:{above:0,flat:1,below:1}
}), 'follow-through counts distinct periods, retains matched values and excludes incomplete or invalid pairs');
ok(E.releaseFollowThrough([{react:.1,drift:NaN}]).paired===0 && E.releaseFollowThrough([]).paired===0,
  'incomplete later periods are not measured follow-through');
const historicalCount = st.rows.filter(r=>Number.isFinite(r.react)&&Number.isFinite(r.drift)).length;
ok(E.releaseFollowThrough(st.rows).paired===historicalCount, 'follow-through reconciles with historical rows');
function mean5(a) { return a.reduce((x, y) => x + y, 0) / a.length; }
const outcomes = E.study({...d, surprises: [
  {date: '2025-04-24', consensus: 1, surprisePct: 0},
  {date: '2025-07-25', consensus: 1, surprisePct: -2},
  {date: '2025-10-23', consensus: 1, surprisePct: null}
]}, B, SPY);
ok(outcomes.beats === 2 && outcomes.beatN === 0 && near(outcomes.missReact, outcomes.rows[1].react),
  'in-line counts toward reported consensus but does not contaminate the average reaction after misses; null is unavailable');
ok(st.rho > 0.8 && st.rhoN === 5, `tone ranks with reactions: rho ${st.rho.toFixed(2)}`);
ok(near(E.spearman([1, 2, 3, 4], [10, 20, 30, 40]), 1) && near(E.spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1) && Number.isNaN(E.spearman([1, 2], [1, 2])), 'Spearman rank correlation edge cases');

// Pearson correlation of average ranks: [.5,.5,2,3] and [0,1.5,1.5,3].
const tx = [1, 1, 2, 3], ty = [1, 2, 2, 3], reorder = [3, 1, 0, 2];
ok(near(E.spearman(tx, ty), 5 / 6), 'shared ranks for ties give the hand-computed 5/6');
ok(near(E.spearman(reorder.map(i => tx[i]), reorder.map(i => ty[i])), 5 / 6), 'a common reorder cannot change a tied-rank correlation');
ok(Number.isNaN(E.spearman([0, 0, 0, 0], ty)), 'constant tone has no defined rank correlation');
ok(Number.isNaN(E.spearman(tx, [1, 1, 1, 1])), 'constant reaction has no defined rank correlation');
ok(near(E.spearman([1, 2, 3, 4], [2, 4, 1, 3]), 0), 'a real zero correlation is not missing');
ok(Number.isNaN(E.spearman(tx, [1, 3, 4])) && Number.isNaN(E.spearman([NaN, 1, 2, 3], ty)), 'misaligned or non-finite ranks are undefined');
const badTone = E.study({...d, releases:d.releases.map((r, i) => i === 0 ? {...r, tone:{...r.tone, tone:null}} : r)}, B, SPY);
ok(badTone.rows.length === 5 && badTone.rhoN === 4 && Number.isFinite(badTone.rho), 'comparison counts only finite matched tone and reaction while retaining the history row');

// Next date: the calendar wins; otherwise estimated from the usual spacing, always in the future.
const dateFromNow = offset => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);
const scheduledDate = dateFromNow(4);
T.S.earn = {events: [{symbol: 'BRK.B', date: scheduledDate, time: 'After close', epsForecast: 1.31, lastYearEPS: 1.1, estimates: 9, fiscalQuarter: 'Oct/2026'}]};
const n1 = E.upcoming('BRK-B', st.rows), n2 = E.upcoming('XYZ', st.rows);
ok(n1.confirmed && n1.date === scheduledDate && n1.eps === 1.31 && n1.ests === 9, 'calendar date and consensus used when listed (BRK-B ↔ BRK.B)');
ok(!n2.confirmed && Date.parse(n2.date) >= Date.now() - 86400000 && E.upcoming('XYZ', []) === null, `estimated date ${n2.date} from the reporting rhythm`);
// A cached calendar can retain past releases while the publisher is unavailable.
const pastRelease = {symbol: 'BRK.B', date: dateFromNow(-1), epsForecast: 1};
const futureRelease = {symbol: 'BRK.B', date: dateFromNow(1), epsForecast: 2};
const todayRelease = {symbol: 'BRK.B', date: dateFromNow(0), epsForecast: 3};
T.S.earn = {stale: true, events: [pastRelease, futureRelease]};
const later = E.upcoming('BRK-B', []);
ok(later?.confirmed && later.date === futureRelease.date && later.eps === 2, 'past calendar row cannot mask a later scheduled release or leak its EPS');
T.S.earn.events = [pastRelease, todayRelease, futureRelease];
ok(E.upcoming('BRK-B', [])?.date === todayRelease.date, 'today remains available before rolling the calendar forward');
T.S.earn.events = [pastRelease];
ok(E.upcoming('BRK-B', []) === null, 'stale row alone does not become the next report');
ok(E.upcoming('BRK-B', st.rows)?.confirmed === false, 'the historical estimate remains unconfirmed when no upcoming calendar row exists');

// Ordinary variance is 2 (%²) per calendar day in every expiry; only the 2026-12-05 expiry also holds a 6% report move.
T.S.opts = {generatedAt: '2026-11-19', underlyings: {XYZ: {expiries: [{date: '2026-11-21', dte: 2, movePercent: 2}, {date: '2026-11-28', dte: 9, movePercent: Math.sqrt(18)}, {date: '2026-12-02', dte: 13, movePercent: Math.sqrt(26)}, {date: '2026-12-05', dte: 16, movePercent: Math.sqrt(32 + 36)}]}}};
const im = E.impliedMove('XYZ', {date: '2026-12-02', time: 'After close'}, 0.01);
ok(im.post.date === '2026-12-05' && im.post.pre === '2026-12-02' && im.post.method === 'pre' && near(im.post.move, 0.06, 1e-12), `after-close report: the same-day expiry has no event in it; event move ${(im.post.move * 100).toFixed(2)}% of a ${(im.post.raw * 100).toFixed(2)}% straddle`);
const im2 = E.impliedMove('XYZ', {date: '2026-12-03', time: 'Before open'}, 0.01);
ok(im2.post.date === '2026-12-05' && im2.post.pre === '2026-12-02' && near(im2.post.move, 0.06, 1e-12), 'before-open report: nearest expiry on each side, event move = √(straddle² − earlier straddle² × T₂/T₁)');
const im3 = E.impliedMove('XYZ', {date: '2026-11-29', time: 'Before open'}, 0.01);
ok(im3.post.date === '2026-12-02' && near(im3.post.move, 0, 1e-9) && im3.post.raw > 0.05, 'an expiry with no extra variance prices no report move');
const solo = {generatedAt: 'x', underlyings: {ONE: {expiries: [{date: '2026-12-05', dte: 15, movePercent: 7}]}}}; T.S.opts = solo;
const im5 = E.impliedMove('ONE', {date: '2026-12-01', time: 'After close'}, 0.015);
ok(im5.post.method === 'history' && near(im5.post.move, Math.sqrt(0.0049 - 0.64 * 0.015 ** 2 * (Math.round(15 * 252 / 365) - 1)), 1e-12), 'no earlier expiry: ordinary days from the stock’s non-earnings volatility');
const im6 = E.impliedMove('ONE', {date: '2027-01-28', time: 'After close'}, 0.015);
ok(im6.post === null && im6.beyond && im6.last === '2026-12-05' && E.impliedMove('NONE', {date: '2026-12-02'}) === null, 'report after the last listed expiry is reported as such, not as a move');
ok(st.normalVol > 0 && st.normalVol < 0.01, `non-earnings daily volatility ${(st.normalVol * 100).toFixed(3)}% excludes the planted jumps`);
const bucket = E.historyVsImpliedMove([0.07,-0.08,0,0.05,-0.05,NaN,undefined].map(simpleMove=>({simpleMove})), {move:0.05,method:'pre'});
ok(bucket.above === 1 && bucket.below === 1 && bucket.within === 3 && bucket.measured === 5, 'snapshot band counts both tails, keeps exact edges and zero inside, excludes unknown returns');
ok(E.historyVsImpliedMove(st.rows,{move:0,method:'history'})===null &&
   E.historyVsImpliedMove(st.rows,{move:0.05,method:'raw'})===null &&
   E.historyVsImpliedMove(st.rows,null)===null, 'missing, zero, and unadjusted snapshots are not presented as report-only bands');
ok(near(st.rows[0].simpleMove,B.c[st.rows[0].i0]/B.c[st.rows[0].i0-1]-1) && near(Math.expm1(st.rows[0].raw),st.rows[0].simpleMove), 'comparison uses ordinary stock percent change, not log or benchmark-relative return');
const broken = {...B,c:[...B.c]}; broken.c[st.rows[0].i0-1]=-100; broken.c[st.rows[0].i0]=-106;
const badRow = E.study(d,broken,SPY).rows[0];
ok(!Number.isFinite(badRow.simpleMove) && E.historyVsImpliedMove([badRow],{move:0.05,method:'history'}).measured===0,'invalid stock closes never become measured returns, even with a positive ratio');
const outliers = E.historyVsImpliedMove([
  {day:'2026-01-02', simpleMove:.07}, {day:'2026-04-02', simpleMove:-.08},
  {day:'2026-07-02', simpleMove:.05 + 1e-14}, {day:'2026-10-02', simpleMove:-.05},
  {day:'2026-11-02', simpleMove:NaN}, {day:'2026-12-02', simpleMove:.056}
], {move:.05,method:'history'}).outside;
ok(outliers?.length === 3 && outliers.map(x=>x.day).join(',') === '2026-04-02,2026-01-02,2026-12-02',
  'only actual outliers are listed, largest band excess first');
ok(outliers?.[0]?.move === -.08 && near(outliers[0].excess,.03) &&
  outliers?.[1]?.move === .07 && near(outliers[1].excess,.02),
  'outliers keep the signed move and an unsigned excess in percentage points');
const releaseFilters = [
 {id:'beat-down',react:-.025,surprise:{surprisePct:4}},
 {id:'beat-up',react:.03,surprise:{surprisePct:1}},
 {id:'miss-down',react:-.02,surprise:{surprisePct:-4}},
 {id:'flat',react:1e-14,surprise:{surprisePct:0}},
 {id:'gap',react:NaN,surprise:{surprisePct:2}},
 {id:'no-data',react:null}
];
const ids = (eps, side) => E.filterReleaseHistory?.(releaseFilters, eps, side).map(r=>r.id).join(',');
ok(ids('beat','below')==='beat-down', 'EPS beat and below-benchmark reaction intersect');
ok(ids('all','above')==='beat-up' && ids('all','below')==='beat-down,miss-down', 'positive and negative reactions stay separate');
ok(ids('all','flat')==='flat', 'numeric tolerance matches the follow-through bins');
ok(ids('all','unknown')==='gap,no-data' && ids('unknown','unknown')==='no-data', 'missing benchmark data is never treated as a match');
ok(ids('miss','above')==='' && ids('all','all')===releaseFilters.map(r=>r.id).join(','),'empty and reset cohorts are explicit and default order stays intact');
const csv = E.releaseHistoryCsv?.('BRK.B', [
 {filed:'2026-11-03',day:'2026-11-04',session:'after close',eps:{eps:1.5,yoy:.2},surprise:{consensus:1.25,surprisePct:20},tone:{tone:-.2,guidance:'maintained'},react:0,car3:-.01,drift:NaN,volx:2.5},
 {filed:'2026-07-29',day:'2026-07-29',session:'before open',eps:{eps:0,yoy:-.1},surprise:{consensus:0,surprisePct:NaN},react:NaN,car3:NaN,drift:.03125}
]);
const lines = csv?.trimEnd().split('\r\n');
ok(lines?.[0]?.includes('reaction_day_stock_minus_sp500_log_return_pct') && lines[0].includes('days_plus_1_to_plus_10_stock_minus_sp500_log_return_pct'),'CSV headers distinguish benchmark-relative log returns and windows');
ok(lines?.[1]==='BRK.B,2026-11-03,2026-11-04,after close,1.5,20,1.25,20,beat,-0.2,maintained,0,-1,,2.5','CSV retains zero, signed numbers, percentage scaling, and blanks');
ok(lines?.[2]==='BRK.B,2026-07-29,2026-07-29,before open,0,-10,0,,unknown,,,,,3.125,','CSV leaves missing input blank rather than assigning zero or a reaction');
const textOnly = E.releaseHistoryCsv?.('invalid!', [{filed:'not a date',session:'  =bad',tone:{guidance:'bad,field'}}]);
ok(textOnly?.split('\r\n')[1]?.split(',').length===15 && !textOnly.includes('=') && !textOnly.includes('bad') && !textOnly.includes('not a date'),'CSV does not pass arbitrary metadata through into cells');
console.log(fail ? `${fail} earnings check(s) failed` : 'Earnings event study: sessions, abnormal returns, surprises, next date and implied move checks passed');
process.exit(fail ? 1 : 0);
