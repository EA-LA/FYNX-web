'use strict';
/* Market sentiment (FYNX Fear & Greed), Market hours, News wire, SEC filings and the DES company snapshot.
 * Unit checks for the sentiment publisher, then the real Terminal scripts in Chromium with fixture data
 * (sentiment.json built by the publisher's own maths, SEC filings, financials, closes, headlines).
 * No request leaves the machine. Screenshots go to $FYNX_SHOTS when set.
 * Run: node --test scripts/test-terminal-markets-plus-e2e.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const SN = require('./refresh-sentiment.cjs');
const F = require('../backend/filings-core.cjs');

const root = path.resolve(__dirname, '..');
let chromium, webkit;
try { ({chromium, webkit} = require('playwright')); } catch { ({chromium, webkit} = require('playwright-core')); }
const executablePath = process.env.FYNX_CHROMIUM_PATH || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find(p => fs.existsSync(p));
const ORIGIN = 'https://www.fynxfinanceworld.com';
const TYPES = {'.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html'};
const NOW = Date.parse('2026-11-26T17:37:00Z'); // Thanksgiving, 12:37 PM ET
const SHOTS = process.env.FYNX_SHOTS;

/* ---------- publisher maths ---------- */
test('sma, rolling percentile and labels', () => {
  assert.deepEqual(SN.sma([1, 2, 3, 4, null, 6], 2), [null, 1.5, 2.5, 3.5, null, null]);
  const p = SN.rollingPercentile([1, 2, 3, 4, 5], 5, 3);
  assert.deepEqual(p, [null, null, 100, 100, 100], 'a new high ranks at the top of its window');
  assert.equal(SN.rollingPercentile([5, 4, 3, 2, 1], 5, 3)[4], 0);
  assert.equal(SN.rollingPercentile([2, 2, 2], 3, 3)[2], 50, 'ties sit in the middle');
  assert.deepEqual([10, 25, 44.9, 50, 55, 60, 75, 76].map(SN.label), ['Extreme fear', 'Fear', 'Fear', 'Neutral', 'Neutral', 'Greed', 'Greed', 'Extreme greed']);
  assert.equal(SN.label(null), null);
});

test('Michigan CSV parsing and breadth from members', () => {
  const csv = 'Month,YYYY,ICS_ALL\nNovember,2026,51.5\n"October",2026,53.6\nJunk,x,y\n';
  assert.deepEqual(SN.parseMichigan(csv), [['2026-10-01', 53.6], ['2026-11-01', 51.5]]);
  const dates = Array.from({length: 300}, (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86400000).toISOString().slice(0, 10));
  const up = new Map(dates.map((d, i) => [d, 100 + i])), down = new Map(dates.map((d, i) => [d, 500 - i]));
  const b = SN.breadth(dates, [...Array(30).fill(up), ...Array(30).fill(down)]);
  assert.equal(b.breadth.at(-1), 50, 'half the members are above their 50-day average');
  assert.equal(b.strength.at(-1), 0, '30 new highs minus 30 new lows');
  assert.equal(b.members, 60);
});

// Synthetic five-year price paths through the publisher's own maths: a long rally, then a sharp sell-off.
function sentimentFixture() {
  const dates = [], start = Date.UTC(2021, 10, 26); for (let t = start; dates.length < 1260; t += 86400000) { const w = new Date(t).getUTCDay(); if (w && w < 6) dates.push(new Date(t).toISOString().slice(0, 10)); }
  const n = dates.length, path0 = (f) => new Map(dates.map((d, i) => [d, f(i)]));
  const crash = i => i > n - 40 ? (i - (n - 40)) : 0;
  const spx = path0(i => 4000 * (1 + i * 0.0006 + Math.sin(i / 40) * 0.03) * (1 - crash(i) * 0.004));
  const vix = path0(i => 16 + Math.sin(i / 25) * 3 + crash(i) * 0.35), vix3m = path0(i => 18 + Math.sin(i / 30) * 2 + crash(i) * 0.12);
  const spy = path0(i => spx.get(dates[i]) / 10), ief = path0(i => 95 + i * 0.001 + crash(i) * 0.05);
  const hyg = path0(i => 75 + Math.sin(i / 50) - crash(i) * 0.04), lqd = path0(i => 108 + Math.cos(i / 60));
  const members = Array.from({length: 60}, (_, k) => path0(i => 50 + k + i * 0.02 * (k % 3 - 0.8) + Math.sin(i / (20 + k)) * 4 - crash(i) * 0.15));
  const out = SN.compute({dates, spx, vix, vix3m, spy, ief, hyg, lqd, members}), sum = SN.summarize(dates, out);
  return {version: 1, generatedAt: new Date(NOW - 3600000).toISOString(), method: 'Average of seven indicator scores; each scored by its percentile within its own trailing year.', ...sum,
    membersUsed: out.members, michigan: Array.from({length: 131}, (_, i) => [new Date(Date.UTC(2016, 1 + i, 1)).toISOString().slice(0, 10), Number((80 + Math.sin(i / 12) * 12 - i * 0.2).toFixed(1))]),
    sources: {prices: 'Yahoo Finance daily closes (fixture)', michigan: 'University of Michigan Surveys of Consumers (fixture)'}};
}
function cryptoFixture() {
  const dates = Array.from({length: 500}, (_, i) => new Date(Date.UTC(2025, 6, 15) + i * 86400000).toISOString().slice(0, 10)), mk = f => new Map(dates.map((d, i) => [d, f(i)]));
  const btc = mk(i => 60000 + i * 40 - Math.max(0, i - 440) * 300), alts = Array.from({length: 30}, (_, k) => mk(i => 10 + k + i * (k % 2 ? 0.05 : 0.01) - Math.max(0, i - 440) * (k % 3 ? 0.02 : 0.2)));
  const b = SN.cryptoBreadth(dates, btc, alts), last = b.season.length - 1;
  const fng = Array.from({length: 400}, (_, i) => [new Date(Date.UTC(2025, 9, 23) + i * 86400000).toISOString().slice(0, 10), Math.round(50 + Math.sin(i / 20) * 30)]); fng[fng.length - 1][1] = 11;
  const fl = fng.at(-1), at = n => ({date: fng.at(-1 - n)[0], score: fng.at(-1 - n)[1], label: 'Fear'});
  return {fng: {asOf: fl[0], score: 11, label: 'Extreme Fear', prev: at(1), week: at(7), month: at(30), year: at(365), history: fng, source: 'Alternative.me Crypto Fear & Greed Index'},
    season: {asOf: dates[last], value: b.season[last], label: SN.seasonLabel(b.season[last]), prev: b.season[last - 1], week: b.season[last - 7], month: b.season[last - 30], history: dates.map((d, i) => [d, b.season[i]]).filter(r => r[1] != null).slice(-365)},
    rsi: {asOf: dates[last], value: b.avgRsi[last], label: SN.rsiLabel(b.avgRsi[last]), prev: b.avgRsi[last - 1], week: b.avgRsi[last - 7], month: b.avgRsi[last - 30], history: dates.map((d, i) => [d, b.avgRsi[i]]).filter(r => r[1] != null).slice(-365)},
    coins: [{symbol: 'BTC', name: 'Bitcoin', r90: -22.2, rsi: 28.3}, {symbol: 'ETH', name: 'Ethereum', r90: -30.6, rsi: 30.1}, {symbol: 'XMR', name: 'Monero', r90: -3.4, rsi: 36.6}, {symbol: 'ZEC', name: 'Zcash', r90: 12.3, rsi: 61}],
    universe: '30 largest altcoins (fixture)'};
}
const SENT = {...sentimentFixture(), crypto: cryptoFixture()};
const CHART_BASE = {AAPL: 270, NVDA: 180, MSFT: 480, 'EURUSD=X': 1.08, 'GBPUSD=X': 1.27, 'BTC-USD': 90000, SPY: 680, QQQ: 600, 'DX-Y.NYB': 99,
  // Markets from the production reports: Meta (two share classes in SEC EDGAR), two new listings, an emerging-market pair, a coin without a Kraken book.
  META: 610, BFLR: 0.017, ANT: 82.8, 'TRY=X': 50.8, 'PEPE-USD': 0.00001};
const OPTIONS = {version: 1, generatedAt: new Date(NOW).toISOString(), source: 'Cboe delayed (fixture)', underlyings: {SPY: {symbol: 'SPY', price: 680.5, change: 1.2, changePercent: 0.18, iv30: 17.2, iv30Change: -0.4, callVolume: 1e6, putVolume: 1.3e6, putCallVolume: 1.3, callOI: 5e6, putOI: 7e6, putCallOI: 1.4, asOf: new Date(NOW).toISOString(), contracts: 9000, mostActive: [],
  expiries: [[1, 0.21, 6.1], [2, 0.19, 8.4], [7, 0.175, 15.8], [14, 0.17, 22.3], [30, 0.168, 32.5], [58, 0.172, 45.1], [86, 0.175, 55.9]].map(([dte, iv, st]) => ({date: new Date(NOW + dte * 864e5).toISOString().slice(0, 10), dte, atmStrike: 680, atmIV: iv, straddle: st, movePercent: Math.round(st / 680.5 * 1e4) / 100, maxPain: 675, callVolume: 1, putVolume: 1, callOI: 1, putOI: 1, skew25: 0.04, chain: []}))}}};

test('the publisher output has a score, look-backs and every indicator with history', () => {
  assert.ok(SENT.score >= 0 && SENT.score <= 100);
  assert.ok(SENT.score < 25, 'the sell-off reads as extreme fear: ' + SENT.score);
  assert.equal(SENT.label, SN.label(SENT.score));
  for (const k of ['prev', 'week', 'month', 'year']) assert.ok(SENT[k]?.date < SENT.asOf, k);
  assert.equal(SENT.indicators.length, 7);
  assert.ok(SENT.indicators.every(i => i.series.length > 200 && Number.isFinite(i.score)));
  assert.ok(SENT.history.length >= 500);
});

/* ---------- SEC fixtures ---------- */
const SUB = {cik: '0000320193', name: 'Apple Inc.', tickers: ['AAPL'], exchanges: ['Nasdaq'], sic: '3571', sicDescription: 'Electronic Computers', category: 'Large accelerated filer', stateOfIncorporation: 'CA', fiscalYearEnd: '0926',
  addresses: {business: {city: 'CUPERTINO', stateOrCountry: 'CA'}}, formerNames: [{name: 'APPLE COMPUTER INC', from: '1994-01-26', to: '2007-01-04'}],
  filings: {recent: {
    form: ['8-K', '10-K', '4', 'DEF 14A', '10-Q', 'SC 13G/A', 'S-8', '8-K'],
    filingDate: ['2026-10-30', '2026-10-31', '2026-10-15', '2026-01-08', '2026-08-01', '2026-02-12', '2026-03-01', '2026-07-31'],
    reportDate: ['2026-10-30', '2026-09-26', '2026-10-13', '', '2026-06-27', '', '', '2026-07-31'],
    accessionNumber: ['0000320193-26-000100', '0000320193-26-000101', '0000320193-26-000090', '0001308179-26-000010', '0000320193-26-000070', '0000930413-26-000020', '0000320193-26-000030', '0000320193-26-000060'],
    primaryDocument: ['aapl-20261030.htm', 'aapl-20260926.htm', 'xslF345X05/wk-form4.xml', 'proxy.htm', 'aapl-20260627.htm', 'sc13g.htm', 's8.htm', 'aapl-20260731.htm'],
    primaryDocDescription: ['8-K', '10-K', 'FORM 4', 'DEF 14A', '10-Q', '', 'S-8', '8-K'],
    items: ['2.02,9.01', '', '', '', '', '', '', '5.02'], size: [120000, 9800000, 4000, 2100000, 6200000, 9000, 50000, 80000]}, files: []}};
const FILINGS = {...F.recentFilings(SUB, 320193), source: 'SEC EDGAR submissions', fetchedAt: new Date(NOW).toISOString()};
const FIN = {cik: 320193, name: 'Apple Inc.', periods: ['2026-09-26', '2025-09-27'], annual: {
  '2026-09-26': {revenue: {value: 416e9}, income: {value: 112e9}, eps: {value: 7.46}, operatingCash: {value: 111e9}, capex: {value: -12.7e9}},
  '2025-09-27': {revenue: {value: 391e9}, income: {value: 94e9}, eps: {value: 6.11}}}};

test('filings core: groups, 8-K item titles and sec.gov links', () => {
  assert.equal(FILINGS.filings.length, 8);
  assert.deepEqual(FILINGS.filings.map(f => f.group), ['current', 'annual', 'insider', 'proxy', 'quarterly', 'ownership', 'registration', 'current'], 'SEC order, grouped by form');
  const eightK = FILINGS.filings.find(f => f.accession === '0000320193-26-000100');
  assert.deepEqual(eightK.items.map(i => i.code), ['2.02', '9.01']); assert.match(eightK.items[0].title, /Results of operations/i);
  assert.equal(eightK.url, 'https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/aapl-20261030.htm');
  assert.equal(FILINGS.filings.find(f => f.group === 'insider').url, null, 'a document path with folders is not linked directly');
});

/* ---------- the live Terminal ---------- */
const NEWS = cat => Array.from({length: 12}, (_, i) => ({id: `${cat}-${i}`, title: `${cat.toUpperCase()} fixture headline ${i + 1}`, url: `https://www.reuters.com/${cat}/${i}`, source: 'Reuters', publishedAt: new Date(NOW - i * 600000).toISOString(), category: cat}));
const NEWS_STUB = `window.FYNXMarketIntelligenceData = Object.freeze({publishers: [], institutions: [], officialSources: [], topics: [], categories: ['all','forex','crypto','stocks','macro','commodities','world','finance','economics','technology','politics','industries','energy','analysis'],
  getCachedHeadlines: () => null, getCachedOfficialReleases: () => null,
  loadHeadlines: async (cat) => { window.__news = (window.__news || 0) + 1; const items = Array.from({length: 12}, (_, i) => ({id: cat + '-' + i, title: cat.toUpperCase() + ' fixture headline ' + (i + 1), url: 'https://www.reuters.com/' + cat + '/' + i, source: 'Reuters', publishedAt: new Date(Date.now() - i * 600000).toISOString(), category: cat})); return {items, status: 'fresh', fetchedAt: new Date().toISOString()}; },
  loadOfficialReleases: async () => ({items: [], status: 'fresh', fetchedAt: new Date().toISOString()})});`;
const markets = () => {
  const quotes = {}, hist = p => Array.from({length: 251}, (_, k) => [new Date(Date.UTC(2025, 10, 26) + k * 86400000 * 1.45).toISOString().slice(0, 10), Number((p * (0.8 + k * 0.001)).toFixed(2))]);
  for (const [s, n, g, p, c] of [['SPY', 'SPY', 'Equity funds', 716.6, -0.3], ['AAPL', 'Apple', 'Stocks', 276.4, 0.4], ['^VIX', 'VIX', 'Volatility', 26.8, -5]]) quotes[s] = {symbol: s, name: n, group: g, price: p, changePercent: c, asOf: new Date(NOW).toISOString(), history: hist(p), vol20: 1};
  return {version: 1, generatedAt: new Date(NOW).toISOString(), source: 'fixture', quotes};
};
const equities = () => ({version: 1, generatedAt: new Date(NOW).toISOString(), indices: {sp500: ['AAPL', 'MSFT'], ndx: ['AAPL'], dow: ['AAPL']}, info: {AAPL: {n: 'Apple Inc.', sec: 'Information Technology', ind: 'Technology Hardware'}}, closes: {}, macro: null});
const scanner = () => ({version: 1, generatedAt: new Date(NOW).toISOString(), stocks: {fields: ['symbol', 'name', 'price', 'changePct', 'volume', 'marketCap', 'sector', 'industry', 'country', 'ipoYear', 'themes'], rows: [['AAPL', 'Apple Inc.', 276.4, 0.4, 4e7, 4.1e12, 'Technology', 'Computer Manufacturing', 'United States', 1980, []]]}, etfs: {rows: []}, crypto: {rows: []}});

function harness({account = false} = {}) {
  return fs.readFileSync(path.join(root, 'terminal.html'), 'utf8')
    .replace(/<!-- terminal-gate:start -->[\s\S]*?<!-- terminal-gate:end -->/, '')
    .replace(/<!-- FYNX ADSENSE VERIFICATION START -->[\s\S]*?<!-- FYNX ADSENSE VERIFICATION END -->/, '')
    .replace(/<script type="module"[^>]*><\/script>/g, m => account && m.includes('/assets/js/saved-settings.js') ? m : '')
    .replace(/<link[^>]+fonts\.(googleapis|gstatic)[^>]*>/g, '');
}
// Test account server: the real fynxAccountSync service over the in-memory database used by the backend tests.
// The signed-in test user is a verified email account (unverified password accounts cannot save; see account-sync.test.cjs).
const {FakeDB} = require('../backend/test-support/account-sync-fake-db.cjs');
const {createService} = require('../backend/account-sync-service.cjs');
function accountServer() {
  const db = new FakeDB(), service = createService({db, now: () => Date.now()});
  const server = {db, service, down: false, writes: 0, reads: 0,
    async handle(uid, payload) {
      if (server.down) return {ok: false, error: {message: 'Network error', code: 'unavailable'}};
      if (payload?.action === 'mutate') server.writes++; else server.reads++;
      try { return {ok: true, data: await service.handle(payload, {auth: uid ? {uid, token: {email_verified: true, firebase: {sign_in_provider: 'password'}}} : null})}; }
      catch (e) { return {ok: false, error: {message: e.message, code: e.code, details: e.details}}; }
    },
    async settings(uid) { const r = await service.handle({action: 'read', expectedUid: uid, domains: ['preferences']}, {auth: {uid, token: {email_verified: true, firebase: {sign_in_provider: 'password'}}}}); return r.records.find(x => x.domain === 'preferences' && x.id === 'default')?.data?.savedSettings?.keys || {}; }
  };
  return server;
}
// The browser half of account sync with only Firebase swapped out: same Store, same cache scope, same refresh triggers.
const FAKE_ACCOUNT_SYNC = `import './account-sync-core.js?v=20261115-intelligence-1';
const listeners = new Set();
export async function stableID(value) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join(''); }
export const sync = new globalThis.FynxAccountSyncCore.Store({storage: localStorage, call: async payload => { const r = await window.__acctCall(payload); if (r.ok) return r.data; const e = new Error(r.error.message); e.code = r.error.code; e.details = r.error.details; throw e; }, changed: s => listeners.forEach(fn => { try { fn(s); } catch {} })});
export const subscribe = fn => { listeners.add(fn); fn(sync); return () => listeners.delete(fn); };
export const connected = (async () => { const uid = window.__ACCT_UID || null; await sync.switchUser(uid, uid ? 'fynx.account.sync.v1.' + await stableID(uid) : null); })();
export const save = (...a) => sync.save(...a);
export const accountData = (domain, id = 'default') => sync.record(domain, id)?.data || null;
window.addEventListener('online', () => sync.refresh());
window.addEventListener('focus', () => sync.refresh());
setInterval(() => { if (!document.hidden && sync.uid && !sync.pending.length) sync.refresh(); }, 5000);`;
// Run the page clock until cond() is true in the page (account calls are real promises between ticks).
async function until(page, cond, arg, {step = 500, max = 40} = {}) {
  for (let i = 0; i < max; i++) { if (await page.evaluate(cond, arg)) return true; await page.clock.runFor(step); await new Promise(r => setTimeout(r, 30)); }
  return false;
}
const synced = page => until(page, () => window.FynxSavedSettings?.state.restored && ['synced', 'partial'].includes(window.FynxSavedSettings.state.status));

