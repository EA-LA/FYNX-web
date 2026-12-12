/* Shared News experience: public data renders independently of membership services. */
(function () {
  'use strict';
  const app = document.querySelector('[data-news-intelligence]');
  if (!app) return;
  function positionNewsHeading() {
    if (location.pathname !== '/news' || !document.body.hasAttribute('data-fynx-terminal')) return;
    const shell = app.closest('.fn-news-page'), heading = app.querySelector('.fn-heading');
    const tabs = shell?.querySelector('.news-mode-toggle');
    if (heading && tabs && tabs.parentElement === shell) shell.insertBefore(heading,tabs);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',positionNewsHeading,{once:true});
  else positionNewsHeading();
  const D = window.FYNXMarketIntelligenceData, started = performance.now();
  const $ = selector => app.querySelector(selector), $$ = selector => [...app.querySelectorAll(selector)];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  const date = value => { const d = new Date(value); return Number.isFinite(d.getTime()) ? d.toLocaleString(undefined, {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'}) : 'Date unavailable'; };
  const link = value => D?.safeURL(value);
  const bookmark = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M6 4h12v17l-6-4-6 4V4Z"/></svg>';
  const REFRESH_MS = 900000;
  let edition = window.FynxEdition?.get() || 'us';
  let fallbackNote = '';
  const TOPIC = {forex:/\b(dollar|euro|yen|sterling|pound|currenc\w*|forex|FX|yuan|franc|peso|rupee|won|lira)\b/i, crypto:/\b(bitcoin|crypto\w*|ether|ethereum|stablecoins?|blockchain|solana|XRP|tokens?|Coinbase|Binance|BTC|ETH)\b/i, stocks:/\b(stocks?|shares|equit\w+|Nasdaq|S&P|Dow|earnings|IPO|Wall Street)\b/i, macro:/\b(inflation|Fed|central banks?|rates?|GDP|jobs|payrolls?|CPI|econom\w+|recession|ECB|BoE|BoJ|yields?|tariffs?)\b/i, commodities:/\b(oil|crude|gold|silver|copper|gas|OPEC|wheat|corn|commodit\w+|metals?)\b/i, world:/./};
  let category = 'all', rows = [], limit = 20, newsRun = 0, releaseRun = 0, headlineState = 'loading', mediaCategory = 'videos', region = 'all', releaseRows = [], releaseState;
  let newsInFlight = false, releasesInFlight = false, newsRequestedAt = 0, releasesRequestedAt = 0;
  let refreshTimer = null, pageActive = true;
  const releaseRequests = new Map();
  const savedItems = new Map();
  const isOfficial = item => item.kind === 'official-release' || item.category === 'official';
  const editionLabel = () => window.FynxEdition?.editions?.find(item => item.id === edition)?.label || ({us:'US',uk:'UK',global:'Global','middle-east':'Middle East','latin-america':'Latin America'}[edition] || edition.charAt(0).toUpperCase()+edition.slice(1));
  const editionSources = code => D?.sourcesForEdition ? D.sourcesForEdition(code) : D?.officialSources || [];
  function currentItems(items, code = edition, selected = category, official = false, window = 24) {
    const now = Date.now(), allowed = new Set(editionSources(code).map(source => source.id));
    return (items || []).filter(item => {
      const time = Date.parse(item.publishedAt || item.pubDate), release = official || isOfficial(item);
      const hours = release && official ? 720 : item.schemaVersion===2 ? 168 : window;
      return Number.isFinite(time) && time <= now + 300000 && time >= now - hours*3600000 && (!item.edition || item.edition === code) && (!release || !D?.sourcesForEdition || allowed.has(item.sourceId));
    });
  }
  function sameEdition(result, code) { return result && (result.edition === code || (!result.edition && code === 'us')); }
  function requestReleases(force, code) {
    if (releaseRequests.has(code)) return releaseRequests.get(code);
    let request;
    try { request = D.loadOfficialReleases({force,edition:code,timeoutMs:6500}); } catch (error) { request = Promise.reject(error); }
    const task = Promise.resolve(request).finally(() => { if (releaseRequests.get(code) === task) releaseRequests.delete(code); });
    releaseRequests.set(code,task); return task;
  }
  function contextSection() {
    const mapped = {all:'markets',stocks:'markets',forex:'finance',crypto:'technology',macro:'economics',commodities:'energy',analysis:'economics'}[category] || category;
    // Country editions should not acquire a misleading US Capitol/NYSE image.
    if (edition !== 'us' && ['markets','economics','politics','energy'].includes(mapped)) return 'world';
    if (mapped === 'finance' && !['global','uk','europe'].includes(edition)) return 'world';
    return mapped;
  }
  function addThumbs(list) {
    if (!window.FYNXNewsroomMedia?.thumb) return;
    document.querySelectorAll('[data-news-stories] [data-thumb-index]').forEach(article => {
      const item = list[Number(article.dataset.thumbIndex)], host = article.querySelector('.fn-story-content'); if (!item || !host) return;
      try { const pic = window.FYNXNewsroomMedia.thumb(item); if (pic) host.prepend(pic); const credit=window.FYNXNewsroomMedia.attribution?.(item);if(credit)host.append(credit); } catch (_) {}
    });
  }
  function addLeadImage(item) {
    const container = $('.fn-lead .fn-story-content'); if (!container || !item) return;
    if (Object.prototype.hasOwnProperty.call(item,'imageUrl')) {
      const figure=window.FYNXNewsroomMedia?.canonicalFigure(item,{className:'fn-lead-image',loading:'eager'});
      if(figure)container.insertBefore(figure,container.firstChild);
      return;
    }
    const media = item.image, url = link(media?.url), source = link(media?.sourceURL), license = link(media?.licenseURL);
    let figure;
    if (url && source && license && media.credit && /^https:\/\/creativecommons\.org\/(?:licenses\/(?:by|by-sa)\/(?:3\.0|4\.0)|publicdomain\/zero\/1\.0)\/?$/.test(license)) {
      figure = document.createElement('figure'); figure.className = 'fn-lead-image fn-source-image';
      const img = document.createElement('img'); img.src = url; img.alt = media.alt || 'Image supplied by '+(media.source || item.source); img.loading = 'eager'; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
      img.addEventListener('error',() => figure.remove(),{once:true});
      const caption = document.createElement('figcaption'); caption.append(document.createTextNode('Source image · '));
      const credit = document.createElement('a'); credit.href = source; credit.textContent = media.credit;
      const rights = document.createElement('a'); rights.href = license; rights.textContent = media.license || 'Image license';
      [credit,rights].forEach(anchor => {anchor.target = '_blank';anchor.rel = 'noopener noreferrer';});
      caption.append(credit,document.createTextNode(' · '),rights); figure.append(img,caption);
    } else figure = window.FYNXNewsroomMedia?.createFigure(contextSection(),{className:'fn-lead-image',loading:'eager',story:item});
    if (figure) container.insertBefore(figure,container.firstChild);
  }
  function saveButton(item, prefix) {
    const id = prefix + item.id; savedItems.set(id, item);
    return '<button type="button" class="fn-save" data-save-source="'+esc(id)+'" aria-label="Save source: '+esc(item.title)+'" title="Save with your research notes">'+bookmark+'</button>';
  }
  function empty(title, detail) { return '<div class="fn-empty"><h3>'+esc(title)+'</h3><p>'+esc(detail)+'</p><a href="#watch-listen">Explore publisher libraries ↓</a></div>'; }
  function renderHeadlines() {
    rows = currentItems(rows);
    for (const key of savedItems.keys()) if (key.startsWith('headline:')) savedItems.delete(key);
    const query = $('[data-news-search]').value.trim().toLowerCase();
    const matched = rows.filter(item => !query || [item.title,item.source,item.sourceId,isOfficial(item)?'official release':'headline'].join(' ').toLowerCase().includes(query));
    const countLabel = matched.some(isOfficial) ? ' item' : ' headline';
    $('[data-news-count]').textContent = matched.length + countLabel + (matched.length === 1 ? '' : 's');
    $('[data-news-more]').hidden = matched.length <= limit;
    $('[data-news-more]').textContent = matched.some(isOfficial) ? 'Show more coverage' : 'Show more headlines';
    const noteHTML = fallbackNote && !query ? '<p class="fn-fallback-note" role="status">'+esc(fallbackNote)+'</p>' : '';
    $('[data-news-stories]').innerHTML = noteHTML + (matched.length ? matched.slice(0,limit).map((item,index) => {
      const url = window.FYNXNewsReaderData?.href(item) || '/news/article'; if (!link(item.url)) return '';
      const official = isOfficial(item), saved = item.status === 'cached' || item.stale === true;
      return (index===1?'<div class="fn-following-heading"><span>Latest coverage</span><span>Source · publication date</span></div>':'')+'<article class="fn-story '+(index===0?'fn-lead':'')+'" data-article-id="'+esc(item.articleId||item.id)+'" data-story-kind="'+(official?'official-release':item.kind==='analysis'?'analysis':'headline')+'"'+(index>0?' data-thumb-index="'+index+'"':'')+'><div class="fn-story-content"><div class="fn-story-topline">'+(index===0?'<span class="fn-lead-flag">'+(official?'OFFICIAL RELEASE':'TOP STORY')+'</span>':'')+'<span class="fn-story-source">'+esc(item.source)+'</span><span class="fn-story-category">'+esc(official?'Official release':category==='all'?'Market news':category)+'</span></div><h3><a class="fn-story-link" href="'+esc(url)+'">'+esc(item.title)+' <span aria-hidden="true">→</span></a></h3><div class="fn-story-date"><time datetime="'+esc(item.publishedAt)+'">'+esc(date(item.publishedAt))+'</time>'+(item.via?' · via '+esc(item.via):'')+(saved?'<span class="fn-story-saved">Saved coverage</span>':'')+'</div></div>'+saveButton(item,'headline:')+'</article>';
    }).join('') : empty(query?'No headlines match your search.':headlineState==='loading'?'Checking the latest coverage.':headlineState==='unavailable'?'Loading the latest coverage.':'Fresh coverage for this desk is on its way.',query?'Try another phrase or choose a different market.':'Sources refresh every few minutes. Meanwhile, the official video, audio and institution libraries below are ready to explore.'));
    window.FYNXNewsReaderData?.prefetch(matched.slice(0,6));
    addThumbs(matched);
    addLeadImage(matched[0]);
  }
  function status(result, target) {
    const prefix = result.status === 'cached' ? 'Latest coverage' : result.status === 'unavailable' ? 'Updating' : result.coverage === 'official-releases' ? 'Official releases' : result.stale || result.partial ? 'Partly refreshed' : 'Updated';
    target.textContent = prefix + (result.fetchedAt ? ' · retrieved '+date(result.fetchedAt) : '') + (result.status !== 'fresh' || result.stale || result.partial ? '. '+result.message : ' · Updates automatically every 15 minutes · Publication times shown.');
  }
  async function loadNews(force=false) {
    const run = ++newsRun, requested = category, code = edition;
    newsInFlight = true; newsRequestedAt = Date.now();
    scheduleRefresh();
    const candidate = D.getCachedHeadlines(requested,{edition:code}), cached = sameEdition(candidate,code) ? candidate : null;
    rows = currentItems(cached?.items,code,requested); headlineState = cached?.status || 'loading'; limit = 20;
    if (cached) { renderHeadlines(); status(cached,$('[data-news-status]')); }
    else { renderHeadlines(); $('[data-news-status]').textContent = 'Checking '+editionLabel()+' '+(requested==='all'?'all markets':requested)+' coverage…'; }
    $('[data-news-refresh]').disabled = true; $('[data-news-stories]').setAttribute('aria-busy','true');
    let result;
    try { result = await D.loadHeadlines(requested,{force,edition:code,timeoutMs:6500}); }
    catch { result = cached || {edition:code,items:[],status:'unavailable',message:'Open the publisher libraries below or try again.'}; }
    if (run !== newsRun || code !== edition) return;
    if (!sameEdition(result,code)) result = {edition:code,items:[],status:'unavailable',message:'This edition could not be refreshed. Try again.'};
    let items = currentItems(result.items,code,requested).filter(item => requested === 'all' || !isOfficial(item));
    fallbackNote = '';
    // A desk is never left empty: widen to the past week, then to matching stories in all markets,
    // then to the Global edition, and say plainly which one is shown.
    if (!items.length && requested !== 'all') {
      const label = editionLabel()+' '+requested;
      const week = currentItems(result.items,code,requested,false,168).filter(item => !isOfficial(item));
      if (week.length) { items = week; fallbackNote = 'No '+label+' headlines in the past 24 hours — showing the latest from the past 7 days.'; }
      else {
        const match = TOPIC[requested];
        const all = await D.loadHeadlines('all',{edition:code,timeoutMs:6500}).catch(() => null);
        const pick = all && match ? currentItems(all.items,code,'all',false,72).filter(item => !isOfficial(item) && match.test(item.title || '')) : [];
        if (pick.length) { items = pick; fallbackNote = 'No '+label+' desk headlines right now — showing '+requested+' stories from all '+editionLabel()+' coverage.'; }
        else if (code !== 'global') {
          const glob = await D.loadHeadlines(requested,{edition:'global',timeoutMs:6500}).catch(() => null);
          const g = glob ? currentItems(glob.items,'global',requested,false,72).filter(item => !isOfficial(item)) : [];
          if (g.length) { items = g; fallbackNote = 'No '+label+' headlines right now — showing the Global edition '+requested+' desk.'; }
        }
        // Last resort: the desk still shows real, dated market coverage rather than an empty box.
        if (!items.length && all) {
          const latest = currentItems(all.items,code,'all',false,168).filter(item => !isOfficial(item));
          if (latest.length) { items = latest; fallbackNote = 'No '+label+' headlines right now — showing the latest '+editionLabel()+' market coverage. This desk checks again automatically.'; }
        }
      }
    }
    if (run !== newsRun || code !== edition) return;
    rows = items; headlineState = result.status; renderHeadlines(); status(result,$('[data-news-status]'));
    newsInFlight = false; $('[data-news-refresh]').disabled = false; $('[data-news-stories]').setAttribute('aria-busy','false');
    app.dataset.feedReady = result.status; app.dataset.feedEdition = code; app.dataset.feedMs = String(Math.round(performance.now()-started));
    scheduleRefresh();
  }
  function availablePublishers() {
    return D.publishers.filter(p => Array.isArray(p.editions) ? p.editions.includes(edition) || p.editions.includes('global') : ['us','global'].includes(edition) || !['cnbc','wsj','yahoo'].includes(p.id));
  }
  function renderMediaOptions() {
    const select = $('[data-media-publisher]'), previous = select.value;
    select.innerHTML = '<option value="all">All publishers</option>';
    availablePublishers().forEach(p => select.add(new Option(p.name,p.id)));
    if (availablePublishers().some(p => p.id === previous)) select.value = previous;
    let note = $('.fn-media-edition');
    if (!note) {note = document.createElement('p');note.className = 'fn-media-edition fn-source-note';$('[data-media-grid]').before(note);}
    note.textContent = editionLabel()+' edition · Global publisher libraries. Library contents and regional access are set by each publisher.';
  }
  /* ---- FYNX TV: videos, live streams and podcasts come from the shared FynxTV module (assets/js/fynx-tv.js). ---- */
  document.addEventListener('fynx:tv-update', e => { if (e.detail?.kind === mediaCategory || (mediaCategory === 'live' && e.detail?.kind === 'live')) renderMedia(); });
  setInterval(() => { if (!document.hidden && window.FynxTV && ['videos', 'live', 'podcasts'].includes(mediaCategory)) window.FynxTV.load(mediaCategory); }, 60000);
  let mediaLimit = 9;
  function renderMedia() {
    const publisher = $('[data-media-publisher]').value, topic = $('[data-media-topic]').value;
    const selected = availablePublishers().filter(p => (publisher==='all'||p.id===publisher) && (topic==='all'||p.topics.includes(topic)));
    const cards = selected.flatMap(p => p.destinations.filter(d => d.category===mediaCategory).map(d => {
      const url = link(d.url); if (!url) return '';
      return '<article class="fn-media-card"><div class="fn-media-brand"><span class="fn-media-monogram" aria-hidden="true">'+esc(p.name==='The Wall Street Journal'?'WSJ':p.name==='Financial Times'?'FT':p.id==='cnbc'?'CNBC':p.id==='bloomberg'?'B':p.id==='yahoo'?'Y!':p.name.slice(0,3).toUpperCase())+'</span><span class="fn-media-type">'+esc(d.categoryLabel)+'</span></div><h3>'+esc(p.name)+'</h3><p>'+esc(p.summary)+'</p><div class="fn-media-topics">'+p.topics.map(t=>'<span>'+esc(t)+'</span>').join('<span aria-hidden="true"> · </span>')+'</div><p class="fn-media-access">'+esc(d.access)+'</p><a class="fn-media-action" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+(mediaCategory==='podcasts'?'Explore podcasts':mediaCategory==='live'?'Open broadcast page':'Explore videos')+' <span aria-hidden="true">↗︎</span></a></article>';
    }));
    const pubName = publisher === 'all' ? 'all' : (availablePublishers().find(p => p.id === publisher)?.name || publisher);
    // FYNX TV plays every video, live broadcast and podcast episode on FYNX itself. When it is running, the
    // publisher's own library pages are not shown: visitors watch and listen here instead of being sent away.
    const tvOn = !!window.FynxTV && ['videos', 'live', 'podcasts'].includes(mediaCategory);
    let tv = tvOn ? window.FynxTV.grid(mediaCategory, {publisher: pubName, limit: mediaLimit}) : '';
    if (window.FynxTV) window.FynxTV.load(mediaCategory);
    if (tvOn && mediaCategory === 'videos') {
      const total = window.FynxTV.grid(mediaCategory, {publisher: pubName, limit: 999}).split('data-ftv-play=').length - 1;
      const shown = tv.split('data-ftv-play=').length - 1;
      if (total > shown) tv += '<button type="button" class="ftv-more" data-media-more>Show more videos</button>';
    }
    const libraries = !tvOn && cards.length ? '<div class="fn-media-libraries">' + cards.join('') + '</div>' : '';
    $('[data-media-grid]').innerHTML = tv || libraries ? tv + libraries : '<div class="fn-empty"><h3>No '+(tvOn?'programmes':'libraries')+' match these filters.</h3><p>Choose another publisher or topic to see more coverage.</p><button type="button" class="fn-refresh" data-media-reset>Clear filters</button></div>';
    $('[data-media-grid]').setAttribute('aria-live','polite');
  }
  function institutionRegion(item) {
    if (['fed','bea','bls','imf'].includes(item.id) || item.region === 'United States') return 'us';
    if (item.id === 'boj' || item.region === 'Japan') return 'japan';
    if (['boe','ecb'].includes(item.id) || ['Europe','United Kingdom'].includes(item.region)) return 'europe';
    return item.editions?.[0] || item.region;
  }
  function sourceMatchesRegion(source) { return region === 'all' || institutionRegion(source) === region; }
  function renderOfficialSidebar() {
    const target = $('.fn-terminal-sources'); if (!target) return;
    const sources = editionSources(edition);
    target.innerHTML = '<div class="fn-terminal-sources-heading"><h3>Official sources</h3><a href="#official-sources">All sources ↗︎</a></div><p class="fn-source-note">'+esc(editionLabel())+' edition</p>'+sources.map(source => '<a href="#official-sources" data-source-jump="'+esc(source.id)+'"><span>'+esc(source.name)+'</span><span aria-hidden="true">→</span></a>').join('')+(sources.length?'':'<p class="fn-source-note">No official release feed is configured for this edition.</p>');
  }
  function renderInstitutions() {
    const sources = editionSources(edition), ids = new Set(sources.map(source => source.id));
    let institutions = D.institutions;
    if (D.sourcesForEdition) {
      institutions = D.institutions.filter(item => edition === 'global' || ids.has(item.id) || (edition === 'us' && item.id === 'bls'));
      institutions = [...institutions,...sources.filter(source => !institutions.some(item => item.id === source.id)).map(source => ({...source,url:source.website,region:editionLabel(),summary:'Official publications and announcements.'}))];
    }
    const filtered = institutions.filter(sourceMatchesRegion);
    $('[data-institution-list]').innerHTML = filtered.length ? filtered.map(item => '<div class="fn-institution"><div><span>'+esc(item.region)+'</span><h3>'+esc(item.name)+'</h3><p>'+esc(item.summary)+' FYNX reads its releases and summarises them in the newsroom.</p></div></div>').join('') : '<p class="fn-source-note">No institutions match this edition and regional filter.</p>';
    $$('[data-region]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.region === region)));
    renderOfficialSidebar(); renderReleases();
  }
  function renderReleases() {
    releaseRows = currentItems(releaseRows,edition,'all',true);
    for (const key of savedItems.keys()) if (key.startsWith('release:')) savedItems.delete(key);
    const configured = editionSources(edition), allowed = new Set(configured.filter(sourceMatchesRegion).map(source => source.id));
    const items = releaseRows.filter(item => region === 'all' || allowed.has(item.sourceId));
    const sources = releaseState?.sources || [];
    const sourceLinks = configured.filter(sourceMatchesRegion).map(source => {
      const state = sources.find(row => row.id === source.id);
      return '<span class="fn-release-source">'+esc(source.name)+'</span>'+(state?'<span> '+esc(state.status==='fresh'?'Refreshed':state.status==='cached'?'Saved releases':'Website available')+(state.fetchedAt?' · '+esc(date(state.fetchedAt)):'')+'</span>':'');
    });
    $('[data-release-list]').innerHTML = (items.length ? items.slice(0,12).map(item => '<article class="fn-release"><div class="fn-story-topline"><span class="fn-story-source">'+esc(item.source)+'</span>'+saveButton(item,'release:')+'</div><h4><a href="'+esc(window.FYNXNewsReaderData?.href(item)||'/news/article')+'">'+esc(item.title)+' →</a></h4><time datetime="'+esc(item.publishedAt)+'">'+esc(date(item.publishedAt))+'</time></article>').join('') : '<div class="fn-empty"><h3>'+(region==='japan'?'Explore Japan’s official policy calendar.':'Open the original releases.')+'</h3><p>'+(region==='japan'?'The Bank of Japan website includes scheduled meetings, decisions and minutes.':sourceLinks.length?'Recent dated releases will appear when the selected institutions publish them.':'No official release feed matches this edition and regional filter.')+'</p></div>')+(sourceLinks.length?'<div class="fn-release-sources">'+sourceLinks.map(source => '<p>'+source+'</p>').join('')+'</div>':'');
  }
  async function loadReleases(force=false) {
    const run = ++releaseRun, code = edition;
    releasesInFlight = true; releasesRequestedAt = Date.now();
    scheduleRefresh();
    const candidate = D.getCachedOfficialReleases({edition:code}), cached = sameEdition(candidate,code) ? candidate : null;
    releaseRows = currentItems(cached?.items,code,'all',true); releaseState = cached; renderReleases();
    if (cached) status(cached,$('[data-release-status]'));
    else $('[data-release-status]').textContent = 'Checking '+editionLabel()+' official releases…';
    $('[data-release-refresh]').disabled = true;
    let result;
    try { result = await requestReleases(force,code); }
    catch { result = cached || {edition:code,items:[],status:'unavailable',message:'Official source websites remain available below.'}; }
    if (run !== releaseRun || code !== edition) return;
    releaseState = sameEdition(result,code) ? result : {edition:code,items:[],status:'unavailable',message:'Official releases for this edition could not be refreshed.'};
    releaseRows = currentItems(releaseState.items,code,'all',true); renderReleases(); status(releaseState,$('[data-release-status]'));
    releasesInFlight = false; $('[data-release-refresh]').disabled = false; app.dataset.releasesReady = releaseState.status; app.dataset.releasesEdition = code;
    scheduleRefresh();
  }
  function pruneExpired() {
    const nextRows = currentItems(rows), nextReleases = currentItems(releaseRows,edition,'all',true);
    if (nextRows.length !== rows.length) { rows = nextRows; renderHeadlines(); }
    if (nextReleases.length !== releaseRows.length) { releaseRows = nextReleases; renderReleases(); }
  }
  function scheduleRefresh() {
    window.clearTimeout(refreshTimer); refreshTimer = null;
    if (!pageActive || document.visibilityState !== 'visible') return;
    const deadlines = [];
    if (!newsInFlight) deadlines.push(newsRequestedAt + REFRESH_MS);
    if (!releasesInFlight) deadlines.push(releasesRequestedAt + REFRESH_MS);
    if (!deadlines.length) return;
    // Each selection starts its own five-minute deadline. A fixed polling
    // interval would skip the first tick after a category or edition change.
    refreshTimer = window.setTimeout(refreshVisible, Math.max(0,Math.min(...deadlines)-Date.now()));
  }
  function refreshVisible() {
    window.clearTimeout(refreshTimer); refreshTimer = null;
    if (!pageActive || document.visibilityState !== 'visible') return;
    pruneExpired(); const now = Date.now();
    if (!newsInFlight && now-newsRequestedAt >= REFRESH_MS) loadNews();
    if (!releasesInFlight && now-releasesRequestedAt >= REFRESH_MS) loadReleases();
    scheduleRefresh();
  }
  app.addEventListener('click',event=>{
    const jump=event.target.closest('a[data-source-jump]');
    if (jump&&D) { const source=editionSources(edition).find(item=>item.id===jump.dataset.sourceJump); if (source) { region=institutionRegion(source); if (!['us','europe','japan'].includes(region)) region='all'; renderInstitutions(); } return; }
    const button=event.target.closest('button'); if (!button) return;
    if (button.hasAttribute('data-news-plan')) { if(window.FYNXNewsMembership) window.FYNXNewsMembership.openPlans(); else location.href='/pro?tool=watchlist#plans'; }
    if (button.hasAttribute('data-save-source')) { $('[data-news-announcement]').textContent=''; const item=savedItems.get(button.dataset.saveSource); if(item&&window.FYNXNewsMembership) Promise.resolve(window.FYNXNewsMembership.saveResearch(item)).catch(error=>{ $('[data-news-announcement]').textContent=error.message||'This source could not be saved. Please try again.'; }); else $('[data-news-announcement]').textContent='Research saving is temporarily unavailable. Your source remains free to read.'; }
    if (button.hasAttribute('data-news-category')&&D) { category=button.dataset.newsCategory; $$('[data-news-category]').forEach(b=>b.setAttribute('aria-pressed',String(b===button))); loadNews(); }
    if (button.hasAttribute('data-news-refresh')&&D) loadNews(true);
    if (button.hasAttribute('data-news-more')) { limit+=10; renderHeadlines(); }
    if (button.hasAttribute('data-media-more')&&D) { mediaLimit+=9; renderMedia(); }
    if (button.hasAttribute('data-media-category')&&D) { mediaLimit=9; mediaCategory=button.dataset.mediaCategory; $$('[data-media-category]').forEach(b=>b.setAttribute('aria-pressed',String(b===button))); renderMedia(); }
    if (button.hasAttribute('data-media-reset')&&D) { mediaLimit=9; $('[data-media-publisher]').value='all'; $('[data-media-topic]').value='all'; renderMedia(); }
    if (button.hasAttribute('data-region')&&D) { region=button.dataset.region; renderInstitutions(); }
    if (button.hasAttribute('data-release-refresh')&&D) loadReleases(true);
  });
  if (!D) { $('[data-news-status]').textContent='The feed could not start. Reload the page to retry.'; $('[data-news-stories]').innerHTML=empty('Explore the original publishers.','CNBC, Bloomberg and official institution websites remain available directly.'); $('[data-news-stories]').setAttribute('aria-busy','false'); $('[data-release-status]').textContent='Reload to connect the official release feeds.'; return; }
  $('[data-news-search]').addEventListener('input',()=>{limit=20;renderHeadlines();});
  renderMediaOptions();
  for (const t of D.topics.filter(t=>t!=='All topics')) $('[data-media-topic]').add(new Option(t,t));
  $('[data-media-publisher]').addEventListener('change',renderMedia); $('[data-media-topic]').addEventListener('change',renderMedia);
  if (document.body.hasAttribute('data-fynx-terminal')) {
    const sidebar = $('.fn-sidebar'), context = $('.fn-research-links');
    if (sidebar && context) {
      const sources = document.createElement('section'); sources.className = 'fn-terminal-sources'; sources.setAttribute('aria-label','Official briefing sources');
      sources.dataset.editionSources = 'true';
      sidebar.insertBefore(sources,context);
    }
  }
  renderMedia(); renderInstitutions(); app.dataset.newsReady='true'; app.dataset.renderMs=String(Math.round(performance.now()-started));
  loadNews(); loadReleases();
  document.addEventListener('fynx:edition-change',event => {
    const next = event.detail?.edition || window.FynxEdition?.get();
    if (!next || next === edition) return;
    try { if (D.sourcesForEdition) D.sourcesForEdition(next); } catch { return; }
    edition = next; region = 'all'; rows = []; releaseRows = []; releaseState = null; savedItems.clear();
    renderMediaOptions(); renderMedia(); renderInstitutions(); loadNews(); loadReleases();
  });
  document.addEventListener('visibilitychange',refreshVisible);
  window.addEventListener('pagehide',()=>{pageActive=false;window.clearTimeout(refreshTimer);refreshTimer=null;});
  window.addEventListener('pageshow',()=>{pageActive=true;refreshVisible();});
  window.setInterval(() => {if(document.visibilityState==='visible') pruneExpired();},60000);
  window.addEventListener('fynx:news-updated', () => { if (document.visibilityState === 'visible') loadNews(); });
})();
