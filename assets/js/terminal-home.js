(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const node = (tag, text, className) => {const el = document.createElement(tag); if (text !== undefined) el.textContent = text; if (className) el.className = className; return el;};
  const cadence = 900000, day = 86400000;
  let briefingRequest = 0, topicRequest = 0, briefingPending = '', topicPending = '', lastAttempt = 0, activeEdition = '', briefing = null, topicResults = [], calendarCleanup = () => {}, briefingSignature = '', topicSignature = '';
  const DESK = {finance:/\b(banks?|lending|credit|bonds?|yields?|Treasur\w+|Fed|ECB|central bank|rates?)\b/i, economics:/\b(econom\w+|GDP|jobs|payrolls|unemployment|inflation|tariffs?|trade|wages|recession|consumer)\b/i, technology:/\b(AI|chips?|semiconductor\w*|Nvidia|software|tech\w*|Apple|Microsoft|Google|Amazon|Meta|Tesla|OpenAI|Anthropic|cyber|quantum)\b/i, politics:/\b(Trump|president|election|Congress|Senate|government|minister|parliament|policy|court|lawmakers?|White House)\b/i, industries:/\b(airlines?|autos?|carmakers?|retail\w*|shipping|steel|mining|pharma\w*|drug\w*|manufactur\w+|merger|acquisition|deal|SpaceX|Boeing|Delta)\b/i, energy:/\b(oil|crude|OPEC|natural gas|LNG|energy|power|electric\w*|solar|wind|nuclear|pipeline|utilit\w+)\b/i};
  const topics = [ ['finance','Finance'], ['economics','Economics'], ['technology','Technology'], ['politics','Politics & Policy'], ['industries','Industries'], ['energy','Energy'] ];
  const edition = () => window.FynxEdition?.get() || 'global';
  const editionLabel = code => window.FynxEdition?.editions?.find(item => item.id === code)?.label || code;
  function safeURL(value) { try { const url = new URL(value); return url.protocol === 'https:' && !url.username && !url.password && (!url.port || url.port === '443') && url.hostname.includes('.') && !url.hostname.endsWith('.local') && !url.hostname.endsWith('.localhost') && !/^[\d.]+$/.test(url.hostname) && !url.hostname.includes(':') ? url.href : null; } catch { return null; } }
  function recent(items, code, span = day) {
    const seen = new Set(), titles = new Set(), now = Date.now();
    if(Array.isArray(items)&&items.some(item=>item.schemaVersion===2))return items.filter(item=>now-Date.parse(item.publishedAt)<7*day&&Date.parse(item.publishedAt)<=now+300000);
    const valid=(Array.isArray(items) ? items : []).filter(item => {
      const published = Date.parse(item?.publishedAt), url = safeURL(item?.url), title = typeof item?.title === 'string' ? item.title.trim() : '', key = title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
      if (!url || !title || !item.source || !Number.isFinite(published) || published > now + 300000 || now - published > span || (code && item.edition && item.edition !== code) || seen.has(url) || titles.has(key)) return false;
      seen.add(url); titles.add(key); return true;
    });
    return valid.some(item=>item.schemaVersion===2)?valid:valid.sort((a,b) => (a.rank||1000)-(b.rank||1000) || (b.priorityScore||0)-(a.priorityScore||0) || Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  }
  // Newest first, never empty: today's stories, then the latest from the past 3 days, week and month,
  // then the same windows from any edition. Stories in "skip" (already shown elsewhere) are left out.
  function freshFirst(items, code, want, skip = new Set()) {
    const out = [], have = new Set(skip);
    if(Array.isArray(items)&&items.some(item=>item.schemaVersion===2))return recent(items,code).filter(item=>!have.has(item.url)).slice(0,want);
    for (const ed of [code, null]) for (const span of [day, 3 * day, 7 * day, 30 * day]) {
      const batch = recent(items, ed, span).filter(item => !have.has(item.url));
      batch.forEach(item => have.add(item.url));
      out.push(...(out.length ? batch.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)) : batch));
      if (out.length >= want) return out.slice(0, want);
    }
    return out;
  }
  function leadImage(item, stories = []) {
    if(item&&Object.prototype.hasOwnProperty.call(item,'imageUrl'))return window.FYNXNewsroomMedia?.canonicalFigure(item,{className:'nr-story-image',loading:'eager'})||null;
    const meta = item?.image, context = () => window.FYNXNewsroomMedia?.createFigure(activeEdition === 'us' ? 'markets' : activeEdition === 'uk' ? 'finance' : 'world', {loading:'eager',story:stories});
    const permitted = meta && (meta.licensed === true || /^(cc0|cc[- ]by(?:[- ]sa)?(?:[ -][34]\.0)?|public domain|publisher[- ]licensed)$/i.test(meta.license));
    if (!permitted || !safeURL(meta.url) || !meta.credit || !meta.license) return context();
    const figure = node('figure',undefined,'nr-story-image'), img = node('img'); img.src=meta.url; img.alt=typeof meta.alt==='string'?meta.alt:''; img.loading='eager'; img.decoding='async'; img.referrerPolicy='no-referrer';
    const caption=node('figcaption',meta.credit+' · '+meta.license);
    const source=safeURL(meta.sourceUrl || meta.sourceURL), license=safeURL(meta.licenseUrl || meta.licenseURL);
    for (const [url,label] of [[source,'Image source'],[license,'License']]) if(url) {const a=node('a',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';caption.append(' · ',a);}
    img.addEventListener('error',()=>{const fallback=context();if(fallback)figure.replaceWith(fallback);else figure.remove();},{once:true});figure.append(img,caption);return figure;
  }
  const date = value => new Date(value).toLocaleString([], {month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
  function sourceLink(item) {const a = node('a', item.title); a.href = window.FYNXNewsReaderData?.href(item) || '/news/article'; return a;}
  function kind(item) {return item.source + ' · ' + (item.kind === 'official-release' ? 'Official release' : 'Market news');}
  function time(item) {const el = node('time', date(item.publishedAt) + (item.stale ? ' · Saved coverage' : ''), 'nr-published'); el.dateTime = item.publishedAt; return el;}
  function thumbFor(item) {try {return window.FYNXNewsroomMedia?.thumb?.(item) || null;} catch (_) {return null;}}
  function miniStory(item) {const a = node('article'), title = node('h3'), pic = thumbFor(item); a.dataset.articleId=item.articleId||item.id; if (pic) a.append(pic); title.append(sourceLink(item)); a.append(node('span', kind(item), 'nr-kind'), title, time(item)); const credit=window.FYNXNewsroomMedia?.attribution?.(item);if(credit)a.append(credit); return a;}
  function renderBriefing(result) {
    const lead = $('homeLeadStory'), latest = $('homeLatestStories'), secondary = $('homeSecondaryStories');
    lead.replaceChildren(); latest.replaceChildren(); secondary.replaceChildren();
    lead.setAttribute('aria-busy','false'); latest.setAttribute('aria-busy','false');
    const items = freshFirst(result.items, activeEdition, result.schemaVersion===2?20:10), first = items[0];
    if(first)lead.dataset.articleId=first.articleId||first.id;else delete lead.dataset.articleId;
    window.FYNXNewsReaderData?.prefetch(items.slice(0,6));
    briefingSignature = items.map(item=>item.url).join('|');
    const photograph = leadImage(first, items.slice(0,4)); if (photograph) lead.append(photograph);
    if (!first) {
      $('briefingSource').textContent = 'FYNX · Market intelligence';
      const title = node('h2','Your market briefing.'); title.id = 'briefing-title';
      const a = node('a','Explore the News desk →'); a.href = '/news';
      lead.append(title, node('p','No recent verified coverage is available for the '+editionLabel(activeEdition)+' edition. Original source libraries remain available.','nr-empty'),a);
      latest.append(node('p','No recent stories are available for this edition.','nr-empty'));
    } else {
      $('briefingSource').textContent = kind(first);
      const title = node('h2'); title.id = 'briefing-title'; title.append(sourceLink(first)); lead.append(title,time(first));
      items.slice(1,3).forEach(item => secondary.append(miniStory(item)));
      items.slice(3).forEach(item => {
        const article = node('article',undefined,'nr-latest-story');
        article.dataset.articleId=item.articleId||item.id;
        const recent = new Date(item.publishedAt).toDateString() === new Date().toDateString();
        const stamp = node('time', new Date(item.publishedAt).toLocaleString([], recent ? {hour:'2-digit',minute:'2-digit',hourCycle:'h23'} : {month:'short',day:'numeric'})); stamp.dateTime = item.publishedAt; stamp.title = date(item.publishedAt);
        const detail = node('div'), title = node('h3'); title.append(sourceLink(item)); detail.append(title,node('span',kind(item)+(item.stale?' · Saved':''),'nr-kind')); article.append(stamp,detail); const pic = thumbFor(item); if (pic) {article.classList.add('has-thumb'); article.append(pic);} const credit=window.FYNXNewsroomMedia?.attribution?.(item);if(credit)detail.append(credit); latest.append(article);
      });
      if (items.length <= 3) latest.append(node('p','You’re up to date with the available coverage.','nr-empty'));
    }
    $('homeBriefingStatus').textContent = editionLabel(activeEdition)+' edition · '+(result.message || (items.length ? 'Dated source coverage.' : 'Loading the latest coverage.'))+(result.fetchedAt?' Retrieved '+date(result.fetchedAt)+'.':'')+' Newest reporting first. Updates automatically every 15 minutes.';
    $('homeEditionStatus').textContent = editionLabel(activeEdition)+' edition';
  }
  async function refreshBriefing(force = false) {
    const code = edition(); if (briefingPending === code) return;
    const request = ++briefingRequest; briefingPending = code; lastAttempt = Date.now();
    const button = $('homeBriefingRefresh');
    button.setAttribute('aria-disabled','true'); button.textContent = 'Refreshing…';
    const cached=window.FYNXMarketIntelligenceData?.getCachedHeadlines?.('all',{edition:code});
    if(!briefing&&cached&&(!cached.edition||cached.edition===code)){briefing=cached;renderBriefing(cached);if(topicResults.length)renderTopics();}
    try {
      const result = await window.FynxTerminalData.loadBriefing({edition:code, force});
      if (request !== briefingRequest || code !== edition()) return;
      briefing = result.edition && result.edition !== code ? {items:[],message:'The selected edition could not be loaded.'} : result;
      renderBriefing(briefing);
      if (topicResults.length) renderTopics();
    } catch (_) {
      if (request !== briefingRequest || code !== edition()) return;
      if (!briefing) briefing = {items:[],message:'Coverage is unavailable. Use Refresh to try again.'};
      else briefing = {...briefing, message:'Showing the latest saved coverage.'};
      renderBriefing(briefing);
    } finally {
      if (request === briefingRequest) {briefingPending = ''; button.removeAttribute('aria-disabled'); button.textContent = '↻ Refresh';}
    }
  }
  function renderTopics() {
    const host = $('homeTopicSections'); if (!host) return;
    host.replaceChildren(); host.setAttribute('aria-busy','false');
    topicSignature = topicResults.map(value=>value.id+':'+recent(value.result?.items,activeEdition).map(item=>item.url).join('|')).join(';');
    const seen = new Set();
    for (const [id,label] of topics) {
      const result = topicResults.find(value => value.id === id)?.result;
      const section = node('section',undefined,'nr-topic-section'), head = node('div',undefined,'nr-section-head'), title = node('h3'), link = node('a',label+' →');
      link.href = '/news/'+id+'?edition='+encodeURIComponent(activeEdition); title.append(link); head.append(title); section.append(head);
      const contextId = activeEdition !== 'us' && ['politics','economics','energy'].includes(id) ? 'world' : id;
      const list = node('div',undefined,'nr-topic-stories');
      // Newest first; a quiet desk shows its latest older stories, then the Global edition's, never an empty box.
      let rows = freshFirst(result?.items, activeEdition, 3, seen);
      if (rows.length < 3 && result?.fallback) rows = [...rows, ...freshFirst(result.fallback, null, 3 - rows.length, new Set([...seen, ...rows.map(r => r.url)]))];
      // Never an empty desk: borrow matching (then simply the latest) stories from the main briefing.
      if (rows.length < 3 && briefing?.items?.length) {
        const have = new Set([...seen, ...rows.map(r => r.url)]), pool = briefing.items.filter(item => !have.has(item.url) && item.kind !== 'official-release');
        const words = DESK[id], match = pool.filter(item => words && words.test(item.title || ''));
        rows = [...rows, ...match, ...pool.filter(item => !match.includes(item))].slice(0, 3);
      }
      // Still nothing new to show: repeat this desk's (or the briefing's) best-matching stories rather than leave it empty.
      if (!rows.length) {
        const pool = [...(result?.items || []), ...(briefing?.items || [])].filter(item => item.kind !== 'official-release'), words = DESK[id];
        const unique = pool.filter((item, i) => pool.findIndex(other => other.url === item.url) === i), match = unique.filter(item => words && words.test(item.title || ''));
        rows = [...match, ...unique.filter(item => !match.includes(item))].slice(0, 3);
      }
      const photo = window.FYNXNewsroomMedia?.createFigure(contextId,{story:rows}); if(photo) section.append(photo);
      window.FYNXNewsReaderData?.prefetch(rows.slice(0,1));
      rows.forEach(item => {seen.add(item.url);list.append(miniStory(item));});
      if (!rows.length) list.append(node('p', 'Loading the latest reporting…', 'nr-empty'));
      section.append(list,node('p',editionLabel(activeEdition)+' edition'+(result?.fetchedAt?' · Updated '+date(result.fetchedAt):''), 'nr-source-note'));
      host.append(section);
    }
  }
  async function refreshTopics(force = false) {
    const code=edition(); if(topicPending===code)return;
    const request=++topicRequest; topicPending=code;
    const service=window.FYNXMarketIntelligenceData;
    const settle=(id,result)=>{if(request!==topicRequest || code!==edition())return;topicResults=[...topicResults.filter(value=>value.id!==id),{id,result}];renderTopics();
      // A desk with fewer than three stories in this edition borrows the Global edition's latest.
      if(code!=='global'&&result&&!result.fallback&&freshFirst(result.items,null,3).length<3&&typeof service?.loadHeadlines==='function')Promise.resolve(service.loadHeadlines(id,{edition:'global',timeoutMs:6500})).then(g=>{if(request!==topicRequest||code!==edition()||!Array.isArray(g?.items))return;const cur=topicResults.find(value=>value.id===id);if(cur&&cur.result===result){cur.result={...result,fallback:g.items};renderTopics();}}).catch(()=>{});};
    // Show saved coverage at once, then replace each desk as its refresh lands.
    for(const [id] of topics){const saved=!force&&service?.getCachedHeadlines?.(id,{edition:code});if(saved&&!topicResults.some(value=>value.id===id))settle(id,saved);}
    const guard=new Promise(resolve=>setTimeout(resolve,56000));
    try {
      await Promise.all(topics.map(async ([id])=>{
        let result;
        try {result=await Promise.race([service?.loadHeadlines(id,{edition:code,force,timeoutMs:6500}),guard.then(()=>null)]);}catch{result=null;}
        settle(id,result && (!result.edition || result.edition===code)?result:(topicResults.find(value=>value.id===id)?.result||{items:[],status:'unavailable'}));
      }));
    } finally {if(request===topicRequest)topicPending='';}
    if(request===topicRequest&&topicResults.some(value=>!recent(value.result?.items,code).length&&value.result?.status==='unavailable'))setTimeout(()=>{if(request===topicRequest)refreshTopics(true);},45000);
  }
  function switchEdition() {
    activeEdition=edition(); briefing=null;topicResults=[];briefingSignature='';topicSignature='';
    ++briefingRequest;++topicRequest;briefingPending='';topicPending='';
    $('homeLeadStory').replaceChildren(node('h2','Checking '+editionLabel(activeEdition)+' reporting…'));
    $('homeLeadStory').setAttribute('aria-busy','true');$('homeLatestStories').replaceChildren();$('homeSecondaryStories').replaceChildren();
    $('briefingSource').textContent='FYNX · Market intelligence';
    $('homeEditionStatus').textContent=editionLabel(activeEdition)+' edition';$('homeBriefingStatus').textContent='Checking published sources for the selected edition.';
    renderTopics();refreshBriefing();refreshTopics();mountCalendar();
  }
  function renderQuotes(data) {
    if (!data?.quotes) return;
    const rows = $('homeQuoteRows'); rows.replaceChildren();
    for (const item of window.FynxTerminalData.instruments) {
      const row = node('tr'), name = node('td'), price = node('td'), change = node('td'), q = data.quotes[item.symbol];
      name.append(node('strong',item.shortName),node('small',item.name));
      if (q) {
        const a = node('a',q.price.toLocaleString('en-US',{minimumFractionDigits:['EURUSD=X','GBPUSD=X'].includes(q.symbol)?4:2,maximumFractionDigits:['EURUSD=X','GBPUSD=X'].includes(q.symbol)?4:2})); a.href = q.sourceURL; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.title = q.source + ' · ' + q.currency;
        price.append(a,node('small',new Date(q.asOf).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})));
        change.textContent = q.changePercent === null ? '—' : `${q.changePercent>0?'▲ ':q.changePercent<0?'▼ ':''}${Math.abs(q.changePercent).toFixed(2)}%`;
        change.className = q.changePercent>0?'nr-positive':q.changePercent<0?'nr-negative':''; change.title = q.basis;
      } else {price.textContent = '—'; change.textContent = 'Unavailable';}
      row.append(name,price,change); rows.append(row);
    }
    const sources = [...new Set(Object.values(data.quotes).map(q => q.source))];
    $('homeQuoteStatus').textContent = `${data.stale?'Saved quotes. ':''}Global instruments · Indicative · ${sources.join(' / ') || 'Source unavailable'}. ETFs are fund prices; changes use each source’s comparison period. Quote times are local. News edition does not change these global instruments.`;
  }
  function drawHistory(data) {
    const target = $('homeHistoryChart'); target.replaceChildren();
    if (!data.bars.length) {target.append(node('p','Daily price history is unavailable.')); $('homeChartSource').textContent = data.message; return;}
    const bars = data.bars.slice(-30), values = bars.map(b => b.close), low = Math.min(...values), high = Math.max(...values), span = high-low || high*.01;
    const coords = values.map((value,i) => [i/Math.max(1,values.length-1)*460+10, 170-(value-low)/span*145]);
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns,'svg'); svg.setAttribute('viewBox','0 0 480 195'); svg.setAttribute('role','img');
    const title = document.createElementNS(ns,'title'); title.textContent = `SPY adjusted daily closes, ${bars[0].date} to ${bars.at(-1).date}. From ${values[0].toFixed(2)} to ${values.at(-1).toFixed(2)} USD.`; svg.append(title);
    for (const y of [25,73,121,170]) {const line = document.createElementNS(ns,'line'); Object.entries({x1:0,x2:480,y1:y,y2:y,stroke:'#24332b','stroke-width':1}).forEach(([k,v]) => line.setAttribute(k,v)); svg.append(line);}
    const area = document.createElementNS(ns,'path'); area.setAttribute('d',`M ${coords.map(c=>c.join(',')).join(' L ')} L 470,180 L 10,180 Z`); area.setAttribute('fill','#275d4533'); svg.append(area);
    const line = document.createElementNS(ns,'polyline'); line.setAttribute('points',coords.map(c=>c.join(',')).join(' ')); line.setAttribute('fill','none'); line.setAttribute('stroke','#71c7a0'); line.setAttribute('stroke-width','2.5'); svg.append(line); target.append(svg);
    $('homeChartValue').textContent = '$'+values.at(-1).toFixed(2);
    const caption = $('homeChartSource'); caption.replaceChildren();
    const source = node('a',data.source); source.href = data.sourceURL; source.target = '_blank'; source.rel = 'noopener noreferrer';
    caption.append(`${bars[0].date} — ${bars.at(-1).date} · Adjusted daily close · `,source,data.stale?' · Saved history':'');
  }
  function mountCalendar() {
    calendarCleanup();
    const wrap = $('homeEconomicCalendar'); if (!wrap) return;
    const currencies={us:'USD',uk:'GBP',canada:'CAD',europe:'EUR',japan:'JPY',australia:'AUD',india:'INR'}, currency=currencies[edition()];
    $('homeCalendarScope').textContent=(currency ? editionLabel(edition())+' edition: '+currency+' releases, high and medium importance.' : 'High and medium importance releases for every major currency.');
    if (!window.FynxCalendar) { wrap.replaceChildren(node('p','The economic calendar could not be loaded. Use the full calendar.','nr-empty')); return; }
    calendarCleanup = window.FynxCalendar.mount(wrap, {compact: true, limit: 8, currencies: currency ? [currency] : null});
  }
  function mirrorSessions() {
    const host = document.querySelector('[data-terminal-sessions]'); if (!host) return;
    host.replaceChildren();
    for (const [key,name] of [['London','London'],['NewYork','New York'],['Sydney','Sydney'],['Asia','Asia']]) {
      const badge = $('badge'+key); if (!badge) continue; const label = node('span',undefined,badge.classList.contains('open')?'is-open':'');
      label.append(name+' ',node('b',badge.textContent)); host.append(label);
    }
  }
  function start() {
    if (!$('homeLeadStory') || !window.FynxTerminalData) return;
    activeEdition=edition();refreshBriefing();renderTopics();refreshTopics();
    const refreshQuotes=()=>window.FynxTerminalData.loadQuotes().then(renderQuotes).catch(()=>{});
    refreshQuotes();document.addEventListener('fynx:terminal-quotes',event=>renderQuotes(event.detail));
    window.FynxTerminalData.loadHistory().then(drawHistory).catch(()=>{$('homeChartSource').textContent='Daily price history is temporarily unavailable.';});
    mountCalendar();mirrorSessions();
    $('homeBriefingRefresh').addEventListener('click',event=>{
      // Keep the button in the tab order while requests settle, but ignore
      // activation during the same pending interval as native disabled.
      if(event.currentTarget.getAttribute('aria-disabled')==='true')return;
      refreshBriefing(true);refreshTopics(true);
    });
    document.addEventListener('fynx:terminal-header',mirrorSessions);
    document.addEventListener('fynx:edition-change',switchEdition);
    function checkCoverage() {
      if(document.hidden)return;
      if(briefing && recent(briefing.items,activeEdition).map(item=>item.url).join('|')!==briefingSignature)renderBriefing(briefing);
      if(topicResults.map(value=>value.id+':'+recent(value.result?.items,activeEdition).map(item=>item.url).join('|')).join(';')!==topicSignature)renderTopics();
      if(Date.now()-lastAttempt>=cadence){refreshBriefing();refreshTopics();}
    }
    setInterval(checkCoverage,60000);
    window.addEventListener('fynx:news-updated',()=>{if(!document.hidden){refreshBriefing();refreshTopics();}});
    setInterval(()=>{if(!document.hidden){refreshQuotes();mirrorSessions();}},60000);
    setInterval(()=>{if(!document.hidden)mirrorSessions();},20000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkCoverage();refreshQuotes();mirrorSessions();}});
    let theme=document.documentElement.dataset.theme;
    new MutationObserver(()=>{if(theme!==document.documentElement.dataset.theme){theme=document.documentElement.dataset.theme;mountCalendar();}}).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();
