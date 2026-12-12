/* FYNX desks (2026-12-11): the Video, Opinion and Businessweek pages.
 * Video: publisher videos and live streams from YouTube (FYNX feed, fn/feed.js), played inside FYNX with YouTube's
 *        privacy-enhanced player. Nothing is downloaded or re-hosted.
 * Opinion and Businessweek: the shared FYNX news feed arranged by topic, each story opening its FYNX brief.
 * Every text value is written with textContent; links are checked to be https before use. */
(function () {
  'use strict';
  const main = document.querySelector('[data-desk]');
  if (!main) return;
  const desk = main.dataset.desk;
  const FEED = /(^|\.)vercel\.app$/.test(location.hostname) ? '/fn/feed.js' : 'https://fynxfinanceworld.vercel.app/fn/feed.js';
  const REFRESH = 15 * 60000;

  /* ---------- small helpers ---------- */
  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  const https = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.href : ''; } catch { return ''; } };
  const ytId = v => /^[\w-]{11}$/.test(v && v.id || '') ? v.id : '';
  function ago(iso) {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!Number.isFinite(m)) return '';
    if (m < 60) return Math.max(1, m) + ' min ago';
    if (m < 1440) return Math.round(m / 60) + ' h ago';
    if (m < 10080) return Math.round(m / 1440) + ' d ago';
    return new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  }
  function store(key, value) { try { localStorage.setItem(key, JSON.stringify({at: Date.now(), value})); } catch {} }
  function saved(key, maxAge) { try { const v = JSON.parse(localStorage.getItem(key) || 'null'); return v && Date.now() - v.at < maxAge ? v.value : null; } catch { return null; } }
  async function getJSON(url, ms) {
    const ctl = typeof AbortController === 'function' ? new AbortController() : null; const t = setTimeout(() => ctl && ctl.abort(), ms || 12000);
    try { const r = await fetch(url, {credentials: 'omit', signal: ctl ? ctl.signal : undefined}); return r.ok ? await r.json() : null; } catch { return null; } finally { clearTimeout(t); }
  }
  function skeleton(container, n, cls) { container.replaceChildren(); for (let i = 0; i < n; i++) container.append(el('div', 'fxd-skel ' + (cls || ''))); }

  /* ---------- news (Opinion, Businessweek) ---------- */
  const edition = () => (window.FynxEdition && window.FynxEdition.get()) || 'us';
  async function headlines(category) {
    const D = window.FYNXMarketIntelligenceData; if (!D) return [];
    try { const r = await D.loadHeadlines(category, {edition: edition()}); return (r && Array.isArray(r.items) ? r.items : []).filter(i => i && i.title && https(i.url || i.link)); } catch { return []; }
  }
  function cached(category) { try { const r = window.FYNXMarketIntelligenceData?.getCachedHeadlines(category, {edition: edition()}); return r && Array.isArray(r.items) ? r.items : []; } catch { return []; } }
  function storyHref(item) { try { return window.FYNXNewsReaderData ? window.FYNXNewsReaderData.href(item) : https(item.url || item.link); } catch { return https(item.url || item.link); } }
  function picture(item) {
    const M = window.FYNXNewsroomMedia; const pic = M && M.cardImage ? M.cardImage(item) : null;
    if (pic) return pic;
    const box = el('span', 'fx-cardimg'); return box;
  }
  function byline(item, extra) {
    const p = el('p', 'fxd-byline');
    const src = el('span', 'fxd-source', String(item.source || 'FYNX').slice(0, 60)); p.append(src);
    const when = ago(item.publishedAt); if (when) p.append(el('span', 'fxd-time', ' · ' + when));
    if (extra) p.append(el('span', 'fxd-time', ' · ' + extra));
    return p;
  }
  function story(item, opts) {
    const o = opts || {};
    const a = el('a', 'fxd-story' + (o.cls ? ' ' + o.cls : '')); a.href = storyHref(item);
    a.dataset.articleId = item.articleId || item.id || '';
    if (o.image !== false) { const fig = el('div', 'fxd-media'); fig.append(picture(item)); a.append(fig); }
    const body = el('div', 'fxd-story-body');
    if (o.kicker) body.append(el('span', 'fxd-kicker', o.kicker));
    body.append(el(o.big ? 'h2' : 'h3', 'fxd-headline', item.title));
    if (o.summary && item.summary) body.append(el('p', 'fxd-summary', String(item.summary).slice(0, o.summary)));
    body.append(byline(item, o.extra));
    a.append(body);
    return a;
  }
  function unique(list) { const seen = new Set(); return list.filter(i => { const k = (i.articleId || i.id || i.url || i.title); if (seen.has(k)) return false; seen.add(k); return true; }); }
  // Analysis, commentary and explainers first; plain wire updates after.
  const OPINIONISH = /\b(opinion|column|commentary|analysis|outlook|view|views|lessons?|why|how|what|should|could|case for|case against|explained?|takeaways?|debate|bet)\b|\?|:/i;
  function rankOpinion(list) { return list.map((i, n) => ({i, s: (OPINIONISH.test(i.title) ? 0 : 1) * 1000 + n})).sort((a, b) => a.s - b.s).map(x => x.i); }
  function sectionHead(title, href, linkText) {
    const h = el('div', 'fxd-section-head'); h.append(el('h2', '', title));
    if (href) { const a = el('a', 'fxd-more', (linkText || 'More') + ' →'); a.href = href; h.append(a); }
    return h;
  }
  function empty(container, text) { container.replaceChildren(el('p', 'fxd-empty', text || 'Stories are loading. If this stays empty, the news service is briefly unavailable; try again in a minute.')); }

  /* ---------- video data ---------- */
  const VKEY = 'fynx_video_library_v1', LKEY = 'fynx_video_live_v1';
  function cleanVideos(list) { return (Array.isArray(list) ? list : []).filter(v => ytId(v) && v.title && Number.isFinite(Date.parse(v.publishedAt))); }
  async function library() {
    const d = await getJSON(FEED + '?kind=library', 15000);
    let items = cleanVideos(d && d.items);
    if (!items.length && window.FynxTV) { const v = await window.FynxTV.load('videos'); items = cleanVideos(v && v.items); }
    if (items.length) store(VKEY, items);
    return items.length ? items : (saved(VKEY, 7 * 864e5) || []);
  }
  async function liveNow() {
    const d = window.FynxTV ? await window.FynxTV.load('live') : await getJSON(FEED + '?kind=live', 15000);
    const out = {items: cleanVideos(d && d.items), broadcasts: cleanVideos(d && d.broadcasts)};
    if (out.items.length || out.broadcasts.length) store(LKEY, out);
    return out.items.length || out.broadcasts.length ? out : (saved(LKEY, 6 * 36e5) || {items: [], broadcasts: []});
  }
  const thumb = v => https(v.thumbnail) || ('https://i.ytimg.com/vi/' + ytId(v) + '/hqdefault.jpg');
  const embed = (v, o) => 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(ytId(v)) + '?' + new URLSearchParams({autoplay: '1', mute: o && o.muted ? '1' : '0', playsinline: '1', rel: '0', modestbranding: '1', ...(window.FynxTranslate?.videoParams?.()||{})});

  /* =====================================================================
     VIDEO
     ===================================================================== */
  function videoPage() {
    const hero = main.querySelector('[data-video-hero]'), rows = main.querySelector('[data-video-rows]');
    const search = main.querySelector('[data-video-search]'), chips = main.querySelector('[data-video-chips]'), results = main.querySelector('[data-video-results]');
    let all = [], live = {items: [], broadcasts: []}, slides = [], current = 0, timer = 0, engaged = false;
    const TOPICS = [
      ['Markets', /\b(stocks?|market|s&p|nasdaq|dow|wall street|earnings|shares|rally|sell-?off|trader|ipo)\b/i],
      ['Economy & the Fed', /\b(fed|powell|rates?|inflation|cpi|jobs|payrolls|economy|recession|gdp|central bank|ecb|boj|treasur|yields?|tariffs?)\b/i],
      ['Technology & AI', /\b(ai|a\.i\.|nvidia|apple|microsoft|google|alphabet|amazon|meta|tesla|openai|chips?|semiconductor|tech|software|robot)\b/i],
      ['Crypto', /\b(bitcoin|crypto|ether(eum)?|btc|stablecoin|blockchain|coinbase)\b/i],
      ['Energy & commodities', /\b(oil|gas|opec|energy|gold|copper|commodit|crude|lng|power)\b/i],
      ['Politics & world', /\b(trump|biden|election|congress|senate|white house|china|russia|ukraine|iran|israel|europe|war|sanctions?|government)\b/i]
    ];
    const DOCS = /bloomberg originals|the economist|financial times|wall street journal|reuters/i;
    const INTERVIEW = /\b(interview|talks|says|on why|joins|ceo|sits down|conversation)\b/i;

    function card(v, opts) {
      const o = opts || {};
      const b = el('button', 'fxv-card' + (o.wide ? ' is-wide' : '') + (v.live ? ' is-live' : '')); b.type = 'button';
      b.setAttribute('aria-label', 'Play: ' + v.title);
      const media = el('span', 'fxv-thumb'); const img = el('img'); img.src = thumb(v); img.alt = ''; img.loading = o.eager ? 'eager' : 'lazy'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error', () => { if (!img.dataset.retry) { img.dataset.retry = '1'; img.src = 'https://i.ytimg.com/vi/' + ytId(v) + '/mqdefault.jpg'; } }, {once: false});
      media.append(img);
      const badge = el('span', 'fxv-badge'); badge.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
      if (v.live) badge.append(el('b', '', 'LIVE')); media.append(badge);
      b.append(media);
      const meta = el('span', 'fxv-meta');
      meta.append(el('span', 'fxv-show', v.show || v.publisher || 'Video'));
      meta.append(el('span', 'fxv-title', v.title));
      meta.append(el('span', 'fxv-when', v.live ? 'Streaming now' : ago(v.publishedAt)));
      b.append(meta);
      b.addEventListener('click', () => openPlayer(v, o.list || all));
      return b;
    }
    function row(title, list, opts) {
      if (!list.length) return null;
      const sec = el('section', 'fxv-row'); sec.setAttribute('aria-label', title);
      const head = el('div', 'fxv-row-head'); head.append(el('h2', '', title));
      const nav = el('div', 'fxv-row-nav');
      const prev = el('button', 'fxv-arrow', '‹'), next = el('button', 'fxv-arrow', '›');
      prev.type = next.type = 'button'; prev.setAttribute('aria-label', 'Previous videos in ' + title); next.setAttribute('aria-label', 'More videos in ' + title);
      nav.append(prev, next); head.append(nav); sec.append(head);
      const track = el('div', 'fxv-track' + (opts && opts.tall ? ' is-tall' : ''));
      list.slice(0, 20).forEach(v => track.append(card(v, {list})));
      prev.addEventListener('click', () => track.scrollBy({left: -track.clientWidth * 0.9, behavior: 'smooth'}));
      next.addEventListener('click', () => track.scrollBy({left: track.clientWidth * 0.9, behavior: 'smooth'}));
      sec.append(track);
      return sec;
    }

    /* hero: live (or newest broadcast) playing muted; a 5-slide rotation with progress bars */
    function paintHero() {
      if (!slides.length) return;
      const v = slides[current];
      hero.querySelectorAll('.fxv-progress i').forEach((bar, i) => { bar.classList.toggle('is-done', i < current); bar.classList.toggle('is-active', i === current); });
      hero.querySelector('.fxv-hero-kicker').textContent = v.live ? (v.show || v.publisher) + ' · Live' : (v.show || v.publisher) + ' · ' + ago(v.publishedAt);
      hero.querySelector('.fxv-hero-live').hidden = !v.live;
      hero.querySelector('.fxv-hero-title').textContent = v.title;
      hero.querySelector('.fxv-hero-desc').textContent = String(v.description || (v.live ? 'Streaming live now. Sound starts when you press Watch.' : 'Tap Watch to play with sound.')).slice(0, 220);
      const frame = hero.querySelector('.fxv-hero-player');
      const iframe = el('iframe'); iframe.src = embed(v, {muted: true}); iframe.title = v.title; iframe.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; iframe.allowFullscreen = true; iframe.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.replaceChildren(iframe);
    }
    function schedule() { clearTimeout(timer); if (engaged || slides.length < 2 || document.hidden) return; timer = setTimeout(() => { current = (current + 1) % slides.length; paintHero(); schedule(); }, 12000); }
    function buildHero() {
      hero.replaceChildren();
      const prog = el('div', 'fxv-progress'); slides.forEach((_, i) => { const b = el('i'); b.addEventListener('click', () => { current = i; engaged = true; paintHero(); }); prog.append(b); }); hero.append(prog);
      const text = el('div', 'fxv-hero-text');
      const live = el('span', 'fxv-hero-live', 'LIVE');
      text.append(live, el('p', 'fxv-hero-kicker'), el('h1', 'fxv-hero-title'), el('p', 'fxv-hero-desc'));
      const watch = el('button', 'fxv-watch', 'Watch with sound'); watch.type = 'button'; watch.addEventListener('click', () => openPlayer(slides[current], all));
      text.append(watch);
      const prev = el('button', 'fxv-hero-arrow is-prev', '‹'), next = el('button', 'fxv-hero-arrow is-next', '›'); prev.type = next.type = 'button';
      prev.setAttribute('aria-label', 'Previous featured video'); next.setAttribute('aria-label', 'Next featured video');
      prev.addEventListener('click', () => { engaged = true; current = (current - 1 + slides.length) % slides.length; paintHero(); });
      next.addEventListener('click', () => { engaged = true; current = (current + 1) % slides.length; paintHero(); });
      const player = el('div', 'fxv-hero-player');
      hero.append(prev, text, player, next);
      paintHero(); schedule();
      // Clicking inside the YouTube player moves focus into its frame: stop rotating so the viewer is not interrupted.
      window.addEventListener('blur', () => { setTimeout(() => { if (document.activeElement && document.activeElement.tagName === 'IFRAME' && hero.contains(document.activeElement)) { engaged = true; clearTimeout(timer); } }, 0); });
      document.addEventListener('visibilitychange', schedule);
    }

    /* player: theatre dialog with up-next list */
    const dialog = el('dialog', 'fxv-dialog'); dialog.setAttribute('aria-label', 'Video player'); document.body.append(dialog);
    dialog.addEventListener('close', () => { dialog.replaceChildren(); try { const u = new URL(location.href); u.searchParams.delete('v'); history.replaceState(history.state, '', u); } catch {} });
    dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });
    function openPlayer(v, list) {
      if (!ytId(v)) return;
      dialog.replaceChildren();
      const shell = el('div', 'fxv-dialog-shell');
      const close = el('button', 'fxv-close', '×'); close.type = 'button'; close.setAttribute('aria-label', 'Close video'); close.addEventListener('click', () => dialog.close());
      const stage = el('div', 'fxv-stage'); const f = el('iframe'); f.src = embed(v); f.title = v.title; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin'; stage.append(f);
      const info = el('div', 'fxv-info');
      info.append(el('p', 'fxv-show', (v.show || v.publisher || '') + (v.live ? ' · Live' : ' · ' + ago(v.publishedAt))), el('h2', '', v.title));
      if (v.description) info.append(el('p', 'fxv-desc', String(v.description).slice(0, 400)));
      const src = el('a', 'fxv-src', 'Open on YouTube ↗'); src.href = https(v.url) || ('https://www.youtube.com/watch?v=' + ytId(v)); src.target = '_blank'; src.rel = 'noopener noreferrer';
      const share = el('button', 'fxv-share', 'Copy link'); share.type = 'button';
      share.addEventListener('click', () => { const u = new URL(location.href); u.searchParams.set('v', ytId(v)); navigator.clipboard?.writeText(u.href).then(() => { share.textContent = 'Link copied'; }, () => {}); });
      const actions = el('div', 'fxv-actions'); actions.append(share, src); info.append(actions);
      const next = el('div', 'fxv-next'); next.append(el('h3', '', 'Up next'));
      (list || all).filter(x => ytId(x) !== ytId(v)).slice(0, 8).forEach(x => {
        const b = el('button', 'fxv-next-item'); b.type = 'button';
        const i = el('img'); i.src = thumb(x); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer';
        const t = el('span'); t.append(el('b', '', x.title), el('small', '', (x.show || x.publisher || '') + ' · ' + (x.live ? 'Live' : ago(x.publishedAt))));
        b.append(i, t); b.addEventListener('click', () => openPlayer(x, list)); next.append(b);
      });
      shell.append(close, stage, info, next); dialog.append(shell);
      if (!dialog.open) { try { dialog.showModal(); } catch { dialog.setAttribute('open', ''); } }
      // pause the muted hero while the player is open
      clearTimeout(timer); engaged = true;
      try { const u = new URL(location.href); u.searchParams.set('v', ytId(v)); history.replaceState(history.state, '', u); } catch {}
    }

    function render() {
      const liveItems = live.items, broadcasts = live.broadcasts;
      slides = unique([...liveItems, ...broadcasts, ...all]).slice(0, 5);
      if (slides.length) buildHero(); else hero.replaceChildren(el('p', 'fxd-empty fxv-empty', 'Videos are loading from the broadcasters. If this stays empty, try again in a minute.'));
      rows.replaceChildren();
      const add = node => { if (node) rows.append(node); };
      add(row('Live now', unique([...liveItems, ...broadcasts]).slice(0, 12)));
      add(row('Top videos', all.slice(0, 16)));
      TOPICS.forEach(([title, rx]) => add(row(title, all.filter(v => rx.test(v.title + ' ' + (v.description || ''))).slice(0, 16))));
      add(row('Documentaries & reporting', all.filter(v => DOCS.test(v.show || '') || DOCS.test(v.publisher || '')), {tall: true}));
      add(row('Interviews', all.filter(v => INTERVIEW.test(v.title))));
      const by = {};
      all.forEach(v => { const k = v.show || v.publisher; if (k) (by[k] = by[k] || []).push(v); });
      Object.keys(by).sort((a, b) => by[b].length - by[a].length).forEach(k => add(row(k, by[k])));
    }
    function unique(list) { const seen = new Set(); return list.filter(v => { const id = ytId(v); if (!id || seen.has(id)) return false; seen.add(id); return true; }); }

    /* search + quick filters */
    const FILTERS = [['All', null], ['Live', 'live'], ...TOPICS.map(([t, rx]) => [t, rx]), ['Documentaries', DOCS], ['Interviews', INTERVIEW]];
    function showResults(q, rx, label) {
      const list = rx === 'live' ? unique([...live.items, ...live.broadcasts]) : all.filter(v => {
        const hay = v.title + ' ' + (v.show || '') + ' ' + (v.publisher || '') + ' ' + (v.description || '');
        if (rx && !rx.test(hay)) return false;
        return !q || q.toLowerCase().split(/\s+/).filter(Boolean).every(w => hay.toLowerCase().includes(w));
      });
      results.replaceChildren();
      if (!q && !rx) { results.hidden = true; rows.hidden = false; return; }
      results.hidden = false; rows.hidden = true;
      const head = el('div', 'fxv-row-head'); head.append(el('h2', '', (label || 'Results') + (q ? ' for “' + q + '”' : '') + ' · ' + list.length));
      const clear = el('button', 'fxv-clear', 'Back to all videos'); clear.type = 'button'; clear.addEventListener('click', () => { search.value = ''; setChip(0); showResults('', null); });
      head.append(clear); results.append(head);
      const grid = el('div', 'fxv-grid'); list.slice(0, 60).forEach(v => grid.append(card(v, {list})));
      if (!list.length) grid.append(el('p', 'fxd-empty', 'No videos match yet. Try a company, a person or a topic such as “Fed”, “Nvidia” or “oil”.'));
      results.append(grid);
    }
    let chipIndex = 0;
    function setChip(i) { chipIndex = i; chips.querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-pressed', String(n === i))); }
    FILTERS.forEach(([label, rx], i) => { const b = el('button', 'fxv-chip', label); b.type = 'button'; b.setAttribute('aria-pressed', String(i === 0)); b.addEventListener('click', () => { setChip(i); showResults(search.value.trim(), rx, label); }); chips.append(b); });
    let debounce = 0;
    search.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(() => showResults(search.value.trim(), FILTERS[chipIndex][1], FILTERS[chipIndex][0]), 160); });
    main.querySelector('[data-video-form]')?.addEventListener('submit', e => { e.preventDefault(); showResults(search.value.trim(), FILTERS[chipIndex][1], FILTERS[chipIndex][0]); });

    async function load() {
      const [lib, lv] = await Promise.all([library(), liveNow()]);
      all = lib; live = lv; render();
      const want = new URL(location.href).searchParams.get('v');
      if (want && /^[\w-]{11}$/.test(want)) { const v = unique([...live.items, ...live.broadcasts, ...all]).find(x => x.id === want) || {id: want, title: 'FYNX video', publishedAt: new Date().toISOString()}; openPlayer(v, all); }
    }
    // instant paint from the saved copy, then the network
    const quick = saved(VKEY, 7 * 864e5), quickLive = saved(LKEY, 6 * 36e5);
    if (quick && quick.length) { all = quick; live = quickLive || live; render(); } else { skeleton(rows, 3, 'fxv-skel-row'); }
    load();
    setInterval(() => { if (!document.hidden && !dialog.open) liveNow().then(lv => { live = lv; }); }, REFRESH);
  }

  /* =====================================================================
     OPINION
     ===================================================================== */
  function opinionPage() {
    const TABS = [['All', 'analysis'], ['Business', 'industries'], ['Finance', 'finance'], ['Economics', 'economics'], ['Markets', 'stocks'], ['Politics & Policy', 'politics'], ['Technology & Ideas', 'technology'], ['Culture', 'world']];
    const tabs = main.querySelector('[data-opinion-tabs]'), lead = main.querySelector('[data-opinion-lead]'), more = main.querySelector('[data-opinion-more]');
    const mostRead = main.querySelector('[data-opinion-most]'), videos = main.querySelector('[data-opinion-videos]');
    let active = Math.max(0, TABS.findIndex(t => t[0].toLowerCase().replace(/[^a-z]+/g, '-') === new URL(location.href).searchParams.get('topic')));
    TABS.forEach(([label], i) => {
      const b = el('button', 'fxo-tab', label); b.type = 'button'; b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(i === active));
      b.addEventListener('click', () => { active = i; tabs.querySelectorAll('button').forEach((x, n) => x.setAttribute('aria-selected', String(n === i))); try { const u = new URL(location.href); if (i) u.searchParams.set('topic', label.toLowerCase().replace(/[^a-z]+/g, '-')); else u.searchParams.delete('topic'); history.replaceState(history.state, '', u); } catch {} draw(); });
      tabs.append(b);
    });
    function paint(list, label) {
      const items = unique(rankOpinion(list));
      if (!items.length) { empty(lead); more.replaceChildren(); return; }
      lead.replaceChildren();
      const top = story(items[0], {big: true, summary: 260, cls: 'fxo-lead', kicker: label === 'All' ? 'FYNX Opinion' : label});
      lead.append(top);
      const pair = el('div', 'fxo-pair'); items.slice(1, 3).forEach(i => pair.append(story(i, {summary: 140, cls: 'fxo-feature'}))); lead.append(pair);
      const strip = el('div', 'fxo-strip'); items.slice(3, 6).forEach(i => strip.append(story(i, {cls: 'fxo-mini'}))); lead.append(strip);
      more.replaceChildren(sectionHead('More ' + (label === 'All' ? 'analysis & opinion' : label.toLowerCase() + ' opinion')));
      const grid = el('div', 'fxo-grid'); items.slice(6, 18).forEach(i => grid.append(story(i, {cls: 'fxo-card', summary: 110}))); more.append(grid);
      mostRead.replaceChildren(el('h2', '', 'Most read'));
      const ol = el('ol', 'fxo-most'); items.slice(0, 6).forEach(i => { const li = el('li'); const a = el('a', '', i.title); a.href = storyHref(i); li.append(a, el('small', '', i.source || '')); ol.append(li); }); mostRead.append(ol);
    }
    async function draw() {
      const [label, cat] = TABS[active];
      const first = cached(cat); if (first.length) paint(first, label); else { skeleton(lead, 3, 'fxo-skel'); more.replaceChildren(); }
      const list = await headlines(cat);
      if (TABS[active][1] !== cat) return;
      if (list.length) paint(list, label); else if (!first.length) { const fallback = await headlines('all'); paint(fallback, label); }
    }
    draw();
    // a small video rail: newest videos play on the Video page
    (async () => {
      const lib = saved(VKEY, 7 * 864e5) || await library();
      if (!videos || !lib.length) return;
      videos.replaceChildren(el('h2', '', 'Watch'));
      lib.slice(0, 4).forEach(v => { const a = el('a', 'fxo-video'); a.href = '/video?v=' + encodeURIComponent(ytId(v)); const i = el('img'); i.src = thumb(v); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; const s = el('span'); s.append(el('b', '', v.title), el('small', '', (v.show || v.publisher || '') + ' · ' + ago(v.publishedAt))); a.append(i, s); videos.append(a); });
      const all = el('a', 'fxd-more', 'All videos →'); all.href = '/video'; videos.append(all);
    })();
    setInterval(() => { if (!document.hidden) draw(); }, REFRESH);
    window.addEventListener('fynx:news-updated', () => { if (!document.hidden) draw(); });
    document.addEventListener('fynx:edition-change', draw);
  }

  /* =====================================================================
     BUSINESSWEEK
     ===================================================================== */
  function businessweekPage() {
    const cover = main.querySelector('[data-bw-cover]'), grid = main.querySelector('[data-bw-grid]'), sections = main.querySelector('[data-bw-sections]'), issue = main.querySelector('[data-bw-issue]');
    const monday = new Date(); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    if (issue) issue.textContent = 'Week of ' + monday.toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'});
    const DESKS = [['Companies & deals', 'industries', '/news/industries'], ['Technology', 'technology', '/news/technology'], ['Economics', 'economics', '/news/economics'], ['Finance', 'finance', '/news/finance'], ['Energy', 'energy', '/news/energy'], ['World', 'world', '/news/world']];
    function magazineCover(items) {
      const c = el('a', 'bw-cover'); c.href = storyHref(items[0]);
      const pic = el('div', 'bw-cover-photo'); pic.append(picture(items[0])); c.append(pic);
      const mast = el('div', 'bw-cover-mast'); mast.append(el('span', 'bw-mast-fynx', 'FYNX'), el('span', 'bw-mast-name', 'Businessweek'));
      c.append(mast, el('p', 'bw-cover-line', items[0].title));
      const list = el('div', 'bw-cover-inside'); list.append(el('b', '', 'In this issue'));
      items.slice(1, 4).forEach(i => list.append(el('span', '', i.title)));
      const wrap = el('div', 'bw-cover-card'); wrap.append(c, list);
      return wrap;
    }
    function paint(all, desks) {
      const items = unique(all.filter(i => i.title));
      if (!items.length) { empty(cover); return; }
      // Lead: the cover story with the biggest picture.
      cover.replaceChildren(story(items[0], {big: true, summary: 280, cls: 'bw-lead', kicker: 'Cover story'}));
      grid.replaceChildren();
      const left = el('div', 'bw-left');
      left.append(story(items[1] || items[0], {cls: 'bw-wide', summary: 200, kicker: 'The Big Take'}));
      const pair = el('div', 'bw-pair'); items.slice(2, 4).forEach(i => pair.append(story(i, {cls: 'bw-tile', summary: 120}))); left.append(pair);
      if (items[4]) left.append(story(items[4], {cls: 'bw-wide', summary: 180, kicker: 'Feature'}));
      const right = el('div', 'bw-right'); right.append(magazineCover(items.slice(0, 4)));
      const quick = el('div', 'bw-quick'); quick.append(el('h3', '', 'The week in brief'));
      items.slice(5, 11).forEach(i => { const a = el('a', '', i.title); a.href = storyHref(i); quick.append(a); });
      right.append(quick);
      grid.append(left, right);
      sections.replaceChildren();
      desks.forEach(([title, list, href]) => {
        const rest = unique(list).filter(i => !items.slice(0, 11).some(x => (x.articleId || x.url) === (i.articleId || i.url))).slice(0, 6);
        if (rest.length < 3) return;
        const sec = el('section', 'bw-section'); sec.append(sectionHead(title, href, 'All ' + title.toLowerCase()));
        const g = el('div', 'bw-section-grid'); rest.forEach((i, n) => g.append(story(i, {cls: n === 0 ? 'bw-tile is-first' : 'bw-tile', summary: n === 0 ? 150 : 0}))); sec.append(g);
        sections.append(sec);
      });
    }
    async function videosRow() {
      const lib = saved(VKEY, 7 * 864e5) || await library();
      const docs = lib.filter(v => /originals|economist|financial times|journal|reuters/i.test(v.show || '')).concat(lib).slice(0, 8);
      if (!docs.length) return;
      const sec = el('section', 'bw-section bw-videos'); sec.append(sectionHead('Watch: documentaries & reporting', '/video', 'All videos'));
      const track = el('div', 'bw-video-track');
      unique(docs).forEach(v => { const a = el('a', 'bw-video'); a.href = '/video?v=' + encodeURIComponent(ytId(v)); const i = el('img'); i.src = thumb(v); i.alt = ''; i.loading = 'lazy'; i.referrerPolicy = 'no-referrer'; a.append(i, el('b', '', v.title), el('small', '', v.show || v.publisher || '')); track.append(a); });
      sec.append(track); sections.append(sec);
    }
    async function draw() {
      const first = cached('all'); if (first.length) paint(first, DESKS.map(([t, c, h]) => [t, cached(c), h])); else skeleton(cover, 1, 'bw-skel');
      const lists = await Promise.all([headlines('all'), ...DESKS.map(d => headlines(d[1]))]);
      paint(lists[0].length ? lists[0] : first, DESKS.map(([t, , h], i) => [t, lists[i + 1], h]));
      videosRow();
    }
    draw();
    setInterval(() => { if (!document.hidden) draw(); }, REFRESH);
    window.addEventListener('fynx:news-updated', () => { if (!document.hidden) draw(); });
    document.addEventListener('fynx:edition-change', draw);
  }

  function start() { if (desk === 'video') videoPage(); else if (desk === 'opinion') opinionPage(); else if (desk === 'businessweek') businessweekPage(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true}); else start();
})();
