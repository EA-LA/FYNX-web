/* FYNX Market Memory · interactive view (public page /market-memory and the Terminal MEMORY page).
 *
 * Loads the published daily bars and event history (research-data branch, hourly job), runs the statistics in the
 * browser with market-memory-core.js, and shows: a plain-language reading, every reaction window with sample size,
 * the average path around events against ordinary days, the distribution of moves, and each event with its source.
 * Every number on screen comes from those files; when a file cannot be read the view says so. */
(function () {
  'use strict';
  const C = window.FynxMarketMemory; if (!C) return;
  const LIVE = 'https://raw.githubusercontent.com/EA-LA/FYNX-web/research-data/assets/data/research/';
  const LOCAL = '/assets/data/research/';
  const MARKETS = [
    ['XAUUSD', 'Gold', 'Commodities'], ['XAGUSD', 'Silver', 'Commodities'],
    ['SPX500', 'S&P 500 (US 500 CFD)', 'Indices'], ['NAS100', 'Nasdaq 100 (US Tech 100 CFD)', 'Indices'], ['US30', 'Dow Jones (US 30 CFD)', 'Indices'],
    ['EURUSD', 'EUR/USD', 'Currencies'], ['GBPUSD', 'GBP/USD', 'Currencies'], ['USDJPY', 'USD/JPY', 'Currencies'], ['AUDUSD', 'AUD/USD', 'Currencies'],
    ['USDCAD', 'USD/CAD', 'Currencies'], ['USDCHF', 'USD/CHF', 'Currencies'], ['NZDUSD', 'NZD/USD', 'Currencies'], ['EURJPY', 'EUR/JPY', 'Currencies'],
    ['GBPJPY', 'GBP/JPY', 'Currencies'], ['EURGBP', 'EUR/GBP', 'Currencies'], ['BTCUSD', 'Bitcoin', 'Crypto'], ['ETHUSD', 'Ethereum', 'Crypto']
  ];
  const name = id => (MARKETS.find(m => m[0] === id) || [id, id])[1];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const pct = (v, d = 2) => v == null || !Number.isFinite(v) ? '—' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d) + '%';
  const num = (v, d = 2) => v == null || !Number.isFinite(v) ? '—' : v.toFixed(d);
  const tone = v => !Number.isFinite(v) || v === 0 ? '' : v > 0 ? 'mm-up' : 'mm-dn';
  const fmtDate = d => { const t = Date.parse(d + 'T12:00:00Z'); return Number.isFinite(t) ? new Date(t).toLocaleDateString(undefined, {year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC'}) : d; };
  const cache = new Map();
  async function getJSON(file) {
    if (cache.has(file)) return cache.get(file);
    const p = (async () => {
      const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
      for (const base of local ? [LOCAL, LIVE] : [LIVE, LOCAL]) {
        try { const r = await fetch(base + file, {cache: 'no-cache'}); if (r.ok) return await r.json(); } catch {}
      }
      throw new Error('unavailable');
    })();
    cache.set(file, p); p.catch(() => cache.delete(file));
    return p;
  }

  /* Event sets offered in the picker, built from what the published history actually contains. */
  function eventSets(ev) {
    const sets = [];
    // Rate decisions only: Committee statements that did not set the rate (facilities, balance sheet) are left out.
    const f = (ev?.fomc?.events || []).filter(e => e.kind !== 'other');
    if (f.length) {
      const n = k => f.filter(e => e.decision === k).length;
      sets.push({id: 'fomc', group: 'Federal Reserve', label: `Fed rate decisions (all, ${f.length})`, noun: 'Fed decision', events: f});
      for (const [k, l, noun] of [['hike', 'Fed rate hikes', 'Fed rate hike'], ['cut', 'Fed rate cuts', 'Fed rate cut'], ['hold', 'Fed holds (no change)', 'Fed hold']]) if (n(k)) sets.push({id: 'fomc-' + k, group: 'Federal Reserve', label: `${l} (${n(k)})`, noun, events: f.filter(e => e.decision === k)});
    }
    const c = ev?.claims?.events || [];
    if (c.length) sets.push({id: 'claims', group: 'US labour market', label: `US weekly jobless claims releases (${c.length})`, noun: 'jobless claims release', events: c});
    const rel = (ev?.releases?.events || []).filter(r => Date.parse(r.time) < Date.now() && r.actual != null);
    const groups = new Map();
    for (const r of rel) { const k = r.currency + ' · ' + r.title; (groups.get(k) || groups.set(k, []).get(k)).push({...r, date: r.time.slice(0, 10)}); }
    for (const [k, list] of [...groups].sort((a, b) => b[1].length - a[1].length).slice(0, 60)) {
      sets.push({id: 'rel:' + k, group: 'Archived releases (collecting)', label: `${k} (${list.length})`, noun: k + ' release', events: list});
      const above = list.filter(r => C.surprise(r) === 'above'), below = list.filter(r => C.surprise(r) === 'below');
      if (above.length) sets.push({id: 'rel+:' + k, group: 'Archived releases (collecting)', label: `${k}: above forecast (${above.length})`, noun: k + ' above forecast', events: above});
      if (below.length) sets.push({id: 'rel-:' + k, group: 'Archived releases (collecting)', label: `${k}: below forecast (${below.length})`, noun: k + ' below forecast', events: below});
    }
    return sets;
  }

  /* ---- charts (SVG, no library) ---- */
  function pathChart(p, eventNoun, width = 720) {
    const W = width, H = Math.round(Math.max(220, Math.min(300, width * 0.36))), L = 46, R = 12, T = 14, B = 30;
    const all = [...p.event, ...p.baseline];
    if (!p.event.length) return '<p class="mm-empty">No events could be placed on the price history.</p>';
    const ks = all.map(r => r.k), lo = Math.min(...all.map(r => r.lo), 0), hi = Math.max(...all.map(r => r.hi), 0), pad = (hi - lo) * 0.08 || 0.5;
    const y0 = lo - pad, y1 = hi + pad, k0 = Math.min(...ks), k1 = Math.max(...ks);
    const X = k => L + (k - k0) / (k1 - k0) * (W - L - R), Y = v => T + (y1 - v) / (y1 - y0) * (H - T - B);
    const line = rows => rows.map((r, i) => (i ? 'L' : 'M') + X(r.k).toFixed(1) + ' ' + Y(r.mean).toFixed(1)).join('');
    const band = rows => rows.map((r, i) => (i ? 'L' : 'M') + X(r.k).toFixed(1) + ' ' + Y(r.hi).toFixed(1)).join('') + [...rows].reverse().map(r => 'L' + X(r.k).toFixed(1) + ' ' + Y(r.lo).toFixed(1)).join('') + 'Z';
    const ticks = []; const step = (y1 - y0) / 4; for (let i = 0; i <= 4; i++) ticks.push(y0 + step * i);
    return `<svg class="mm-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Average price path around ${esc(eventNoun)}s compared with ordinary days">
      ${ticks.map(v => `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" class="mm-grid"/><text x="${L - 6}" y="${Y(v) + 3}" class="mm-ax" text-anchor="end">${v.toFixed(1)}%</text>`).join('')}
      <line x1="${X(0)}" x2="${X(0)}" y1="${T}" y2="${H - B}" class="mm-zero"/><text x="${X(0)}" y="${H - 8}" class="mm-ax" text-anchor="middle">Event day</text>
      <text x="${X(k0)}" y="${H - 8}" class="mm-ax">${k0} d</text><text x="${X(k1)}" y="${H - 8}" class="mm-ax" text-anchor="end">+${k1} trading days</text>
      <line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" class="mm-base"/>
      <path d="${band(p.baseline)}" class="mm-band-b"/><path d="${line(p.baseline)}" class="mm-line-b"/>
      <path d="${band(p.event)}" class="mm-band-e"/><path d="${line(p.event)}" class="mm-line-e"/>
    </svg><p class="mm-legend"><span class="mm-key mm-key-e"></span>Average after ${esc(eventNoun)}s (n = ${p.events}) <span class="mm-key mm-key-b"></span>Average from ordinary days · shaded: 95% interval of the average</p>`;
  }
  function distChart(h, width = 720) {
    const ev = (h.rows || []).map(r => r.pct); if (!ev.length) return '';
    const W = width, H = 150, L = 12, R = 12, B = 26;
    const all = [...ev]; const bmin = h.baseline?.min, bmax = h.baseline?.max;
    let lo = Math.min(...ev), hi = Math.max(...ev);
    if (Number.isFinite(bmin)) { lo = Math.min(lo, Math.max(bmin, -Math.abs(h.baseline.sd) * 4)); hi = Math.max(hi, Math.min(bmax, Math.abs(h.baseline.sd) * 4)); }
    const span = Math.max(Math.abs(lo), Math.abs(hi)) * 1.05 || 1; lo = -span; hi = span;
    const X = v => L + (Math.max(lo, Math.min(hi, v)) - lo) / (hi - lo) * (W - L - R);
    const sdBand = h.baseline?.sd ? `<rect x="${X(-h.baseline.sd)}" width="${X(h.baseline.sd) - X(-h.baseline.sd)}" y="14" height="${H - B - 14}" class="mm-sd"/>` : '';
    const dots = (h.rows || []).map((r, i) => `<circle cx="${X(r.pct).toFixed(1)}" cy="${(30 + (i * 37) % (H - B - 46)).toFixed(1)}" r="4.5" class="mm-dot ${r.pct >= 0 ? 'mm-dot-up' : 'mm-dot-dn'}"><title>${esc(fmtDate(r.date))}: ${pct(r.pct)}</title></circle>`).join('');
    void all;
    return `<svg class="mm-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Each event's move over ${esc(h.label)}"><line x1="${X(0)}" x2="${X(0)}" y1="10" y2="${H - B}" class="mm-zero"/>${sdBand}${dots}
      <text x="${L}" y="${H - 8}" class="mm-ax">${pct(lo, 1)}</text><text x="${X(0)}" y="${H - 8}" class="mm-ax" text-anchor="middle">0</text><text x="${W - R}" y="${H - 8}" class="mm-ax" text-anchor="end">${pct(hi, 1)}</text></svg>
      <p class="mm-legend">Each dot is one event's move over ${esc(h.label)}. Shaded: one standard deviation of ordinary ${h.id === '1d' ? 'days' : esc(h.label) + ' windows'} (${pct(h.baseline?.sd)}).</p>`;
  }

  function mount(root, {variant = 'site', market, set} = {}) {
    if (!root) return;
    root.classList.add('mm', 'mm-' + variant);
    const state = {market: 'XAUUSD', set: 'fomc', horizon: '1d', events: null, sets: []};
    try { const saved = JSON.parse(localStorage.getItem('fynx.marketMemory.v1') || 'null'); if (saved && MARKETS.some(m => m[0] === saved.market)) Object.assign(state, {market: saved.market, set: saved.set || state.set, horizon: saved.horizon || '1d'}); } catch {}
    // An explicit market or event (the Terminal's market in focus) wins over the last saved view.
    if (MARKETS.some(m => m[0] === market)) state.market = market;
    if (set) state.set = set;
    const q = new URLSearchParams(location.search);
    if (variant === 'site' && MARKETS.some(m => m[0] === q.get('market'))) state.market = q.get('market');
    if (variant === 'site' && q.get('event')) state.set = q.get('event');
    root.innerHTML = `<div class="mm-controls" role="group" aria-label="Choose a market and an event">
        <label><span>Market</span><select data-mm-market>${['Commodities', 'Indices', 'Currencies', 'Crypto'].map(g => `<optgroup label="${g}">${MARKETS.filter(m => m[2] === g).map(m => `<option value="${m[0]}">${esc(m[1])}</option>`).join('')}</optgroup>`).join('')}</select></label>
        <label class="mm-wide"><span>Event</span><select data-mm-set><option>Loading event history…</option></select></label>
      </div>
      <div class="mm-status" data-mm-status role="status" aria-live="polite">Loading the published price and event history…</div>
      <div data-mm-body hidden>
        <section class="mm-read"><p class="mm-kicker">WHAT THE HISTORY SHOWS</p><p class="mm-sentence" data-mm-sentence></p><p class="mm-caution">A description of the past sample, not a forecast. It does not show that the event caused the move.</p></section>
        <section class="mm-sec"><div class="mm-h"><h3>Reaction windows</h3><span data-mm-range></span></div><div class="mm-tablewrap"><table class="mm-table" data-mm-table></table></div></section>
        <section class="mm-sec"><div class="mm-h"><h3>Average path around the event</h3><span>Base: the close before the event day</span></div><div data-mm-path></div></section>
        <section class="mm-sec"><div class="mm-h"><h3>Every event</h3><div class="mm-tabs" data-mm-tabs role="tablist" aria-label="Reaction window"></div></div><div data-mm-dist></div><div class="mm-tablewrap mm-events"><table class="mm-table" data-mm-events></table></div></section>
        <details class="mm-method"><summary>Method, sources and limits</summary><div data-mm-method></div></details>
      </div>`;
    const $ = s => root.querySelector(s);
    // Charts are drawn at the on-screen width so their labels keep a steady size on phones and wide screens.
    const chartWidth = () => Math.max(300, Math.min(1200, Math.round(root.clientWidth || 720)));
    let lastW = 0; addEventListener('resize', () => { const w = chartWidth(); if (Math.abs(w - lastW) > 40 && !$('[data-mm-body]').hidden) { lastW = w; render(); } });
    const mSel = $('[data-mm-market]'), sSel = $('[data-mm-set]'); mSel.value = state.market;
    const save = () => { try { localStorage.setItem('fynx.marketMemory.v1', JSON.stringify({market: state.market, set: state.set, horizon: state.horizon})); } catch {} if (variant === 'site') { const u = new URL(location.href); u.searchParams.set('market', state.market); u.searchParams.set('event', state.set); history.replaceState(null, '', u); } };
    let seq = 0;
    async function render() {
      const my = ++seq;
      $('[data-mm-status]').textContent = `Loading ${name(state.market)} history…`; $('[data-mm-status]').hidden = false;
      let bars, ev;
      try { [bars, ev] = await Promise.all([getJSON(`bars/${state.market}-D1.json`), state.events ? Promise.resolve(state.events) : getJSON('events.json')]); }
      catch {
        if (my !== seq) return;
        $('[data-mm-body]').hidden = true;
        $('[data-mm-status]').innerHTML = 'The published history could not be loaded right now. <button type="button" data-mm-retry>Try again</button>';
        return;
      }
      if (my !== seq) return;
      if (!state.events) {
        state.events = ev; state.sets = eventSets(ev);
        let group = '';
        sSel.innerHTML = state.sets.map(s => { const g = s.group !== group ? (group ? '</optgroup>' : '') + `<optgroup label="${esc(s.group)}">` : ''; group = s.group; return g + `<option value="${esc(s.id)}">${esc(s.label)}</option>`; }).join('') + (group ? '</optgroup>' : '');
        if (!state.sets.some(s => s.id === state.set)) state.set = state.sets[0]?.id;
      }
      sSel.value = state.set;
      const set = state.sets.find(s => s.id === state.set);
      if (!set) { $('[data-mm-status]').textContent = 'No event history has been published yet.'; return; }
      lastW = chartWidth();
      const r = C.study(bars.bars, set.events);
      if (r.status !== 'ok') { $('[data-mm-status]').textContent = 'Not enough price history for this market.'; return; }
      $('[data-mm-status]').hidden = true; $('[data-mm-body]').hidden = false;
      const hz = r.horizons, cur = hz.find(h => h.id === state.horizon && h.status !== 'needs-intraday') || hz.find(h => h.id === '1d');
      state.horizon = cur.id;
      $('[data-mm-sentence]').textContent = C.sentence(cur, name(state.market), set.noun);
      $('[data-mm-range]').textContent = `${name(state.market)} · ${fmtDate(r.from)} to ${fmtDate(r.to)} · ${r.eventsInRange} of ${r.events} events inside the price history`;
      $('[data-mm-table]').innerHTML = `<thead><tr><th scope="col">Window</th><th scope="col">Events</th><th scope="col">Rose</th><th scope="col">Median move</th><th scope="col">Average move</th><th scope="col" title="Typical absolute move on event windows divided by ordinary windows">Size vs ordinary</th><th scope="col" title="Welch t-test of the average move against ordinary windows">p-value</th></tr></thead><tbody>` +
        (hz.some(h => h.status === 'needs-intraday') ? `<tr class="mm-na"><th scope="row">1 min – 4 hours</th><td colspan="6">Need intraday prices at the release time. The public archive holds daily prices, so these windows are not estimated.</td></tr>` : '') +
        hz.filter(h => h.status !== 'needs-intraday').map(h => `<tr class="${h.id === cur.id ? 'mm-cur' : ''}"><th scope="row"><button type="button" data-mm-h="${h.id}">${esc(h.label)}</button></th><td>${h.event.n}${h.status === 'small-sample' ? ' <small>small</small>' : ''}</td>
             <td>${h.event.n ? Math.round(h.event.upShare * 100) + '% <small>(' + Math.round(h.event.upLo * 100) + '–' + Math.round(h.event.upHi * 100) + '%)</small>' : '—'}</td>
             <td class="${tone(h.event.median)}">${pct(h.event.median)}</td><td class="${tone(h.event.mean)}">${pct(h.event.mean)}</td>
             <td>${h.sizeRatio != null ? num(h.sizeRatio) + '×' : '—'}</td><td>${h.test?.p != null ? (h.test.p < 0.001 ? '<0.001' : h.test.p.toFixed(3)) : '—'}</td></tr>`).join('') + '</tbody>';
      $('[data-mm-path]').innerHTML = pathChart(C.path(bars.bars, set.events, {before: 5, after: 22}), set.noun, chartWidth());
      $('[data-mm-tabs]').innerHTML = hz.filter(h => h.status !== 'needs-intraday').map(h => `<button type="button" role="tab" aria-selected="${h.id === cur.id}" data-mm-h="${h.id}">${esc(h.label)}</button>`).join('');
      $('[data-mm-dist]').innerHTML = distChart(cur, chartWidth());
      const fomc = set.id.startsWith('fomc'), rel = set.id.startsWith('rel');
      const byDate = id => new Map((hz.find(h => h.id === id)?.rows || []).map(x => [x.date, x]));
      const d1 = byDate('1d'), d7 = byDate('7d'), d30 = byDate('30d');
      const rows = [...set.events].filter(e => d1.has(e.date) || d7.has(e.date)).sort((a, b) => b.date.localeCompare(a.date));
      $('[data-mm-events]').innerHTML = `<thead><tr><th scope="col">Date</th>${fomc ? '<th scope="col">Decision</th>' : rel ? '<th scope="col">Actual / forecast</th>' : ''}<th scope="col">Close before</th><th scope="col">24 hours</th><th scope="col">7 days</th><th scope="col">30 days</th><th scope="col">Source</th></tr></thead><tbody>` +
        rows.map(e => { const a = d1.get(e.date) || d7.get(e.date);
          const dec = fomc ? `<td><span class="mm-dec mm-dec-${esc(e.decision)}">${esc(e.decision)}</span>${e.changeBp ? ` ${e.changeBp > 0 ? '+' : '−'}${Math.abs(e.changeBp)} bp` : ''}${e.kind === 'unscheduled' || e.weekend ? ' <small>unscheduled</small>' : ''}</td>` : rel ? `<td>${esc(e.actual)} / ${esc(e.forecast ?? '—')}</td>` : '';
          const src = e.statementURL || e.sourceURL;
          return `<tr><th scope="row">${esc(fmtDate(e.date))}</th>${dec}<td>${a ? num(a.base, a.base > 100 ? 2 : 5) : '—'}</td><td class="${tone(d1.get(e.date)?.pct)}">${pct(d1.get(e.date)?.pct)}</td><td class="${tone(d7.get(e.date)?.pct)}">${pct(d7.get(e.date)?.pct)}</td><td class="${tone(d30.get(e.date)?.pct)}">${d30.has(e.date) ? pct(d30.get(e.date).pct) : '<small>pending</small>'}</td><td>${src ? `<a href="${esc(src)}" target="_blank" rel="noopener">${fomc ? 'Statement' : 'Source'} ↗</a>` : ''}</td></tr>`; }).join('') + '</tbody>';
      const ev2 = state.events;
      $('[data-mm-method]').innerHTML = `<ul>
        <li><b>Prices.</b> ${esc(bars.source || 'Dukascopy')} completed daily ${esc(bars.priceSide || 'bid')} candles (UTC days), updated ${esc(fmtDate((bars.updatedAt || '').slice(0, 10)))}. Index markets are broker CFD prices, not exchange cash-index levels.</li>
        <li><b>Windows.</b> Every move starts at the close before the event day. "24 hours" ends at the event day's close, so it includes the hours before a release on that day. 7 and 30 days end at the last close within that many calendar days. Minute and hour windows need intraday prices at the release time and are not estimated from daily data.</li>
        <li><b>Comparison.</b> Ordinary windows are every other day in the same history, measured the same way. "Rose" shows the share of up moves with a Wilson 95% interval; the p-value is a Welch t-test of the average move against ordinary windows. Looking at many markets and windows at once makes some small p-values appear by chance.</li>
        <li><b>Events.</b> ${ev2?.fomc?.events?.length ? `Fed decisions from the <a href="${esc(ev2.fomc.sourceURL)}" target="_blank" rel="noopener">Federal Reserve's meeting calendars</a> (${ev2.fomc.events.length} statements since ${esc(fmtDate(ev2.fomc.from))}); hike, cut or hold from the <a href="${esc(ev2.fomc.outcomeSourceURL)}" target="_blank" rel="noopener">target range upper limit</a>. ` : ''}${ev2?.claims?.count ? `Jobless claims release days from the <a href="${esc(ev2.claims.sourceURL)}" target="_blank" rel="noopener">US Department of Labor</a>. ` : ''}${ev2?.releases?.count ? `Other releases are archived by FYNX every hour since ${esc(fmtDate((ev2.releases.collectingSince || '').slice(0, 10)))} (${ev2.releases.count} so far); this history grows over time and is not back-filled.` : ''}</li>
        <li><b>Limits.</b> Past behaviour can change. Other news on the same day moves prices too. Results are for research and education, not trading advice.</li></ul>`;
      save();
    }
    mSel.addEventListener('change', () => { state.market = mSel.value; render(); });
    sSel.addEventListener('change', () => { state.set = sSel.value; render(); });
    root.addEventListener('click', e => {
      const h = e.target.closest('[data-mm-h]'); if (h) { state.horizon = h.dataset.mmH; render(); return; }
      if (e.target.closest('[data-mm-retry]')) render();
    });
    render();
    return {render};
  }
  window.FynxMarketMemoryUI = {mount, MARKETS};
  document.querySelectorAll('[data-market-memory]').forEach(el => mount(el, {variant: el.dataset.marketMemory || 'site'}));
})();
