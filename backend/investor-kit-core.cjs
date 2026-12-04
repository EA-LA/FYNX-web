'use strict';
/* Investor kit: pure functions behind four research actions, testable without the network.
 *
 * MACRO   US inflation, unemployment and the Fed funds rate from FRED's public CSV download (no API key):
 *         monthly series, year-over-year inflation, and what moved in the latest release.
 * RISKS   What is new in a company's risk factors: Item 1A of the latest 10-K compared with the year before.
 *         Paragraphs are matched by word-shingle overlap; new, removed and rewritten ones are counted and labelled
 *         with FYNX's own topic list. Only counts and topic labels are returned, never the company's text.
 * RIVALS  Every US-listed company that files under the same SEC industry code (SIC), sized by market cap
 *         (shares outstanding from XBRL frames × latest price) or by revenue when no price is available, and the
 *         closest rivals to one company by size.
 * QUARTERS Quarterly revenue from XBRL company facts; a fourth quarter is derived as full year minus nine months. */

const DAY = 86400000;
const finite = v => typeof v === 'number' && Number.isFinite(v);
const isoDay = s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;

/* ------------------------------------------------ MACRO (FRED) ------------------------------------------------ */
const FRED_SERIES = [
  {id: 'CPIAUCSL', name: 'Consumer prices (CPI)', kind: 'index', unit: '% y/y', yoy: true},
  {id: 'CPILFESL', name: 'Core CPI (ex food & energy)', kind: 'index', unit: '% y/y', yoy: true},
  {id: 'UNRATE', name: 'Unemployment rate', kind: 'rate', unit: '%'},
  {id: 'FEDFUNDS', name: 'Fed funds rate (effective)', kind: 'rate', unit: '%'}
];
function parseFredCsv(csv, id) {
  const lines = String(csv || '').trim().split(/\r?\n/);
  if (lines.length < 2) throw Error('FRED returned no rows for ' + id + '.');
  const head = lines[0].split(',').map(s => s.trim().replace(/^"|"$/g, ''));
  const di = head.findIndex(h => /^(observation_date|date)$/i.test(h)), vi = head.findIndex(h => h.toUpperCase() === id);
  if (di < 0 || vi < 0) throw Error('FRED returned an unexpected layout for ' + id + '.');
  const rows = [];
  for (const line of lines.slice(1)) {
    const c = line.split(','), date = isoDay(c[di]), v = Number(c[vi]);
    if (date && c[vi] !== '.' && c[vi] !== '' && finite(v)) rows.push({date, value: v});
  }
  rows.sort((a, b) => a.date.localeCompare(b.date));
  for (let i = 1; i < rows.length; i++) if (rows[i].date === rows[i - 1].date) throw Error('FRED returned duplicate dates for ' + id + '.');
  return rows;
}
// Year-over-year % change of a monthly index: each month against the same month a year earlier.
function yoy(rows) {
  const by = new Map(rows.map(r => [r.date.slice(0, 7), r.value])), out = [];
  for (const r of rows) {
    const [y, m] = r.date.split('-'), prev = by.get(`${+y - 1}-${m}`);
    if (finite(prev) && prev > 0) out.push({date: r.date, value: Math.round((r.value / prev - 1) * 10000) / 100});
  }
  return out;
}
function macroSeries(def, raw, since) {
  const rows = (def.yoy ? yoy(raw) : raw).filter(r => r.date >= since);
  const last = rows.at(-1), prev = rows.at(-2);
  return {id: def.id, name: def.name, unit: def.unit, rows,
    latest: last || null, previous: prev || null, change: last && prev ? Math.round((last.value - prev.value) * 100) / 100 : null,
    sourceURL: `https://fred.stlouisfed.org/series/${def.id}`};
}
// Plain-words reading of the latest release, built only from the numbers.
function macroStory(series) {
  const by = Object.fromEntries(series.map(s => [s.id, s])), out = [];
  const dir = (c, up, down) => !finite(c) ? 'was unchanged' : c > 0.005 ? up : c < -0.005 ? down : 'was unchanged';
  const mon = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'});
  for (const id of ['CPIAUCSL', 'CPILFESL', 'UNRATE', 'FEDFUNDS']) {
    const s = by[id]; if (!s?.latest) continue;
    const c = s.change, v = s.latest.value.toFixed(id === 'FEDFUNDS' ? 2 : 1);
    out.push(`${s.name}: ${v}${s.unit.startsWith('%') ? '%' : ''} in ${mon(s.latest.date)}, ${dir(c, `up ${Math.abs(c).toFixed(2)} pt`, `down ${Math.abs(c).toFixed(2)} pt`)} from the month before.`);
  }
  const cpi = by.CPIAUCSL?.latest?.value, ff = by.FEDFUNDS?.latest?.value;
  if (finite(cpi) && finite(ff)) out.push(`Real policy rate (Fed funds minus CPI inflation): ${(ff - cpi).toFixed(2)}%, ${ff - cpi > 0 ? 'restrictive: money pays more than prices rise' : 'below inflation: policy is still loose in real terms'}.`);
  const moved = series.filter(s => finite(s.change)).sort((a, b) => Math.abs(b.change) - Math.abs(a.change))[0];
  if (moved && Math.abs(moved.change) > 0.005) out.unshift(`Biggest move in the latest release: ${moved.name} (${moved.change > 0 ? '+' : '−'}${Math.abs(moved.change).toFixed(2)} pt).`);
  return out;
}

