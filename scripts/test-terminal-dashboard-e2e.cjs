'use strict';
/* DASHBOARD desk, US market status, Market overview, heat map and Industries — unit checks for the equities
 * publisher and the NYSE calendar, then the real Terminal scripts in Chromium with fixture data (equities.json,
 * scanner.json, markets.json and extended-hours bars). No request leaves the machine.
 * Screenshots go to $FYNX_SHOTS when set. Run: node --test scripts/test-terminal-dashboard-e2e.cjs */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('./refresh-equities.cjs');

const root = path.resolve(__dirname, '..');
let chromium;
try { ({chromium} = require('playwright')); } catch { ({chromium} = require('playwright-core')); }
const executablePath = process.env.FYNX_CHROMIUM_PATH || ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find(p => fs.existsSync(p));
const ORIGIN = 'https://www.fynxfinanceworld.com';
const TYPES = {'.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.html': 'text/html'};
const NOW = Date.parse('2026-11-25T21:30:00Z'); // Wed 4:30 PM ET: after hours
const SHOTS = process.env.FYNX_SHOTS;

/* ---------- publisher parsing ---------- */
test('S&P 500 table: symbols (share classes as Yahoo dashes), GICS sector, sub-industry and article link', () => {
  const row = (sym, name, art, sec, ind) => `<tr><td><a href="https://www.nyse.com/quote/XNYS:${sym}">${sym}</a></td><td><a href="https://en.wikipedia.org/wiki/${art}">${name}</a></td><td>${sec}</td><td>${ind}</td><td>X</td></tr>`;
  const rows = Array.from({length: 498}, (_, i) => row('S' + i, 'Co ' + i, 'Co_' + i, 'Industrials', 'Machinery')).join('');
  const html = `<table id="constituents"><tr><th>Symbol</th><th>Security</th><th>GICS Sector</th><th>GICS Sub-Industry</th><th>HQ</th></tr>${row('BRK.B', 'Berkshire Hathaway', 'Berkshire_Hathaway', 'Financials', 'Multi-Sector Holdings')}${row('GOOG', 'Alphabet Inc. (Class C)', 'Alphabet_Inc.', 'Communication Services', 'Interactive Media &amp; Services')}${row('GOOGL', 'Alphabet Inc. (Class A)', 'Alphabet_Inc.', 'Communication Services', 'Interactive Media &amp; Services')}${row('AAPL', 'Apple Inc.', 'Apple_Inc.', 'Information Technology', 'Technology Hardware')}${rows}</table>`;
  const sp = E.parseSP500(html);
  assert.equal(sp.length, 502);
  assert.deepEqual(sp[0], {symbol: 'BRK-B', name: 'Berkshire Hathaway', sector: 'Financials', industry: 'Multi-Sector Holdings', article: 'Berkshire_Hathaway'});
  assert.equal(sp[1].industry, 'Interactive Media & Services');
  assert.throws(() => E.parseSP500('<table id="constituents"><tr><th>Symbol</th></tr></table>'), /rows|not found/);
  // Dow: the DJIA page's member box of company links, matched to S&P 500 rows (Class A preferred).
  const list = [...sp.slice(0, 4), ...Array.from({length: 26}, (_, i) => ({symbol: 'D' + i, name: 'Dow ' + i, article: 'Dow_' + i}))];
  const box = `<table><tr><td>${['Berkshire_Hathaway', 'Alphabet_Inc.', 'Apple_Inc.', ...Array.from({length: 26}, (_, i) => 'Dow_' + i), 'Some_Non_Member'].map(a => `<a href="/wiki/${a}">x</a>`).join(' ')}</td></tr></table>`;
  assert.throws(() => E.parseDow(box, list), /not found/, '29 members is not a Dow list');
  const box30 = box.replace('Some_Non_Member', 'Dow_25_extra').replace('</td>', '<a href="/wiki/Microsoft">x</a></td>');
  const list30 = [...list, {symbol: 'MSFT', name: 'Microsoft', article: 'Microsoft'}];
  const dow = E.parseDow(box30, list30);
  assert.equal(dow.length, 30); assert.ok(dow.some(m => m.symbol === 'GOOGL') && !dow.some(m => m.symbol === 'GOOG'));
  assert.equal(E.DOW_FALLBACK.length, 30);
});

test('Nasdaq-100 list and Yahoo spark summaries', () => {
  const rows = Array.from({length: 101}, (_, i) => ({symbol: i ? 'N' + i : 'BRK/B', companyName: 'Name ' + i + ' Common Stock', marketCap: '1,000,000'}));
  const ndx = E.parseNdx({data: {data: {rows}}});
  assert.equal(ndx.length, 101); assert.equal(ndx[0].symbol, 'BRK-B'); assert.equal(ndx[1].name, 'Name 1'); assert.equal(ndx[1].marketCap, 1e6);
  const day = 86400000, start = Date.UTC(2025, 10, 24), pts = []; let p = 100;
  for (let t = start; t <= Date.UTC(2026, 10, 25); t += day) { const w = new Date(t).getUTCDay(); if (w && w < 6) pts.push([t, p += 0.1]); }
  const s = E.summarize(pts, Date.UTC(2026, 10, 25, 20));
  assert.equal(s.d.length, 23); assert.equal(s.w.length, 53); assert.equal(s.p, Number(pts.at(-1)[1].toPrecision(6)));
  assert.ok(Math.abs(s.c - (pts.at(-1)[1] / pts.at(-2)[1] - 1) * 100) < 1e-3);
  assert.ok(s.y0 > 100 && s.y0 < s.p, 'last close of 2025');
  assert.equal(E.summarize(pts.slice(0, 10), Date.now()), null, 'too little history is left out');
  assert.deepEqual(E.sparkSeries({timestamp: [1, 2], close: [5, null]}).points, [[1000, 5]]);
  assert.deepEqual(E.sparkSeries({response: [{timestamp: [3], indicators: {quote: [{close: [7]}]}}]}).points, [[3000, 7]]);
});

