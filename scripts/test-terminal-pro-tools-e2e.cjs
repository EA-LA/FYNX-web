'use strict';
/* End to end in Chromium, on the real Terminal scripts (sign-in gate and ads removed), with no request leaving the
 * machine:
 *  - OPTIONS: the pro chain built from a Cboe-format payload run through the real pipeline (summarizeOptions):
 *    underlying bid/ask × size, every expiry as a collapsible group with ATM IV and Monthly/Weekly, Greeks columns,
 *    ±5 / ±10 / All strikes, row details with gamma/theta/vega.
 *  - DOM: the depth-of-market ladder fed by a mocked Kraken WebSocket (book snapshot + updates).
 *  - PORT: portfolio drawdown (per-holding P/L on one deposit, total, underwater) from fixture daily closes.
 * Screenshots go to $FYNX_SHOTS when set. Run: node --test scripts/test-terminal-pro-tools-e2e.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {summarizeOptions} = require('./refresh-terminal-markets.cjs');

const root = path.resolve(__dirname, '..');
let chromium;
try { ({chromium} = require('playwright')); } catch { ({chromium} = require('playwright-core')); }
const executablePath = process.env.FYNX_CHROMIUM_PATH || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find(p => fs.existsSync(p));
const ORIGIN = 'https://www.fynxfinanceworld.com';
const TYPES = {'.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html'};
const NOW = Date.parse('2026-11-25T16:00:00Z');
const SHOTS = process.env.FYNX_SHOTS;

function harness() {
  return fs.readFileSync(path.join(root, 'terminal.html'), 'utf8')
    .replace(/<!-- terminal-gate:start -->[\s\S]*?<!-- terminal-gate:end -->/, '')
    .replace(/<!-- FYNX ADSENSE VERIFICATION START -->[\s\S]*?<!-- FYNX ADSENSE VERIFICATION END -->/, '')
    .replace(/<script type="module"[^>]*><\/script>/g, '')
    .replace(/<link[^>]+fonts\.(googleapis|gstatic)[^>]*>/g, '');
}

// A Cboe delayed-quotes payload in the published format (fields verified against cdn.cboe.com on 2026-11-26).
function cboePayload() {
  const spot = 700, options = [];
  const occ = (date, type, k) => `SPY${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}${type}${String(Math.round(k * 1000)).padStart(8, '0')}`;
  for (const [date, t] of [['2026-11-27', 2 / 365], ['2026-12-18', 23 / 365], ['2027-01-15', 51 / 365]]) {
    for (let k = 680; k <= 720; k++) for (const type of ['C', 'P']) {
      const m = (spot - k) / (spot * 0.2 * Math.sqrt(t)), nd = 1 / (1 + Math.exp(-1.7 * m)), delta = type === 'C' ? nd : nd - 1;
      const intrinsic = Math.max(0, type === 'C' ? spot - k : k - spot), tv = 6 * Math.sqrt(t * 52) * Math.exp(-((spot - k) ** 2) / 800);
      const px = Math.round((intrinsic + tv) * 100) / 100;
      options.push({option: occ(date, type, k), bid: Math.max(0.01, px - 0.05), bid_size: 50, ask: px + 0.05, ask_size: 75, iv: 0.18 + Math.abs(spot - k) / 2000 + (type === 'P' ? 0.01 : 0), open_interest: 1000 + k, volume: 100 + (k % 7) * 50,
        delta: Math.round(delta * 1e4) / 1e4, gamma: 0.0123, vega: 0.25, theta: -0.0782, rho: 0.01, theo: px, change: type === 'C' ? -1.25 : 0.75, open: px, high: px, low: px, tick: 'down', last_trade_price: px, last_trade_time: '2026-11-25T15:59:00', percent_change: -2, prev_day_close: px + 1});
    }
  }
  return {timestamp: '2026-11-25 15:45:00', data: {symbol: 'SPY', current_price: spot, price_change: -5.1, price_change_percent: -0.72, bid: 699.98, ask: 700.02, bid_size: 200, ask_size: 300, iv30: 14.2, iv30_change: 0.3, prev_day_close: 705.1, options}};
}
function optionsJson() {
  const u = summarizeOptions('SPY', cboePayload(), NOW);
  return {version: 1, generatedAt: new Date(NOW).toISOString(), source: 'Cboe delayed option quotes (15-minute delay)', underlyings: {SPY: {...u, status: 'fresh'}}};
}
function chartRows(symbol, drift) {
  const rows = []; let p = 100; const start = Date.UTC(2024, 10, 1);
  for (let i = 0, d = start; d < NOW; d += 86400000) { const day = new Date(d).getUTCDay(); if (day === 0 || day === 6) continue; i++; p *= 1 + drift + 0.012 * Math.sin(i / 7 + symbol.length); rows.push({date: new Date(d).toISOString().slice(0, 10), open: p, high: p, low: p, close: Math.round(p * 100) / 100}); }
  return {symbol, name: symbol + ' Inc', currency: 'USD', price: rows.at(-1).close, changePercent: 0.4, previousClose: rows.at(-2).close, asOf: new Date(NOW).toISOString(), rows};
}

let browser;
test.before(async () => { browser = await chromium.launch({executablePath, args: ['--no-sandbox']}); });
test.after(async () => { await browser?.close(); });

const PLAN_TEST = `;(() => {
  const plan = window.__OPTIM_TEST_PLAN;
  const svc = {config: {auth: {currentUser: {uid:'fixture'}}}, call: async req => {
    if (req.action === 'status') return {mode:'live', tier: plan.tier === 'free' ? null : plan.tier};
    if (req.action === 'usage' && req.op === 'read') return {counts: {analysis: plan.used, ai: plan.used}};
    if (req.action === 'usage' && req.op === 'charge') {
      window.__optimCharges.push(req); return {allowed: plan.tier === 'pro', used:plan.used, limit: plan.tier === 'pro' ? null : 5};
    }
    return {};
  }};
  FYNXPlan._test.set(svc, {tier:plan.tier, uid:'fixture', signedIn:true, verified:true});
})();`;
async function boot({storage = {}, kraken, plan, closes, bars, width = 1500, phone = false} = {}) {
  const ctx = await browser.newContext({viewport: {width, height: 1000}, ...(phone ? {isMobile: true, hasTouch: true} : {})}), page = await ctx.newPage();
  const prices = [], barRequests = [];
  if (plan) await page.addInitScript(p => {
    window.__FYNX_PLAN_TEST__ = true; window.__OPTIM_TEST_PLAN = p; window.__optimCharges = [];
  }, plan);
  await page.clock.install({time: new Date(NOW)});
  await page.addInitScript(s => { for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v); }, storage);
  if (kraken) await page.routeWebSocket('wss://ws.kraken.com/v2', kraken);
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    if (url.origin === ORIGIN && url.pathname === '/fn/market.js') {
      if (closes && url.searchParams.get('op') === 'closes') {
        prices.push(url.searchParams.get('symbols')); return route.fulfill({contentType: 'application/json', body: JSON.stringify(closes)});
      }
      if (bars && url.searchParams.get('op') === 'bars') {
        barRequests.push(url.searchParams.get('symbol')); return route.fulfill({contentType: 'application/json', body: JSON.stringify(bars)});
      }
      const sym = url.searchParams.get('symbol');
      return route.fulfill({contentType: 'application/json', body: JSON.stringify(url.searchParams.get('op') === 'chart' && sym ? chartRows(sym, sym === 'SPY' ? 0.0004 : sym === 'AAA' ? 0.001 : -0.0002) : {})});
    }
    if (url.origin === ORIGIN) {
      if (url.pathname === '/terminal.html') return route.fulfill({contentType: 'text/html', body: harness()});
      if (url.pathname === '/assets/js/fynx-plan.js' && plan) {
        return route.fulfill({contentType: 'text/javascript', body: fs.readFileSync(path.join(root, 'assets/js/fynx-plan.js'), 'utf8') + PLAN_TEST});
      }
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file)});
      return route.fulfill({status: 404, body: ''});
    }
    if (url.pathname.endsWith('/terminal-data/options.json')) return route.fulfill({contentType: 'application/json', body: JSON.stringify(optionsJson())});
    return route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
  });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(ORIGIN + '/terminal.html');
  await page.clock.runFor(2000);
  await page.waitForFunction(() => document.querySelector('#fx-main')?.getAttribute('aria-busy') === 'false', null, {timeout: 20000});
  return {ctx, page, errors, prices, barRequests};
}
const command = async (page, text) => { await page.fill('#fx-command', text); await page.press('#fx-command', 'Enter'); await page.clock.runFor(500); };
const shot = (page, name) => SHOTS ? page.screenshot({path: path.join(SHOTS, name), fullPage: false}) : null;

test('pipeline keeps Cboe Greeks, day change, sizes and the underlying bid/ask', () => {
  const u = optionsJson().underlyings.SPY, row = u.expiries[0].chain.find(r => r.strike === u.expiries[0].atmStrike);
  assert.deepEqual([u.bid, u.ask, u.bidSize, u.askSize], [699.98, 700.02, 200, 300]);
  for (const k of ['delta', 'gamma', 'theta', 'vega', 'change', 'bidSize', 'askSize']) assert.ok(Number.isFinite(row.call[k]), k);
  assert.equal(row.call.gamma, 0.0123); assert.equal(row.call.theta, -0.0782); assert.equal(row.put.change, 0.75);
  assert.ok(Number.isFinite(u.mostActive[0].gamma));
});

test('OPTIONS: pro chain with Greeks, collapsible expiries with ATM IV, ±strikes, row details', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'OPT SPY');
  await page.waitForSelector('.oc-table');
  const head = await page.textContent('.oc-head');
  assert.match(head, /SPY/); assert.match(head, /Bid 699\.98 ×200/); assert.match(head, /Ask 700\.02 ×300/); assert.match(head, /Cboe 15-min delayed/);
  const cols = await page.$$eval('.oc-h2 th', t => t.map(x => x.textContent));
  assert.deepEqual(cols.slice(0, 11), ['Delta', 'Gamma', 'Theta', 'IV%', 'Volume', 'Open Int', 'Bid', 'Ask', 'Last', 'Chng', 'Strike']);
  const groups = await page.$$eval('.oc-exp', r => r.map(x => x.textContent.replace(/\s+/g, ' ').trim()));
  assert.equal(groups.length, 3);
  assert.match(groups[0], /NOV 27 '26 \(2d\)\s*100 Weekly\s*ATM IV: \d+\.\d%/); assert.match(groups[1], /DEC 18 '26 .*100 Monthly/);
  assert.equal(await page.$$eval('.oc-group.open .oc-row', r => r.length), 11, '±5 strikes around the money');
  assert.equal(await page.$$eval('.oc-group.open .oc-row.atm', r => r.length), 1);
  const atm = await page.$$eval('.oc-group.open .oc-row.atm td', t => t.map(x => x.textContent));
  assert.equal(atm[1], '.0123'); assert.equal(atm[2], '-.0782'); assert.equal(atm[9], '−1.25');
  await shot(page, 'options-chain.png');
  await page.click('.oc-sel >> text=All'); await page.clock.runFor(100);
  assert.equal(await page.$$eval('.oc-group.open .oc-row', r => r.length), 21);
  await page.click(".oc-exp >> text=DEC 18 '26"); await page.clock.runFor(100);
  assert.equal(await page.$$eval('.oc-group.open', g => g.length), 2, 'second expiry expanded too');
  await page.click('.oc-sel >> text=Quotes'); await page.clock.runFor(100);
  assert.ok(!(await page.$$eval('.oc-h2 th', t => t.map(x => x.textContent))).includes('Gamma'), 'quote-only layout');
  await page.click('.oc-group.open .oc-row.atm'); await page.clock.runFor(100);
  const detail = await page.textContent('#fx-inspect-body');
  assert.match(detail, /Gamma\.0123/); assert.match(detail, /Vega\.2500/); assert.match(detail, /Bid × size.*× 50/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('DOM: live ladder from the Kraken book, best bid/ask highlighted, inside market flashes on a tick', async () => {
  let ws;
  const kraken = s => { ws = s; s.onMessage(m => { const d = JSON.parse(m); if (d.method === 'subscribe' && d.params.channel === 'book') {
    const bids = [], asks = [];
    for (let i = 0; i < 40; i++) { bids.push({price: 90000 - i, qty: 0.5 + (i % 5) * 0.4}); asks.push({price: 90001 + i, qty: 0.4 + (i % 4) * 0.5}); }
    s.send(JSON.stringify({channel: 'book', type: 'snapshot', data: [{symbol: 'BTC/USD', bids, asks}]}));
  } }); };
  const {ctx, page, errors} = await boot({kraken});
  await command(page, 'DOM');
  await page.waitForSelector('.fx-dom-big');
  await page.clock.runFor(2500);
  await page.waitForFunction(() => document.querySelector('.fx-dom-row.bb'));
  const ladder = await page.$$eval('.fx-dom-big .fx-dom-body .fx-dom-row', rows => rows.map(r => ({cls: r.className, b: r.children[0].textContent, p: r.children[1].textContent, a: r.children[2].textContent})));
  assert.equal(ladder.length, 34);
  const bb = ladder.find(r => r.cls.includes(' bb')), ba = ladder.find(r => r.cls.includes(' ba'));
  assert.equal(bb.p, '90,000'); assert.equal(ba.p, '90,001'); assert.ok(bb.b && !bb.a && ba.a && !ba.b, 'sizes on the right side');
  assert.ok(ladder.indexOf(ba) < ladder.indexOf(bb), 'asks above bids');
  assert.match(await page.textContent('[data-d=bid] b'), /^90,000 × 0\.5000$/);
  await shot(page, 'dom-ladder.png');
  // Best bid steps up: the inside market flashes green and the ladder keeps its rows (updated in place).
  const firstRow = await page.$('.fx-dom-big .fx-dom-body .fx-dom-row');
  ws.send(JSON.stringify({channel: 'book', type: 'update', data: [{symbol: 'BTC/USD', bids: [{price: 90000.6, qty: 1.25}], asks: []}]}));
  await page.clock.runFor(300);
  assert.equal(await page.getAttribute('[data-d=bid] b', 'data-tick-dir'), 'up');
  assert.match(await page.textContent('[data-d=bid] b'), /^90,000\.6 × 1\.25$/, 'shown at the exchange precision, not the ladder tick');
  assert.ok(await firstRow.evaluate(n => n.isConnected), 'rows are reused, not rebuilt');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('PORT: drawdown charts for holdings on one deposit, portfolio total and underwater', async () => {
  const {ctx, page, errors} = await boot({storage: {'fx-term-portfolio': JSON.stringify([{symbol: 'AAA', qty: 50}, {symbol: 'BBB', qty: 40}, {symbol: 'CCC', qty: 30}])}});
  await command(page, 'PORT');
  await page.waitForSelector('.pf-dd', {timeout: 15000});
  const text = await page.textContent('#fx-page-body');
  assert.match(text, /Portfolio drawdown/); assert.match(text, /Portfolio total/); assert.match(text, /Underwater/); assert.match(text, /worst -\d+\.\d pp of deposit/);
  assert.equal(await page.$$eval('.pf-dd', c => c.length), 3);
  assert.equal(await page.$$eval('.pf-dd:first-of-type polyline, .pf-legend span', n => n.length) >= 3, true);
  const legend = await page.$$eval('.pf-legend b', b => b.map(x => x.textContent)); assert.deepEqual(legend, ['AAA', 'BBB', 'CCC']);
  const uwMax = await page.$$eval('.pf-dd', svgs => { const s = svgs[2], labels = [...s.querySelectorAll('text')].map(t => t.textContent).filter(t => /%$/.test(t)).map(parseFloat); return Math.max(...labels); });
  assert.equal(uwMax, 0, 'underwater never goes above zero');
  await page.$eval('.pf-dd', n => n.scrollIntoView());
  await shot(page, 'portfolio-drawdown.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

function optimFixture() {
  const dates = [], AAA = [], BBB = [];
  let a = 100, b = 100;
  for (let t = Date.UTC(2025, 0, 1), i = 0; dates.length < 280; t += 86400000) {
    const date = new Date(t);
    if (date.getUTCDay() % 6 === 0) continue;
    dates.push(date.toISOString().slice(0, 10));
    a *= 1 + 0.027 * Math.sin(i / 13) + 0.005 * Math.sin(i / 4);
    b *= 1 - 0.012 * Math.cos(i / 11) + 0.006 * Math.sin(i / 5);
    AAA.push(a); BBB.push(b); i++;
  }
  const expected = [];
  for (let t = 147; t < dates.length - 1; t += 21) {
    const a = AAA[t] / AAA[t - 21], b = BBB[t] / BBB[t - 21];
    expected.push({date: dates[t + 1], turn: 2 * Math.abs(a / (a + b) - 0.5)});
  }
  expected.sort((a, b) => b.turn - a.turn);
  return {payload: {dates, series: {AAA, BBB}}, expected};
}

for (const width of [1365, 390]) {
  const phone = width === 390;
  test(`OPTIM inspects dated largest rebalances without another run at ${width}px`, async () => {
    const {payload, expected} = optimFixture();
    const {ctx, page, prices, errors} = await boot({width, phone, closes: payload, plan: {tier:'pro', used:0},
      storage: {'fx-term-optim': JSON.stringify({syms: ['AAA', 'BBB'], cap: 1, look: 126, sel: 'ew'})}});
    try {
      await command(page, phone ? 'OPTIMIZE' : 'OPTIM');
      const heading = page.getByRole('heading', {name: 'WALK-FORWARD RESULTS (OUT OF SAMPLE, AFTER COSTS)'});
      await heading.waitFor({timeout: 8000});
      const panel = page.locator('.fx-sl-rebalance');
      const summary = panel.getByText('Inspect largest modeled rebalances', {exact:true});
      await summary.waitFor({timeout: 3500});
      await (phone ? summary.tap() : summary.press('Enter'));
      const list = panel.getByRole('listitem');
      assert.equal(await panel.getByRole('status').innerText(), 'Equal weight: showing 5 of 7 modeled rebalances after entry.');
      assert.deepEqual(await list.allTextContents(), expected.slice(0, 5).map(x => x.date + ': ' + (x.turn * 100).toFixed(2) + '% two-way turnover'));
      const inputs = panel.getByLabel('Rebalance method');
      const charges = await page.evaluate(() => window.__optimCharges);
      assert.equal(charges.filter(c => c.key.startsWith('Portfolio optimizer|')).length, 1);
      assert.deepEqual(prices, ['AAA,BBB']);
      await inputs.selectOption('ivol');
      assert.match(await panel.getByRole('status').innerText(), /showing 5 of 7 modeled rebalances/);
      assert.notDeepEqual(await list.allTextContents(), expected.slice(0, 5).map(x => x.date + ': ' + (x.turn * 100).toFixed(2) + '% two-way turnover'));
      await inputs.selectOption('ew');
      assert.deepEqual(await list.allTextContents(), expected.slice(0, 5).map(x => x.date + ': ' + (x.turn * 100).toFixed(2) + '% two-way turnover'));
      assert.deepEqual(prices, ['AAA,BBB']);
      assert.deepEqual(await page.evaluate(() => window.__optimCharges), charges);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
  test(`OPTIM exhausted allowance reveals no turnover or history request at ${width}px`, async () => {
    const {ctx, page, prices} = await boot({width, phone, plan: {tier:'free', used:5}, closes: optimFixture().payload});
    try {
      await command(page, phone ? 'OPTIMIZE' : 'OPTIM');
      await page.locator('#fx-page-body .fxp-lock').waitFor({timeout: 5000});
      assert.equal(await page.locator('.fx-sl-rebalance').count(), 0);
      assert.deepEqual(prices, []);
    } finally { await ctx.close(); }
  });
}

function fcastBandFixture(n) {
  const B = {name: 'Synthetic SPY', o: [], h: [], l: [], c: [], v: [], t: [], day: []};
  let close = 100, seed = 314159;
  for (let i = 0; i < n; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const open = close, ret = (seed / 2 ** 32 - .5) * (i > 300 ? .08 : .04) + .007 * Math.sin(i / 11);
    close = open * Math.exp(ret);
    const ms = Date.UTC(2024, 0, 1 + i);
    B.o.push(open); B.h.push(Math.max(open, close) * 1.002); B.l.push(Math.min(open, close) * .998);
    B.c.push(close); B.v.push(1000 + i); B.t.push(ms / 1000); B.day.push(new Date(ms).toISOString().slice(0, 10));
  }
  return B;
}
for (const width of [1365, 390]) {
  const phone = width === 390;
  test(`FCAST explains both historical band tails using existing tests at ${width}px`, async () => {
    const {ctx, page, barRequests, errors} = await boot({width, phone, bars: fcastBandFixture(480),
      plan: {tier: 'pro', used: 0}, storage: {'fx-term-fcast': JSON.stringify({sym: 'SPY', W: 20, H: 5, K: 15})}});
    try {
      await command(page, phone ? 'FORECAST' : 'FCAST');
      const old = page.locator('.fx-ql-kpi').filter({hasText:'80% BAND COVERAGE'}), details = page.locator('.fx-sl-fcast-bands');
      await old.waitFor({timeout: 8000});
      const initialUsage = await page.evaluate(() => window.__optimCharges);
      assert.equal(initialUsage.filter(c => c.cat === 'ai').length, 1);
      assert.deepEqual(barRequests, ['SPY']);
      const toggle = details.getByText('Inspect historical band misses', {exact:true});
      await toggle.waitFor({timeout: 3500});
      await (phone ? toggle.tap() : toggle.press('Enter'));
      const lines = (await details.getByRole('listitem').allTextContents()).map(s => s.match(/^(.*): (\d+) of (\d+) \(([\d.]+)%\)$/));
      assert.deepEqual(lines.map(m => m?.[1]), ['Below the band', 'Inside the band', 'Above the band']);
      assert.deepEqual(lines.map(m => Number(m[3])), [39, 39, 39]);
      assert.deepEqual(lines.map(m => Number(m[2])), [2, 33, 4]);
      assert.deepEqual(lines.map(m => m[4]), ['5.1', '84.6', '10.3']);
      assert.equal((await old.locator('b').textContent()).trim(), Math.round(Number(lines[1][2]) / 39 * 100) + '%');
      assert.ok((await details.innerText()).includes('Touching either edge counts as inside.'));
      assert.equal(await details.evaluate(n => n.scrollWidth <= n.clientWidth + 1), true);
      await (phone ? toggle.tap() : toggle.press('Enter'));
      assert.deepEqual(barRequests, ['SPY']);
      assert.deepEqual(await page.evaluate(() => window.__optimCharges), initialUsage);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
  test(`FCAST with exhausted access does not expose band results or load bars at ${width}px`, async () => {
    const {ctx, page, barRequests} = await boot({width, phone, bars: fcastBandFixture(480), plan: {tier: 'free', used: 5}});
    try {
      await command(page, phone ? 'FORECAST' : 'FCAST');
      await page.locator('#fx-page-body .fxp-lock').waitFor({timeout: 5000});
      assert.equal(await page.locator('.fx-sl-fcast-bands').count(), 0);
      assert.deepEqual(barRequests, []);
    } finally { await ctx.close(); }
  });
}

test('FCAST with candles but no held-out tests does not report zero coverage', async () => {
  const {ctx, page, errors} = await boot({width: 1365, bars: fcastBandFixture(300), plan: {tier: 'pro', used: 0},
    storage: {'fx-term-fcast': JSON.stringify({sym: 'SPY', W: 40, H: 20, K: 15})}});
  try {
    await command(page, 'FCAST');
    const details = page.locator('.fx-sl-fcast-bands');
    await details.getByText('Inspect historical band misses', {exact:true}).click({timeout: 6000});
    assert.equal(await details.getByText('No held-out tests are available for this setup.').isVisible(), true);
    assert.equal(await details.getByRole('listitem').count(), 0);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

for (const width of [1365, 390]) {
  const phone = width === 390;
  test(`BTEST exit breakdown filters existing closed trades without reloading at ${width}px`, async () => {
    const {ctx, page, barRequests, errors} = await boot({width, phone, bars: fcastBandFixture(480),
      plan: {tier: 'pro', used: 0}, storage: {'fx-term-btest': JSON.stringify({sym: 'SPY', tf: '1d',
        text: 'Buy when close > 0. Max hold 3 bars.', feeBps: 0, slipBps: 0, split: .7})}});
    try {
      await command(page, phone ? 'BACKTEST' : 'BTEST');
      const details = page.locator('#fx-page-body .fx-sl-trade-exits');
      const toggle = details.getByText('What closed the trades?', {exact: true});
      await toggle.waitFor({timeout: 8000});
      const initialUsage = await page.evaluate(() => window.__optimCharges);
      assert.equal(initialUsage.filter(c => c.cat === 'backtest').length, 1);
      assert.deepEqual(barRequests, ['SPY']);
      await (phone ? toggle.tap() : toggle.press('Enter'));
      const table = details.getByRole('table', {name: 'Closed trades by exit reason'});
      assert.deepEqual(await table.getByRole('rowheader').allTextContents(), ['Max hold']);
      const cells = table.getByRole('cell');
      assert.equal(await cells.first().textContent(), '114');
      const sample = details.getByLabel('Trade sample');
      await sample.selectOption('later');
      assert.equal(await cells.first().textContent(), '34');
      assert.match(await details.getByRole('status').textContent(), /34 closed trades entered on or after the split/);
      assert.equal(await details.evaluate(n => n.scrollWidth <= n.clientWidth + 1), true);
      await sample.selectOption('all');
      assert.equal(await cells.first().textContent(), '114');
      assert.deepEqual(barRequests, ['SPY']);
      assert.deepEqual(await page.evaluate(() => window.__optimCharges), initialUsage);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });

  test(`BTEST exit breakdown stays behind exhausted access at ${width}px`, async () => {
    const {ctx, page, barRequests} = await boot({width, phone, bars: fcastBandFixture(480), plan: {tier: 'free', used: 5}});
    try {
      await command(page, phone ? 'BACKTEST' : 'BTEST');
      await page.locator('#fx-page-body .fxp-lock').waitFor({timeout: 5000});
      assert.equal(await page.locator('.fx-sl-trade-exits').count(), 0);
      assert.deepEqual(barRequests, []);
    } finally { await ctx.close(); }
  });
}

function factorYearsFixture() {
  const symbols = 'AAPL MSFT NVDA AVGO ORCL ADBE CRM AMD CSCO INTC QCOM TXN IBM ACN GOOGL META NFLX DIS AMZN TSLA HD MCD SBUX PG KO PEP WMT COST JPM BAC WFC GS V MA BRK-B UNH LLY JNJ MRK ABBV TMO ABT XOM CVX CAT GE BA HON LIN NEE'.split(' ');
  const dates = [];
  for (let t = Date.UTC(2021, 9, 18); dates.length < 1210; t += 86400000) {
    const d = new Date(t);
    if (d.getUTCDay() % 6 !== 0) dates.push(d.toISOString().slice(0, 10));
  }
  const series = Object.fromEntries(symbols.map((sym, k) => {
    let px = 100 + k, state = 65213 + 427 * k;
    return [sym, dates.map((_, i) => {
      state = (Math.imul(1664525, state) + 1013904223) >>> 0;
      // A late regime shift gives the held-out fixture both positive and negative windows.
      return px *= Math.exp(0.0007 + 0.012 * (i > 990 ? -1 : 1) * Math.sin(i / 19 + k) + 0.018 * (state / 2 ** 32 - 0.5));
    })];
  }));
  return {dates, series};
}

for (const width of [1365, 390]) {
  const phone = width === 390;
  test(`FACTORLOOP compares the same unseen windows by end year at ${width}px`, async () => {
    const {ctx, page, prices, errors} = await boot({width, phone, closes: factorYearsFixture(), plan: {tier:'pro', used:0},
      storage: {'fx-term-factorloop': JSON.stringify({seed:123, rounds:3})}});
    try {
      await command(page, phone ? 'FACTORLAB' : 'FACTORLOOP');
      const existing = page.getByText(/^Show \d+ validation windows$/);
      await existing.waitFor({timeout: 10000});
      const before = [...prices], charges = await page.evaluate(() => window.__optimCharges);
      assert.ok(before.length > 0);
      assert.equal(charges.filter(c => c.key.startsWith('Factor research loop|')).length, 1);
      const annual = page.getByText('Compare validation by year', {exact: true});
      await annual.waitFor({timeout: 3500});
      await (phone ? annual.tap() : annual.press('Enter'));
      const summary = page.getByRole('table', {name: 'Winning factor validation by end year'});
      await summary.waitFor();
      const area = summary.locator('..');
      assert.equal(await area.evaluate(n => n.tabIndex === 0 && n.getBoundingClientRect().right <= innerWidth + 1), true);
      await (phone ? existing.tap() : existing.press('Enter'));
      const raw = page.getByRole('table', {name: 'Winning factor validation windows'});
      const expected = await raw.locator('tbody tr').evaluateAll(rows => {
        const groups = new Map();
        for (const row of rows) {
          const [,end,,ic] = [...row.cells].map(c => c.textContent);
          const year = end.slice(0, 4), value = Number(ic.replace('−', '-'));
          const g = groups.get(year) || [];
          g.push(value); groups.set(year,g);
        }
        return [...groups.entries()].sort(([a],[b])=>b.localeCompare(a));
      });
      assert.ok(expected.length >= 2);
      const data = await summary.locator('tbody tr').evaluateAll(rows => rows.map(r=>[...r.cells].map(c=>c.textContent)));
      assert.equal(data.length,expected.length);
      for (let i=0;i<data.length;i++) {
        const [year, count, pos, zero, neg, avg] = data[i], [wanted, values] = expected[i];
        assert.equal(year,wanted);
        assert.equal(+count,values.length);
        assert.equal(+pos + +zero + +neg,+count);
        // Window ICs in the original table already round to 3 decimals; the group uses full precision.
        assert.ok(Math.abs(Number(avg.replace('−','-')) - values.reduce((a,b)=>a+b,0)/values.length) < 0.0011);
      }
      const directions = page.getByText('Compare rank IC and spread direction',{exact:true});
      await (phone ? directions.tap() : directions.press('Enter'));
      const matrix = page.getByRole('table',{name:'Held-out rank and spread direction counts'});
      await matrix.waitFor();
      assert.equal(await matrix.locator('..').evaluate(n => n.tabIndex === 0 && n.getBoundingClientRect().right <= innerWidth + 1),true);
      const csvButton = page.getByRole('button',{name:'Download validation windows (CSV)',exact:true});
      const download = async () => {
        const [file] = await Promise.all([page.waitForEvent('download'),csvButton.click()]);
        return fs.readFileSync(await file.path(),'utf8');
      };
      const csv = await download(), wantCounts = [[0,0,0],[0,0,0],[0,0,0]];
      const sign = n => n > 0 ? 0 : n < 0 ? 2 : 1;
      for (const line of csv.trimEnd().split('\r\n').slice(1)) {
        // All string fields precede the two final numeric columns.
        const [ic, spread] = line.split(',').slice(-2);
        if (ic && spread) wantCounts[sign(Number(ic))][sign(Number(spread))]++;
      }
      const gotCounts = () => matrix.locator('tbody tr').evaluateAll(rows => rows.map(r => [...r.querySelectorAll('td')].map(c=>Number(c.textContent))));
      assert.deepEqual(await gotCounts(),wantCounts);
      assert.ok(wantCounts.flat().reduce((a,b)=>a+b,0)>0);
      const filter = page.getByRole('combobox', {name:'Filter by rank IC',exact:true});
      const matchStatus = filter.locator('../..').getByRole('status');
      const windows = raw.locator('tbody tr'), total = await windows.count();
      const bySign = name => data.reduce((sum, row) => sum + Number(row[{positive:2,zero:3,negative:4}[name]]), 0);
      assert.ok(bySign('negative') > 0 && bySign('positive') > 0 && total > 0);
      assert.match(await matchStatus.innerText(), new RegExp('Showing ' + total + ' of ' + total));
      for (const sign of ['negative','positive','zero']) {
        await filter.selectOption(sign, {timeout:3500});
        assert.equal(await windows.count(),bySign(sign));
        assert.match(await matchStatus.innerText(), new RegExp('Showing ' + bySign(sign) + ' of ' + total));
        assert.deepEqual(await summary.locator('tbody tr').evaluateAll(rows => rows.map(r=>[...r.cells].map(c=>c.textContent))),data);
      }
      await filter.selectOption('all');
      const spreadFilter = page.getByRole('combobox', {name:'Filter by long–short spread',exact:true});
      const columns = csv.trimEnd().split('\r\n').slice(1).reverse().map(row => {
        const parts = row.split(',');
        return {date:parts.at(-5),ic:Number(parts.at(-2)),spread:Number(parts.at(-1))};
      });
      for (const [ic, spread] of [['all','negative'],['positive','negative'],['negative','positive'],['all','zero']]) {
        await filter.selectOption(ic);
        await spreadFilter.selectOption(spread,{timeout:3500});
        const meets = (n,s) => s==='all' || (s==='negative' ? n<0 : s==='positive' ? n>0 : n===0);
        const selected = columns.filter(r=>meets(r.ic,ic) && meets(r.spread,spread)).map(r=>r.date);
        if (ic==='all' && spread==='negative') assert.ok(selected.length>0 && selected.length<total);
        assert.deepEqual(await windows.locator('th').allTextContents(),selected);
        assert.match(await matchStatus.innerText(),new RegExp('Showing ' + selected.length + ' of ' + total));
        if (!selected.length) assert.match(await matchStatus.innerText(),/No windows match/);
        assert.equal(await spreadFilter.evaluate(n=>n.getBoundingClientRect().right<=innerWidth+1),true);
      }
      await filter.selectOption('all');
      await spreadFilter.selectOption('all');
      assert.equal(await windows.count(),total);
      assert.deepEqual(await gotCounts(),wantCounts);
      assert.equal(await download(),csv);
      assert.equal(await page.getByRole('button',{name:'Download validation windows (CSV)',exact:true}).isVisible(),true);
      assert.deepEqual(prices,before);
      assert.deepEqual(await page.evaluate(() => window.__optimCharges),charges);
      assert.deepEqual(errors,[]);
    } finally { await ctx.close(); }
  });
  test(`FACTORLOOP with exhausted access exposes no yearly results or closes at ${width}px`, async () => {
    const {ctx, page, prices} = await boot({width, phone, closes: factorYearsFixture(), plan: {tier:'free', used:5}});
    try {
      await command(page, 'FACTORLOOP');
      await page.locator('#fx-page-body .fxp-lock').waitFor({timeout:5000});
      assert.equal(await page.getByText('Compare validation by year',{exact:true}).count(),0);
      assert.equal(await page.getByText('Compare rank IC and spread direction',{exact:true}).count(),0);
      assert.equal(await page.getByRole('combobox',{name:'Filter by rank IC',exact:true}).count(),0);
      assert.equal(await page.getByRole('combobox',{name:'Filter by long–short spread',exact:true}).count(),0);
      assert.deepEqual(prices,[]);
    } finally { await ctx.close(); }
  });
}