/* ------------------------------------------------ RISKS (10-K Item 1A) ------------------------------------------------ */
const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', ndash: '–', hellip: '…', bull: '•'};
// HTML to text that keeps block boundaries as line breaks, so paragraphs survive.
function htmlToLines(html, limit = 3000000) {
  return String(html || '').slice(0, limit * 4)
    .replace(/<(script|style|ix:header)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d|table)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Math.min(+n, 0xffff))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(Math.min(parseInt(h, 16), 0xffff)))
    .replace(/&([a-z]+);/gi, (m, e) => ENT[e.toLowerCase()] ?? ' ')
    .replace(/[ \t  -​]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim().slice(0, limit);
}
// Item 1A runs from its heading to Item 1B / Item 1C / Item 2. The table of contents names it too, so keep the longest span.
function riskSection(text) {
  const t = String(text || ''), starts = [], re = /item\s*1a\.?\s*[\-–—:.]?\s*risk\s+factors/gi;
  let m; while ((m = re.exec(t))) starts.push(m.index + m[0].length);
  let best = '';
  for (const s of starts) {
    const rest = t.slice(s), end = rest.search(/\n\s*item\s*(?:1b|1c|2)\.?\s*[\-–—:.]?\s*(?:unresolved|cybersecurity|properties)/i);
    const span = end < 0 ? rest.slice(0, 400000) : rest.slice(0, end);
    if (span.length > best.length) best = span;
  }
  return best.length > 2000 ? best : '';
}
const words = s => String(s).toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || [];
function riskParagraphs(section) {
  return String(section || '').split('\n').map(s => s.trim()).filter(s => words(s).length >= 12 && !/^table of contents$/i.test(s) && !/^\d+$/.test(s));
}
const shingles = s => { const w = words(s), out = new Set(); for (let i = 0; i + 2 < w.length; i++) out.add(w[i] + ' ' + w[i + 1] + ' ' + w[i + 2]); return out; };
function overlap(a, b) { if (!a.size || !b.size) return 0; let n = 0; const [s, l] = a.size < b.size ? [a, b] : [b, a]; for (const x of s) if (l.has(x)) n++; return n / Math.min(a.size, b.size); }