/* ---------- fixtures for the live Terminal ---------- */
const SECTORS = ['Information Technology', 'Financials', 'Health Care', 'Consumer Discretionary', 'Communication Services', 'Industrials', 'Consumer Staples', 'Energy', 'Utilities', 'Materials', 'Real Estate'];
const STOCKS = [['AAPL', 'Apple Inc.', 0, 'Technology Hardware', 4.1e12, 0.43], ['MSFT', 'Microsoft', 0, 'Systems Software', 3.6e12, -1.25], ['NVDA', 'Nvidia', 0, 'Semiconductors', 3.6e12, -3.91], ['AVGO', 'Broadcom', 0, 'Semiconductors', 1.4e12, -0.07],
  ['JPM', 'JPMorgan Chase', 1, 'Diversified Banks', 0.86e12, -0.11], ['BRK-B', 'Berkshire Hathaway', 1, 'Multi-Sector Holdings', 1.0e12, 0.37], ['V', 'Visa Inc.', 1, 'Transaction & Payment Processing', 0.8e12, 1.83],
  ['LLY', 'Eli Lilly', 2, 'Pharmaceuticals', 1.3e12, -1.09], ['JNJ', 'Johnson & Johnson', 2, 'Pharmaceuticals', 0.66e12, -0.91], ['AMZN', 'Amazon', 3, 'Broadline Retail', 2.6e12, -3.12], ['TSLA', 'Tesla, Inc.', 3, 'Automobile Manufacturers', 1.2e12, -1.18],
  ['GOOGL', 'Alphabet Inc. (Class A)', 4, 'Interactive Media & Services', 3.3e12, -2.13], ['META', 'Meta Platforms', 4, 'Interactive Media & Services', 1.5e12, 3.4], ['CAT', 'Caterpillar Inc.', 5, 'Construction Machinery', 0.26e12, 0.57], ['GE', 'GE Aerospace', 5, 'Aerospace & Defense', 0.33e12, -0.33],
  ['WMT', 'Walmart', 6, 'Consumer Staples Merchandise Retail', 1.05e12, -0.28], ['PG', 'Procter & Gamble', 6, 'Household Products', 0.4e12, 0.44], ['XOM', 'ExxonMobil', 7, 'Integrated Oil & Gas', 0.66e12, -0.04], ['NEE', 'NextEra Energy', 8, 'Electric Utilities', 0.17e12, 0.98], ['LIN', 'Linde plc', 9, 'Industrial Gases', 0.24e12, 1.51], ['PLD', 'Prologis', 10, 'Industrial REITs', 0.12e12, -0.19]];
function closesFor(i, chg) {
  const d = Array.from({length: 23}, (_, k) => 100 + i + Math.sin(k / 3 + i) * 3 + k * 0.2), w = Array.from({length: 53}, (_, k) => 80 + i + k * 0.4 + Math.cos(k / 4) * 4);
  d[22] = d[21] * (1 + chg / 100); w[52] = d[22];
  return {p: Number(d[22].toFixed(2)), c: chg, t: '2026-11-25', d: d.map(v => Number(v.toFixed(2))), w: w.map(v => Number(v.toFixed(2))), y0: 90 + i};
}
function equities() {
  const info = {}, closes = {};
  STOCKS.forEach(([s, n, sec, ind], i) => { info[s] = {n, sec: SECTORS[sec], ind}; closes[s] = closesFor(i, STOCKS[i][5]); });
  const dates = Array.from({length: 785}, (_, k) => new Date(Date.UTC(2011, 10, 21) + k * 7 * 86400000).toISOString().slice(0, 10));
  return {version: 1, generatedAt: new Date(NOW).toISOString(), membersAt: new Date(NOW).toISOString(), sources: {sp500: 'Wikipedia (fixture)', ndx: 'Nasdaq (fixture)', dow: 'Wikipedia (fixture)'},
    indices: {sp500: STOCKS.map(s => s[0]), ndx: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'TSLA', 'AVGO'], dow: ['AAPL', 'MSFT', 'NVDA', 'AMZN', 'JPM', 'V', 'CAT', 'WMT', 'PG', 'JNJ']}, info, closes,
    macro: {dates, spx: dates.map((_, k) => 1200 + k * 7.6 + Math.sin(k / 9) * 80), tnx: dates.map((_, k) => 2 + Math.sin(k / 60) * 1.2 + k / 400), dxy: dates.map((_, k) => 80 + Math.cos(k / 70) * 8 + k / 60), source: 'fixture'}};
}
function scanner() {
  const rows = STOCKS.filter(s => s[0] !== 'BRK-B').map(([s, n, sec, ind, capv, chg], i) => [s, n, closesFor(i, chg).p, chg, 1e7 + i * 1e6, capv, 'Technology', ind, 'United States', null, []]);
  rows.push(['ZZZP', 'Penny Rocket Corp', 0.5, 80, 5e8, 1e7, 'Technology', 'x', 'United States', null, []], ['UPUP', 'Up Up Inc.', 12.5, 25.5, 4e6, 2e9, 'Industrials', 'x', 'United States', null, []], ['DOWN', 'Down Co', 8.2, -18.2, 3e6, 1e9, 'Industrials', 'x', 'United States', null, []], ['TSM', 'Taiwan Semiconductor', 342.34, 0, 2e7, 1.78e12, 'Technology', 'Semis', 'Taiwan', null, []]);
  for (const row of rows) if (['NVDA', 'MSFT'].includes(row[0])) row[10] = ['ai'];
  return {version: 1, generatedAt: new Date(NOW).toISOString(), stocks: {fields: ['symbol', 'name', 'price', 'changePct', 'volume', 'marketCap', 'sector', 'industry', 'country', 'ipoYear', 'themes'], rows}, etfs: {rows: []}, crypto: {rows: []}};
}
function markets() {
  const quotes = {}, hist = (base, drift) => Array.from({length: 251}, (_, k) => [new Date(Date.UTC(2025, 10, 26) + k * 86400000 * 1.45).toISOString().slice(0, 10), Number((base * (1 + drift * k + Math.sin(k / 10) * 0.02)).toFixed(2))]);
  const add = (sym, name, group, price, chg) => { quotes[sym] = {symbol: sym, name, group, price, changePercent: chg, asOf: new Date(NOW).toISOString(), history: hist(price * 0.8, 0.001), vol20: 1}; };
  [['SPY', 716.6, -0.32], ['QQQ', 633.97, -0.66], ['IWM', 268.77, 0.58], ['DIA', 501.22, 0.28]].forEach(([s, p, c]) => add(s, s, 'Equity funds', p, c));
  [['XLK', -0.81], ['XLF', 0.71], ['XLV', -0.56], ['XLY', -0.2], ['XLC', 0.89], ['XLI', 0.83], ['XLP', 0.46], ['XLE', 0.74], ['XLU', 0.3], ['XLB', 2.07], ['XLRE', -0.1]].forEach(([s, c]) => add(s, s, 'Sector funds', 100, c));
  [['^GSPC', 'S&P 500', 7182.78, -0.25], ['^DJI', 'Dow Jones', 50182.95, 0.33], ['^IXIC', 'Nasdaq', 23585.8, -0.62], ['^NDX', 'Nasdaq 100', 26046.9, -0.64], ['^RUT', 'Russell 2000', 2704.06, 0.71]].forEach(([s, n, p, c]) => add(s, n, 'Americas', p, c));
  [['ES=F', 'E-mini S&P 500', 7237.75, 0.58], ['NQ=F', 'E-mini Nasdaq 100', 26249.25, 0.57]].forEach(([s, n, p, c]) => add(s, n, 'Equity futures', p, c));
  [['ZN=F', '10-Year T-Note', 107.08, -0.17]].forEach(([s, n, p, c]) => add(s, n, 'Rate futures', p, c));
  [['^FTSE', 'FTSE 100', 10613.04, 1.78], ['^GDAXI', 'DAX', 25232.93, 2.15], ['^N225', 'Nikkei 225', 57499.16, 0.86]].forEach(([s, n, p, c]) => add(s, n, 'Europe', p, c));
  [['^VIX', 'VIX', 26.8, -5.27], ['^MOVE', 'MOVE', 97.54, -0.01]].forEach(([s, n, p, c]) => add(s, n, 'Volatility', p, c));
  add('DX-Y.NYB', 'US Dollar Index', 'Dollar', 103.74, 0.07);
  return {version: 1, generatedAt: new Date(NOW).toISOString(), source: 'fixture', quotes};
}
function extBars(sym, prev, close, after) {
  const day = Date.UTC(2026, 10, 25), pre = day / 1000 + 9 * 3600, reg0 = day / 1000 + 14.5 * 3600, reg1 = day / 1000 + 21 * 3600, post1 = day / 1000 + 25 * 3600;
  const t = [], c = []; for (let x = pre; x <= day / 1000 + 21.5 * 3600; x += 300) { t.push(x); const k = (x - pre) / (reg1 - pre); c.push(Number((prev * (1 + Math.sin(k * 9) * 0.004) + (close - prev) * Math.min(1, k)).toFixed(2))); }
  c[c.length - 1] = after;
  return {symbol: sym, interval: '5m', previousClose: prev, regularPrice: close, sessions: {pre: {start: pre, end: reg0}, regular: {start: reg0, end: reg1}, post: {start: reg1, end: post1}}, t, c, o: c, h: c, l: c, v: c.map(() => 0)};
}
const BARS = {SPY: extBars('SPY', 718.9, 716.6, 720.43), QQQ: extBars('QQQ', 638.2, 633.97, 636.62), IWM: extBars('IWM', 267.21, 268.77, 270.31), DIA: extBars('DIA', 499.82, 501.22, 503.98)};

