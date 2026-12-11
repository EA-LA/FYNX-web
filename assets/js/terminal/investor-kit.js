/* FYNX Terminal plugin: Investor kit. Six pages that turn public data into answers an individual investor asks for.
 *
 * ECON     US inflation, unemployment and the Fed funds rate for ten years from FRED, with what moved in the latest release.
 * RISKS    What is new in a company's 10-K risk factors versus the year before (counts and FYNX topic labels only).
 * RIVALS   Every US-listed company in the same SEC industry, grouped by size, and the 10 closest rivals.
 * PRC      Share price vs the S&P 500 with quarterly revenue bars underneath, zoomable, saved as an HTML file.
 * BRIEF    The five headlines that matter on what you hold, one line each, opinion pieces left out.
 * IMPORT   Turn a broker export into a Wealthfolio import CSV, load it as your terminal portfolio, and see the real
 *          return this year (dividends included) against the S&P 500.
 * Calculations live in investor-kit-core.js (browser + Node tests). Imported files stay in this browser. Not advice. */
(window.FynxTerminalPlugins = window.FynxTerminalPlugins || []).push((T, PG) => {
  'use strict';
  const K = window.FynxInvestorKit, QL = T.QuantLab, QR = T.QuantResearch;
  if (!K || !QL || !QR || !PG) return;
  const {el, btn, store, finite, report} = T;
  const {kpis} = QL;
  const {lineChart, card, chartBox, note, chips, symbolBox} = QR.ui;
  const GREEN = '#3ecf8e', RED = '#ff5a4f', AMBER = '#ffb000', BLUE = '#5b8def', GREY = '#7d8a83', VIOLET = '#b48cff';
  const SYM_RE = /^[A-Z][A-Z.\-]{0,9}$/;
  const pct = (v, d = 1) => finite(v) ? (v * 100).toFixed(d) + '%' : '—';
  const spct = (v, d = 1) => finite(v) ? (v >= 0 ? '+' : '−') + Math.abs(v * 100).toFixed(d) + '%' : '—';
  const money = v => !finite(v) ? '—' : Math.abs(v) >= 1e12 ? '$' + (v / 1e12).toFixed(2) + 'T' : Math.abs(v) >= 1e9 ? '$' + (v / 1e9).toFixed(1) + 'B' : Math.abs(v) >= 1e6 ? '$' + (v / 1e6).toFixed(0) + 'M' : '$' + Math.round(v).toLocaleString();
  const fmtDay = d => d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}) : '—';
  const local = ['localhost', '127.0.0.1'].includes(location.hostname);
  // Same read-only research service as EARNINGS: the Vercel copy ships with every release, the Cloud Function is the fallback.
  const RES = local ? ['/api/research'] : [/(^|\.)vercel\.app$/.test(location.hostname) ? '/fn/research.js' : 'https://fynxfinanceworld.vercel.app/fn/research.js', 'https://us-central1-fynx-c7a28.cloudfunctions.net/webResearchData'];
  async function research(qs, ok, timeout = 60000) {
    let last = null;
    for (const base of RES) { try { const d = await T.getJSON(`${base}?${qs}`, {timeout}); if (ok(d)) return d; } catch (e) { last = e; report('kit-' + qs.split('&')[0], e); } }
    throw new Error(last && /HTTP 400/.test(last.message) ? 'That company could not be read from SEC EDGAR.' : 'The data source is unavailable right now. Try again shortly.');
  }
  const memo = new Map();
  const once = (key, fn) => { if (!memo.has(key)) memo.set(key, fn().catch(e => { memo.delete(key); throw e; })); return memo.get(key); };
  async function cikOf(sym) {
    const co = T.findCompany(await T.loadDirectory(), sym);
    if (!co) throw new Error(`${sym} is not a US-listed company with SEC filings (funds, indexes and most foreign listings are not covered).`);
    return co;
  }
  const state = (k, d) => { try { return {...d, ...(JSON.parse(store.get('kit-' + k) || '{}') || {})}; } catch (_) { return {...d}; } };
  const save = (k, v) => store.set('kit-' + k, JSON.stringify(v));
  const page = (host, code, title, sub) => { PG.setHead(code, title, sub); const w = el('div', 'fx-ql fx-ql-page'); host.append(w); return w; };
  const status = (w, text) => { const p = note(text); p.setAttribute('role', 'status'); w.append(p); return p; };
  const table = (cols, rows) => {
    const wrap = el('div'); wrap.style.cssText = 'overflow:auto;max-height:420px';
    const t = el('table', 'fx-ql-tbl'), hr = el('tr'), thead = el('thead'), tb = el('tbody'); t.style.whiteSpace = 'nowrap';
    cols.forEach(c => { const th = el('th', '', c); th.scope = 'col'; hr.append(th); }); thead.append(hr); t.append(thead, tb);
    for (const r of rows) { const tr = el('tr'); for (const c of r) { const td = el('td'); if (c instanceof Node) td.append(c); else if (c && typeof c === 'object') { td.textContent = c.text; if (c.color) td.style.color = c.color; } else td.textContent = c ?? '—'; tr.append(td); } tb.append(tr); }
    wrap.append(t); return wrap;
  };
  const download = (name, text, type) => { const a = el('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); };
  const marketBtn = sym => btn(sym, 'fx-chip fx-chip-link', () => { PG.closeAll?.(); T.setSymbol({symbol: sym}); }, `Load ${sym} on the desk`);

  /* ------------------------------------------------ ECON ------------------------------------------------ */
  async function renderEcon(host) {
    const w = page(host, 'ECON', 'US economy in one view', 'Inflation, unemployment and the Fed funds rate for ten years from FRED, and what moved in the latest release');
    const st = status(w, 'Loading ten years of FRED data…');
    let d; try { d = await once('macro', () => research('action=macro', x => Array.isArray(x?.series) && x.series.length)); } catch (e) { st.textContent = e.message; return; }
    if (!w.isConnected) return; st.remove();
    const by = Object.fromEntries(d.series.map(s => [s.id, s])), val = (s, dp = 1) => s?.latest ? s.latest.value.toFixed(dp) + '%' : '—';
    const chg = s => finite(s?.change) ? `${s.change >= 0 ? '+' : '−'}${Math.abs(s.change).toFixed(2)} pt vs prior · ${new Date(s.latest.date + 'T12:00:00Z').toLocaleDateString('en-US', {month: 'short', year: 'numeric', timeZone: 'UTC'})}` : '';
    const col = (s, upBad = true) => !finite(s?.change) || Math.abs(s.change) < 0.005 ? null : (s.change > 0) === upBad ? RED : GREEN;
    kpis(w, [['CPI INFLATION', val(by.CPIAUCSL), chg(by.CPIAUCSL), col(by.CPIAUCSL)], ['CORE CPI', val(by.CPILFESL), chg(by.CPILFESL), col(by.CPILFESL)],
      ['UNEMPLOYMENT', val(by.UNRATE), chg(by.UNRATE), col(by.UNRATE)], ['FED FUNDS', val(by.FEDFUNDS, 2), chg(by.FEDFUNDS), null]]);
    const v = el('div', 'fx-ql-verdict'); v.style.borderColor = AMBER; const ul = el('ul'); ul.style.cssText = 'margin:0;padding-left:18px'; for (const s of d.story || []) ul.append(el('li', '', s)); v.append(ul); w.append(v);
    // One time axis for all four monthly series.
    const months = [...new Set(d.series.flatMap(s => s.rows.map(r => r.date)))].sort(), at = s => { const m = new Map(s.rows.map(r => [r.date, r.value])); return months.map(x => m.has(x) ? m.get(x) : NaN); };
    const box = chartBox(320); w.append(card('TEN YEARS · % (INFLATION IS YEAR-OVER-YEAR)', box, note('Source: ' + d.source + '. CPI and core CPI are seasonally adjusted indexes shown as the change from a year earlier; the Fed funds rate is the monthly average of the effective rate.')));
    requestAnimationFrame(() => lineChart(box, {series: [{v: at(by.CPIAUCSL), color: RED, width: 1.8, name: 'CPI y/y'}, {v: at(by.CPILFESL), color: AMBER, width: 1.2, dash: '4 3', name: 'Core CPI y/y'}, {v: at(by.UNRATE), color: BLUE, width: 1.6, name: 'Unemployment'}, {v: at(by.FEDFUNDS), color: GREEN, width: 1.6, name: 'Fed funds'}],
      xs: months.map(m => m.slice(0, 7)), yfmt: x => x.toFixed(1) + '%', zero: true, aria: 'US inflation, unemployment and Fed funds rate, ten years'}));
    w.append(card('SOURCES', chips([['src', 'Open FRED ↗︎']], '', () => window.open('https://fred.stlouisfed.org/', '_blank', 'noopener')), note(`Fetched ${new Date(d.fetchedAt).toLocaleString()}. Series: ${d.series.map(s => s.id).join(', ')}.`)));
  }

  /* ------------------------------------------------ RISKS ------------------------------------------------ */
  async function renderRisks(host, arg) {
    const S = state('risks', {sym: 'AAPL'}); if (typeof arg === 'string' && SYM_RE.test(arg.toUpperCase())) { S.sym = arg.toUpperCase(); save('risks', S); }
    const w = page(host, 'RISKS', `What is new in ${S.sym}’s risk factors`, 'Item 1A of the latest annual report compared paragraph by paragraph with the year before, from SEC EDGAR');
    w.append(card('COMPANY', symbolBox(S.sym, s => { S.sym = s; save('risks', S); PG.rerender(); }, 'US stock: AAPL, NVDA, JPM')));
    const st = status(w, `Reading ${S.sym}’s last two annual reports (this can take 20–40 seconds)…`);
    let d; try { const co = await cikOf(S.sym); d = await once('risks:' + co.cik, () => research('action=risks&cik=' + co.cik, x => x?.diff, 90000)); } catch (e) { st.textContent = e.message; return; }
    if (!w.isConnected) return; st.remove();
    const x = d.diff, name = id => d.topics?.[id] || id, wc = x.words.latest - x.words.previous;
    kpis(w, [['NEW PARAGRAPHS', String(x.added), `${x.paragraphs.latest} in total now`, x.added ? AMBER : null], ['REWRITTEN', String(x.rewritten), 'same risk, new wording'], ['DROPPED', String(x.removed), `${x.paragraphs.previous} in total before`],
      ['LENGTH', `${x.words.latest.toLocaleString()} words`, `${wc >= 0 ? '+' : '−'}${Math.abs(wc).toLocaleString()} vs ${new Date(d.previous.filed).getUTCFullYear()} (${spct(x.words.previous ? wc / x.words.previous : NaN, 0)})`, wc > 0 ? AMBER : null]]);
    const top = Object.entries(x.addedTopics).sort((a, b) => b[1] - a[1]);
    const v = el('div', 'fx-ql-verdict'); v.style.borderColor = AMBER;
    v.textContent = x.added ? `${d.name} added ${x.added} risk paragraph${x.added === 1 ? '' : 's'} in its ${fmtDay(d.latest.filed)} annual report. ${top.length ? 'The new text is mostly about ' + top.slice(0, 4).map(([k, n]) => `${name(k).toLowerCase()} (${n})`).join(', ') + '.' : 'None of the new paragraphs match a FYNX topic; open the filing to read them.'}${x.removed ? ` ${x.removed} paragraph${x.removed === 1 ? ' was' : 's were'} dropped${Object.keys(x.removedTopics).length ? ', mainly on ' + Object.entries(x.removedTopics).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k]) => name(k).toLowerCase()).join(' and ') : ''}.` : ''}`
      : `${d.name}’s risk factors are essentially unchanged from last year: no new paragraphs, ${x.rewritten} rewritten.`;
    w.append(v);
    const ids = [...new Set([...Object.keys(x.topicsNow), ...Object.keys(x.topicsBefore)])].sort((a, b) => ((x.addedTopics[b] || 0) - (x.addedTopics[a] || 0)) || ((x.topicsNow[b] || 0) - (x.topicsNow[a] || 0)));
    w.append(card('BY TOPIC · PARAGRAPHS THAT MENTION EACH TOPIC', table(['Topic', 'Before', 'Now', 'New', 'Rewritten', 'Dropped'], ids.map(k => [name(k), x.topicsBefore[k] || 0, x.topicsNow[k] || 0,
      {text: String(x.addedTopics[k] || 0), color: x.addedTopics[k] ? AMBER : null}, x.rewrittenTopics[k] || 0, {text: String(x.removedTopics[k] || 0), color: x.removedTopics[k] ? GREY : null}])),
      note('A paragraph can carry several topics. New = less than 35% of its three-word phrases appear anywhere in last year’s section; rewritten = 35–80%; unchanged = over 80%. Topic labels are FYNX’s own keyword lists; the company’s text is not reproduced here.')));
    w.append(card('READ THE FILINGS ON SEC.GOV ↗︎', chips([['n', `${d.latest.form} filed ${fmtDay(d.latest.filed)} ↗︎`], ['p', `${d.previous.form} filed ${fmtDay(d.previous.filed)} ↗︎`]], '', k => window.open(k === 'n' ? d.latest.url : d.previous.url, '_blank', 'noopener')), note(d.source)));
  }

  /* ------------------------------------------------ RIVALS ------------------------------------------------ */
  function rivalBenchmark(self, closest) {
    return [['cap', 'Market cap'], ['revenue', 'Reported annual revenue']].map(([key, label]) => {
      const positive = n => finite(n) && n > 0;
      const values = closest.map(c => c?.[key]).filter(positive).sort((a, b) => a - b);
      const n = values.length, i = Math.floor(n / 2);
      const median = n < 2 ? null : n % 2 ? values[i] : values[i - 1] + (values[i] - values[i - 1]) / 2;
      const value = positive(self?.[key]) ? self[key] : null;
      const ratio = value !== null && median !== null ? value / median : null;
      return {label, value, median, ratio: positive(ratio) ? ratio : null, used: n, total: closest.length};
    });
  }
  const peerKey = value => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  function peerSearch(companies, query) {
    const tokens = peerKey(query).split(' ').filter(Boolean);
    return tokens.length ? companies.filter(({symbol, name}) => {
      const text = peerKey([symbol, name].join(' '));
      return tokens.every(token => text.includes(token));
    }) : [];
  }
  function rivalDirectory(companies, sizes, groups, cols, row) {
    const area = el('div'), actions = el('div', 'fx-ql-row');
    actions.style.cssText = 'flex-wrap:wrap;gap:8px';
    const label = el('label', '', 'Find an industry peer'), search = el('input', 'sym');
    search.type = 'search'; search.maxLength = 100; search.autocomplete = 'off';
    search.placeholder = 'Ticker or company name';
    search.style.cssText = 'min-height:44px;width:min(100%,260px);box-sizing:border-box;text-transform:none';
    label.style.cssText = 'display:grid;gap:4px;max-width:100%';
    label.append(search);
    const clear = btn('Clear peer search', 'fx-ql-btn', () => {
      search.value = ''; update(); search.focus();
    });
    clear.type = 'button'; clear.style.minHeight = '44px'; clear.disabled = true;
    actions.append(label, clear);
    const picker = card('INDUSTRY DIRECTORY', actions);
    const feedback = status(picker, 'Search the loaded industry list. Closest-rival benchmarks above stay unchanged.');
    const results = el('div');
    const sizeLabels = new Map(sizes.map(s => [s.id, s.label.split(' · ')[0]]));
    area.append(picker, results, groups);
    function update() {
      const active = Boolean(peerKey(search.value));
      clear.disabled = !search.value;
      groups.style.display = active ? 'none' : 'grid';
      results.replaceChildren();
      if (!active) {
        feedback.textContent = 'Search the loaded industry list. Closest-rival benchmarks above stay unchanged.';
        return;
      }
      const peers = peerSearch(companies, search.value);
      feedback.textContent = peers.length ? `${peers.length} of ${companies.length} industry peers match.` : 'No industry peers match. Try another ticker or company name.';
      if (!peers.length) return;
      const scroller = table([...cols, 'Size group'], peers.map(c => [...row(c), sizeLabels.get(c.size) || 'Unknown']));
      scroller.tabIndex = 0; scroller.setAttribute('role', 'region');
      scroller.setAttribute('aria-label', 'Matching industry peers');
      results.append(scroller);
    }
    search.addEventListener('input', update);
    return area;
  }
  async function renderRivals(host, arg) {
    const S = state('rivals', {sym: 'AMD'}); if (typeof arg === 'string' && SYM_RE.test(arg.toUpperCase())) { S.sym = arg.toUpperCase(); save('rivals', S); }
    const w = page(host, 'RIVALS', `Every rival to ${S.sym}`, 'All US-listed companies in the same SEC industry, grouped by size, with the closest rivals');
    w.append(card('COMPANY', symbolBox(S.sym, s => { S.sym = s; save('rivals', S); PG.rerender(); }, 'US stock: AMD, KO, UNH')));
    const st = status(w, `Listing every company in ${S.sym}’s industry…`);
    let d; try { const co = await cikOf(S.sym); d = await once('rivals:' + co.cik, () => research('action=rivals&cik=' + co.cik, x => Array.isArray(x?.companies), 90000)); } catch (e) { st.textContent = e.message; return; }
    if (!w.isConnected) return; st.remove();
    const priced = d.companies.filter(c => finite(c.cap));
    kpis(w, [['INDUSTRY', d.industry || 'SIC ' + d.sic, `SEC code ${d.sic}`], ['US-LISTED', String(d.listed), `${d.total} SEC filers in the code`], [`${S.sym} SIZE`, money(d.self?.cap), (d.sizes.find(s => s.id === d.self?.size)?.label || 'size unknown').split(' · ')[0]],
      ['RANK BY VALUE', d.self?.cap ? `${priced.filter(c => c.cap > d.self.cap).length + 1} of ${priced.length}` : '—', 'by market cap']]);
    const row = c => [marketBtn(c.symbol), c.name, c.exchange || '—', money(c.cap), money(c.revenue), c.price ? '$' + c.price.toFixed(2) : '—'];
    const benchmark = card(`${S.sym} VS CLOSEST RIVALS`);
    kpis(benchmark, rivalBenchmark(d.self, d.closest).map(({label, value, median, ratio, used, total}) => [
      label, ratio === null ? 'Unavailable' : (ratio < 0.01 ? '<0.01' : ratio.toLocaleString('en-US', {minimumFractionDigits: 2, maximumFractionDigits: 2})) + '×',
      `${S.sym}: ${money(value)} · Peer median: ${money(median)} · ${used} of ${total} rivals with data`
    ]));
    benchmark.append(note('Each ratio divides the selected company’s value by the median of the closest rivals shown below. A median needs data from at least two rivals. Only positive values count. Annual revenue is from one SEC calendar-year frame, but fiscal year ends can differ. A larger ratio does not imply a better investment.'));
    w.append(benchmark);
    const cols = ['Ticker', 'Company', 'Exchange', 'Market cap', 'Revenue (last FY)', 'Price'];
    w.append(card(`10 CLOSEST RIVALS TO ${S.sym} BY SIZE`, table(cols, d.closest.map(row)),
      note('Closest = nearest market cap on a log scale (nearest revenue when no price is available). Same SEC industry code; companies that report under a different code (e.g. a chip designer filed as a computer maker) are not included.')));
    const groups = el('div');
    groups.style.cssText = 'display:grid;gap:12px;min-width:0';
    for (const s of d.sizes.concat([{id: 'unknown', label: 'Size unknown · no recent price or share count'}])) {
      const list = d.companies.filter(c => c.size === s.id); if (!list.length) continue;
      const det = el('details'); det.open = s.id === d.self?.size; const sum = el('summary', '', `${s.label} · ${list.length}`); sum.style.cssText = 'cursor:pointer;min-height:44px;padding:12px 0;font-weight:600'; det.append(sum, table(cols, list.map(row)));
      groups.append(card(s.label.split(' · ')[0].toUpperCase(), det));
    }
    w.append(rivalDirectory(d.companies, d.sizes, groups, cols, row));
    w.append(note(d.source + '. Market cap = latest shares outstanding reported to the SEC × last close. Fetched ' + new Date(d.fetchedAt).toLocaleString() + '.'));
  }

  /* ------------------------------------------------ PRC (Plotly) ------------------------------------------------ */
  let plotly = null;
  const loadPlotly = () => plotly ||= new Promise((resolve, reject) => { if (window.Plotly) return resolve(window.Plotly); const s = el('script'); s.src = '/assets/js/quant/plotly.min.js?v=20261206-clean-urls-1'; s.onload = () => resolve(window.Plotly); s.onerror = () => { s.remove(); plotly = null; reject(new Error('The chart library could not load.')); }; document.head.append(s); });
  function prcFigure(sym, c, q) {
    const a = c?.series?.[sym], b = c?.series?.SPY, dates = c?.dates;
    if (!Array.isArray(a) || !a.length) throw new Error(`No price history for ${sym}.`);
    if (!Array.isArray(b) || !b.length) throw new Error('S&P 500 benchmark history is unavailable. Try again shortly.');
    if (!Array.isArray(dates) || dates.length !== a.length || dates.length !== b.length) throw new Error('Price history is incomplete. Try again shortly.');
    const i0 = a.findIndex((v, i) => finite(v) && finite(b[i]));
    if (i0 < 0 || a[i0] <= 0 || b[i0] <= 0) throw new Error('No usable overlapping price history for this comparison. Try a different range.');
    const base = [a[i0], b[i0]];
    const reb = (s, k) => s.map(v => finite(v) ? Math.round(v / base[k] * 10000) / 100 : null);
    const rev = (q?.revenue || []).filter(r => r.end >= c.dates[i0]);
    return {data: [
      {x: c.dates, y: reb(a, 0), name: sym, type: 'scatter', mode: 'lines', line: {color: AMBER, width: 2}, hovertemplate: '%{x}<br>' + sym + ' %{y:.1f}<extra></extra>'},
      {x: c.dates, y: reb(b, 1), name: 'S&P 500 (SPY)', type: 'scatter', mode: 'lines', line: {color: BLUE, width: 1.5}, hovertemplate: '%{x}<br>SPY %{y:.1f}<extra></extra>'},
      {x: rev.map(r => r.end), y: rev.map(r => r.value / 1e9), name: 'Quarterly revenue ($B)', type: 'bar', yaxis: 'y2', marker: {color: rev.map(r => r.derived ? '#4b5b54' : '#3a6b58')}, hovertemplate: 'Quarter to %{x}<br>$%{y:.2f}B<extra></extra>'}],
    layout: {paper_bgcolor: '#0b0f0e', plot_bgcolor: '#0b0f0e', font: {color: '#c9d2cd', family: 'IBM Plex Mono, monospace', size: 11}, margin: {l: 56, r: 16, t: 40, b: 36}, hovermode: 'x unified', legend: {orientation: 'h', y: 1.08},
      title: {text: `${sym} vs S&P 500 (rebased to 100, dividends reinvested) · quarterly revenue`, font: {size: 13}},
      xaxis: {gridcolor: '#1b2421', rangeslider: {visible: true, thickness: 0.06}, type: 'date'}, yaxis: {domain: [0.38, 1], gridcolor: '#1b2421', title: 'Growth of 100'}, yaxis2: {domain: [0, 0.28], gridcolor: '#1b2421', title: 'Revenue $B'}}};
  }
  async function renderPrc(host, arg) {
    const S = state('prc', {sym: 'NVDA', range: '5y'}); if (typeof arg === 'string' && SYM_RE.test(arg.toUpperCase())) { S.sym = arg.toUpperCase(); save('prc', S); }
    const w = page(host, 'PRC', `${S.sym} vs the S&P 500 with revenue`, 'Share price against the S&P 500 with quarterly revenue bars underneath. Drag to zoom, double-click to reset, save as a file');
    const ctl = card('CHART', symbolBox(S.sym, s => { S.sym = s; save('prc', S); PG.rerender(); }, 'US stock: NVDA, AAPL, COST'), chips([['1y', '1 year'], ['2y', '2 years'], ['5y', '5 years'], ['10y', '10 years']], S.range, r => { S.range = r; save('prc', S); PG.rerender(); }));
    w.append(ctl);
    const st = status(w, 'Loading prices, SEC revenue and the chart library…');
    let c, q, P, fig;
    try {
      [c, q, P] = await Promise.all([T.fnMarket({op: 'closes', symbols: `${S.sym},SPY`, range: S.range}, 30000),
        cikOf(S.sym).then(co => once('quarters:' + co.cik, () => research('action=quarters&cik=' + co.cik, x => Array.isArray(x?.revenue)))).catch(e => { report('kit-quarters', e); return null; }), loadPlotly()]);
      fig = prcFigure(S.sym, c, q);
    } catch (e) { st.textContent = e.message; return; }
    if (!w.isConnected) return;
    st.textContent = q?.revenue?.length ? `Revenue: ${q.source}. Grey bars are fourth quarters derived from the annual report.` : 'Quarterly revenue is not available for this market; the chart shows prices only.';
    const box = el('div'); box.style.cssText = 'height:560px;width:100%'; w.append(box);
    P.newPlot(box, fig.data, fig.layout, {responsive: true, displaylogo: false, toImageButtonOptions: {filename: `${S.sym}-vs-SP500`}});
    w.append(chips([['html', 'Save as HTML file (opens in any browser, zoomable, works offline)']], '', async () => {
      try {
        T.say('Building the file…'); const lib = await (await fetch('/assets/js/quant/plotly.min.js?v=20261206-clean-urls-1')).text();
        const json = JSON.stringify(fig).replace(/</g, '\\u003c');
        download(`${S.sym}-vs-SP500-${S.range}.html`, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${S.sym} vs S&amp;P 500 · FYNX</title><style>html,body{margin:0;height:100%;background:#0b0f0e}#c{height:100vh}</style></head><body><div id="c"></div><script>${lib.replace(/<\/script/gi, '<\\/script')}<\/script><script>const f=${json};Plotly.newPlot('c',f.data,f.layout,{responsive:true,displaylogo:false});<\/script></body></html>`, 'text/html');
        T.say('Saved ' + S.sym + ' chart');
      } catch (e) { report('kit-prc-save', e); T.say('The file could not be built. Try again.'); }
    }));
    w.append(note(`${c.source}. Revenue from SEC filings (10-Q and 10-K). Not advice.`));
  }

  /* ------------------------------------------------ BRIEF ------------------------------------------------ */
  async function renderBrief(host, arg) {
    const S = state('brief', {list: ''});
    const own = (T.portfolioHoldings?.() || []).map(h => h.symbol);
    if (typeof arg === 'string' && arg.trim()) { S.list = arg.toUpperCase(); save('brief', S); }
    const list = [...new Set((S.list ? S.list.split(/[\s,]+/) : own).map(s => s.trim().toUpperCase()).filter(s => /^[A-Z0-9.\-=^]{1,12}$/.test(s)))].slice(0, 15);
    const w = page(host, 'BRIEF', 'Morning brief on what you own', 'The five headlines that matter for your holdings, one line each, opinion pieces left out');
    const f = el('form', 'fx-ql-row'), i = el('input', 'sym'); i.value = list.join(' '); i.placeholder = 'Your holdings: AAPL MSFT VTI'; i.setAttribute('aria-label', 'Holdings'); i.style.width = '320px';
    const submit = el('button', 'fx-ql-btn pri', 'Brief me'); submit.type = 'submit';
    f.append(i, submit); f.addEventListener('submit', e => { e.preventDefault(); S.list = i.value.trim().toUpperCase(); save('brief', S); memo.delete('brief'); PG.rerender(); });
    w.append(card(S.list ? 'HOLDINGS (YOUR LIST)' : own.length ? 'HOLDINGS (FROM YOUR TERMINAL PORTFOLIO)' : 'HOLDINGS', f, S.list && own.length ? chips([['p', 'Use my portfolio instead']], '', () => { S.list = ''; save('brief', S); PG.rerender(); }) : el('span')));
    if (!list.length) return w.append(note('Type the tickers you own, or add holdings on the PORT page (or import a broker file with IMPORT).'));
    const st = status(w, `Reading headlines for ${list.length} holding${list.length === 1 ? '' : 's'}…`);
    const items = [], names = {}, checked = new Set();
    let cursor = 0;
    await Promise.all(Array.from({length: Math.min(4, list.length)}, async () => {
      while (cursor < list.length) {
        const s = list[cursor++];
        try {
          const d = await T.fnMarket({op: 'search', q: s}, 15000);
          // An explicit empty array is a successful search. An incomplete response isn't.
          if (!Array.isArray(d?.news)) throw new Error('News response missing');
          checked.add(s);
          const q = Array.isArray(d.quotes) ? d.quotes.find(x => x?.symbol === s) : null;
          if (q) names[s] = q.name;
          for (const n of d.news) items.push({...n, symbol: s});
        } catch (e) { report('kit-brief', e); }
      }
    }));
    if (!w.isConnected) return;
    const missing = list.filter(s => !checked.has(s));
    if (!checked.size) {
      st.textContent = `Headlines unavailable for ${missing.join(', ')}. Select Brief me to try again.`;
      return;
    }
    const b = K.morningBrief(items, {names});
    const coverage = missing.length ? ` · ${checked.size} of ${list.length} holdings checked. Headlines unavailable for ${missing.join(', ')}.` : '';
    st.textContent = `${b.considered} eligible headline${b.considered === 1 ? '' : 's'} · ${b.droppedOpinion} opinion piece${b.droppedOpinion === 1 ? '' : 's'} left out${coverage || ` · ${list.length} holding${list.length === 1 ? '' : 's'} checked.`}`;
    if (!b.top.length) return w.append(note(missing.length ? 'No fresh news for the holdings that were checked.' : 'No fresh news on these holdings right now.'));
    const ol = el('ol'); ol.style.cssText = 'margin:0;padding-left:20px;line-height:1.6';
    for (const n of b.top) {
      const li = el('li'), a = el('a', '', n.title); a.href = n.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.style.color = 'var(--tx,#fff)';
      li.append(a, el('small', 'fx-dim', ` · ${n.publisher || 'source'} · ${n.publishedAt ? T.ago(n.publishedAt) : ''} · ${n.symbols.join(', ')} ↗︎`)); ol.append(li);
    }
    w.append(card('THE 5 THAT MATTER', ol, chips([['copy', 'Copy brief']], '', async () => { try { await navigator.clipboard.writeText(b.top.map((n, k) => `${k + 1}. ${n.title} (${n.symbols.join(', ')}) ${n.url}`).join('\n')); T.say('Brief copied'); } catch (_) { T.say('Copy is blocked in this browser.'); } })));
    w.append(note('Ranked by how many of your holdings a story touches, whether it reports an event (results, guidance, deals, filings, ratings, lawsuits) and how recent it is. Opinion = known commentary outlets and headlines that pitch, predict or ask “should you buy”. Headlines from Yahoo Finance search; links open the publisher.'));
  }

  /* ------------------------------------------------ IMPORT ------------------------------------------------ */
  function loadImport() { try { const v = JSON.parse(store.get('kit-import') || 'null'); return v && Array.isArray(v.holdings) ? v : null; } catch (_) { return null; } }
  async function renderImport(host) {
    const w = page(host, 'IMPORT', 'Import your broker and measure your real return', 'Broker CSV → Wealthfolio import file and your terminal portfolio, then this year’s return with dividends against the S&P 500');
    const file = el('input'); file.type = 'file'; file.accept = '.csv,.txt,text/csv'; file.setAttribute('aria-label', 'Broker CSV file');
    const ta = el('textarea'); ta.rows = 4; ta.placeholder = '…or paste the CSV here'; ta.setAttribute('aria-label', 'Paste broker CSV'); ta.style.cssText = 'width:100%;box-sizing:border-box;background:var(--p2,#171c1a);color:var(--tx,#fff);border:1px solid var(--ln2,#34443d);font:12px IBM Plex Mono,monospace';
    const msg = status(el('div'), '');
    const take = text => { try { const r = K.importBroker(text); r.importedAt = new Date().toISOString(); store.set('kit-import', JSON.stringify(r).length < 900000 ? JSON.stringify(r) : JSON.stringify({...r, activities: r.activities.slice(-4000)})); PG.rerender(); } catch (e) { msg.textContent = e.message; } };
    file.addEventListener('change', async () => { const f = file.files?.[0]; if (!f) return; if (f.size > 8e6) { msg.textContent = 'That file is over 8 MB.'; return; } take(await f.text()); });
    w.append(card('1 · YOUR BROKER FILE', file, ta, chips([['go', 'Read pasted CSV']], '', () => take(ta.value)), msg,
      note('Works with position and activity exports from Fidelity, Schwab, Robinhood, Interactive Brokers, Vanguard, E*TRADE and most others (columns are matched by name). The file is read in this browser and is not uploaded.')));
    const r = loadImport(); if (!r) return;
    const year = new Date().getUTCFullYear(), divs = K.dividendsBy(r.activities || [], year);
    kpis(w, [['FILE TYPE', r.kind === 'activities' ? 'Activity history' : 'Positions', `read ${new Date(r.importedAt).toLocaleString()}`], ['POSITIONS', String(r.holdings.length), r.kind === 'activities' ? `${r.activities.length} activities replayed` : 'open positions'],
      ['DIVIDENDS ' + year, r.kind === 'activities' ? '$' + divs.total.toLocaleString(undefined, {minimumFractionDigits: 2}) : '—', r.kind === 'activities' ? 'cash received this year' : 'needs an activity file'], ['SKIPPED LINES', String(r.skipped.length), r.skipped.length ? 'see below' : 'all lines read', r.skipped.length ? AMBER : null]]);
    const asOf = new Date().toISOString().slice(0, 10);
    w.append(card('2 · USE IT', chips([['wf', 'Download Wealthfolio CSV'], ['port', 'Make this my terminal portfolio'], ['clear', 'Forget this file']], '', k => {
      if (k === 'wf') download(`wealthfolio-import-${asOf}.csv`, K.wealthfolioCsv(r, {asOf}), 'text/csv');
      if (k === 'port') { if (!T.portfolioReplace) return T.say('Portfolio is still loading.'); T.portfolioReplace(r.holdings.filter(h => h.quantity > 0).map(h => ({symbol: h.symbol, qty: h.quantity}))); T.say(`Portfolio replaced with ${r.holdings.length} holdings`); }
      if (k === 'clear') { store.set('kit-import', ''); PG.rerender(); }
    }), note('Wealthfolio: Activities → Import → choose the file; the columns are already named the way Wealthfolio expects (date, symbol, quantity, activityType, unitPrice, currency, fee, amount). Cash lines use $CASH-USD. A positions file becomes one buy per holding at your average cost dated today.')));
    w.append(card('POSITIONS', table(['Symbol', 'Quantity', 'Cost basis', 'Currency'], r.holdings.map(h => [marketBtn(h.symbol), String(h.quantity), money(h.costBasis), h.currency]))));
    if (r.skipped.length) w.append(card('SKIPPED LINES', table(['Line', 'Why', 'Text'], r.skipped.slice(0, 50).map(s => [String(s.line), s.reason, s.text]))));
    // Real return this year.
    const syms = [...new Set(r.holdings.map(h => h.symbol))].slice(0, 59);
    const res = card(`3 · YOUR REAL RETURN IN ${year} VS THE S&P 500`); const st = status(res, 'Loading adjusted prices…'); w.append(res);
    if (!syms.length) { st.textContent = 'No open positions to measure.'; return; }
    let c; try { c = await T.fnMarket({op: 'closes', symbols: [...syms, 'SPY'].join(','), range: '1y'}, 40000); } catch (e) { st.textContent = 'Prices are unavailable right now. Try again shortly.'; return; }
    if (!w.isConnected) return;
    let x; try { x = K.realReturn(c, {from: `${year}-01-01`, holdings: r.kind === 'holdings' ? r.holdings : null, activities: r.kind === 'activities' ? r.activities : null}); } catch (e) { st.textContent = e.message; return; }
    st.remove();
    kpis(res, [['YOUR RETURN', spct(x.ret), `${fmtDay(x.from)} → ${fmtDay(x.to)}`, x.ret >= 0 ? GREEN : RED], ['S&P 500 (SPY)', spct(x.bench), 'dividends reinvested', x.bench >= 0 ? GREEN : RED],
      ['DIFFERENCE', spct(x.excess), x.excess >= 0 ? 'ahead of the index' : 'behind the index', x.excess >= 0 ? GREEN : RED], ['VALUE NOW', money(x.endValue), r.kind === 'activities' ? `net buys ${money(x.netFlows)} this year` : `from ${money(x.startValue)} on ${fmtDay(x.base)}`]]);
    const box = chartBox(260); res.append(box); requestAnimationFrame(() => lineChart(box, {series: [{v: x.curve.map(p => p.port), color: AMBER, width: 2, name: 'Your portfolio'}, {v: x.curve.map(p => p.bench), color: BLUE, width: 1.5, name: 'S&P 500 (SPY)'}], xs: x.curve.map(p => p.date), yfmt: v => spct(v, 0), zero: true, aria: 'Portfolio vs S&P 500 this year'}));
    if (x.contrib.length) res.append(table(['Holding', 'Weight on ' + fmtDay(x.base), 'Return ' + year, 'Contribution'], x.contrib.map(h => [h.symbol, pct(h.weight), {text: spct(h.ret), color: finite(h.ret) ? (h.ret >= 0 ? GREEN : RED) : null}, spct(finite(h.ret) ? h.ret * h.weight : NaN, 2)])));
    res.append(note(`Time-weighted return on split- and dividend-adjusted daily closes, so dividends count as reinvested and money you added or withdrew does not count as gain. ${r.kind === 'holdings' ? 'A positions file has no trade history, so this assumes you held today’s quantities all year.' : 'Buys and sells are applied on their trade dates at that day’s close.'}${x.missing.length ? ` No price history for: ${x.missing.join(', ')} (left out).` : ''} Currencies are not converted. Not advice.`));
  }

  /* ------------------------------------------------ register ------------------------------------------------ */
  const PAGES_ = [['econ', 'US economy', renderEcon, ['fred']], ['risks', 'Risk factor changes', renderRisks, ['riskfactors']], ['rivals', 'Industry rivals', renderRivals, ['peers', 'industry']],
    ['prc', 'Price vs S&P 500 with revenue', renderPrc, ['pricerev']], ['brief', 'Morning brief', renderBrief, ['mybrief']], ['import', 'Broker import & real return', renderImport, ['wealthfolio', 'realreturn']]];
  for (const [name, label, render, alias] of PAGES_) for (const n of [name, ...alias]) PG.add(n, label, render);
  T.PAGE_NAMES.push(...PAGES_.flatMap(([n, , , a]) => [n, ...a].map(x => x.toUpperCase())));
  T.InvestorKit = {prcFigure, rivalBenchmark, peerSearch};
});