// FYNX's own topic labels; a paragraph can carry several.
const TOPICS = [
  ['ai', 'Artificial intelligence', /\b(artificial intelligence|machine learning|generative ai|\bai\b|large language model)/i],
  ['tariffs', 'Tariffs & trade policy', /\b(tariff|trade (?:war|polic|restriction|barrier)|duties|customs)/i],
  ['export', 'Export controls & sanctions', /\b(export control|export restriction|entity list|sanction)/i],
  ['china', 'China & Taiwan', /\b(china|chinese|prc|taiwan|hong kong)\b/i],
  ['geopolitics', 'War & geopolitics', /\b(war|conflict|geopolitic|ukraine|russia|israel|middle east|terroris)/i],
  ['cyber', 'Cybersecurity & data breaches', /\b(cyber|breach|ransomware|hack|malware|unauthorized access)/i],
  ['privacy', 'Privacy & data protection', /\b(privacy|personal data|gdpr|data protection|personal information)/i],
  ['regulation', 'Regulation & government', /\b(regulat|legislation|government (?:action|investigation)|antitrust|competition law|digital markets act)/i],
  ['litigation', 'Litigation & legal', /\b(litigation|lawsuit|legal proceeding|class action|settlement|patent infringement)/i],
  ['tax', 'Taxes', /\b(tax(?:es|ation)?|pillar two|minimum tax)\b/i],
  ['supply', 'Supply chain & manufacturing', /\b(supply chain|supplier|manufactur|component shortage|single source|logistics)/i],
  ['demand', 'Demand & competition', /\b(competition|competitor|competitive|demand for our|market share|pricing pressure)/i],
  ['macro', 'Economy, rates & inflation', /\b(inflation|interest rate|recession|economic (?:downturn|condition)|consumer spending)/i],
  ['fx', 'Currency', /\b(foreign currency|exchange rate|currency fluctuat|strengthening of the u\.?s\.? dollar)/i],
  ['debt', 'Debt, liquidity & capital', /\b(indebtedness|credit facilit|liquidity|refinanc|covenant|credit rating)/i],
  ['people', 'People & key personnel', /\b(key personnel|executive officer|attract and retain|talent|labor|workforce|union)/i],
  ['climate', 'Climate & environment', /\b(climate|environmental|emission|sustainability|weather|natural disaster)/i],
  ['ip', 'Intellectual property', /\b(intellectual property|patent|trademark|trade secret|license)/i],
  ['customers', 'Customer concentration', /\b(significant customer|customer concentration|small number of customers|largest customer)/i],
  ['stock', 'Share price & shareholders', /\b(stock price|price of our (?:common )?stock|volatil[a-z]* (?:in|of) (?:the )?(?:market )?price|dividend|share repurchase)/i],
  ['health', 'Health crises & pandemics', /\b(pandemic|covid|epidemic|public health)/i],
  ['product', 'Products, quality & recalls', /\b(product defect|recall|quality issue|warranty|product liability)/i]
];
const topicsOf = text => TOPICS.filter(([, , re]) => re.test(text)).map(([id]) => id);
// Compare two risk sections. Thresholds: ≥0.8 shingle overlap is unchanged, 0.35–0.8 rewritten, below is new/removed.
function diffRisks(oldSection, newSection) {
  const A = riskParagraphs(oldSection), B = riskParagraphs(newSection);
  const SA = A.map(shingles), SB = B.map(shingles);
  const best = (s, list) => list.reduce((m, x) => Math.max(m, overlap(s, x)), 0);
  const added = [], rewritten = [], removed = [];
  let unchanged = 0;
  B.forEach((p, i) => { const o = best(SB[i], SA); if (o >= 0.8) unchanged++; else if (o >= 0.35) rewritten.push({i, words: words(p).length, overlap: o, topics: topicsOf(p)}); else added.push({i, words: words(p).length, topics: topicsOf(p)}); });
  A.forEach((p, i) => { if (best(SA[i], SB) < 0.35) removed.push({i, words: words(p).length, topics: topicsOf(p)}); });
  const tally = list => { const t = {}; for (const x of list) for (const k of x.topics) t[k] = (t[k] || 0) + 1; return t; };
  const wc = list => list.reduce((s, p) => s + words(p).length, 0);
  return {
    paragraphs: {previous: A.length, latest: B.length}, words: {previous: wc(A), latest: wc(B)},
    unchanged, added: added.length, rewritten: rewritten.length, removed: removed.length,
    addedTopics: tally(added), rewrittenTopics: tally(rewritten), removedTopics: tally(removed),
    topicsNow: tally(B.map(p => ({topics: topicsOf(p)}))), topicsBefore: tally(A.map(p => ({topics: topicsOf(p)}))),
    addedItems: added.map(({words: w, topics}) => ({words: w, topics})), removedItems: removed.map(({words: w, topics}) => ({words: w, topics}))
  };
}
const TOPIC_NAMES = Object.fromEntries(TOPICS.map(([id, name]) => [id, name]));
// The two latest annual reports (10-K, or 20-F for foreign filers) with their main document.
function annualReports(sub, n = 2) {
  const r = sub?.filings?.recent; if (!r || !Array.isArray(r.form)) return [];
  const out = [];
  for (let i = 0; i < r.form.length && out.length < n; i++) {
    if (!/^(10-K|10-K405|20-F)$/.test(r.form[i])) continue;
    const accession = String(r.accessionNumber?.[i] || ''), doc = String(r.primaryDocument?.[i] || ''), filed = isoDay(r.filingDate?.[i]);
    if (!/^\d{10}-\d{2}-\d{6}$/.test(accession) || !/^[\w.\-]+\.html?$/i.test(doc) || !filed) continue;
    out.push({form: r.form[i], accession, doc, filed, period: isoDay(r.reportDate?.[i])});
  }
  return out;
}

