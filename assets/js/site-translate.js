/* FYNX site translation. One language choice translates every FYNX Finance World page, including news, stories and
 * content that loads later. The picker matches FYNX Funded (same 50 languages, same saved key "fynx-lang"), so a
 * reader's language follows them between FYNX sites. Text is translated in the browser by Google's website translator;
 * prices, tickers, symbols, code and form values are marked "notranslate" first so no number, symbol or input is
 * altered. English needs nothing and loads nothing. ?lang=xx in a link opens the page in that language. */
(function () {
  'use strict';
  if (window.FynxTranslate) return;
  const KEY = 'fynx-lang';
  const LANGS = [
    ['en', 'English', '🇬🇧'], ['es', 'Español', '🇪🇸'], ['fr', 'Français', '🇫🇷'], ['de', 'Deutsch', '🇩🇪'], ['it', 'Italiano', '🇮🇹'], ['pt', 'Português', '🇧🇷'],
    ['nl', 'Nederlands', '🇳🇱'], ['sv', 'Svenska', '🇸🇪'], ['no', 'Norsk', '🇳🇴'], ['da', 'Dansk', '🇩🇰'], ['fi', 'Suomi', '🇫🇮'], ['pl', 'Polski', '🇵🇱'],
    ['cs', 'Čeština', '🇨🇿'], ['sk', 'Slovenčina', '🇸🇰'], ['hu', 'Magyar', '🇭🇺'], ['ro', 'Română', '🇷🇴'], ['bg', 'Български', '🇧🇬'], ['el', 'Ελληνικά', '🇬🇷'],
    ['tr', 'Türkçe', '🇹🇷'], ['ru', 'Русский', '🇷🇺'], ['uk', 'Українська', '🇺🇦'], ['ar', 'العربية', '🇸🇦'], ['he', 'עברית', '🇮🇱'], ['fa', 'فارسی', '🇮🇷'],
    ['hi', 'हिन्दी', '🇮🇳'], ['ur', 'اردو', '🇵🇰'], ['bn', 'বাংলা', '🇧🇩'], ['ta', 'தமிழ்', '🇮🇳'], ['te', 'తెలుగు', '🇮🇳'], ['mr', 'मराठी', '🇮🇳'],
    ['pa', 'ਪੰਜਾਬੀ', '🇮🇳'], ['gu', 'ગુજરાતી', '🇮🇳'], ['vi', 'Tiếng Việt', '🇻🇳'], ['th', 'ไทย', '🇹🇭'], ['id', 'Bahasa Indonesia', '🇮🇩'], ['ms', 'Bahasa Melayu', '🇲🇾'],
    ['fil', 'Filipino', '🇵🇭'], ['zh-CN', '中文 (简体)', '🇨🇳'], ['zh-TW', '中文 (繁體)', '🇹🇼'], ['ja', '日本語', '🇯🇵'], ['ko', '한국어', '🇰🇷'], ['sw', 'Kiswahili', '🇰🇪'],
    ['zu', 'isiZulu', '🇿🇦'], ['af', 'Afrikaans', '🇿🇦'], ['am', 'አማርኛ', '🇪🇹'], ['ha', 'Hausa', '🇳🇬'], ['yo', 'Yorùbá', '🇳🇬'], ['ig', 'Igbo', '🇳🇬'], ['so', 'Soomaali', '🇸🇴']
  ].map(([code, name, flag]) => ({code, name, flag}));
  // Google's codes differ for a few languages.
  const GOOGLE = {he: 'iw', fil: 'tl'};
  const byCode = c => LANGS.find(l => l.code.toLowerCase() === String(c || '').toLowerCase()) || null;
  const store = {get() { try { return localStorage.getItem(KEY); } catch { return null; } }, set(v) { try { v === 'en' ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, v); } catch {} }};

  // A ?lang= link wins and is remembered; otherwise the saved choice. Default English.
  let lang = 'en';
  try { const q = new URLSearchParams(location.search).get('lang'); if (q && byCode(q)) { lang = byCode(q).code; store.set(lang); } else if (byCode(store.get())) lang = byCode(store.get()).code; } catch {}

  const host = location.hostname.replace(/^www\./, '');
  function setCookie(value) {
    const expire = value ? '' : ';expires=Thu, 01 Jan 1970 00:00:00 GMT';
    const v = value ? `/en/${value}` : '';
    document.cookie = `googtrans=${v};path=/${expire}`;
    if (host.includes('.')) { document.cookie = `googtrans=${v};path=/;domain=.${host}${expire}`; document.cookie = `googtrans=${v};path=/;domain=${location.hostname}${expire}`; }
  }

  /* Numbers, prices, tickers, code and inputs never go through translation. Runs before the translator and again
     whenever new content arrives, so live quotes and news cards keep their exact figures. */
  const PROTECT = ['code', 'pre', 'kbd', 'samp', 'script', 'style', 'svg', 'canvas', 'input', 'textarea', 'select', 'time',
    '[data-symbol]', '[data-price]', '[data-quote]', '[data-ticker]', '[data-no-translate]', '.mono', '[class*="ticker"]', '[class*="price"]',
    '[class*="quote"]', '[class*="-num"]', '[class*="numeric"]', '[class*="symbol"]', '.terminal-up', '.terminal-down', '.fx-wordmark', '.company-wordmark',
    '.fynx-lang', '.fynx-lang-pop'].join(',');
  function protect(root) {
    try {
      const scope = root && root.querySelectorAll ? root : document;
      if (scope.matches && scope.matches(PROTECT)) scope.classList.add('notranslate');
      scope.querySelectorAll(PROTECT).forEach(n => { if (!n.classList.contains('notranslate')) { n.classList.add('notranslate'); n.setAttribute('translate', 'no'); } });
    } catch {}
  }


  const CSS = `
.fynx-lang{position:relative;display:inline-flex;align-items:center;font:600 12px/1 Inter,system-ui,sans-serif}
.fynx-lang-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 9px;border:1px solid rgba(148,163,184,.35);border-radius:8px;background:transparent;color:inherit;cursor:pointer;font:inherit;letter-spacing:.04em}
.fynx-lang-btn:hover,.fynx-lang-btn[aria-expanded=true]{border-color:#f59e0b;color:#f59e0b}
.fynx-lang-btn:focus-visible,.fynx-lang-opt:focus-visible{outline:2px solid #f59e0b;outline-offset:2px}
.fynx-lang-flag{font-size:15px;line-height:1}.fynx-lang-caret{font-size:9px;opacity:.7}
.fynx-lang-pop{position:fixed;z-index:2147483000;box-sizing:border-box;width:264px;max-width:calc(100vw - 24px);padding:8px;border:1px solid rgba(148,163,184,.28);border-radius:12px;background:#0b1220;color:#e5e7eb;box-shadow:0 18px 48px rgba(0,0,0,.45);text-align:left}
html body .fynx-lang-pop input.fynx-lang-search{box-sizing:border-box!important;display:block!important;width:100%!important;height:36px!important;min-height:0!important;margin:0 0 6px!important;padding:0 10px!important;border:1px solid rgba(148,163,184,.3)!important;border-radius:8px!important;background:#111a2c!important;color:#e5e7eb!important;font:500 14px Inter,system-ui,sans-serif!important;box-shadow:none!important}
@media (max-width:640px){html body .fynx-lang-pop input.fynx-lang-search{font-size:16px!important}}
.fynx-lang-list{max-height:300px;overflow:auto;overscroll-behavior:contain}
.fynx-lang-opt{display:flex;align-items:center;gap:10px;width:100%;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:inherit;cursor:pointer;font:500 13px Inter,system-ui,sans-serif;text-align:left}
.fynx-lang-opt:hover,.fynx-lang-opt:focus{background:rgba(245,158,11,.12)}
.fynx-lang-opt[aria-selected=true]{color:#f59e0b}.fynx-lang-opt b{flex:1;font-weight:500}.fynx-lang-opt i{font-style:normal}
.fynx-lang-note,.fynx-lang-none{margin:6px 4px 2px;color:#94a3b8;font:500 11px/1.4 Inter,system-ui,sans-serif}
.fynx-lang-float{position:fixed;right:16px;bottom:16px;z-index:2147482000}
.fynx-lang-float .fynx-lang-btn{height:36px;background:#0b1220;color:#e5e7eb;box-shadow:0 8px 24px rgba(0,0,0,.35)}
html:not([data-theme=dark]) .fynx-lang-pop{background:#fff;color:#0f172a;border-color:#e2e8f0}
html:not([data-theme=dark]) body .fynx-lang-pop input.fynx-lang-search{background:#f8fafc!important;color:#0f172a!important;border-color:#e2e8f0!important}
@media (max-width:640px){.fynx-lang-bar .fynx-lang-caret{display:none}}
.fynx-lang-term{flex:0 0 auto;margin:0 4px}.fx-mhead .fynx-lang-term{margin:0 8px 0 auto}.fynx-lang-term .fynx-lang-btn{height:24px;padding:0 7px;border-radius:4px;font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
@media (max-width:900px){header.fx-top>.fynx-lang-term .fynx-lang-code,header.fx-top>.fynx-lang-term .fynx-lang-caret{display:none}header.fx-top>.fynx-lang-term .fynx-lang-btn{padding:0 5px}}.fx-mhead .fynx-lang-term .fynx-lang-btn{height:32px;padding:0 10px}
html.fynx-translated body{top:0!important;position:static!important}
html.fynx-translated iframe.skiptranslate,html.fynx-translated .goog-te-banner-frame,#goog-gt-tt,.goog-te-balloon-frame,#fynx-gt{display:none!important}
html.fynx-translated font[style]{background:none!important;box-shadow:none!important}
html.fynx-translated .VIpgJd-yAWNEb-VIpgJd-fmcmS-sn54Q{background:none!important;box-shadow:none!important}`;
  function addStyle() { if (document.getElementById('fynx-lang-css')) return; const st = document.createElement('style'); st.id = 'fynx-lang-css'; st.textContent = CSS; (document.head || document.documentElement).appendChild(st); }

  let engineLoading = false;
  function startEngine() {
    if (lang === 'en' || engineLoading) return;
    engineLoading = true;
    protect(document);
    try {
      new MutationObserver(list => { for (const m of list) for (const n of m.addedNodes) if (n.nodeType === 1) protect(n); }).observe(document.documentElement, {childList: true, subtree: true});
    } catch {}
    const holder = document.createElement('div'); holder.id = 'fynx-gt'; holder.hidden = true; holder.className = 'notranslate'; document.body.appendChild(holder);
    window.fynxGoogleTranslateInit = function () {
      try {
        /* global google */
        new google.translate.TranslateElement({pageLanguage: 'en', autoDisplay: false, layout: 0}, 'fynx-gt');
        document.documentElement.setAttribute('lang', lang);
        document.documentElement.classList.add('fynx-translated');
        markReady('ready');
      } catch { markReady('failed'); }
    };
    const s = document.createElement('script');
    s.src = 'https://translate.google.com/translate_a/element.js?cb=fynxGoogleTranslateInit';
    s.async = true; s.onerror = () => markReady('failed');
    document.head.appendChild(s);
    setTimeout(() => { if (status === 'loading') markReady('failed'); }, 15000);
  }

  let status = lang === 'en' ? 'idle' : 'loading';
  const listeners = new Set();
  function markReady(next) { status = next; listeners.forEach(fn => { try { fn(status); } catch {} }); }

  function choose(code) {
    const next = byCode(code); if (!next) return;
    store.set(next.code);
    if (next.code === lang) return;
    // Switching to English, or between languages, reloads once so every component renders fresh in the new language.
    setCookie(next.code === 'en' ? null : (GOOGLE[next.code] || next.code));
    try { const u = new URL(location.href); if (u.searchParams.has('lang')) { u.searchParams.delete('lang'); history.replaceState(null, '', u); } } catch {}
    location.reload();
  }

  /* Picker: same behaviour as FYNX Funded (flag + code, searchable list of 50 languages). */
  function picker(variant) {
    const cur = byCode(lang) || LANGS[0];
    const wrap = document.createElement('div'); wrap.className = 'fynx-lang notranslate fynx-lang-' + variant; wrap.setAttribute('translate', 'no');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'fynx-lang-btn';
    btn.setAttribute('aria-haspopup', 'listbox'); btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-label', 'Language: ' + cur.name);
    btn.innerHTML = '<span class="fynx-lang-flag" aria-hidden="true"></span><span class="fynx-lang-code"></span><span class="fynx-lang-caret" aria-hidden="true">▾</span>';
    btn.querySelector('.fynx-lang-flag').textContent = cur.flag; btn.querySelector('.fynx-lang-code').textContent = cur.code.toUpperCase();
    const pop = document.createElement('div'); pop.className = 'fynx-lang-pop notranslate'; pop.hidden = true;
    const search = document.createElement('input'); search.type = 'search'; search.className = 'fynx-lang-search'; search.placeholder = 'Search language…'; search.setAttribute('aria-label', 'Search language'); search.autocomplete = 'off';
    const list = document.createElement('div'); list.className = 'fynx-lang-list'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Languages');
    const note = document.createElement('p'); note.className = 'fynx-lang-note';
    const paintNote = () => { note.textContent = status === 'failed' ? 'Translation could not load on this network. The page stays in English.' : lang === 'en' ? 'Pages, news and tools translate automatically. Prices and symbols stay exact.' : 'Machine translation. Prices, symbols and numbers are never changed.'; };
    listeners.add(paintNote); paintNote();
    const fill = () => {
      const q = search.value.trim().toLowerCase(); list.replaceChildren();
      for (const l of LANGS.filter(l => !q || l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q))) {
        const o = document.createElement('button'); o.type = 'button'; o.className = 'fynx-lang-opt'; o.setAttribute('role', 'option'); o.setAttribute('aria-selected', String(l.code === lang)); o.lang = l.code;
        o.innerHTML = '<span aria-hidden="true"></span><b></b><i aria-hidden="true"></i>';
        o.children[0].textContent = l.flag; o.children[1].textContent = l.name; o.children[2].textContent = l.code === lang ? '✓' : '';
        o.addEventListener('click', () => { close(); choose(l.code); });
        list.append(o);
      }
      if (!list.children.length) { const p = document.createElement('p'); p.className = 'fynx-lang-none'; p.textContent = 'No language matches.'; list.append(p); }
    };
    const place = () => {
      const r = btn.getBoundingClientRect(), w = Math.min(264, innerWidth - 24);
      pop.style.width = w + 'px';
      pop.style.left = Math.max(12, Math.min(innerWidth - w - 12, r.right - w)) + 'px';
      const below = innerHeight - r.bottom, up = below < 260 && r.top > below;
      pop.style.top = up ? '' : (r.bottom + 8) + 'px'; pop.style.bottom = up ? (innerHeight - r.top + 8) + 'px' : '';
      pop.querySelector('.fynx-lang-list').style.maxHeight = Math.max(140, Math.min(300, (up ? r.top : below) - 110)) + 'px';
    };
    addEventListener('resize', () => { if (!pop.hidden) place(); });
    addEventListener('scroll', () => { if (!pop.hidden) place(); }, {passive: true});
    const open = () => { if (!pop.isConnected) document.body.append(pop); place(); pop.hidden = false; btn.setAttribute('aria-expanded', 'true'); search.value = ''; fill(); setTimeout(() => search.focus(), 0); };
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', e => { e.stopPropagation(); pop.hidden ? open() : close(); });
    search.addEventListener('input', fill);
    search.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); btn.focus(); } if (e.key === 'Enter') { const f = list.querySelector('.fynx-lang-opt'); if (f) f.click(); } if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('.fynx-lang-opt')?.focus(); } });
    list.addEventListener('keydown', e => { const items = [...list.querySelectorAll('.fynx-lang-opt')], i = items.indexOf(document.activeElement); if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)]?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (i <= 0 ? search : items[i - 1]).focus(); } if (e.key === 'Escape') { close(); btn.focus(); } });
    document.addEventListener('click', e => { if (!wrap.contains(e.target) && !pop.contains(e.target)) close(); });
    pop.append(search, list, note); wrap.append(btn);
    return wrap;
  }

  function mount() {
    if (document.querySelector('.fynx-lang')) return true;
    const actions = document.querySelector('.terminal-utility-actions');
    if (actions) { actions.append(picker('bar')); return true; }
    const exit = document.getElementById('fx-classic');   // FYNX Terminal top bar
    if (exit && exit.parentNode) {
      // Terminal: beside Exit on desktop; on phones the header keeps only its essentials, so the picker sits in the
      // menu sheet's title row (terminal/phone.js builds that sheet) and moves back when the screen widens.
      const t = picker('term'), mq = matchMedia('(max-width:760px)');
      const place = () => { const head = document.querySelector('#fx-msheet .fx-mhead'), x = document.getElementById('fx-classic');
        if (mq.matches && head) { if (t.parentNode !== head) head.insertBefore(t, head.querySelector('.fx-mclose')); }
        else if (x && x.closest('header.fx-top') && !x.closest('#fx-msheet')) { if (t.nextElementSibling !== x) x.before(t); }
        else if (head && t.parentNode !== head) head.insertBefore(t, head.querySelector('.fx-mclose')); };
      place(); mq.addEventListener?.('change', () => setTimeout(place, 50)); setTimeout(place, 400);
      return true;
    }
    return false;
  }
  function mountWhenReady() {
    if (mount()) return;
    // The shared header is built by script; wait briefly for it, then fall back to a corner button.
    let tries = 0; const t = setInterval(() => { if (mount() || ++tries > 20) { clearInterval(t); if (!document.querySelector('.fynx-lang') && !document.documentElement.classList.contains('fynx-embedded') && window.top === window.self) document.body.append(picker('float')); } }, 150);
  }

  if (lang !== 'en') setCookie(GOOGLE[lang] || lang);
  else if (/googtrans=\/en\/(?!en)/.test(document.cookie)) setCookie(null);
  addStyle();
  if (lang !== 'en') document.documentElement.classList.add('fynx-translated');
  const boot = () => { mountWhenReady(); startEngine(); };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once: true}); else boot();

  window.FynxTranslate = {languages: LANGS, get language() { return lang; }, get status() { return status; }, choose, protect};
})();
