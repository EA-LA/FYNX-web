/* FYNX TV: publisher videos, live streams and markets podcasts, shared by the Newsroom, the workspace home and the landing page.
 * Data comes from FYNX's CDN feed (fn/feed.js). The last good copy is kept in this browser so cards show instantly on the next visit.
 * Videos and live streams play in YouTube's privacy-enhanced player; podcast episodes play from the publisher's own audio file.
 * Nothing is downloaded or re-hosted by FYNX. */
(function () {
  'use strict';
  if (window.FynxTV) return;
  const BASE = /(^|\.)vercel\.app$/.test(location.hostname) ? '/fn/feed.js' : 'https://fynxfinanceworld.vercel.app/fn/feed.js';
  const TTL = {videos: 600000, live: 120000, podcasts: 1800000};
  const KEEP = {videos: 7 * 864e5, live: 6 * 36e5, podcasts: 14 * 864e5};
  const state = {}, pending = {};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const ytId = v => /^[\w-]{11}$/.test(v?.id || '') ? v.id : null;
  const okUrl = u => /^https:\/\//.test(String(u || '')) ? String(u) : '';
  const ago = iso => {
    const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
    if (!Number.isFinite(m)) return '';
    return m < 60 ? Math.max(1, m) + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : m < 10080 ? Math.round(m / 1440) + ' d ago' : new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  };
  const mins = s => s > 0 ? (s >= 3600 ? Math.floor(s / 3600) + ' h ' + Math.round((s % 3600) / 60) + ' min' : Math.max(1, Math.round(s / 60)) + ' min') : '';

  function valid(kind, d) {
    if (!d || typeof d !== 'object') return null;
    if (kind === 'podcasts') {
      const items = (d.items || []).filter(p => p && okUrl(p.artwork) && Array.isArray(p.episodes) && p.episodes.some(e => okUrl(e.audio) && e.title));
      return items.length ? {fetchedAt: d.fetchedAt, items} : null;
    }
    const clean = list => (list || []).filter(v => ytId(v) && v.title && Number.isFinite(Date.parse(v.publishedAt)));
    if (kind === 'live') { const items = clean(d.items), broadcasts = clean(d.broadcasts); return items.length || broadcasts.length ? {fetchedAt: d.fetchedAt, items, broadcasts} : null; }
    const items = clean(d.items); return items.length ? {fetchedAt: d.fetchedAt, items} : null;
  }
  function cached(kind) {
    if (state[kind]) return state[kind].data;
    try {
      const v = JSON.parse(localStorage.getItem('fynx_tv_' + kind + '_v2') || 'null');
      if (v && Date.now() - Date.parse(v.savedAt) < KEEP[kind]) { const d = valid(kind, v.data); if (d) { state[kind] = {data: d, at: 0}; return d; } }
    } catch (_) {}
    return null;
  }
  function load(kind) {
    if (!TTL[kind]) return Promise.resolve(null);
    const s = state[kind];
    if (s && s.at && Date.now() - s.at < TTL[kind]) return Promise.resolve(s.data);
    if (pending[kind]) return pending[kind];
    const ctl = typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(20000) : undefined;
    pending[kind] = fetch(BASE + '?kind=' + kind, {credentials: 'omit', signal: ctl}).then(r => r.ok ? r.json() : null).then(raw => {
      const d = valid(kind, raw);
      if (d) {
        state[kind] = {data: d, at: Date.now()};
        try { localStorage.setItem('fynx_tv_' + kind + '_v2', JSON.stringify({savedAt: new Date().toISOString(), data: d})); } catch (_) {}
        document.dispatchEvent(new CustomEvent('fynx:tv-update', {detail: {kind}}));
      }
      return d || cached(kind);
    }).catch(() => cached(kind)).finally(() => { pending[kind] = null; });
    return pending[kind];
  }

  const PLAY = '<span class="ftv-play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg></span>';
  function videoCard(v, kind) {
    const isLive = kind === 'live' && v.live;
    const img = isLive ? 'https://i.ytimg.com/vi/' + esc(v.id) + '/hqdefault_live.jpg' : 'https://i.ytimg.com/vi/' + esc(v.id) + '/hqdefault.jpg';
    return '<button type="button" class="ftv-card' + (isLive ? ' is-live' : '') + '" data-ftv-play="' + kind + ':' + esc(v.id) + '" aria-label="' + (isLive ? 'Watch live: ' : 'Play video: ') + esc(v.title) + '">'
      + '<span class="ftv-thumb"><img src="' + img + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.onerror=null;this.src=\'https://i.ytimg.com/vi/' + esc(v.id) + '/hqdefault.jpg\'">' + (isLive ? '<span class="ftv-live-pill"><i></i>Live</span>' : '') + PLAY + '</span>'
      + '<span class="ftv-meta"><span class="ftv-source">' + esc(v.show || v.publisher) + '</span><span class="ftv-time">' + (isLive ? 'On air now' : esc(ago(v.publishedAt))) + '</span></span>'
      + '<span class="ftv-title">' + esc(v.title) + '</span><span class="ftv-action">' + (isLive ? '● Watch live' : '→ Watch video') + '</span></button>';
  }
  function podcastCard(p) {
    const e = p.episodes.find(x => okUrl(x.audio)); if (!e) return '';
    return '<button type="button" class="ftv-card ftv-podcast" data-ftv-play="podcasts:' + esc(p.id) + '" aria-label="Listen: ' + esc(p.show) + ', ' + esc(e.title) + '">'
      + '<span class="ftv-thumb ftv-art"><span class="ftv-art-bg" style="background-image:url(\'' + esc(p.artwork) + '\')"></span><img src="' + esc(p.artwork) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">' + PLAY + '</span>'
      + '<span class="ftv-meta"><span class="ftv-source">' + esc(p.show) + '</span><span class="ftv-time">' + esc(ago(e.publishedAt)) + '</span></span>'
      + '<span class="ftv-title">' + esc(e.title) + '</span><span class="ftv-action">♪ Listen' + (e.duration ? ' · ' + esc(mins(e.duration)) : '') + '</span></button>';
  }
  function skeleton(n, cls) { return '<div class="ftv-grid ' + (cls || '') + '" aria-busy="true">' + Array.from({length: n}, () => '<div class="ftv-card ftv-skeleton"><span class="ftv-thumb"></span><span class="ftv-line"></span><span class="ftv-line short"></span></div>').join('') + '</div>'; }
  const match = (item, publisher) => !publisher || publisher === 'all' || String(item.publisher || '').toLowerCase().includes(String(publisher).toLowerCase());

  /** Cards for one FYNX TV tab. opts: {publisher, limit, layout} */
  function grid(kind, opts) {
    const o = opts || {}, d = state[kind]?.data || cached(kind), cls = o.layout === 'row' ? 'ftv-row' : '';
    if (!d) return skeleton(o.layout === 'row' ? 4 : 3, cls);
    if (kind === 'podcasts') {
      const list = d.items.filter(p => match(p, o.publisher)).slice(0, o.limit || 9);
      return list.length ? '<div class="ftv-grid ' + cls + '">' + list.map(podcastCard).join('') + '</div>' : '';
    }
    if (kind === 'live') {
      const on = d.items.filter(v => match(v, o.publisher)), rec = d.broadcasts.filter(v => match(v, o.publisher)).slice(0, o.limit || 9);
      let html = '';
      if (on.length) html += '<h3 class="ftv-subhead"><i class="ftv-dot"></i>On air now</h3><div class="ftv-grid">' + on.slice(0, o.limit || 9).map(v => videoCard(v, 'live')).join('') + '</div>';
      if (rec.length) html += '<h3 class="ftv-subhead">' + (on.length ? 'Latest broadcasts' : 'Latest broadcasts · live streams return during market hours') + '</h3><div class="ftv-grid">' + rec.map(v => videoCard(v, 'videos-live')).join('') + '</div>';
      return html;
    }
    const list = d.items.filter(v => match(v, o.publisher)).slice(0, o.limit || 9);
    return list.length ? '<div class="ftv-grid ' + cls + '">' + list.map(v => videoCard(v, 'videos')).join('') + '</div>' : '';
  }

  function find(kind, id) {
    if (kind === 'podcasts') return (state.podcasts?.data || cached('podcasts'))?.items.find(p => p.id === id);
    const d = state[kind === 'videos-live' ? 'live' : kind]?.data || cached(kind === 'videos-live' ? 'live' : kind);
    if (!d) return null;
    return [...(d.items || []), ...(d.broadcasts || [])].find(v => v.id === id) || (state.videos?.data || cached('videos'))?.items.find(v => v.id === id);
  }
  function dialog() {
    let dlg = document.getElementById('ftv-player');
    if (dlg) return dlg;
    dlg = document.createElement('dialog'); dlg.id = 'ftv-player'; dlg.className = 'ftv-dialog'; dlg.setAttribute('aria-labelledby', 'ftv-player-title');
    dlg.innerHTML = '<div class="ftv-frame"></div><div class="ftv-dialog-body"><p class="ftv-dialog-meta"></p><h3 id="ftv-player-title"></h3><div class="ftv-episodes" hidden></div><div class="ftv-dialog-actions"><button type="button" data-ftv-close>Close</button></div></div>';
    dlg.addEventListener('click', e => { if (e.target === dlg || e.target.closest('[data-ftv-close]')) dlg.close(); });
    dlg.addEventListener('close', () => { dlg.querySelector('.ftv-frame').replaceChildren(); dlg.classList.remove('is-audio'); const ep = dlg.querySelector('.ftv-episodes'); ep.replaceChildren(); ep.hidden = true; });
    document.body.append(dlg);
    return dlg;
  }
  // Everything plays inside FYNX: videos in the embedded player, podcast episodes in FYNX's own audio player,
  // with the show's other recent episodes listed underneath so listeners never need to leave the site.
  function play(key, episodeId) {
    const i = key.indexOf(':'), kind = key.slice(0, i), id = key.slice(i + 1), item = find(kind, id);
    if (!item) return;
    const dlg = dialog(), frame = dlg.querySelector('.ftv-frame'), list = dlg.querySelector('.ftv-episodes');
    if (kind === 'podcasts') {
      const playable = item.episodes.filter(x => okUrl(x.audio));
      const e = playable.find(x => episodeId && x.id === episodeId) || playable[0];
      if (!e) return;
      const art = document.createElement('img'); art.src = item.artwork; art.alt = ''; art.className = 'ftv-audio-art'; art.referrerPolicy = 'no-referrer';
      const audio = document.createElement('audio'); audio.controls = true; audio.autoplay = true; audio.preload = 'none'; audio.src = e.audio;
      const box = document.createElement('div'); box.className = 'ftv-audio'; box.append(art, audio);
      frame.replaceChildren(box); dlg.classList.add('is-audio');
      dlg.querySelector('.ftv-dialog-meta').textContent = item.show + ' · ' + item.publisher + ' · ' + new Date(e.publishedAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'}) + (e.duration ? ' · ' + mins(e.duration) : '');
      dlg.querySelector('h3').textContent = e.title;
      list.replaceChildren();
      if (playable.length > 1) {
        const head = document.createElement('p'); head.className = 'ftv-episodes-head'; head.textContent = 'More from ' + item.show;
        list.append(head);
        playable.forEach(x => {
          const b = document.createElement('button'); b.type = 'button'; b.className = 'ftv-episode' + (x === e ? ' is-current' : '');
          b.setAttribute('aria-current', x === e ? 'true' : 'false');
          const t = document.createElement('span'); t.textContent = x.title;
          const m = document.createElement('small'); m.textContent = new Date(x.publishedAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) + (x.duration ? ' · ' + mins(x.duration) : '');
          b.append(t, m);
          b.addEventListener('click', () => play(key, x.id));
          list.append(b);
        });
        list.hidden = false;
      } else list.hidden = true;
    } else {
      if (!ytId(item)) return;
      const f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(item.id) + '?' + new URLSearchParams({autoplay:'1',rel:'0',playsinline:'1',...(window.FynxTranslate?.videoParams?.()||{})});
      f.title = item.title; f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'; f.allowFullscreen = true; f.referrerPolicy = 'strict-origin-when-cross-origin';
      frame.replaceChildren(f);
      dlg.querySelector('.ftv-dialog-meta').textContent = (item.show || item.publisher) + ' · ' + (kind === 'live' && item.live ? 'Live now' : new Date(item.publishedAt).toLocaleString(undefined, {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'}));
      dlg.querySelector('h3').textContent = item.title;
      list.replaceChildren(); list.hidden = true;
    }
    if (dlg.open) return;
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  }
  document.addEventListener('click', e => { const b = e.target.closest('[data-ftv-play]'); if (b) { e.preventDefault(); play(b.dataset.ftvPlay); } });

  /* Compact rows for the workspace home and the landing page: <div data-fynx-tv-row="watch|listen"></div>.
     "watch" = live streams first, then the newest videos; "listen" = the newest podcast episodes. */
  function rowHtml(type) {
    if (type === 'listen') return grid('podcasts', {layout: 'row', limit: 4});
    const live = state.live?.data || cached('live'), vids = state.videos?.data || cached('videos');
    if (!live && !vids) return skeleton(4, 'ftv-row');
    const on = (live?.items || []).filter(v => !v.world).slice(0, 2);
    const seen = new Set(on.map(v => v.id));
    const rest = (vids?.items || live?.broadcasts || []).filter(v => !seen.has(v.id)).slice(0, 4 - on.length);
    return '<div class="ftv-grid ftv-row">' + on.map(v => videoCard(v, 'live')).join('') + rest.map(v => videoCard(v, vids ? 'videos' : 'videos-live')).join('') + '</div>';
  }
  function mountRows() {
    const rows = Array.from(document.querySelectorAll('[data-fynx-tv-row]'));
    if (!rows.length) return;
    const draw = () => rows.forEach(r => { const h = rowHtml(r.dataset.fynxTvRow); if (h && r.dataset.ftvHtml !== h) { r.innerHTML = h; r.dataset.ftvHtml = h; } });
    draw();
    const need = new Set(rows.flatMap(r => r.dataset.fynxTvRow === 'listen' ? ['podcasts'] : ['live', 'videos']));
    const refresh = () => { if (!document.hidden) need.forEach(k => load(k)); };
    // Wait until the rows are near the screen so the first paint of the page is never slowed down.
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { io.disconnect(); refresh(); setInterval(refresh, 15 * 60000); } }, {rootMargin: '600px'});
      rows.forEach(r => io.observe(r));
    } else { refresh(); setInterval(refresh, 15 * 60000); }
    document.addEventListener('fynx:tv-update', draw);
  }
  window.FynxTV = {load, grid, play, cached};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountRows, {once: true}); else mountRows();
})();