/* ------------------------------------------------ RIVALS (SIC industry) ------------------------------------------------ */
// EDGAR's company list for one SIC code (HTML table): CIK and name per row.
function parseSicList(html) {
  const out = [], seen = new Set(), re = /CIK=(\d{1,10})[^>]*>\s*\d{1,10}\s*<\/a>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>/gi;
  let m; while ((m = re.exec(String(html || '')))) {
    const cik = Number(m[1]); if (seen.has(cik)) continue; seen.add(cik);
    const name = m[2].replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (cik > 0 && name) out.push({cik, name});
  }
  return out;
}
const US_EXCHANGES = new Set(['NYSE', 'Nasdaq', 'NYSE American', 'NYSE Arca', 'CBOE', 'BATS']);
// company_tickers_exchange.json: {fields:[cik,name,ticker,exchange], data:[...]} → CIK → first listed ticker.
function tickerIndex(payload) {
  const f = payload?.fields || [], ci = f.indexOf('cik'), ti = f.indexOf('ticker'), ei = f.indexOf('exchange'), ni = f.indexOf('name'), out = new Map();
  if (ci < 0 || ti < 0) throw Error('SEC ticker list has an unexpected layout.');
  for (const row of payload.data || []) {
    const cik = Number(row[ci]), t = String(row[ti] || '').toUpperCase(), ex = String(row[ei] || '');
    if (!cik || !/^[A-Z][A-Z.\-]{0,9}$/.test(t) || !US_EXCHANGES.has(ex)) continue;
    const old = out.get(cik);
    // Prefer the plain common ticker over preferred/warrant lines (shortest symbol without a dash suffix).
    if (!old || (t.length < old.symbol.length && !t.includes('-'))) out.set(cik, {symbol: t, exchange: ex, name: String(row[ni] || '')});
  }
  return out;
}
// XBRL frames: one value per company for one concept and period. Newest frame value per CIK.
function frameIndex(payload) {
  const out = new Map();
  for (const r of payload?.data || []) { const cik = Number(r.cik); if (cik && finite(r.val) && r.val > 0 && (!out.has(cik) || String(r.end) > String(out.get(cik).end))) out.set(cik, {val: r.val, end: r.end}); }
  return out;
}
// Most recent quarter whose instant frame SEC has had time to fill (≈ 75 days after quarter end).
function recentFrames(nowMs, n = 2) {
  const out = [], d = new Date(nowMs - 75 * DAY);
  let y = d.getUTCFullYear(), q = Math.floor(d.getUTCMonth() / 3) + 1;
  for (let i = 0; i < n; i++) { out.push(`CY${y}Q${q}I`); if (--q === 0) { q = 4; y--; } }
  return out;
}
const SIZES = [['mega', 'Mega cap · over $200B', 200e9], ['large', 'Large cap · $10B–$200B', 10e9], ['mid', 'Mid cap · $2B–$10B', 2e9], ['small', 'Small cap · $300M–$2B', 300e6], ['micro', 'Micro cap · under $300M', 0]];
const sizeOf = cap => finite(cap) && cap > 0 ? SIZES.find(([, , min]) => cap >= min)[0] : 'unknown';
// Closest by size: distance in log market cap (log revenue when either cap is missing).
function closestRivals(target, list, n = 10) {
  const dist = c => {
    if (finite(target.cap) && finite(c.cap)) return Math.abs(Math.log(c.cap / target.cap));
    if (finite(target.revenue) && finite(c.revenue)) return Math.abs(Math.log(c.revenue / target.revenue)) + 0.25;
    return Infinity;
  };
  return list.filter(c => c.cik !== target.cik).map(c => ({...c, distance: dist(c)})).filter(c => finite(c.distance)).sort((a, b) => a.distance - b.distance).slice(0, n);
}
// Yahoo spark payload → symbol → last close.
function sparkCloses(payload) {
  const out = {};
  for (const r of payload?.spark?.result || []) { const c = r?.response?.[0]?.indicators?.quote?.[0]?.close || [], last = [...c].reverse().find(v => finite(v) && v > 0); if (r.symbol && finite(last)) out[r.symbol] = last; }
  return out;
}