function harness() {
  return fs.readFileSync(path.join(root, 'terminal.html'), 'utf8')
    .replace(/<!-- terminal-gate:start -->[\s\S]*?<!-- terminal-gate:end -->/, '')
    .replace(/<!-- FYNX ADSENSE VERIFICATION START -->[\s\S]*?<!-- FYNX ADSENSE VERIFICATION END -->/, '')
    .replace(/<script type="module"[^>]*><\/script>/g, '')
    .replace(/<link[^>]+fonts\.(googleapis|gstatic)[^>]*>/g, '');
}
let browser;
test.before(async () => { browser = await chromium.launch({executablePath, args: ['--no-sandbox']}); });
test.after(async () => { await browser?.close(); });
async function boot({time = NOW, width = 1600, height = 1100, phone = false, equityData = equities, calendar, omitCalendarViewExport = false, finder = null, hash = ''} = {}) {
  const ctx = await browser.newContext({viewport: {width, height}, isMobile: phone, hasTouch: phone, serviceWorkers: finder ? 'block' : 'allow'}), page = await ctx.newPage();
  if (finder) await page.routeWebSocket('**/*', ws => ws.close());
  await page.clock.install({time: new Date(time)});
  const json = (route, body, status = 200) => route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
  await page.route('**/*', async route => {
    const url = new URL(route.request().url());
    if (finder?.intercept(url, route, json)) return;
    if (calendar && url.pathname.endsWith('/research/calendar.json')) {
      const snapshot = url.origin === ORIGIN ? calendar.fallback : calendar.primary;
      return snapshot ? json(route, snapshot) : route.fulfill({status: 503, body: ''});
    }
    if (url.origin === ORIGIN && url.pathname === '/fn/market.js') {
      const op = url.searchParams.get('op'), sym = url.searchParams.get('symbol');
      if (op === 'bars' && BARS[sym]) return json(route, BARS[sym]);
      if (op === 'closes') { const dates = Array.from({length: 1250}, (_, k) => new Date(Date.UTC(2021, 10, 26) + k * 86400000 * 1.46).toISOString().slice(0, 10)); return json(route, {dates, series: Object.fromEntries(['SPY', 'QQQ', 'DIA', 'IWM'].map((s, i) => [s, dates.map((_, k) => 100 * (1 + k * (0.0004 + i * 0.0001)))]))}); }
      return json(route, {});
    }
    if (url.origin === ORIGIN) {
      if (url.pathname === '/terminal.html') return route.fulfill({contentType: 'text/html', body: harness()});
      if (omitCalendarViewExport && url.pathname === '/assets/js/terminal/app.js') {
        return route.fulfill({contentType: TYPES['.js'], body: fs.readFileSync(path.join(root, 'assets/js/terminal/app.js'), 'utf8').replace('ecoRow, calendarView, intelItems', 'ecoRow, intelItems')});
      }
      const file = path.join(root, decodeURIComponent(url.pathname));
      if (file.startsWith(root) && fs.existsSync(file) && fs.statSync(file).isFile()) return route.fulfill({contentType: TYPES[path.extname(file)] || 'application/octet-stream', body: fs.readFileSync(file)});
      return route.fulfill({status: 404, body: ''});
    }
    if (url.pathname.endsWith('/terminal-data/equities.json')) {
      const data = await equityData();
      return data ? json(route, data) : route.fulfill({status: 503, body: ''});
    }
    if (url.pathname.endsWith('/terminal-data/scanner.json')) return json(route, scanner());
    if (url.pathname.endsWith('/terminal-data/markets.json')) return json(route, markets());
    return route.fulfill({status: 404, contentType: 'application/json', body: '{}'});
  });
  const errors = []; page.on('pageerror', e => errors.push(String(e)));
  await page.goto(ORIGIN + '/terminal.html' + hash);
  await page.clock.runFor(2000);
  await page.waitForFunction(() => document.querySelector('#fx-main')?.getAttribute('aria-busy') === 'false', null, {timeout: 20000});
  return {ctx, page, errors};
}
const command = async (page, text) => { await page.fill('#fx-command', text); await page.press('#fx-command', 'Enter'); await page.clock.runFor(600); };
const shot = (page, name) => SHOTS ? page.screenshot({path: path.join(SHOTS, name)}) : null;

test('NYSE-based status follows existing hours, holidays and early closes', async () => {
  const {ctx, page} = await boot();
  const at = iso => page.evaluate(t => window.FynxMarketStatus.status(Date.parse(t)), iso);
  assert.deepEqual(await at('2026-11-26T17:37:00Z').then(s => [s.state, s.text]), ['closed', 'Thanksgiving Day · Opens in 20h 53m'], 'Thanksgiving 12:37 ET (as on QFI)');
  assert.match((await at('2026-11-27T15:00:00Z')).text, /Closes in 3h 0m · early close 1:00 PM ET/, 'Black Friday early close');
  assert.equal((await at('2026-11-25T13:00:00Z')).state, 'pre');
  assert.equal((await at('2026-11-25T21:30:00Z')).state, 'post');
  assert.equal((await at('2026-11-28T15:00:00Z')).text, 'Opens in 47h 30m', 'Saturday 10 AM ET: Monday open');
  const cal = await page.evaluate(() => [...window.FynxMarketStatus.nyse(2027).closed.keys()]);
  assert.deepEqual(cal, ['2027-01-01', '2027-01-18', '2027-02-15', '2027-03-26', '2027-05-31', '2027-06-18', '2027-07-05', '2027-09-06', '2027-11-25', '2027-12-24']);
  assert.match(await page.textContent('#fx-mstat'), /NYSE-BASED HOURS AFTER HOURS/);
  await ctx.close();
});

