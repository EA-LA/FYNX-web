/* FYNX auto-refresh. Manual "Refresh" buttons get a status chip ("Next check m:ss"), not an "Auto-updating" claim:
   the chip describes the schedule, while each section labels its own data as live, delayed, reference or manual (audit L6).
   Buttons marked data-no-auto-refresh (manual-entry tools, weekly reports) are never clicked automatically.
   every page section that had a refresh control now updates itself every 10 minutes while the
   page is visible, and immediately when you come back to a tab that has gone stale.
   The original buttons remain visible so each section keeps its own manual refresh logic. */
(function () {
  'use strict';
  if (window.__fynxAutoRefresh) return; window.__fynxAutoRefresh = true;
  const EVERY = 15 * 60 * 1000;
  // News sections refresh by themselves every 15 minutes (the feeds' own cadence) with no button or countdown:
  // a reader should never have to press Refresh to see the latest stories.
  const NEWS_EVERY = 15 * 60 * 1000;
  const SILENT = '[data-newsroom-refresh],[data-news-refresh],[data-release-refresh],[data-your-refresh],[data-reader-refresh],#homeBriefingRefresh,#refreshNewsBtn,#landingNewsRefresh';
  let nextNews = Date.now() + NEWS_EVERY, lastNews = Date.now();
  const SELECT = [
    '[data-newsroom-refresh]', '[data-news-refresh]', '[data-release-refresh]', '[data-your-refresh]', '[data-reader-refresh]',
    '#homeBriefingRefresh', '#refresh-portfolio', '#refresh-heatmap', '#refreshData', '#md-refresh', '#sentimentRefresh',
    '#refreshNewsBtn', '#refreshBtn', '#cotRefresh', '#retryVix', '#loadData', '#check-alerts'
  ].join(',');
  const SKIP = '#billing-refresh,#refresh-verification,#refreshCloudReminders,#loadSaved,[data-media-reset],[data-no-auto-refresh],form [type=submit]';
  const TEXT = /^\s*[↻⟳]?\s*(refresh|check now)(\s+(now|data|quotes|marks|coverage|report|observation|headlines|news|prices))?\s*[↻⟳]?\s*$/i;
  let next = Date.now() + EVERY, last = Date.now();
  const chips = new Map(); // refresh button -> its countdown

  function style() {
    if (document.getElementById('fx-auto-style')) return;
    const st = document.createElement('style'); st.id = 'fx-auto-style';
    st.textContent = '.fx-auto{display:inline-flex;align-items:center;gap:7px;padding:6px 11px;border-radius:999px;border:1px solid rgba(31,90,63,.25);background:rgba(31,90,63,.06);color:#1f5a3f;font:600 11px/1.2 "IBM Plex Mono",ui-monospace,SFMono-Regular,Menlo,monospace;letter-spacing:.02em;white-space:nowrap;vertical-align:middle;max-width:100%;min-width:0;box-sizing:border-box;overflow:hidden;text-overflow:ellipsis;flex-shrink:1}'
      + '.fx-auto[hidden]{display:none}'
      + '.fx-auto-silent{display:none!important}'
      + '.fx-auto i{width:7px;height:7px;border-radius:50%;background:#1f8a5a;flex:0 0 auto;animation:fx-auto-pulse 2s infinite}'
      + '.fx-auto.is-updating i{background:#d08a00}'
      + '@keyframes fx-auto-pulse{0%{box-shadow:0 0 0 0 rgba(31,138,90,.5)}70%{box-shadow:0 0 0 7px rgba(31,138,90,0)}100%{box-shadow:0 0 0 0 rgba(31,138,90,0)}}'
      + 'html[data-theme=dark] .fx-auto,body.dark-mode .fx-auto,[data-fynx-terminal] .terminal-dark .fx-auto{color:#7fd3a6;border-color:rgba(127,211,166,.3);background:rgba(127,211,166,.07)}'
      + '@media (prefers-reduced-motion:reduce){.fx-auto i{animation:none}}'
      // [site-qa] run 112: on phones the chip sits beside its button in rows that do not wrap (News release archive, newsroom headings, Notifications) and was squeezed to "Ne". Let those rows wrap so the chip keeps its width.
      + '@media (max-width:600px){:has(> [data-fx-auto] + .fx-auto){flex-wrap:wrap;row-gap:8px}.fx-auto{flex-shrink:0}}';
    document.head.append(st);
  }
  function mmss(ms) { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function paint() {
    const left = next - Date.now();
    chips.forEach((chip, button) => {
      if (!button.isConnected || !chip.isConnected || button.nextElementSibling !== chip) return;
      // A reused toolbar button can temporarily cease to be a refresh action.
      chip.hidden = excluded(button) || !matchesRefresh(button);
      if (chip.hidden || chip.classList.contains('is-updating')) return;
      chip.lastChild.textContent = 'Next check ' + mmss(left);
    });
  }
  function excluded(button) {
    // The HTML button type defaults to submit, including controls associated
    // with a form outside their own DOM subtree via the form attribute.
    if (button.form && button.type === 'submit') return true;
    return Boolean(button.closest(SKIP) || button.closest('.fp-menu, [data-company-products], nav, dialog'));
  }
  function matchesRefresh(button) {
    return button.matches(SELECT) || (button.tagName === 'BUTTON' && TEXT.test(button.textContent || ''));
  }
  function eligible(button) {
    if (!(button instanceof HTMLElement) || button.dataset.fxAuto) return false;
    return !excluded(button) && matchesRefresh(button);
  }
  const silent = button => button.matches(SILENT);
  function adopt(button) {
    if (silent(button)) { button.dataset.fxAuto = 'silent'; button.classList.add('fx-auto-silent'); button.setAttribute('aria-hidden', 'true'); button.tabIndex = -1; return; }
    // Automatic updates must not remove the user's immediate Refresh/Retry action.
    // A failed request should never force someone to wait for the next 10-minute tick.
    button.dataset.fxAuto = '1';
    // The second-by-second countdown is visual-only, not a repeated screen-reader announcement.
    const chip = document.createElement('span'); chip.className = 'fx-auto'; chip.setAttribute('aria-hidden', 'true');
    chip.title = 'FYNX checks this section’s source again every 10 minutes while the page is open. The data is only as current as its source: see the time and source shown with it (live, delayed or reference).';
    chip.append(document.createElement('i'), document.createTextNode(''));
    button.after(chip); chips.set(button, chip); paint();
  }
  function scan(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.matches && eligible(root)) adopt(root);
    root.querySelectorAll('button').forEach(b => { if (eligible(b)) adopt(b); });
  }
  // Dynamic sections can replace a button without removing its sibling chip,
  // or move the button to a different toolbar. Keep the countdown attached
  // only to its owning control and release detached elements promptly.
  function reconcile() {
    const reattach = [];
    chips.forEach((chip, button) => {
      if (button.isConnected && chip.isConnected && button.nextElementSibling === chip) return;
      chips.delete(button);
      chip.remove();
      delete button.dataset.fxAuto;
      if (button.isConnected) reattach.push(button);
    });
    reattach.forEach(button => { if (eligible(button)) adopt(button); });
  }
  // Do not fire actions in inactive tabs, collapsed panels, or disabled form groups.
  // They may contain loaded-but-hidden widgets whose refresh handlers have side effects.
  // Check at click time so a panel becoming visible can refresh on the next cycle.
  function canAutoRefresh(button) {
    if (!button.isConnected || excluded(button) || !matchesRefresh(button) || button.matches(':disabled') || button.getAttribute('aria-disabled') === 'true') return false;
    // A silent news control is hidden on purpose; only its section has to be visible.
    for (let element = button.dataset.fxAuto === 'silent' ? button.parentElement : button; element; element = element.parentElement) {
      if (element.hasAttribute('hidden') || element.hasAttribute('inert') || element.getAttribute('aria-hidden') === 'true') return false;
      // A closed native disclosure hides all but its first direct summary, even
      // when computed display/visibility on the descendants still look visible.
      if (element.tagName === 'DETAILS' && !element.open) {
        const summary = Array.from(element.children).find(child => child.tagName === 'SUMMARY');
        if (!summary || !summary.contains(button)) return false;
      }
      const style = window.getComputedStyle(element);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    }
    return true;
  }
  function run(news = false) {
    if (news) { lastNews = Date.now(); nextNews = lastNews + NEWS_EVERY; }
    else { last = Date.now(); next = last + EVERY; }
    document.querySelectorAll('[data-fx-auto]').forEach(button => {
      if ((button.dataset.fxAuto === 'silent') !== news) return;
      if (!canAutoRefresh(button)) return;
      const chip = button.nextElementSibling && button.nextElementSibling.classList.contains('fx-auto') ? button.nextElementSibling : null;
      if (chip) { chip.classList.add('is-updating'); chip.lastChild.textContent = 'Checking…'; setTimeout(() => { chip.classList.remove('is-updating'); paint(); }, 2500); }
      try { button.click(); } catch (_) {}
    });
    paint();
  }
  function init() {
    style(); scan(document.body);
    new MutationObserver(list => {
      // A toolbar can reuse an existing button, changing its label from a
      // loading or unrelated action to Refresh without inserting an element.
      // Inspect only the affected button, ignoring countdown text mutations.
      const structural = list.some(m => [...m.addedNodes, ...m.removedNodes].some(n => n.nodeType === 1));
      if (structural) reconcile();
      list.forEach(m => {
        const target = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        const button = target && target.closest('button');
        if (button && button.isConnected && eligible(button)) adopt(button);
        m.addedNodes.forEach(n => { if (n.nodeType === 1 && n.isConnected) scan(n); });
      });
    }).observe(document.body, {
      childList: true, characterData: true, subtree: true, attributes: true,
      // Explicit refresh markers can be attached after a toolbar is mounted.
      // Observe only selector attributes, not countdown or unrelated UI changes.
      attributeFilter: ['id', 'data-newsroom-refresh', 'data-news-refresh',
        'data-release-refresh', 'data-your-refresh', 'data-reader-refresh']
    });
    setInterval(() => { if (document.hidden) return; if (Date.now() >= nextNews) run(true); if (Date.now() >= next) run(); else paint(); }, 1000);
    // A background news refresh finished after the page painted from its saved copy: redraw the news sections once.
    let redraw = 0; window.addEventListener('fynx:news-updated', () => { clearTimeout(redraw); redraw = setTimeout(() => { if (!document.hidden) run(true); }, 400); });
    document.addEventListener('visibilitychange', () => { if (document.hidden) return; if (Date.now() - lastNews >= NEWS_EVERY) run(true); if (Date.now() - last >= EVERY) run(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