let browser;
// FYNX_BROWSER=webkit runs the same tests in WebKit (Safari's engine).
test.before(async () => { browser = process.env.FYNX_BROWSER === 'webkit' ? await webkit.launch() : await chromium.launch({executablePath, args: ['--no-sandbox']}); });
test.after(async () => { await browser?.close(); });
// Test-only membership server: FYNXPlan's test hook gets a fake 'consumerLiveWorkspace' with the given plan.
const PLAN_SHIM = `;(function(){var c=window.__PLAN;if(!c||!window.FYNXPlan||!FYNXPlan._test)return;var LIM={free:5,starter:15,plus:60,pro:null};
var svc={config:{auth:{currentUser:{uid:'u1'}}},call:async function(d){(window.__calls=window.__calls||[]).push(d);
 if(d.action==='status')return {mode:'live',tier:c.tier==='free'?null:c.tier,owner:!!c.owner};
 if(d.action==='usage'){if(d.op==='read')return {counts:{analysis:window.__used||0}};var l=LIM[c.tier];if(l!==null&&(window.__used||0)>=l)return {allowed:false,used:window.__used,limit:l};window.__used=(window.__used||0)+1;return {allowed:true,used:window.__used,limit:l,owner:!!c.owner};}
 if(d.action==='industries'){if(!(c.tier in {starter:1,plus:1,pro:1})){var e=new Error('Advanced industry analytics are part of FYNX Pro membership.');e.code='functions/permission-denied';throw e;}return c.industries;}
 return {};}};
FYNXPlan._test.set(svc,{tier:c.tier,uid:'u1',signedIn:true,verified:true,owner:!!c.owner});})();`;
// Test-only notification bridge (the real one is the account module notify-bridge.js): records what would be saved.
function fakeBridge(cfg) {
  const st = {user: cfg.user === null ? null : {uid: 'u1'}, items: cfg.items || [], followed: cfg.followed || [], rules: cfg.rules || [], prefs: cfg.prefs || {}, emits: [], read: [], allRead: [], saved: []};
  const ucb = [], icb = [], acb = [];
  const acct = () => ({followed: st.followed, rules: st.rules, prefs: st.prefs});
  window.__bridge = st;
  window.__bridgeFixture = {
    replaceItems(items) { st.items = items; icb.forEach(cb => cb(st.items)); },
    refreshAccount() { acb.forEach(cb => cb(acct())); },
    switchUser(uid) { st.user = uid ? {uid} : null; ucb.forEach(cb => cb(st.user)); }
  };
  window.FynxNotifyBridge = {
    onUser: cb => { ucb.push(cb); cb(st.user); }, onNotifications: cb => { icb.push(cb); cb(st.items); }, onAccount: cb => { acb.push(cb); cb(acct()); },
    markRead: async id => { st.read.push(id); }, markAllRead: async ids => { st.allRead.push(...ids); },
    emit: async p => { st.emits.push(p); st.items = [{id: 'n' + st.emits.length, ...p, read: false, timestamp: new Date().toISOString()}, ...st.items]; icb.forEach(cb => cb(st.items)); return {created: true}; },
    savePrefs: async p => { Object.assign(st.prefs, p); acb.forEach(cb => cb(acct())); }, requestDesktop: async () => ({permission: 'granted'}),
    terminalList: () => [...st.followed], saveTerminalList: async l => { st.saved.push(l); st.followed = l; acb.forEach(cb => cb(acct())); }
  };
}
async function boot({time = NOW, width = 1600, height = 1100, filingsDown = false, plan = null, bridge = null, url = '', phone = false, account = null, seed = null, intercept = null, init = null, blockSockets = false, timezoneId, locale} = {}) {
  const ctx = await browser.newContext({locale, timezoneId, ...(phone ? {viewport: {width, height}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'} : {viewport: {width, height}}), ...(blockSockets ? {serviceWorkers: 'block'} : {})}), page = await ctx.newPage();
  if (blockSockets) await page.routeWebSocket('**/*', ws => ws.close());
  if (account) await page.routeWebSocket('**/*', ws => ws.close());
  await page.clock.install({time: new Date(time)});
  if (bridge) await page.addInitScript(fakeBridge, bridge);
  if (init) await page.addInitScript(init);
  // Settings already on this device before the page starts (written once, before any FYNX script runs).
  if (seed) await page.addInitScript(seed => { if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v); }, seed);
  if (account) {
    // A signed-in FYNX account: the real account-sync Store in the page, the real fynxAccountSync service in the
    // test, which takes the user id from the verified auth context (here: this browser's signed-in user).
    await page.addInitScript(uid => { window.__ACCT_UID = sessionStorage.getItem('test-uid') ?? uid; if (window.__ACCT_UID) try { localStorage.setItem('fynx_auth_email', window.__ACCT_UID + '@example.com'); } catch {} }, account.uid);
    await page.exposeFunction('__acctCall', payload => page.evaluate(() => window.__ACCT_UID).then(uid => account.server.handle(uid, payload)));
  }
  if (plan) await page.addInitScript(p => { window.__FYNX_PLAN_TEST__ = true; window.__PLAN = p; window.__used = p.used || 0; }, plan);
  const json = (route, body, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  const seen = [];
  await page.route('**/*', route => {
    const url = new URL(route.request().url()); seen.push(url.href);
    if (intercept && intercept(url, route, json)) return;
    if (url.origin === ORIGIN && url.pathname === '/fn/research.js') {
      if (url.searchParams.get('action') !== 'filings') return json(route, {error: 'unknown'}, 400);
      return filingsDown ? json(route, {error: 'SEC down'}, 502) : json(route, FILINGS);
    }
    if (url.origin === ORIGIN && url.pathname === '/fn/market.js') {
      if (url.searchParams.get('op') === 'chart') {
        const sym = url.searchParams.get('symbol'); if (!CHART_BASE[sym]) return json(route, {error: 'No data'}, 404);
        (globalThis.__chartCalls ||= []).push(sym);
        const b = CHART_BASE[sym], rows = Array.from({length: 300}, (_, k) => ({date: new Date(Date.UTC(2025, 8, 1) + k * 86400000 * 1.4).toISOString().slice(0, 10), open: b, high: b * 1.01, low: b * 0.99, close: Number((b * (1 + k * 0.0004 * (sym.charCodeAt(0) % 5 - 1)) * (1 + Math.sin(k / (3 + sym.charCodeAt(1) % 7)) * 0.03 + Math.cos(k / (4 + sym.charCodeAt(0) % 5)) * 0.02)).toFixed(4))}));
        const last = rows.at(-1).close, prev = rows.at(-2).close;
        return json(route, {symbol: sym, name: {AAPL: 'Apple Inc.', NVDA: 'NVIDIA Corporation', MSFT: 'Microsoft Corporation', 'EURUSD=X': 'EUR/USD', 'GBPUSD=X': 'GBP/USD', 'BTC-USD': 'Bitcoin USD', SPY: 'SPDR S&P 500', 'DX-Y.NYB': 'US Dollar Index', QQQ: 'Invesco QQQ'}[sym] || sym, rows, price: last, changePercent: (last / prev - 1) * 100, previousClose: prev, high52: Math.max(...rows.map(r => r.close)), low52: Math.min(...rows.map(r => r.close)), currency: 'USD', exchange: 'NMS', asOf: new Date(NOW).toISOString(), type: sym.endsWith('=X') ? 'CURRENCY' : sym.endsWith('-USD') ? 'CRYPTOCURRENCY' : 'EQUITY'});
      }
      if (url.searchParams.get('op') === 'search') return json(route, {quotes: [], news: [{title: `${url.searchParams.get('q')} fixture story`, url: 'https://www.reuters.com/x', publisher: 'Reuters', publishedAt: new Date(NOW - 3600000).toISOString()}]});
      if (url.searchParams.get('op') === 'closes') {
        const syms = url.searchParams.get('symbols').split(','), dates = Array.from({length: 252}, (_, k) => new Date(Date.UTC(2025, 10, 26) + k * 86400000 * 1.45).toISOString().slice(0, 10));
        const base = s => s === 'SPY' ? 600 : 100; return json(route, {dates, series: Object.fromEntries(syms.map((s, i) => [s, dates.map((_, k) => Number((base(s) * (1 + k * (i ? 0.0005 : 0.0016) + Math.sin(k / 9) * 0.02)).toFixed(2)))]))});
      }
      return json(route, {});
    }
    if (url.origin === ORIGIN) {
      if (url.pathname === '/terminal.html') return route.fulfill({contentType: 'text/html', body: harness({account: !!account})});
      if (url.pathname === '/assets/js/account-sync.js') return route.fulfill({contentType: 'text/javascript', body: FAKE_ACCOUNT_SYNC});
      if (url.pathname === '/assets/js/market-intelligence-data.js') return route.fulfill({contentType: 'text/javascript', body: NEWS_STUB});
      if (url.pathname === '/assets/js/fynx-plan.js' && plan) return route.fulfill({contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'assets/js/fynx-plan.js'), 'utf8') + PLAN_SHIM});
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file)});
      return route.fulfill({status: 404, body: ''});
    }
    if (url.pathname.endsWith('/webResearchData')) {
      const a = url.searchParams.get('action');
      // SEC EDGAR groups share classes under one CIK ("META, METAM"); BFLR is not listed; ANT has no 10-K yet.
      if (a === 'directory') return json(route, {companies: [{symbol: 'AAPL', cik: 320193, name: 'Apple Inc.'}, {symbol: 'META, METAM', cik: 1326801, name: 'Meta Platforms, Inc.'}, {symbol: 'ANT', cik: 2130357, name: 'Anthropic, PBC'}]});
      if (a === 'financials') { const cik = Number(url.searchParams.get('cik')); if (cik === 1326801) return json(route, {...FIN, cik, name: 'Meta Platforms, Inc.'}); if (cik === 2130357) return json(route, {error: 'No supported US-GAAP annual facts were returned.'}, 404); return json(route, FIN); }
      if (a === 'filings') return filingsDown ? json(route, {error: 'down'}, 502) : json(route, FILINGS);
      return json(route, {});
    }
    if (url.pathname.endsWith('/terminal-data/sentiment.json')) return json(route, SENT);
    if (url.pathname.endsWith('/terminal-data/options.json')) return json(route, OPTIONS);
    if (url.pathname.endsWith('/terminal-data/equities.json')) return json(route, equities());
    if (url.pathname.endsWith('/terminal-data/scanner.json')) return json(route, scanner());
    if (url.pathname.endsWith('/terminal-data/markets.json')) return json(route, markets());
    return route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
  });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(ORIGIN + '/terminal.html' + (url || ''));
  await page.clock.runFor(2000);
  await page.waitForFunction(() => document.querySelector('#fx-main')?.getAttribute('aria-busy') === 'false', null, {timeout: 20000});
  return {ctx, page, errors, seen};
}
const command = async (page, text) => { await page.fill('#fx-command', text); await page.press('#fx-command', 'Enter'); await page.clock.runFor(600); };
const shot = (page, name) => SHOTS ? page.screenshot({path: path.join(SHOTS, name), fullPage: false}) : null;

test('venue status: holidays, lunch breaks, weekends, early closes and futures sessions', async () => {
  const {ctx, page} = await boot();
  const at = (code, iso) => page.evaluate(([c, t]) => { const V = window.FynxVenueStatus, s = V.state(V.find(c), Date.parse(t)); return {state: s.state, label: s.label, why: s.why || null, wait: s.next ? Math.round((s.next - Date.parse(t)) / 60000) : null}; }, [code, iso]);
  assert.deepEqual(await at('NYSE', '2026-11-26T17:37:00Z'), {state: 'closed', label: 'HOLIDAY', why: 'Thanksgiving Day', wait: 20 * 60 + 53}, 'Thanksgiving: opens Friday 9:30 ET');
  assert.deepEqual(await at('NYSE', '2026-11-27T17:00:00Z'), {state: 'open', label: 'OPEN', why: null, wait: 60}, 'Black Friday closes at 1 PM ET');
  assert.deepEqual(await at('TSE', '2026-11-25T03:00:00Z'), {state: 'lunch', label: 'LUNCH', why: null, wait: 30}, 'Tokyo lunch 11:30–12:30');
  assert.deepEqual(await at('HKEX', '2026-11-25T03:00:00Z'), {state: 'open', label: 'OPEN', why: null, wait: 60});
  assert.deepEqual(await at('HKEX', '2026-12-24T03:30:00Z'), {state: 'open', label: 'OPEN', why: null, wait: 30}, 'Christmas Eve half day ends at noon');
  assert.equal((await at('LSE', '2026-12-25T10:00:00Z')).why, 'Exchange holiday');
  assert.equal((await at('LSE', '2026-12-24T12:00:00Z')).wait, 30, 'LSE half day closes 12:30');
  assert.deepEqual(await at('XETRA', '2026-11-28T12:00:00Z').then(s => [s.label, s.wait]), ['WEEKEND', 44 * 60], 'Saturday noon UTC → Monday 9:00 Berlin');
  assert.equal((await at('TADAWUL', '2026-11-29T08:00:00Z')).state, 'open', 'Saudi Exchange trades on Sunday');
  assert.deepEqual(await at('CME', '2026-11-25T22:30:00Z').then(s => [s.state, s.label, s.wait]), ['lunch', 'DAILY PAUSE', 30], 'Globex daily pause 4–5 PM CT');
  assert.equal((await at('CME', '2026-11-29T23:30:00Z')).state, 'open', 'Sunday evening open');
  assert.equal((await at('CME', '2026-11-28T15:00:00Z')).label, 'WEEKEND');
  assert.deepEqual(await at('NYSE', '2026-03-09T13:30:00Z').then(s => [s.label, s.wait]), ['OPEN', 390], 'after the US clocks change, 9:30 EDT is 13:30 UTC');
  await ctx.close();
});