test('DASHBOARD desk: index cards with after hours, performance chart, sectors, US & global markets, movers, rates & dollar', async () => {
  const {ctx, page, errors} = await boot();
  await page.click('#fx-deskbar-list >> text=DASHBOARD');
  await page.clock.runFor(1500);
  await page.waitForSelector('.fx-idxcard');
  await page.waitForSelector('.fx-tmtile'); await page.waitForSelector('#b-ixm .fx-drow b');
  const card = await page.textContent('.fx-idxcard');
  assert.match(card, /S&P 500SPY/); assert.match(card, /Market close\$716\.60−0\.32%/); assert.match(card, /After hours\$720\.43\+0\.53%/);
  assert.equal(await page.$$eval('.fx-nperf polyline', p => p.length), 4);
  assert.match(await page.textContent('.fx-nperf'), /OPEN.*CLOSE/);
  assert.equal(await page.$$eval('.fx-tmtile', t => t.length), 11);
  assert.match(await page.textContent('#b-dsect'), /TECHNOLOGY.*XLK −0\.81%/);
  assert.match(await page.textContent('#b-usm'), /S&P 500.*7,182\.78.*E-mini S&P 500/);
  assert.match(await page.textContent('#b-glob'), /FTSE 100.*VIX/);
  const big = await page.$$eval('#b-big .fx-drow b', b => b.map(x => x.textContent)); assert.deepEqual(big.slice(0, 4), ['AAPL', 'MSFT', 'NVDA', 'GOOGL']);
  const ixm = await page.$$eval('#b-ixm .fx-ixm > div:first-child .fx-drow b', b => b.map(x => x.textContent)); assert.equal(ixm[0], 'META', 'top S&P 500 gainer');
  const gl = await page.$$eval('#b-glam .fx-drow b', b => b.map(x => x.textContent)); assert.equal(gl[0], 'UPUP'); assert.ok(!gl.includes('ZZZP'), 'sub-$1 prints are filtered out');
  assert.match(await page.textContent('#b-ratesdx'), /LAST PRICE.*S&P 500.*US 10Y.*DXY/);
  await page.click('#nperf-tabs >> text=1Y'); await page.clock.runFor(500);
  assert.equal(await page.$$eval('.fx-nperf polyline', p => p.length), 4);
  await page.click('#nperf-tabs >> text=TODAY'); await page.clock.runFor(500);
  await shot(page, 'dashboard.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('OVERVIEW: index cards with sparklines, filters, sort, periods, favourites', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'OVERVIEW');
  await page.waitForSelector('.ov-card');
  assert.equal(await page.$$eval('.ov-card', c => c.length), 21);
  assert.equal(await page.$$eval('.ov-sec', h => h.length), 11, 'grouped by sector');
  await page.click('.ov-bar >> text=FLAT'); await page.clock.runFor(100);
  assert.equal(await page.$eval('.ov-card b', b => b.textContent), 'AAPL', 'largest first');
  await page.click('.ov-bar >> text=CHANGE'); await page.clock.runFor(100);
  assert.equal(await page.$eval('.ov-card b', b => b.textContent), 'META');
  await page.click('.ov-bar >> text=DOW 30'); await page.clock.runFor(100);
  assert.equal(await page.$$eval('.ov-card', c => c.length), 10);
  await page.selectOption('.ov-sel[aria-label=Sector]', 'Information Technology'); await page.clock.runFor(100);
  assert.deepEqual(await page.$$eval('.ov-card b', b => b.map(x => x.textContent).sort()), ['AAPL', 'MSFT', 'NVDA']);
  await page.click('.ov-card >> nth=0'); await page.clock.runFor(100);
  await page.click('.ov-bar >> text=/FAVORITES/'); await page.clock.runFor(100);
  assert.equal(await page.$$eval('.ov-card', c => c.length), 1);
  await page.click('.ov-bar >> text=S&P 500'); await page.clock.runFor(100);
  await page.click('.ov-bar >> text=1Y'); await page.clock.runFor(100);
  assert.ok(await page.$$eval('.ov-card polyline', p => p.length) >= 21);
  await shot(page, 'overview.png');
  assert.deepEqual(errors, []);
  await ctx.close();
});

test('HMAP heat map by sector and industry with periods; INDUSTRIES table', async () => {
  const {ctx, page, errors} = await boot();
  await command(page, 'HMAP');
  await page.waitForSelector('.xm-tile');
  assert.equal(await page.$$eval('.xm-tile', t => t.length), 20, 'S&P members with a market value (BRK-B has none in this fixture)');
  assert.equal(await page.$$eval('.xm-sec', t => t.length), 11);
  assert.match(await page.textContent('.xm-box'), /INFORMATION TECHNOLOGY/);
  const nvda = await page.$eval('.xm-tile[aria-label^="NVDA"]', t => getComputedStyle(t).backgroundColor); assert.match(nvda, /rgb\(2\d\d, 5\d, 5\d\)/, 'NVDA −3.9% is red');
  await page.click('.ov-bar >> text=YTD'); await page.clock.runFor(200);
  assert.ok(await page.$('.xm-tile'));
  await page.click('.ov-bar >> text=TODAY'); await page.clock.runFor(200);
  await shot(page, 'heatmap.png');
  await command(page, 'INDUSTRIES');
  await page.waitForSelector('.ind-table');
  const first = await page.$$eval('.ind-table tr', r => r.slice(1).map(x => x.querySelector('th').textContent));
  assert.ok(first.length >= 17 && first[0] === 'Transaction & Payment Processing' && first.at(-1) === 'Broadline Retail', 'sorted by market-value-weighted change today: ' + first.slice(0, 3));
  await page.click('.ind-table >> text=/^1Y/'); await page.clock.runFor(100);
  await page.click('.ind-table tr.pg-click >> nth=0'); await page.clock.runFor(500);
  await page.waitForSelector('.ov-card');
  assert.deepEqual(errors, []);
  await ctx.close();
});


test('HMAP keeps index and period controls focused through selection and a responsive redraw', async () => {
  for (const width of [1365,390]) {
    const phone = width === 390;
    const {ctx,page,errors} = await boot({width,height:900,phone});
    try {
      await command(page,'HMAP');
      await page.locator('.xm-tile').first().waitFor();
      const choose = async label => {
        const control=page.locator('.ov-bar').getByRole('button',{name:label,exact:true});
        await control.focus();
        if(phone) await control.tap(); else await control.press('Enter');
        assert.equal(await control.getAttribute('aria-pressed'),'true');
        assert.equal(await control.evaluate(el=>document.activeElement===el),true,label+' retains focus');
        return control;
      };
      await choose('NASDAQ 100');
      const period = await choose('YTD');
      await page.locator('.xm-tile').first().evaluate(el=>el.dataset.oldTile='true');
      await page.setViewportSize({width:width+100,height:900});
      await page.waitForFunction(()=>!document.querySelector('[data-old-tile]'));
      assert.equal(await period.evaluate(el=>document.activeElement===el),true,'resize did not remove the active period');
      assert.equal(await period.getAttribute('aria-pressed'),'true');
      assert.deepEqual(errors,[]);
    } finally { await ctx.close(); }
  }
});

for (const width of [1365,390]) test(`HMAP restores the exact tile after redraw and falls back safely at ${width}px`, async () => {
  const phone = width === 390;
  let removeNVDA = false;
  const {ctx,page,errors} = await boot({width,height:900,phone,equityData: () => {
    const d=equities();
    if (removeNVDA) for (const key of Object.keys(d.indices)) d.indices[key]=d.indices[key].filter(s=>s!=='NVDA');
    return d;
  }});
  try {
    await command(page,'HMAP');
    const map=page.locator('.xm-box'), tile=map.locator('.xm-tile[aria-label^="NVDA "]');
    await tile.waitFor();
    const index=page.locator('.ov-bar').getByRole('button',{name:'NASDAQ 100',exact:true});
    if(phone) await index.tap(); else await index.press('Enter');
    const end=page.locator('.ov-bar').getByRole('button',{name:'1Y',exact:true});
    await end.focus();
    for(let i=0;i<16&&!await tile.evaluate(t=>document.activeElement===t);i++) await page.keyboard.press('Tab');
    assert.equal(await tile.evaluate(t=>document.activeElement===t),true,'reach the stock by keyboard before resizing');
    await tile.evaluate(t=>{t.dataset.oldHmapTile='true';});
    await page.setViewportSize({width:width+100,height:900});
    await page.waitForFunction(()=>!document.querySelector('[data-old-hmap-tile]'));
    assert.equal(await tile.evaluate(t=>document.activeElement===t),true,'responsive redraw retains the same symbol');
    assert.equal(await tile.evaluate(t=>{
      const r=t.getBoundingClientRect(), inset=parseFloat(getComputedStyle(t).outlineOffset);
      return t.matches(':focus-visible') && inset<0 && r.right>0 && r.bottom>0 && r.left<innerWidth && r.top<innerHeight;
    }),true,'focus is visible in the resized viewport with the ring inside the clipped tile');
    const next = await tile.evaluate(t=>{const tiles=[...t.closest('.xm-box').querySelectorAll('.xm-tile')];return tiles[tiles.indexOf(t)+1]?.getAttribute('aria-label');});
    assert.ok(next,'NVDA is not the last tile in this fixture');
    await page.keyboard.press('Tab');
    assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),next,'Tab follows the new tile order');

    const outside=page.locator('#fx-command');
    await outside.focus();
    await tile.evaluate(t=>{t.dataset.oldHmapTile='true';});
    await page.setViewportSize({width,height:900});
    await page.waitForFunction(()=>!document.querySelector('[data-old-hmap-tile]'));
    assert.equal(await outside.evaluate(t=>document.activeElement===t),true,'resizing does not steal focus from the command box');

    await tile.evaluate(t=>{t.dataset.oldHmapTile='true';});
    await page.clock.fastForward(601000);
    await page.waitForFunction(()=>!document.querySelector('[data-old-hmap-tile]'));
    assert.equal(await outside.evaluate(t=>document.activeElement===t),true,'the scheduled refresh does not steal outside focus');

    await tile.focus();
    removeNVDA=true;
    await page.clock.fastForward(601000);
    await tile.waitFor({state:'detached'});
    assert.equal(await index.evaluate(t=>document.activeElement===t),true,'missing symbol falls back to the selected index, not another stock');
    assert.equal(await index.getAttribute('aria-pressed'),'true');
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
});

