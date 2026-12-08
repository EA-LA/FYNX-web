/* FYNX investor kit: pure calculations, no DOM and no network. Shared by the terminal pages and the Node tests.
 *
 * Broker CSV import   Reads holdings snapshots and activity histories from common broker exports (Fidelity, Schwab,
 *                     Robinhood, Interactive Brokers, Vanguard, E*TRADE and generic files) by matching column names.
 * Wealthfolio export  Activities as the CSV Wealthfolio imports: date, symbol, quantity, activityType, unitPrice,
 *                     currency, fee, amount. Cash lines use Wealthfolio's $CASH-<currency> symbol.
 * Real return         Time-weighted return on split- and dividend-adjusted closes (dividends counted as reinvested),
 *                     with buys and sells treated as flows, so the result compares fairly with the S&P 500 (SPY).
 * Morning brief       Headlines on the markets you hold: deduplicated, opinion pieces removed, ranked by recency,
 *                     how many holdings they touch and whether they report an event. */
(function (root, factory) {
  'use strict';
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxInvestorKit = api;
})(typeof window === 'undefined' ? globalThis : window, function () {
  'use strict';
  const finite = v => typeof v === 'number' && Number.isFinite(v);
  const DAY = 86400000;

  /* ---------------------------------------- CSV ---------------------------------------- */
  const s0 = t => String(t || '');
  function parseCsv(text) {
    const s = String(text || '').replace(/^\uFEFF/, ''), rows = [], semi = !s0(text).includes(',') && s0(text).includes(';');
    let row = [], cell = '', q = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
      if (c === '"') q = true;
      else if (c === ',' || c === '\t' || (semi && c === ';')) { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.map(r => r.map(x => x.trim())).filter(r => r.some(x => x !== ''));
  }
  const csvCell = v => { const t = v === null || v === undefined ? '' : String(v); return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
  const toCsv = (head, rows) => [head.join(','), ...rows.map(r => head.map(h => csvCell(r[h])).join(','))].join('\n') + '\n';

  // Money and quantity cells: "$1,234.56", "(12.30)", "-1.5", "12.3%", "--".
  function num(v) {
    if (finite(v)) return v;
    let s = String(v ?? '').trim(); if (!s || /^(?:--?|n\/?a|null)$/i.test(s)) return null;
    const neg = /^\(.*\)$/.test(s) || /^-/.test(s.replace(/^[$€£]/, ''));
    s = s.replace(/[()$€£,\s%+]/g, '').replace(/^-/, '');
    const x = Number(s); return finite(x) ? (neg ? -x : x) : null;
  }
  // Dates: 2026-01-05, 01/05/2026, 1/5/26, 20260105, "01/05/2026 as of 01/02/2026" (first date), "2026-01-05, 10:31:00".
  function day(v) {
    const s = String(v ?? '').trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return valid(+m[1], +m[2], +m[3]);
    m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/); if (m) return valid(m[3].length === 2 ? 2000 + +m[3] : +m[3], +m[1], +m[2]);
    m = s.match(/^(\d{4})(\d{2})(\d{2})\b/); if (m) return valid(+m[1], +m[2], +m[3]);
    m = s.match(/^([A-Za-z]{3})[a-z]* (\d{1,2}),? (\d{4})/); if (m) { const mo = 'janfebmaraprmayjunjulaugsepoctnovdec'.indexOf(m[1].toLowerCase()) / 3 + 1; if (mo > 0) return valid(+m[3], mo, +m[2]); }
    return null;
  }
  function valid(y, m, d) { const t = Date.UTC(y, m - 1, d), x = new Date(t); return x.getUTCFullYear() === y && x.getUTCMonth() === m - 1 && x.getUTCDate() === d ? x.toISOString().slice(0, 10) : null; }

  /* ---------------------------------------- broker import ---------------------------------------- */
  const COLS = {
    symbol: [/^(symbol|ticker|instrument|security symbol|symbol\/cusip|stock symbol|ticker symbol)$/],
    quantity: [/^(quantity|qty|shares|units|share quantity|shares\/unit|position)$/],
    date: [/^(date|trade date|activity date|run date|transaction date|process date|settlement date|date\/time|tradedate)$/],
    action: [/^(action|activity type|activity|type|trans code|transaction type|transaction|code)$/],
    description: [/^(description|security description|name|security name|investment name)$/],
    price: [/^(price|unit price|price \(\$\)|trade price|t\. ?price|share price|execution price|price per share)$/],
    amount: [/^(amount|amount \(\$\)|net amount|proceeds|total amount|principal amount|value|transaction amount)$/],
    fee: [/^(fees?|fees & comm|comm\/fee|fees \(\$\)|regulatory fee)$/],
    commission: [/^(commission|commissions|commission \(\$\)|ibcommission)$/],
    currency: [/^(currency|ccy|currencyprimary)$/],
    cost: [/^(cost basis|cost basis total|total cost|total cost basis|cost basis \(\$\)|costbasis)$/],
    avgCost: [/^(average cost|avg cost|average cost basis|cost\/share|avg price|average price|cost per share)$/],
    lastPrice: [/^(last price|last|current price|market price|close price)$/]
  };
  const norm = h => String(h || '').toLowerCase().replace(/\s+/g, ' ').replace(/[*:]/g, '').trim();
  function mapColumns(header) {
    const out = {}, h = header.map(norm);
    for (const [k, res] of Object.entries(COLS)) { const i = h.findIndex(x => res.some(re => re.test(x))); if (i >= 0) out[k] = i; }
    return out;
  }
  // Brokers put titles and account lines above the table: the header is the first row that names a symbol column
  // plus a quantity, date or amount column.
  function findHeader(rows) {
    for (let i = 0; i < Math.min(rows.length, 40); i++) { const c = mapColumns(rows[i]); if ('symbol' in c && ('quantity' in c || 'date' in c || 'amount' in c)) return {i, c}; }
    return null;
  }
  const TYPES = [
    ['DIVIDEND', /\b(cdiv|div|dividend|qualified dividend|cash dividend|dividend received|pr yr div|cap gain|capital gain|distribution)\b/i],
    ['BUY', /\b(buy|bought|you bought|purchase|reinvest(?:ment|ed)?(?! dividend)|reinvest shares|buy to open|buy to cover)\b/i],
    ['SELL', /\b(sell|sold|you sold|sell to close|sell short|redemption)\b/i],
    ['INTEREST', /\b(int|interest|credit interest|bank interest)\b/i],
    ['FEE', /\b(fee|adr fee|service fee|margin interest|foreign tax paid|commission)\b/i],
    ['TAX', /\b(tax withheld|withholding|nra tax|foreign tax)\b/i],
    ['SPLIT', /\b(split|spr|stock split)\b/i],
    ['DEPOSIT', /\b(deposit|ach deposit|electronic funds transfer received|moneylink transfer|contribution|wire (?:in|received)|transfer in|journaled)\b/i],
    ['WITHDRAWAL', /\b(withdrawal|ach withdrawal|disbursement|wire (?:out|sent)|transfer out)\b/i]
  ];
  function activityType(action, description, qty, amount) {
    const s = `${action || ''} ${description || ''}`;
    // Robinhood "ACH" carries no direction: the sign of the amount says which way the money went.
    if (/^\s*ach\b/i.test(action || '')) return amount < 0 ? 'WITHDRAWAL' : 'DEPOSIT';
    // Schwab "Reinvest Dividend" is the cash dividend; "Reinvest Shares" is the purchase.
    if (/reinvest dividend/i.test(s)) return 'DIVIDEND';
    if (/foreign tax|tax withheld|withholding/i.test(s)) return 'TAX';
    for (const [t, re] of TYPES) if (re.test(action || '')) return t;
    for (const [t, re] of TYPES) if (re.test(description || '')) return t;
    if (finite(qty) && qty !== 0 && finite(amount)) return amount < 0 ? 'BUY' : 'SELL';
    return null;
  }
  const cleanSymbol = s => { const t = String(s || '').trim().toUpperCase().replace(/\s+/g, '').replace(/\*+$/, ''); return /^[A-Z0-9][A-Z0-9.\-]{0,11}$/.test(t) && !/^(CASH|PENDING|TOTAL|ACCOUNTTOTAL|SPAXX|FDRXX|FCASH|CORE|MONEYMARKET)$/.test(t) ? t.replace(/\.(?=[A-Z]$)/, '-') : null; };
  /** Read a broker export. Returns {kind:'activities'|'holdings', activities, holdings, skipped, columns, currency}. */
  function importBroker(text, {currency = 'USD'} = {}) {
    const rows = parseCsv(text), head = findHeader(rows);
    if (!head) throw new Error('No table with a Symbol column and a Quantity, Date or Amount column was found. Export positions or activity as CSV from your broker and try again.');
    const {i: hi, c} = head, body = rows.slice(hi + 1), at = (r, k) => k in c ? r[c[k]] : undefined;
    const isActivity = 'date' in c && ('action' in c || 'amount' in c || 'price' in c);
    const out = {kind: isActivity ? 'activities' : 'holdings', activities: [], holdings: [], skipped: [], columns: Object.keys(c), currency};
    for (const [n, r] of body.entries()) {
      if (r.length < 2 || /^(total|account total|subtotal)/i.test(r[0] || '')) continue;
      const sym = cleanSymbol(at(r, 'symbol')), qty = num(at(r, 'quantity')), ccy = /^[A-Z]{3}$/.test(String(at(r, 'currency') || '').toUpperCase()) ? String(at(r, 'currency')).toUpperCase() : currency;
      if (isActivity) {
        const date = day(at(r, 'date')), amount = num(at(r, 'amount')), price = num(at(r, 'price')), fee = Math.round((Math.abs(num(at(r, 'fee')) || 0) + Math.abs(num(at(r, 'commission')) || 0)) * 1e4) / 1e4;
        const type = activityType(at(r, 'action'), at(r, 'description'), qty, amount);
        if (!date || !type) { out.skipped.push({line: hi + n + 2, reason: !date ? 'no date' : 'unknown action', text: String(at(r, 'action') || at(r, 'description') || '').slice(0, 40)}); continue; }
        const trade = type === 'BUY' || type === 'SELL';
        if ((trade || type === 'DIVIDEND' || type === 'SPLIT') && !sym) { out.skipped.push({line: hi + n + 2, reason: 'no symbol', text: String(at(r, 'description') || '').slice(0, 40)}); continue; }
        const q = finite(qty) ? Math.abs(qty) : null;
        if (trade && !(q > 0)) { out.skipped.push({line: hi + n + 2, reason: 'no quantity', text: sym}); continue; }
        const unit = finite(price) && price > 0 ? Math.abs(price) : trade && finite(amount) && q ? Math.abs(amount) / q : null;
        out.activities.push({date, symbol: trade || type === 'DIVIDEND' || type === 'SPLIT' ? sym : null, type, quantity: trade || type === 'SPLIT' ? q : null, unitPrice: unit, amount: finite(amount) ? Math.abs(amount) : trade && unit && q ? unit * q : null, fee, currency: ccy});
      } else {
        if (!sym || !finite(qty) || qty === 0) { if (sym || finite(qty)) out.skipped.push({line: hi + n + 2, reason: !sym ? 'no symbol' : 'no quantity', text: String(at(r, 'symbol') || '').slice(0, 40)}); continue; }
        const cost = num(at(r, 'cost')), avg = num(at(r, 'avgCost'));
        out.holdings.push({symbol: sym, quantity: qty, costBasis: finite(cost) ? Math.abs(cost) : finite(avg) ? Math.abs(avg * qty) : null, currency: ccy});
      }
    }
    out.activities.sort((a, b) => a.date.localeCompare(b.date));
    if (out.kind === 'activities') out.holdings = holdingsFrom(out.activities);
    else { const m = new Map(); for (const h of out.holdings) { const o = m.get(h.symbol); m.set(h.symbol, o ? {...o, quantity: o.quantity + h.quantity, costBasis: finite(o.costBasis) && finite(h.costBasis) ? o.costBasis + h.costBasis : null} : h); } out.holdings = [...m.values()]; }
    if (!out.activities.length && !out.holdings.length) throw new Error('The file was read, but no positions or trades were recognised.');
    return out;
  }
  // Replay buys and sells (average cost) into open positions. Splits multiply the quantity by the given ratio.
  function holdingsFrom(acts, until = '9999-12-31') {
    const m = new Map();
    for (const a of acts) {
      if (a.date > until || !a.symbol) continue;
      const p = m.get(a.symbol) || {symbol: a.symbol, quantity: 0, costBasis: 0, currency: a.currency};
      if (a.type === 'BUY') { p.quantity += a.quantity; p.costBasis += finite(a.amount) ? a.amount : a.unitPrice * a.quantity + (a.fee || 0); /* broker amounts already include fees */ }
      else if (a.type === 'SELL') { const f = p.quantity > 0 ? Math.min(1, a.quantity / p.quantity) : 0; p.costBasis *= 1 - f; p.quantity -= a.quantity; }
      else if (a.type === 'SPLIT' && finite(a.quantity) && a.quantity > 0) p.quantity *= a.quantity;
      m.set(a.symbol, p);
    }
    return [...m.values()].filter(p => Math.abs(p.quantity) > 1e-9).map(p => ({...p, quantity: Math.round(p.quantity * 1e6) / 1e6, costBasis: Math.round(p.costBasis * 100) / 100}));
  }
  /** Wealthfolio activity import CSV. Holdings snapshots become one BUY per position at average cost on `asOf`. */
  function wealthfolioCsv(imp, {asOf} = {}) {
    const head = ['date', 'symbol', 'quantity', 'activityType', 'unitPrice', 'currency', 'fee', 'amount'];
    const cash = c => '$CASH-' + (c || 'USD');
    const rows = imp.kind === 'activities'
      ? imp.activities.map(a => ({date: a.date, symbol: a.symbol || cash(a.currency), quantity: a.quantity ?? '', activityType: a.type, unitPrice: a.unitPrice ?? '', currency: a.currency, fee: a.fee || 0, amount: a.amount ?? ''}))
      : imp.holdings.map(h => ({date: asOf, symbol: h.symbol, quantity: h.quantity, activityType: 'BUY', unitPrice: finite(h.costBasis) ? Math.round(h.costBasis / h.quantity * 1e4) / 1e4 : '', currency: h.currency, fee: 0, amount: finite(h.costBasis) ? h.costBasis : ''}));
    return toCsv(head, rows);
  }
  function dividendsBy(acts, year) {
    const by = {}; let total = 0;
    for (const a of acts) if (a.type === 'DIVIDEND' && a.date.startsWith(String(year)) && finite(a.amount)) { by[a.symbol] = (by[a.symbol] || 0) + a.amount; total += a.amount; }
    return {total: Math.round(total * 100) / 100, by};
  }

  /* ---------------------------------------- real return ---------------------------------------- */
  /** closes: {dates:[...], series:{SYM:[adjClose|null...]}} (FYNX market proxy op=closes). from: first day of the window.
   *  quantities: either a constant map or acts (activities replayed day by day). Returns time-weighted portfolio and SPY return. */
  function realReturn(closes, {from, holdings, activities, bench = 'SPY'}) {
    const dates = closes?.dates || [], S = closes?.series || {};
    const i0 = dates.findIndex(d => d >= from) - 1; // the last close before the window is the base
    if (i0 < 0) throw new Error('Not enough price history before ' + from + '.');
    const px = (s, i) => { const v = S[s]?.[i]; return finite(v) && v > 0 ? v : null; };
    const syms = [...new Set([...(holdings || []).map(h => h.symbol), ...(activities || []).filter(a => a.symbol && (a.type === 'BUY' || a.type === 'SELL')).map(a => a.symbol)])];
    const missing = syms.filter(s => !S[s] || !px(s, dates.length - 1));
    const usable = new Set(syms.filter(s => !missing.includes(s)));
    // quantities held at each close
    const qty = new Map();
    if (activities?.length) for (const h of holdingsFrom(activities, dates[i0])) if (usable.has(h.symbol)) qty.set(h.symbol, h.quantity);
    if (!activities?.length) for (const h of holdings || []) if (usable.has(h.symbol)) qty.set(h.symbol, (qty.get(h.symbol) || 0) + h.quantity);
    const last = new Map(); const price = (s, i) => { const p = px(s, i); if (p) last.set(s, p); return p ?? last.get(s) ?? null; };
    for (let k = 0; k <= i0; k++) for (const s of usable) price(s, k);
    const value = i => { let v = 0; for (const [s, q] of qty) { const p = price(s, i); if (p) v += q * p; } return v; };
    let V = value(i0), growth = 1, bg = 1, flows = 0;
    const startValue = V, curve = [{date: dates[i0], port: 0, bench: 0}];
    const actsBy = new Map(); for (const a of activities || []) if (usable.has(a.symbol) && (a.type === 'BUY' || a.type === 'SELL') && a.date > dates[i0]) { const k = dates.findIndex(d => d >= a.date); if (k > i0) (actsBy.get(k) || actsBy.set(k, []).get(k)).push(a); }
    for (let i = i0 + 1; i < dates.length; i++) {
      const before = value(i); // today's prices, yesterday's quantities
      if (V > 0) growth *= before / V;
      let f = 0;
      for (const a of actsBy.get(i) || []) { const q = a.type === 'BUY' ? a.quantity : -a.quantity, p = price(a.symbol, i); qty.set(a.symbol, (qty.get(a.symbol) || 0) + q); if (p) f += q * p; }
      flows += f; V = before + f;
      const b0 = px(bench, i - 1), b1 = px(bench, i); if (b0 && b1) bg *= b1 / b0;
      curve.push({date: dates[i], port: growth - 1, bench: bg - 1});
    }
    // per-holding contribution for constant snapshots
    const contrib = !activities?.length && startValue > 0 ? [...qty].map(([s, q]) => { const p0 = price(s, i0), p1 = px(s, dates.length - 1); return {symbol: s, weight: q * (S[s]?.[i0] ?? p0) / startValue, ret: p0 && p1 ? p1 / (S[s]?.[i0] ?? p0) - 1 : null}; }).sort((a, b) => b.weight - a.weight) : [];
    return {from: dates[i0 + 1] || from, to: dates.at(-1), base: dates[i0], ret: growth - 1, bench: bg - 1, excess: growth - bg, startValue, endValue: V, netFlows: flows, missing, curve, contrib};
  }

  /* ---------------------------------------- morning brief ---------------------------------------- */
  const OPINION_SOURCES = /\b(motley fool|the motley fool|fool\.com|investorplace|24\/7 wall st|seeking alpha|gurufocus|zacks|tipranks|simply wall st|insidermonkey|insider monkey|stocknews|benzinga (?:pro )?insights|kiplinger|validea|marketbeat)\b/i;
  const OPINION_TITLE = /(\?\s*$|\b(should you|is it time|time to buy|buy now|buy the dip|i(?:'m| am)? (?:buying|selling|think)|my (?:top|favorite|favourite)|here'?s why|here is why|reasons? to (?:buy|sell|own|avoid)|best (?:stocks?|etfs?|dividend)|top \d+ (?:stocks?|picks)|could (?:soar|double|triple|make you)|millionaire|forever|no-brainer|prediction|better buy|which is the better|smartest|wall street (?:thinks|loves)|is .{1,40} a (?:buy|sell)|undervalued|overvalued|bull case|bear case|opinion|commentary|column|editorial|our take|what i'?d do|cheap stock|growth stock to)\b)/i;
  const EVENT = /\b(reports?|reported|results|earnings|revenue|guidance|forecast|announces?|announced|acquir|merger|deal|sec|files?|filing|lawsuit|settle|recall|fda|approv|launch|cuts?|raises?|layoffs?|resign|appoint|ceo|cfo|dividend|buyback|repurchase|downgrad|upgrad|price target|probe|investigat|fine[ds]?|tariff|ban|contract|order|outage|strike|bankrupt|delist|split|ipo|offering)\b/i;
  const isOpinion = n => OPINION_SOURCES.test(n.publisher || '') || OPINION_TITLE.test(n.title || '');
  /** items: [{title, url, publisher, publishedAt, symbol}] (several per holding). names: {SYM: 'Company name'}. */
  function morningBrief(items, {names = {}, now = Date.now(), maxAgeH = 72, n = 5} = {}) {
    const key = t => String(t || '').toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim().slice(0, 80);
    const by = new Map(); let dropped = 0, stale = 0;
    for (const it of items || []) {
      if (!it?.title || !/^https:\/\//.test(it.url || '')) continue;
      const t = Date.parse(it.publishedAt || ''); if (finite(t) && now - t > maxAgeH * 3600000) { stale++; continue; }
      if (isOpinion(it)) { dropped++; continue; }
      const k = key(it.title), o = by.get(k);
      if (o) { o.symbols.add(it.symbol); continue; }
      by.set(k, {...it, symbols: new Set([it.symbol].filter(Boolean)), t});
    }
    const all = Object.keys(names);
    const rows = [...by.values()].map(r => {
      for (const s of all) { const nm = String(names[s] || '').split(/[ ,.]/)[0]; if (new RegExp(`\\b(${s.replace(/[.\-]/g, '\\$&')}${nm.length > 2 ? '|' + nm.replace(/[^A-Za-z0-9]/g, '') : ''})\\b`, 'i').test(r.title)) r.symbols.add(s); }
      const ageH = finite(r.t) ? (now - r.t) / 3600000 : 48;
      return {...r, symbols: [...r.symbols], score: 10 * r.symbols.size + (EVENT.test(r.title) ? 8 : 0) + Math.max(0, 24 - ageH / 2)};
    }).sort((a, b) => b.score - a.score);
    return {top: rows.slice(0, n).map(({t, score, ...r}) => r), considered: rows.length, droppedOpinion: dropped, stale};
  }

  return {parseCsv, toCsv, num, day, mapColumns, importBroker, holdingsFrom, wealthfolioCsv, dividendsBy, activityType, realReturn, isOpinion, morningBrief, DAY};
});
