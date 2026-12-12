/* FYNX News search (/news/search?q=…). Type any person, company or topic and get, on one page:
 *   - who or what it is (Wikipedia summary and photo, with the link), and for a person the companies they own or run
 *   - the latest reporting: FYNX briefs from the FYNX market feed first, then other publishers from Google News
 *   - recent videos, playable here
 *   - recent coverage of each connected company
 * Every section says plainly when a source could not be checked, with a retry; nothing is filled in or guessed. */
(function () {
  'use strict';
  const root = document.querySelector('[data-news-search-page]'); if (!root) return;
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const SEARCH = /(^|\.)vercel\.app$/.test(location.hostname) || local ? '/fn/search.js' : 'https://fynxfinanceworld.vercel.app/fn/search.js';
  const FEED = local ? '/api/market-feed' : 'https://us-central1-fynx-c7a28.cloudfunctions.net/webMarketFeed';
  const SUGGEST = ['Elon Musk', 'Jensen Huang', 'Jerome Powell', 'Warren Buffett', 'Christine Lagarde', 'Sam Altman', 'Nvidia', 'Tesla', 'Apple', 'Bitcoin'];
  const RECENT_KEY = 'fynx.newsSearch.recent.v1';
  const $ = s => root.querySelector(s);
  const el = {form: $('[data-ns-form]'), input: $('[data-ns-input]'), chips: $('[data-ns-suggest]'), intro: $('[data-ns-intro]'), results: $('[data-ns-results]'),
    profile: $('[data-ns-profile]'), status: $('[data-ns-status]'), news: $('[data-ns-news]'), more: $('[data-ns-more]'), newsMeta: $('[data-ns-news-meta]'),
    videos: $('[data-ns-videos]'), videoMeta: $('[data-ns-video-meta]'), companies: $('[data-ns-companies]'), companySection: $('[data-ns-company-section]'), player: $('[data-ns-player]')};
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const words = s => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];
  const safe = u => { if (typeof u !== 'string' || !u.trim()) return ''; try { const x = new URL(u, location.origin); return x.protocol === 'https:' || x.origin === location.origin ? x.href : ''; } catch { return ''; } };
  const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
  function ago(iso) {
    const t = Date.parse(iso); if (!Number.isFinite(t)) return '';
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 60) return m <= 1 ? 'Just now' : m + ' min ago';
    const h = Math.round(m / 60); if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    const d = Math.round(h / 24); return d < 8 ? d + (d === 1 ? ' day ago' : ' days ago') : new Date(t).toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  }
  // The FYNX market feed accepts letters, numbers, spaces and . & / - only (no commas or apostrophes).
  const feedName = s => String(s || '').replace(/,?\s+(Inc\.?|Corp\.?|Corporation|Ltd\.?|LLC|plc|PLC|N\.V\.|S\.A\.|AG|SE|Holdings)$/i, '').replace(/[^\p{L}\p{N} .&/-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);

  function recent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').filter(x => typeof x === 'string').slice(0, 6); } catch { return []; } }
  function remember(q) { try { localStorage.setItem(RECENT_KEY, JSON.stringify([q, ...recent().filter(x => x.toLowerCase() !== q.toLowerCase())].slice(0, 6))); } catch {} }
  function paintChips() {
    const r = recent(), list = r.length ? r : SUGGEST;
    el.chips.innerHTML = `<span>${r.length ? 'Recent' : 'Try'}</span>` + list.map(q => `<a href="?q=${encodeURIComponent(q)}" data-q="${esc(q)}">${esc(q)}</a>`).join('') +
      (r.length ? SUGGEST.filter(s => !r.some(x => x.toLowerCase() === s.toLowerCase())).slice(0, 4).map(q => `<a href="?q=${encodeURIComponent(q)}" data-q="${esc(q)}">${esc(q)}</a>`).join('') : '');
  }

  async function getJSON(url, ms) {
    const res = await fetch(url, {signal: AbortSignal.timeout(ms), headers: {Accept: 'application/json'}});
    const body = await res.json().catch(() => null);
    if (!res.ok || !body) throw Object.assign(new Error(body?.error || 'HTTP ' + res.status), {status: res.status});
    return body;
  }
  const fynxFeed = q => getJSON(FEED + '?' + new URLSearchParams({kind: 'symbol', q, windowHours: '168'}), 30000);
  function readerHref(item) {
    const candidate = window.FYNXNewsReaderData?.href(item) || item.readerUrl;
    try {
      const u = new URL(candidate, location.origin);
      if (u.origin !== location.origin || !/^\/news\/article$/.test(u.pathname) || u.searchParams.get('id') !== item.articleId) return '';
      return u.pathname + u.search;
    } catch { return ''; }
  }
  function fromFeed(body) {
    try { window.FYNXNewsReaderData?.remember(body.items); } catch {}
    return (body.items || []).map(it => ({title: it.title, source: it.source || it.author || 'Publisher', publishedAt: it.pubDate || it.publishedAt,
      url: safe(it.link) || safe(it.sourceUrl), brief: readerHref(it), image: safe(it.imageUrl) || ''})).filter(x => x.title && (x.brief || x.url));
  }

  let seq = 0, allNews = [], shown = 0;
  function newsCard(n, lead) {
    const href = n.brief || n.url, external = !n.brief;
    const original = document.documentElement.dataset.fynxLocalized || (window.FynxTranslate?.language !== 'en' && window.FynxTranslate?.language);
    return `<article class="ns-story${lead && n.image ? ' ns-story-lead' : ''}">${lead && n.image ? `<a class="ns-story-img" href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''} tabindex="-1" aria-hidden="true"><img src="${esc(n.image)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.closest('.ns-story-img').remove()"></a>` : ''}
      <div><p class="ns-story-meta"><b>${esc(n.source)}</b>${original ? '<span class="ns-tag">Original version</span>' : ''}<span>${esc(ago(n.publishedAt))}</span>${n.brief ? '<span class="ns-tag">FYNX brief</span>' : ''}</p>
      <h3><a href="${esc(href)}"${external ? ' target="_blank" rel="noopener"' : ''}>${esc(n.title)}${external ? ' <span aria-hidden="true">↗</span><span class="ns-sr"> (opens publisher site)</span>' : ''}</a></h3></div></article>`;
  }
  function paintNews(step = 12) {
    const next = allNews.slice(0, shown + step); shown = next.length;
    el.news.innerHTML = next.map((n, i) => newsCard(n, i === 0)).join('');
    el.more.hidden = shown >= allNews.length;
  }
  function mergeNews(fynx, other) {
    const seen = new Set(), out = [];
    const key = t => words(t).slice(0, 10).join(' ');
    for (const n of [...fynx, ...other]) { const k = key(n.title); if (!k || seen.has(k)) continue; seen.add(k); out.push(n); }
    return out.sort((a, b) => (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
  }

  function paintProfile(p, q) {
    if (!p) { el.profile.hidden = true; el.profile.innerHTML = ''; return; }
    const kind = p.kind === 'person' ? 'Person' : p.kind === 'company' ? 'Company' : 'Topic';
    const companies = (p.companies || []).map(c => `<a class="ns-co" href="?q=${encodeURIComponent(feedName(c.name))}"><b>${esc(c.name)}</b>${c.ticker ? `<span>${esc(c.exchange ? c.exchange + ': ' : '')}${esc(c.ticker)}</span>` : ''}</a>`).join('');
    el.profile.innerHTML = `${p.image ? `<img class="ns-photo" src="${esc(p.image)}" alt="${esc(p.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : `<div class="ns-photo ns-initial" aria-hidden="true">${esc((p.title || q).trim().charAt(0).toUpperCase())}</div>`}
      <div class="ns-profile-body"><p class="ns-kicker">${kind}${p.ticker ? ` · <span class="notranslate">${esc(p.ticker.exchange ? p.ticker.exchange + ': ' : '')}${esc(p.ticker.symbol)}</span>` : ''}</p>
      <h2>${esc(p.title)}</h2>${p.description ? `<p class="ns-desc">${esc(p.description.charAt(0).toUpperCase() + p.description.slice(1))}</p>` : ''}
      ${p.extract ? `<p class="ns-extract">${esc(p.extract)}</p>` : ''}
      ${companies ? `<div class="ns-cos"><span>${p.kind === 'person' ? 'Companies' : 'Related'}</span>${companies}</div>` : ''}
      <p class="ns-links"><a href="${esc(p.url)}" target="_blank" rel="noopener">Background on Wikipedia ↗</a>${p.website ? `<a href="${esc(p.website)}" target="_blank" rel="noopener">${esc(host(p.website))} ↗</a>` : ''}${p.ticker ? `<a href="/tools/symbol-news?q=${encodeURIComponent(p.ticker.symbol)}">${esc(p.ticker.symbol)} symbol news →</a><a href="/tools/company-financials">Company financials →</a>` : ''}</p></div>`;
    el.profile.hidden = false;
  }

  function paintVideos(v) {
    const items = v?.items || [];
    el.videoMeta.textContent = v?.status === 'unavailable' ? 'Videos could not be checked right now.' : items.length ? `${items.length} recent ${items.length === 1 ? 'video' : 'videos'} · ${v.source}` : 'No recent videos found for this search.';
    el.videos.innerHTML = items.map(x => `<button type="button" class="ns-video" data-video="${esc(x.id)}" data-title="${esc(x.title)}">
      <span class="ns-thumb"><img src="${esc(x.thumbnail)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">${x.live ? '<i class="ns-live">LIVE</i>' : x.duration ? `<i>${esc(x.duration)}</i>` : ''}<span class="ns-play" aria-hidden="true">▶</span></span>
      <span class="ns-vtitle">${esc(x.title)}</span><span class="ns-vmeta">${esc([x.channel, x.published || ago(x.publishedAt), x.views].filter(Boolean).join(' · '))}</span></button>`).join('')
      || (v?.status === 'unavailable' ? `<p class="ns-empty">Videos could not be checked right now. <button type="button" data-ns-retry>Try again</button></p>` : `<p class="ns-empty">No videos from this month matched. <a href="https://www.youtube.com/results?search_query=${encodeURIComponent(currentQ)}" target="_blank" rel="noopener">Search YouTube ↗</a></p>`);
  }
  function play(id, title) {
    if (!/^[\w-]{11}$/.test(id)) return;
    el.player.innerHTML = `<div class="ns-player-box" role="dialog" aria-modal="true" aria-label="${esc(title)}"><button type="button" class="ns-player-close" data-ns-close aria-label="Close video">✕</button>
      <div class="ns-frame"><iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${esc(new URLSearchParams({autoplay:'1',rel:'0',playsinline:'1',...(window.FynxTranslate?.videoParams?.()||{})}).toString())}" title="${esc(title)}" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen></iframe></div>
      <p>${esc(title)} <a href="https://www.youtube.com/watch?v=${encodeURIComponent(id)}" target="_blank" rel="noopener">Open on YouTube ↗</a></p></div>`;
    el.player.hidden = false; document.documentElement.classList.add('ns-playing');
    el.player.querySelector('[data-ns-close]').focus();
  }
  function closePlayer() { if (el.player.hidden) return; el.player.hidden = true; el.player.innerHTML = ''; document.documentElement.classList.remove('ns-playing'); }

  async function paintCompanies(list, my) {
    const cos = (list || []).slice(0, 3);
    el.companySection.hidden = !cos.length; if (!cos.length) return;
    el.companies.innerHTML = cos.map(c => `<section class="ns-co-col" data-co="${esc(c.name)}"><header><h3><a href="?q=${encodeURIComponent(feedName(c.name))}">${esc(c.name)}</a></h3>${c.ticker ? `<span class="notranslate">${esc(c.ticker)}</span>` : ''}</header><div class="ns-co-list"><p class="ns-empty">Checking coverage…</p></div></section>`).join('');
    await Promise.all(cos.map(async (c, i) => {
      const box = el.companies.children[i]?.querySelector('.ns-co-list'); if (!box) return;
      try {
        const body = await fynxFeed(feedName(c.name));
        if (my !== seq) return;
        const items = fromFeed(body).slice(0, 4);
        box.innerHTML = items.length ? items.map(n => `<a href="${esc(n.brief || n.url)}"${n.brief ? '' : ' target="_blank" rel="noopener"'}><b>${esc(n.title)}</b><span>${esc(n.source)} · ${esc(ago(n.publishedAt))}</span></a>`).join('') + `<a class="ns-co-all" href="?q=${encodeURIComponent(feedName(c.name))}">All ${esc(c.name)} coverage →</a>`
          : `<p class="ns-empty">No reporting on ${esc(c.name)} in the past week. <a href="?q=${encodeURIComponent(feedName(c.name))}">Search ${esc(c.name)} →</a></p>`;
      } catch { if (my === seq) box.innerHTML = `<p class="ns-empty">Coverage could not be checked right now. <a href="?q=${encodeURIComponent(feedName(c.name))}">Search ${esc(c.name)} →</a></p>`; }
    }));
  }

  const initialTitle = document.title;
  const normalizeQuery = q => String(q || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  let currentQ = '';
  function resetSearch() {
    root.querySelector('[data-localized-hits]')?.remove();
    ++seq; currentQ = ''; allNews = []; shown = 0;
    closePlayer();
    el.input.value = ''; el.results.hidden = true; el.intro.hidden = false;
    root.classList.remove('ns-has-results');
    el.results.setAttribute('aria-busy', 'false');
    el.status.textContent = ''; document.title = initialTitle;
    el.profile.hidden = true; el.profile.innerHTML = '';
    el.news.innerHTML = ''; el.newsMeta.textContent = ''; el.more.hidden = true;
    el.videos.innerHTML = ''; el.videoMeta.textContent = '';
    el.companySection.hidden = true; el.companies.innerHTML = '';
    el.input.focus({preventScroll: true});
  }
  // Archive hits have their own dates and can outlive the live feed's seven-day window.
  async function translatedResults(q, revision) {
    const locale=document.querySelector('meta[name="fynx-page-language"]')?.content;
    if (!locale && !window.FynxTranslate?.language) return;
    let data;
    try {
      if (window.FynxTranslate?.pack) data=await window.FynxTranslate.pack();
      else if(locale) data=await getJSON('/assets/i18n/'+encodeURIComponent(locale)+'.json',4000);
    } catch { return; }
    if (!data || revision!==seq) return;
    const terms=words(q), rows=data.stories.filter(s=>{
      const text=words([s.title,s.originalTitle,s.description,...(s.symbols||[])].join(' ')).join(' ');
      return terms.length && terms.every(t=>text.includes(t));
    }).slice(0,24);
    if (!rows.length) return;
    const group=document.createElement('section');group.dataset.localizedHits='';
    const heading=document.createElement('h2');heading.textContent=data.labels['Translated articles']||'Translated articles';group.append(heading);
    for (const row of rows) {
      const item=document.createElement('p'), link=document.createElement('a'),time=document.createElement('time');
      link.href=row.url;link.textContent=row.title;time.dateTime=row.publishedAt;
      time.textContent=new Intl.DateTimeFormat(locale||window.FynxTranslate.language,{dateStyle:'medium',timeZone:'UTC'}).format(new Date(row.publishedAt));
      item.append(link,' · ',time);group.append(item);
    }
    el.news.parentElement.prepend(group);
  }
  async function run(q, {push = true} = {}) {
    q = normalizeQuery(q);
    if (q.length < 2) { el.input.focus(); return; }
    const my = ++seq; currentQ = q; el.input.value = q; remember(q); paintChips(); closePlayer();
    if (push) { const u = new URL(location.href); u.searchParams.set('q', q); history.pushState({q}, '', u); }
    document.title = document.documentElement.dataset.fynxLocalized ? q+' — '+document.querySelector('h1').textContent+' | FYNX' : `${q} — News, videos and companies | FYNX`;
    el.intro.hidden = true; el.results.hidden = false; root.classList.add('ns-has-results');
    el.status.textContent = `Searching the latest reporting on ${q}…`; el.results.setAttribute('aria-busy', 'true');
    el.profile.hidden = true; el.news.innerHTML = '<div class="ns-skel"></div><div class="ns-skel"></div><div class="ns-skel"></div>'; el.more.hidden = true; el.newsMeta.textContent = '';
    el.videos.innerHTML = '<div class="ns-skel ns-skel-v"></div><div class="ns-skel ns-skel-v"></div><div class="ns-skel ns-skel-v"></div>'; el.videoMeta.textContent = ''; el.companySection.hidden = true;
    root.querySelector('[data-localized-hits]')?.remove();
    translatedResults(q,my);
    const clean = feedName(q);
    const [wide, fynx] = await Promise.allSettled([getJSON(SEARCH + '?q=' + encodeURIComponent(q), 25000), clean.length >= 2 ? fynxFeed(clean) : Promise.reject(new Error('skip'))]);
    if (my !== seq) return;
    const body = wide.status === 'fulfilled' ? wide.value : null;
    const fynxItems = fynx.status === 'fulfilled' ? fromFeed(fynx.value) : [];
    const other = (body?.news?.items || []).map(n => ({title: n.title, source: n.source, publishedAt: n.publishedAt, url: safe(n.url), brief: '', image: ''})).filter(n => n.url);
    allNews = mergeNews(fynxItems, other); shown = 0;
    paintProfile(body?.profile, q);
    const sources = [fynx.status === 'fulfilled' && 'FYNX market feed', body?.news?.status === 'ok' && 'Google News'].filter(Boolean);
    if (allNews.length) {
      paintNews();
      el.newsMeta.textContent = `${allNews.length} ${allNews.length === 1 ? 'report' : 'reports'} from the past 7 days · ${sources.join(' and ')}`;
    } else {
      const failed = !sources.length;
      el.news.innerHTML = `<div class="ns-none"><h3>${failed ? 'Reporting could not be checked right now.' : `No reporting on “${esc(q)}” in the past 7 days.`}</h3><p>${failed ? 'Your connection or a news source did not answer in time.' : 'Check the spelling, try the full name, or search a related company.'}</p>${failed ? '<button type="button" data-ns-retry>Try again</button>' : ''}</div>`;
      el.newsMeta.textContent = '';
    }
    paintVideos(body ? body.videos : {status: 'unavailable', items: []});
    el.results.setAttribute('aria-busy', 'false');
    el.status.textContent = allNews.length || body?.profile ? `Results for ${q}` : `Results for ${q}`;
    paintCompanies(body?.profile?.kind === 'person' ? body.profile.companies : [], my);
  }

  el.form.addEventListener('submit', e => { e.preventDefault(); run(el.input.value); });
  root.addEventListener('click', e => {
    const chip = e.target.closest('a[data-q], .ns-co, .ns-co-col h3 a, .ns-co-all, .ns-empty a[href^="?q="]');
    if (chip && !e.metaKey && !e.ctrlKey && !e.shiftKey) { const q = chip.dataset.q || new URL(chip.href).searchParams.get('q'); if (q) { e.preventDefault(); run(q); scrollTo({top: 0, behavior: 'smooth'}); return; } }
    const v = e.target.closest('[data-video]'); if (v) { play(v.dataset.video, v.dataset.title); return; }
    if (e.target.closest('[data-ns-retry]')) { run(currentQ, {push: false}); return; }
    if (e.target.closest('[data-ns-close]') || e.target === el.player) closePlayer();
  });
  el.more.addEventListener('click', () => paintNews());
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closePlayer();
    if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')) { e.preventDefault(); el.input.focus(); }
  });
  addEventListener('popstate', () => {
    const q = normalizeQuery(new URLSearchParams(location.search).get('q'));
    if (q.length >= 2) run(q, {push: false}); else resetSearch();
  });
  paintChips();
  const initial = new URLSearchParams(location.search).get('q');
  if (initial) run(initial, {push: false}); else el.input.focus({preventScroll: true});
})();