for (const width of [1365,390]) test(`INDUSTRIES keeps the active sector and sort controls mounted at ${width}px`, async () => {
  const phone = width === 390;
  const {ctx, page, errors} = await boot({width, height: 900, phone});
  try {
    await command(page, 'INDUSTRIES');
    const p = page.locator('#fx-page'), table = p.locator('.ind-table'), activate = control => phone ? control.tap() : control.press('Enter');
    const isFocused = control => control.evaluate(el => document.activeElement === el);
    const choice = label => p.locator('.pg-tabs').getByRole('button', {name: label, exact: true});
    const names = () => table.locator('tr.pg-click th').allTextContents();
    const tech = choice('TECHNOLOGY'), all = choice('ALL'), nextSector = choice('MATERIALS');
    await tech.focus();
    await activate(tech);
    assert.equal(await isFocused(tech), true, 'the chosen sector retains focus');
    assert.equal(await tech.getAttribute('aria-pressed'), 'true');
    assert.equal(await all.getAttribute('aria-pressed'), 'false');
    assert.equal((await names()).length, 3);
    await page.keyboard.press('Tab');
    assert.equal(await isFocused(nextSector), true, 'Tab continues to the next sector');

    const value = table.getByRole('button', {name: 'Sort by MKT VALUE', exact: true});
    const day = table.getByRole('button', {name: 'Sort by 1D', exact: true});
    await value.focus();
    await activate(value);
    assert.equal(await isFocused(value), true, 'sorting descending retains focus');
    assert.equal(await value.locator('..').getAttribute('aria-sort'), 'descending');
    assert.equal(await day.locator('..').getAttribute('aria-sort'), null, 'previous column no longer announces sorting');
    assert.deepEqual(await names(), ['Semiconductors', 'Technology Hardware', 'Systems Software']);
    await activate(value);
    assert.equal(await isFocused(value), true, 'sorting ascending retains focus');
    assert.equal(await value.locator('..').getAttribute('aria-sort'), 'ascending');
    assert.deepEqual(await names(), ['Systems Software', 'Technology Hardware', 'Semiconductors']);
    await page.keyboard.press('Tab');
    assert.equal(await isFocused(day), true, 'Tab continues to the next sort control');

    await all.focus();
    await activate(all);
    assert.equal(await isFocused(all), true);
    assert.equal(await all.getAttribute('aria-pressed'), 'true');
    assert.ok((await names()).length >= 17, 'clear the sector without changing sort');
    assert.equal(await value.locator('..').getAttribute('aria-sort'), 'ascending');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

const calendarFixture = (from, to, title, time) => ({
  from, to, updatedAt: from + 'T00:00:00Z', source: 'Calendar fixture source',
  events: [{title, time, currency: 'USD', impact: 'high', forecast: '1.1%', previous: '0.9%'}]
});
for (const width of [1365, 390]) test(`Terminal CAL differentiates archived fallback from the published window at ${width}px`, async () => {
  const time = Date.parse('2026-11-30T13:10:00Z');
  const fallback = calendarFixture('2026-11-01', '2026-11-08T00:00:00Z', 'Archived release fixture', '2026-11-03T15:00:00Z');
  const primary = calendarFixture('2026-11-29', '2026-12-06T00:00:00Z', 'Current release fixture', '2026-12-01T15:00:00Z');
  for (const {calendar, match, title} of [
    {calendar: {fallback}, match: /Archived events only.*Current economic schedule unavailable.*2026-11-08 00:00 UTC/, title: 'Archived release fixture'},
    {calendar: {primary, fallback}, match: /Published calendar window:.*2026-12-06 00:00 UTC/, title: 'Current release fixture'},
  ]) {
    const {ctx, page, errors} = await boot({width, height: 900, phone: width === 390, time, calendar});
    try {
      await command(page, 'CAL');
      const p = page.locator('#fx-page');
      const row = p.getByRole('button', {name: title, exact: true});
      await row.waitFor();
      assert.match(await p.innerText(), match);
      assert.match(await p.innerText(), /Calendar fixture source/);
      assert.equal(await p.getByRole('button', {name: title === primary.events[0].title ? fallback.events[0].title : primary.events[0].title, exact: true}).count(), 0);
      await (width === 390 ? row.tap() : row.press('Enter'));
      const inspect = page.locator('#fx-inspect');
      assert.match(await inspect.innerText(), /1\.1%/);
      assert.match(await inspect.innerText(), /0\.9%/);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      const panel = page.locator('#b-eco');
      assert.match(await panel.innerText(), match);
      assert.equal(await panel.locator('.fx-nowline').count(), calendar.primary ? 1 : 0);
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

test('Terminal CAL reports missing coverage, rejected requests and the exclusive end without a false current schedule', async () => {
  const time = Date.parse('2026-11-30T00:00:00Z');
  const expired = calendarFixture('2026-11-23', '2026-11-30T00:00:00Z', 'Release before the boundary', '2026-11-26T15:00:00Z');
  const future = calendarFixture('2026-12-01', '2026-12-07T00:00:00Z', 'Next-window fixture', '2026-12-01T15:00:00Z');
  for (const [snapshot, match] of [
    [expired, /Archived events only/],
    [future, /Calendar window has not started.*Current economic schedule unavailable/],
    [{...expired, to: ''}, /Calendar coverage could not be verified/],
    [null, /The economic calendar is unavailable right now/]
  ]) {
    const {ctx, page} = await boot({time, calendar: {fallback: snapshot}});
    try {
      await command(page, 'CAL');
      assert.match(await page.locator('#fx-page').innerText(), match);
      assert.match(await page.locator('#b-eco').innerText(), match);
      assert.equal(await page.locator('#b-eco .fx-nowline').count(), 0, 'no current marker outside a verified window');
    } finally { await ctx.close(); }
  }
});


test('Terminal CAL still opens when independently cached app.js lacks the coverage helper', async () => {
  const time = Date.parse('2026-11-30T13:10:00Z');
  const calendar = {fallback: calendarFixture('2026-11-01', '2026-11-08T00:00:00Z', 'Archived release fixture', '2026-11-03T15:00:00Z')};
  const {ctx, page, errors} = await boot({calendar, time, omitCalendarViewExport: true});
  try {
    await command(page, 'CAL');
    const p = page.locator('#fx-page');
    await p.getByRole('button', {name: 'Archived release fixture', exact: true}).waitFor();
    assert.match(await p.innerText(), /Calendar coverage could not be verified/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

for (const width of [1365,390]) test(`INDUSTRIES keeps the focused table control through its scheduled refresh at ${width}px`, async () => {
  const phone = width === 390;
  let removeMSFT = false;
  const {ctx, page, errors} = await boot({width, height: 900, phone, equityData: () => {
    const d = equities();
    if (removeMSFT) d.indices.sp500 = d.indices.sp500.filter(symbol => symbol !== 'MSFT');
    return d;
  }});
  try {
    await command(page, 'INDUSTRIES');
    const p = page.locator('#fx-page'), table = p.locator('.ind-table');
    const tech = p.locator('.pg-tabs').getByRole('button', {name: 'TECHNOLOGY', exact: true});
    const value = table.getByRole('button', {name: 'Sort by MKT VALUE', exact: true});
    const day = table.getByRole('button', {name: 'Sort by 1D', exact: true});
    const row = table.getByRole('button', {name:'Systems Software: open on the overview', exact:true});
    const isFocused = ctrl => ctrl.evaluate(el => document.activeElement === el);
    const activate = async ctrl => { await ctrl.focus(); if (phone) await ctrl.tap(); else await ctrl.press('Enter'); };
    const refresh = async () => {
      await table.evaluate(t => {t.dataset.previousTable = 'true';});
      await page.clock.fastForward(601000);
      await page.waitForFunction(() => !!document.querySelector('.ind-table:not([data-previous-table])'));
    };
    await activate(tech);
    await activate(value);
    assert.equal(await isFocused(value), true);
    await refresh();
    assert.equal(await isFocused(value), true, 'a real scheduled table rebuild retains the exact focused sort control');
    assert.equal(await value.locator('..').getAttribute('aria-sort'), 'descending');
    assert.equal(await tech.getAttribute('aria-pressed'), 'true');
    await page.keyboard.press('Tab');
    assert.equal(await isFocused(day), true, 'Tab continues in the refreshed table');

    await row.focus();
    await refresh();
    assert.equal(await isFocused(row), true, 'the original industry row retains focus despite replacement');
    removeMSFT = true;
    await refresh();
    assert.equal(await row.count(), 0, 'the refreshed snapshot removed the former row');
    assert.equal(await isFocused(tech), true, 'a missing row returns focus to the selected sector, not a different company');
    assert.deepEqual(await table.locator('tr.pg-click th').allTextContents(), ['Semiconductors','Technology Hardware']);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});


test('INDUSTRIES does not take focus back after a user moves it during a slow scheduled rebuild', async () => {
  let slow = false, requests = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  const {ctx, page, errors} = await boot({width: 390, height: 900, phone: true, equityData: async () => {
    if (!slow) return equities();
    if (++requests === 1) return null;
    return held;
  }});
  try {
    await command(page, 'INDUSTRIES');
    const value = page.locator('.ind-table').getByRole('button', {name: 'Sort by MKT VALUE', exact: true});
    const back = page.locator('#fx-page-back');
    await value.focus();
    slow = true;
    await page.clock.fastForward(601000);
    await page.locator('#fx-page').getByText('Loading index members…', {exact: true}).waitFor();
    await page.locator('#fx-page-close').focus();
    await back.focus();
    release(equities());
    await value.waitFor();
    assert.equal(await back.evaluate(el => document.activeElement === el), true, 'the user chose Back after the repaint began');
    assert.deepEqual(errors, []);
  } finally { release(equities()); await ctx.close(); }
});

for (const width of [1365, 390]) test(`Terminal header names its NYSE-based hours through every session at ${width}px`, async () => {
  for (const [time, state, label] of [
    ['2026-12-02T13:00:00Z', 'pre', 'PRE-MARKET'],
    ['2026-12-02T15:00:00Z', 'open', 'OPEN'],
    ['2026-12-02T22:00:00Z', 'post', 'AFTER HOURS'],
    ['2026-12-05T15:00:00Z', 'closed', 'CLOSED'],
    ['2026-12-07T02:05:00Z', 'closed', 'CLOSED']
  ]) {
    const {ctx, page, errors} = await boot({time: Date.parse(time), width, height: 900, phone: width === 390});
    try {
      const badge = page.locator('#fx-mstat');
      assert.ok(await badge.isVisible());
      assert.equal(await badge.getAttribute('data-s'), state);
      assert.match((await badge.innerText()).replace(/\s+/g, ' '), new RegExp('^NYSE-BASED HOURS ' + label));
      assert.doesNotMatch(await badge.innerText(), /US MARKET/);
      assert.match(await badge.getAttribute('title'), /does not track overnight or other venues/i);
      assert.ok(await badge.evaluate(el => {
        const b = el.getBoundingClientRect();
        return b.left >= 0 && b.right <= innerWidth;
      }), 'the scoped status remains visible without horizontal clipping');
      if (time === '2026-12-07T02:05:00Z') {
        assert.equal(await page.evaluate(t => window.FynxMarketStatus.status(Date.parse(t)).text, time), 'Opens in 12h 25m');
      }
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  }
});

function finderNetwork() {
  const searches = [], directories = [];
  return {searches, directories, intercept(url, route, json) {
    if (url.pathname.endsWith('/world-data/symbols.json')) {
      directories.push((body, status) => json(route, body, status)); return true;
    }
    if (url.pathname === '/fn/market.js' && url.searchParams.get('op') === 'search' && /^(QATEST|QALATE$|QACARD[AB]$|Apple$)/.test(url.searchParams.get('q'))) {
      searches.push({q: url.searchParams.get('q'), reply: (symbols, status) => json(route, {
        quotes: symbols.map(symbol => ({symbol, name: symbol + ' fixture', type: 'EQUITY'}))
      }, status)});
      return true;
    }
    return false;
  }};
}
const finderInput = '#fx-finder-input';
const finderRows = '#fx-finder-list .fx-find';
const symbolsShown = page => page.locator(finderRows + ' .fx-sym b').allTextContents();
async function awaitFinderRequests(page, requests, count) {
  for (let i = 0; i < 10 && requests.length < count; i++) {
    await page.clock.runFor(50);
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert.equal(requests.length, count, 'exactly the expected number of fixture requests');
}

test('Finder: latest A/B/A query owns keyboard selection; clear and close cancel pending searches', async () => {
  const net = finderNetwork(), {ctx, page, errors} = await boot({width: 1365, finder: net});
  try {
    await page.click('#fx-find-btn');
    await awaitFinderRequests(page, net.directories, 1);
    await net.directories[0]({rows: []});
    await page.clock.runFor(40);
    for (const [i, q] of ['QATESTAA', 'QATESTBB', 'QATESTAA'].entries()) {
      await page.fill(finderInput, q); await page.clock.runFor(270);
      await awaitFinderRequests(page, net.searches, i + 1);
    }
    assert.deepEqual(net.searches.map(r => r.q), ['QATESTAA', 'QATESTBB', 'QATESTAA']);
    await net.searches[0].reply(['QASTALE']);
    await net.searches[1].reply([], 404);
    await page.clock.runFor(120);
    await net.searches[2].reply(['QACURRENT']);
    await page.locator(finderRows).filter({hasText: 'QACURRENT fixture'}).waitFor();
    assert.deepEqual(await symbolsShown(page), ['QACURRENT']);
    assert.doesNotMatch(await page.textContent('#fx-finder-list'), /unavailable/);
    await page.press(finderInput, 'Enter');
    assert.equal(new URL(page.url()).searchParams.get('sym'), 'QACURRENT');
    await command(page, 'FIND QATESTERROR');
    await awaitFinderRequests(page, net.searches, 4);
    await net.searches[3].reply([], 404);
    await page.getByText(/Worldwide search is unavailable/).waitFor();
    await page.fill(finderInput, 'QATESTCANCEL');
    await page.fill(finderInput, '');
    await page.clock.runFor(400);
    assert.equal(net.searches.length, 4, 'clearing does not dispatch an obsolete search');
    await page.fill(finderInput, 'QATESTCLOSE');
    await page.click('#fx-finder-close');
    await page.clock.runFor(400);
    assert.equal(net.searches.length, 4, 'closing cancels the pending dispatch');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('Finder: late directory enrichment keeps worldwide rows, order, focus, and one search', async () => {
  const net = finderNetwork(), {ctx, page, errors} = await boot({width: 1365, finder: net});
  try {
    await page.click('#fx-find-btn');
    await awaitFinderRequests(page, net.directories, 1);
    await page.fill(finderInput, 'QALATE'); await page.clock.runFor(270);
    await awaitFinderRequests(page, net.searches, 1);
    await net.searches[0].reply(['QALATE', 'QAWORLD', 'QAWORLDTWO']);
    const kept = page.locator(finderRows).filter({hasText: 'QAWORLD fixture'});
    await kept.focus();
    await net.directories[0]({rows: [['QALATE', 'Directory winner', 'EQUITY', 'Fixture']]});
    await page.getByText('Directory winner', {exact: true}).waitFor();
    await page.clock.runFor(400);
    assert.equal(net.searches.length, 1);
    assert.deepEqual(await symbolsShown(page), ['QALATE', 'QAWORLD', 'QAWORLDTWO']);
    assert.equal(await page.locator(finderRows + '.sel .fx-sym b').textContent(), 'QALATE');
    assert.match(await page.evaluate(() => document.activeElement.textContent), /QAWORLD fixture/);
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test('Finder: phone Compare reopening cannot pick an old result, and Market Card saves the current result', async () => {
  const net = finderNetwork(), {ctx, page, errors} = await boot({width: 390, height: 844, phone: true, finder: net});
  const query = async (value, count) => {
    await page.fill(finderInput, value); await page.clock.runFor(270);
    await awaitFinderRequests(page, net.searches, count);
  };
  try {
    await page.locator('.fx-mode').filter({hasText: 'COMPARE'}).tap();
    await awaitFinderRequests(page, net.directories, 1);
    await query('Apple', 1);
    await page.locator(finderRows).filter({hasText: /AAPL/}).first().tap();
    await page.getByText('Compare AAPL with…', {exact: true}).waitFor();
    await query('Apple', 2);
    assert.equal(net.directories.length, 1, 'both picker sessions share the pending archive load');
    await net.searches[0].reply(['QACOMPAREOLD']);
    await net.searches[1].reply(['META']);
    await page.locator(finderRows).filter({hasText: /META fixture/}).waitFor();
    assert.ok(!(await symbolsShown(page)).includes('QACOMPAREOLD'));
    await page.locator(finderRows).filter({hasText: /META fixture/}).tap();
    assert.equal(new URL(page.url()).searchParams.get('cmp'), 'AAPL,META');
    await page.locator('.fx-mode').filter({hasText: 'ALL'}).tap();
    await net.directories[0]({}, 404);
    await page.clock.runFor(120);
    await page.locator('#fx-mmenu').tap();
    await page.locator('#fx-edit').tap();
    await page.locator('#fx-ed-row').tap();
    await page.locator('.fx-addpanel').first().tap();
    await page.locator('.fx-pick-card').tap();
    await page.getByText('Add a card for any market', {exact: true}).waitFor();
    await awaitFinderRequests(page, net.directories, 2);
    await query('QACARDA', 3); await query('QACARDB', 4); await query('QACARDA', 5);
    await net.searches[2].reply(['QACARDOLD']);
    await net.searches[3].reply([], 404);
    await net.searches[4].reply(['META']);
    await page.locator(finderRows).filter({hasText: /META fixture/}).waitFor();
    assert.deepEqual(await symbolsShown(page), ['META']);
    await page.locator(finderRows).filter({hasText: /META fixture/}).tap();
    assert.equal(await page.locator('#tp-card-META').count(), 1);
    assert.equal(await page.locator('#tp-card-QACARDOLD').count(), 0);
    assert.equal(await page.evaluate(() => Object.entries(localStorage).some(([k, v]) => k.startsWith('fx-') && v.includes('card:META') && !v.includes('card:QACARDOLD'))), true);
    await net.directories[1]({rows: [['QACARDA', 'Late archive', 'EQUITY', 'Fixture']]});
    await page.clock.runFor(400);
    assert.equal(net.searches.length, 5, 'a closed picker does not rerender or dispatch after directory settlement');
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

for (const width of [1365, 390]) {
  test(`Finder owns terminal keyboard shortcuts while a chart is underneath at ${width}px`, async () => {
    const phone = width === 390, net = finderNetwork();
    const {ctx, page, errors} = await boot({width, height: phone ? 844 : 1000, phone, finder: net, hash: '#chart/AAPL'});
    try {
      const chart = new URL(page.url()).hash;
      assert.equal(chart, '#chart/AAPL');
      const trigger = page.getByRole('button', {name: 'Change market ▸', exact: true});
      const open = async () => {
        if (phone) await trigger.tap(); else { await trigger.focus(); await page.keyboard.press('Enter'); }
        assert.equal(await page.locator(finderInput).evaluate(node => node === document.activeElement), true);
      };
      await open();
      await page.fill(finderInput, 'QATESTESC');
      await page.keyboard.press('Escape');
      await page.clock.runFor(400);
      assert.equal(new URL(page.url()).hash, chart, 'Escape must not navigate the chart underneath');
      assert.equal(await page.locator('#fx-finder').isVisible(), false, 'one Escape dismisses a Finder with a typed query');
      assert.equal(await trigger.evaluate(node => node === document.activeElement), true, 'focus returns to the chart button');
      assert.equal(net.searches.length, 0, 'closing cancels the queued search');

      await open();
      await page.keyboard.press('F2');
      await page.keyboard.press('Slash');
      assert.equal(new URL(page.url()).hash, chart, 'News shortcut cannot change the background route');
      assert.equal(await page.locator(finderInput).evaluate(node => node === document.activeElement), true);
      assert.equal(await page.locator(finderInput).inputValue(), '/', 'local input still receives printable keys');
      await page.keyboard.press('Escape');
      await page.keyboard.press('F2');
      assert.equal(new URL(page.url()).hash, '#news', 'the normal News shortcut returns after dismissal');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}

test('Terminal phone menu leaves mounted controls and keyboard focus alone as the header updates', async () => {
  const {ctx, page, errors} = await boot({width:390,height:900,phone:true});
  try {
    const menu = page.getByRole('button',{name:'Menu',exact:true});
    const edit = page.locator('#fx-msheet #fx-edit');
    const editBar = page.locator('#fx-editbar');
    await menu.tap();
    await edit.focus();
    // Count only direct child-list changes, not changing market/status text inside the controls.
    await page.evaluate(() => {
      const grid = document.querySelector('#fx-msheet .fx-mgrid');
      window.__menuEdits = 0;
      window.__phoneControls = [...grid.children];
      new MutationObserver(records => { window.__menuEdits += records.length; }).observe(grid,{childList:true});
      window.__lateHeaderNote = document.createElement('span');
      document.querySelector('header.fx-top').append(window.__lateHeaderNote);
    });
    await page.clock.runFor(220);
    assert.deepEqual(await page.evaluate(() => {
      const grid = document.querySelector('#fx-msheet .fx-mgrid');
      return {mutations:window.__menuEdits, sameNodes:window.__phoneControls.every((node,i)=>grid.children[i]===node),
        activeId:document.activeElement?.id};
    }),{mutations:0,sameNodes:true,activeId:'fx-edit'});
    assert.equal(await menu.getAttribute('aria-expanded'),'true');
    await page.keyboard.press('Enter');
    await page.clock.runFor(50);
    assert.equal(await editBar.isVisible(),true,'the original Edit handler still runs');
    assert.equal(await menu.getAttribute('aria-expanded'),'false');
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
});

test('Terminal menu places a late Plan first and restores original full-size header controls', async () => {
  const {ctx, page, errors} = await boot({width:1365,height:900});
  try {
    const menu = page.locator('#fx-mmenu'), edit = page.locator('#fx-edit');
    assert.equal(await menu.isVisible(),false);
    await edit.waitFor();
    await page.evaluate(() => {
      window.__restoredControls = {};
      for (const id of ['fx-live','fx-build','fx-edit','fx-classic']) {
        const node=document.getElementById(id);
        window.__restoredControls[id]={node,parent:node.parentElement};
      }
      // Simulate a plugin arriving after the mobile layout has already run.
      document.getElementById('fx-plan')?.remove();
    });
    await page.setViewportSize({width:390,height:900});
    await menu.waitFor();
    await page.locator('#fx-msheet #fx-edit').waitFor({state:'attached'});
    await menu.click();
    await edit.focus();
    await page.evaluate(() => {
      const header=document.querySelector('header.fx-top');
      const plan=document.createElement('button'); plan.id='fx-plan'; plan.textContent='Late Plan';
      window.__latePlan=plan; header.append(plan);
    });
    await page.clock.runFor(140);
    assert.equal(await page.locator('#fx-msheet .fx-mgrid > :first-child').getAttribute('id'),'fx-plan');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'fx-edit','inserting Plan does not move the focused control');
    await page.setViewportSize({width:1365,height:900});
    await page.clock.runFor(100);
    assert.equal(await menu.isVisible(),false);
    assert.equal(await page.evaluate(() => Object.values(window.__restoredControls).every(({node,parent})=>node.parentElement===parent) &&
      window.__latePlan.parentElement===document.querySelector('header.fx-top') &&
      document.querySelector('#fx-msheet .fx-mgrid').childElementCount===0),true);
    assert.deepEqual(errors,[]);
  } finally { await ctx.close(); }
});

for (const width of [1365, 390]) {
  test(`Terminal AI heatmap bubbles support Space and the existing activation at ${width}px`, async () => {
    const phone = width === 390, hash = '#heatmaps/aimap';
    const {ctx, page, errors} = await boot({width, height: 900, phone, hash});
    try {
      const bubbles = page.locator('#fx-page .hm-bubble');
      const nvda = bubbles.filter({has: page.locator('title', {hasText: 'NVDA'})});
      await nvda.waitFor();
      await nvda.focus();
      assert.equal(await nvda.evaluate(node => node === document.activeElement), true);
      await page.keyboard.press('Space');
      assert.equal(new URL(page.url()).searchParams.get('sym'), 'NVDA');
      await page.goto(ORIGIN + '/terminal.html' + hash);
      await page.clock.runFor(2000);
      const msft = bubbles.filter({has: page.locator('title', {hasText: 'MSFT'})});
      await msft.waitFor();
      if (phone) await msft.tap();
      else await msft.press('Enter');
      assert.equal(new URL(page.url()).searchParams.get('sym'), 'MSFT');
      assert.deepEqual(errors, []);
    } finally { await ctx.close(); }
  });
}
