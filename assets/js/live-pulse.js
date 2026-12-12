/* FYNX live pulse: a slim market strip (index, rates, FX, commodities, crypto) with 30-day
   sparklines, placed at the top of a page's <main>. Reads terminal-data/pulse.json, published
   every 15 minutes from the same delayed Yahoo Finance chart data the Terminal uses.
   If the snapshot cannot be read the strip is simply not shown: no placeholder numbers. */
(function () {
  'use strict';
  const SRC = 'https://raw.githubusercontent.com/EA-LA/FYNX-web/terminal-data/pulse.json';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = v => typeof v === 'number' && isFinite(v);
  function fmt(sym, v) {
    if (!num(v)) return '—';
    const d = /=X$/.test(sym) ? (v < 20 ? 4 : 2) : sym === '^TNX' || sym === '^VIX' ? 2 : v >= 1000 ? 0 : 2;
    return v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}) + (sym === '^TNX' ? '%' : '');
  }
  function spark(values, up) {
    // Malformed upstream sparkline arrays must never generate NaN/Infinity SVG paths.
    if (!Array.isArray(values) || values.length < 2 || values.length > 365 || !values.every(num)) return '';
    const min = Math.min(...values), max = Math.max(...values), span = max - min || 1, n = values.length - 1;
    const pts = values.map((v, i) => (i / n * 60).toFixed(1) + ',' + (18 - (v - min) / span * 16).toFixed(1)).join(' ');
    return '<svg class="lp-spark" viewBox="0 0 60 20" preserveAspectRatio="none" aria-hidden="true"><polyline points="' + pts + '" class="' + (up ? 'lp-up' : 'lp-down') + '"/></svg>';
  }
  function style() {
    if (document.getElementById('lp-style')) return;
    const st = document.createElement('style'); st.id = 'lp-style';
    st.textContent = '.lp-strip{position:relative;display:flex;align-items:stretch;gap:0;margin:0 0 18px;border:1px solid rgba(127,127,127,.22);border-radius:12px;overflow:hidden;background:rgba(127,127,127,.04)}'
      + '.lp-tag{flex:0 0 auto;display:flex;align-items:center;gap:7px;padding:0 14px;font:800 10px/1 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase;border-right:1px solid rgba(127,127,127,.22);background:rgba(127,127,127,.07);color:inherit}'
      + '.lp-dot{width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.5}'
      + '.lp-viewport{flex:1 1 auto;overflow:hidden;-webkit-mask-image:linear-gradient(90deg,transparent,#000 24px,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(90deg,transparent,#000 24px,#000 calc(100% - 24px),transparent)}'
      + '.lp-track{display:flex;width:max-content;animation:lp-scroll var(--lp-dur,60s) linear infinite}.lp-strip:hover .lp-track,.lp-strip:focus-within .lp-track{animation-play-state:paused}'
      + '@keyframes lp-scroll{from{transform:translateX(0)}to{transform:translateX(-50%)}}'
      + '.lp-item{display:flex;align-items:center;gap:9px;padding:9px 16px;border-right:1px solid rgba(127,127,127,.14);text-decoration:none;color:inherit;white-space:nowrap}.lp-item:hover{background:rgba(127,127,127,.08)}'
      + '.lp-name{font-size:11px;font-weight:700;opacity:.75}.lp-px{font:700 12px "IBM Plex Mono",ui-monospace,monospace}.lp-ch{font:800 11px "IBM Plex Mono",ui-monospace,monospace}'
      + '.lp-age{border:1px solid rgba(127,127,127,.3);border-radius:4px;padding:2px 4px;font:700 9px/1.1 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.03em}'
      + '.lp-pos{color:#127a48}.lp-neg{color:#c42828}'
      + '.lp-spark{width:52px;height:18px}.lp-spark polyline{fill:none;stroke-width:1.5;vector-effect:non-scaling-stroke}.lp-spark .lp-up{stroke:#127a48}.lp-spark .lp-down{stroke:#c42828}'
      + '.lp-asof{flex:0 0 auto;display:flex;align-items:center;padding:0 12px;font-size:10px;opacity:.6;border-left:1px solid rgba(127,127,127,.22)}'
      + '.lp-tag-txt{display:grid;gap:3px}.lp-tag-sub{display:none;font:600 8px/1 "IBM Plex Mono",ui-monospace,monospace;letter-spacing:.08em;opacity:.75}'
      + '.lp-feedback{display:flex;align-items:center;flex:1 1 200px;gap:10px;flex-wrap:wrap;padding:6px 12px;font:600 11px/1.4 "IBM Plex Mono",ui-monospace,monospace;min-width:0}'
      + '.lp-feedback-text{flex:1 1 150px}.lp-retry{min-height:44px;min-width:60px;padding:7px 12px;border:1px solid currentColor;border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}.lp-retry:disabled{opacity:.5;cursor:wait}.lp-retry:focus-visible{outline:2px solid currentColor;outline-offset:2px}'
      + '.lp-strip.is-stale .lp-feedback{flex-basis:100%;border-top:1px solid rgba(127,127,127,.22)}.lp-feedback[hidden],.lp-viewport[hidden],.lp-asof[hidden]{display:none!important}'
      + '@media (max-width:640px){.lp-asof{display:none}.lp-tag-sub{display:block}.lp-tag{padding:0 10px}.lp-item{padding:8px 12px}}'
      + '@media (pointer:coarse){.lp-item{min-height:44px}}'
      + '@media (prefers-reduced-motion:reduce){.lp-track{animation:none}.lp-viewport{overflow-x:auto}.lp-dot{animation:none}}';
    document.head.append(st);
  }
  // A successful download is not proof of a fresh market quote. This feed
  // is a delayed snapshot; reject invalid and implausibly future timestamps.
  const MAX_SNAPSHOT_AGE = 45 * 60000;
  const FUTURE_SKEW_ALLOWANCE = 5 * 60000;
  function ago(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '';
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    return m < 1 ? 'just now' : m < 60 ? m + ' min ago'
      : m < 1440 ? Math.round(m / 60) + ' h ago'
      : new Date(t).toLocaleDateString([], {month: 'short', day: 'numeric'});
  }
  function snapshotStatus(iso, upstreamStale = false) {
    const timestamp = typeof iso === 'string' ? Date.parse(iso) : NaN;
    const age = Date.now() - timestamp;
    if (!Number.isFinite(timestamp) || age < -FUTURE_SKEW_ALLOWANCE) {
      return { label: 'Unverified', detail: 'Snapshot time unverified', stale: true };
    }
    const ageLabel = ago(iso);
    if (upstreamStale) return { label: 'Stale', detail: 'Stale snapshot · ' + ageLabel, stale: true };
    if (age > MAX_SNAPSHOT_AGE) return { label: 'Older', detail: 'Older snapshot · ' + ageLabel, stale: true };
    return { label: 'Delayed', detail: 'Delayed snapshot · ' + ageLabel, stale: false };
  }
  function render(strip, data) {
    // A successful HTTP response does not verify when the quotes were collected.
    // Retain the last good snapshot on malformed or implausibly future source times.
    if (snapshotStatus(data?.generatedAt).label === 'Unverified') throw new Error('Market source time is unverified');
    const snapshotAt = Date.parse(data.generatedAt);
    const rawItems = Array.isArray(data?.items) ? data.items : [];
    // A newly generated feed is not proof that each underlying market price is current.
    // Reject unverifiable or future-dated observations, preserving other sourced quotes.
    const quoteTime = i => typeof i?.asOf === 'string' ? Date.parse(i.asOf) : NaN;
    // One canonical quote per instrument: when the page's market ticker (FynxTerminalData, refreshed every 15 minutes)
    // has a newer quote for the same symbol, the strip shows that one instead of its 15-minute snapshot, so the
    // same page never shows two different EUR/USD prices.
    const canon = canonical?.quotes || {};
    const merged = rawItems.map(i => {
      const c = i && canon[i.symbol];
      if (!c || !num(c.price) || !(Date.parse(c.asOf) > quoteTime(i))) return i;
      return {...i, price: c.price, changePercent: num(c.changePercent) ? c.changePercent : i.changePercent, asOf: c.asOf, stale: false, canonical: true};
    });
    const items = merged.filter(i => i && num(i.price) &&
      typeof i.symbol === 'string' && !!i.symbol.trim() &&
      typeof i.label === 'string' && !!i.label.trim() &&
      Number.isFinite(quoteTime(i)) &&
      quoteTime(i) <= Math.max(Math.min(Date.now(), snapshotAt), i.canonical ? Date.now() : 0) + FUTURE_SKEW_ALLOWANCE);
    if (!items.length) throw new Error('No verified market quote times');
    const partial = items.length !== rawItems.length;
    // A stale batch flag applies to the batch's original observation, not to a
    // newer separately sourced canonical quote from the Terminal ticker.
    const olderQuote = i => i.stale === true || (!i.canonical && data.stale === true) ||
      Date.now() - quoteTime(i) > MAX_SNAPSHOT_AGE;
    const olderCount = items.filter(olderQuote).length;
    const html = items.map(i => {
      const ch = i.changePercent, cls = num(ch) ? (ch >= 0 ? 'lp-pos' : 'lp-neg') : '';
      const s = Array.isArray(i.spark) && i.spark.length <= 365 && i.spark.every(num) ? i.spark : [];
      const up = s.length > 1 ? s[s.length - 1] >= s[0] : (ch || 0) >= 0;
      const trendLabel = s.length > 1 ? ' · 30-day trend' : '';
      const asOf = new Date(quoteTime(i)).toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
      const ageNote = i.canonical ? 'Same quote as the market ticker' : olderQuote(i) ? 'Older sourced quote' : 'Delayed sourced quote';
      return '<a class="lp-item" href="/terminal?sym=' + encodeURIComponent(i.symbol) + '" title="' + esc(i.label) + trendLabel + ' · ' + ageNote + ' as of ' + esc(asOf) + ' · open in FYNX Terminal">'
        + '<span class="lp-name">' + esc(i.label) + '</span><span class="lp-px">' + fmt(i.symbol, i.price) + '</span>'
        + '<span class="lp-ch ' + cls + '">' + (num(ch) ? (ch > 0 ? '+' : '') + ch.toFixed(2) + '%' : '') + '</span>'
        + (olderQuote(i) ? '<span class="lp-age">Older</span>' : '') + spark(s, up) + '</a>';
    }).join('');
    const track = strip.querySelector('.lp-track');
    // A quote refresh replaces the links. Keep keyboard users on the same
    // instrument rather than dropping focus back to the document body.
    const active = document.activeElement;
    const focusedHref = active && track.contains(active) && active.matches('.lp-item:not([aria-hidden="true"])')
      ? active.getAttribute('href') : null;
    track.innerHTML = html + html.replace(/<a /g, '<a tabindex="-1" aria-hidden="true" ');
    if (focusedHref !== null) {
      const next = Array.from(track.querySelectorAll('.lp-item:not([aria-hidden="true"])'))
        .find(link => link.getAttribute('href') === focusedHref);
      // If the instrument disappeared, retain a meaningful position in the
      // document without silently focusing a different market.
      if (!next) strip.setAttribute('tabindex', '-1');
      (next || strip).focus({preventScroll: true});
    }
    track.style.setProperty('--lp-dur', Math.max(40, items.length * 5) + 's');
    lastSourceAt = data.generatedAt;
    const state = snapshotStatus(data.generatedAt, data.stale === true || items.some(i => i.stale === true));
    strip.classList.remove('is-error');
    strip.classList.toggle('is-stale', state.stale || olderCount > 0 || partial);
    strip.querySelector('.lp-tag-sub').textContent = partial ? 'Partial' : olderCount && !state.stale ? 'Older quotes' : state.label;
    strip.querySelector('.lp-asof').textContent =
      (partial ? 'Some quote timestamps could not be verified. ' : '') +
      (olderCount ? olderCount + ' quote' + (olderCount === 1 ? '' : 's') + ' older than 45 minutes or marked stale. ' : '') +
      state.detail;
    strip.querySelector('.lp-viewport').hidden = false;
    strip.querySelector('.lp-asof').hidden = false;
    strip.querySelector('.lp-feedback').hidden = true;
    strip.hidden = false;
  }
  let pending = null, lastSourceAt = null, lastData = null, lastStrip = null, canonical = null;
  document.addEventListener('fynx:terminal-quotes', e => {
    canonical = e.detail && e.detail.status !== 'unavailable' ? e.detail : null;
    // A ticker event is not a successful refresh of this snapshot. Keep the
    // failure notice and Retry available until this strip's own request succeeds.
    if (lastData && lastStrip?.isConnected && lastStrip.querySelector('.lp-feedback').hidden) {
      try { render(lastStrip, lastData); } catch (_) {}
    }
  });
  async function load(strip) {
    // An initial offline request must not permanently remove the pulse.
    if (pending || !strip.isConnected) return;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    pending = true;
    const retry = strip.querySelector('.lp-retry');
    retry.disabled = true;
    let timeout;
    try {
      // Bound the complete response, including a stalled JSON body or a
      // WebView where abort is unavailable or not honored by the transport.
      const data = await Promise.race([
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            reject(new Error('Market source timed out'));
            if (controller) controller.abort();
          }, 12000);
        }),
        (async () => {
          const res = await fetch(SRC + '?t=' + Math.floor(Date.now() / 300000), {
            cache: 'no-store', ...(controller ? {signal: controller.signal} : {})
          });
          if (!res.ok) throw new Error('Market source unavailable');
          return res.json();
        })()
      ]);
      render(strip, data); lastData = data; lastStrip = strip;
    } catch (_) {
      const previous = !!strip.querySelector('.lp-item');
      strip.classList.toggle('is-error', !previous);
      strip.classList.add('is-stale');
      strip.querySelector('.lp-tag-sub').textContent = previous ? 'Stale' : 'Unavailable';
      strip.querySelector('.lp-viewport').hidden = !previous;
      strip.querySelector('.lp-asof').hidden = !previous;
      if (previous) strip.querySelector('.lp-asof').textContent = snapshotStatus(lastSourceAt, true).detail;
      strip.querySelector('.lp-feedback-text').textContent = previous
        ? 'Update failed. Showing the last sourced snapshot.'
        : 'Market pulse unavailable. No prices are estimated.';
      strip.querySelector('.lp-feedback').hidden = false;
      strip.hidden = false;
    } finally {
      clearTimeout(timeout);
      pending = null;
      retry.disabled = false;
    }
  }
  function init() {
    if (document.querySelector('.lp-strip')) return;
    const host = document.querySelector('[data-live-pulse]'), crumb = document.querySelector('.resource-wayfinding'), main = document.querySelector('main');
    if (!host && !crumb && !main) return;
    style();
    const strip = document.createElement('section'); strip.className = 'lp-strip'; strip.hidden = true; strip.setAttribute('aria-label', 'Delayed market snapshots, not live quotes');
    strip.innerHTML = '<span class="lp-tag"><span class="lp-dot" aria-hidden="true"></span><span class="lp-tag-txt">Markets<span class="lp-tag-sub">Delayed</span></span></span><div class="lp-viewport"><div class="lp-track"></div></div><span class="lp-asof"></span><div class="lp-feedback" role="status" hidden><span class="lp-feedback-text"></span><button class="lp-retry" type="button">Retry</button></div>';
    if (host) host.prepend(strip); else if (crumb) crumb.after(strip); else main.prepend(strip);
    strip.querySelector('.lp-retry').addEventListener('click', () => load(strip));
    load(strip);
    setInterval(() => { if (!document.hidden && strip.isConnected) load(strip); }, 15 * 60 * 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
