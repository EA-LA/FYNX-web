/* Page polish (2026-12-11): long text blocks at the end of pages become compact and visual.
   1. "Research resources" directories (.hub-directory) become icon tiles; the first eight show, the rest open on demand.
   2. Product guides (.product-seo-content) show only their title, intro and FAQ questions until "Show full guide" is pressed.
   Everything stays in the page (links, text and headings are moved, never removed), so readers without JavaScript and
   search engines see the same content. Nothing is tracked or saved. */
(function () {
  'use strict';
  if (window.__fynxPagePolish) return; window.__fynxPagePolish = true;
  const NS = 'http://www.w3.org/2000/svg';
  // Simple line icons (24px grid), picked by words in each resource title.
  const ICONS = [
    [/cftc|positioning|commitments/i, 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2'],
    [/calendar|event/i, 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4'],
    [/volatility|atr|risk/i, 'M2 12h4l3-8 4 16 3-8h6'],
    [/indicator|technical|pattern|chart/i, 'M3 17l5-6 4 3 7-9 M3 21h18'],
    [/heatmap|map/i, 'M3 3h8v8H3z M13 3h8v5h-8z M13 10h8v11h-8z M3 13h8v8H3z'],
    [/energy|oil|gas/i, 'M13 2L4 14h7l-1 8 9-12h-7z'],
    [/technology|ai\b|chip/i, 'M7 7h10v10H7z M10 2v5 M14 2v5 M10 17v5 M14 17v5 M2 10h5 M2 14h5 M17 10h5 M17 14h5'],
    [/politic|policy|government/i, 'M3 21h18 M5 21V10 M19 21V10 M9 21V10 M15 21V10 M2 10l10-7 10 7z'],
    [/econom|macro|rates|central bank/i, 'M3 21h18 M6 17v-5 M11 17V8 M16 17v-7 M21 5l-6 4-4-2-8 5'],
    [/finance|bank/i, 'M3 10l9-6 9 6 M5 10v9 M19 10v9 M9 10v9 M15 10v9 M3 21h18'],
    [/industr|compan|supply/i, 'M2 21V11l6 4V11l6 4V7l8 4v10z'],
    [/world|global/i, 'M12 3a9 9 0 100 18 9 9 0 000-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18'],
    [/news|headline/i, 'M4 5h13v14H5a1 1 0 01-1-1z M17 9h3v9a1 1 0 01-1 1h-2 M7 9h7 M7 12h7 M7 15h4'],
    [/practice|challenge|progress|quiz|learn/i, 'M12 3l2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.9z'],
    [/liquidity|spread|bid/i, 'M12 3s7 7.5 7 12a7 7 0 01-14 0c0-4.5 7-12 7-12z'],
    [/correlation|matrix/i, 'M4 4h6v6H4z M14 4h6v6h-6z M4 14h6v6H4z M14 14h6v6h-6z'],
    [/historical|history/i, 'M12 7v5l3 2 M3.5 12a8.5 8.5 0 102.5-6 M3 3v4h4'],
    [/your |personal|follow/i, 'M12 12a4 4 0 100-8 4 4 0 000 8z M4 21a8 8 0 0116 0'],
    [/crypto|bitcoin|coin/i, 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z M9.5 9h4a2 2 0 010 4h-4z M9.5 13h4.5a2 2 0 010 4H9.5z M9.5 7.5v11'],
    [/forex|currenc|fx /i, 'M4 8h13l-3-3 M20 16H7l3 3']
  ];
  const DEFAULT_ICON = 'M4 4h16v16H4z M8 9h8 M8 13h8 M8 17h5';
  function icon(title) {
    const d = (ICONS.find(([rx]) => rx.test(title)) || [null, DEFAULT_ICON])[1];
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
    const path = document.createElementNS(NS, 'path'); path.setAttribute('d', d);
    svg.append(path); return svg;
  }
  function directories() {
    document.querySelectorAll('.hub-directory:not([data-polished])').forEach(section => {
      const list = section.querySelector('.hub-directory-links'); if (!list) return;
      section.dataset.polished = '1'; section.classList.add('pp-directory');
      const links = [...list.querySelectorAll(':scope > a')];
      links.forEach((a, i) => {
        const title = a.querySelector('strong')?.textContent || a.textContent;
        const badge = document.createElement('span'); badge.className = 'pp-icon'; badge.append(icon(title));
        a.prepend(badge); a.classList.add('pp-tile');
        if (i >= 8) a.classList.add('pp-extra');
      });
      if (links.length > 8) {
        list.classList.add('pp-collapsed');
        const more = document.createElement('button'); more.type = 'button'; more.className = 'pp-more';
        more.setAttribute('aria-expanded', 'false');
        const label = open => (open ? 'Show fewer resources' : 'Show all ' + links.length + ' resources');
        more.textContent = label(false);
        more.addEventListener('click', () => {
          const open = list.classList.toggle('pp-collapsed') === false;
          more.setAttribute('aria-expanded', String(open)); more.textContent = label(open);
          if (open) links[8]?.focus({preventScroll: true});
        });
        list.after(more);
      }
    });
  }
  function guides() {
    // Compact guide: the title, the one-line intro and the FAQ questions (already folded) stay visible; the longer
    // prose sections and related links open with "Show full guide".
    document.querySelectorAll('.product-seo-content:not([data-polished])').forEach(section => {
      section.dataset.polished = '1'; section.classList.add('pp-compact');
      const extra = [...section.children].filter(n => !(n.tagName === 'H2' && n === section.firstElementChild) && !(n.tagName === 'P' && n === section.children[1]) && !n.querySelector('details'));
      if (!extra.length) return;
      extra.forEach(n => n.classList.add('pp-extra-guide'));
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'pp-guide-toggle';
      toggle.setAttribute('aria-expanded', 'false'); toggle.textContent = 'Show full guide';
      toggle.addEventListener('click', () => {
        const open = section.classList.toggle('pp-open');
        toggle.setAttribute('aria-expanded', String(open)); toggle.textContent = open ? 'Show less' : 'Show full guide';
      });
      section.append(toggle);
    });
  }
  function run() { try { directories(); } catch (_) {} try { guides(); } catch (_) {} }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run, {once: true}); else run();
})();
