/* FYNX economic calendar — FYNX's own design, no third-party widget.
 * Data: FYNX research snapshot of the Forex Factory weekly calendar (calendar.json on the research-data branch),
 * refreshed hourly by .github/workflows/refresh-public-research.yml. Every country and importance level, with
 * forecast and previous values. Release results are linked to the source; nothing is estimated.
 * Usage: FynxCalendar.mount(host, {compact: true, currencies: ['USD'], limit: 8}) → cleanup function.
 * Text is inserted with textContent only. */
(function (root) {
  'use strict';
  const URLS = ['https://raw.githubusercontent.com/EA-LA/FYNX-web/research-data/assets/data/research/calendar.json', '/assets/data/research/calendar.json'];
  const DAY_MS = 86400000;
  const isGlobal = e => e.currency === 'All'; // exact publisher marker; distinct from uppercase currency codes
  const REFRESH_MS = 15 * 60000; // the file changes hourly; a 15-minute check keeps the page current without constant reloads
  const CCY = {USD: ['United States', '#3b6fd8'], EUR: ['Euro area', '#2f5fbf'], GBP: ['United Kingdom', '#c8423b'], JPY: ['Japan', '#d0394a'], CNY: ['China', '#d6402f'], AUD: ['Australia', '#1f7a5c'],
    NZD: ['New Zealand', '#2b4f8f'], CAD: ['Canada', '#d23c3c'], CHF: ['Switzerland', '#d43a3a'], INR: ['India', '#e08a2c'], All: ['Global', '#6b7280'], ALL: ['All', '#6b7280']};
  // Issuer's dated notice lists only the day for this release. Do not infer the rule from the feed's minute.
  const DE_CPI_DATE = '2026-11-30';
  const DE_CPI_NOTICE = 'https://www.presseportal.de/pm/32102/6399042';
  const berlinDayFormat = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit'});
  function berlinDay(t) {
    const d = new Date(t);
    if (!Number.isFinite(d.getTime())) return '';
    const p = berlinDayFormat.formatToParts(d), part = k => p.find(x => x.type === k).value;
    return `${part('year')}-${part('month')}-${part('day')}`;
  }
  const officialDay = e => e.currency === 'EUR' && e.title === 'German Prelim CPI m/m' && berlinDay(e.time) === DE_CPI_DATE ? DE_CPI_DATE : null;
  // Place the literal issuer date in the viewer's day list, without promoting the anchor to an event time.
  const eventDayAnchor = e => { const day = officialDay(e); return day ? day + 'T00:00:00' : e.time; };
  const hasPassed = (e, now) => { const day = officialDay(e); return day ? berlinDay(now) > day : Date.parse(e.time) <= now; };
  function laterThan(other, event) {
    const otherDay = officialDay(other), eventDay = officialDay(event);
    // With only a date, do not claim a same-day release comes before or after it.
    if (otherDay || eventDay) return (otherDay || berlinDay(other.time)) > (eventDay || berlinDay(event.time));
    return Date.parse(other.time) > Date.parse(event.time);
  }
  const canRemind = (e, now) => !isGlobal(e) && !officialDay(e) && Date.parse(e.time) > now;
  const detailDate = e => officialDay(e)
    ? new Date(eventDayAnchor(e)).toLocaleDateString(undefined, {year: 'numeric', month: 'long', day: 'numeric'}) + ' · Germany schedule'
    : `${new Date(e.time).toLocaleString()} · ${Intl.DateTimeFormat().resolvedOptions().timeZone}`;
  const IMPACT = {high: [3, 'High importance'], medium: [2, 'Medium importance'], low: [1, 'Low importance'], holiday: [0, 'Bank holiday'], other: [0, 'Other']};
  let cache = null, cacheAt = 0, inflight = null;

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; };
  function scheduleState(data, now = Date.now()) {
    const checked = Date.parse(data.updatedAt), end = Date.parse(data.to);
    // The current-week coverage end is exclusive. Published next-week rows can extend what is shown,
    // but a saved archive without such rows must not imply the next week is quiet.
    const hasFutureNextWeek = (Array.isArray(data.nextWeek) ? data.nextWeek : []).some(e => officialDay(e) ? !hasPassed(e, now) : Date.parse(e.time) >= now);
    if (Number.isFinite(end) && now >= end && !hasFutureNextWeek) return 'expired';
    if (!Number.isFinite(checked) || checked > now || now - checked >= DAY_MS) return 'stale';
    return 'current';
  }
  async function load(force) {
    if (!force && cache && Date.now() - cacheAt < REFRESH_MS - 1000) return cache;
    if (inflight) return inflight;
    inflight = (async () => {
      for (const url of URLS) {
        try {
          const r = await fetch(url + (url.startsWith('https:') ? `?t=${Math.floor(Date.now() / REFRESH_MS)}` : ''), {cache: 'no-store', signal: AbortSignal.timeout?.(15000)});
          if (!r.ok) continue;
          const d = await r.json(); const week = Array.isArray(d?.all) && d.all.length ? d.all : Array.isArray(d?.events) ? d.events.map(e => ({...e, title: e.title || e.name})) : null;
          const seen = new Set((week || []).map(e => e.id)), list = week && [...week, ...(Array.isArray(d.nextWeek) ? d.nextWeek.filter(e => !seen.has(e.id)) : [])].sort((a, b) => a.time.localeCompare(b.time));
          if (list) {
            const cachedCheck = Date.parse(cache?.updatedAt), newCheck = Date.parse(d.updatedAt);
            if (Number.isFinite(cachedCheck) && (!Number.isFinite(newCheck) || newCheck < cachedCheck)) continue;
            if (root.crypto?.subtle) await Promise.all(list.map(async e => {
              if (/^[a-f0-9]{64}$/.test(String(e.stableEventID || '')) || !Number.isFinite(Date.parse(e.time))) return;
              // Existing snapshots predate the additive day identity. Their Forex Factory dates use New York time.
              const parts = new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'}).formatToParts(new Date(e.time));
              const part = key => parts.find(p => p.type === key).value;
              const identity = [e.currency, `${part('year')}-${part('month')}-${part('day')}`, e.title].join('|');
              try { e.stableEventID = [...new Uint8Array(await root.crypto.subtle.digest('SHA-256', new TextEncoder().encode(identity)))].map(b => b.toString(16).padStart(2, '0')).join(''); } catch {}
            }));
            feedActuals = list.some(e => !isGlobal(e) && supplied(e.actual) !== null);
            cache = {...d, list, hasActuals: feedActuals}; cacheAt = Date.now(); return cache;
          }
        } catch {}
      }
      return cache;
    })().finally(() => { inflight = null; });
    return inflight;
  }
  const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  const dayLabel = t => { const d = new Date(t), now = new Date(), tm = new Date(now); tm.setDate(now.getDate() + 1); const y = new Date(now); y.setDate(now.getDate() - 1);
    const base = d.toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'});
    return dayKey(t) === dayKey(now) ? `Today · ${base}` : dayKey(t) === dayKey(tm) ? `Tomorrow · ${base}` : dayKey(t) === dayKey(y) ? `Yesterday · ${base}` : base; };
  const timeLabel = (t, allDay) => allDay ? 'All day' : new Date(t).toLocaleTimeString(undefined, {hour: '2-digit', minute: '2-digit'});
  function until(ms) { const m = Math.round(ms / 60000); if (m < 1) return 'now'; if (m < 60) return `in ${m}m`; const h = Math.floor(m / 60); if (h < 24) return `in ${h}h ${m % 60}m`; return `in ${Math.floor(h / 24)}d ${h % 24}h`; }
  const isAllDay = e => e.impact === 'holiday' || /^\d{4}-\d{2}-\d{2}T00:00:00/.test(e.time) && e.impact === 'other';

  function bars(impact) { const [n, label] = IMPACT[impact] || IMPACT.other; const b = el('span', 'fc-imp fc-imp-' + (impact || 'other')); b.title = label; b.setAttribute('aria-label', label); for (let i = 0; i < 3; i++) b.append(el('i', i < n ? 'on' : '')); return b; }
  function chip(ccy) { const c = el('span', 'fc-ccy', ccy === 'All' ? 'Global' : ccy); const meta = CCY[ccy]; c.title = meta?.[0] || ccy; if (meta) c.style.setProperty('--fc-c', meta[1]); return c; }
  const supplied = value => { const s = typeof value === 'number' && Number.isFinite(value) ? String(value) : typeof value === 'string' ? value.trim() : ''; return s && s.length <= 160 && !/^(?:[-—–]|n\/a|na|null|none|pending|tba)$/i.test(s) ? s : null; };
  // Status of a release. 'Awaiting reported result' is used only for a short window, and only when the feed is known to
  // carry actual figures; otherwise an elapsed release says plainly that the feed has no result (nothing is estimated).
  // The current source (Forex Factory weekly schedule) supplies forecast and previous values but no actuals.
  const AWAIT_MS = 2 * 3600000;
  let feedActuals = false;
  function phase(e, now = Date.now(), withActuals = feedActuals) {
    const reported = supplied(e.actual) !== null && e.estimated !== true;
    if (officialDay(e)) return reported ? 'Result reported' : 'Time unconfirmed';
    return Date.parse(e.time) > now ? 'Before release' : reported ? 'Result reported'
      : withActuals && now - Date.parse(e.time) < AWAIT_MS ? 'Awaiting reported result' : 'Result not in feed';
  }
  const rowStatus = (e, now) => ({'Result reported': 'Released', 'Awaiting reported result': 'Awaiting result', 'Result not in feed': 'Published'})[phase(e, now)] || '';
  // These exact USD calendar labels map to BEA release series. Do not infer a publisher
  // from a generic term such as GDP or CPI across countries, or use a feed-provided URL.
  function beaResultSource(e) {
    if (e.currency !== 'USD') return null;
    if (e.title === 'Prelim GDP q/q') return ['BEA GDP releases', 'https://www.bea.gov/data/gdp/gross-domestic-product'];
    if (e.title === 'Core PCE Price Index m/m') return ['BEA Personal Income and Outlays releases', 'https://www.bea.gov/data/income-saving/personal-income'];
    return null;
  }
  const publicEventID = e => /^[a-f0-9]{64}$/.test(String(e.stableEventID || '')) ? e.stableEventID : e.id;
  const urlForEventID = id => /^[a-f0-9]{64}$/.test(String(id || '')) ? 'https://www.fynxfinanceworld.com/tools/economic-calendar?event=' + id : null;
  const eventURL = e => urlForEventID(publicEventID(e));
  function comparison(e, now = Date.now()) {
    if (phase(e, now) !== 'Result reported') return null;
    const parse = v => { const m = supplied(v)?.match(/^([+-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?)\s*(%|K|M|B|bps)?$/); if (!m) return null; const explicit = supplied(e.unit) === 'percent' ? '%' : supplied(e.unit); if (m[2] && explicit && m[2] !== explicit) return null; return {value: Number(m[1].replace(/,/g, '')), unit: m[2] || explicit || ''}; };
    const a = parse(e.actual), b = parse(e.forecast); if (!a || !b || a.unit !== b.unit || !Number.isFinite(a.value - b.value)) return null;
    const diff = a.value - b.value, unit = a.unit === '%' ? 'percentage points' : a.unit === 'bps' ? 'basis points' : a.unit;
    return Math.abs(diff) < 1e-8 ? 'Matches the supplied forecast.' : `${diff > 0 ? 'Above' : 'Below'} forecast by ${Math.abs(diff).toLocaleString(undefined, {maximumFractionDigits: 4})}${unit ? ' ' + unit : ''}.`;
  }
  function value(label, v, cls = '') { const s = el('span', 'fc-val ' + cls); s.append(el('small', '', label), el('b', '', supplied(v) ?? '—')); return s; }

  /* "Add to calendar": the shown upcoming events as an iCalendar (.ics) file that iPhone, Google and Outlook calendars import.
     Timed releases get a 10-minute reminder; holidays are all-day. Built on the device, nothing is sent anywhere. */
  const icsText = v => String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');
  const icsFold = line => { const enc = new TextEncoder(); let out = '', n = 0; for (const ch of line) { const b = enc.encode(ch).length; if (n + b > 75) { out += '\r\n '; n = 1; } out += ch; n += b; } return out; };
  const icsStamp = ms => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const icsDate = ms => { const d = new Date(ms); return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`; };
  function toICS(events, now = Date.now()) {
    const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//FYNX Finance World//Economic Calendar//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:FYNX economic calendar'];
    for (const e of events) {
      if (officialDay(e)) continue; // Defense in depth: no DTSTART or VALARM for this date-only release.
      const t = Date.parse(e.time); if (!Number.isFinite(t)) continue;
      const allDay = isAllDay(e), country = CCY[e.currency]?.[0] || e.currency, imp = IMPACT[e.impact]?.[1] || '';
      const uid = (e.id ? String(e.id) : `${e.time}-${e.currency}-${e.title}`.replace(/[^A-Za-z0-9-]/g, '')).slice(0, 80) + '@fynxfinanceworld.com';
      const desc = [`${country} · ${imp}`, supplied(e.forecast) !== null ? `Forecast: ${e.forecast}` : '', supplied(e.previous) !== null ? `Previous: ${e.previous}` : '',
        'Schedule from Forex Factory via FYNX research. Release times can change: check the source before trading.', 'https://www.fynxfinanceworld.com/tools/economic-calendar'].filter(Boolean).join('\n');
      lines.push('BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${icsStamp(now)}`);
      if (allDay) lines.push(`DTSTART;VALUE=DATE:${icsDate(t)}`, `DTEND;VALUE=DATE:${icsDate(t + 86400000)}`);
      else lines.push(`DTSTART:${icsStamp(t)}`, `DTEND:${icsStamp(t + 15 * 60000)}`);
      lines.push(`SUMMARY:${icsText(`${e.currency} ${e.title}`)}`, `DESCRIPTION:${icsText(desc)}`, 'TRANSP:TRANSPARENT');
      if (!allDay) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsText(`${e.currency} ${e.title} in 10 minutes`)}`, 'TRIGGER:-PT10M', 'END:VALARM');
      lines.push('END:VEVENT');
    }
    lines.push('END:VCALENDAR');
    return lines.map(icsFold).join('\r\n') + '\r\n';
  }

  function mount(host, opts = {}) {
    if (!host) return () => {};
    const o = {compact: false, limit: 8, currencies: null, ...opts};
    const st = {imp: new Set(o.compact ? ['high', 'medium'] : ['high', 'medium', 'low', 'holiday']), ccy: new Set(o.currencies || []), day: o.compact ? 'upcoming' : 'week', q: ''};
    try { const saved = !o.compact && JSON.parse(localStorage.getItem('fynx-cal-filters') || 'null'); if (saved) { st.imp = new Set(saved.imp); st.ccy = new Set(saved.ccy); st.day = saved.day || 'week'; } } catch {}
    const save = () => { if (o.compact) return; try { localStorage.setItem('fynx-cal-filters', JSON.stringify({imp: [...st.imp], ccy: [...st.ccy], day: st.day})); } catch {} };
    host.classList.add('fc', o.compact ? 'fc-compact' : 'fc-full'); host.replaceChildren(el('p', 'fc-status', 'Loading the economic calendar…'));
    host.setAttribute('aria-busy', 'true');
    let data = null, alive = true;
    const head = el('div', 'fc-head'), next = el('div', 'fc-next'), controls = el('div', 'fc-controls'), list = el('div', 'fc-list'), foot = el('p', 'fc-foot');
    const freshness = el('p', 'fc-status'); freshness.setAttribute('role', 'status'); freshness.hidden = true;
    const resultSummary = el('p', 'fc-status fc-result-summary');
    resultSummary.setAttribute('role', 'status');
    resultSummary.setAttribute('aria-atomic', 'true');
    const detail = el('section', 'fc-detail'); detail.hidden = true; detail.setAttribute('aria-label', 'Event intelligence'); detail.tabIndex = -1;
    const requestedEvent = () => { const p = new URLSearchParams(location.search); return p.has('event') ? ([...p].length === 1 && /^[a-f0-9]{64}$/.test(p.get('event')) ? p.get('event') : 'invalid') : null; };
    let selectedID = o.compact ? null : requestedEvent(), detailOpener = null, fullShareState = null;
    list.setAttribute('role', 'list');

    function filtered() {
      const now = Date.now(), today = dayKey(now), tm = new Date(); tm.setDate(tm.getDate() + 1);
      return data.list.filter(e => {
        if (!st.imp.has(e.impact === 'other' ? 'low' : e.impact)) return false;
        if (st.ccy.size && !st.ccy.has(e.currency)) return false;
        if (st.q && !`${e.title} ${e.currency} ${CCY[e.currency]?.[0] || ''}`.toLowerCase().includes(st.q)) return false;
        const t = Date.parse(eventDayAnchor(e));
        if (st.day === 'today') return dayKey(t) === today;
        if (st.day === 'tomorrow') return dayKey(t) === dayKey(tm);
        if (st.day === 'upcoming') return officialDay(e) ? !hasPassed(e, now) : t >= now - 30 * 60000;
        return true;
      }).sort((a, b) => Date.parse(eventDayAnchor(a)) - Date.parse(eventDayAnchor(b)));
    }
    // The search box is created once per calendar so the 60-second refresh and filter clicks never replace it
    // (replacing it dropped focus and closed the iPhone keyboard mid-typing).
    const q = el('input', 'fc-search'); q.type = 'search'; q.placeholder = 'Search events (CPI, payrolls, ECB…)'; q.setAttribute('aria-label', 'Search events');
    q.addEventListener('input', () => { st.q = q.value.trim().toLowerCase(); drawList(); });
    const exp = el('div', 'fc-export'), expBtn = el('button', 'fc-chip fc-ics'), expNote = el('span', 'fc-export-note');
    expBtn.type = 'button'; expNote.setAttribute('aria-live', 'polite'); exp.append(expBtn, expNote);
    let exportable = [];
    function saveICS(events, filename, done) {
      try {
        const url = URL.createObjectURL(new Blob([toICS(events)], {type: 'text/calendar;charset=utf-8'}));
        const a = el('a'); a.href = url; a.download = filename; document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        expNote.textContent = done;
      } catch { expNote.textContent = 'This browser could not create the calendar file.'; }
    }
    expBtn.addEventListener('click', () => {
      if (!exportable.length) return;
      saveICS(exportable, `fynx-economic-calendar-${new Date().toISOString().slice(0, 10)}.ics`, `Saved ${exportable.length} event${exportable.length === 1 ? '' : 's'}. Open the file to add them to your calendar.`);
    });
    // One event (site-qa run 98): a "+ Calendar" button on each upcoming row of the full calendar.
    const eventKey = e => String(e.id || `${e.time}-${e.currency}-${e.title}`);
    function fullEventID(e) {
      const stable = publicEventID(e);
      // Native/shared links use the stable day alias when it identifies one appearance.
      // For same-title same-day appearances, share the exact feed record instead.
      return data.list.some(row => row !== e && row.stableEventID === stable) ? eventKey(e) : stable || eventKey(e);
    }
    function detailMatches(id) {
      if (o.compact) return data.list.filter(row => eventKey(row) === id || row.stableEventID === id).slice(0, 1);
      const records = data.list.filter(row => eventKey(row) === id);
      return records.length ? records : data.list.filter(row => row.stableEventID === id);
    }
    function addOne(e) {
      if (!canRemind(e, Date.now())) return;
      const slug = `${e.currency}-${e.title}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48) || 'event';
      saveICS([e], `fynx-${slug}.ics`, `Saved “${e.currency} ${e.title}”. Open the file to add it to your calendar.`);
    }
    const markEvent = (button, e, action) => {
      if (o.compact) return;
      button.dataset.fcEvent = eventKey(e); button.dataset.fcAction = action;
    };
    const eventFocusKey = button => button?.dataset?.fcEvent ? {event: button.dataset.fcEvent, action: button.dataset.fcAction} : null;
    function restoreEventFocus(key, preventScroll) {
      const candidates = key ? [...list.querySelectorAll('[data-fc-event]')].filter(b => b.dataset.fcEvent === key.event) : [];
      (candidates.find(b => b.dataset.fcAction === key?.action) || candidates.find(b => b.dataset.fcAction === 'title') || q).focus({preventScroll});
    }
    function selectEvent(e, opener) {
      if (!o.compact && opener) detailOpener = eventFocusKey(opener);
      fullShareState = null;
      selectedID = o.compact ? publicEventID(e) || eventKey(e) : fullEventID(e);
      const url = urlForEventID(selectedID);
      if (!o.compact && url) history.pushState(null, '', new URL(url).pathname + new URL(url).search);
      drawDetail(); detail.focus({preventScroll: true}); detail.scrollIntoView?.({block: 'nearest', behavior: 'smooth'});
    }
    function drawDetail() {
      const focusClose = !o.compact && document.activeElement?.dataset?.fcClose === 'event' && detail.contains(document.activeElement);
      const focusLink = !o.compact && detail.contains(document.activeElement) && document.activeElement.dataset.fcShare === 'link';
      detail.hidden = !selectedID; detail.replaceChildren(); if (!selectedID || !data) return;
      const close = el('button', 'fc-chip', 'Close event'); close.type = 'button'; close.dataset.fcClose = 'event';
      close.addEventListener('click', () => {
        selectedID = null; fullShareState = null;
        if (!o.compact) { const u = new URL(location.href); u.searchParams.delete('event'); history.pushState(null, '', u.pathname + u.search); }
        drawDetail();
        if (!o.compact) restoreEventFocus(detailOpener, false);
        detailOpener = null;
      });
      detail.append(el('small', 'fc-detail-kicker', 'FYNX / EVENT INTELLIGENCE'), close);
      if (focusClose) close.focus({preventScroll: true});
      const matches = detailMatches(selectedID);
      if (matches.length > 1) {
        detail.append(el('h2', '', 'This link matches multiple calendar events'), el('p', '', 'More than one appearance has this date and title. Open the specific appearance from the calendar below to see its scheduled time and reminder options.'));
        return;
      }
      const e = matches[0];
      if (!e) { detail.append(el('h2', '', 'This event is not in the current calendar'), el('p', '', 'Its schedule may have changed or the source week may have expired. No other release has been substituted. Browse the calendar below or check the original source.')); return; }
      const title = el('h2', 'fc-detail-title', e.title); detail.append(title);
      const region = isGlobal(e) ? 'Global' : `${CCY[e.currency]?.[0] || e.currency} · ${e.currency}`;
      detail.append(el('p', '', `${region} · ${IMPACT[e.impact]?.[1] || 'Importance not rated'}`));
      detail.append(el('p', '', detailDate(e)), el('strong', 'fc-detail-phase', phase(e)));
      const figures = el('div', 'fc-detail-figures'); figures.append(value('Actual', phase(e) === 'Result reported' ? e.actual : null), value('Forecast', e.forecast), value('Previous', e.previous)); detail.append(figures);
      if (e.unit) detail.append(el('p', '', 'Source unit: ' + e.unit));
      if (e.reference) detail.append(el('p', '', 'Reference period: ' + e.reference));
      if (supplied(e.revised)) detail.append(el('p', '', 'Revision supplied: ' + supplied(e.revised)));
      const surprise = comparison(e); if (surprise) detail.append(el('p', 'fc-detail-comparison', surprise));
      if (officialDay(e)) detail.append(el('p', '', 'Destatis listed this release for the day shown but did not specify an exact time.'));
      detail.append(el('p', '', phase(e) === 'Time unconfirmed' ? 'The feed does not report an actual result.' : phase(e) === 'Before release' ? 'The scheduled release is still ahead. Forecasts are expectations, not results.' : phase(e) === 'Awaiting reported result' ? 'The scheduled time has passed, but the connected source has not supplied an actual yet. It may be delayed. No surprise or market direction is inferred.' : phase(e) === 'Result not in feed' ? 'The scheduled time has passed. This calendar feed supplies the schedule, forecasts and previous values but not actual results, so FYNX shows no actual rather than estimating one. The official figure is published by the statistics agency or central bank named in the release.' : 'Actual, forecast and previous are source-reported fields. A numerical surprise alone does not establish the market reaction.'));
      detail.append(el('p', '', 'Verified comparable history and measured market reactions are not supplied by this calendar feed.'));
      if (isGlobal(e)) detail.append(el('p', '', 'The scheduled time comes from the calendar feed. Confirm the time with the organizer.'));
      const actions = el('div', 'fc-detail-actions'), url = o.compact ? eventURL(e) : urlForEventID(fullEventID(e));
      if (officialDay(e)) {
        const notice = el('a', 'fc-chip', 'Destatis schedule notice ↗');
        notice.href = DE_CPI_NOTICE; notice.target = '_blank'; notice.rel = 'noopener noreferrer'; actions.append(notice);
      }
      if (canRemind(e, Date.now()) && e.estimated !== true) { const remind = el('button', 'fc-chip', 'Add reminder (.ics)'); remind.type = 'button'; remind.addEventListener('click', () => addOne(e)); actions.append(remind); }
      if (url && !o.compact) fullShare(actions, e.title, url);
      else if (url) { const share = el('button', 'fc-chip', 'Share event'); share.type = 'button'; share.addEventListener('click', async () => { try { if (navigator.share) await navigator.share({title: e.title, url}); else { await navigator.clipboard.writeText(url); expNote.textContent = 'Event link copied.'; } } catch (error) { if (error?.name !== 'AbortError') expNote.textContent = 'Sharing is unavailable. Copy this page’s address to share the event.'; } }); actions.append(share); }
      const releaseSource = phase(e) === 'Result not in feed' ? beaResultSource(e) : null;
      if (releaseSource) {
        const archive = el('a', 'fc-chip', 'Official releases in FYNX'); archive.href = '/news#official-sources';
        const original = el('a', 'fc-chip', releaseSource[0] + ' ↗'); original.href = releaseSource[1]; original.target = '_blank'; original.rel = 'noopener noreferrer';
        actions.append(archive, original);
        detail.append(el('p', '', 'Match the release date and reporting period before comparing the publisher’s figure with this schedule.'));
      }
      detail.append(actions);
      if (focusLink) actions.querySelector('[data-fc-share="link"]:not([hidden])')?.focus({preventScroll: true});
      const nextEvents = data.list.filter(row => eventKey(row) !== eventKey(e) && row.currency === e.currency && laterThan(row, e)).slice(0, 5);
      if (nextEvents.length) { detail.append(el('h3', '', 'Following this release')); for (const nextEvent of nextEvents) { const b = el('button', 'fc-detail-related', nextEvent.title + ' · ' + (officialDay(nextEvent) ? detailDate(nextEvent) + ' · Time unconfirmed' : new Date(nextEvent.time).toLocaleString())); b.type = 'button'; b.addEventListener('click', () => selectEvent(nextEvent)); detail.append(b); } }
      const follow = el('a', '', 'Follow market coverage in the FYNX newsroom ▸'); follow.href = '/news'; detail.append(follow);
      detail.append(el('p', 'fc-foot', `Source: ${data.source || 'Forex Factory via FYNX research'} · Checked ${Number.isFinite(Date.parse(data.updatedAt)) ? new Date(data.updatedAt).toLocaleString() : 'at an unknown time'}.`));
    }
    function fullShare(actions, title, url) {
      if (fullShareState?.url !== url) fullShareState = {url, mode: ''};
      const state = fullShareState;
      const share = el('button', 'fc-chip', 'Share event'); share.type = 'button';
      const note = el('span', 'fc-export-note'); note.setAttribute('role', 'status');
      const link = el('input', 'fc-search'); link.type = 'text'; link.readOnly = true; link.value = url;
      link.setAttribute('aria-label', 'Event link'); link.dataset.fcShare = 'link';
      state.paint = () => {
        link.hidden = state.mode !== 'manual';
        note.textContent = state.mode === 'manual' ? 'Select and copy the event link below.' : state.mode === 'copied' ? 'Event link copied.' : '';
      };
      state.paint();
      share.addEventListener('click', async () => {
        const attempt = {}; state.attempt = attempt;
        const finish = mode => {
          if (fullShareState !== state || state.attempt !== attempt) return;
          state.mode = mode; state.paint();
        };
        if (navigator.share) {
          try { await navigator.share({title, url}); finish(''); return; }
          catch (error) { if (error?.name === 'AbortError') return; }
        }
        if (fullShareState !== state || state.attempt !== attempt) return;
        try { await navigator.clipboard.writeText(url); finish('copied'); }
        catch { finish('manual'); }
      });
      actions.append(share, note, link);
    }
    function drawExport(rows) {
      const now = Date.now(); exportable = rows.filter(e => canRemind(e, now));
      expBtn.textContent = exportable.length ? `Add ${exportable.length} upcoming to calendar (.ics)` : 'No upcoming events to add';
      expBtn.disabled = !exportable.length; expBtn.title = 'Download the upcoming events shown below, with a 10-minute reminder for each release';
    }
    function renderControls() {
      const active = document.activeElement, focusKey = active && controls.contains(active) && active.dataset.fcKey;
      for (const g of [...controls.children]) if (g !== q && g !== exp) g.remove(); // never detach the search box: that would blur it
      if (q.parentNode !== controls) controls.append(q, exp);
      const group = (label, items, isOn, toggle) => { const g = el('div', 'fc-group'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', label); g.append(el('span', 'fc-glabel', label));
        for (const [k, text] of items) { const b = el('button', 'fc-chip' + (isOn(k) ? ' on' : ''), text); b.type = 'button'; b.dataset.fcKey = label + ':' + k; b.setAttribute('aria-pressed', String(isOn(k))); b.addEventListener('click', () => { toggle(k); save(); draw(); }); g.append(b); } controls.insertBefore(g, q); };
      group('Day', [['today', 'Today'], ['tomorrow', 'Tomorrow'], ['upcoming', 'Upcoming'], ['week', 'This week']], k => st.day === k, k => { st.day = k; });
      group('Importance', [['high', 'High'], ['medium', 'Medium'], ['low', 'Low'], ['holiday', 'Holidays']], k => st.imp.has(k), k => { st.imp.has(k) ? st.imp.delete(k) : st.imp.add(k); });
      const present = [...new Set(data.list.filter(e => !isGlobal(e)).map(e => e.currency))].sort((a, b) => (Object.keys(CCY).indexOf(a) + 99 * !CCY[a]) - (Object.keys(CCY).indexOf(b) + 99 * !CCY[b]));
      group('Currency', [['*', 'All'], ...present.map(c => [c, c])], k => k === '*' ? !st.ccy.size : st.ccy.has(k), k => { if (k === '*') st.ccy.clear(); else st.ccy.has(k) ? st.ccy.delete(k) : st.ccy.add(k); });
      if (focusKey) [...controls.querySelectorAll('.fc-chip')].find(b => b.dataset.fcKey === focusKey)?.focus({preventScroll: true}); // keyboard users stay on the chip they pressed
    }
    function drawNext() {
      next.replaceChildren(); const now = Date.now();
      const up = data.list.filter(e => !officialDay(e) && Date.parse(e.time) > now && (e.impact === 'high' || e.impact === 'medium') && (!st.ccy.size || st.ccy.has(e.currency)) && !isAllDay(e));
      const n = up.find(e => e.impact === 'high') || up[0]; if (!n) return;
      next.append(el('span', 'fc-next-k', 'NEXT ' + (n.impact === 'high' ? 'HIGH-IMPACT' : 'EVENT')), chip(n.currency), el('b', '', n.title), el('span', 'fc-next-t', `${until(Date.parse(n.time) - now)} · ${timeLabel(n.time)}`));
    }
    function drawList() {
      const focusRow = !o.compact && list.contains(document.activeElement) && eventFocusKey(document.activeElement);
      list.replaceChildren(); const now = Date.now();
      let rows = filtered();
      const savedSchedule = scheduleState(data, now) !== 'current';
      const savedEmpty = 'No matching events in the saved schedule. Check the calendar source for current releases.';
      if (!o.compact) {
        drawExport(rows);
        const summary = rows.length === 0 ? (savedSchedule ? savedEmpty : 'No events match these filters.')
          : rows.length === 1 ? '1 event matches these filters.' : `${rows.length} events match these filters.`;
        // Timer ticks redraw rows, but an unchanged count should not repeat its announcement.
        if (resultSummary.textContent !== summary) resultSummary.textContent = summary;
      }
      let recap = false;
      if (o.compact && !rows.length && st.day === 'upcoming') { // nothing left this week: show the latest releases instead of an empty box
        rows = data.list.filter(e => hasPassed(e, now) && st.imp.has(e.impact === 'other' ? 'low' : e.impact) && (!st.ccy.size || st.ccy.has(e.currency)) && !isAllDay(e)).slice(-o.limit); recap = rows.length > 0;
      }
      if (o.compact) rows = rows.slice(0, o.limit);
      if (recap) list.append(el('p', 'fc-recap', savedSchedule ? 'Past events from the saved schedule:' : 'No more important releases are scheduled until the next week’s calendar is published. Latest releases:'));
      if (!rows.length) {
        if (o.compact) list.append(el('p', 'fc-status', savedSchedule ? savedEmpty : 'No more high or medium importance releases scheduled this week.'));
        if (focusRow) restoreEventFocus(focusRow, true);
        return;
      }
      let last = '', firstUpcoming = null;
      for (const e of rows) {
        const dayOnly = officialDay(e), t = Date.parse(eventDayAnchor(e)), key = dayKey(t);
        if (key !== last) { list.append(el('div', 'fc-day', dayLabel(t))); last = key; }
        const past = hasPassed(e, now), allDay = isAllDay(e), timing = dayOnly ? 'Time unconfirmed' : timeLabel(e.time, allDay);
        const r = el('div', 'fc-row' + (past ? ' fc-past' : '') + (e.impact === 'high' ? ' fc-high' : '')); r.setAttribute('role', 'listitem');
        r.setAttribute('aria-label', `${timing}, ${CCY[e.currency]?.[0] || e.currency}, ${e.title}, ${IMPACT[e.impact]?.[1] || ''}${supplied(e.forecast) !== null ? ', forecast ' + e.forecast : ''}${supplied(e.previous) !== null ? ', previous ' + e.previous : ''}`);
        const when = el('div', 'fc-when'); when.append(el('time', '', timing)); when.lastChild.dateTime = dayOnly || e.time;
        if (!dayOnly) when.append(el('small', past ? 'fc-done' : 'fc-soon', past ? (allDay ? '' : rowStatus(e, now)) : until(t - now)));
        const what = el('div', 'fc-what'); const meta = el('div', 'fc-meta'); meta.append(chip(e.currency), bars(e.impact)); const title = el('button', 'fc-title fc-open-event', e.title); title.type = 'button'; markEvent(title, e, 'title'); title.addEventListener('click', () => selectEvent(e, title)); what.append(meta, title);
        const nums = el('div', 'fc-nums'); nums.append(value('Forecast', e.forecast), value('Previous', e.previous));
        // Results stay in FYNX: show the actual figure when the feed has it, otherwise open the event detail here.
        if ((past || (dayOnly && phase(e) === 'Result reported')) && !allDay) { if (phase(e) === 'Result reported') nums.append(value('Actual', e.actual)); else { const a = el('button', 'fc-actual', 'Result details ▸'); a.type = 'button'; a.title = 'Open this release in FYNX'; markEvent(a, e, 'result'); a.addEventListener('click', () => selectEvent(e, a)); nums.append(a); } }
        if (!o.compact && canRemind(e, now)) { const add = el('button', 'fc-add', '+ Calendar'); add.type = 'button'; markEvent(add, e, 'calendar'); add.setAttribute('aria-label', `Add ${e.currency} ${e.title} to your calendar (.ics)`); add.title = allDay ? 'Download this day as an all-day calendar event' : 'Download this release as a calendar event with a 10-minute reminder'; add.addEventListener('click', () => addOne(e)); nums.append(add); }
        r.append(when, what, nums); list.append(r);
        if (!past && !firstUpcoming) firstUpcoming = r;
      }
      if (focusRow) restoreEventFocus(focusRow, true);
      if (!o.compact && firstUpcoming && st.day === 'week' && !list.dataset.scrolled) { list.dataset.scrolled = '1'; requestAnimationFrame(() => { try { list.scrollTop = Math.max(0, firstUpcoming.offsetTop - list.offsetTop - 40); } catch {} }); }
    }
    function drawFreshness() {
      const state = scheduleState(data);
      const message = state === 'expired' ? 'This saved schedule has ended. The next week’s releases load here automatically as soon as the calendar refreshes.' : state === 'stale' ? 'Showing a saved economic calendar. Recent changes may not be included. Verify release times at the source.' : '';
      freshness.hidden = !message;
      if (freshness.textContent !== message) freshness.textContent = message;
    }
    function drawFoot() {
      drawFreshness();
      foot.replaceChildren();
      foot.append(`Times in your time zone (${Intl.DateTimeFormat().resolvedOptions().timeZone}). Schedule, forecasts and previous values from Forex Factory via FYNX research, last checked ${Number.isFinite(Date.parse(data.updatedAt)) ? new Date(data.updatedAt).toLocaleString() : 'at an unknown time'}. ${data.hasActuals ? 'Actual figures appear here as soon as the feed reports them.' : 'This feed does not include actual results; past releases are marked “Published”, and FYNX never shows an estimated figure as a result. Open Result details for the release summary.'}`);
      if (data.sourceURL && /^https:\/\//.test(data.sourceURL)) { const a = el('a', 'fc-source', 'Calendar source ↗'); a.href = data.sourceURL; a.target = '_blank'; a.rel = 'noopener'; foot.append(' ', a); }
    }
    function draw() { if (!data) return; renderControls(); drawNext(); drawList(); drawFoot(); drawDetail(); }
    async function refresh(force) {
      const d = await load(force); if (!alive) return;
      host.removeAttribute('aria-busy');
      if (!d) { if (!data) host.replaceChildren(el('p', 'fc-status', 'The economic calendar could not be loaded right now. Check back in a minute.')); return; }
      const first = !data;
      // Keep the public preview's list, next-event banner and coverage state currency-only.
      data = o.compact ? {...d, list: d.list.filter(e => !isGlobal(e)), nextWeek: (Array.isArray(d.nextWeek) ? d.nextWeek : []).filter(e => !isGlobal(e))} : d;
      if (first) {
        host.replaceChildren(); head.replaceChildren(next);
        if (!o.compact) head.append(controls);
        host.append(freshness, head, detail);
        if (!o.compact) host.append(resultSummary);
        host.append(list, foot);
      }
      draw();
    }
    refresh(false);
    const tick = setInterval(() => { if (!document.hidden && data) { drawFreshness(); drawNext(); drawList(); } }, 30000); // countdowns and "Released" flips
    const poll = setInterval(() => { if (!document.hidden) refresh(true); }, REFRESH_MS);
    const vis = () => { if (!document.hidden) refresh(false); }; document.addEventListener('visibilitychange', vis);
    const navigate = () => {
      if (o.compact) return;
      const hadFocus = detail.contains(document.activeElement);
      fullShareState = null; selectedID = requestedEvent(); drawDetail();
      if (!selectedID && hadFocus) restoreEventFocus(detailOpener, false);
    };
    window.addEventListener('popstate', navigate);
    return () => { alive = false; clearInterval(tick); clearInterval(poll); document.removeEventListener('visibilitychange', vis); window.removeEventListener('popstate', navigate); };
  }
  root.FynxCalendar = {mount, load, toICS, phase, comparison, eventURL};
})(window);