/* ------------------------------------------------ QUARTERS ------------------------------------------------ */
const REV_TAGS = ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueNet', 'RevenuesNetOfInterestExpense'];
function quarterlyRevenue(facts) {
  const g = facts?.facts?.['us-gaap'] || {}, q = new Map(), fy = new Map(), nine = new Map();
  for (const tag of REV_TAGS) {
    for (const f of g[tag]?.units?.USD || []) {
      const s = isoDay(f.start), e = isoDay(f.end); if (!s || !e || !finite(f.val)) continue;
      const days = (Date.parse(e) - Date.parse(s)) / DAY, slot = days >= 80 && days <= 100 ? q : days >= 355 && days <= 375 ? fy : days >= 263 && days <= 284 ? nine : null;
      if (!slot) continue;
      const old = slot.get(e);
      // Earlier tags in REV_TAGS win; within a tag the latest filing (restatement) wins.
      if (!old || (old.tag === tag && String(f.filed) > String(old.filed))) slot.set(e, {end: e, start: s, value: f.val, filed: f.filed, tag});
    }
  }
  for (const [e, y] of fy) {
    if (q.has(e)) continue;
    const n9 = [...nine.values()].find(x => x.start === y.start && Date.parse(e) - Date.parse(x.end) > 80 * DAY && Date.parse(e) - Date.parse(x.end) < 100 * DAY);
    if (n9 && y.value - n9.value > 0) q.set(e, {end: e, start: n9.end, value: y.value - n9.value, filed: y.filed, tag: y.tag, derived: true});
  }
  return [...q.values()].sort((a, b) => a.end.localeCompare(b.end)).map(({end, value, derived}) => ({end, value, ...(derived ? {derived: true} : {})}));
}

module.exports = {FRED_SERIES, parseFredCsv, yoy, macroSeries, macroStory, htmlToLines, riskSection, riskParagraphs, diffRisks, topicsOf, TOPIC_NAMES, annualReports,
  parseSicList, tickerIndex, frameIndex, recentFrames, SIZES, sizeOf, closestRivals, sparkCloses, quarterlyRevenue};
