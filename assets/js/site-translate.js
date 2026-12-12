/* FYNX language selection and local, published translations. */
(function () {
  'use strict';
  if (window.FynxTranslate) return;
  const KEY = 'fynx-lang';
  /* registry:start */
  const LANGS = [{"code":"en","name":"English","flag":"🇬🇧","dir":"ltr","hreflang":"en","google":"en","path":"","locale":"en"},{"code":"es","name":"Español","flag":"🇪🇸","dir":"ltr","hreflang":"es","google":"es","path":"es","locale":"es"},{"code":"fr","name":"Français","flag":"🇫🇷","dir":"ltr","hreflang":"fr","google":"fr","path":"fr","locale":"fr"},{"code":"de","name":"Deutsch","flag":"🇩🇪","dir":"ltr","hreflang":"de","google":"de","path":"de","locale":"de"},{"code":"it","name":"Italiano","flag":"🇮🇹","dir":"ltr","hreflang":"it","google":"it","path":"it","locale":"it"},{"code":"pt","name":"Português","flag":"🇧🇷","dir":"ltr","hreflang":"pt","google":"pt","path":"pt","locale":"pt-BR"},{"code":"nl","name":"Nederlands","flag":"🇳🇱","dir":"ltr","hreflang":"nl","google":"nl","path":"nl","locale":"nl"},{"code":"sv","name":"Svenska","flag":"🇸🇪","dir":"ltr","hreflang":"sv","google":"sv","path":"sv","locale":"sv"},{"code":"no","name":"Norsk","flag":"🇳🇴","dir":"ltr","hreflang":"no","google":"no","path":"no","locale":"no"},{"code":"da","name":"Dansk","flag":"🇩🇰","dir":"ltr","hreflang":"da","google":"da","path":"da","locale":"da"},{"code":"fi","name":"Suomi","flag":"🇫🇮","dir":"ltr","hreflang":"fi","google":"fi","path":"fi","locale":"fi"},{"code":"pl","name":"Polski","flag":"🇵🇱","dir":"ltr","hreflang":"pl","google":"pl","path":"pl","locale":"pl"},{"code":"cs","name":"Čeština","flag":"🇨🇿","dir":"ltr","hreflang":"cs","google":"cs","path":"cs","locale":"cs"},{"code":"sk","name":"Slovenčina","flag":"🇸🇰","dir":"ltr","hreflang":"sk","google":"sk","path":"sk","locale":"sk"},{"code":"hu","name":"Magyar","flag":"🇭🇺","dir":"ltr","hreflang":"hu","google":"hu","path":"hu","locale":"hu"},{"code":"ro","name":"Română","flag":"🇷🇴","dir":"ltr","hreflang":"ro","google":"ro","path":"ro","locale":"ro"},{"code":"bg","name":"Български","flag":"🇧🇬","dir":"ltr","hreflang":"bg","google":"bg","path":"bg","locale":"bg"},{"code":"el","name":"Ελληνικά","flag":"🇬🇷","dir":"ltr","hreflang":"el","google":"el","path":"el","locale":"el"},{"code":"tr","name":"Türkçe","flag":"🇹🇷","dir":"ltr","hreflang":"tr","google":"tr","path":"tr","locale":"tr"},{"code":"ru","name":"Русский","flag":"🇷🇺","dir":"ltr","hreflang":"ru","google":"ru","path":"ru","locale":"ru"},{"code":"uk","name":"Українська","flag":"🇺🇦","dir":"ltr","hreflang":"uk","google":"uk","path":"uk","locale":"uk"},{"code":"ar","name":"العربية","flag":"🇸🇦","dir":"rtl","hreflang":"ar","google":"ar","path":"ar","locale":"ar"},{"code":"he","name":"עברית","flag":"🇮🇱","dir":"rtl","hreflang":"he","google":"iw","path":"he","locale":"he"},{"code":"fa","name":"فارسی","flag":"🇮🇷","dir":"rtl","hreflang":"fa","google":"fa","path":"fa","locale":"fa"},{"code":"hi","name":"हिन्दी","flag":"🇮🇳","dir":"ltr","hreflang":"hi","google":"hi","path":"hi","locale":"hi"},{"code":"ur","name":"اردو","flag":"🇵🇰","dir":"rtl","hreflang":"ur","google":"ur","path":"ur","locale":"ur"},{"code":"bn","name":"বাংলা","flag":"🇧🇩","dir":"ltr","hreflang":"bn","google":"bn","path":"bn","locale":"bn"},{"code":"ta","name":"தமிழ்","flag":"🇮🇳","dir":"ltr","hreflang":"ta","google":"ta","path":"ta","locale":"ta"},{"code":"te","name":"తెలుగు","flag":"🇮🇳","dir":"ltr","hreflang":"te","google":"te","path":"te","locale":"te"},{"code":"mr","name":"मराठी","flag":"🇮🇳","dir":"ltr","hreflang":"mr","google":"mr","path":"mr","locale":"mr"},{"code":"pa","name":"ਪੰਜਾਬੀ","flag":"🇮🇳","dir":"ltr","hreflang":"pa","google":"pa","path":"pa","locale":"pa"},{"code":"gu","name":"ગુજરાતી","flag":"🇮🇳","dir":"ltr","hreflang":"gu","google":"gu","path":"gu","locale":"gu"},{"code":"vi","name":"Tiếng Việt","flag":"🇻🇳","dir":"ltr","hreflang":"vi","google":"vi","path":"vi","locale":"vi"},{"code":"th","name":"ไทย","flag":"🇹🇭","dir":"ltr","hreflang":"th","google":"th","path":"th","locale":"th"},{"code":"id","name":"Bahasa Indonesia","flag":"🇮🇩","dir":"ltr","hreflang":"id","google":"id","path":"id","locale":"id"},{"code":"ms","name":"Bahasa Melayu","flag":"🇲🇾","dir":"ltr","hreflang":"ms","google":"ms","path":"ms","locale":"ms"},{"code":"fil","name":"Filipino","flag":"🇵🇭","dir":"ltr","hreflang":"fil","google":"tl","path":"fil","locale":"fil"},{"code":"zh-CN","name":"中文 (简体)","flag":"🇨🇳","dir":"ltr","hreflang":"zh-Hans","google":"zh-CN","path":"zh","locale":"zh-CN"},{"code":"zh-TW","name":"中文 (繁體)","flag":"🇹🇼","dir":"ltr","hreflang":"zh-Hant","google":"zh-TW","path":"zh-hant","locale":"zh-TW"},{"code":"ja","name":"日本語","flag":"🇯🇵","dir":"ltr","hreflang":"ja","google":"ja","path":"ja","locale":"ja"},{"code":"ko","name":"한국어","flag":"🇰🇷","dir":"ltr","hreflang":"ko","google":"ko","path":"ko","locale":"ko"},{"code":"sw","name":"Kiswahili","flag":"🇰🇪","dir":"ltr","hreflang":"sw","google":"sw","path":"sw","locale":"sw"},{"code":"zu","name":"isiZulu","flag":"🇿🇦","dir":"ltr","hreflang":"zu","google":"zu","path":"zu","locale":"zu"},{"code":"af","name":"Afrikaans","flag":"🇿🇦","dir":"ltr","hreflang":"af","google":"af","path":"af","locale":"af"},{"code":"am","name":"አማርኛ","flag":"🇪🇹","dir":"ltr","hreflang":"am","google":"am","path":"am","locale":"am"},{"code":"ha","name":"Hausa","flag":"🇳🇬","dir":"ltr","hreflang":"ha","google":"ha","path":"ha","locale":"ha"},{"code":"yo","name":"Yorùbá","flag":"🇳🇬","dir":"ltr","hreflang":"yo","google":"yo","path":"yo","locale":"yo"},{"code":"ig","name":"Igbo","flag":"🇳🇬","dir":"ltr","hreflang":"ig","google":"ig","path":"ig","locale":"ig"},{"code":"so","name":"Soomaali","flag":"🇸🇴","dir":"ltr","hreflang":"so","google":"so","path":"so","locale":"so"}];
  /* registry:end */
  const byCode = c => LANGS.find(l => l.code.toLowerCase() === String(c || '').toLowerCase()) || null;
  const store = {get() { try { return localStorage.getItem(KEY); } catch { return null; } }, set(v) { try { localStorage.setItem(KEY, v); } catch {} }};

  const pageLang = byCode(document.querySelector('meta[name="fynx-page-language"]')?.content)?.code;
  const original = document.querySelector('link[hreflang="en"]')?.href || document.querySelector('link[rel="canonical"]')?.href || location.href;
  const current = new URL(location.href);
  const originalPath = pageLang ? (document.querySelector('link[hreflang="en"]') ? new URL(original, location.href).pathname : current.pathname.slice(byCode(pageLang).path.length+1)||'/') : current.pathname;
  const equivalent = path => {
    const u = new URL(path, location.origin);
    u.search = location.search; u.searchParams.delete('lang'); u.hash = location.hash;
    return location.origin + u.pathname + u.search + u.hash;
  };
  function alternates() {
    const out = {en: equivalent(originalPath)};
    for (const a of document.querySelectorAll('link[rel="alternate"][hreflang]')) {
      const l = LANGS.find(item => item.hreflang.toLowerCase() === a.hreflang.toLowerCase());
      if (l) out[l.code] = equivalent(new URL(a.href).pathname);
    }
    return out;
  }
  const requested = byCode(current.searchParams.get('lang'));
  const saved = byCode(store.get());
  const entry = originalPath==='/' || originalPath==='/index.html';
  // An explicit locale never writes account preferences. English stays independently addressable.
  let lang = pageLang || requested?.code || (!entry && saved?.code) || 'en';
  const suggested = entry && !pageLang && !requested ? saved || (navigator.languages || [navigator.language]).map(tag => {
    if (/^zh-(?:Hant|TW|HK|MO)/i.test(tag)) return byCode('zh-TW');
    return byCode(tag) || (/^zh/i.test(tag) ? byCode('zh-CN') : byCode(tag.split('-')[0]));
  }).find(Boolean) : null;
  const known = alternates();
  if (pageLang && current.searchParams.has('lang')) history.replaceState(history.state,'',equivalent(location.pathname));
  else if (!pageLang && requested && known[requested.code] && known[requested.code]!==location.href) {
    // Retain an explicit English parameter where it overrides an existing preference.
    if (requested.code!=='en') { location.replace(known[requested.code]); return; }
  }
  if (!pageLang && !requested && known[lang] && saved && !entry && lang!=='en') { location.replace(known[lang]); return; }
  let labels=Object.create(null);
  try {Object.assign(labels,JSON.parse(document.getElementById('fynx-ui-strings')?.textContent||'{}'));} catch {}
  let packPromise;
  function pack() {
    if (lang==='en') return Promise.resolve(null);
    return packPromise ||= fetch('/assets/i18n/'+encodeURIComponent(lang)+'.json').then(r=>r.ok?r.json():null).catch(()=>null);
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
.fynx-lang-detected{position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:2147482500;display:flex;align-items:center;gap:8px;padding:8px 10px 8px 14px;border-radius:10px;background:#0b1220;color:#e5e7eb;box-shadow:0 10px 30px rgba(0,0,0,.35);font:600 13px Inter,system-ui,sans-serif}
.fynx-lang-detected button{min-height:32px;padding:0 12px;border:1px solid rgba(148,163,184,.4);border-radius:8px;background:transparent;color:inherit;font:inherit;cursor:pointer}
.fynx-lang-detected button[data-ok]{padding:0 9px}
.fynx-lang-term{flex:0 0 auto;margin:0 4px}.fx-mhead .fynx-lang-term{margin:0 8px 0 auto}.fynx-lang-term .fynx-lang-btn{height:24px;padding:0 7px;border-radius:4px;font:700 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace}
@media (max-width:900px){header.fx-top>.fynx-lang-term .fynx-lang-code,header.fx-top>.fynx-lang-term .fynx-lang-caret{display:none}header.fx-top>.fynx-lang-term .fynx-lang-btn{padding:0 5px}}.fx-mhead .fynx-lang-term .fynx-lang-btn{height:32px;padding:0 10px}
html.fynx-translated body{top:0!important;position:static!important}
html.fynx-translated iframe.skiptranslate,html.fynx-translated .goog-te-banner-frame,#goog-gt-tt,.goog-te-balloon-frame,#fynx-gt{display:none!important}
html.fynx-translated font[style]{background:none!important;box-shadow:none!important}
html.fynx-translated .VIpgJd-yAWNEb-VIpgJd-fmcmS-sn54Q{background:none!important;box-shadow:none!important}
a[data-source-language-label]::after{content:" · " attr(data-source-language-label);font-size:.75em;font-weight:400}.fynx-lang-fallback{padding:.6rem 1rem;font:inherit}.fynx-lang-fallback a{text-decoration:underline}
html[dir=rtl] :is(.fx-table-wrap,canvas,[data-price],[data-symbol],.fx-chips b,.fx-chips i,time){direction:ltr;unicode-bidi:isolate}
html[dir=rtl] .fx-btn{white-space:normal}html[dir=rtl] .fx-article{overflow-wrap:anywhere}
html:is([lang^="ar"],[lang^="fa"]) body *{letter-spacing:normal!important}`;
  function addStyle() { if (document.getElementById('fynx-lang-css')) return; const st = document.createElement('style'); st.id = 'fynx-lang-css'; st.textContent = CSS; (document.head || document.documentElement).appendChild(st); }

  let status = pageLang ? 'ready' : lang==='en' ? 'idle' : 'partial';
  const listeners = new Set();
  function choose(code) {
    const next=byCode(code); if(!next) return;
    store.set(next.code);
    const target=alternates()[next.code];
    if (target) { location.assign(target); return; }
    const u=new URL(equivalent(originalPath));u.searchParams.set('lang', next.code);
    location.assign(u.href);
  }
  function detectedNote() {
    if (!suggested || suggested.code==='en') return;
    const box=document.createElement('aside'); box.className='fynx-lang-detected';
    const pick=document.createElement('button');pick.type='button';pick.lang=suggested.code;pick.textContent=suggested.name+' →';
    pick.onclick=()=>choose(suggested.code);
    const close=document.createElement('button');close.type='button';close.textContent='×';close.setAttribute('aria-label','Close');close.onclick=()=>box.remove();
    box.append(pick,close);document.body.append(box);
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
    const paintNote = () => { note.textContent = pageLang ? 'Published language edition' : lang==='en' ? 'Choose a reading language.' : 'Available interface text is translated. The original page is in English.'; };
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

  addStyle();
  // Only first-party published strings enter the DOM. Visitor and account data never leave it.
  async function applyUiStrings() {
    if (lang==='en') return;
    let embedded={};
    try {embedded=JSON.parse(document.getElementById('fynx-ui-strings')?.textContent || '{}');} catch {}
    const data=await pack(), dict=Object.assign(labels,embedded,data?.labels);
    const l=byCode(lang), routes=new Set(data?.routes||[]), stories=new Map((data?.stories||[]).map(s=>[s.original,s]));
    const localizeLink = el => {
      if (el.tagName!=='A' || !el.getAttribute('href') || el.closest('noscript,.fynx-lang,[data-original-language]')) return;
      const u=new URL(el.href,location.href);
      if (u.origin!==location.origin || el.getAttribute('href').startsWith('#')) return;
      const path=u.pathname.replace(/\.html$/,'').replace(/\/index$/,'/');
      if (!routes.has(path) && (path==='/news/article' || /^\/intelligence\/[^/]+-[a-f0-9]{6}\/$/.test(path)) && el.textContent.trim() && !el.closest('.fx-actions')) {
        el.dataset.sourceLanguageLabel=dict['Original version']||'Original version';
      }
      // A shared edition can differ from the saved account preference. Carry the
      // current reading language to an English fallback until the reader changes it.
      if (!routes.has(path) && !u.searchParams.has('lang') && /^\/(?:$|home$|video$|about$|news(?:\/|$)|intelligence\/|calendar$|market-memory$|learn(?:\/|$)|tools\/|markets(?:\/|$))/.test(path)) {
        u.searchParams.set('lang',lang);
        el.setAttribute('href',u.pathname+u.search+u.hash);
      }
      if(routes.has(path)){
        el.setAttribute('href','/'+l.path+path+u.search+u.hash);
        const story=stories.get(path);
        if(story && el.textContent.trim()===story.originalTitle) el.textContent=story.title;
      }
    };
    const ATTRS = ['placeholder', 'aria-label', 'title'];
    const clean = v => String(v || '').replace(/\s+/g, ' ').trim();
    const textNode = n => {
      const p = n.parentElement;
      if (!p || p.closest('script,style,textarea,code,pre,input,[contenteditable],[data-no-translate],[data-private],.fynx-lang,.fynx-lang-pop')) return;
      const raw = n.nodeValue, t = clean(raw), hit = t && dict[t];
      if (!hit || hit === t) return;
      n.nodeValue = raw.replace(t, () => hit);
      if (p.childNodes.length === 1) p.lang=l.hreflang;
      // Arabic-script letters must join; monospace fonts often draw them unjoined.
      if (/^(ar|fa)/.test(pageLang) && /monospace/i.test(getComputedStyle(p).fontFamily)) p.style.fontFamily = 'system-ui, -apple-system, "Segoe UI", Tahoma, sans-serif';
    };
    const element = el => {
      for (const a of ATTRS) { const v = el.getAttribute && el.getAttribute(a); const hit = v && dict[clean(v)]; if (hit && hit !== v) el.setAttribute(a, hit); }
    };
    const walk = root => {
      if (root.nodeType === 3) { textNode(root); return; }
      if (root.nodeType !== 1) return;
      localizeLink(root);
      for (const a of root.querySelectorAll('a[href]')) localizeLink(a);
      element(root);
      for (const el of root.querySelectorAll('[placeholder],[aria-label],[title]')) element(el);
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      let n; while ((n = w.nextNode())) textNode(n);
    };
    walk(document.body);
    try {
      new MutationObserver(list => {
        for (const m of list) {
          if (m.type === 'attributes') { localizeLink(m.target); element(m.target); }
          else if (m.type === 'characterData') textNode(m.target);
          else for (const n of m.addedNodes) walk(n);
        }
      }).observe(document.body, {childList: true, subtree: true, characterData: true, attributes:true, attributeFilter:['href',...ATTRS]});
    } catch {}
  }

  window.addEventListener('fynx:saved-settings', event=>{
    if (pageLang || requested || entry || !event.detail?.keys?.includes(KEY)) return;
    const restored=byCode(store.get())?.code || 'en';
    if (restored!==lang) location.reload();
  });
  const boot = async () => {
    applyUiStrings(); mountWhenReady(); detectedNote();
    if (lang!=='en' && !pageLang) {
      const box=document.createElement('aside');box.className='fynx-lang-fallback';box.lang='en';box.dataset.originalLanguage='en';
      const labels=(await pack())?.labels||{};box.lang=byCode(lang).hreflang;box.dir=byCode(lang).dir;
      box.append((labels['Full translation unavailable.']||'Full translation unavailable.')+' ');
      const a=document.createElement('a');const u=new URL(equivalent(originalPath));u.searchParams.set('lang','en');
      a.href=u.href;a.textContent=labels['Read the English original']||'Read the English original';box.append(a);
      // Offer the existing external translation service only for public canonical documents.
      // This link transmits a public path after a click. It carries no query, account or form values.
      if (/^\/(?:learn\/|news\/(?:finance|economics|markets|energy|world|technology)$|intelligence\/(?:[a-z0-9-]+\/)?$|about$|video$)/.test(originalPath)) {
        const external=document.createElement('a'), url=new URL('https://translate.google.com/translate');
        url.search=new URLSearchParams({sl:'en',tl:byCode(lang).google,u:'https://www.fynxfinanceworld.com'+originalPath}).toString();
        external.href=url.href;external.rel='noopener noreferrer';external.textContent='Google Translate ↗';box.append(' · ',external);
      }
      (document.querySelector('main')||document.body).prepend(box);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, {once: true}); else boot();

  function videoParams() {
    const tag=byCode(lang)?.locale || 'en';
    return {hl:tag,cc_lang_pref:tag};
  }
  window.FynxTranslate = {languages: LANGS, get language() { return lang; }, get status() { return status; }, choose, protect, pack, videoParams, text:source=>labels[source]||source};
})();
