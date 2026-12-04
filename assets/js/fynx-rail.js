/* FYNX side rail: live panels that fill the right-hand column of the Newsroom and the Calendar so the page
 * never ends in empty space. Every panel uses data FYNX already publishes and links only to FYNX pages:
 *   snapshot  – delayed market snapshot (terminal-data/pulse.json, the same file as the top market strip)
 *   releases  – next high/medium-impact releases (FynxCalendar.load, the same feed as the Economic Calendar)
 *   week      – high-impact releases per day this week (same calendar feed)
 *   sessions  – which global trading sessions are open now, worked out from each city's local clock
 *   trending  – most-mentioned topics in the headlines loaded on this page (Newsroom only)
 *   headlines – latest macro headlines, opened as FYNX briefs (FYNXMarketIntelligenceData)
 *   tv        – newest FYNX TV videos, played in FYNX's own player (FynxTV)
 * Mount: <div data-fynx-rail="snapshot releases tv"></div>, or FynxRail.mount(host, ['snapshot', ...]).
 * A panel whose data has not arrived yet shows a quiet loading state and fills itself in when it does. */
(function () {
  'use strict';
  if (window.FynxRail) return;
  const PULSE = 'https://raw.githubusercontent.com/EA-LA/FYNX-web/terminal-data/pulse.json';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const num = v => typeof v === 'number' && isFinite(v);
  const CCY = {USD: 'US', EUR: 'Euro area', GBP: 'UK', JPY: 'Japan', CNY: 'China', AUD: 'Australia', NZD: 'New Zealand', CAD: 'Canada', CHF: 'Switzerland', All: 'Global'};

  function panel(title, body, extra) {
    return '<section class="fr-panel"' + (extra || '') + '><h3 class="fr-title">' + esc(title) + '</h3>' + body + '</section>';
  }
  const waiting = text => '<p class="fr-wait">' + esc(text) + '</p>';
  function until(ms) {
    const m = Math.max(0, Math.round(ms / 60000));
    if (m < 1) return 'now';
    if (m < 60) return 'in ' + m + 'm';
    const h = Math.floor(m / 60);
    return h < 24 ? 'in ' + h + 'h ' + (m % 60) + 'm' : 'in ' + Math.floor(h / 24) + 'd ' + (h % 24) + 'h';
  }
  const dur = ms => until(ms).replace(/^in /, '');

  /* ---- Market snapshot ---- */
  let pulse = null, pulseAt = 0, pulseLoad = null;
  function loadPulse() {
    if (pulse && Date.now() - pulseAt < 5 * 60000) return Promise.resolve(pulse);
    if (pulseLoad) return pulseLoad;
    pulseLoad = fetch(PULSE + '?t=' + Math.floor(Date.now() / 300000), {cache: 'no-store'}).then(r => r.ok ? r.json() : null).then(d => {
      if (d && Array.isArray(d.items)) { pulse = d; pulseAt = Date.now(); }
      return pulse;
    }).catch(() => pulse).finally(() => { pulseLoad = null; });
    return pulseLoad;
  }
  function fmt(sym, v) {
    const d = /=X$/.test(sym) ? (v < 20 ? 4 : 2) : v >= 1000 ? 0 : 2;
    return v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}) + (sym === '^TNX' ? '%' : '');
  }
  function spark(values, up) {
    if (!Array.isArray(values) || values.length < 2 || values.length > 365 || !values.every(num)) return '';
    const min = Math.min(...values), span = Math.max(...values) - min || 1, n = values.length - 1;
    const pts = values.map((v, i) => (i / n * 48).toFixed(1) + ',' + (16 - (v - min) / span * 14).toFixed(1)).join(' ');
    return '<svg class="fr-spark" viewBox="0 0 48 18" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + pts + '" class="' + (up ? 'fr-up' : 'fr-down') + '"/></svg>';
  }
  function snapshot() {
    const items = (pulse?.items || []).filter(i => i && num(i.price) && typeof i.symbol === 'string' && typeof i.label === 'string').slice(0, 8);
    if (!items.length) return panel('Market snapshot', waiting('Loading the latest market snapshot…'));
    const at = Date.parse(pulse.generatedAt);
    const rows = items.map(i => {
      const ch = i.changePercent, cls = num(ch) ? (ch >= 0 ? 'fr-pos' : 'fr-neg') : '';
      const s = Array.isArray(i.spark) ? i.spark : [];
      return '<a class="fr-row fr-quote" href="/terminal.html?sym=' + encodeURIComponent(i.symbol) + '"><span class="fr-name">' + esc(i.label) + '</span>'
        + spark(s, s.length > 1 ? s[s.length - 1] >= s[0] : (ch || 0) >= 0)
        + '<span class="fr-px">' + esc(fmt(i.symbol, i.price)) + '</span><span class="fr-ch ' + cls + '">' + (num(ch) ? (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%' : '—') + '</span></a>';
    }).join('');
    return panel('Market snapshot', rows + '<p class="fr-note">Delayed quotes' + (Number.isFinite(at) ? ' · ' + esc(new Date(at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})) : '') + ' · 30-day trend. Open any market in FYNX Terminal.</p>');
  }

  /* ---- Economic calendar ---- */
  let cal = null, calLoad = null;
  function loadCal() {
    if (!window.FynxCalendar?.load) return Promise.resolve(null);
    if (calLoad) return calLoad;
    calLoad = window.FynxCalendar.load().then(d => { if (d && Array.isArray(d.list)) cal = d; return cal; }).catch(() => cal).finally(() => { calLoad = null; });
    return calLoad;
  }
  function eventHref(e) {
    const id = /^[a-f0-9]{64}$/.test(String(e.stableEventID || '')) ? e.stableEventID : '';
    return '/tools/economic-calendar.html' + (id ? '?event=' + id : '');
  }
  function releases() {
    if (!cal) return panel('Next key releases', waiting('Loading the economic calendar…'));
    const now = Date.now();
    const next = cal.list.filter(e => e.currency !== 'All' && ['high', 'medium'].includes(e.impact) && Date.parse(e.time) > now).slice(0, 6);
    if (!next.length) return panel('Next key releases', '<p class="fr-wait">The rest of this week’s high-impact releases are out. Next week’s schedule appears here as soon as it is published.</p><a class="fr-link" href="/calendar.html">Open the economic calendar →</a>');
    const rows = next.map(e => '<a class="fr-row fr-event' + (e.impact === 'high' ? ' is-high' : '') + '" href="' + esc(eventHref(e)) + '">'
      + '<span class="fr-when">' + esc(until(Date.parse(e.time) - now)) + '<small>' + esc(new Date(e.time).toLocaleString([], {weekday: 'short', hour: 'numeric', minute: '2-digit'})) + '</small></span>'
      + '<span class="fr-what"><b>' + esc(e.currency) + '</b> ' + esc(e.title) + (e.forecast ? '<small>Forecast ' + esc(e.forecast) + (e.previous ? ' · Previous ' + esc(e.previous) : '') + '</small>' : e.previous ? '<small>Previous ' + esc(e.previous) + '</small>' : '') + '</span></a>').join('');
    return panel('Next key releases', rows + '<a class="fr-link" href="/calendar.html">Full economic calendar →</a>');
  }
  function week() {
    if (!cal) return panel('This week at a glance', waiting('Loading the economic calendar…'));
    const now = new Date(), start = new Date(now); start.setHours(0, 0, 0, 0); start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const days = Array.from({length: 5}, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    const counts = days.map(d => {
      const end = d.getTime() + 864e5;
      const list = cal.list.filter(e => e.impact === 'high' && e.currency !== 'All' && Date.parse(e.time) >= d.getTime() && Date.parse(e.time) < end);
      return {d, n: list.length, top: list.map(e => e.currency).filter((c, i, a) => a.indexOf(c) === i).slice(0, 3)};
    });
    const max = Math.max(1, ...counts.map(c => c.n)), today = now.toDateString();
    const bars = counts.map(c => '<div class="fr-day' + (c.d.toDateString() === today ? ' is-today' : '') + '"><span class="fr-day-n">' + c.n + '</span><span class="fr-bar"><i style="height:' + Math.round(c.n / max * 100) + '%"></i></span><span class="fr-day-l">' + esc(c.d.toLocaleDateString([], {weekday: 'short'})) + '</span><small>' + esc(c.top.join(' ')) + '</small></div>').join('');
    const total = counts.reduce((a, c) => a + c.n, 0);
    return panel('This week at a glance', '<div class="fr-week" role="img" aria-label="' + esc(total + ' high-impact releases this week: ' + counts.map(c => c.d.toLocaleDateString([], {weekday: 'long'}) + ' ' + c.n).join(', ')) + '">' + bars + '</div><p class="fr-note">High-impact releases per day, with the currencies they move.</p>');
  }

  /* ---- Trading sessions (computed locally; no network) ---- */
  const SESSIONS = [['Sydney', 'Australia/Sydney', 7, 16], ['Tokyo', 'Asia/Tokyo', 9, 18], ['London', 'Europe/London', 8, 17], ['New York', 'America/New_York', 8, 17]];
  const fmts = {};
  function local(zone, t) {
    const f = fmts[zone] || (fmts[zone] = new Intl.DateTimeFormat('en-US', {timeZone: zone, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23'}));
    const p = Object.fromEntries(f.formatToParts(new Date(t)).map(x => [x.type, x.value]));
    return {day: p.weekday, mins: Number(p.hour) * 60 + Number(p.minute)};
  }
  const isOpen = (s, t) => { const l = local(s[1], t); return !['Sat', 'Sun'].includes(l.day) && l.mins >= s[2] * 60 && l.mins < s[3] * 60; };
  function nextChange(s, t, open) {
    // Step in 5-minute increments (up to 4 days) to the next open/close boundary of this city's session.
    const start = Math.ceil(t / 300000) * 300000;
    for (let x = start; x < t + 4 * 864e5; x += 300000) if (isOpen(s, x) !== open) return x;
    return null;
  }
  function sessions() {
    const t = Date.now();
    const rows = SESSIONS.map(s => {
      const open = isOpen(s, t), change = nextChange(s, t, open), l = local(s[1], t);
      const clock = String(Math.floor(l.mins / 60)).padStart(2, '0') + ':' + String(l.mins % 60).padStart(2, '0');
      return '<div class="fr-row fr-session' + (open ? ' is-open' : '') + '"><span class="fr-dot" aria-hidden="true"></span><span class="fr-name">' + esc(s[0]) + '<small>' + esc(clock) + ' local</small></span><span class="fr-state">' + (open ? 'Open' : 'Closed') + (change ? '<small>' + (open ? 'closes in ' : 'opens in ') + esc(dur(change - t)) + '</small>' : '') + '</span></div>';
    }).join('');
    const overlap = isOpen(SESSIONS[2], t) && isOpen(SESSIONS[3], t);
    return panel('Trading sessions now', rows + '<p class="fr-note">' + (overlap ? 'London and New York overlap now: usually the most active hours for USD, EUR and GBP pairs.' : 'Forex trades around the clock on weekdays; activity is highest when two sessions overlap.') + '</p><a class="fr-link" href="/tools/market-hours.html">Market hours →</a>');
  }

  /* ---- Headlines ---- */
  let heads = {}, headLoad = {};
  const D = () => window.FYNXMarketIntelligenceData;
  function loadHeads(category) {
    const d = D(); if (!d) return Promise.resolve(null);
    const cached = d.getCachedHeadlines?.(category, {edition: window.FynxEdition?.get?.() || 'us'});
    if (cached?.items?.length && !heads[category]) heads[category] = cached.items;
    if (headLoad[category]) return headLoad[category];
    headLoad[category] = Promise.resolve(d.loadHeadlines(category, {edition: window.FynxEdition?.get?.() || 'us', timeoutMs: 8000})).then(r => { if (r?.items?.length) heads[category] = r.items; return heads[category]; }).catch(() => heads[category]).finally(() => { headLoad[category] = null; });
    return headLoad[category];
  }
  const fresh = items => (items || []).filter(i => i && i.title && i.kind !== 'official-release');
  const href = item => window.FYNXNewsReaderData?.href?.(item) || '/news.html#headlines';
  function headlines() {
    const items = fresh(heads.macro || heads.all).slice(0, 5);
    if (!items.length) return panel('Macro headlines', waiting('Loading the latest macro coverage…'));
    return panel('Macro headlines', items.map(i => '<a class="fr-row fr-head" href="' + esc(href(i)) + '"><span>' + esc(i.title) + '<small>' + esc(i.source || '') + (Number.isFinite(Date.parse(i.publishedAt)) ? ' · ' + esc(new Date(i.publishedAt).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'})) : '') + '</small></span></a>').join('') + '<a class="fr-link" href="/news.html">All headlines →</a>');
  }
  const TOPICS = [['Fed & rates', /\b(fed|fomc|powell|rate cuts?|rate hikes?|interest rates?|treasur(y|ies)|yields?)\b/i], ['Jobs', /\b(jobs?|payrolls?|unemployment|labor market|hiring)\b/i], ['Inflation', /\b(inflation|cpi|pce|prices)\b/i],
    ['AI & chips', /\b(ai|nvidia|chips?|semiconductor\w*|openai|tsmc|data cent(er|re)s?)\b/i], ['Bitcoin & crypto', /\b(bitcoin|crypto\w*|ether(eum)?|stablecoins?|btc)\b/i], ['Oil & energy', /\b(oil|crude|opec|brent|natural gas|energy)\b/i],
    ['Gold', /\b(gold|silver|precious metals?)\b/i], ['Tariffs & trade', /\b(tariffs?|trade war|trade deal|exports?|imports?)\b/i], ['Earnings', /\b(earnings|revenue|profit|guidance|quarterly results?)\b/i],
    ['China', /\b(china|chinese|beijing|yuan)\b/i], ['Dollar & FX', /\b(dollar|euro|yen|sterling|currenc\w+|forex)\b/i], ['Stocks', /\b(stocks?|s&p|nasdaq|dow|equit\w+|wall street)\b/i], ['Geopolitics', /\b(war|nato|russia|ukraine|middle east|iran|israel|sanctions?)\b/i]];
  function trending() {
    const items = fresh(heads.all);
    if (!items.length) return panel('Trending in the briefing', waiting('Reading today’s headlines…'));
    const ranked = TOPICS.map(([label, re]) => [label, items.filter(i => re.test(i.title)).length, re]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]).slice(0, 8);
    if (!ranked.length) return '';
    const max = ranked[0][1];
    return panel('Trending in the briefing', ranked.map(([label, n]) => '<button type="button" class="fr-row fr-topic" data-fr-topic="' + esc(label) + '"><span class="fr-name">' + esc(label) + '</span><span class="fr-meter"><i style="width:' + Math.round(n / max * 100) + '%"></i></span><span class="fr-count">' + n + '</span></button>').join('') + '<p class="fr-note">Share of the latest ' + items.length + ' headlines that mention each topic. Select one to filter the briefing.</p>');
  }

  /* ---- FYNX TV ---- */
  function tv() {
    const t = window.FynxTV; if (!t) return '';
    const v = t.cached('videos'); t.load('videos');
    const list = (v?.items || []).slice(0, 4);
    if (!list.length) return panel('On FYNX TV', waiting('Loading the latest programmes…'));
    return panel('On FYNX TV', list.map(x => '<button type="button" class="fr-row fr-video" data-ftv-play="videos:' + esc(x.id) + '"><span class="fr-thumb"><img src="https://i.ytimg.com/vi/' + esc(x.id) + '/mqdefault.jpg" alt="" loading="lazy" referrerpolicy="no-referrer"></span><span>' + esc(x.title) + '<small>' + esc(x.show || x.publisher) + '</small></span></button>').join('') + '<a class="fr-link" href="/news.html#watch-listen">More videos, live coverage and podcasts →</a>');
  }

  const PANELS = {snapshot, releases, week, sessions, trending, headlines, tv};
  const mounts = [];
  function draw(m) {
    const html = m.kinds.map(k => PANELS[k] ? PANELS[k]() : '').join('');
    if (html !== m.html) { m.html = html; m.host.innerHTML = html; }
  }
  function refresh() {
    if (document.hidden || !mounts.length) return;
    const need = new Set(mounts.flatMap(m => m.kinds));
    const jobs = [];
    if (need.has('snapshot')) jobs.push(loadPulse());
    if (need.has('releases') || need.has('week')) jobs.push(loadCal());
    if (need.has('trending')) jobs.push(loadHeads('all'));
    if (need.has('headlines')) jobs.push(loadHeads('macro'));
    mounts.forEach(draw);
    jobs.forEach(j => j.then(() => mounts.forEach(draw)));
  }
  function mount(host, kinds) {
    if (!host || host.dataset.frMounted) return;
    host.dataset.frMounted = '1'; host.classList.add('fr-rail');
    const m = {host, kinds: kinds.filter(k => PANELS[k]), html: ''};
    mounts.push(m); draw(m);
    host.addEventListener('click', e => {
      const b = e.target.closest('[data-fr-topic]'); if (!b) return;
      const re = TOPICS.find(x => x[0] === b.dataset.frTopic)?.[1], search = document.querySelector('[data-news-search]');
      if (!search) { location.href = '/news.html#headlines'; return; }
      // Use the topic's most frequent word in the headlines as the search phrase.
      const hit = fresh(heads.all).map(i => (i.title.match(re) || [])[0]).filter(Boolean);
      const word = hit.sort((a, c) => hit.filter(x => x === c).length - hit.filter(x => x === a).length)[0] || b.dataset.frTopic;
      search.value = word; search.dispatchEvent(new Event('input', {bubbles: true}));
      document.getElementById('headlines')?.scrollIntoView({behavior: 'smooth', block: 'start'});
    });
    if (mounts.length === 1) {
      refresh(); setInterval(refresh, 60000);
      document.addEventListener('visibilitychange', refresh);
      document.addEventListener('fynx:tv-update', () => mounts.forEach(draw));
    } else refresh();
  }
  function auto() {
    document.querySelectorAll('[data-fynx-rail]').forEach(h => mount(h, h.dataset.fynxRail.split(/\s+/)));
    // Newsroom: continue the right-hand column under "Put it in context".
    const side = document.querySelector('.fn-news-page .fn-sidebar, [data-news-intelligence] .fn-sidebar');
    if (side && !side.querySelector('.fr-rail')) { const h = document.createElement('div'); side.append(h); mount(h, ['snapshot', 'releases', 'trending', 'tv']); }
    // Calendar: the Terminal layout moves "Calendar resources" into a right rail; continue it with live panels.
    const calWrap = document.querySelector('.calendar-wrap');
    if (calWrap) {
      let tries = 0;
      const place = () => {
        const rail = calWrap.querySelector('.terminal-calendar-rail') || (tries > 20 ? calWrap.querySelector('.hub-directory')?.parentElement : null);
        if (!rail) { tries++; return setTimeout(place, 150); }
        if (rail.querySelector('.fr-rail')) return;
        const h = document.createElement('div'); rail.append(h); mount(h, ['sessions', 'releases', 'week', 'snapshot', 'headlines', 'tv']);
      };
      place();
    }
  }
  window.FynxRail = {mount};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', auto, {once: true}); else auto();
})();
