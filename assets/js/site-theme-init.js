/* Run before page-specific scripts so the first render uses the saved theme. */
(() => {
  window.FynxPreferences = {
    getItem(key) { try { return localStorage.getItem(key); } catch { return null; } },
    setItem(key, value) { try { localStorage.setItem(key, value); } catch {} }
  };
  // Legacy controls remain inert for scripts that retain references to their IDs.
  const policy = document.createElement('style');
  policy.textContent = `:is([data-journal-theme],[data-fynx-theme-toggle],#themeToggle,#themeBtn,#theme-toggle,.theme-toggle,.theme-btn,.fynx-network-theme,.fynx-theme-toggle,[data-theme-control]):not(.profile-appearance-control):not(#appearance-theme):not([data-profile-appearance]):not(.appearance-theme):not(#appearance){display:none!important}`;
  document.head.appendChild(policy);
  // Capture early failures while the reporting script is still loading. Keep
  // only operation identifiers and codes, never exception messages or inputs.
  window.FynxMonitor ||= {
    report(category, operation, error) {
      const queue = window.__fynxMonitorQueue ||= [];
      if (queue.length < 12) queue.push([category, operation, {code: typeof error?.code === 'string' ? error.code : error?.name === 'TimeoutError' ? 'timeout' : error?.name === 'TypeError' ? 'network' : 'unknown'}]);
    },
    async track(category, operation, action) {
      try { return await action(); } catch (error) { window.FynxMonitor.report(category, operation, error); throw error; }
    }
  };
  const monitor = document.createElement('script');
  monitor.src = '/assets/js/monitoring.js?v=20261206-clean-urls-1';
  monitor.defer = true;
  document.head.appendChild(monitor);
  // FYNX Assistant (site help and market information from FYNX's own data) on every top-level page.
  // Embedded tool frames and pages that opt out with <body data-no-assistant> do not load it.
  let topLevel = false;
  try { topLevel = window.top === window.self; } catch {}
  if (topLevel && typeof document.addEventListener === 'function') {
    const startAssistant = () => {
      if (document.body?.hasAttribute('data-no-assistant') || window.FynxAssistant) return;
      const s = document.createElement('script'); s.src = '/assets/js/fynx-assistant.js?v=20261212-international-2'; s.defer = true; document.head.appendChild(s);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startAssistant, {once: true}); else startAssistant();
  }
  // One language choice translates every page (assets/js/site-translate.js; same picker and saved key as FYNX Funded).
  if (typeof document.createElement === 'function' && !window.FynxTranslate && !document.querySelector('script[data-site-translate]')) { const t = document.createElement('script'); t.src = '/assets/js/site-translate.js?v=20261212-international-1'; t.dataset.siteTranslate = '1'; (document.head || document.documentElement).appendChild(t); }
  // Reading tools on news stories: listen, text size, simple/full view, "How this affects you" (assets/js/reading-tools.js).
  if (typeof document.addEventListener === 'function') {
    const readingTools = () => {
      if (!document.querySelector('article.fx-article[data-intel-id], [data-news-reader]')) return;
      for (const [name, marker, src] of [
        ['reading-tools', 'readingTools', '/assets/js/reading-tools.js?v=20261211-reading-guide-1'],
        ['reading-guide', 'readingGuide', '/assets/js/reading-guide.js?v=20261211-reading-guide-1']
      ]) {
        if (document.querySelector('script[data-' + name + ']')) continue;
        const s = document.createElement('script');
        s.src = src;
        s.defer = true; s.dataset[marker] = '1'; document.head.appendChild(s);
      }
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', readingTools, {once: true}); else readingTools();
  }
  // "Continue your research" blocks become a clear set of next steps (assets/js/related-next.js) once the page is ready.
  if (typeof document.addEventListener === 'function') {
    const nextSteps = () => { if (!document.querySelector('.resource-related') || document.querySelector('script[data-related-next]')) return; const s = document.createElement('script'); s.src = '/assets/js/related-next.js?v=20261210-account-home-trader-1'; s.defer = true; s.dataset.relatedNext = '1'; document.head.appendChild(s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', nextSteps, {once: true}); else nextSteps();
  }
  // Long resource lists and product guides become compact, visual blocks (assets/js/page-polish.js).
  if (typeof document.addEventListener === 'function') {
    const polish = () => { if (!document.querySelector('.hub-directory, .product-seo-content') || document.querySelector('script[data-page-polish]')) return; const s = document.createElement('script'); s.src = '/assets/js/page-polish.js?v=20261211-polish-2'; s.defer = true; s.dataset.pagePolish = '1'; document.head.appendChild(s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', polish, {once: true}); else polish();
  }
  // Saved settings follow the FYNX account (saved-settings.js). Before this page reads any setting, apply the
  // account's copy cached on this device, so the first render already matches the user's other devices.
  // Rules: a value from the account is applied when it is newer than what this device last confirmed and this
  // device has no newer unsaved change of its own. Nothing is uploaded here.
  let signedInHint = false;
  try {
    const owner = localStorage.getItem('fynx.saved-settings.owner');
    signedInHint = !!owner || !!localStorage.getItem('fynx_auth_email');
    const cache = owner && JSON.parse(localStorage.getItem('fynx.account.sync.v1.' + owner) || 'null');
    if (cache && Array.isArray(cache.rows)) {
      const row = cache.rows.find(r => r && r.domain === 'preferences' && r.id === 'default' && !r.deleted);
      const keys = Object.assign({}, row?.data?.savedSettings?.keys);
      for (const m of cache.pending || []) if (m && m.domain === 'preferences' && m.id === 'default' && m.data?.savedSettings?.keys) Object.assign(keys, m.data.savedSettings.keys);
      const meta = JSON.parse(localStorage.getItem('fynx.saved-settings.meta') || 'null');
      if (meta && meta.v === 1 && meta.owner === owner && meta.t && meta.up && meta.h) {
        const hash = value => { if (value === null || value === undefined) return 'x'; let h = 0x811c9dc5; const s = String(value); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(36) + ':' + s.length; };
        let changed = false;
        for (const [k, r] of Object.entries(keys)) {
          if (!r || !Number.isFinite(r.t) || (r.v !== null && typeof r.v !== 'string') || k.length > 120) continue;
          if (!/^(fx-term-|fynx_progress_|fynx_quiz_|fynx_saved_)|^(fynx_theme|fynx-cal-filters|fynx:cot:saved-contract-codes:v1|fynx-edge-focus|fynx_sidebar_collapsed|fynx\.welcome\.seen|fynx_study_mode|fynx_intel_saved_v1|fynx_calendar_alerts|fynx\.saved-resources\.v1|fynx\.recent-resources\.v1|fynx_news_edition_v1|fynx-map-mode)$/.test(k) || /^fx-term-builder-(v1|tour):/.test(k)) continue;
          const known = meta.up[k] || 0, dirty = (meta.t[k] || 0) > known && !(meta.prov || {})[k];
          if (r.t <= known || dirty) continue;
          if (localStorage.getItem(k) !== r.v) { if (r.v === null) localStorage.removeItem(k); else localStorage.setItem(k, r.v); }
          meta.t[k] = r.t; meta.up[k] = r.t; meta.h[k] = hash(r.v); changed = true;
        }
        if (changed) localStorage.setItem('fynx.saved-settings.meta', JSON.stringify(meta));
      }
    }
  } catch {}
  // Keep this device's settings and the account in step (signed-in users; guests stay device-only).
  if (signedInHint && !document.querySelector('script[type="module"][src*="saved-settings"]')) {
    const load = () => { const s = document.createElement('script'); s.type = 'module'; s.src = '/assets/js/saved-settings.js?v=20261211-i18n-1'; document.head.appendChild(s); };
    if (document.readyState === 'complete') setTimeout(load, 0); else window.addEventListener('load', () => (window.requestIdleCallback || setTimeout)(load), {once: true});
  }
  // Charts, maps and other drawn visuals are pictures, not text: pressing and dragging on them (crosshair, drawing
  // tools, a quick double-click) must not turn them into a browser text selection, which paints the whole chart
  // and its axis labels grey-green as if it had been copied. Text, tables and numbers stay selectable.
  try {
    if (!document.getElementById('fynx-visuals-css')) {
      const st = document.createElement('style'); st.id = 'fynx-visuals-css';
      st.textContent = 'svg,svg *,canvas{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}img{-webkit-user-drag:none}.fx-chartwrap,.fx-chartwrap *,.hm-stage,.hm-stage *,.hm-fill,.hm-fill *,.fx-ql-chart,.fx-ql-chart *,.fx-ql-net,.fx-ql-net *,.fx-of-stage,.fx-of-stage *,[class*=chart]:has(>svg,>canvas),[class*=chart]:has(>svg,>canvas) *{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}';
      document.head.appendChild(st);
    }
  } catch {}
  let theme = 'light';
  try {
    const saved = localStorage.getItem('fynx_theme');
    if (saved === 'light' || saved === 'dark') theme = saved;
  } catch {}
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  document.documentElement.style.backgroundColor = theme === 'light' ? '#ffffff' : '#0b0c0c';
})();
