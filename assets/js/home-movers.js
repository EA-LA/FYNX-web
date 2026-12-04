/* FYNX home · Market movers. Reads the published terminal-data/movers.json (built every
   15 minutes by scripts/refresh-scanner.cjs from Nasdaq's public screener and CoinGecko).
   Nothing here is estimated: rows show only what the snapshot carries, with its as-of time. */
(function () {
  'use strict';
  const URL_ = 'https://raw.githubusercontent.com/EA-LA/FYNX-web/terminal-data/movers.json';
  const TABS = [
    ['gainers', 'Gainers', 'Large caps ($10B+) with the biggest gain on the session'],
    ['losers', 'Losers', 'Large caps ($10B+) with the biggest decline on the session'],
    ['active', 'Most traded', 'US stocks with the highest dollar volume'],
    ['crypto', 'Crypto', 'Top-100 coins by market cap, ranked by 24h move (stablecoins excluded)'],
    ['aiUnder3', 'AI under $3', 'AI-theme stocks priced at $3 or less with 500k+ shares traded']
  ];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num = v => typeof v === 'number' && isFinite(v);
  function price(v) { if (!num(v)) return '—'; if (v > 0 && v < 0.01) return v.toPrecision(3); const d = v >= 1000 ? 0 : v >= 1 ? 2 : 4; return v.toLocaleString('en-US', {minimumFractionDigits: d, maximumFractionDigits: d}); }
  function big(v) { if (!num(v)) return ''; const a = Math.abs(v); return a >= 1e12 ? (v/1e12).toFixed(2)+'T' : a >= 1e9 ? (v/1e9).toFixed(1)+'B' : a >= 1e6 ? (v/1e6).toFixed(1)+'M' : a >= 1e3 ? (v/1e3).toFixed(0)+'K' : String(Math.round(v)); }
  function ago(iso) { const t = Date.parse(iso); if (!Number.isFinite(t) || t <= 0 || t > Date.now() + 300000) return ''; const m = Math.round((Date.now()-t)/60000); return m < 1 ? 'just now' : m < 60 ? m+' min ago' : m < 1440 ? Math.round(m/60)+' h ago' : new Date(t).toLocaleDateString([], {month:'short', day:'numeric'}); }
  // Snapshot creation time is not an exchange trade timestamp. Never label old or
  // unverified snapshots as current, even when the JSON request itself succeeds.
  function freshness(iso) {
    const time = Date.parse(iso);
    if (!Number.isFinite(time) || time <= 0 || time > Date.now() + 300000)
      return {label:'Snapshot time unverified', stale:true};
    return Date.now() - time > 45 * 60000
      ? {label:'Older snapshot', stale:true}
      : {label:'Recent snapshot', stale:false};
  }
  // Keep prior verified prices when a new snapshot lacks a credible source time.
  function verifiedTime(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(iso)) return false;
    const time = Date.parse(iso);
    return Number.isFinite(time) && time > 0 && time <= Date.now() + 300000;
  }
  function usableMover(row) {
    return row && typeof row === 'object' && typeof row.symbol === 'string' &&
      row.symbol.trim().length > 0 && row.symbol.length <= 40 &&
      num(row.price) && row.price > 0 && num(row.changePct);
  }
  function style() {
    if (document.getElementById('fx-movers-style')) return;
    const st = document.createElement('style'); st.id = 'fx-movers-style';
    st.textContent = '.fx-movers{margin-top:18px;padding-top:16px;border-top:1px solid var(--terminal-line,rgba(127,127,127,.25))}'
      + '.fx-movers-head{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px;margin-bottom:10px}.fx-movers-head h2{margin:0;font-size:15px;letter-spacing:-.01em;display:flex;align-items:center;gap:8px}'
      + '.fx-movers-head a{font-size:12px;text-decoration:none;color:inherit;opacity:.8}.fx-movers-head a:hover{opacity:1;text-decoration:underline}@media (pointer:coarse){.fx-movers-head a{display:inline-flex;align-items:center;min-height:44px;padding:0 2px}}'
      + '.fx-movers-actions{display:flex;align-items:center;flex-wrap:wrap;gap:8px;min-width:0}.fx-movers-refresh{min-height:44px;border:1px solid var(--terminal-line,rgba(127,127,127,.3));border-radius:6px;background:transparent;color:inherit;padding:0 10px;font:inherit;font-size:12px;cursor:pointer}.fx-movers-refresh:focus-visible{outline:2px solid currentColor;outline-offset:2px}.fx-movers-refresh[aria-disabled=true]{opacity:.6;cursor:wait}'
      + '.fx-live{width:7px;height:7px;border-radius:50%;background:currentColor;opacity:.65}'
      + '.fx-movers-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin-bottom:8px}.fx-movers-tabs::-webkit-scrollbar{display:none}'
      + '.fx-movers-tabs button{flex:0 0 auto;font-family:inherit;font-weight:700;font-size:11px;line-height:1;letter-spacing:.02em;padding:0 14px;min-height:44px;border-radius:999px;border:1px solid var(--terminal-line,rgba(127,127,127,.3));background:transparent;color:inherit;cursor:pointer}'
      + '.fx-movers-tabs button[aria-selected=true]{background:rgba(127,127,127,.24);border-color:currentColor;color:inherit}.fx-movers-tabs button:focus-visible{outline:2px solid currentColor;outline-offset:2px}'
      + '.fx-movers-desc{font-size:11px;opacity:.7;margin:0 0 6px}'
      + '.fx-mv{display:grid;grid-template-columns:30px minmax(0,1fr) auto auto;align-items:center;gap:10px;padding:8px 4px;border-bottom:1px solid var(--terminal-line,rgba(127,127,127,.18));text-decoration:none;color:inherit;border-radius:6px;transition:background .15s}'
      + '.fx-mv:hover{background:rgba(127,127,127,.08)}.fx-mv:last-child{border-bottom:0}'
      + '.fx-mv-logo{width:30px;height:30px;border-radius:8px;display:grid;place-items:center;font:800 10px/1 "IBM Plex Mono",ui-monospace,monospace;background:rgba(31,90,63,.12);color:#1f5a3f}'
      + '.fx-mv-up .fx-mv-logo{background:rgba(18,122,72,.12);color:#127a48}.fx-mv-down .fx-mv-logo{background:rgba(196,40,40,.11);color:#c42828}'
      + '.fx-mv-id{min-width:0}.fx-mv-id b{display:block;font:800 13px/1.2 "IBM Plex Mono",ui-monospace,monospace}.fx-mv-id span{display:block;font-size:11px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '.fx-mv-px{font:600 12px "IBM Plex Mono",ui-monospace,monospace;text-align:right}.fx-mv-px small{display:block;font-size:10px;opacity:.6;font-weight:500}'
      + '.fx-mv-ch{min-width:66px;text-align:center;font:800 12px "IBM Plex Mono",ui-monospace,monospace;padding:5px 7px;border-radius:6px}'
      + '.fx-mv-up .fx-mv-ch{background:rgba(18,122,72,.12);color:#127a48}.fx-mv-down .fx-mv-ch{background:rgba(196,40,40,.11);color:#c42828}'
      + '.fx-movers-foot{font-size:10px;opacity:.65;margin:8px 0 0}'
      + '.fx-mv-skel{height:44px;border-radius:6px;margin:4px 0;background:linear-gradient(100deg,rgba(127,127,127,.10) 30%,rgba(127,127,127,.2) 50%,rgba(127,127,127,.10) 70%);background-size:300% 100%;animation:fynx-photo-wait 1.4s ease-in-out infinite}'
      + '@keyframes fynx-photo-wait{0%{background-position:100% 0}100%{background-position:0 0}}'
      + '.fx-live.is-stale{opacity:.3}'
      + '.fx-movers-error{font-size:12px;line-height:1.6;opacity:.85;padding:12px 4px}.fx-movers-retry{border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;padding:7px 12px;margin-left:8px;min-height:44px;cursor:pointer;font:inherit}'
      + '.fx-movers-retry[aria-disabled=true]{opacity:.5;cursor:wait}'
      + '@media (prefers-reduced-motion:reduce){.fx-live,.fx-mv-skel{animation:none}}';
    document.head.append(st);
  }
  let data = null, tab = 'gainers', loadFailed = false, loading = false;
  let partialFailure = {stocks:false,crypto:false};
  function row(r, kind) {
    const ch = r.changePct, cls = num(ch) ? (ch > 0 ? 'fx-mv-up' : ch < 0 ? 'fx-mv-down' : '') : '';
    const sym = String(r.symbol || ''), open = kind === 'crypto' ? (r.open || sym + '-USD') : sym;
    const extra = kind === 'active' ? (num(r.volume) && num(r.price) ? '$' + big(r.volume * r.price) + ' traded' : '') : kind === 'crypto' ? (num(r.marketCap) ? 'Cap $' + big(r.marketCap) : '') : kind === 'aiUnder3' ? (num(r.volume) ? big(r.volume) + ' sh' : '') : (num(r.marketCap) ? 'Cap $' + big(r.marketCap) : '');
    return '<a class="fx-mv ' + cls + '" href="/terminal.html?sym=' + encodeURIComponent(open) + '" title="Open ' + esc(sym) + ' in FYNX Terminal">'
      + '<span class="fx-mv-logo" aria-hidden="true">' + esc(sym.replace(/-USD$/,'').replace(/[^A-Za-z0-9]/g,'').slice(0, 4)) + '</span>'
      + '<span class="fx-mv-id"><b>' + esc(sym.replace(/-USD$/,'')) + '</b><span>' + esc(r.name || '') + '</span></span>'
      + '<span class="fx-mv-px">' + (kind === 'crypto' ? '$' : '') + price(r.price) + (extra ? '<small>' + esc(extra) + '</small>' : '') + '</span>'
      + '<span class="fx-mv-ch">' + (num(ch) ? (ch > 0 ? '+' : '') + ch.toFixed(2) + '%' : '—') + '</span></a>';
  }
  // Scheduled refreshes replace rows. Keep a keyboard user's instrument or
  // retry action focused, falling back to the stable panel if it disappears.
  function replaceBody(body, html) {
    const active = document.activeElement;
    const wasInside = active && active !== body && body.contains(active);
    const href = wasInside && active.matches('a.fx-mv') ? active.getAttribute('href') : null;
    const wasRetry = wasInside && active.matches('[data-movers-retry]');
    body.innerHTML = html;
    if (!wasInside) return;
    const replacement = href !== null
      ? Array.from(body.querySelectorAll('a.fx-mv')).find(link => link.getAttribute('href') === href)
      : wasRetry ? body.querySelector('[data-movers-retry]') : null;
    (replacement || body).focus({preventScroll:true});
  }
  function retryMarkup() {
    return '<button type="button" class="fx-movers-retry" data-movers-retry' +
      (loading ? ' aria-disabled="true">Retrying…' : '>Retry') + '</button>';
  }
  function render(host) {
    const meta = TABS.find(t => t[0] === tab), list = (data && Array.isArray(data[tab]) ? data[tab] : []).filter(usableMover).slice(0, 6);
    host.querySelectorAll('.fx-movers-tabs button').forEach(b => { const selected = b.dataset.tab === tab; b.setAttribute('aria-selected', String(selected)); b.tabIndex = selected ? 0 : -1; });
    host.querySelector('.fx-movers-body').setAttribute('aria-labelledby', 'fx-movers-tab-' + tab);
    const body = host.querySelector('.fx-movers-body');
    const cryptoTab = tab === 'crypto';
    const asOf = data ? (cryptoTab ? data.cryptoAsOf : data.stocksAsOf) : null;
    const quality = freshness(asOf);
    const sourceFailed = cryptoTab ? partialFailure.crypto : partialFailure.stocks;
    const showingPrior = loadFailed || sourceFailed;
    const indicator = host.querySelector('.fx-live');
    indicator?.classList.toggle('is-stale', showingPrior || quality.stale);
    indicator?.setAttribute('title', !data || !verifiedTime(asOf) ? 'Snapshot unavailable' : showingPrior ? 'Update unavailable; previous snapshot' : quality.label);
    // A verified stock snapshot must not unlock unverified crypto (or vice versa).
    if (!data || !verifiedTime(asOf)) {
      const label = !data ? 'Market' : cryptoTab ? 'Crypto' : 'Stock';
      replaceBody(body, (loadFailed || data)
        ? '<p class="fx-movers-error" role="status">' + label + ' movers are temporarily unavailable. No market prices are estimated. ' + retryMarkup() + '</p>'
        : '<p class="fx-movers-desc" role="status">Loading market movers…</p>' + '<div class="fx-mv-skel" aria-hidden="true"></div>'.repeat(5));
      return;
    }
    const src = cryptoTab ? 'CoinGecko' : 'Nasdaq screener';
    // Recovery is source-specific: keep a healthy feed current while its peer fails.
    const peerFailure = !loadFailed && !sourceFailed && (cryptoTab ? partialFailure.stocks : partialFailure.crypto);
    replaceBody(body, '<p class="fx-movers-desc">' + esc(meta[2]) + '</p>'
      + (list.length ? list.map(r => row(r, tab)).join('') : '<p class="fx-movers-desc">No verified movers are available for this category. Open the scanner for additional coverage.</p>')
      + '<p class="fx-movers-foot"><span class="fx-movers-quality" role="status">' + esc(quality.label) + '</span> · Source: ' + src + (ago(asOf) ? ' · as of ' + esc(ago(asOf)) : '') + ' · Stock data may be delayed. Not a recommendation.'
      + (showingPrior ? ' <span role="status">Update failed. Showing the previous snapshot.</span> ' + retryMarkup() + '' : peerFailure ? ' <span role="status">Update failed for ' + (cryptoTab ? 'stock' : 'crypto') + ' movers. This snapshot remains verified.</span> ' + retryMarkup() + '' : '') + '</p>');
  }
  async function load(host) {
    if (loading) return;
    loading = true;
    const refresh = host.querySelector('[data-movers-refresh]');
    refresh.setAttribute('aria-disabled', 'true');
    refresh.textContent = 'Refreshing…';
    const retry = host.querySelector('[data-movers-retry]');
    if (retry) {
      retry.setAttribute('aria-disabled', 'true');
      retry.textContent = 'Retrying…';
    }
    // Keep the widget usable in webviews without AbortController and bound
    // the full request, including response-body parsing, to the same timeout.
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timeout;
    try {
      const request = (async () => {
        const options = controller ? {cache: 'no-store', signal: controller.signal} : {cache: 'no-store'};
        const res = await fetch(URL_ + '?t=' + Math.floor(Date.now() / 300000), options);
        if (!res.ok) throw new Error(res.status);
        return res.json();
      })();
      const j = await Promise.race([
        request,
        new Promise((_, reject) => {
          timeout = setTimeout(() => {
            if (controller) controller.abort();
            reject(new Error('Market movers request timed out'));
          }, 12000);
        })
      ]);
      const stockKeys = ['gainers', 'losers', 'active', 'aiUnder3'];
      // A cached or out-of-order response must not replace a newer verified snapshot.
      const notOlder = (incoming, retained) => !verifiedTime(retained) || Date.parse(incoming) >= Date.parse(retained);
      const validStocks = verifiedTime(j?.stocksAsOf) && stockKeys.every(key => Array.isArray(j[key])) && notOlder(j.stocksAsOf, data?.stocksAsOf);
      const validCrypto = verifiedTime(j?.cryptoAsOf) && Array.isArray(j?.crypto) && notOlder(j.cryptoAsOf, data?.cryptoAsOf);
      if (!validStocks && !validCrypto) throw new Error('unverified snapshot');
      const previous = data;
      const keepStocks = !validStocks && previous && verifiedTime(previous.stocksAsOf);
      const keepCrypto = !validCrypto && previous && verifiedTime(previous.cryptoAsOf);
      data = {
        stocksAsOf: validStocks ? j.stocksAsOf : keepStocks ? previous.stocksAsOf : null,
        cryptoAsOf: validCrypto ? j.cryptoAsOf : keepCrypto ? previous.cryptoAsOf : null,
        ...Object.fromEntries(stockKeys.map(key => [key, validStocks ? j[key] : keepStocks ? previous[key] : []])),
        crypto: validCrypto ? j.crypto : keepCrypto ? previous.crypto : []
      };
      partialFailure = {stocks: !validStocks, crypto: !validCrypto};
      loadFailed = false;
      host.hidden = false;
    } catch (_) {
      // Keep already sourced rows visible, and always provide recovery from a first-load failure.
      loadFailed = true;
    } finally {
      clearTimeout(timeout);
      loading = false;
      refresh.setAttribute('aria-disabled', 'false');
      refresh.textContent = 'Refresh snapshot';
      render(host);
    }
  }
  function init() {
    const anchor = document.getElementById('homeSecondaryStories'); if (!anchor || document.querySelector('.fx-movers')) return;
    style();
    const host = document.createElement('section'); host.className = 'fx-movers'; host.setAttribute('aria-labelledby', 'fx-movers-title');
    host.innerHTML = '<div class="fx-movers-head"><h2 id="fx-movers-title"><span class="fx-live" aria-hidden="true"></span>Market movers</h2><div class="fx-movers-actions"><button type="button" class="fx-movers-refresh" data-movers-refresh aria-controls="fx-movers-panel" aria-disabled="false" title="Check for a newly published market snapshot">Refresh snapshot</button><a href="/terminal.html#scan">Full scanner →</a></div></div>'
      + '<div class="fx-movers-tabs" role="tablist" aria-label="Market mover categories">' + TABS.map(t => '<button type="button" role="tab" id="fx-movers-tab-' + t[0] + '" aria-controls="fx-movers-panel" tabindex="-1" data-tab="' + t[0] + '" aria-selected="false">' + t[1] + '</button>').join('') + '</div>'
      + '<div class="fx-movers-body" id="fx-movers-panel" role="tabpanel" aria-labelledby="fx-movers-tab-gainers" tabindex="0"></div>';
    anchor.after(host);
    const tablist = host.querySelector('.fx-movers-tabs');
    tablist.addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (!b) return; tab = b.dataset.tab; render(host); });
    tablist.addEventListener('keydown', e => {
      if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) return;
      const focused = e.target.closest('button[data-tab]');
      if (!focused) return;
      const buttons = Array.from(tablist.querySelectorAll('button[data-tab]'));
      const index = buttons.indexOf(focused);
      if (index < 0) return;
      e.preventDefault();
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 :
        (index + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length;
      buttons[next].click();
      buttons[next].focus();
    });
    host.addEventListener('click', e => {
      const action = e.target.closest('[data-movers-retry], [data-movers-refresh]');
      if (!action || loading) return;
      load(host);
    });
    render(host); load(host);
    setInterval(() => { if (!document.hidden) load(host); }, 5 * 60 * 1000);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
