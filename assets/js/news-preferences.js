/* Free news preferences: guest-local or the signed-in shared account. */
(function (root) {
  'use strict';
  const KEY = 'fynx_your_news_v1', MAX_HISTORY = 60, HISTORY_AGE = 7 * 86400000;
  const broadTopics = [
    ['stocks','Markets','markets'], ['finance','Finance','finance'], ['economics','Economics','economics'],
    ['technology','Technology','technology'], ['politics','Politics & Policy','politics'],
    ['industries','Industries','industries'], ['energy','Energy','energy'], ['world','World','world']
  ].map(([id,label,desk]) => ({id,label,feed:id,href:'/news/'+desk+'.html',broad:true}));
  // Shared vocabulary matches the native PersonalizationCatalog; broad web desks stay supported.
  const catalog=[{"id":"private-equity","label":"Private Equity","group":"Finance & Markets","terms":["private equity","buyout"],"feed":"finance","href":"/news/finance.html"},{"id":"private-credit","label":"Private Credit","group":"Finance & Markets","terms":["private credit","direct lending"],"feed":"finance","href":"/news/finance.html"},{"id":"investment-banking","label":"Investment Banking","group":"Finance & Markets","terms":["investment banking"],"feed":"finance","href":"/news/finance.html"},{"id":"hedge-funds","label":"Hedge Funds","group":"Finance & Markets","terms":["hedge fund"],"feed":"finance","href":"/news/finance.html"},{"id":"venture-capital","label":"Venture Capital","group":"Finance & Markets","terms":["venture capital"],"feed":"finance","href":"/news/finance.html"},{"id":"mergers-and-acquisitions","label":"Mergers & Acquisitions","group":"Finance & Markets","terms":["merger","acquisition","takeover"],"feed":"finance","href":"/news/finance.html"},{"id":"ipos","label":"IPOs","group":"Finance & Markets","terms":["ipo","initial public offering"],"feed":"stocks","href":"/news/markets.html"},{"id":"earnings","label":"Earnings","group":"Finance & Markets","terms":["earnings","quarterly results"],"feed":"stocks","href":"/news/markets.html"},{"id":"cryptocurrency","label":"Cryptocurrency","group":"Finance & Markets","terms":["crypto","bitcoin","ethereum"],"feed":"crypto","href":"/news/markets.html"},{"id":"forex","label":"Forex","group":"Finance & Markets","terms":["forex","currency","dollar","euro","yen"],"feed":"forex","href":"/news/markets.html"},{"id":"stocks","label":"Stocks","group":"Finance & Markets","terms":["stock","equity","equities"],"feed":"stocks","href":"/news/markets.html"},{"id":"etfs","label":"ETFs","group":"Finance & Markets","terms":["etf","exchange traded fund"],"feed":"stocks","href":"/news/markets.html"},{"id":"bonds","label":"Bonds","group":"Finance & Markets","terms":["bond","treasury","treasuries"],"feed":"finance","href":"/news/finance.html"},{"id":"commodities","label":"Commodities","group":"Finance & Markets","terms":["commodity","commodities"],"feed":"commodities","href":"/news/markets.html"},{"id":"gold","label":"Gold","group":"Finance & Markets","terms":["gold","bullion"],"feed":"commodities","href":"/news/markets.html"},{"id":"oil","label":"Oil","group":"Finance & Markets","terms":["oil","crude","opec"],"feed":"commodities","href":"/news/markets.html"},{"id":"derivatives","label":"Derivatives","group":"Finance & Markets","terms":["derivative"],"feed":"finance","href":"/news/finance.html"},{"id":"futures","label":"Futures","group":"Finance & Markets","terms":["futures"],"feed":"finance","href":"/news/finance.html"},{"id":"options","label":"Options","group":"Finance & Markets","terms":["options"],"feed":"finance","href":"/news/finance.html"},{"id":"fintech","label":"Fintech","group":"Finance & Markets","terms":["fintech"],"feed":"finance","href":"/news/finance.html"},{"id":"inflation","label":"Inflation","group":"Economics","terms":["inflation","cpi","consumer price"],"feed":"economics","href":"/news/economics.html"},{"id":"interest-rates","label":"Interest Rates","group":"Economics","terms":["interest rate","rate cut","rate hike"],"feed":"economics","href":"/news/economics.html"},{"id":"central-banks","label":"Central Banks","group":"Economics","terms":["central bank","federal reserve","ecb","bank of england","bank of japan"],"feed":"economics","href":"/news/economics.html"},{"id":"federal-reserve","label":"Federal Reserve","group":"Economics","terms":["federal reserve","fomc"],"feed":"economics","href":"/news/economics.html"},{"id":"monetary-policy","label":"Monetary Policy","group":"Economics","terms":["monetary policy"],"feed":"economics","href":"/news/economics.html"},{"id":"gdp","label":"GDP","group":"Economics","terms":["gdp","gross domestic product"],"feed":"economics","href":"/news/economics.html"},{"id":"employment","label":"Employment","group":"Economics","terms":["employment","jobs","payroll","unemployment"],"feed":"economics","href":"/news/economics.html"},{"id":"trade","label":"Trade","group":"Economics","terms":["trade","export","import"],"feed":"economics","href":"/news/economics.html"},{"id":"tariffs","label":"Tariffs","group":"Economics","terms":["tariff"],"feed":"economics","href":"/news/economics.html"},{"id":"consumer-spending","label":"Consumer Spending","group":"Economics","terms":["consumer spending","retail sales"],"feed":"economics","href":"/news/economics.html"},{"id":"housing","label":"Housing","group":"Economics","terms":["housing","mortgage","home sales"],"feed":"economics","href":"/news/economics.html"},{"id":"recession-risks","label":"Recession Risks","group":"Economics","terms":["recession","economic slowdown"],"feed":"economics","href":"/news/economics.html"},{"id":"artificial-intelligence","label":"Artificial Intelligence","group":"Technology","terms":["artificial intelligence","ai"],"feed":"technology","href":"/news/technology.html"},{"id":"semiconductors","label":"Semiconductors","group":"Technology","terms":["semiconductor","chipmaker"],"feed":"technology","href":"/news/technology.html"},{"id":"cybersecurity","label":"Cybersecurity","group":"Technology","terms":["cybersecurity","cyberattack"],"feed":"technology","href":"/news/technology.html"},{"id":"cloud-computing","label":"Cloud Computing","group":"Technology","terms":["cloud computing"],"feed":"technology","href":"/news/technology.html"},{"id":"financial-technology","label":"Financial Technology","group":"Technology","terms":["financial technology","fintech"],"feed":"technology","href":"/news/technology.html"},{"id":"startups","label":"Startups","group":"Technology","terms":["startup"],"feed":"technology","href":"/news/technology.html"},{"id":"blockchain","label":"Blockchain","group":"Technology","terms":["blockchain"],"feed":"technology","href":"/news/technology.html"},{"id":"digital-payments","label":"Digital Payments","group":"Technology","terms":["digital payment"],"feed":"technology","href":"/news/technology.html"}];
  const regions=[{"id":"united-states","label":"United States","group":"Regions","terms":["united states","american","us economy"],"edition":"us"},{"id":"canada","label":"Canada","group":"Regions","terms":["canada","canadian"],"edition":"canada"},{"id":"latin-america","label":"Latin America","group":"Regions","terms":["latin america","brazil","mexico","argentina"],"edition":"latin-america"},{"id":"europe","label":"Europe","group":"Regions","terms":["europe","european","eurozone","ecb"],"edition":"europe"},{"id":"united-kingdom","label":"United Kingdom","group":"Regions","terms":["united kingdom","britain","british","bank of england"],"edition":"uk"},{"id":"middle-east","label":"Middle East","group":"Regions","terms":["middle east","saudi","uae","iran"],"edition":"middle-east"},{"id":"afghanistan","label":"Afghanistan","group":"Regions","terms":["afghanistan","afghan"],"edition":"asia"},{"id":"india","label":"India","group":"Regions","terms":["india","indian"],"edition":"india"},{"id":"china","label":"China","group":"Regions","terms":["china","chinese"],"edition":"asia"},{"id":"japan","label":"Japan","group":"Regions","terms":["japan","japanese","bank of japan"],"edition":"japan"},{"id":"africa","label":"Africa","group":"Regions","terms":["africa","african"],"edition":"africa"},{"id":"southeast-asia","label":"Southeast Asia","group":"Regions","terms":["southeast asia","singapore","indonesia","vietnam","thailand"],"edition":"asia"}];
  const companies=[{"id":"AAPL","label":"Apple","group":"Stocks","terms":["AAPL"]},{"id":"MSFT","label":"Microsoft","group":"Stocks","terms":["MSFT"]},{"id":"NVDA","label":"NVIDIA","group":"Stocks","terms":["NVDA"]},{"id":"AMZN","label":"Amazon","group":"Stocks","terms":["AMZN"]},{"id":"GOOGL","label":"Alphabet","group":"Stocks","terms":["GOOGL"]},{"id":"META","label":"Meta","group":"Stocks","terms":["META"]},{"id":"TSLA","label":"Tesla","group":"Stocks","terms":["TSLA"]},{"id":"JPM","label":"JPMorgan Chase","group":"Stocks","terms":["JPM"]},{"id":"V","label":"Visa","group":"Stocks","terms":["V"]},{"id":"WMT","label":"Walmart","group":"Stocks","terms":["WMT"]},{"id":"XOM","label":"Exxon Mobil","group":"Stocks","terms":["XOM"]},{"id":"JNJ","label":"Johnson & Johnson","group":"Stocks","terms":["JNJ"]},{"id":"BRK-B","label":"Berkshire Hathaway","group":"Stocks","terms":["BRK-B"]},{"id":"AVGO","label":"Broadcom","group":"Stocks","terms":["AVGO"]},{"id":"COST","label":"Costco","group":"Stocks","terms":["COST"]},{"id":"NFLX","label":"Netflix","group":"Stocks","terms":["NFLX"]},{"id":"AMD","label":"AMD","group":"Stocks","terms":["AMD"]},{"id":"DIS","label":"Disney","group":"Stocks","terms":["DIS"]},{"id":"KO","label":"Coca-Cola","group":"Stocks","terms":["KO"]},{"id":"BAC","label":"Bank of America","group":"Stocks","terms":["BAC"]},{"id":"SPY","label":"S&P 500 ETF","group":"ETFs","terms":["SPY"]},{"id":"QQQ","label":"Nasdaq 100 ETF","group":"ETFs","terms":["QQQ"]},{"id":"IWM","label":"Russell 2000 ETF","group":"ETFs","terms":["IWM"]},{"id":"DIA","label":"Dow Jones ETF","group":"ETFs","terms":["DIA"]},{"id":"VTI","label":"US total market ETF","group":"ETFs","terms":["VTI"]},{"id":"TLT","label":"Long Treasury ETF","group":"ETFs","terms":["TLT"]},{"id":"GLD","label":"Gold ETF","group":"ETFs","terms":["GLD"]},{"id":"XLF","label":"Financials ETF","group":"ETFs","terms":["XLF"]},{"id":"XLK","label":"Technology ETF","group":"ETFs","terms":["XLK"]},{"id":"XLE","label":"Energy ETF","group":"ETFs","terms":["XLE"]},{"id":"BTC-USD","label":"Bitcoin","group":"Crypto","terms":["BTC"]},{"id":"ETH-USD","label":"Ethereum","group":"Crypto","terms":["ETH"]},{"id":"SOL-USD","label":"Solana","group":"Crypto","terms":["SOL"]},{"id":"LTC-USD","label":"Litecoin","group":"Crypto","terms":["LTC"]},{"id":"EURUSD=X","label":"Euro / US dollar","group":"FX","terms":["EURUSD"]},{"id":"GBPUSD=X","label":"Pound / US dollar","group":"FX","terms":["GBPUSD"]},{"id":"JPY=X","label":"US dollar / yen","group":"FX","terms":["JPY"]},{"id":"AUDUSD=X","label":"Australian / US dollar","group":"FX","terms":["AUDUSD"]},{"id":"CAD=X","label":"US dollar / Canadian dollar","group":"FX","terms":["CAD"]},{"id":"CHF=X","label":"US dollar / Swiss franc","group":"FX","terms":["CHF"]}];
  const topics=Object.freeze([...broadTopics,...catalog.filter(t=>!broadTopics.some(b=>b.id===t.id))]);
  const defaults = ['stocks','economics','technology'];
  const editions = new Set(['global','us','uk','canada','europe','asia','india','middle-east','africa','latin-america','japan','australia']);
  const categories = new Set(['all','forex','crypto','stocks','macro','commodities','world','finance','economics','technology','politics','industries','energy','analysis','official']);
  const clean = (value,max) => typeof value === 'string' ? value.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,max) : '';
  let state = {topics:defaults.slice(),history:[],saved:[],regions:[],companies:[]}, persistent = true, shared=null;
  const report=error=>{persistent=false;document.dispatchEvent(new CustomEvent('fynx:news-sync-error',{detail:error.message}));};
  function selected(values) { return [...new Set(Array.isArray(values) ? values.filter(id => topics.some(topic => topic.id === id)) : defaults)].slice(0,47); }
  function record(value,{saved=false}={}) {
    if (!value || typeof value !== 'object') return null;
    const id = value.articleId || value.id;
    if (!/^[a-f0-9]{64}$/.test(id || '')) return null;
    let linked;
    try {
      const raw = value.readerUrl || (value.url?value.url:root.FYNXNewsReaderData?.href(value));
      if(value.url&&(!value.readerUrl||value.readerUrl===value.url)){const source=new URL(value.url);if(source.protocol!=='https:'||source.username||source.password) return null;linked={edition:value.edition||'global',category:value.category||'all',readerUrl:source.href};}
      else {
      if (typeof raw !== 'string' || raw.length > 2000) return null;
      const url = new URL(raw, root.location.origin);
      if (![root.location.origin,'https://www.fynxfinanceworld.com','https://fynxfinanceworld.com'].includes(url.origin) || url.pathname !== '/news/article.html' || url.username || url.password || url.searchParams.get('id') !== id) return null;
      if (['id','edition','category','symbol'].some(key => url.searchParams.getAll(key).length > 1)) return null;
      const edition = url.searchParams.get('edition'), category = url.searchParams.get('category'), symbol = url.searchParams.get('symbol');
      if (!editions.has(edition) || !categories.has(category) || (symbol && (symbol.length > 80 || !/^[\p{L}\p{N} .&/^:_-]+$/u.test(symbol)))) return null;
      linked = {edition,category,readerUrl:'/news/article.html?'+new URLSearchParams({id,edition,category,...(symbol?{symbol}:{})})};
      }
    } catch { return null; }
    const title = clean(value.title,500), source = clean(value.source||value.publisher,160)||(()=>{try{return new URL(value.url).hostname;}catch{return '';}})(), published = Date.parse(value.publishedAt || value.pubDate), opened = typeof value.openedAt==='string'?Date.parse(value.openedAt):Number(value.openedAt || Date.now());
    if (!title || !source || (!Number.isFinite(published)&&!value.url) || published > Date.now()+300000 || !Number.isFinite(opened) || opened > Date.now()+300000 || (!saved && Date.now()-opened >= HISTORY_AGE)) return null;
    let sourceURL='';try{const u=new URL(value.url||value.sourceURL);if(u.protocol==='https:'&&!u.username&&!u.password)sourceURL=value.url||value.sourceURL;}catch{}
    return {id,recordId:value.recordId||id,title,source,url:sourceURL,publishedAt:Number.isFinite(published)?new Date(published).toISOString():null,openedAt:opened,...linked};
  }
  function normalize(value) {
    if (!value || value.version !== 1) return null;
    const seen = new Set();
    const history = (Array.isArray(value.history)?value.history:[]).slice(0,MAX_HISTORY).map(record).filter(item => item && !seen.has(item.id) && seen.add(item.id)).sort((a,b)=>b.openedAt-a.openedAt);
    return {topics:selected(value.topics),history,regions:Array.isArray(value.regions)?value.regions:[],companies:Array.isArray(value.companies)?value.companies:[]};
  }
  function read() {
    try { const raw=root.localStorage.getItem(KEY); return raw && raw.length<=120000 ? normalize(JSON.parse(raw)) : null; }
    catch { persistent=false; return null; }
  }
  function persist() {
    if(shared?.sync.uid)return;
    try {root.localStorage.setItem(KEY,JSON.stringify({version:1,...state}));persistent=true;}
    catch {persistent=false;}
  }
  function emit(name) { document.dispatchEvent(new CustomEvent(name)); }
  state = read() || state;
  function history() {state.history=state.history.map(record).filter(Boolean).slice(0,MAX_HISTORY);return state.history.map(item=>({...item}));}
  function setTopics(values) {
    const next=selected(values);if(JSON.stringify(next)===JSON.stringify(state.topics))return;
    if(shared?.sync.uid){if(!shared.sync.ready){report(Error('Load your account before changing topics.'));return;}const current=shared.accountData('newsInterests')||{};const hidden=(current.topics||[]).filter(id=>!topics.some(t=>t.id===id));shared.save('newsInterests','default',{topics:[...hidden,...next]}).catch(report);}
    state.topics=next;persist();emit('fynx:news-preferences-change');
  }
  function markOpened(value) {
    const next=record({...value,openedAt:Date.now()});if(!next)return false;
    if(shared?.sync.uid){if(!shared.sync.ready)return false;(async()=>{const id=next.url?await shared.storyID(next.url):next.id;await shared.save('readingRecords',id,{...next,id,webArticleId:next.id,openedAt:new Date(next.openedAt).toISOString()});})().catch(report);}
    state.history=[next,...history().filter(item=>item.id!==next.id)].slice(0,MAX_HISTORY);persist();emit('fynx:news-history-change');return true;
  }
  function clearHistory() {if(shared?.sync.uid){for(const item of history())shared.save('readingRecords',item.recordId||item.id,{openedAt:null}).catch(report);}state.history=[];persist();emit('fynx:news-history-change');}
  function setInterest(key,values) {const catalog=key==='regions'?regions:companies,next=[...new Set(values.filter(id=>catalog.some(c=>c.id===id)))];if(shared?.sync.uid){if(!shared.sync.ready){report(Error('Load your account before changing follows.'));return;}shared.save('newsInterests','default',{[key]:next}).catch(report);}state[key]=next;persist();emit('fynx:news-preferences-change');}
  // A leading boundary is sufficient for a boolean match; avoid Safari-incompatible lookbehind.
  const matches=(phrase,text)=>new RegExp('(?:^|[^\\p{L}\\p{N}])'+phrase.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'(?![\\p{L}\\p{N}])','iu').test(text);
  const newsSymbols=()=>[...new Set([...(state.companies||[]),...(shared?.sync.records('newsWatchlists')||[]).filter(r=>r.data.influencesNews||r.data.newsInfluence).flatMap(r=>r.data.symbols||[])])];
  function reasons(item){const text=[item.title,item.reader?.summary,item.category].filter(Boolean).join(' '),chosen=state.topics;return [...topics.filter(t=>chosen.includes(t.id)&&(t.broad?t.feed===item.category:[t.label,...t.terms].some(term=>matches(term,text)))).map(t=>t.id),...regions.filter(r=>(state.regions||[]).includes(r.id)&&[r.label,...r.terms].some(term=>matches(term,text))).map(r=>'region:'+r.id),...companies.filter(c=>newsSymbols().includes(c.id)&&[c.label,...c.terms].some(term=>matches(term,text))).map(c=>'company:'+c.id)];}
  function coveragePlan(){const plan=state.topics.map(id=>({category:topics.find(t=>t.id===id)?.feed,edition:null}));if(newsSymbols().length)plan.push({category:'stocks',edition:null},{category:'crypto',edition:null},{category:'forex',edition:null});for(const r of regions.filter(r=>(state.regions||[]).includes(r.id)))plan.push({category:'world',edition:r.edition});return [...new Map(plan.filter(p=>p.category).map(p=>[p.category+'|'+p.edition,p])).values()];}
  // Portable, versioned *topic-only* backup. No account identifiers or reading history
  // leave the browser, even if the user has opened private market research.
  function exportTopicBackup() {
    return JSON.stringify({format:'fynx-your-news-topics',version:1,topics:state.topics.slice()},null,2)+'\n';
  }
  function importTopicBackup(raw) {
    if(typeof raw!=='string'||raw.length>4096)return {ok:false,error:'Choose a valid FYNX topic backup (up to 4 KB).'};
    let data;
    try {data=JSON.parse(raw);} catch {return {ok:false,error:'The selected file is not valid JSON.'};}
    if(!data||typeof data!=='object'||Array.isArray(data)||data.format!=='fynx-your-news-topics'||data.version!==1||
       !Array.isArray(data.topics)||data.topics.length>topics.length||
       data.topics.some(id=>typeof id!=='string'||!topics.some(topic=>topic.id===id))||
       new Set(data.topics).size!==data.topics.length) {
      return {ok:false,error:'This is not a supported FYNX topic backup. Your current topics were not changed.'};
    }
    // A browser-only restore is synchronous; account restores must await confirmation.
    // Never claim success while the signed-in account is still loading or offline.
    if (shared?.sync.uid) {
      if (!shared.sync.ready) return {ok:false,error:'Your account is still loading. No topics were changed. Try again when account sync is ready.'};
      const uid = shared.sync.uid, next = selected(data.topics);
      const existing = shared.accountData('newsInterests') || {};
      // Preserve native-only topics that this website does not expose.
      const hidden = (Array.isArray(existing.topics) ? existing.topics : []).filter(id => !topics.some(topic => topic.id === id));
      if (JSON.stringify(next) === JSON.stringify(state.topics) && shared.sync.status === 'synced')
        return {ok:true,count:next.length,saved:true,scope:'account'};
      return Promise.resolve().then(async () => {
        if (shared.sync.uid !== uid) throw Error('Account changed during restore.');
        await shared.save('newsInterests','default',{topics:[...new Set([...hidden,...next])]});
        if (shared.sync.uid !== uid) throw Error('Account changed during restore.');
        state.topics = next;
        emit('fynx:news-preferences-change');
        return {ok:true,count:next.length,saved:true,scope:'account'};
      }).catch(() => ({ok:false,error:'Could not confirm the account topic restore. Check your account sync before retrying; existing topics were not overwritten in this view.'}));
    }
    setTopics(data.topics);
    return {ok:true,count:state.topics.length,saved:persistent,scope:'browser'};
  }
  root.FYNXYourNews = Object.freeze({exportTopicBackup,importTopicBackup,topics,regions,companies,getTopics:()=>state.topics.slice(),setTopics,getRegions:()=>[...(state.regions||[])],setRegions:v=>setInterest('regions',v),getCompanies:()=>[...(state.companies||[])],getNewsSymbols:newsSymbols,setCompanies:v=>setInterest('companies',v),coveragePlan,reasons,getSaved:()=>[...(state.saved||[])],getHistory:history,markOpened,isRead:value=>{const id=typeof value==='string'?value:value?.articleId||value?.id,url=typeof value==='object'?value?.url:null;return history().some(item=>item.id===id||url&&item.url===url);},clearHistory,isPersistent:()=>persistent});
  root.addEventListener('storage',event=>{
    // A clear() in another tab emits a storage event with a null key.
    // Discard private reading history rather than retaining it in this open tab.
    if(shared?.sync.uid)return;
    if(event.key!==KEY&&event.key!==null)return;
    if(event.key===null||event.newValue===null)state={topics:defaults.slice(),history:[]};
    else {try{if(event.newValue.length>120000)return;const next=normalize(JSON.parse(event.newValue));if(!next)return;state=next;}catch{return;}}
    emit('fynx:news-preferences-change');emit('fynx:news-history-change');
  });
  import('/assets/js/account-sync.js?v=20261115-intelligence-1').then(api=>{
    shared=api;
    api.offerImport('news-local','Import this browser’s news topics and reading history',async()=>{const local=read();if(!local)return [];return [{domain:'newsInterests',id:'default',data:{topics:[...new Set([...(api.accountData('newsInterests')?.topics||[]),...local.topics])]}},...await Promise.all(local.history.map(async row=>({domain:'readingRecords',id:row.url?await api.storyID(row.url):row.id,data:{...row,webArticleId:row.id,openedAt:new Date(row.openedAt).toISOString()}})))];});
    api.subscribe(sync=>{if(sync.uid){const interests=api.accountData('newsInterests');state={topics:selected(interests?.topics||defaults),regions:interests?.regions||[],companies:interests?.companies||[],saved:sync.records('readingRecords').filter(row=>row.data.saved).map(row=>record({...row.data,id:row.data.webArticleId||row.id,recordId:row.id},{saved:true})).filter(Boolean),history:sync.records('readingRecords').filter(row=>row.data.openedAt).map(row=>record({...row.data,id:row.data.webArticleId||row.id,recordId:row.id})).filter(Boolean)};persistent=sync.status==='synced';}else {state=read()||{topics:defaults.slice(),history:[]};persistent=true;}emit('fynx:news-preferences-change');emit('fynx:news-history-change');});
  }).catch(()=>{});
})(window);