test('HOURS page: every venue with live status, local time and a ticking countdown', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'HOURS');
  await page.waitForSelector('.mkh-card');
  const n = await page.$$eval('.mkh-card', c => c.length); assert.equal(n, 38, 'stock exchanges, futures venues and FX sessions');
  const card = code => page.$$eval('.mkh-card', (cs, c) => { const x = cs.find(k => k.querySelector('.mkh-n b').textContent === c); return x && {s: x.dataset.s, t: x.textContent.replace(/\u2060/g, '')}; }, code);
  const nyse = await card('NYSE');
  assert.equal(nyse.s, 'closed'); assert.match(nyse.t, /THANKSGIVING DAY/); assert.match(nyse.t, /09:30–16:00 local/); assert.match(nyse.t, /Opens in20h 5[23]m \d\ds/); assert.match(nyse.t, /12:37/);
  assert.match((await card('TSE')).t, /09:00–11:30 · 12:30–15:30 local/);
  assert.equal((await card('CME')).s, 'open');
  const before = (await card('LSE')).t; await page.clock.runFor(5000); const after = (await card('LSE')).t;
  assert.notEqual(before, after, 'countdown ticks'); assert.match(after, /Opens in14h 2[12]m \d\ds/);
  assert.match(await page.textContent('.mkh-sum'), /of \d+ stock exchanges open now/);
  assert.match(await page.textContent('.pg-note'), /Holiday calendars applied/);
  await shot(page, 'hours.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('SENTIMENT page and FNG panel: Fear & Greed score, last 30 sessions, look-backs, history and every indicator', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'SENTIMENT');
  await page.waitForSelector('.fg-gauge');
  const g = await page.textContent('.fg-gauge');
  assert.match(g, new RegExp('^' + Math.round(SENT.score) + 'EXTREME FEAR'));
  assert.match(g, /PREV CLOSE.*1 WEEK AGO.*1 MONTH AGO.*1 YEAR AGO/);
  assert.equal(await page.$$eval('.fg-topgrid .fg-30s span', s => s.length), 30);
  assert.equal(await page.$$eval('.fg-topgrid + .fg-grid .fg-card', c => c.length), 8, 'seven indicators + Michigan');
  assert.ok(await page.$('.cr-sec'), 'crypto sentiment follows on the same page');
  assert.match(await page.textContent('.fg-topgrid + .fg-grid'), /MARKET MOMENTUM.*STOCK PRICE STRENGTH.*STOCK PRICE BREADTH.*MARKET VOLATILITY.*VOLATILITY TERM STRUCTURE.*SAFE HAVEN DEMAND.*JUNK BOND DEMAND.*CONSUMER SENTIMENT · MICHIGAN/);
  const lines1y = await page.$$eval('.fg-topgrid svg line[stroke]', l => l.length);
  await page.click('.fg-topgrid .pg-tabs >> text=1M'); await page.clock.runFor(100);
  const lines1m = await page.$$eval('.fg-topgrid svg line[stroke]', l => l.length);
  assert.ok(lines1m < lines1y, `1M draws fewer segments (${lines1m} < ${lines1y})`);
  await page.click('.fg-topgrid .pg-tabs >> text=1Y'); await page.clock.runFor(100);
  assert.match(await page.textContent('.pg-note'), /not a third-party gauge/);
  await shot(page, 'sentiment.png');
  // The FNG panel sits on the DASHBOARD desk.
  await page.click('.fx-page-close').catch(() => {}); await page.keyboard.press('Escape'); await page.clock.runFor(300);
  await page.click('#fx-deskbar-list >> text=DASHBOARD'); await page.clock.runFor(1500);
  await page.waitForSelector('#b-fng .fg-gauge');
  assert.match(await page.textContent('#b-fng'), /EXTREME FEAR.*Market momentum/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('WIRE: four headline columns, each with its own category, remembered', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'WIRE');
  await page.waitForSelector('.nw-col .fx-hrow');
  assert.deepEqual(await page.$$eval('.nw-sel', s => s.map(x => x.value)), ['all', 'stocks', 'crypto', 'forex']);
  await page.waitForFunction(() => document.querySelectorAll('.nw-col')[1]?.textContent.includes('STOCKS fixture headline 1'));
  assert.match(await page.$$eval('.nw-col', c => c[2].textContent), /CRYPTO fixture headline 1/);
  await page.waitForFunction(() => document.querySelectorAll('.nw-col')[0]?.textContent.includes('ALL fixture headline 1'));
  await page.selectOption('.nw-col >> nth=3 >> select', 'energy'); await page.clock.runFor(300);
  await page.waitForFunction(() => document.querySelectorAll('.nw-col')[3]?.textContent.includes('ENERGY fixture headline'));
  assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('fx-term-wire-cats'))[3]), 'energy');
  const calls = await page.evaluate(() => window.__news); await page.clock.runFor(121000);
  assert.ok(await page.evaluate(() => window.__news) > calls, 'columns refresh every two minutes');
  await shot(page, 'wire.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('WIRE: a slow previous category cannot overwrite the selected column', async () => {
  const delayed = NEWS_STUB.replace('const items = Array.from',
    "if (cat === 'energy') await new Promise(resolve => { window.__releaseWireEnergy = resolve; }); const items = Array.from");
  for (const width of [1365, 390]) {
    const {ctx, page, errors} = await boot({width, height: 900, phone: width === 390, intercept(url, route) {
      if (url.origin !== ORIGIN || url.pathname !== '/assets/js/market-intelligence-data.js') return false;
      route.fulfill({contentType: 'text/javascript', body: delayed});
      return true;
    }});
    try {
      await command(page, 'WIRE');
      const col = page.locator('.nw-col').nth(3);
      const select = col.getByRole('combobox', {name: 'Column 4 category'});
      await col.getByText('FOREX fixture headline 1', {exact: true}).waitFor();
      await select.selectOption('energy');
      await page.waitForFunction(() => typeof window.__releaseWireEnergy === 'function');
      assert.match(await col.locator('.nw-st').textContent(), /Loading/);
      const beforeSwitch = await col.locator('.nw-list').textContent();
      await select.selectOption('technology');
      await col.getByText('TECHNOLOGY fixture headline 1', {exact: true}).waitFor();
      await page.evaluate(() => { window.__releaseWireEnergy(); });
      await page.clock.runFor(300);
      assert.equal(await select.inputValue(), 'technology');
      const finalRows = await col.locator('.nw-list').textContent();
      assert.deepEqual({
        foreignRowsWhileLoading: /FOREX fixture/.test(beforeSwitch),
        currentCategory: /TECHNOLOGY fixture headline 1/.test(finalRows),
        staleResponse: /ENERGY fixture/.test(finalRows),
      }, {foreignRowsWhileLoading: false, currentCategory: true, staleResponse: false});
      assert.match(await page.locator('.nw-col').nth(1).locator('.nw-list').textContent(), /STOCKS fixture headline 1/);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

for (const width of [1365, 390]) for (const destination of ['Tech', 'Official']) {
  test(`Terminal NEWS: a slow desk cannot replace ${destination} at ${width}px`, async () => {
    const slow = NEWS_STUB.replace('const items = Array.from',
      "if (cat === 'energy') await new Promise(resolve => { window.__releaseNewsEnergy = resolve; }); const items = Array.from");
    const {ctx, page, errors} = await boot({width, height: 900, phone: width === 390, blockSockets: true, intercept(url, route) {
      if (url.origin !== ORIGIN || url.pathname !== '/assets/js/market-intelligence-data.js') return false;
      route.fulfill({contentType: 'text/javascript', body: slow});
      return true;
    }});
    try {
      await command(page, 'NEWS STOCKS');
      const panel = page.locator('#fx-page-body'), list = panel.locator('.pg-list');
      await list.getByText('STOCKS fixture headline 1', {exact: true}).waitFor();
      await panel.getByRole('button', {name: 'Energy', exact: true}).click();
      await page.waitForFunction(() => typeof window.__releaseNewsEnergy === 'function');
      assert.match(await list.textContent(), /Loading headlines/);
      await panel.getByRole('button', {name: destination, exact: true}).click();
      const expected = destination === 'Tech' ? 'TECHNOLOGY fixture headline 1' : 'No official releases in the current feed.';
      await list.getByText(expected, {exact: true}).waitFor();
      await page.evaluate(() => window.__releaseNewsEnergy());
      await page.clock.runFor(400);
      assert.equal(await panel.getByRole('button', {name: destination, exact: true}).getAttribute('aria-pressed'), 'true');
      assert.match(await list.textContent(), new RegExp(expected));
      assert.doesNotMatch(await list.textContent(), /ENERGY fixture headline/);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test('Terminal NEWS: a slow headline search cannot replace a newly chosen desk', async () => {
  const slow = NEWS_STUB.replace('const items = Array.from',
    "if (cat === 'economics') await new Promise(resolve => { window.__releaseNewsSearch = resolve; }); const items = Array.from");
  const {ctx, page, errors} = await boot({width: 390, phone: true, blockSockets: true, intercept(url, route) {
    if (url.origin !== ORIGIN || url.pathname !== '/assets/js/market-intelligence-data.js') return false;
    route.fulfill({contentType: 'text/javascript', body: slow});
    return true;
  }});
  try {
    await command(page, 'NEWS AAPL');
    await page.waitForFunction(() => typeof window.__releaseNewsSearch === 'function');
    const panel = page.locator('#fx-page-body'), list = panel.locator('.pg-list');
    await panel.getByRole('button', {name: 'Crypto', exact: true}).click();
    await list.getByText('CRYPTO fixture headline 1', {exact: true}).waitFor();
    await page.evaluate(() => window.__releaseNewsSearch());
    await page.clock.runFor(400);
    assert.match(await list.textContent(), /CRYPTO fixture headline 1/);
    assert.doesNotMatch(await list.textContent(), /No headlines mention/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('FILINGS: company identity, form tabs, 8-K items and sec.gov links; offline is reported plainly', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'FILINGS AAPL');
  await page.waitForSelector('.fl-table');
  const ident = await page.$$eval('dl.fx-kv', d => d.map(x => x.textContent).join('|'));
  assert.match(ident, /Apple Inc\..*Electronic Computers \(SIC 3571\).*CUPERTINO, CA.*September 26.*Large accelerated filer.*320193/s);
  assert.equal(await page.$$eval('.fl-table tr', r => r.length - 1), 8);
  assert.match(await page.textContent('.fl-bar'), /ALL 8.*10-K 1.*10-Q 1.*8-K 2.*PROXY 1.*INSIDER 1/);
  await page.click('.fl-bar >> text=/^8-K 2/'); await page.clock.runFor(100);
  const rows = await page.$$eval('.fl-table tr', r => r.slice(1).map(x => x.textContent));
  assert.equal(rows.length, 2); assert.match(rows[0], /2026-10-30.*8-K.*2\.02 Results of operations · 9\.01 Financial statements and exhibits/);
  const href = await page.$eval('.fl-table a.fx-chip', a => [a.href, a.target, a.rel]);
  assert.deepEqual(href, ['https://www.sec.gov/Archives/edgar/data/320193/000032019326000100/aapl-20261030.htm', '_blank', 'noopener noreferrer']);
  await page.click('.fl-bar >> text=/^ALL/'); await page.clock.runFor(100);
  await page.fill('.fl-bar input', 'proxy'); await page.clock.runFor(100);
  assert.equal(await page.$$eval('.fl-table tr', r => r.length - 1), 1);
  await shot(page, 'filings.png');
  assert.deepEqual(errors, []);
  await ctx.close();
  const down = await boot({filingsDown: true});
  await command(down.page, 'FILINGS AAPL');
  await down.page.waitForFunction(() => /SEC EDGAR is not answering/.test(document.body.textContent));
  await command(down.page, 'FILINGS ZZZZ');
  await down.page.waitForFunction(() => /ZZZZ is not an SEC-registered company/.test(document.body.textContent));
  await down.ctx.close();
});

test('DES company snapshot: tags, performance vs S&P 500, financial overview from the 10-K, filings link', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'DES AAPL');
  await page.waitForSelector('.cs-stats');
  await page.waitForSelector('.cs-leg');
  const tags = await page.$$eval('.cs-tags span', s => s.map(x => x.textContent));
  assert.deepEqual(tags, ['Technology', 'Computer Manufacturing', 'S&P 500', 'Nasdaq-100', 'Dow 30', 'SIC · Electronic Computers', 'CUPERTINO, CA', 'FY ends Sep 26']);
  assert.match(await page.textContent('.cs-leg'), /AAPL \+\d+\.\d%S&P 500 \(SPY\) \+\d+\.\d%Ahead by/);
  assert.equal(await page.$$eval('.cs-card polyline', p => p.length), 2);
  const ov = await page.textContent('.cs-ov');
  assert.match(ov, /REVENUE\$416\.00B10\.1% of market value/); assert.match(ov, /Market value\$4\.10T/); assert.match(ov, /NET INCOME\$112\.00B26\.9% net margin · 2\.7% earnings yield/);
  const stats = await page.textContent('.cs-stats');
  assert.match(stats, /P\/E \(10-K EPS\)37\.1×/); assert.match(stats, /Price \/ sales9\.9×/); assert.match(stats, /Free cash flow\$98\.30B/); assert.match(stats, /FCF yield2\.4%/);
  assert.match(await page.textContent('.cs-sec'), /Fiscal year ended 2026-09-26, from the 10-K on SEC EDGAR/);
  await page.click('.cs-sec >> text=1Y').catch(() => {});
  await page.click('.cs-sec >> text=5Y'); await page.clock.runFor(400); await page.waitForSelector('.cs-leg');
  assert.equal(await page.evaluate(() => localStorage.getItem('fx-term-cs-span')), '5y');
  await page.locator('.cs-sec').scrollIntoViewIfNeeded(); await shot(page, 'des-snapshot.png');
  await page.click('.cs-sec >> text=SEC filings ▸'); await page.clock.runFor(500);
  await page.waitForSelector('.fl-table');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('Edit: rows are not capped at 28 boxes and "+ All panels" fits every panel on one desk', async () => {
  const {ctx, page, errors} = await boot();
  await page.click('#fx-edit'); await page.clock.runFor(300);
  const info = () => page.evaluate(() => ({boxes: document.querySelectorAll('#fx-main > section.tp').length, panels: document.querySelectorAll('#fx-main > section.tp:not(.tp-empty)').length}));
  const start = await info();
  for (let i = 0; i < 6; i++) { await page.click('#fx-ed-row'); await page.clock.runFor(200); }
  const grown = await info();
  assert.equal(grown.boxes, start.boxes + 36, 'six more rows: past the old 28-box limit');
  assert.ok(grown.boxes > 28);
  await page.click('#fx-ed-all'); await page.clock.runFor(1500);
  const all = await info();
  console.log('panels placed', all.panels, 'boxes', all.boxes);
  assert.ok(all.panels >= 60, `every panel placed: ${all.panels}`);
  assert.equal(new Set(await page.$$eval('#fx-main > section.tp:not(.tp-empty)', s => s.map(x => x.id))).size, all.panels, 'no duplicates');
  assert.match(await page.textContent('#fx-say, .fx-say, body'), /Added \d+ panels|Every panel/);
  await page.click('#fx-ed-all'); await page.clock.runFor(300);
  assert.equal((await info()).panels, all.panels, 'a second click adds nothing');
  // The layout survives a reload.
  await page.click('#fx-ed-done'); await page.reload(); await page.clock.runFor(2000);
  await page.waitForFunction(() => document.querySelector('#fx-main')?.getAttribute('aria-busy') === 'false', null, {timeout: 20000});
  assert.equal((await info()).panels, all.panels);
  await shot(page, 'all-panels.png');
  assert.deepEqual(errors.filter(e => !/ResizeObserver/.test(e)), []);
  await ctx.close();
});

test('crypto sentiment: RSI, altcoin season and the Alternative.me parser', () => {
  assert.equal(SN.rsi(Array.from({length: 30}, (_, i) => i)).at(-1), 100);
  const z = SN.rsi(Array.from({length: 60}, (_, i) => 100 + (i % 2 ? 1 : -1))).at(-1); assert.ok(z > 45 && z < 55);
  const d = Array.from({length: 120}, (_, i) => String(i)), btc = new Map(d.map((x, i) => [x, 100 + i])), up = new Map(d.map((x, i) => [x, 100 + i * 3])), dn = new Map(d.map((x, i) => [x, 100 + i * 0.5]));
  assert.equal(SN.cryptoBreadth(d, btc, [...Array(15).fill(up), ...Array(5).fill(dn)]).season.at(-1), 75);
  assert.deepEqual([80, 50, 10].map(SN.seasonLabel), ['Altcoin season', 'Neither', 'Bitcoin season']);
  assert.deepEqual(SN.parseCryptoFng({data: [{value: '11', value_classification: 'Extreme Fear', timestamp: '1764115200'}]}), [['2025-11-26', 11, 'Extreme Fear']]);
  const fields = ['id', 'symbol', 'name', 'price', 'change1h', 'change24h', 'change7d', 'marketCap', 'volume', 'rank', 'fromATH', 'categories'], row = (s, n, r, c = []) => [s.toLowerCase(), s, n, 1, 0, 0, 0, 1, 1, r, 0, c];
  assert.deepEqual(SN.coinUniverse({crypto: {fields, rows: [row('USDT', 'Tether', 3, ['stable']), row('WBTC', 'Wrapped Bitcoin', 9), row('STETH', 'Lido Staked Ether', 7), row('ETH', 'Ethereum', 2), row('BTC', 'Bitcoin', 1), row('STX', 'Stacks', 40)]}}).map(c => c.symbol), ['BTC', 'ETH', 'STX']);
});

test('CSENT and CFNG: crypto Fear & Greed, Altcoin Season, average RSI and the coin board; also on SENTIMENT', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'CSENT');
  await page.waitForSelector('.cr-grid');
  const t = await page.textContent('.cr-grid');
  assert.match(t, /CRYPTO FEAR & GREED11EXTREME FEAR/); assert.match(t, /ALTCOIN SEASON INDEX\d+/); assert.match(t, /AVERAGE CRYPTO RSI\d+\.\d/);
  assert.equal(await page.$$eval('.cr-sec .fg-grid .fg-card', c => c.length), 3);
  assert.deepEqual(await page.$$eval('.cr-bar span', s => s.map(x => x.textContent)), ['ZEC', 'XMR', 'BTC', 'ETH']);
  await shot(page, 'crypto-sentiment.png');
  await command(page, 'SENTIMENT'); await page.waitForSelector('.cr-sec');
  await page.click('.fx-page-close').catch(() => {}); await page.keyboard.press('Escape'); await page.clock.runFor(300);
  await page.click('#fx-deskbar-list >> text=CRYPTO'); await page.clock.runFor(1500);
  await page.waitForSelector('#b-cfng .cr-card');
  assert.match(await page.textContent('#b-cfng'), /CRYPTO FEAR & GREED.*ALTCOIN SEASON.*AVERAGE CRYPTO RSI/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('OPTIONS: expected move table and cone from the straddles', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'GO OPTIONS');
  await page.waitForSelector('.em-table'); await page.waitForSelector('.em-sec polygon');
  const rows = await page.$$eval('.em-table tr', r => r.slice(1).map(x => [...x.children].map(c => c.textContent)));
  assert.equal(rows.length, 7);
  assert.deepEqual(rows[2].slice(1), ['7', '$15.80', '±15.80 · 2.32%', '664.70', '696.30', '17.5%', '±' + (680.5 * 0.175 * Math.sqrt(7 / 365)).toFixed(2)]);
  assert.equal(await page.$$eval('.em-sec polygon', p => p.length), 2, 'straddle and IV ranges');
  assert.match(await page.textContent('.em-sec .cs-leg'), /Straddle ±6\.10/);
  await page.locator('.em-sec').scrollIntoViewIfNeeded(); await shot(page, 'expected-move.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

const BANK_PATH = '/assets/data/macro/central-banks.json';
const BANK_SNAPSHOT = {banks: [
  {short:'Fed',name:'Federal Reserve',currency:'USD',area:'US',decisions:[]},
  {short:'ECB',name:'European Central Bank',currency:'EUR',area:'XM',decisions:[]}
]};

test('Terminal route history: changing an options or bank tab preserves its parent after reload', async () => {
  for (const width of [1365, 390]) {
    const phone = width === 390;
    const {ctx, page, errors} = await boot({width, height: 900, phone, url: '?desk=stocks', intercept(url, route, json) {
      if (url.pathname === BANK_PATH) { json(route, BANK_SNAPSHOT); return true; }
      if (!url.pathname.endsWith('/terminal-data/options.json')) return false;
      json(route, {...OPTIONS, underlyings: {...OPTIONS.underlyings, AAPL: {...OPTIONS.underlyings.SPY, symbol: 'AAPL'}}});
      return true;
    }});
    try {
      const activate = control => phone ? control.tap() : control.press('Enter');
      async function verifyRoute({parent, original, selected, tab, title, crumb}) {
        assert.equal(new URL(page.url()).hash, original);
        const entries = await page.evaluate(() => history.length);
        await activate(page.locator('#fx-page-body').getByRole('button', {name: tab, exact: true}).first());
        assert.equal(new URL(page.url()).hash, selected);
        assert.equal(await page.evaluate(() => history.length), entries, 'switching tabs replaces rather than pushes');
        const storedRoutes = await page.evaluate(() => history.state.fxRoutes.map(entry => entry[0]));
        await page.reload();
        await page.clock.runFor(2000);
        await page.locator('#fx-page-name').getByText(title, {exact: true}).waitFor({state: 'visible'});
        const breadcrumbs = await page.locator('#fx-page-crumbs .pg-crumb').allTextContents();
        await activate(page.locator('#fx-page-back'));
        await page.waitForFunction(previous => location.hash !== previous, selected);
        assert.deepEqual({storedRoutes, hasParent: breadcrumbs.includes(crumb), back: new URL(page.url()).hash},
          {storedRoutes: [parent, selected], hasParent: true, back: parent});
        assert.equal(new URL(page.url()).searchParams.get('desk'), 'stocks');
        await page.goForward();
        await page.waitForFunction(hash => location.hash === hash, selected);
        await page.locator('#fx-page-name').getByText(title, {exact: true}).waitFor({state: 'visible'});
        await activate(page.locator('#fx-page-close'));
        await page.waitForFunction(() => !location.hash);
      }
      await command(page, 'DES AAPL');
      await activate(page.locator('#fx-page-body').getByRole('button', {name: 'Options ▸', exact: true}));
      await verifyRoute({parent: '#des/AAPL', original: '#options/AAPL', selected: '#options/SPY', tab: 'SPY', title: 'SPY options', crumb: 'Security AAPL'});
      await command(page, 'HELP');
      await command(page, 'CB FED');
      await verifyRoute({parent: '#help', original: '#cb/Fed', selected: '#cb/ECB', tab: 'ECB', title: 'European Central Bank', crumb: 'Help'});
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

for (const width of [1365, 390]) test('Terminal central bank schedule can recover on the same route at '+width, async () => {
  let attempts=0;
  const {ctx,page,errors}=await boot({width,phone:width===390,blockSockets:true,intercept(url,route,json){
    if(url.pathname!==BANK_PATH)return false;
    attempts++;
    if(attempts===1)json(route,{error:'temporarily unavailable'},503);
    else if(attempts===2)json(route,{banks:[]});
    else json(route,BANK_SNAPSHOT);
    return true;
  }});
  try {
    await command(page,'HELP');
    await command(page,'CB ECB');
    assert.equal(new URL(page.url()).hash,'#cb/ECB','a supported command still opens its route without the snapshot');
    const retry=page.getByRole('button',{name:'Retry schedule'});
    const status=page.locator('#fx-page-body').getByRole('status');
    await status.getByText('The central bank schedule is unavailable right now.',{exact:true}).waitFor({timeout:4000});
    const length=await page.evaluate(()=>history.length);
    await (width===390?retry.tap():retry.press('Enter'));
    await page.waitForFunction(() => document.querySelector('#fx-page-body [role="status"]')?.textContent === 'The central bank schedule is unavailable right now.');
    assert.equal(attempts,2,'an empty response is not a successful refresh');
    await (width===390?retry.tap():retry.press('Enter'));
    await page.locator('#fx-page-name').getByText('European Central Bank',{exact:true}).waitFor({timeout:4000});
    assert.equal(attempts,3);
    assert.equal(new URL(page.url()).hash,'#cb/ECB');
    assert.equal(await page.evaluate(()=>history.length),length);
    assert.equal(await retry.count(),0);
    assert.equal(await page.locator('#fx-page-crumbs .pg-crumb').getByText('Help',{exact:true}).count(),1);
    await (width===390?page.locator('#fx-page-back').tap():page.locator('#fx-page-back').press('Enter'));
    await page.waitForFunction(()=>location.hash==='#help');
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
});

test('Terminal central bank route never substitutes a different bank for a missing bank',async()=>{
 const {ctx,page}=await boot({url:'#cb/ECB',blockSockets:true,intercept(url,route,json){
  if(url.pathname!==BANK_PATH)return false;
  json(route,{banks:[BANK_SNAPSHOT.banks[0]]});return true;
 }});
 try{
  assert.equal(new URL(page.url()).hash,'#cb/ECB');
  await page.locator('#fx-page-body').getByText('This central bank is not in the current schedule.',{exact:true}).waitFor({timeout:4000});
  assert.equal(await page.locator('#fx-page-name').getByText('Federal Reserve',{exact:true}).count(),0);
  await page.locator('#fx-page-body').getByRole('button',{name:'FED',exact:true}).click();
  assert.equal(new URL(page.url()).hash,'#cb/Fed');
  assert.equal(await page.locator('#fx-page-name').getByText('Federal Reserve',{exact:true}).count(),1);
 }finally{await ctx.close();}
});

/* ---------- membership: free vs Pro vs owner ---------- */
const IA = require('../backend/industry-analytics.cjs');
function industriesFixture() {
  const syms = [], info = {}, closes = {}, rows = [];
  [['Information Technology', 'Semiconductors', 1.6], ['Information Technology', 'Systems Software', 1.2], ['Energy', 'Integrated Oil & Gas', 0.8], ['Utilities', 'Electric Utilities', 1.0], ['Financials', 'Diversified Banks', 1.1]].forEach(([sec, ind, drift], g) => { for (let k = 0; k < 5; k++) { const s = `S${g}${k}`; syms.push(s); info[s] = {n: s, sec, ind};
    const w = Array.from({length: 53}, (_, i) => 100 * (1 + (drift - 1) * i / 52) * (1 + Math.sin(i / 5 + k) * 0.01)), d = Array.from({length: 23}, (_, i) => w[52] * (1 + (drift - 1) * (i - 22) / 250 * (g % 2 ? -1 : 1)));
    closes[s] = {p: d[22], c: 0.1, d, w, y0: w[0]}; rows.push([s, s, d[22], 0.1, 1, 1e10 * (k + 1), sec, ind]); } });
  const m = IA.membersFrom({indices: {sp500: syms}, info, closes}, {stocks: {fields: ['symbol', 'name', 'price', 'changePct', 'volume', 'marketCap', 'sector', 'industry'], rows}});
  const r = IA.compute(m, {group: 'industry'});
  return {level: 'industry', asOf: new Date(NOW).toISOString(), generatedAt: new Date(NOW).toISOString(), benchmark: r.benchmark, groups: r.groups, method: 'Relative strength (fixture).', sources: 'fixture'};
}
const usageCharges = page => page.evaluate(() => (window.__calls || []).filter(c => c.action === 'usage' && c.op === 'charge'));

test('free member: OVERVIEW and HMAP never use an allowance; INDUSTRIES table free, advanced analytics locked', async () => {
  const {ctx, page, errors} = await boot({plan: {tier: 'free'}});
  for (let i = 0; i < 4; i++) { await command(page, 'OVERVIEW'); await page.waitForSelector('.ov-card'); await command(page, 'HMAP'); await page.clock.runFor(300); }
  assert.deepEqual(await usageCharges(page), [], 'OVERVIEW and HMAP are completely free');
  assert.equal(await page.$('.fxp-lock'), null);
  await command(page, 'INDUSTRIES');
  await page.waitForSelector('.ind-table');
  await page.waitForSelector('.ia-lock');
  assert.match(await page.textContent('.ia-lock'), /Advanced industry analytics are part of FYNX Pro/);
  assert.equal(await page.$('.ia-table'), null, 'no advanced results without membership');
  assert.deepEqual(await usageCharges(page), [], 'the basic industries table uses no allowance');
  await shot(page, 'industries-free.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('DOM follows the Order Flow allowance: counted per day on the server, blocked when used up', async () => {
  const {ctx, page} = await boot({plan: {tier: 'free'}});
  await command(page, 'DOM'); await page.clock.runFor(500);
  const charges = await usageCharges(page);
  assert.equal(charges.length, 1); assert.equal(charges[0].cat, 'analysis'); assert.match(charges[0].key, /^Depth of market\|/);
  assert.equal(await page.$('.fxp-lock'), null);
  await ctx.close();
  const used = await boot({plan: {tier: 'free', used: 5}});
  await command(used.page, 'DOM'); await used.page.clock.runFor(500);
  await used.page.waitForSelector('.fxp-lock');
  assert.match(await used.page.textContent('.fxp-lock'), /Depth of market is ready/);
  await command(used.page, 'ORDERFLOW'); await used.page.clock.runFor(500);
  assert.match(await used.page.textContent('.fxp-lock'), /Live order flow is ready/, 'same allowance as Order Flow');
  await used.ctx.close();
});

test('Pro member: advanced industry analytics with rotation map and ranked table', async () => {
  const {ctx, page, errors} = await boot({plan: {tier: 'plus', industries: industriesFixture()}});
  await command(page, 'INDUSTRIES');
  await page.waitForSelector('.ia-table');
  assert.equal(await page.$$eval('.ia-table tr', r => r.length - 1), 5);
  assert.equal(await page.$$eval('.ia-map circle', c => c.length), 5);
  assert.match(await page.textContent('.ia-sum'), /LEADING.*IMPROVING.*WEAKENING.*LAGGING/);
  assert.equal(await page.$eval('.ia-table tr:nth-child(2) th', t => t.textContent), 'Semiconductors');
  await page.locator('.ia-sec').scrollIntoViewIfNeeded(); await shot(page, 'industries-pro.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('FYNX owner: lifetime unlimited badge, no limits on DOM/Order Flow, every premium page opens', async () => {
  const {ctx, page, errors} = await boot({plan: {tier: 'pro', owner: true, used: 10000, industries: industriesFixture()}});
  await page.waitForSelector('#fx-plan.owner');
  assert.match(await page.textContent('#fx-plan'), /FYNX OWNER ∞/);
  assert.equal(await page.getAttribute('#fx-plan', 'title'), 'FYNX Owner — Lifetime Unlimited Access');
  for (const c of ['DOM', 'ORDERFLOW', 'OVERVIEW', 'HMAP', 'FILINGS AAPL', 'SENTIMENT', 'CSENT', 'HOURS', 'WIRE', 'VCLUST', 'ISEAS', 'BTEST', 'FCAST', 'OPTLAB', 'EARNPREV', 'COMPLY', 'FACTORLOOP', 'VALUE']) { await command(page, c); await page.clock.runFor(400); assert.equal(await page.$('.fxp-lock'), null, c + ' is open'); assert.equal(await page.$('.fxp-dlg'), null, c + ' shows no paywall'); }
  await command(page, 'INDUSTRIES'); await page.waitForSelector('.ia-table');
  const charged = await usageCharges(page); assert.ok(charged.length >= 8, 'premium pages still record usage on the server'); 
  await page.click('#fx-plan'); await page.clock.runFor(200);
  assert.equal(await page.$('.fxp-dlg'), null, 'the owner is never sent to checkout');
  assert.deepEqual(errors, []);
  await ctx.close();
});

/* ---------- Global Market Focus: ALL · FOCUS · COMPARE ---------- */
const mode = page => page.$$eval('#fx-modebar .fx-mode', b => b.map(x => x.textContent + (x.classList.contains('on') ? '*' : '')).join(' '));
const boxes = page => page.$$eval('#fx-main > section.tp', s => s.map(x => x.id.replace('tp-', '')));

test('FOCUS: typing a ticker turns every box to it; ✕ returns to ALL with the desk layout intact', async () => {
  const {ctx, page, errors} = await boot();
  assert.deepEqual(await page.evaluate(() => window.__fynxPanelCollisions), [], 'no two features share a panel id');
  const allBoxes = await boxes(page);
  assert.equal(await mode(page), 'ALL* FOCUS COMPARE');
  await command(page, 'AAPL'); await page.clock.runFor(1500);
  assert.equal(await mode(page), 'ALL FOCUS* COMPARE');
  assert.match(new URL(page.url()).search, /sym=AAPL/);
  const fb = await boxes(page); assert.ok(fb.includes('squote') && fb.includes('snews') && fb.includes('srisk'), 'market boxes');
  await page.waitForFunction(() => /AAPL/.test(document.querySelector('#t-squote')?.textContent || ''));
  assert.match(await page.textContent('#fx-deskbar-note'), /Every box shows AAPL/);
  // Thanksgiving: the quote says it is delayed and that the US market is closed (holiday), never 'live'.
  assert.match(await page.textContent('#b-squote .fx-sqasof'), /^Delayed/);
  assert.equal(await page.textContent('#b-squote .fx-sess'), 'CLOSED'); assert.match(await page.getAttribute('#b-squote .fx-sess', 'title'), /US market (closed|holiday)/i);
  assert.match(await page.textContent('#fx-live'), /FEEDS \d+\/\d+ · DELAYED/); assert.doesNotMatch(await page.textContent('#fx-live'), /LIVE/);
  assert.match(await page.textContent('#t-earn'), /Earnings · AAPL/, 'earnings filtered to the focus');
  await page.click('#fx-symchip .fx-symx:last-child'); await page.clock.runFor(800);
  assert.equal(await mode(page), 'ALL* FOCUS COMPARE');
  assert.deepEqual(await boxes(page), allBoxes, 'ALL workspace restored exactly');
  assert.doesNotMatch(page.url(), /sym=/);
  // FOCUS remembers the last market.
  await page.click('#fx-modebar .fx-mode >> text=FOCUS'); await page.clock.runFor(1200);
  assert.match(page.url(), /sym=AAPL/);
  assert.deepEqual(errors, []);
  await ctx.close();
});


for (const width of [1365, 390]) {
  test('clearing a market chip returns keyboard focus at ' + width + 'px', async () => {
    const {ctx, page, errors} = await boot({width, height: 900, phone: width === 390, blockSockets: true});
    try {
      const find = page.locator('#fx-find-btn');
      const commandInput = page.locator('#fx-command');
      const before = await boxes(page);
      const focus = () => page.evaluate(() => document.activeElement.id);
      for (const [query, name] of [['AAPL', /^Close AAPL/], ['AAPL NVDA', /^Clear the selection/]]) {
        await command(page, query);
        await page.clock.runFor(1600);
        const close = page.locator('#fx-symchip').getByRole('button', {name});
        await close.press('Enter');
        assert.equal(await focus(), 'fx-find-btn');
        await page.clock.runFor(900);
        assert.equal(await focus(), 'fx-find-btn');
        assert.equal(await mode(page), 'ALL* FOCUS COMPARE');
        assert.deepEqual(await boxes(page), before);
        assert.ok(await find.isVisible());
      }
      await command(page, 'AAPL');
      await page.clock.runFor(1600);
      await commandInput.focus();
      await page.locator('#fx-symchip').getByRole('button', {name: /^Close AAPL/}).evaluate(button => button.click());
      assert.equal(await focus(), 'fx-command', 'no focus move when a different control held focus');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test('the quote ticker changes the whole FOCUS workspace without changing ALL or COMPARE semantics', async () => {
  for (const width of [1365, 390]) {
    const phone = width === 390;
    const {ctx, page, errors} = await boot({width, height: 900, phone});
    try {
      const chart = page.locator('#t-focus');
      const params = () => new URL(page.url()).searchParams;
      const apple = page.locator('#fx-quotes').getByRole('button', {name: /^Apple /});
      const select = el => phone ? el.tap() : el.click();
      const fullLayout = await boxes(page);

      // The global ticker still previews the chart without entering FOCUS from ALL.
      await select(apple);
      await page.waitForFunction(() => /AAPL/.test(document.querySelector('#t-focus')?.textContent));
      assert.equal(await mode(page), 'ALL* FOCUS COMPARE');
      assert.equal(params().get('sym'), null);
      assert.deepEqual(await boxes(page), fullLayout);

      await select(page.locator('#fx-find-btn'));
      await page.fill('#fx-finder-input', 'EUR/USD');
      const pair = page.locator('#fx-finder-list .fx-find').filter({has: page.getByText('EURUSD=X', {exact: true})}).first();
      await select(pair);
      await page.clock.runFor(1000);
      assert.equal(params().get('sym'), 'EURUSD=X');
      assert.match(await chart.textContent(), /EURUSD|EUR\/USD/);
      assert.match(await page.textContent('#t-squote'), /EURUSD/);
      if (phone) await apple.tap(); else await apple.press('Enter');
      await page.clock.runFor(1000);
      assert.match(await chart.textContent(), /AAPL/);
      assert.equal(params().get('sym'), 'AAPL', 'ticker must not leave the focused address on EUR/USD');
      assert.equal(await mode(page), 'ALL FOCUS* COMPARE');
      assert.match(await page.textContent('#t-squote'), /AAPL/);
      assert.match(await page.textContent('#t-intel'), /AAPL/);
      assert.match(await page.textContent('#t-earn'), /Earnings · AAPL/);

      // A detail history step and a reload should both preserve the same workspace.
      await command(page, 'DES AAPL');
      assert.equal(new URL(page.url()).hash, '#des/AAPL');
      await page.goBack();
      await page.clock.runFor(1000);
      assert.equal(new URL(page.url()).hash, '');
      assert.equal(params().get('sym'), 'AAPL');
      assert.match(await page.textContent('#t-squote'), /AAPL/);
      await page.goForward();
      await page.clock.runFor(1000);
      assert.equal(new URL(page.url()).hash, '#des/AAPL');
      assert.equal(params().get('sym'), 'AAPL');
      await page.goBack();
      await page.reload();
      await page.clock.runFor(2000);
      assert.equal(params().get('sym'), 'AAPL');
      for (const id of ['focus', 'squote', 'intel']) assert.match(await page.textContent('#t-' + id), /AAPL/);

      await command(page, 'ALL');
      assert.equal(await mode(page), 'ALL* FOCUS COMPARE');
      assert.equal(params().get('sym'), null);
      assert.deepEqual(await boxes(page), fullLayout);

      await command(page, 'CMP AAPL NVDA');
      assert.equal(params().get('cmp'), 'AAPL,NVDA');
      await select(apple);
      await page.clock.runFor(1000);
      assert.equal(params().get('cmp'), 'AAPL,NVDA', 'a ticker preview must not replace a comparison');
      assert.equal(params().get('sym'), null);
      assert.equal(await mode(page), 'ALL FOCUS COMPARE*');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

test('COMPARE: AAPL NVDA MSFT in the command bar, add/remove, focus one, clear, URL restore, one request per market', async () => {
  const {ctx, page, errors} = await boot();
  globalThis.__chartCalls = [];
  await command(page, 'AAPL NVDA MSFT'); await page.clock.runFor(2000);
  assert.equal(await mode(page), 'ALL FOCUS COMPARE*');
  assert.match(page.url(), /cmp=AAPL%2CNVDA%2CMSFT|cmp=AAPL,NVDA,MSFT/);
  await page.waitForSelector('#b-cmpq .fx-cmpt tr:nth-child(4)');
  const rows = await page.$$eval('#b-cmpq .fx-cmpt tr', r => r.slice(1).map(x => x.querySelector('.fx-cmplink').textContent));
  assert.deepEqual(rows, ['AAPL', 'NVDA', 'MSFT']);
  await page.waitForSelector('#b-cmpcorr .fx-corrm');
  assert.equal(await page.$$eval('#b-cmpcorr .fx-corrm tr', r => r.length), 4, '3×3 matrix');
  const diag = await page.$$eval('#b-cmpcorr .fx-corrm tr:nth-child(2) td', t => t.map(x => x.textContent)); assert.equal(diag[0], '1.00');
  await page.waitForSelector('#b-cmprisk .fx-cmpt');
  assert.equal(await page.$$eval('#b-cmprisk .fx-cmpt tr', r => r.length), 4);
  await page.waitForSelector('#b-cmpnews .fx-symtag');
  assert.equal(await page.$$eval('#b-cmp svg polyline', p => p.length) >= 3, true, 'one line per market');
  const counts = globalThis.__chartCalls.reduce((m, x) => (m[x] = (m[x] || 0) + 1, m), {});
  for (const k of ['AAPL', 'NVDA', 'MSFT']) assert.equal(counts[k], 1, `${k} history fetched once, shared by every panel (${JSON.stringify(counts)})`);
  assert.deepEqual(await page.$$eval('#fx-symchip .fx-cmpname', b => b.map(x => x.textContent)), ['AAPL', 'NVDA', 'MSFT']);
  await shot(page, 'compare.png');
  // + adds a market; ✕ removes one.
  await command(page, '+SPY'); await page.clock.runFor(1500);
  assert.deepEqual(await page.$$eval('#fx-symchip .fx-cmpname', b => b.map(x => x.textContent)), ['AAPL', 'NVDA', 'MSFT', 'SPY']);
  await page.click('#fx-symchip .fx-cmpchip:nth-child(2) .fx-cmpx'); await page.clock.runFor(1500);
  assert.deepEqual(await page.$$eval('#fx-symchip .fx-cmpname', b => b.map(x => x.textContent)), ['AAPL', 'MSFT', 'SPY']);
  assert.ok(!(await page.textContent('#b-cmpq')).includes('NVDA'), 'no data from the removed market');
  // Refresh restores the comparison from the URL.
  await page.reload(); await page.clock.runFor(2500);
  await page.waitForFunction(() => document.querySelector('#fx-main')?.getAttribute('aria-busy') === 'false', null, {timeout: 20000});
  await page.waitForSelector('#b-cmpq .fx-cmpt');
  assert.equal(await mode(page), 'ALL FOCUS COMPARE*');
  // Click one name: FOCUS on it. COMPARE brings the comparison back.
  await page.click('#b-cmpq .fx-cmplink >> text=MSFT'); await page.clock.runFor(1500);
  assert.equal(await mode(page), 'ALL FOCUS* COMPARE'); assert.match(page.url(), /sym=MSFT/);
  await page.click('#fx-modebar .fx-mode >> text=COMPARE'); await page.clock.runFor(200);
  await page.waitForSelector('#fx-finder[open]'); await page.keyboard.press('Escape');
  await command(page, 'CMP AAPL'); await page.clock.runFor(1500);
  assert.deepEqual(await page.$$eval('#fx-symchip .fx-cmpname', b => b.map(x => x.textContent)), ['MSFT', 'AAPL'], 'CMP adds to the focused market');
  await page.click('.fx-cmpclear'); await page.clock.runFor(800);
  assert.equal(await mode(page), 'ALL* FOCUS COMPARE'); assert.doesNotMatch(page.url(), /cmp=|sym=/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('COMPARE FX: EUR/USD + GBP/USD; "EUR USD" and "Apple Inc" stay one market; unknown markets are reported, not invented', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'EUR/USD + GBP/USD'); await page.clock.runFor(2000);
  assert.equal(await mode(page), 'ALL FOCUS COMPARE*');
  assert.deepEqual(await page.$$eval('#fx-symchip .fx-cmpname', b => b.map(x => x.textContent)), ['EURUSD', 'GBPUSD']);
  await page.waitForSelector('#b-cmprisk .fx-cmpt');
  assert.match(await page.textContent('#b-cmprisk'), /DXY|DX-Y/, 'FX risk measured against the dollar index');
  assert.ok(!/EPS|P\/E|Earnings · /.test(await page.textContent('#b-earn')), 'no stock metrics for currencies');
  await command(page, 'CLEAR'); await page.clock.runFor(600);
  await command(page, 'EUR USD'); await page.clock.runFor(1500);
  assert.equal(await mode(page), 'ALL FOCUS* COMPARE');
  await command(page, 'AAPL ZZZZ'); await page.clock.runFor(2500);
  await page.waitForSelector('#b-cmpq .fx-cmpt');
  assert.match(await page.textContent('#fx-cmd-msg'), /no data for ZZZZ/);
  const z = await page.$$eval('#b-cmpq .fx-cmpt tr', r => r.slice(1).map(x => x.textContent)).then(r => r.find(x => x.includes('ZZZZ')));
  assert.match(z, /—.*—/, 'unavailable values show as —');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('FOCUS crypto: order flow and depth of market follow a Kraken-listed coin', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'ETH-USD'); await page.clock.runFor(1500);
  assert.ok((await boxes(page)).includes('dom'));
  assert.equal(await page.evaluate(() => localStorage.getItem('fx-term-oflow-pair')), 'ETH/USD');
  assert.deepEqual(errors, []);
  await ctx.close();
});

/* ---------- notifications: bell, follow, alerts ---------- */
test('bell: unread count, read/unread, symbol chips, clicking opens the market inside the Terminal', async () => {
  const items = [{id: 'a', title: 'AAPL +5.10% today', message: 'Apple · last 280', category: 'market_alerts', priority: 'high', read: false, timestamp: new Date(NOW - 600000).toISOString(), sourceUrl: '/terminal.html?sym=AAPL', metadata: {symbol: 'AAPL'}},
    {id: 'b', title: 'Fed holds rates', category: 'economic_calendar', read: false, timestamp: new Date(NOW - 3600000).toISOString(), sourceUrl: '/news/article.html?url=x', metadata: {}},
    {id: 'c', title: 'Old alert', category: 'market_alerts', read: true, timestamp: new Date(NOW - 86400000).toISOString(), sourceUrl: '/terminal.html?sym=MSFT', metadata: {symbol: 'MSFT'}}];
  const {ctx, page, errors} = await boot({bridge: {items}});
  await page.waitForSelector('.fx-bell');
  assert.equal(await page.textContent('.fx-bellbadge'), '2');
  await page.click('.fx-bell');
  assert.equal(await page.$$eval('.fx-bellitem', b => b.length), 3);
  assert.equal(await page.$$eval('.fx-bellitem.unread', b => b.length), 2);
  assert.match(await page.textContent('.fx-bellitem >> nth=0'), /AAPL.*MARKET.*10m.*AAPL \+5\.10% today/);
  await shot(page, 'bell.png');
  await page.click('.fx-bellitem >> nth=0'); await page.clock.runFor(1500);
  assert.match(page.url(), /sym=AAPL/, 'opened in the Terminal without leaving the page');
  assert.deepEqual(await page.evaluate(() => window.__bridge.read), ['a']);
  assert.equal(await page.textContent('.fx-bellbadge'), '1');
  await page.click('.fx-bell'); await page.click('.fx-bellhead .fx-belllink');
  assert.deepEqual(await page.evaluate(() => window.__bridge.allRead), ['b']);
  assert.equal(await page.isHidden('.fx-bellbadge'), true);
  assert.deepEqual(errors, []);
  await ctx.close();
});

for (const width of [1365, 390]) {
  test(`bell: background snapshots retain the focused control at ${width}px`, async () => {
    const items = Array.from({length: 14}, (_, index) => ({id: 'msg-' + index, title: 'Fixture update ' + index,
      category: 'platform_updates', read: true, timestamp: new Date(NOW - index * 60000).toISOString()}));
    const {ctx, page, errors} = await boot({width, phone: width === 390, bridge: {items}});
    const bell = page.locator('.fx-bell'), drop = page.locator('#fx-belldrop');
    const hasFocus = locator => locator.evaluate(n => document.activeElement === n, null, {timeout: 3500});
    try {
      await bell.press('Enter');
      const old = drop.getByRole('button', {name: 'Fixture update 11', exact: true});
      await old.waitFor();
      await old.focus();
      await page.evaluate(() => {
        const fresh = {...window.__bridge.items[0], id: 'new-msg', title: 'New fixture update'};
        const items = window.__bridge.items.map(i => i.id === 'msg-11' ? {...i, title: 'Updated notification title'} : i);
        window.__bridgeFixture.replaceItems([fresh, ...items]);
      });
      const updated = drop.getByRole('button', {name: 'Updated notification title'});
      assert.equal(await hasFocus(updated), true, 'same alert ID retains focus after reordering/renaming');
      assert.equal(await updated.evaluate(n => {
        const row = n.getBoundingClientRect(), list = n.closest('.fx-belllist').getBoundingClientRect();
        return row.top >= list.top - 1 && row.bottom <= list.bottom + 1;
      }), true, 'focused alert remains visible in the scrolling list');
      await page.evaluate(() => window.__bridgeFixture.replaceItems(window.__bridge.items.filter(i => i.id !== 'msg-11')));
      assert.equal(await hasFocus(bell), true, 'a removed control falls back to the bell');
      assert.equal(await bell.getAttribute('aria-expanded'), 'true');

      const pref = drop.getByRole('button', {name: /Market alerts/});
      await pref.focus();
      await page.evaluate(() => window.__bridgeFixture.refreshAccount());
      assert.equal(await hasFocus(pref), true, 'account snapshots do not interrupt preference navigation');
      assert.equal(await pref.getAttribute('aria-pressed'), 'true');
      await pref.press('Enter');
      assert.equal(await hasFocus(pref), true, 'optimistic redraw and saved-account callback retain focus');
      assert.equal(await pref.getAttribute('aria-pressed'), 'false');

      await page.evaluate(() => window.__bridgeFixture.switchUser('u2'));
      assert.equal(await hasFocus(bell), true, 'account changes never transfer focus into another user’s content');
      assert.equal(await drop.getByRole('button', {name: 'New fixture update'}).count(), 0);
      assert.deepEqual(await page.evaluate(() => [window.__bridge.read, window.__bridge.allRead, window.__bridge.emits]), [[], [], []]);
      await page.keyboard.press('Escape');
      assert.equal(await bell.getAttribute('aria-expanded'), 'false');
      assert.equal(await hasFocus(bell), true);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test('follow ★: saves to the account watchlist, adds a ★ tab, alerts for followed markets are sent once', async () => {
  const rule = {id: 'r1', symbol: 'AAPL', kind: 'priceAbove', threshold: 1, enabled: true};
  const {ctx, page, errors} = await boot({bridge: {followed: ['^VIX'], rules: [rule]}});
  await command(page, 'NVDA'); await page.clock.runFor(1500);
  await page.click('.fx-follow');
  assert.deepEqual(await page.evaluate(() => window.__bridge.saved.at(-1)), ['^VIX', 'NVDA']);
  assert.equal(await page.textContent('.fx-follow'), '★');
  await page.click('.fx-symchip .fx-symx:last-child'); await page.clock.runFor(800);
  await page.waitForSelector('#mkts-tabs >> text=★');
  await page.click('#mkts-tabs >> text=★'); await page.clock.runFor(200);
  assert.match(await page.textContent('#b-mkts'), /VIX/);
  // Scans run on each tick commit and every minute; one alert per key.
  await page.clock.runFor(61000); await page.clock.runFor(61000);
  const emits = await page.evaluate(() => window.__bridge.emits);
  const keys = emits.map(e => e.dedupeKey);
  assert.ok(keys.includes('rule:r1:2026-11-26'), keys.join(','));
  assert.ok(keys.some(k => /^move:\^VIX:2026-11-26:down$/.test(k)), 'VIX −5% is a big move');
  assert.equal(new Set(keys).size, keys.length, 'never twice');
  const r = emits.find(e => e.dedupeKey === 'rule:r1:2026-11-26');
  assert.equal(r.category, 'market_alerts'); assert.equal(r.priority, 'high'); assert.equal(r.sourceUrl, '/terminal?sym=AAPL'); assert.deepEqual(r.metadata, {symbol: 'AAPL', kind: 'rule'});
  // Turning market alerts off stops new ones.
  await page.click('.fx-bell'); await page.click('.fx-bellpref >> text=Market alerts');
  assert.equal(await page.evaluate(() => window.__bridge.prefs.marketAlerts), false);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('guest: the bell asks to sign in; following needs an account; nothing is sent', async () => {
  const {ctx, page, errors} = await boot({bridge: {user: null}});
  await page.click('.fx-bell');
  assert.match(await page.textContent('.fx-belldrop'), /Sign in to follow markets/);
  await page.keyboard.press('Escape');
  await command(page, 'AAPL'); await page.clock.runFor(1200);
  await page.click('.fx-follow');
  assert.deepEqual(await page.evaluate(() => [window.__bridge.saved, window.__bridge.emits]), [[], []]);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('HEADLINES ticker: items never overlap; time, title and source stay apart; no restart on data refresh', async () => {
  for (const [w, h] of [[1920, 1080], [390, 844], [3440, 1440]]) {
    const {ctx, page, errors} = await boot({width: w, height: h});
    await page.waitForSelector('#fx-news-track .fx-hl');
    const r = await page.evaluate(() => {
      const items = [...document.querySelectorAll('#fx-news-track .fx-hl')]; let overlap = 0, inner = 0, clipped = 0;
      for (let i = 1; i < items.length; i++) { const a = items[i - 1].getBoundingClientRect(), b = items[i].getBoundingClientRect(); if (b.left < a.right - 0.5) overlap++; }
      for (const it of items) { const k = [...it.children].map(c => c.getBoundingClientRect()); for (let i = 1; i < k.length; i++) if (k[i].left < k[i - 1].right - 0.5) inner++; if (it.scrollWidth > it.clientWidth + 1) clipped++; }
      const tr = document.getElementById('fx-news-track'), cs = getComputedStyle(tr);
      return {n: items.length, overlap, inner, clipped, anim: cs.animationName, h: document.querySelector('.fx-news').getBoundingClientRect().height, itemH: Math.max(...items.map(i => i.getBoundingClientRect().height))};
    });
    assert.equal(r.overlap, 0, `${w}px: items overlap ${JSON.stringify(r)}`); assert.equal(r.inner, 0, `${w}px: time/title/source overlap`); assert.equal(r.clipped, 0, `${w}px: text cut inside an item`);
    assert.ok(r.itemH <= r.h, `${w}px: items fit the strip height ${JSON.stringify(r)}`);
    // A routine refresh with the same headlines must not rebuild the strip (rebuilding restarts and jerks it).
    const before = await page.evaluateHandle(() => document.querySelector('#fx-news-track .fx-hl')); await page.clock.runFor(125000);
    assert.equal(await before.evaluate(el => el.isConnected), true, `${w}px: strip rebuilt although headlines did not change`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('long session: 6 simulated hours of desks, focus, compare and pages do not grow timers, DOM or memory', async () => {
  // Reuse the standard harness (fixtures, clock) and add the interval counter.
  const {ctx: c2, page, errors} = await boot({width: 1920, height: 1080});
  await page.evaluate(() => { const live = new Set(), si = window.setInterval, ci = window.clearInterval; window.setInterval = function (...a) { const id = si.apply(this, a); live.add(id); return id; }; window.clearInterval = function (id) { live.delete(id); return ci.call(this, id); }; window.__intervals = () => live.size; });
  const cdp = await c2.newCDPSession(page); await cdp.send('HeapProfiler.enable');
  const measure = async () => { await cdp.send('HeapProfiler.collectGarbage'); const {usedSize} = await cdp.send('Runtime.getHeapUsage'); return {heap: usedSize / 1048576, dom: await page.evaluate(() => document.getElementsByTagName('*').length), intervals: await page.evaluate(() => window.__intervals()), listeners: (await cdp.send('DOMDebugger.getEventListeners', {objectId: (await cdp.send('Runtime.evaluate', {expression: 'window'})).result.objectId})).listeners.length}; };
  const cycle = async i => {
    await command(page, ['STOCKS', 'FOREX', 'CRYPTO', 'ALL'][i % 4]); await page.clock.runFor(4000);
    await command(page, ['AAPL', 'EUR/USD', 'BTC-USD', 'NVDA'][i % 4]); await page.clock.runFor(4000);
    await command(page, 'AAPL NVDA MSFT'); await page.clock.runFor(4000);
    await command(page, ['HOURS', 'SENTIMENT', 'WIRE', 'INDUSTRIES'][i % 4]); await page.clock.runFor(6000);
    await page.keyboard.press('Escape'); await command(page, 'CLEAR'); await page.clock.runFor(4000);
    await page.clock.runFor(20 * 60000); // 20 minutes of refresh timers
  };
  for (let i = 0; i < 2; i++) await cycle(i); // warm-up
  const a = await measure();
  for (let i = 2; i < 18; i++) await cycle(i); // ≈ 6 hours
  const b = await measure();
  console.log('long session', JSON.stringify({a, b}));
  assert.ok(b.intervals <= a.intervals + 2, `timers keep piling up: ${a.intervals} → ${b.intervals}`);
  assert.ok(b.dom <= a.dom * 1.25 + 300, `DOM grows: ${a.dom} → ${b.dom}`);
  assert.ok(b.heap <= a.heap * 1.6 + 8, `heap grows: ${a.heap.toFixed(1)} → ${b.heap.toFixed(1)} MB`);
  assert.ok(b.listeners <= a.listeners + 10, `window listeners pile up: ${a.listeners} → ${b.listeners}`);
  assert.deepEqual(errors, []);
  await c2.close();
});

test('network: start-up and 10 minutes of refreshes fetch each data file only as often as its refresh schedule needs', async () => {
  const {ctx, page, errors, seen} = await boot();
  await page.clock.runFor(3000);
  const count = list => list.reduce((m, u) => { const k = u.replace(/[?&](_|t|bust|v)=[^&]*/g, '').replace(/^https?:\/\/[^/]+/, ''); m[k] = (m[k] || 0) + 1; return m; }, {});
  const data = list => list.filter(u => !/\.(js|css|svg|png|woff2?)(\?|$)/.test(u) && !/webOperationalEvent/.test(u)); // the error monitor throttles itself (12/min)
  const boot1 = count(data(seen));
  console.log('boot requests', JSON.stringify(boot1));
  for (const [k, n] of Object.entries(boot1)) assert.ok(n <= 2, `${k} requested ${n}× during start-up`);
  const mark = seen.length; await page.clock.runFor(10 * 60000);
  const later = count(data(seen.slice(mark)));
  console.log('10 min requests', JSON.stringify(later));
  for (const [k, n] of Object.entries(later)) assert.ok(n <= 21, `${k} requested ${n}× in 10 minutes`);
  assert.deepEqual(errors, []);
  await ctx.close();
});

/* ---------- routing ---------- */
const isPage = page => page.evaluate(() => document.body.classList.contains('fx-paging'));
test('routing: deep links, refresh, back/forward, invalid routes never give a blank screen', async () => {
  // Desk deep link.
  let b = await boot({url: '?desk=forex'});
  assert.equal(await b.page.textContent('.fx-desk.on'), 'FOREX'); await b.ctx.close();
  // Invalid desk → ALL, and the grid is there.
  b = await boot({url: '?desk=nope&cmp=,&sym='});
  assert.equal(await b.page.textContent('.fx-desk.on'), 'ALL'); assert.ok(await b.page.$$eval('#fx-main > section.tp', s => s.length) >= 12); await b.ctx.close();
  // Page deep link, back closes it, forward reopens it.
  b = await boot({url: '#hours'});
  await b.page.waitForSelector('.mkh-card'); assert.equal(await isPage(b.page), true);
  await b.page.goBack(); await b.page.clock.runFor(300); assert.equal(await isPage(b.page), false, 'Back returns to the desk');
  await b.page.goForward(); await b.page.clock.runFor(300); await b.page.waitForSelector('.mkh-card');
  // Refresh keeps the page.
  await b.page.reload(); await b.page.clock.runFor(2500); await b.page.waitForSelector('.mkh-card');
  await b.ctx.close();
  // Unknown page hash → the desk, not a blank screen.
  b = await boot({url: '#doesnotexist/xyz'});
  assert.equal(await isPage(b.page), false); assert.ok(await b.page.isVisible('#fx-main'));
  // Focus + page: back from a page keeps the focused market.
  await command(b.page, 'AAPL'); await b.page.clock.runFor(1200);
  await command(b.page, 'FILINGS AAPL'); await b.page.waitForSelector('.fl-table');
  await b.page.goBack(); await b.page.clock.runFor(400);
  assert.match(b.page.url(), /sym=AAPL/); assert.equal(await b.page.textContent('#fx-modebar .on'), 'FOCUS');
  assert.deepEqual(b.errors, []);
  await b.ctx.close();
});

test('workflow: scanner → focus → follow → compare → back to ALL', async () => {
  const {ctx, page, errors} = await boot({bridge: {followed: []}});
  await command(page, 'SCAN'); await page.waitForSelector('.sc-table tr.pg-click');
  await page.click('.sc-table tr.pg-click >> text=AAPL'); await page.clock.runFor(1500);
  assert.equal(await page.textContent('#fx-modebar .on'), 'FOCUS'); assert.match(page.url(), /sym=AAPL/);
  await page.click('.fx-follow'); assert.deepEqual(await page.evaluate(() => window.__bridge.saved.at(-1)), ['AAPL']);
  await command(page, 'SCAN'); await page.waitForSelector('.sc-table tr.pg-click');
  // The scanner fixture lists AAPL only; Shift-click it while focused adds nothing new, so add NVDA from the command bar.
  await page.keyboard.press('Escape'); await command(page, '+NVDA'); await page.clock.runFor(1500);
  assert.equal(await page.textContent('#fx-modebar .on'), 'COMPARE');
  assert.deepEqual(await page.$$eval('#fx-symchip .fx-cmpname', b => b.map(x => x.textContent)), ['AAPL', 'NVDA']);
  await page.click('#fx-modebar .fx-mode >> text=ALL'); await page.clock.runFor(800);
  assert.equal(await page.textContent('#fx-modebar .on'), 'ALL'); assert.doesNotMatch(page.url(), /sym=|cmp=/);
  assert.deepEqual(await page.evaluate(() => window.__bridge.followed), ['AAPL'], 'still followed after leaving focus');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('a paywall never stays over the next page (free pages stay free)', async () => {
  const {ctx, page, errors} = await boot({plan: {tier: 'free', used: 5}});
  await command(page, 'VCLUST'); await page.clock.runFor(800);
  const opened = await page.$('.fxp-dlg, .fxp-lock'); assert.ok(opened, 'the premium page is gated');
  for (const c of ['HOURS', 'OVERVIEW', 'HMAP', 'SENTIMENT']) { await command(page, c); await page.clock.runFor(600); assert.equal(await page.$('.fxp-dlg'), null, `${c}: no paywall left over`); assert.equal(await page.$('#fx-page .fxp-lock'), null, `${c} is free`); }
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('mobile 390px and ultrawide 3440px: mode switch, comparison chips and the bell fit on screen', async () => {
  for (const [w, h] of [[390, 844], [820, 1180], [3440, 1440]]) {
    const {ctx, page, errors} = await boot({width: w, height: h, bridge: {items: [{id: 'a', title: 'AAPL +5.10% today', category: 'market_alerts', read: false, timestamp: new Date(NOW).toISOString(), sourceUrl: '/terminal.html?sym=AAPL', metadata: {symbol: 'AAPL'}}]}});
    await command(page, 'AAPL NVDA MSFT'); await page.clock.runFor(2000);
    const box = sel => page.$eval(sel, n => { const r = n.getBoundingClientRect(); return {l: r.left, r: r.right, w: r.width, h: r.height, vis: r.width > 0 && r.height > 0}; });
    const vw = await page.evaluate(() => document.documentElement.clientWidth);
    for (const sel of ['#fx-modebar', '.fx-bell']) { const b = await box(sel); assert.ok(b.vis, `${w}px: ${sel} visible`); }
    // Every compare chip can be reached (the chip strip scrolls rather than overflowing the page).
    const over = await page.evaluate(() => { const vw = document.documentElement.clientWidth; const out = []; for (const n of document.querySelectorAll('body *')) { const r = n.getBoundingClientRect(); if (r.width && r.right > vw + 1) { let p = n.parentElement, clipped = false; while (p && p !== document.body) { const o = getComputedStyle(p); if (/(auto|scroll|hidden|clip)/.test(o.overflowX)) { const pr = p.getBoundingClientRect(); if (pr.right <= vw + 1) { clipped = true; break; } } p = p.parentElement; } if (!clipped) out.push((n.id ? '#' + n.id : '') + '.' + String(n.className).split(' ')[0] + ':' + Math.round(r.right)); } } return {sw: document.documentElement.scrollWidth, vw, out: out.slice(0, 8)}; });
    assert.ok(over.sw <= over.vw + 1, `${w}px: no horizontal page scroll ${JSON.stringify(over)}`);
    await shot(page, `compare-${w}-chips.png`);
    const chips = await page.$$eval('.fx-cmpchip', ns => ns.map(n => { const r = n.getBoundingClientRect(); return r.width > 20 && r.height > 10; }));
    assert.ok(chips.length === 3 && chips.every(Boolean), `${w}px: all three compare chips are visible ${chips}`);
    await page.click('.fx-bell'); const d = await box('#fx-belldrop'); assert.ok(d.l >= 0 && d.r <= vw + 1, `${w}px: bell menu inside the screen ${JSON.stringify(d)}`);
    await shot(page, `compare-${w}.png`);
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

// Visual pass only (FYNX_PHONE_SHOTS=dir): iPhone screenshots of every desk and the main pages.
test('iPhone screenshots', {skip: !process.env.FYNX_PHONE_SHOTS}, async () => {
  const dir = process.env.FYNX_PHONE_SHOTS; fs.mkdirSync(dir, {recursive: true});
  const {ctx, page, errors} = await boot({width: Number(process.env.FYNX_W || 393), height: Number(process.env.FYNX_H || 852), phone: true, plan: {tier: 'free', used: 0}, bridge: {user: {uid: 'u1'}, items: [{id: 'a', title: 'AAPL +5.10% today', category: 'market_alerts', read: false, timestamp: new Date(NOW).toISOString(), sourceUrl: '/terminal.html?sym=AAPL', metadata: {symbol: 'AAPL'}}, {id: 'b', title: 'NVDA earnings tomorrow after the close', category: 'market_alerts', read: true, timestamp: new Date(NOW - 3600e3).toISOString(), sourceUrl: '/terminal.html?sym=NVDA', metadata: {symbol: 'NVDA'}}]}});
  const snap = async (name, frames = Number(process.env.FYNX_FRAMES || 1)) => {
    await page.clock.runFor(1500); await page.evaluate(() => window.scrollTo(0, 0));
    for (let i = 0; i < frames; i++) { await page.evaluate(k => window.scrollTo(0, k * (innerHeight - 60)), i); await page.clock.runFor(200); await page.screenshot({path: path.join(dir, `${name}${i ? '-' + i : ''}.png`)}); }
    await page.evaluate(() => window.scrollTo(0, 0));
  };
  await snap('00-all', Number(process.env.FYNX_ALL_FRAMES || 1));
  if (process.env.FYNX_MENU) { await page.click('#fx-mmenu'); await page.clock.runFor(300); await page.screenshot({path: path.join(dir, 'menu.png')}); await page.keyboard.press('Escape'); await page.click('.fx-bell'); await page.clock.runFor(300); await page.screenshot({path: path.join(dir, 'bell.png')}); await page.click('.fx-bell'); }
  for (const d of (process.env.FYNX_DESKS || 'DASHBOARD,STOCKS,CRYPTO,FOREX').split(',')) { await command(page, d); await snap('desk-' + d.toLowerCase()); }
  await command(page, 'AAPL'); await snap('focus-aapl');
  await command(page, 'AAPL NVDA MSFT'); await snap('compare');
  await command(page, 'ALL');
  for (const p of (process.env.FYNX_PAGES || 'NEWS,MKTS,HELP,SETTINGS').split(',')) { await command(page, p); await snap('page-' + p.toLowerCase()); await page.keyboard.press('Escape'); await page.clock.runFor(300); }
  console.log('errors', JSON.stringify(errors));
  await ctx.close();
});

test('dump phone dom', {skip: !process.env.FYNX_DUMP}, async () => {
  const {ctx, page} = await boot({width: 393, height: 852, phone: true, plan: {tier: 'free', used: 0}});
  await page.addInitScript(() => {}); await page.evaluate(s => { window.process = {env: {FYNX_DUMP_SEL: s}}; }, process.env.FYNX_DUMP_SEL || '');
  await page.clock.runFor(1500);
  console.log(await page.evaluate(() => {
    const d = (n, depth = 0) => { if (depth > 3) return ''; const r = n.getBoundingClientRect(); let out = '  '.repeat(depth) + n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.className && typeof n.className === 'string' ? '.' + n.className.trim().split(/\s+/).join('.') : '') + (n.hidden ? ' [hidden]' : '') + ` ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}` + (n.children.length ? '' : ' "' + (n.textContent || '').trim().slice(0, 30) + '"') + '\n'; for (const c of n.children) if (!['SCRIPT','svg','STYLE'].includes(c.tagName) && c.tagName !== 'svg') out += d(c, depth + 1); return out; };
    return process.env.FYNX_DUMP_SEL ? [...document.querySelectorAll(process.env.FYNX_DUMP_SEL)].map(n => d(n)).join('---\n') : [...document.body.children].filter(n => !['SCRIPT','LINK','STYLE'].includes(n.tagName)).map(n => n.id === 'fx-main' ? d(n, 2) : d(n)).join('');
  }));
  await ctx.close();
});

test('phone probe', {skip: !process.env.FYNX_PROBE}, async () => {
  const {ctx, page} = await boot({width: 393, height: 852, phone: true, plan: {tier: 'free', used: 0}});
  await page.clock.runFor(1500);
  console.log(await page.evaluate(new Function(process.env.FYNX_PROBE)));
  await ctx.close();
});

test('iPhone layout: compact header, menu sheet, desk tabs, even controls, pages on top, nothing off-screen', async () => {
  for (const [w, h] of [[375, 667], [393, 852], [430, 932]]) {
    const {ctx, page, errors} = await boot({width: w, height: h, phone: true, bridge: {items: [{id: 'a', title: 'AAPL +5.10% today', category: 'market_alerts', read: false, timestamp: new Date(NOW).toISOString(), sourceUrl: '/terminal.html?sym=AAPL', metadata: {symbol: 'AAPL'}}]}});
    const r = sel => page.$eval(sel, n => { const b = n.getBoundingClientRect(); return {x: b.left, y: b.top, w: b.width, h: b.height, r: b.right, b: b.bottom}; });
    const noSideScroll = async label => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${w}px ${label}: no sideways page scroll`);
    // Header: brand, status, bell and menu on one row, search below. About half the old 252px.
    assert.ok((await r('header.fx-top')).h <= 132, `${w}px: header is compact`);
    for (const sel of ['.fx-brand', '.fx-mstat', '.fx-bell', '#fx-mmenu']) { const b = await r(sel); assert.ok(b.y < 60 && b.r <= w, `${w}px: ${sel} on the first row`); }
    const cmd = await r('#fx-cmd-form'); assert.ok(cmd.h >= 44 && Math.abs(cmd.x - 12) <= 1 && Math.abs(w - cmd.r - 12) <= 1, `${w}px: full-width search bar`);
    // Secondary buttons live in the menu sheet, as one even grid.
    for (const id of ['fx-plan', 'fx-live', 'fx-tour-btn', 'fx-build', 'fx-edit', 'fx-classic']) assert.equal(await page.$eval('#' + id, n => n.closest('#fx-msheet') !== null), true, `${id} is in the menu`);
    await page.click('#fx-mmenu'); await page.clock.runFor(200);
    const items = await page.$$eval('.fx-mgrid > *', ns => ns.map(n => { const b = n.getBoundingClientRect(); return {id: n.id, h: b.height, r: b.right, txt: n.textContent.trim()}; }));
    assert.equal(items.length, 6, `${w}px: six menu items (no stray ones)`); assert.ok(items.every(i => i.h >= 44 && i.r <= w && i.txt), `${w}px: menu items are even, labelled and on screen`);
    await page.keyboard.press('Escape'); assert.equal(await page.$eval('#fx-msheet', n => n.hidden), true, 'Escape closes the menu');
    // Desk tabs scroll; mode switch, Find and Scanner share one row.
    const tabs = await page.$$eval('.fx-desk', ns => ns.map(n => n.getBoundingClientRect().height)); assert.ok(tabs.length >= 10 && tabs.every(x => x >= 44), `${w}px: every desk is a full-height tab`);
    const mode = await r('#fx-modebar'), find = await r('#fx-find-btn'), scan = await r('#fx-scan-btn');
    assert.ok(Math.abs(mode.y - find.y) < 2 && Math.abs(mode.y - scan.y) < 2 && scan.r <= w - 11, `${w}px: mode, Find and Scanner on one row`);
    // Bell menu opens on screen and above the header.
    await page.click('.fx-bell'); await page.clock.runFor(200);
    const d = await r('#fx-belldrop'); assert.ok(d.x >= 0 && d.r <= w && d.h > 100, `${w}px: bell menu visible`);
    assert.equal(await page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('#fx-belldrop'), [d.x + d.w / 2, d.y + 20]), true, `${w}px: bell menu is not under the header`);
    await page.click('.fx-bell');
    await noSideScroll('ALL desk');
    // Cards: full width, even gutters, sized to content (no tall empty boxes).
    const cards = await page.$$eval('#fx-main > section.tp', ns => ns.map(n => { const b = n.getBoundingClientRect(), body = n.querySelector('.tp-b'); return {id: n.id, x: b.left, r: b.right, gap: body ? body.getBoundingClientRect().height - body.scrollHeight : 0}; }));
    assert.ok(cards.every(c => Math.abs(c.x - 12) <= 1 && Math.abs(w - c.r - 12) <= 1), `${w}px: every card has the same 12px gutters`);
    for (const c of cards) assert.ok(c.gap < 24, `${w}px: ${c.id} has no empty filler space (${c.gap}px)`);
    // Focus and compare, then typed desk commands leave them.
    await command(page, 'AAPL'); await noSideScroll('FOCUS');
    await command(page, 'AAPL NVDA MSFT'); await page.clock.runFor(1500); await noSideScroll('COMPARE');
    await command(page, 'ALL'); assert.equal(await page.$eval('.fx-mode.on', n => n.textContent), 'ALL', 'ALL leaves compare');
    await command(page, 'AAPL'); await command(page, 'STOCKS');
    assert.equal(await page.$eval('.fx-mode.on', n => n.textContent), 'ALL', 'a desk name leaves focus'); assert.equal(await page.$eval('.fx-desk.on', n => n.textContent), 'STOCKS');
    // Full pages open at the top of the screen, with the panels hidden underneath.
    for (const p of ['NEWS', 'CAL', 'HELP']) {
      await command(page, p); await page.clock.runFor(800);
      const pg = await r('#fx-page'); assert.ok(pg.y < 260 && pg.h > 200, `${w}px: ${p} page starts near the top (${Math.round(pg.y)})`);
      assert.equal(await page.$eval('#fx-main', n => getComputedStyle(n).display), 'none', `${w}px: panels hidden under ${p}`);
      await noSideScroll(p + ' page');
      await page.keyboard.press('Escape'); await page.clock.runFor(300);
    }
    assert.deepEqual(errors, []);
    await ctx.close();
  }
});

test('desktop keeps its header buttons (phone menu only below 761px)', async () => {
  const {ctx, page} = await boot({width: 1600, height: 1000});
  const ids = ['fx-plan', 'fx-live', 'fx-tour-btn', 'fx-build', 'fx-edit', 'fx-classic'];
  // Viewport/media-query events are native browser work, outside the mocked
  // clock. Wait for actual placement instead of assuming runFor flushes them.
  const placed = phone => until(page, ({phone, ids}) => matchMedia('(max-width:760px)').matches === phone && ids.every(id => {
    const n = document.getElementById(id);
    return n && (phone ? n.closest('#fx-msheet') !== null : n.closest('#fx-msheet') === null && n.closest('header.fx-top') !== null);
  }), {phone, ids}, {step:100, max:30});
  try {
    for (const id of ids) assert.equal(await page.$eval('#' + id, n => n.closest('#fx-msheet') === null && n.closest('header.fx-top') !== null), true, `${id} stays in the header`);
    assert.equal(await page.$eval('#fx-mmenu', n => n.getBoundingClientRect().width), 0, 'no menu button on desktop');
    await page.setViewportSize({width: 393, height: 852});
    assert.equal(await placed(true), true, 'narrowing the window moves every header action into the menu');
    assert.equal(await page.$eval('#fx-edit', n => n.closest('#fx-msheet') !== null), true, 'narrowing the window moves them into the menu');
    assert.ok(await page.$eval('#fx-mmenu', n => n.getBoundingClientRect().width) > 0, 'phone menu button is visible');
    await page.setViewportSize({width: 1600, height: 1000});
    assert.equal(await placed(false), true, 'widening the window restores every action to its header');
    if (process.env.FYNX_DBG) console.log(await page.evaluate(() => JSON.stringify({mq: matchMedia('(max-width:760px)').matches, iw: innerWidth, edit: document.getElementById('fx-edit').parentElement.className, comments: [...document.querySelector('header.fx-top').childNodes].filter(n => n.nodeType === 8).map(n => n.data)})));
    assert.equal(await page.$eval('#fx-edit', n => n.closest('#fx-msheet') === null), true, 'and widening moves them back');
    assert.equal(await page.$eval('#fx-mmenu', n => n.getBoundingClientRect().width), 0, 'desktop hides the phone menu again');
  } finally { await ctx.close(); }
});

test('focus probe', {skip: !process.env.FYNX_FOCUS}, async () => {
  for (const sym of process.env.FYNX_FOCUS.split(',')) {
    const {ctx, page, errors} = await boot({width: 1920, height: 1080, url: '?desk=stocks&sym=' + encodeURIComponent(sym)});
    await page.clock.runFor(4000);
    const info = await page.evaluate(() => [...document.querySelectorAll('#fx-main > section.tp')].map(n => { const h = n.querySelector('header h2')?.textContent.replace(/\s+/g, ' ').trim(); const t = n.querySelector('.tp-b')?.innerText || ''; return {id: n.id, h, eur: /EUR\s?\/?\s?USD/.test(h + ' ' + t), len: t.length, empty: /unavailable|Loading|No |not /i.test(t.slice(0, 80)) ? t.slice(0, 70).replace(/\s+/g, ' ') : ''}; }));
    console.log('### ' + sym + ' mode=' + (await page.$eval('.fx-mode.on', n => n.textContent)) + ' chip=' + (await page.$eval('#fx-symchip', n => n.hidden ? 'hidden' : n.textContent.replace(/\s+/g, ' ').slice(0, 40))) + ' url=' + (await page.evaluate(() => location.search)) + ' errors=' + errors.length);
    for (const i of info) console.log('  ' + i.id.padEnd(12) + (i.eur ? ' **EURUSD** ' : '            ') + String(i.len).padStart(5) + '  ' + (i.h || '').slice(0, 60) + (i.empty ? '  [' + i.empty + ']' : ''));
    await ctx.close();
  }
});

/* ── Account-wide settings: separate browser contexts are separate devices (own localStorage), one account server ── */
const layoutOf = page => page.evaluate(() => localStorage.getItem('fx-term-layout-all'));
const boxesOf = page => page.$$eval('#fx-main > section.tp:not(.tp-empty)', s => s.map(x => x.id));
const pageNow = page => page.evaluate(() => Date.now());

test('account sync: a workspace customised on one device opens the same on a new device, browser and screen size', async () => {
  const server = accountServer();
  // Device A: a big monitor. Customise the ALL desk with the real Edit controls.
  const A = await boot({width: 3440, height: 1440, account: {server, uid: 'alice'}});
  assert.ok(await synced(A.page), 'A connected to the account');
  await A.page.click('#fx-edit'); await A.page.clock.runFor(300);
  for (let i = 0; i < 2; i++) { await A.page.click('#fx-ed-row'); await A.page.clock.runFor(200); }
  await A.page.click('#fx-ed-all'); await A.page.clock.runFor(800);
  await A.page.click('#fx-ed-done'); await A.page.clock.runFor(300);
  const layoutA = await layoutOf(A.page), boxesA = await boxesOf(A.page);
  assert.ok(layoutA && boxesA.length >= 60, 'A has a customised layout with every panel');
  assert.ok(await until(A.page, async () => true) && await (async () => { for (let i = 0; i < 40; i++) { if ((await server.settings('alice'))['fx-term-layout-all']?.v === layoutA) return true; await A.page.clock.runFor(1000); await new Promise(r => setTimeout(r, 30)); } return false; })(), 'saved to the account automatically (no Save button)');
  // Device B: a laptop that has never opened FYNX, a later clock.
  const B = await boot({width: 1366, height: 768, time: await pageNow(A.page) + 5000, account: {server, uid: 'alice'}});
  assert.ok(await synced(B.page), 'B connected');
  assert.equal(await layoutOf(B.page), layoutA, 'B received the account layout');
  assert.ok(await until(B.page, n => document.querySelectorAll('#fx-main > section.tp:not(.tp-empty)').length === n, boxesA.length), 'B shows the same panels');
  assert.deepEqual(await boxesOf(B.page), boxesA, 'same panels in the same order');
  // B's smaller screen adapts the presentation but writes nothing back.
  const writes = server.writes; await B.page.clock.runFor(20000);
  assert.equal(server.writes, writes, 'opening on a smaller screen saves nothing (the big-monitor layout is untouched)');
  // A phone: same panels, phone layout, still no writes.
  const P = await boot({width: 393, height: 852, phone: true, time: await pageNow(B.page) + 5000, account: {server, uid: 'alice'}});
  assert.ok(await synced(P.page)); assert.deepEqual(await boxesOf(P.page), boxesA, 'the phone shows the same panels'); await P.page.clock.runFor(15000);
  assert.equal(server.writes, writes, 'the phone saves nothing either');
  // Refresh B: still the same.
  await B.page.reload(); await B.page.clock.runFor(2000); assert.ok(await synced(B.page)); assert.equal(await layoutOf(B.page), layoutA);
  for (const d of [A, B, P]) { assert.deepEqual(d.errors, []); await d.ctx.close(); }
});

test('account sync: two devices open at once see each other’s changes without reloading, never mid-edit', async () => {
  const server = accountServer();
  const A = await boot({width: 1920, height: 1080, account: {server, uid: 'alice'}});
  assert.ok(await synced(A.page));
  const B = await boot({width: 1440, height: 900, time: await pageNow(A.page) + 2000, account: {server, uid: 'alice'}});
  assert.ok(await synced(B.page));
  const before = (await boxesOf(B.page)).length;
  // A adds every panel.
  await A.page.click('#fx-edit'); await A.page.clock.runFor(300); await A.page.click('#fx-ed-all'); await A.page.clock.runFor(800); await A.page.click('#fx-ed-done');
  const want = (await boxesOf(A.page)).length; assert.ok(want > before);
  // B is in the middle of editing: its screen is not replaced under the user.
  await B.page.click('#fx-edit'); await B.page.clock.runFor(300);
  for (let i = 0; i < 30 && !(await server.settings('alice'))['fx-term-layout-all']; i++) { await A.page.clock.runFor(1000); await new Promise(r => setTimeout(r, 30)); }
  await B.page.evaluate(() => window.FynxSavedSettings.refresh()); await B.page.clock.runFor(2000);
  assert.equal((await boxesOf(B.page)).length, before, 'no change while B is editing');
  await B.page.click('#fx-ed-done');
  assert.ok(await until(B.page, n => document.querySelectorAll('#fx-main > section.tp:not(.tp-empty)').length === n, want), 'B shows A’s layout as soon as editing ends, without a reload');
  // A different desk changed on B reaches A live; A's own current desk choice is not hijacked.
  await command(B.page, 'STOCKS'); await B.page.click('#fx-edit'); await B.page.clock.runFor(300); await B.page.click('#fx-ed-row'); await B.page.clock.runFor(300); await B.page.click('#fx-ed-done');
  const stocksB = await B.page.evaluate(() => localStorage.getItem('fx-term-layout-stocks'));
  assert.ok(await until(A.page, () => window.FynxSavedSettings.refresh().then(() => true)) || true);
  let got = null; for (let i = 0; i < 40 && got !== stocksB; i++) { await B.page.clock.runFor(1000); await A.page.evaluate(() => window.FynxSavedSettings.refresh()); await A.page.clock.runFor(1000); got = await A.page.evaluate(() => localStorage.getItem('fx-term-layout-stocks')); }
  assert.equal(got, stocksB, 'B’s Stocks layout reached A');
  assert.equal(await A.page.$eval('.fx-desk.on', n => n.textContent), 'ALL', 'A stays on the desk its user is looking at');
  for (const d of [A, B]) { assert.deepEqual(d.errors, []); await d.ctx.close(); }
});

test('account sync: offline edits are kept, and an older device never overwrites a newer change', async () => {
  const server = accountServer();
  const A = await boot({width: 1920, height: 1080, account: {server, uid: 'alice'}});
  assert.ok(await synced(A.page));
  // A goes offline and changes a setting.
  server.down = true;
  await A.page.evaluate(() => localStorage.setItem('fx-term-layout-bonds', '["curve","rates"]'));
  await A.page.clock.runFor(4000);
  // Later, B (online) sets the same setting to something newer.
  const B = await boot({width: 1440, height: 900, time: await pageNow(A.page) + 60000, account: {server, uid: 'alice'}});
  server.down = false; assert.ok(await synced(B.page));
  await B.page.evaluate(() => localStorage.setItem('fx-term-layout-bonds', '["gov","curve"]')); await B.page.clock.runFor(2000);
  for (let i = 0; i < 30 && (await server.settings('alice'))['fx-term-layout-bonds']?.v !== '["gov","curve"]'; i++) { await B.page.clock.runFor(1000); await new Promise(r => setTimeout(r, 30)); }
  // A reconnects: its older offline value must not replace B's newer one; A shows B's.
  await A.page.evaluate(() => window.dispatchEvent(new Event('online'))); 
  let a = null; for (let i = 0; i < 40 && a !== '["gov","curve"]'; i++) { await A.page.clock.runFor(1500); await A.page.evaluate(() => window.FynxSavedSettings.refresh()); await new Promise(r => setTimeout(r, 30)); a = await A.page.evaluate(() => localStorage.getItem('fx-term-layout-bonds')); }
  assert.equal(a, '["gov","curve"]', 'A shows the newer value'); assert.equal((await server.settings('alice'))['fx-term-layout-bonds'].v, '["gov","curve"]', 'the account kept the newer value');
  // A newer offline edit does win once it reaches the account.
  server.down = true; await A.page.evaluate(() => localStorage.setItem('fx-term-layout-bonds', '["term"]')); await A.page.clock.runFor(3000); server.down = false;
  let saved = null; for (let i = 0; i < 40 && saved !== '["term"]'; i++) { await A.page.clock.runFor(2000); await A.page.evaluate(() => window.FynxSavedSettings.flush()); await new Promise(r => setTimeout(r, 30)); saved = (await server.settings('alice'))['fx-term-layout-bonds']?.v; }
  assert.equal(saved, '["term"]', 'the offline edit made after B’s reached the account on reconnect');
  for (const d of [A, B]) await d.ctx.close();
});

test('account sync: accounts are private; signing out and in on a shared browser never mixes settings', async () => {
  const server = accountServer();
  const A = await boot({width: 1600, height: 1000, account: {server, uid: 'alice'}});
  assert.ok(await synced(A.page));
  await A.page.evaluate(() => localStorage.setItem('fx-term-layout-all', '["heat","top"]')); await A.page.clock.runFor(2000);
  for (let i = 0; i < 30 && !(await server.settings('alice'))['fx-term-layout-all']; i++) { await A.page.clock.runFor(1000); await new Promise(r => setTimeout(r, 30)); }
  // Bob signs in on the same browser: he does not see or receive Alice's layout.
  await A.page.evaluate(() => sessionStorage.setItem('test-uid', 'bob')); await A.page.reload(); await A.page.clock.runFor(1500);
  assert.ok(await synced(A.page));
  assert.equal(await layoutOf(A.page), null, 'Alice’s layout is not shown to Bob');
  await A.page.clock.runFor(15000);
  assert.deepEqual(Object.keys(await server.settings('bob')).filter(k => k === 'fx-term-layout-all'), [], 'nothing of Alice’s was uploaded into Bob’s account');
  // Bob's page cannot read or write Alice's account: the server binds every call to the signed-in user.
  const spoof = await A.page.evaluate(() => window.__acctCall({action: 'read', expectedUid: 'alice', domains: ['preferences']}));
  assert.equal(spoof.ok, false, 'reading another account is refused');
  // Alice signs back in: her layout comes back from her account.
  await A.page.evaluate(() => sessionStorage.setItem('test-uid', 'alice')); await A.page.reload(); await A.page.clock.runFor(1500);
  assert.ok(await synced(A.page)); assert.equal(await layoutOf(A.page), '["heat","top"]', 'Alice’s layout restored after signing back in');
  // Signed out: the device keeps working locally, nothing is sent.
  const writes = server.writes;
  await A.page.evaluate(() => sessionStorage.setItem('test-uid', '')); await A.page.reload(); await A.page.clock.runFor(3000);
  await A.page.evaluate(() => localStorage.setItem('fx-term-layout-all', '["guest"]')); await A.page.clock.runFor(15000);
  assert.equal(server.writes, writes, 'guests are device-only');
  await A.ctx.close();
});

test('account sync: settings saved before this update are migrated once, and a different older layout is kept as a choice', async () => {
  const server = accountServer();
  // Desktop customised before account saving existed.
  const A = await boot({width: 1920, height: 1080, account: {server, uid: 'alice'}, seed: {'fx-term-layout-all': '["heat","top","eco"]', 'fx-term-market-display': '{"enabled":false}'}});
  assert.ok(await synced(A.page));
  for (let i = 0; i < 30 && !(await server.settings('alice'))['fx-term-layout-all']; i++) { await A.page.clock.runFor(1000); await new Promise(r => setTimeout(r, 30)); }
  assert.equal((await server.settings('alice'))['fx-term-layout-all'].v, '["heat","top","eco"]', 'the existing desktop layout was saved to the account, not replaced by a default');
  assert.equal(await layoutOf(A.page), '["heat","top","eco"]', 'and the desktop still shows it');
  // A laptop with its own older layout: shows the account's, keeps its own as a one-click choice.
  const B = await boot({width: 1440, height: 900, time: await pageNow(A.page) + 5000, account: {server, uid: 'alice'}, seed: {'fx-term-layout-all': '["cb","curve"]'}});
  assert.ok(await synced(B.page));
  assert.equal(await layoutOf(B.page), '["heat","top","eco"]');
  assert.ok(await B.page.$('#fx-syncnote'), 'the laptop is told and offered its own layout');
  await B.page.click('#fx-syncnote .fx-chip-link'); await B.page.clock.runFor(500);
  assert.equal(await layoutOf(B.page), '["cb","curve"]');
  let v = null; for (let i = 0; i < 30 && v !== '["cb","curve"]'; i++) { await B.page.clock.runFor(1000); await new Promise(r => setTimeout(r, 30)); v = (await server.settings('alice'))['fx-term-layout-all']?.v; }
  assert.equal(v, '["cb","curve"]', 'choosing it saves it for every device');
  for (const d of [A, B]) await d.ctx.close();
});

/* ── FOCUS shows the selected market and nothing else in its place ───────────────────────────────────────────── */
// Every box of a FOCUS workspace: its title and text. A box may show context, but never another market as if it were this one.
const focusBoxes = page => page.$$eval('#fx-main > section.tp:not(.tp-empty)', ns => Object.fromEntries(ns.map(n => [n.id.replace('tp-', ''), {title: (n.querySelector('header h2')?.textContent || '').replace(/\s+/g, ' ').trim(), text: (n.querySelector('.tp-b')?.innerText || '').replace(/\s+/g, ' ').trim()}])));

test('FOCUS regression: META, BFLR and ANT never show EUR/USD, Apple’s statements or another company’s options', async () => {
  for (const [sym, via] of [['META', 'command'], ['BFLR', 'command'], ['ANT', 'command'], ['META', 'link'], ['BFLR', 'link'], ['ANT', 'link']]) {
    const {ctx, page, errors} = await boot({width: 1920, height: 1080, url: via === 'link' ? `?desk=stocks&sym=${sym}` : '?desk=stocks'});
    if (via === 'command') { await page.clock.runFor(1500); await command(page, sym); }
    await page.clock.runFor(4000);
    const b = await focusBoxes(page), label = `${sym} via ${via}`;
    assert.equal(await page.$eval('.fx-mode.on', n => n.textContent), 'FOCUS', label);
    assert.match(await page.evaluate(() => location.search), new RegExp('sym=' + sym), label + ': URL names the market');
    assert.ok(Object.keys(b).length >= 20, `${label}: a full workspace (${Object.keys(b).length} boxes)`);
    for (const [id, x] of Object.entries(b)) assert.doesNotMatch(x.title + ' ' + x.text, /EUR\s?\/?\s?USD/, `${label}: ${id} shows EUR/USD`);
    assert.match(b.fin.title, new RegExp('^FA' + sym), `${label}: financials are ${sym}'s`);
    assert.doesNotMatch(b.fin.text, /Apple Inc\.|CIK 320193/, `${label}: never Apple's statements`);
    if (sym === 'META') assert.match(b.fin.text, /Meta Platforms, Inc\. · CIK 1326801/, 'Meta is found under "META, METAM"');
    if (sym === 'BFLR') assert.match(b.fin.text, /BFLR is not in SEC EDGAR's company list/);
    if (sym === 'ANT') assert.match(b.fin.text, /no annual \(10-K\) US-GAAP statements for ANT yet/);
    assert.match(b.opt.title, new RegExp('^OPT' + sym + ' options'), `${label}: options title`);
    assert.doesNotMatch(b.opt.text, /AAPL|SPY/, `${label}: no other underlying's options`);
    assert.equal(await page.$eval('#tp-tools select', n => n.value), sym, `${label}: the position-size tool starts on ${sym}`);
    for (const id of ['committee', 'earnprev']) assert.doesNotMatch(b[id].text + b[id].title, /\b(MSFT|NVDA|AAPL)\b/, `${label}: ${id} reviews ${sym}`);
    assert.equal(await page.title(), `FYNX Finance World | Terminal · ${sym}`, label + ': page title');
    assert.deepEqual(errors, [], label);
    await ctx.close();
  }
});

test('FOCUS regression: an emerging-market pair and an uncovered coin get honest boxes, never EUR/USD or BTC in their place', async () => {
  {
    const {ctx, page, errors} = await boot({width: 1920, height: 1080, url: '?sym=' + encodeURIComponent('TRY=X')});
    await page.clock.runFor(4000);
    const b = await focusBoxes(page);
    assert.match(b.range.title + b.range.text, /USDTRY daily range.*not one of them/, 'no EUR/USD range for USD/TRY');
    assert.doesNotMatch(b.range.text + b.tools.text, /EURUSD|EUR\/USD/, 'range and calculator never fall back to EUR/USD');
    assert.match(b.bias.title, /pairs sharing USD or TRY \(USDTRY not covered\)/, 'Smart Bias says which pairs it shows and why');
    assert.match(b.mkts.title, /USDTRY and related markets/);
    assert.match(b.mkts.text, /^SYMBOL LAST CHG.{0,3}USDTRY/, 'the focused pair leads the market table');
    assert.deepEqual(errors, []); await ctx.close();
  }
  {
    const {ctx, page, errors} = await boot({width: 1920, height: 1080, url: '?sym=PEPE-USD'});
    await page.clock.runFor(4000);
    const b = await focusBoxes(page);
    for (const id of ['dom', 'oflow']) { assert.match(b[id].text, /PEPE is not one of them/, `${id} says the coin has no live book`); assert.doesNotMatch(b[id].text, /BTC\/USD|ETH\/USD/, `${id} shows no other coin`); }
    assert.deepEqual(errors, []); await ctx.close();
  }
});

test('FOCUS regression: rapid switching and back/forward never leave another market on screen', async () => {
  const {ctx, page, errors} = await boot({width: 1920, height: 1080, url: '?desk=stocks'});
  await page.clock.runFor(1500);
  for (const s of ['META', 'BFLR', 'EURUSD', 'ANT', 'BTC', 'META']) { await page.fill('#fx-command', s); await page.press('#fx-command', 'Enter'); await page.clock.runFor(120); }
  await page.clock.runFor(5000);
  let b = await focusBoxes(page);
  assert.match(await page.evaluate(() => location.search), /sym=META/);
  for (const id of ['focus', 'squote', 'fin', 'opt', 'snews', 'story', 'vstat']) assert.match(b[id].title + ' ' + b[id].text, /META|Meta/, `${id} shows META after rapid switching (stale responses discarded): ${b[id].title}`);
  for (const [id, x] of Object.entries(b)) assert.doesNotMatch(x.title, /\b(BFLR|ANT|EURUSD|BTC)\b/, `${id} kept an earlier market: ${x.title}`);
  // Back to ALL restores the saved desk layout; the browser's Back returns to META.
  await command(page, 'ALL'); await page.clock.runFor(1500);
  assert.equal(await page.$eval('.fx-mode.on', n => n.textContent), 'ALL');
  assert.doesNotMatch(await page.evaluate(() => location.search), /sym=/);
  await page.reload(); await page.clock.runFor(2500);
  assert.equal(await page.$eval('.fx-mode.on', n => n.textContent), 'ALL', 'refresh keeps ALL');
  await page.goto(page.url().replace(/\?.*$/, '') + '?sym=ANT'); await page.clock.runFor(4000);
  b = await focusBoxes(page); assert.match(b.focus.title, /ANT/); assert.match(b.fin.title, /^FAANT/);
  assert.deepEqual(errors, []); await ctx.close();
});

test('FOCUS: an old saved FOCUS layout with only a few boxes does not leave the workspace empty (and is kept)', async () => {
  const {ctx, page, errors} = await boot({width: 1920, height: 1080, seed: {'fx-term-layout-sym-stock': JSON.stringify(['range', null, null, null, null, null, null, null, null, null, null, null, null, null, null, null])}, url: '?sym=META'});
  await page.clock.runFor(4000);
  const b = await focusBoxes(page);
  assert.ok(Object.keys(b).length >= 20, `full workspace (${Object.keys(b).length} boxes), not one chart`);
  assert.equal(await page.evaluate(() => localStorage.getItem('fx-term-layout-sym-stock')), JSON.stringify(['range', null, null, null, null, null, null, null, null, null, null, null, null, null, null, null]), 'the saved layout is not deleted');
  assert.deepEqual(errors, []); await ctx.close();
});

// World desk on the real MapLibre engine: style menu with MapTiler fallbacks, every Globe layer drawn, world search.
const MAPLIBRE_DIR = process.env.MAPLIBRE_DIR || path.join(root, 'node_modules/maplibre-gl/dist');
const SHIPS = {version: 1, generatedAt: '2026-11-26T17:00:00Z', total: 3,
  vessels: [{name: 'EVER GIVEN', mmsi: 353136000, kind: 'cargo', lat: 30.0, lon: 32.55, sog: 10.4, dest: 'ROTTERDAM', eta: '12-05 06:00'},
    {name: 'FRONT ALTAIR', mmsi: 538005492, kind: 'tanker', lat: 26.5, lon: 56.4, sog: 0.1, dest: 'FUJAIRAH'},
    {name: 'PILOT 7', mmsi: 247000001, kind: 'other', lat: 44.4, lon: 8.9, sog: 4}],
  chokepoints: {'Strait of Hormuz': [[25.8, 55.8], [27.2, 57.2]], 'Suez Canal': [[29.8, 32.2], [31.4, 32.7]]},
  counts: {'Strait of Hormuz': {ships: 41, tankers: 29, cargo: 12, waiting: 6}, 'Suez Canal': {ships: 18, tankers: 4, cargo: 14, waiting: 2}}};
const mapStyle = id => ({version: 8, name: id, glyphs: 'https://api.maptiler.com/fonts/{fontstack}/{range}.pbf?key=TESTKEY', sources: {},
  layers: [{id: 'bg-' + id, type: 'background', paint: {'background-color': id.startsWith('dataviz') ? '#101418' : '#1b2a22'}}]});
const satelliteRoutes = calls => (url, route, json) => {
  if (url.hostname === 'unpkg.com' && url.pathname.includes('maplibre-gl')) {
    const f = path.join(MAPLIBRE_DIR, path.basename(url.pathname));
    route.fulfill({contentType: f.endsWith('.css') ? 'text/css' : 'text/javascript', body: fs.readFileSync(f)}); return true;
  }
  if (url.pathname === '/assets/config/satellite.json') { json(route, {key: 'TESTKEY'}); return true; }
  if (url.hostname === 'raw.githubusercontent.com' && url.pathname.endsWith('/ships.json')) { json(route, SHIPS); return true; }
  if (url.hostname === 'api.maptiler.com') {
    calls.push(url.pathname);
    const m = url.pathname.match(/^\/maps\/([^/]+)\/style\.json$/);
    // This key has the old satellite id, the new dark id, and no Toner at all.
    if (m) { const ok = ['satellite', 'hybrid-v4', 'dataviz-v4-dark', 'ocean'].includes(m[1]); route.fulfill(ok ? {contentType: 'application/json', body: JSON.stringify(mapStyle(m[1]))} : {status: 404, body: '{}'}); return true; }
    if (url.pathname.startsWith('/geocoding/')) { json(route, {features: [{text: 'Rotterdam', place_name: 'Rotterdam, South Holland, Netherlands', center: [4.48, 51.92], place_type: ['municipality']}]}); return true; }
    route.fulfill({status: 404, body: ''}); return true;
  }
  return false;
};

test('WORLD satellite: base-map menu, Globe-parity layers on the real engine, world search', {skip: !fs.existsSync(path.join(MAPLIBRE_DIR, 'maplibre-gl.js')) && 'maplibre-gl not installed (MAPLIBRE_DIR)'}, async () => {
  const calls = [];
  const {ctx, page, errors} = await boot({intercept: satelliteRoutes(calls), url: '?desk=world', init: () => { window.__log = []; const ow = console.warn; console.warn = (...a) => { window.__log.push('WARN ' + a.map(x => x?.stack || x?.message || String(x)).join(' ')); ow(...a); }; const mon = {report: (a, b, e) => window.__log.push('REPORT ' + b + ' ' + (e?.stack || e))}; Object.defineProperty(window, 'FynxMonitor', {get: () => mon, set() {}}); }});
  for (let i = 0; i < 40 && !(await page.$('.fx-gstage .fx-sat-modes button')); i++) { await page.clock.runFor(500); await page.waitForTimeout(25); }
  await page.waitForSelector('.fx-gstage .fx-sat-modes button', {timeout: 5000});
  await page.clock.runFor(3000);
  await page.click('.fx-sat-modes button[data-mode="satellite"]');
  const probe = () => page.evaluate(() => {
    const m = document.querySelector('.fx-sat-map')?.fxMap; if (!m || !m.isStyleLoaded() || !m.getSource('intel')) return null;
    const n = k => m.getSource(k)?._data?.features?.length ?? m.getSource(k)?.serialize?.().data?.features?.length ?? null;
    const props = k => (m.getSource(k)?.serialize?.().data?.features || []).map(f => f.properties);
    return {style: m.getStyle().name, layers: m.getStyle().layers.map(l => l.id), ships: n('shipping'), chokes: props('chokes').map(p => p.label), intel: n('intel'),
      lights: n('lights'), zones: n('zones'), pipes: n('pipelines'), layersOn: props('intel').map(p => p.layer),
      icons: ['fx-conflict', 'fx-nuclear', 'fx-chokes', 'fx-hatch', 'fx-bases'].filter(x => m.hasImage(x)), cluster: !!m.getSource('intel').serialize().cluster};
  });
  const until = async (fn, what) => { for (let i = 0; i < 80; i++) { await page.clock.runFor(250); await page.waitForTimeout(25); const v = await fn(); if (v) return v; } throw new Error('timed out: ' + what); };
  let st = await until(probe, 'satellite map with overlays');
  assert.equal(st.style, 'satellite', 'satellite-v4 is missing for this key, so the older id is used');
  for (const id of ['sat-conflict-hatch', 'sat-zones-line', 'sat-pipelines', 'sat-country-status', 'sat-ships', 'sat-chokes', 'intel-halo', 'intel-icons', 'intel-labels']) assert.ok(st.layers.includes(id), 'layer ' + id);
  assert.equal(st.ships, 2, 'every tanker and cargo ship ("other" is off by default, as on the Globe), no clustering');
  assert.equal(st.cluster, false);
  assert.deepEqual(st.chokes.sort(), ['Strait of Hormuz · 41', 'Suez Canal · 18']);
  assert.ok(st.lights > 150, 'country lights for every country'); assert.ok(st.zones > 5, 'long-running conflict areas');
  // Layer switches drive the satellite map too: pipelines and nuclear sites are off by default, switch them on.
  for (const k of ['pipelines', 'nuclear']) if (!(await page.isChecked('#ilp-' + k))) await page.click('#ilp-' + k);
  st = await until(async () => { const p = await probe(); return p && p.pipes > 10 && p.layersOn.includes('nuclear') && p; }, 'pipelines and nuclear sites drawn');
  assert.equal(st.icons.length, 5, 'the Globe icon set is registered: ' + st.icons);
  // Base-map menu: Toner is not enabled for this key, Intelligence dark is (new id), and the overlays come back.
  await page.click('.fx-sat-stylebtn');
  assert.equal(await page.isVisible('.fx-sat-stylelist'), true);
  assert.ok((await page.$$eval('.fx-sat-stylelist button', b => b.length)) >= 14, 'every MapTiler style offered');
  await page.click('.fx-sat-stylelist button[data-style="toner"]');
  await until(() => page.$eval('.fx-sat-stylelist button[data-style="toner"]', b => b.disabled), 'toner marked unavailable');
  assert.equal(await page.evaluate(() => document.querySelector('.fx-sat-map').fxMap.getStyle().name), 'satellite', 'an unavailable style leaves the map as it was');
  await page.click('.fx-sat-stylebtn'); await page.click('.fx-sat-stylelist button[data-style="dark"]');
  st = await until(async () => { const p = await probe(); return p && p.style === 'dataviz-v4-dark' && p; }, 'dark style with overlays');
  assert.equal(st.ships, 2); assert.ok(st.layers.includes('intel-icons') && st.layers.includes('sat-chokes'), 'overlays redrawn on the new style');
  assert.match(await page.textContent('.fx-sat-stylebtn'), /Intelligence dark/);
  await shot(page, 'world-satellite-dark.png');
  assert.deepEqual(await page.evaluate(() => window.__log.filter(x => /^WARN Satellite/.test(x))), [], 'MapLibre accepted every layer');
  assert.equal(await page.evaluate(() => localStorage.getItem('fx-term-world-map-style')), 'dark', 'choice saved (and synced with the account)');
  // World search: ship by name, chokepoint, place worldwide, and an honest "nothing in FYNX data".
  await page.fill('.fx-wsearch-in', 'ever given'); await page.clock.runFor(400);
  await until(() => page.$('.fx-wsearch-r'), 'ship result');
  assert.equal(await page.textContent('.fx-wsearch-h'), 'Ships');
  await page.press('.fx-wsearch-in', 'Enter');
  const center = await until(async () => { const c = await page.evaluate(() => { const m = document.querySelector('.fx-sat-map').fxMap; return m.getZoom() > 6 ? m.getCenter().toArray() : null; }); return c; }, 'fly to ship');
  assert.ok(Math.abs(center[0] - 32.55) < 0.5 && Math.abs(center[1] - 30) < 0.5, 'map flew to the ship: ' + center);
  await until(() => page.$('.maplibregl-popup'), 'ship card');
  assert.match(await page.textContent('.maplibregl-popup'), /EVER GIVEN[\s\S]*Destination: ROTTERDAM[\s\S]*MMSI 353136000/);
  await page.fill('.fx-wsearch-in', 'hormuz'); await page.clock.runFor(400); await until(() => page.$('.fx-wsearch-r'), 'chokepoint');
  assert.match(await page.textContent('.fx-wsearch-list'), /Chokepoints[\s\S]*Strait of Hormuz[\s\S]*41 ships inside now/);
  await page.fill('.fx-wsearch-in', 'rotterdam port authority'); await page.clock.runFor(400);
  await until(() => page.evaluate(() => /Places worldwide/.test(document.querySelector('.fx-wsearch-list')?.textContent || '')), 'geocoder results');
  assert.match(await page.textContent('.fx-wsearch-none'), /Nothing in FYNX’s world data matches/);
  assert.ok(calls.some(c => c.startsWith('/geocoding/')), 'MapTiler geocoding used with the deployed key');
  // Search from the Globe too: a nuclear site opens the Globe's own event card.
  await page.click('.fx-sat-modes button[data-mode="globe"]');
  await page.fill('.fx-wsearch-in', 'zaporizhzhia'); await page.clock.runFor(400); await until(() => page.$('.fx-wsearch-r'), 'site result');
  await page.press('.fx-wsearch-in', 'Enter');
  await until(() => page.isVisible('.fx-icard'), 'globe event card');
  assert.match(await page.textContent('.fx-icard'), /Zaporizhzhia/i);
  assert.equal(await page.$('.fx-sat-map'), null, 'stays on the Globe');
  await shot(page, 'world-search.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

// Drag across every chart and visual panel the way a user does (crosshair, drawing, zoom gestures): nothing on a
// chart may turn into a browser text selection (the grey-green "copied" look), on any desk.
async function dragSelects(page) {
  return page.evaluate(() => {
    const out = [];
    for (const n of document.querySelectorAll('#fx-main svg, #fx-main canvas, #fx-page svg, #fx-page canvas')) {
      const r = n.getBoundingClientRect(); if (r.width < 60 || r.height < 40) continue;
      const sel = getSelection(); sel.removeAllRanges();
      // What a press-and-drag across the chart selects: a range from its top-left to its bottom-right point.
      const a = document.caretRangeFromPoint(r.left + 4, r.top + 4), b = document.caretRangeFromPoint(r.right - 4, r.bottom - 4);
      if (!a || !b) continue;
      try { sel.setBaseAndExtent(a.startContainer, a.startOffset, b.startContainer, b.startOffset); } catch { continue; }
      const style = getComputedStyle(n), sel2 = getSelection();
      const hit = sel2.rangeCount && sel2.containsNode(n, true) && style.userSelect !== 'none' && style.webkitUserSelect !== 'none';
      if (hit) out.push((n.closest('section.tp')?.id || n.closest('#fx-page') && 'page') + ' ' + n.tagName.toLowerCase());
      sel.removeAllRanges();
    }
    return [...new Set(out)];
  });
}
test('dragging on charts never selects them (no grey-green highlight) on any desk or chart page', {skip: !process.env.FYNX_SELECT_PROBE && false}, async () => {
  const {ctx, page, errors} = await boot({width: 1920, height: 1080});
  const bad = [];
  for (const d of ['DASHBOARD', 'WORLD', 'QUANT', 'STOCKS', 'FOREX', 'CRYPTO', 'ALL']) { await command(page, d); await page.clock.runFor(2500); for (const x of await dragSelects(page)) bad.push(d + ': ' + x); }
  await command(page, 'DXY'); await page.clock.runFor(1500); await command(page, 'GP'); await page.clock.runFor(2500); for (const x of await dragSelects(page)) bad.push('GP page: ' + x);
  assert.deepEqual(bad, [], 'charts that become selectable when dragged');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('WORLD search: initial ArrowUp selects the last option and arrows wrap', async () => {
  const {ctx, page} = await boot({url: '?desk=world'});
  try {
    for (let i = 0; i < 40 && !(await page.$('.fx-wsearch-in')); i++) { await page.clock.runFor(500); await page.waitForTimeout(25); }
    await page.waitForSelector('.fx-wsearch-in');
    await page.fill('.fx-wsearch-in', 'a'); // local-only query, so geocoder responses cannot reset selection
    await page.clock.runFor(400);
    await page.waitForSelector('.fx-wsearch-r');
    const ids = await page.$$eval('.fx-wsearch-r', opts => opts.map(o => o.id));
    assert.ok(ids.length > 2, 'fixture must offer multiple search results');
    const selected = () => page.$eval('.fx-wsearch-in', n => n.getAttribute('aria-activedescendant'));
    await page.press('.fx-wsearch-in', 'ArrowUp');
    assert.equal(await selected(), ids[ids.length - 1]);
    await page.press('.fx-wsearch-in', 'ArrowDown');
    assert.equal(await selected(), ids[0]);
    await page.press('.fx-wsearch-in', 'ArrowUp');
    assert.equal(await selected(), ids[ids.length - 1]);
  } finally { await ctx.close(); }
});

test('WORLD satellite on iPhone: search and map menu fit the toolbar', {skip: !fs.existsSync(path.join(MAPLIBRE_DIR, 'maplibre-gl.js')) && 'maplibre-gl not installed (MAPLIBRE_DIR)'}, async () => {
  const calls = [];
  const {ctx, page, errors} = await boot({intercept: satelliteRoutes(calls), url: '?desk=world', phone: true, width: 390, height: 844});
  for (let i = 0; i < 40 && !(await page.$('.fx-gstage .fx-sat-modes button')); i++) { await page.clock.runFor(500); await page.waitForTimeout(25); }
  await page.locator('.fx-gstage').scrollIntoViewIfNeeded();
  await page.click('.fx-sat-modes button[data-mode="satellite"]');
  for (let i = 0; i < 40 && !(await page.evaluate(() => !!document.querySelector('.fx-sat-map')?.fxMap?.getSource('intel'))); i++) { await page.clock.runFor(500); await page.waitForTimeout(25); }
  const box = await page.evaluate(() => { const r = e => e.getBoundingClientRect(); const s = r(document.querySelector('.fx-gstage')), q = r(document.querySelector('.fx-wsearch-in')), m = r(document.querySelector('.fx-sat-stylebtn'));
    return {stageW: s.width, q: [q.left - s.left, q.right - s.left, q.height], m: [m.left - s.left, m.right - s.left]}; });
  assert.ok(box.q[0] >= 0 && box.q[1] <= box.stageW + 1 && box.q[2] >= 36, 'search box fits and is a 36px+ touch target: ' + JSON.stringify(box));
  assert.ok(box.m[0] >= 0 && box.m[1] <= box.stageW + 1, 'map menu fits: ' + JSON.stringify(box));
  await shot(page, 'world-satellite-phone-map.png');
  await page.fill('.fx-wsearch-in', 'suez'); await page.clock.runFor(400); await page.waitForSelector('.fx-wsearch-r');
  const list = await page.evaluate(() => { const r = document.querySelector('.fx-wsearch-list').getBoundingClientRect(); return [r.left, r.right, innerWidth]; });
  assert.ok(list[0] >= 0 && list[1] <= list[2] + 1, 'results fit the screen: ' + list);
  await shot(page, 'world-satellite-phone.png');
  assert.deepEqual(errors, []); await ctx.close();
});

test('a real press-and-drag across any chart selects nothing (and in Safari would without the fix)', async () => {
  const webkit = process.env.FYNX_BROWSER === 'webkit', report = {};
  for (const disableFix of [false, true]) {
    const {ctx, page, errors} = await boot({width: 1920, height: 1080});
    const hits = [];
    for (const d of ['DASHBOARD', 'WORLD', 'QUANT', 'STOCKS', 'FOREX', 'ALL']) {
      await command(page, d); await page.clock.runFor(2500);
      // Control run: undo both copies of the fix (the injected style and the stylesheet rule).
      if (disableFix) await page.evaluate(() => { document.getElementById('fynx-visuals-css')?.remove(); if (!document.getElementById('undo-fix')) { const st = document.createElement('style'); st.id = 'undo-fix'; st.textContent = 'svg,svg *,canvas,.fx-chartwrap,.fx-chartwrap *,.hm-stage,.hm-stage *,.hm-fill,.hm-fill *,.fx-ql-chart,.fx-ql-chart *,.fx-ql-net,.fx-ql-net *,.fx-of-stage,.fx-of-stage *,[class*=chart],[class*=chart] *{-webkit-user-select:auto!important;user-select:auto!important}'; document.head.append(st); } });
      const targets = await page.$$eval('#fx-main svg, #fx-main canvas', ns => ns.map((n, i) => { n.dataset.dragTest = String(i); const r = n.getBoundingClientRect(); return {i, w: r.width, h: r.height, id: n.closest('section.tp')?.id || '?'}; }).filter(t => t.w >= 120 && t.h >= 80));
      for (const t of targets) {
        const el = await page.$(`[data-drag-test="${t.i}"]`); await el.scrollIntoViewIfNeeded(); const b = await el.boundingBox(); if (!b) continue;
        await page.evaluate(() => getSelection().removeAllRanges());
        await page.mouse.move(b.x + 8, b.y + 8); await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps: 5}); await page.mouse.move(b.x + b.width - 8, b.y + b.height - 8, {steps: 5}); await page.mouse.up();
        if (await page.evaluate(i => { const s = getSelection(), n = document.querySelector(`[data-drag-test="${i}"]`); return s.rangeCount > 0 && !s.isCollapsed && s.containsNode(n, true); }, t.i)) hits.push(`${d} ${t.id}`);
        await page.keyboard.press('Escape');
      }
    }
    report[disableFix ? 'withoutFix' : 'withFix'] = [...new Set(hits)];
    if (!disableFix) assert.deepEqual(report.withFix, [], 'with the fix, dragging selects no chart');
    assert.deepEqual(errors, []);
    await ctx.close();
  }
  console.log('# drag-select report ' + JSON.stringify(report));
  if (webkit) assert.ok(report.withoutFix.length > 0, 'in WebKit the bug reproduces without the fix');
});

test('text you may want to copy (headlines, prices, tables) stays selectable', async () => {
  const {ctx, page, errors} = await boot({width: 1920, height: 1080});
  await page.clock.runFor(2500);
  const r = await page.evaluate(() => ['#fx-main table td', '#fx-main .fx-empty, #fx-main p', '.fx-hl'].map(sel => { const n = document.querySelector(sel); return n ? [sel, getComputedStyle(n).userSelect || getComputedStyle(n).webkitUserSelect] : [sel, 'missing']; }));
  for (const [sel, v] of r) assert.notEqual(v, 'none', `${sel} is still selectable`);
  assert.deepEqual(errors, []); await ctx.close();
});

/* ---------- MCVAR: synthetic aligned daily closes at the 250-day warm-up boundary ---------- */
function mcvarCloses(returns) {
  const dates = [];
  for (let t = Date.UTC(2025, 0, 1); dates.length <= returns; t += 86400000) {
    const day = new Date(t);
    if (day.getUTCDay() % 6) dates.push(day.toISOString().slice(0, 10));
  }
  const prices = (initial, phase) => dates.map((_, i) => initial * Math.exp(i / 2000 + Math.sin(i / phase) / 10));
  return {dates, series: {SPY: prices(100, 7), TLT: prices(110, 11)}};
}
for (const width of [1365, 390]) {
  for (const count of [250, 251, 252, 285]) {
    test(`MCVAR shows the backtest for ${count} returns at ${width}px`, async () => {
      const payload = mcvarCloses(count);
      const {ctx, page, errors} = await boot({width, phone: width === 390, plan: {tier: 'free'}, intercept(url, route, json) {
        if (url.pathname === '/fn/market.js' && url.searchParams.get('op') === 'closes' &&
            url.searchParams.get('symbols')?.split(',').every(s => s === 'SPY' || s === 'TLT')) return json(route, payload);
      }});
      try {
        await command(page, 'MCVAR');
        const card = page.locator('.fx-ql-card').filter({has: page.getByRole('heading', {name: 'DID REALITY BEAT THE MODEL? (1-DAY VAR BACKTEST)'})});
        await card.waitFor();
        await page.clock.runFor(100);
        assert.equal((await usageCharges(page)).filter(c => c.key.startsWith('Portfolio risk simulator|')).length, 1);
        assert.equal(await page.getByRole('img', {name: /Distribution of 10,000/}).count(), 1, 'simulation still renders');
        for (const label of ['Historical simulation', 'Normal (parametric)']) {
          const tab = card.getByRole('button', {name: label, exact: true});
          await (width === 390 ? tab.tap() : tab.click());
          const chart = card.getByRole('img', {name: /Daily portfolio returns/});
          if (count === 250) {
            assert.equal(await chart.count(), 0);
            assert.equal(await card.locator('.fx-ql-streaks').isVisible(), false);
            assert.equal(await card.locator('.fx-ql-chart').isVisible(), false);
            assert.equal(await card.getByText('Not enough history for a backtest.', {exact: true}).isVisible(), true);
            continue;
          }
          assert.match(await card.locator('.fx-ql-verdict').innerText(), new RegExp(`of ${count - 250} days`));
          const plot = await chart.evaluate(svg => ({
            size: svg.viewBox.baseVal.width,
            rectangles: [...svg.querySelectorAll('rect')].map(rect => [rect.x.baseVal.value, rect.width.baseVal.value]),
            dates: [...svg.querySelectorAll('text')].map(n => n.textContent).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s)),
            point: svg.querySelector('circle')?.outerHTML,
            markup: svg.innerHTML,
          }));
          assert.doesNotMatch(plot.markup, /NaN|Infinity/);
          assert.equal(plot.rectangles.length, count - 250);
          assert.ok(plot.rectangles.every(([x, w]) => x >= 0 && x + w <= plot.size + 0.01), 'bars stay inside the chart');
          const actualDates = payload.dates.slice(251), middle = Math.floor(actualDates.length / 2);
          const expectedDates = [...new Set([actualDates[0], actualDates[middle], actualDates.at(-1)])];
          assert.deepEqual(plot.dates, expectedDates);
          if (count === 251) {
            const [x, w] = plot.rectangles[0];
            assert.ok(Math.abs(x + w / 2 - (46 + (plot.size - 46 - 8) / 2)) < 0.01, 'the single return is centered');
            assert.ok(plot.point, 'a lone VaR value has a visible marker, not a path with only a move command');
          }
        }
        assert.deepEqual(errors, []);
      } finally {
        await ctx.close();
      }
    });
  }
}

for (const width of [1365, 390]) {
  test(`MCVAR with no remaining analysis allowance stays locked before requesting closes at ${width}px`, async () => {
    const phone = width === 390;
    const {ctx, page, seen} = await boot({width, phone, plan: {tier: 'free', used: 5}});
    try {
      await command(page, phone ? 'RISKSIM' : 'MCVAR');
      const body = page.locator('#fx-page-body');
      const lock = body.locator('.fxp-lock');
      await lock.waitFor();
      assert.match(await lock.innerText(), /Portfolio risk simulator is ready/);
      assert.equal(await body.locator('.fx-ql-page, .fx-ql-streaks').count(), 0);
      assert.equal(seen.some(url => new URL(url).searchParams.get('op') === 'closes'), false);
    } finally {
      await ctx.close();
    }
  });

  test(`MCVAR shows ranked VaR miss streaks for the selected method at ${width}px`, async () => {
    const returns = Array.from({length: 250}, (_, i) => i === 5 ? -0.2 : i % 2 ? -0.01 : 0.01)
      .concat([-0.018, -0.06, -0.017, 0.015, -0.10, -0.017, 0.015, -0.015, 0.015, -0.012]);
    const data = mcvarCloses(returns.length), prices = [100];
    for (const r of returns) prices.push(prices.at(-1) * (1 + r));
    data.series = {SPY: prices, TLT: prices.map(p => p * 1.1)};
    let loads = 0;
    const {ctx, page, errors} = await boot({width, phone: width === 390, plan: {tier: 'pro'}, intercept(url, route, json) {
      if (url.pathname === '/fn/market.js' && url.searchParams.get('op') === 'closes' &&
          url.searchParams.get('symbols')?.split(',').every(s => s === 'SPY' || s === 'TLT')) {
        loads++; return json(route, data);
      }
    }});
    const activate = node => width === 390 ? node.tap() : node.press('Enter');
    try {
      await command(page, width === 390 ? 'RISKSIM' : 'MCVAR');
      const card = page.locator('.fx-ql-card').filter({has: page.getByRole('heading', {name: 'DID REALITY BEAT THE MODEL? (1-DAY VAR BACKTEST)'})});
      await card.waitFor();
      await page.clock.runFor(100);
      const summary = card.getByText('Inspect VaR miss streaks', {exact: true});
      const list = card.getByRole('list');
      await activate(summary);
      const dates = data.dates.slice(251);
      const rows = () => list.getByRole('listitem').allTextContents();
      const historical = await rows();
      assert.equal(historical.length, 4);
      assert.ok(historical[0].includes(`${dates[0]} to ${dates[2]} · 3 observations`));
      assert.ok(historical[0].includes(`Worst excess on ${dates[1]}: actual −6.00%, VaR cutoff −1.00%, 5.00 pp beyond`));
      assert.ok(historical[1].includes(`${dates[4]} to ${dates[5]} · 2 observations`), 'length ranks above worse pair excess');
      assert.ok(historical[2].startsWith(dates[7]));
      assert.ok(historical[3].startsWith(dates[9]));
      assert.match(await card.locator('.fx-ql-verdict').innerText(), /7 of 10 days/);
      const normal = card.getByRole('button', {name: 'Normal (parametric)', exact: true});
      await activate(normal);
      const parametric = await rows();
      assert.equal(parametric.length, 2);
      assert.ok(parametric[0].includes(`${dates[4]} · 1 observation`));
      assert.ok(parametric[1].includes(`${dates[1]} · 1 observation`));
      assert.match(await card.locator('.fx-ql-verdict').innerText(), /2 of 10 days/);
      if (width !== 390) assert.equal(await normal.evaluate(node => document.activeElement === node), true);
      assert.equal(await card.evaluate(node => node.scrollWidth <= node.clientWidth + 1), true, 'no horizontal overflow');
      assert.equal(loads, 1);
      assert.equal((await usageCharges(page)).filter(c => c.key.startsWith('Portfolio risk simulator|')).length, 1);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

function valuePeerFixture() {
  const ids = {AAPL: 320193, AAA: 101, BBB: 102, ZERO: 103, NOPX: 104, NOSEC: 105};
  const periods = ['2025-12-31', '2024-12-31'];
  const facts = (name, rev, income, eps, fcf) => ({name, periods, annual: Object.fromEntries(periods.map(d =>
    [d, Object.fromEntries(Object.entries({revenue: rev, income, eps, operatingCash: fcf + 1, capex: 1}).map(([k, v]) => [k, {value: v}]))]))});
  const filing = {320193: facts('Subject', 200, 20, 2, 30), 101: facts('A', 100, 20, 2, -4), 102: facts('B', 200, -10, -1, 8),
    103: facts('Zero sales', 0, 20, 2, 10), 104: facts('No close', 150, 20, 2, 15)};
  const closes = {AAA: [20, 20], BBB: [30, 30], ZERO: [15, 15], NOSEC: [25, 25]};
  const seen = [];
  function intercept(url, route, json) {
    if (url.pathname.endsWith('/webResearchData') && url.searchParams.get('action') === 'directory') {
      return json(route, {companies: Object.entries(ids).map(([symbol, cik]) => ({symbol, cik}))});
    }
    if (url.pathname.endsWith('/webResearchData') && url.searchParams.get('action') === 'financials') {
      const cik = url.searchParams.get('cik'); seen.push('filings:' + cik); return json(route, filing[cik] || {});
    }
    if (url.pathname === '/fn/market.js' && url.searchParams.get('op') === 'bars') {
      const symbol = url.searchParams.get('symbol'); seen.push('bars:' + symbol);
      return json(route, {c: Array.from({length: 280}, (_, i) => 100 + i / 50 + Math.sin(i / (symbol === 'SPY' ? 4 : 3)))});
    }
    if (url.pathname === '/fn/market.js' && url.searchParams.get('op') === 'closes') {
      const list = url.searchParams.get('symbols').split(','); seen.push('closes:' + list.join(','));
      return json(route, {dates: ['2026-11-18', '2026-11-19'], series: Object.fromEntries(list.filter(s => closes[s]).map(s => [s, closes[s]]))});
    }
  }
  return {seen, intercept};
}

for (const width of [1365, 390]) {
  test(`VALUE explains which peers are in each existing median at ${width}px`, async () => {
    const fixture = valuePeerFixture(), phone = width === 390;
    const {ctx, page, errors} = await boot({width, phone, plan: {tier: 'pro'}, intercept: fixture.intercept,
      seed: {'fx-term-value': JSON.stringify({sym: 'AAPL', peers: 'AAPL AAA BBB ZERO NOPX NOSEC AAA'})}});
    try {
      await command(page, phone ? 'COMPS' : 'VALUE');
      const peerMedian = page.getByRole('row').filter({hasText: 'Peer median'});
      await peerMedian.waitFor({timeout: 4000}).catch(async e => {
        e.message += '\n' + (await page.locator('#fx-page-body').textContent())?.slice(0, 1800) + '\n' + JSON.stringify({calls: fixture.seen, errors});
        throw e;
      });
      assert.deepEqual((await peerMedian.getByRole('cell').allTextContents()).slice(2, 5), ['8.8×', '1.8×', '26.3×']);
      const calls = [...fixture.seen], charges = await usageCharges(page);
      assert.equal(calls.filter(x => x === 'closes:AAA,BBB,ZERO,NOPX,NOSEC').length, 1);
      assert.equal(charges.filter(x => x.key.startsWith('Valuation workbench|')).length, 1);
      const details = page.locator('.fx-an-peer-coverage'), summary = details.getByText('Inspect peer coverage', {exact: true});
      await summary.waitFor({timeout: 3500});
      await (phone ? summary.tap() : summary.press('Enter'));
      await details.getByText('3 of 5 selected peers have comparable rows.', {exact: true}).waitFor();
      const select = details.getByLabel('Valuation multiple');
      for (const [metric, label, included, excluded] of [['pe', 'P/E', ['AAA', 'ZERO'], 'BBB'],
        ['ps', 'P/S', ['AAA', 'BBB'], 'ZERO'], ['pfcf', 'P/FCF', ['BBB', 'ZERO'], 'AAA']]) {
        await select.selectOption(metric);
        assert.equal(await details.getByRole('status').innerText(), label + ' uses 2 of 5 selected peers.');
        assert.deepEqual(await details.locator('[data-peer-state="included"]').allTextContents(), included);
        assert.deepEqual(await details.locator('[data-peer-state="excluded"]').allTextContents(), [excluded]);
        assert.deepEqual(await details.locator('[data-peer-state="missing"]').allTextContents(), ['NOPX', 'NOSEC']);
      }
      assert.equal(await details.evaluate(n => n.scrollWidth <= n.clientWidth + 1), true);
      assert.deepEqual(fixture.seen, calls);
      assert.deepEqual(await usageCharges(page), charges);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
  test(`VALUE retains the exhausted analysis gate at ${width}px`, async () => {
    const fixture = valuePeerFixture(), phone = width === 390;
    const {ctx, page} = await boot({width, phone, plan: {tier: 'free', used: 5}, intercept: fixture.intercept});
    try {
      const initialCalls = [...fixture.seen];
      await command(page, phone ? 'COMPS' : 'VALUE');
      await page.locator('#fx-page-body .fxp-lock').waitFor();
      assert.equal(await page.locator('.fx-an-peer-coverage').count(), 0);
      assert.deepEqual(fixture.seen, initialCalls);
    } finally { await ctx.close(); }
  });
}

test('VALUE explains selected peers when none qualify, and distinguishes no selected peers', async () => {
  const fixture = valuePeerFixture();
  const {ctx, page} = await boot({width: 1365, plan: {tier: 'pro'}, intercept: fixture.intercept,
    seed: {'fx-term-value': JSON.stringify({sym: 'AAPL', peers: 'NOPX NOSEC'})}});
  try {
    await command(page, 'VALUE');
    const details = page.locator('.fx-an-peer-coverage');
    const summary = details.getByText('Inspect peer coverage', {exact: true});
    await summary.click({timeout: 3500});
    assert.equal(await details.getByRole('status').innerText(), 'P/E uses 0 of 2 selected peers. No median is available.');
    assert.deepEqual(await details.locator('[data-peer-state="missing"]').allTextContents(), ['NOPX', 'NOSEC']);
    await page.getByRole('textbox', {name: 'Peers', exact: true}).fill('AAPL');
    await page.getByRole('button', {name: 'Use peers', exact: true}).click();
    await page.clock.runFor(600);
    await page.getByText('No peer symbols in this comparison.', {exact: true}).waitFor();
    assert.equal(await details.count(), 0);
  } finally { await ctx.close(); }
});

for (const width of [1365, 390]) {
  test(`Chart toolbar: range, tool and compare preserve keyboard focus after redraw at ${width}px`, async () => {
    const phone = width === 390;
    const {ctx, page, errors} = await boot({width, height: phone ? 844 : 980, phone, blockSockets: true, url: '#chart/AAPL'});
    try {
      const pageView = page.locator('#fx-page');
      const control = name => pageView.getByRole('button', {name, exact: true});
      const focused = locator => locator.evaluate(btn => btn === document.activeElement);
      const activate = async locator => { await locator.focus(); await page.keyboard.press('Enter'); };
      const route = () => new URL(page.url()).hash;
      const short = control('1M');
      await activate(short);
      assert.equal(await short.getAttribute('aria-pressed'), 'true');
      assert.equal(await focused(short), true, 'range redraw holds the same keyboard control');
      assert.match(await pageView.locator('.pg-note').first().textContent(), /21 sessions/);
      await page.keyboard.press('Tab');
      assert.equal(await focused(control('3M')), true, 'Tab goes to the next range instead of restarting the page');

      const measure = control('Measure');
      await activate(measure);
      assert.equal(await measure.getAttribute('aria-pressed'), 'true');
      assert.equal(await focused(measure), true, 'tool redraw holds the same keyboard control');

      const compare = control('Compare %');
      if (phone) await compare.tap(); else await activate(compare);
      assert.equal(await compare.getAttribute('aria-pressed'), 'true');
      if (!phone) assert.equal(await focused(compare), true, 'button retains focus immediately and after the comparison arrives');
      await pageView.getByText('Each line starts at 0%', {exact: false}).waitFor();
      if (!phone) assert.equal(await focused(compare), true);

      const remove = control('Remove SPY'), add = control('+ Add market');
      await activate(remove);
      assert.equal(await remove.count(), 0, 'the comparison was removed');
      assert.equal(await focused(add), true, 'removing the focused comparison leaves focus on Add market');
      assert.equal(route(), '#chart/AAPL');
      await page.keyboard.press('Enter');
      await page.getByRole('dialog',{name:'Compare with…'}).waitFor();
      await page.locator('#fx-finder-close').click();
      assert.equal(route(), '#chart/AAPL');
      const price=control('Price'); await activate(price);
      assert.equal(await focused(price), true);
      assert.equal(await price.getAttribute('aria-pressed'), 'true');
      assert.equal(await pageView.locator('.pg-chart svg').count(), 1);
      const outside = control('Change market ▸');
      await outside.focus();
      await control('3M').evaluate(button => button.click());
      assert.equal(await focused(outside), true, 'redraw cannot steal focus from outside the toolbar');
      assert.equal(await control('3M').getAttribute('aria-pressed'), 'true');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

function mlpredDirectionFixture() {
  const bars = {name: 'Synthetic SPY', o: [], h: [], l: [], c: [], v: [], t: [], day: []};
  const calls = [];
  let close = 100, seed = 3725;
  for (let i = 0; i < 1300; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const open = close, ret = i % 15 === 0 ? 0 : .06 * (seed / 2 ** 32 - .5) + .009 * Math.sin(i / 8);
    close = open * Math.exp(ret);
    const ms = Date.UTC(2021, 0, 1 + i);
    bars.o.push(open); bars.h.push(Math.max(open, close) * 1.002); bars.l.push(Math.min(open, close) * .998);
    bars.c.push(close); bars.v.push(1000 + i % 30); bars.t.push(ms / 1000); bars.day.push(new Date(ms).toISOString().slice(0, 10));
  }
  function intercept(url, route, json) {
    if (url.pathname !== '/fn/market.js' || url.searchParams.get('op') !== 'bars') return;
    calls.push(url.searchParams.get('symbol')); return json(route, bars);
  }
  return {calls, intercept};
}

for (const width of [1365, 390]) {
  const phone = width === 390;
  test(`MLPRED explains each model's held-out directional errors at ${width}px`, async () => {
    const fixture = mlpredDirectionFixture();
    const {ctx, page, errors} = await boot({width, phone, blockSockets: true, plan: {tier: 'pro'}, intercept: fixture.intercept,
      seed: {'fx-term-mlpred': JSON.stringify({sym: 'SPY', step: 252})}});
    try {
      await command(page, phone ? 'PREDICT' : 'MLPRED');
      const scorecard = page.getByRole('heading', {name: /SCORECARD \(WALK-FORWARD/});
      await scorecard.waitFor({timeout: 18000});
      const charges = await usageCharges(page), box = page.locator('.fx-ml-direction');
      assert.equal(charges.filter(c => c.cat === 'ai').length, 1);
      assert.deepEqual(fixture.calls, ['SPY']);
      const control = box.getByText('Inspect historical direction calls', {exact: true});
      await control.waitFor({timeout: 3500});
      await (phone ? control.tap() : control.press('Enter'));
      assert.deepEqual(await box.getByRole('columnheader').allTextContents(), ['Model called', 'Actually higher', 'Actually flat or lower']);
      assert.deepEqual(await box.getByRole('rowheader').allTextContents(), ['Higher', 'Flat or lower']);
      const picker = box.getByLabel('Direction model');
      const allCounts = [];
      for (const [i, model] of ['Logistic regression', 'Random forest', 'Neural net'].entries()) {
        await picker.selectOption(String(i));
        const matrix = (await box.getByRole('cell').allTextContents()).map(Number);
        assert.equal(matrix.length, 4);
        assert.equal(matrix.reduce((a,b) => a + b, 0), 348);
        assert.equal(await box.getByRole('status').innerText(), model + ': 348 usable test days.');
        const score = page.getByRole('row').filter({has: page.getByRole('cell', {name: model, exact: true})});
        assert.equal((await score.getByRole('cell').allTextContents())[2], (matrix[0] + matrix[3]) + ' / 348');
        allCounts.push(matrix);
      }
      assert.ok(new Set(allCounts.map(row => row.join(','))).size > 1, 'changing the model changes the counts');
      assert.equal(await box.evaluate(n => n.scrollWidth <= n.clientWidth + 1), true);
      assert.deepEqual(fixture.calls, ['SPY']);
      assert.deepEqual(await usageCharges(page), charges);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
  test(`MLPRED keeps the exhausted AI allowance before bars at ${width}px`, async () => {
    const fixture = mlpredDirectionFixture();
    const {ctx, page} = await boot({width, phone, blockSockets: true, plan: {tier: 'free', used: 5}, intercept: fixture.intercept});
    try {
      await command(page, phone ? 'PREDICT' : 'MLPRED');
      await page.locator('#fx-page-body .fxp-lock').waitFor({timeout: 7000});
      assert.equal(await page.locator('.fx-ml-direction').count(), 0);
      assert.deepEqual(fixture.calls, []);
    } finally { await ctx.close(); }
  });
}

for (const width of [1365, 390]) {
  test(`account sync: layout restore does not claim an account save at ${width}px`, async () => {
    const phone = width === 390, server = accountServer(), uid = 'layout-fixture';
    const sharedLayout = '["heat","top","eco"]', oldLayout = '["cb","curve"]', savedKey = 'fx-term-layout-all';
    const seed = {[savedKey]:sharedLayout};
    const A = await boot({width:1365, account:{server,uid}, seed});
    let B, release;
    try {
      assert.ok(await synced(A.page));
      for (let i=0; i<30 && !(await server.settings(uid))[savedKey]; i++) {
        await A.page.clock.runFor(1000); await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.equal((await server.settings(uid))[savedKey].v,sharedLayout);
      B = await boot({width,height:phone?844:980,phone,time:(await pageNow(A.page))+5000,account:{server,uid},seed:{[savedKey]:oldLayout}});
      assert.ok(await synced(B.page));
      assert.equal(await layoutOf(B.page),sharedLayout);
      const banner=B.page.locator('.fx-syncnote');
      await banner.waitFor();
      const handler=server.handle;
      let pushStarted=false;
      server.handle=async (accountId, payload)=>{
        if (payload.action !== 'mutate') return handler(accountId, payload);
        pushStarted=true;
        if (phone) return {ok:false,error:{message:'Fixture offline',code:'unavailable'}};
        await new Promise(resolve=>{release=resolve;});
        return handler(accountId,payload);
      };
      const restore=banner.locator('.fx-chip-link');
      if (phone) await restore.tap();
      else { await restore.focus(); await B.page.keyboard.press('Enter'); }
      assert.equal(await layoutOf(B.page),oldLayout,'local layout changes at once');
      assert.deepEqual(await boxesOf(B.page),['tp-cb','tp-curve']);
      assert.doesNotMatch(await B.page.locator('#fx-cmd-msg').textContent(), /now saved to your account/i, 'the command status must not claim an unverified account save');
      assert.match(await banner.textContent(),/restored in this browser.*account sync is not confirmed/i);
      assert.doesNotMatch(await banner.textContent(),/same on every device|now saved to your account/i);
      assert.equal((await server.settings(uid))[savedKey].v,sharedLayout,'transport has not yet acknowledged this change');
      for (let i=0; i<15 && !pushStarted; i++) {
        await B.page.clock.runFor(500); await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.ok(pushStarted,'existing sync path still attempts upload');
      if (phone) {
        await B.page.clock.runFor(1000);
        assert.match(await banner.textContent(), /account sync is not confirmed/i);
        assert.equal((await server.settings(uid))[savedKey].v,sharedLayout);
        assert.equal(await layoutOf(B.page),oldLayout);
      } else {
        assert.equal(await banner.getByRole('button',{name:'Dismiss'}).evaluate(b=>document.activeElement===b),true);
        release();
        for (let i=0; i<10 && (await server.settings(uid))[savedKey].v!==oldLayout; i++) {
          await B.page.clock.runFor(500); await new Promise(resolve=>setTimeout(resolve,30));
        }
        assert.equal((await server.settings(uid))[savedKey].v,oldLayout,'existing push succeeds after the delayed acknowledgement');
        await B.page.keyboard.press('Enter');
        assert.equal(await banner.count(),0);
      }
      assert.deepEqual(B.errors, []);
    } finally { release?.(); await B?.ctx.close(); await A.ctx.close(); }
  });
}

test('account sync: layout restore reports when the device write cannot be confirmed', async () => {
  const server=accountServer(), uid='storage-fixture', key='fx-term-layout-all';
  const sharedValue='["heat","top"]', deviceValue='["cb","curve"]';
  const A=await boot({width:1365,account:{server,uid},seed:{[key]:sharedValue}});
  let B;
  try {
    assert.ok(await synced(A.page));
    for(let i=0;i<30 && !(await server.settings(uid))[key];i++){
      await A.page.clock.runFor(1000); await new Promise(resolve=>setTimeout(resolve,30));
    }
    B=await boot({width:1365,time:(await pageNow(A.page))+5000,account:{server,uid},seed:{[key]:deviceValue}});
    assert.ok(await synced(B.page));
    assert.equal(await layoutOf(B.page),sharedValue);
    const banner=B.page.locator('.fx-syncnote'); await banner.waitFor();
    await B.page.evaluate(layoutKey=>{
      const put=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v) {
        if(k===layoutKey) throw new DOMException('Fixture storage full','QuotaExceededError');
        return put.call(this,k,v);
      };
    },key);
    await banner.locator('.fx-chip-link').click();
    assert.equal(await layoutOf(B.page),sharedValue);
    assert.match(await banner.textContent(),/could not confirm a layout restore in this browser/i);
    assert.doesNotMatch(await banner.textContent(),/layout restored|saved to your account/i);
    assert.deepEqual(B.errors,[]);
  } finally { await B?.ctx.close(); await A.ctx.close(); }
});

// Synthetic held-out pricing regression uses the same smile as the Options Lab numerical tests.
{
function fixtureBlack(F, K, t, iv, D, call) {
  const N = x => {
    const z = Math.abs(x / Math.SQRT2), u = 1 / (1 + 0.5 * z);
    const r = u * Math.exp(-z * z - 1.26551223 + u * (1.00002368 + u * (0.37409196 + u * (0.09678418 + u * (-0.18628806 + u * (0.27886807 + u * (-1.13520398 + u * (1.48851587 + u * (-0.82215223 + u * 0.17087277)))))))));
    return 0.5 * (x <= 0 ? r : 2 - r);
  };
  const v = iv * Math.sqrt(t), d1 = (Math.log(F / K) + v * v / 2) / v, d2 = d1 - v;
  return D * (call ? F * N(d1) - K * N(d2) : K * N(-d2) - F * N(-d1));
}
const spot = 500, r = 0.043, smileIV = (k, Tm) => 0.16 + 0.05 * Math.exp(-Tm * 20) - 0.4 * k + 1.5 * k * k;
const expiries = [3, 7, 10, 14, 21, 30, 45, 60].map((dte, j) => {
  const Tm = dte / 365, Dd = Math.exp(-r * Tm), F = spot * Math.exp((r - 0.013) * Tm), chain = [];
  for (let i = -10; i <= 10; i++) { const K = Math.round(spot * (1 + i * 0.01)), k = Math.log(K / F), s = smileIV(k, Tm), q = (call) => { const px = fixtureBlack(F, K, Tm, s, Dd, call), h = Math.max(0.01, px * 0.02); return {bid: +(px - h).toFixed(4), ask: +(px + h).toFixed(4), iv: s, delta: 0, volume: 10, oi: 100}; }; chain.push({strike: K, call: q(true), put: q(false)}); }
  return {date: `2026-12-${String(j + 1).padStart(2, '0')}`, dte, chain};
});
for (const width of [1365, 390]) {
const phone = width === 390;
const time = Date.UTC(2026, 10, 30, 15);
const fixture = { ...OPTIONS, generatedAt: new Date(time).toISOString(),
  underlyings: { SPY: { ...OPTIONS.underlyings.SPY, price: 500, expiries } } };
const bootOpts = { width, phone, time, blockSockets: true,
  intercept(u, route, json) { if (u.pathname.endsWith('/terminal-data/options.json')) return json(route, fixture); } };
test('OPTLAB held-out misses use evaluation fit at ' + width + 'px', async () => {
  const {ctx, page, errors, seen} = await boot({...bootOpts, plan:{tier:'pro'}});
  try {
    await command(page, phone ? 'IVSURF' : 'OPTLAB');
    const panel = page.locator('.fx-opt-misses'), opener = panel.locator('summary');
    await opener.waitFor({timeout:18000});
    const expiry = page.getByLabel('Expiry', {exact:true}), side = page.getByLabel('Evaluation side', {exact:true});
    const charges = await usageCharges(page);
    const optionsRequests = () => seen.filter(s => new URL(s).pathname.endsWith('/terminal-data/options.json')).length;
    const before = optionsRequests();
    assert.ok(before >= 1, 'uses the existing options snapshot');
    assert.equal(charges.filter(c => c.cat === 'ai').length, 1);
    await (phone ? opener.tap() : opener.press('Enter'));
    await expiry.selectOption('2026-12-03');
    await side.selectOption('calls');
    await panel.getByLabel('Evaluation model', {exact:true}).selectOption('flat');
    const known = panel.getByRole('row').filter({has:page.getByRole('rowheader',{name:'515',exact:true})});
    assert.deepEqual(await known.getByRole('cell').allTextContents(), ['Call', '$1.2913', '$1.3440', '$1.2684', 'Below bid by $0.0229']);
    assert.ok(await panel.getByRole('rowheader').count() <= 5);
    const scroll = panel.getByRole('region', {name:'Scrollable held-out misses'});
    assert.equal(await scroll.getAttribute('tabindex'), '0');
    assert.ok(await scroll.evaluate(el => el.getBoundingClientRect().width <= window.innerWidth));
    await panel.getByLabel('Evaluation model', {exact:true}).selectOption('quad');
    assert.equal(await known.count(), 0, 'evaluation model selection recomputes display only');
    await side.selectOption('puts');
    assert.equal(await panel.getByRole('cell', {name:'Call',exact:true}).count(), 0);
    assert.equal(optionsRequests(), before);
    assert.deepEqual(await usageCharges(page), charges);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});
test('OPTLAB held-out misses stay behind exhausted AI gate at ' + width + 'px', async () => {
  const {ctx, page} = await boot({...bootOpts, plan:{tier:'free',used:5}});
  try {
    await command(page, phone ? 'IVSURF' : 'OPTLAB');
    await page.locator('#fx-page-body .fxp-lock').waitFor({timeout:7000});
    assert.equal(await page.locator('.fx-opt-misses').count(), 0);
  } finally { await ctx.close(); }
});

}
}

for (const width of [1365, 390]) {
 test(`MLPRED Brier scores follow the calibration model at ${width}px`, async () => {
  const phone = width === 390, f = mlpredDirectionFixture();
  const {ctx, page, errors} = await boot({width, phone, plan: {tier: 'pro'}, blockSockets: true, intercept: f.intercept, seed: {'fx-term-mlpred': JSON.stringify({sym: 'SPY', step: 252})}});
  try {
   await command(page, phone ? 'PREDICT' : 'MLPRED');
   const box = page.locator('.fx-ql-card').filter({has: page.getByRole('heading', {name: 'HOW WELL DID FORECAST PROBABILITIES MATCH?'})});
   await box.waitFor({timeout: 20000});
   const status=box.getByRole('status'), picker=box.getByLabel('Calibration model'), scores=[];
   const charges=await usageCharges(page);
   for (const model of ['Logistic regression','Random forest','Neural net']) {
    await picker.selectOption({label:model});
    const output=await status.innerText();
    assert.match(output,new RegExp(model+' · 348 usable test days'));
    const match=output.match(/Brier score\): (0\.\d{3}|1\.000) · Fixed 50% forecast: 0\.250/);
    assert.ok(match, output);scores.push(match[1]);
    assert.equal(await box.getByRole('row').count(),6);
   }
   assert.ok(new Set(scores).size>1, 'different models can score differently');
   assert.equal(await box.locator('.fx-ml-probability-error').evaluate(n=>n.scrollWidth<=n.clientWidth+1),true);
   assert.deepEqual(f.calls,['SPY']);
   assert.deepEqual(await usageCharges(page),charges);
   assert.deepEqual(errors,[]);
  } finally {await ctx.close();}
 });
}

for (const width of [1365, 390]) {
 test(`bell: opening a market alert returns focus to the bell at ${width}px`, async () => {
   const phone = width === 390;
   const items = [{id: 'market-aapl', title: 'Apple market update', category: 'market_alerts', read: false,
     timestamp: new Date(NOW).toISOString(), sourceUrl: phone ? '/terminal?sym=AAPL' : '/terminal.html?sym=AAPL', metadata: {symbol: 'AAPL'}}];
   const {ctx, page, errors} = await boot({width, phone, bridge: {items}, blockSockets: true});
   try {
     const bell = page.locator('.fx-bell'), drop = page.locator('#fx-belldrop');
     if (phone) await bell.tap(); else await bell.press('Enter');
     const item = drop.getByRole('button', {name:/Apple market update/});
     await item.waitFor();
     if (phone) await item.tap(); else await item.press('Enter');
     assert.equal(new URL(page.url()).searchParams.get('sym'), 'AAPL');
     assert.equal(await bell.getAttribute('aria-expanded'), 'false');
     assert.equal(await drop.isVisible(), false);
     assert.equal(await bell.evaluate(n => document.activeElement === n), true, 'focus returns to the bell rather than the hidden alert or page body');
     assert.deepEqual(await page.evaluate(() => window.__bridge.read), ['market-aapl']);
     assert.deepEqual(errors, []);
   } finally {await ctx.close();}
 });
}

for (const [label, width, phone] of [['desktop', 1280, false], ['phone', 390, true]]) {
  for (const action of ['clear', 'edit', 'leave', 'storage update', 'finish', 'invalid price']) {
    test(`PORT journal import: ${action} while prices load (${label})`, async () => {
      const original = [{symbol: 'AAPL', qty: 4}];
      const key = 'fx-term-portfolio';
      let start, release;
      const started = new Promise(r => { start = r; }), pending = new Promise(r => { release = r; });
      let quoted = 0;
      const {ctx, page, errors} = await boot({width, phone, blockSockets: true, url: '#port', seed: {[key]: JSON.stringify(original)},
        init: () => {
          window.__portfolioWrites = 0;
          const save = Storage.prototype.setItem;
          Storage.prototype.setItem = function(key, value) {
            if (key === 'fx-term-portfolio') window.__portfolioWrites++;
            return save.call(this, key, value);
          };
        },
        intercept: (url, route, json) => {
          if (url.origin !== ORIGIN || url.pathname !== '/fn/market.js' || url.searchParams.get('op') !== 'chart' ||
              url.searchParams.get('range') !== '1y' || url.searchParams.get('symbol') !== 'MSFT') return false;
          quoted++;
          start();
          const price = action === 'invalid price' ? 0 : 250;
          pending.then(() => json(route, {symbol: 'MSFT', price, rows: [{date: '2026-11-25', close: 250}, {date: '2026-11-26', close: price}]})).catch(() => {});
          return true;
        }});
      try {
        const panel = page.locator('#fx-page'), add = panel.getByRole('button', {name: 'Import journal markets', exact: true});
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('fx-journal', {
          detail: {status: 'ready', trades: [{symbol: 'MSFT'}, {symbol: 'MSFT'}, {symbol: 'AAPL'}]}
        })));
        const portfolio = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)), key);
        await add.click();
        await started;
        let expected = original;
        if (action === 'clear') {
          await panel.getByRole('button', {name: 'Clear all', exact: true}).click();
          expected = [];
        } else if (action === 'edit') {
          const qty = panel.getByRole('spinbutton', {name: 'Quantity of AAPL'});
          await qty.fill('9');
          await qty.press('Tab');
          expected = [{symbol: 'AAPL', qty: 9}];
        } else if (action === 'leave') {
          await page.locator('#fx-page-close').click();
          await panel.waitFor({state: 'hidden'});
        } else if (action === 'storage update') {
          expected = [{symbol: 'AAPL', qty: 7}];
          await page.evaluate(([key, next]) => localStorage.setItem(key, JSON.stringify(next)), [key, expected]);
        } else if (action === 'finish') {
          // Repeated activation while the first import is still pending must not schedule a second write.
          await add.evaluate(button => button.click());
        }
        assert.deepEqual(await portfolio(), expected, 'state while the price request is still pending');
        const writes = await page.evaluate(() => window.__portfolioWrites);
        const completed = page.waitForResponse(r => {
          const u = new URL(r.url());
          return u.searchParams.get('op') === 'chart' && u.searchParams.get('symbol') === 'MSFT' && u.searchParams.get('range') === '1y';
        });
        release();
        await (await completed).finished();
        await page.clock.runFor(600);
        if (action === 'finish') expected = [...original, {symbol: 'MSFT', qty: 40}];
        assert.deepEqual(await portfolio(), expected, 'late response must not overwrite edits or write after leaving');
        assert.equal(await page.evaluate(() => window.__portfolioWrites), writes + (action === 'finish' ? 1 : 0), 'one write on success, none for stale or invalid results');
        assert.equal(quoted, 1);
        assert.deepEqual(errors, []);
      } finally { release(); await ctx.close(); }
    });
  }
}

const BANK_CLOCK_FIXTURE = {banks: [
  {area: 'NZ', currency: 'NZD', short: 'RBNZ', name: 'Reserve Bank of New Zealand', time: '14:00', timeZone: 'Pacific/Auckland', decisions: ['2026-12-09', '2027-02-17']},
  {area: 'AU', currency: 'AUD', short: 'RBA', name: 'Reserve Bank of Australia', time: '14:30', timeZone: 'Australia/Sydney', decisions: ['2026-12-08', '2027-02-09']},
  {area: 'JP', currency: 'JPY', short: 'BoJ', name: 'Bank of Japan', time: null, timeZone: 'Asia/Tokyo', decisions: ['2026-12-18']},
]};
const BANK_CLOCK_CASES = [
  ['America/Boise', 1365, 'RBNZ', '2026-12-08T19:19Z', 'Dec 8', /Tue.*06:00 PM/, 'Tuesday, December 8, 2026'],
  ['Pacific/Auckland', 390, 'RBNZ', '2026-12-08T19:19Z', 'Dec 9', /Wed.*02:00 PM/, 'Wednesday, December 9, 2026'],
  ['America/Boise', 1365, 'RBA', '2026-12-08T19:19Z', 'Feb 8', /Mon.*08:30 PM/, 'Monday, February 8, 2027'],
  ['Pacific/Auckland', 390, 'RBA', '2026-12-08T19:19Z', 'Feb 9', /Tue.*04:30 PM/, 'Tuesday, February 9, 2027'],
  ['America/Boise', 1365, 'RBA', '2026-12-08T04:15Z', 'Dec 7', /Mon.*08:30 PM/, 'Monday, December 7, 2026'],
  ['Pacific/Auckland', 390, 'BoJ', '2026-12-08T19:19Z', 'Dec 18', null, 'Friday, December 18, 2026'],
  ['America/Boise', 1365, 'BoJ', '2026-12-18T15:01Z', '—', null, null],
];
for (const [zone, width, bank, time, date, clock, next] of BANK_CLOCK_CASES) {
  test(`Terminal central bank decision dates: ${bank} ${zone} at ${time}`, async () => {
    const {ctx, page, errors} = await boot({width, phone: width < 500, timezoneId: zone, locale: 'en-US', time: Date.parse(time), url: '#cb/' + bank, blockSockets: true, intercept(url, route, json) {
      if (url.pathname !== BANK_PATH) return false;
      json(route, BANK_CLOCK_FIXTURE);
      return true;
    }});
    try {
      const detail = page.locator('#fx-page-body');
      const card = detail.locator('.pg-cards > div', {hasText: 'NEXT DECISION'});
      await card.waitFor();
      assert.equal(await card.locator('b').textContent(), date);
      if (clock) assert.match(await card.locator('small').textContent(), clock);
      else if (next) assert.deepEqual(await card.locator('small').allTextContents(), ['Bank-local date · time not published']);
      else assert.equal(await card.locator('small').count(), 0);
      const schedule = detail.locator('.pg-sec', {has: page.getByRole('heading', {name: 'Decision schedule', exact: true})});
      const first = schedule.locator('dt, dd');
      if (next) {
        const rows = await first.allTextContents();
        assert.deepEqual(rows.slice(0, 2), ['Next', next]);
        if (bank === 'RBA' && time === '2026-12-08T04:15Z') {
          assert.deepEqual(rows.slice(2, 4), ['Then', 'Monday, February 8, 2027']);
          assert.match(await detail.locator('.pg-cards > div', {hasText: 'COUNTDOWN'}).textContent(), /now/);
        }
      } else {
        assert.equal(await first.count(), 0);
        assert.equal(await schedule.getByText('No upcoming decisions in this schedule.').count(), 1);
      }
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}
