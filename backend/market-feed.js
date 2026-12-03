'use strict';
const functions = require('firebase-functions/v1');
const {XMLParser, XMLValidator} = require('fast-xml-parser');
const Reader = require('./news-reader.cjs');
const ReaderStore = require('./news-reader-store.cjs');
const NewsImages = require('./news-images.cjs');
const FeedStore = require('./news-feed-store.cjs');
const HOUR_MS = 3600000;
const FRESH_MS = 5 * 60000, HEADLINE_CACHE_MS = 24 * HOUR_MS, RELEASE_CACHE_MS = 7 * 24 * HOUR_MS;
const MAX_XML_BYTES = 2000000, PROVIDER_TIMEOUT_MS = 4200, MAX_CACHE_ENTRIES = 256;
const cache = new Map(), pending = new Map(), articleRecords = new Map(), renderedFeeds = new Map(), cacheSizes = new Map();
const MAX_FEED_CACHE_BYTES=16*1024*1024;let cacheBytes=0,renderedBytes=0;
const queries = Object.freeze({
  all: 'markets OR stocks OR economy', forex: 'forex OR currencies OR EURUSD OR USDJPY OR sterling',
  crypto: 'bitcoin OR ethereum OR crypto', stocks: 'stocks OR equities OR earnings OR stock exchange',
  macro: 'inflation OR central bank OR economy', commodities: 'gold price OR crude oil OR silver price OR copper futures OR natural gas',
  world: 'global economy OR world trade OR international markets', finance: 'finance OR banking OR bonds OR investing',
  economics: 'economy OR inflation OR GDP OR employment OR economic growth',
  technology: 'technology OR artificial intelligence OR semiconductor OR software',
  politics: 'politics OR government OR election OR parliament OR fiscal policy',
  industries: 'industry OR manufacturing OR aviation OR automotive OR pharmaceuticals OR retail',
  energy: 'energy OR crude oil OR natural gas OR electricity OR renewables',
  analysis: 'financial analysis OR economic analysis OR market outlook OR market explainer'
});
// Google locale and regional query are separate: English reporting about Japan or
// Latin America must not silently become the default US finance feed. Google
// has no JP:en, AE:en or MX:en locale; use a supported English locale with the
// explicit country/region query instead of following its US-default redirect.
const editions = Object.freeze({
  global: {hl:'en-US', gl:'US', ceid:'US:en', query:'global OR international OR world'},
  us: {hl:'en-US', gl:'US', ceid:'US:en', query:'"United States" OR "US economy" OR "Federal Reserve" OR "Wall Street"'},
  uk: {hl:'en-GB', gl:'GB', ceid:'GB:en', query:'"United Kingdom" OR Britain OR British OR "Bank of England" OR UK'},
  canada: {hl:'en-CA', gl:'CA', ceid:'CA:en', query:'Canada OR Canadian OR "Bank of Canada" OR Toronto'},
  europe: {hl:'en-GB', gl:'GB', ceid:'GB:en', query:'Europe OR European OR eurozone OR ECB OR Germany OR France OR Italy OR Spain'},
  asia: {hl:'en-SG', gl:'SG', ceid:'SG:en', query:'Asia OR Asian OR China OR Japan OR India OR Singapore OR Korea OR Indonesia'},
  india: {hl:'en-IN', gl:'IN', ceid:'IN:en', query:'India OR Indian OR RBI OR Mumbai OR "New Delhi"'},
  'middle-east': {hl:'en-GB', gl:'GB', ceid:'GB:en', query:'"Middle East" OR "Saudi Arabia" OR UAE OR Dubai OR Qatar OR Israel OR Iran'},
  africa: {hl:'en-ZA', gl:'ZA', ceid:'ZA:en', query:'Africa OR African OR Nigeria OR Kenya OR Egypt OR "South Africa"'},
  'latin-america': {hl:'en-US', gl:'US', ceid:'US:en', query:'"Latin America" OR Brazil OR Mexico OR Argentina OR Chile OR Colombia OR Peru'},
  japan: {hl:'en-SG', gl:'SG', ceid:'SG:en', query:'Japan OR Japanese OR Tokyo OR Nikkei OR "Bank of Japan"'},
  australia: {hl:'en-AU', gl:'AU', ceid:'AU:en', query:'Australia OR Australian OR Sydney OR ASX OR "Reserve Bank of Australia"'}
});
// Feed URLs verified against the publishers' own RSS directories. Only headings,
// links, dates and bounded publisher excerpts are used. Reader access follows
// explicit public-source checks. Story-preview metadata is resolved separately
// from the reader's licensed/context artwork by news-images.cjs.
const officialSources = [
  {id:'fed',name:'Federal Reserve',url:'https://www.federalreserve.gov/feeds/press_monetary.xml',website:'https://www.federalreserve.gov/newsevents/pressreleases.htm',hosts:['www.federalreserve.gov','federalreserve.gov'],editions:['us']},
  {id:'bea',name:'U.S. Bureau of Economic Analysis',url:'https://apps.bea.gov/rss/rss.xml',website:'https://www.bea.gov/news',hosts:['www.bea.gov','bea.gov','apps.bea.gov'],editions:['us']},
  {id:'ecb',name:'European Central Bank',url:'https://www.ecb.europa.eu/rss/press.html',website:'https://www.ecb.europa.eu/press/html/index.en.html',hosts:['www.ecb.europa.eu','ecb.europa.eu'],editions:['europe']},
  {id:'boe',name:'Bank of England',url:'https://www.bankofengland.co.uk/rss/news',website:'https://www.bankofengland.co.uk/news',hosts:['www.bankofengland.co.uk','bankofengland.co.uk'],editions:['uk']},
  {id:'boc',name:'Bank of Canada',url:'https://www.bankofcanada.ca/content_type/press-releases/feed/',website:'https://www.bankofcanada.ca/press/',hosts:['www.bankofcanada.ca','bankofcanada.ca'],editions:['canada']},
  {id:'boj',name:'Bank of Japan',url:'https://www.boj.or.jp/en/rss/whatsnew.xml',website:'https://www.boj.or.jp/en/',hosts:['www.boj.or.jp','boj.or.jp'],editions:['japan','asia'],upgradeHTTP:true},
  {id:'rba',name:'Reserve Bank of Australia',url:'https://www.rba.gov.au/rss/rss-cb-media-releases.xml',website:'https://www.rba.gov.au/media-releases/',hosts:['www.rba.gov.au','rba.gov.au'],editions:['australia']}
];
const directSources = Object.freeze({
  cnbc:{id:'cnbc',name:'CNBC',url:'https://www.cnbc.com/id/10000664/device/rss/rss.html'},
  top:{id:'cnbc-top',name:'CNBC',url:'https://www.cnbc.com/id/100003114/device/rss/rss.html'},
  world:{id:'cnbc-world',name:'CNBC',url:'https://www.cnbc.com/id/100727362/device/rss/rss.html'},
  technology:{id:'cnbc-technology',name:'CNBC',url:'https://www.cnbc.com/id/19854910/device/rss/rss.html'},
  coindesk:{id:'coindesk',name:'CoinDesk',url:'https://www.coindesk.com/arc/outboundfeeds/rss/'},
  energy:{id:'cnbc-energy',name:'CNBC',url:'https://www.cnbc.com/id/19836768/device/rss/rss.html'},
  fxstreet:{id:'fxstreet',name:'FXStreet',url:'https://www.fxstreet.com/rss/news'}
});
function safeURL(value, hosts) {
  try {
    const url = new URL(String(value || ''));
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || url.href.length > 2048) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.') || host.endsWith('.') || host.endsWith('.local') || host.endsWith('.localhost') || host.endsWith('.internal') || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':') || (hosts && !hosts.includes(host))) return null;
    url.hash = ''; return url.href;
  } catch { return null; }
}
const textEntities=Object.freeze({amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ensp:' ',emsp:' ',thinsp:' ',ndash:'–',mdash:'—',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',hellip:'…',bull:'•',copy:'©',reg:'®',trade:'™',euro:'€',pound:'£',yen:'¥',cent:'¢'});
function text(value){
  let result=String(value?.['#text']??value??'');
  // XML leaves entities inside CDATA untouched; cached payloads may add another layer.
  for(let pass=0;pass<4;pass++){
    const decoded=result.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi,(match,entity)=>{
      if(entity[0]!=='#'){const name=entity.toLowerCase();return Object.hasOwn(textEntities,name)?textEntities[name]:match;}
      const code=entity[1].toLowerCase()==='x'?Number.parseInt(entity.slice(2),16):Number.parseInt(entity.slice(1),10);
      return code>0&&code<=0x10ffff&&!(code>=0xd800&&code<=0xdfff)&&!(code<32&&![9,10,13].includes(code))&&!(code>=127&&code<=159)?String.fromCodePoint(code):'�';
    });
    if(decoded===result)break;result=decoded;
  }
  return result.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,' ').replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,1200);
}

function publicationTime(value) {
  if (typeof value !== 'string' || value.length > 100) return NaN;
  const input = value.trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2}))?$/i.exec(input);
  const rfc = /^(?:[A-Za-z]{3},?\s+)?(\d{1,2})\s+([A-Za-z]{3})\s+(\d{4})\s+\d{2}:\d{2}(?::\d{2})?\s+(?:GMT|UTC|EST|EDT|CST|CDT|MST|MDT|PST|PDT|[+-]\d{4})$/i.exec(input);
  if (!iso && !rfc) return NaN;
  const year = Number(iso ? iso[1] : rfc[3]), month = iso ? Number(iso[2]) : ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(rfc[2].toLowerCase()) + 1;
  const day = Number(iso ? iso[3] : rfc[1]), check = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || month < 1 || month > 12 || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return NaN;
  return Date.parse(input);
}
function retentionHours(category, official = false, windowHours = 24) { return official ? 720 : windowHours; }
function historyWindow(value = 24) { const hours=Number(value); if((typeof value==='string'&&!/^(24|48|72|168)$/.test(value))||![24,48,72,168].includes(hours)||Array.isArray(value))throw new Error('Invalid history window');return hours; }
function editorialType(item) {
  const labels=asArray(item.category).map(x=>text(x).toLowerCase());
  for(const [label,type] of [['editorial','editorial'],['letters','letter'],['letter to the editor','letter'],['by invitation','guest-essay'],['guest essay','guest-essay'],['briefing','briefing'],['obituary','obituary'],['opinion','opinion']])if(labels.includes(label))return type;
  try {const url=new URL(item.link);if(/(^|\.)economist\.com$/.test(url.hostname)){const section=url.pathname.split('/')[1];return {leaders:'editorial',letters:'letter','by-invitation':'guest-essay',briefing:'briefing',obituary:'obituary'}[section];}}catch{}
  return undefined;
}
function validDate(pubDate, now, hours) {
  const date = publicationTime(pubDate);
  return Number.isFinite(date) && date <= now + 300000 && date >= now - hours * HOUR_MS;
}
function validateSelectors(category, edition) {
  if (typeof category !== 'string' || !Object.hasOwn(queries, category)) throw new Error('Unknown category');
  if (typeof edition !== 'string' || !Object.hasOwn(editions, edition)) throw new Error('Unknown edition');
}
const asArray = value => Array.isArray(value) ? value : value ? [value] : [];
// A thumbnail in RSS is not automatically licensed. Require a media-level reuse
// license and attribution. In particular, BBC and syndicated agency pictures do
// not become reusable merely because their URLs are public. No HTML extraction.
const reusableImageLicenses = new Set([
  'https://creativecommons.org/licenses/by/4.0/',
  'https://creativecommons.org/licenses/by-sa/4.0/',
  'https://creativecommons.org/publicdomain/zero/1.0/'
]);
// Publisher feed/share previews are not a declaration of a Creative Commons
// license. Keep this candidate separate from the reader's rights-bearing image.
function feedPreview(item) {
  for (const group of [item, ...asArray(item['media:group'])]) {
    for (const origin of ['media:content', 'media:thumbnail', 'enclosure']) {
      for (const node of asArray(group[origin])) {
        if (!node || typeof node !== 'object') continue;
        const url = node['@_url'], mime = String(node['@_type'] || '').toLowerCase();
        if (typeof url !== 'string' || url.length > 2048 || !/^https?:\/\//i.test(url)) continue;
        if (mime && !/^image\/(jpeg|png|gif|webp|avif)$/.test(mime) && !(mime==='image/*' && node['@_medium']==='image')) continue;
        if (!mime && origin !== 'media:thumbnail' && node['@_medium'] !== 'image' && !/\.(jpe?g|png|gif|webp|avif)(?:\?|$)/i.test(url)) continue;
        const dimension = value => Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= 20000 ? Number(value) : null;
        return {url, width: dimension(node['@_width']), height: dimension(node['@_height']), origin: 'feed'};
      }
    }
  }
  return null;
}
function feedImage(item, article) {
  const groups = [item, ...asArray(item['media:group'])];
  for (const group of groups) {
    for (const origin of ['media:thumbnail','media:content','enclosure']) {
      for (const node of asArray(group[origin])) {
        if (!node || typeof node !== 'object') continue;
        const url = safeURL(node['@_url']);
        const mime = String(node['@_type'] || '').toLowerCase();
        if (!url || (mime && !/^image\/(jpeg|png|gif|webp|avif)$/.test(mime))) continue;
        if (origin !== 'media:thumbnail' && !mime && node['@_medium'] !== 'image') continue;
        if (!mime && !/\.(jpe?g|png|gif|webp|avif)$/i.test(new URL(url).pathname)) continue;
        const license = node['media:license'] || node['cc:license'];
        const licenseURL = safeURL(typeof license === 'object' ? license['@_href'] || license['@_url'] || license['@_rdf:resource'] || license['#text'] : license);
        if (!reusableImageLicenses.has(licenseURL)) continue;
        const credit = text(node['media:credit'] || node['media:copyright']);
        if (!credit && !licenseURL.includes('/zero/')) continue;
        const dimension = value => Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10000 ? Number(value) : null;
        return {url,source:article.source,sourceURL:article.link,credit:credit || article.source,origin,width:dimension(node['@_width']),height:dimension(node['@_height']),license:licenseURL.includes('/zero/')?'CC0':licenseURL.includes('/by-sa/')?'CC BY-SA 4.0':'CC BY 4.0',licenseURL};
      }
    }
  }
  return null;
}
function parseFeed(xml, now = Date.now(), options = {}) {
  if (typeof xml !== 'string' || Buffer.byteLength(xml, 'utf8') > MAX_XML_BYTES || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('Unsafe or oversized XML');
  if (XMLValidator.validate(xml) !== true) throw new Error('Malformed XML');
  const parsed = new XMLParser({ignoreAttributes:false,trimValues:true}).parse(xml);
  const rdf = parsed['rdf:RDF'];
  if (!Object.hasOwn(parsed.rss || {}, 'channel') && !Object.hasOwn(parsed, 'feed') && !Object.hasOwn(rdf || {}, 'channel')) throw new Error('Not a supported feed');
  const rows = asArray(parsed.rss?.channel?.item ?? parsed.feed?.entry ?? rdf?.item);
  let validRows = 0;
  const hours = options.readerRetention===true?(options.official?720:168):retentionHours(options.category, options.official, options.windowHours || 24);
  const items = rows.flatMap(item => {
    const rawLink = Array.isArray(item.link) ? item.link.find(link => !link['@_rel'] || link['@_rel'] === 'alternate') : item.link;
    let href = typeof rawLink === 'object' ? rawLink?.['@_href'] ?? rawLink?.['#text'] : rawLink;
    // BoJ's verified English feed still publishes HTTP article links. Upgrade
    // only this configured official publisher, never arbitrary user/feed hosts.
    if (options.upgradeHTTP && typeof href === 'string' && href.startsWith('http://')) href = href.replace(/^http:/, 'https:');
    const link = safeURL(href, options.hosts), title = text(item.title);
    const date = publicationTime(item.pubDate ?? item.published ?? item.updated ?? item['dc:date']);
    if (!title || !link || !Number.isFinite(date) || date > now + 300000) return [];
    validRows++;
    if (date < now - hours * HOUR_MS) return [];
    const article = {title,link,pubDate:new Date(date).toISOString(),source:options.source || text(item.source) || 'Market news',description:options.via ? '' : text(item.description ?? item.summary ?? item['content:encoded'] ?? '')};
    const type = editorialType({...item,link}); if(type)article.editorialType=type;
    const image = feedImage(item, article);
    if (image) article.image = image;
    const preview = feedPreview(item);
    if (preview) article.feedPreview = preview;
    return [article];
  });
  // Expired but structurally valid releases are a successful empty feed. Only
  // malformed records are failures eligible for the bounded saved-feed path.
  if (options.official && rows.length && !validRows) throw new Error('No valid official releases');
  return mergeFeeds([items], options.official ? 50 : 300);
}
function mergeFeeds(feeds, limit = 30) {
  const result = new Map();
  for (const item of feeds.flat().sort((a,b) => Date.parse(b.pubDate) - Date.parse(a.pubDate))) {
    const id=Reader.articleId(item.link),previous=result.get(id);
    if (!previous || (!previous.description && item.description)) result.set(id,item);
  }
  return [...result.values()].slice(0, limit);
}
function newsSources(category, edition = 'us', windowHours = 24) {
  validateSelectors(category, edition);
  const locale = editions[edition];
  const q = '(' + queries[category] + ') (' + locale.query + ') when:' + (windowHours>24?'7d':'1d');
  const sources = [{id:'google',name:'Google News aggregation',url:'https://news.google.com/rss/search?' + new URLSearchParams({q,hl:locale.hl,gl:locale.gl,ceid:locale.ceid}),via:'Google News'}];
  // Established publishers supplement aggregation in every edition. Their
  // records still must match BOTH the selected region and the selected desk.
  // No unrelated US story is substituted for an unavailable regional feed.
  {
    sources.push(directSources.cnbc,directSources.top);
    if (edition !== 'us' || category === 'world') sources.push(directSources.world);
    if (category === 'technology') sources.push(directSources.technology);
    if (category === 'crypto') sources.push(directSources.coindesk);
    if (['commodities','energy'].includes(category)) sources.push(directSources.energy);
    if (['forex','commodities','macro'].includes(category)) sources.push(directSources.fxstreet);
  }
  if(windowHours>24&&category==='all')sources.push(directSources.world,directSources.technology,directSources.energy,directSources.coindesk,directSources.fxstreet);
  return [...new Map(sources.map(source=>[source.id,source])).values()];
}
const allowedFeedURLs = new Set([
  ...officialSources.map(source => source.url), ...Object.values(directSources).map(source => source.url),
  ...Object.keys(editions).flatMap(edition => Object.keys(queries).flatMap(category => [24,168].flatMap(hours=>newsSources(category, edition,hours).map(source => source.url))))
]);
async function fetchXML(url, timeoutMs = PROVIDER_TIMEOUT_MS) {
  const key = 'publisher-request:' + url;
  if (pending.has(key)) return pending.get(key);
  const task = fetchXMLRequest(url,timeoutMs).finally(() => pending.delete(key));
  pending.set(key,task);return task;
}
async function fetchXMLRequest(url, timeoutMs = PROVIDER_TIMEOUT_MS) {
  if (!allowedFeedURLs.has(url)) throw new Error('Unconfigured publisher URL');
  const controller = new AbortController(); let timer;
  const timeout = new Promise((_,reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('Publisher timed out')); }, timeoutMs); });
  try { return await Promise.race([(async () => {
    // Never follow an upstream redirect into an arbitrary/internal destination.
    const response = await fetch(url,{redirect:'error',signal:controller.signal,headers:{'User-Agent':'FYNX-News/1.2','Accept':'application/rss+xml, application/atom+xml, application/xml, text/xml'}});
    if (!response.ok) throw new Error('Publisher HTTP ' + response.status);
    const length = Number(response.headers?.get?.('content-length') || 0); if (length > MAX_XML_BYTES) throw new Error('Feed too large');
    if (!response.body?.getReader) { const xml = await response.text(); if (Buffer.byteLength(xml) > MAX_XML_BYTES) throw new Error('Feed too large'); return xml; }
    const reader = response.body.getReader(), chunks = []; let total = 0;
    try { while (true) { const {done,value} = await reader.read(); if (done) break; total += value.byteLength; if (total > MAX_XML_BYTES) { await reader.cancel(); throw new Error('Feed too large'); } chunks.push(Buffer.from(value)); } }
    finally { reader.releaseLock(); }
    return Buffer.concat(chunks).toString('utf8');
  })(),timeout]); } finally { clearTimeout(timer); }
}
const categoryWords = {
  forex:/\b(currency|currencies|forex|dollars?|yen|euros?|sterling|usd|eur|gbp|jpy|aud|cad|eurusd|usdjpy|gbpusd|audusd|usdcad)\b/i,
  crypto:/\b(crypto\w*|bitcoin|ethereum|tokens?)\b/i,
  stocks:/\b(stocks?|shares?|equities|earnings|nasdaq|S&P|Dow|IPO|FTSE|DAX|CAC|STOXX|Nikkei|TOPIX|Hang Seng|Sensex|Nifty|ASX|TSX|Ibovespa)\b/i,
  macro:/\b(inflation|Fed|Federal Reserve|ECB|Bank of England|Bank of Japan|BoJ|BoE|monetary policy|interest rates?|rate (?:cut|hike|decision)s?|econom\w*|jobs|central banks?|GDP)\b/i,
  commodities:/\b(gold|oil|commodit\w*|silver|energy|copper|natural gas|crude|bullion|wheat|metals?)\b/i,
  world:/\b(global|world|china|europe|asia|trade|international)\b/i,
  finance:/\b(financ\w*|banks?|banking|bonds?|invest\w*|funds?|credit|loans?|capital|markets?|profits?|revenue|debt|lending|mortgages?|funding|valuation)\b/i,
  economics:/\b(econom\w*|inflation|GDP|jobs|employment|unemployment|growth|recession)\b/i,
  technology:/\b(tech|technolog\w*|AI|artificial intelligence|machine learning|semiconductor\w*|software|hardware|chips?|internet|cyber\w*|digital|data cent(?:er|re)s?|cloud computing|computers?|computing|robotics|robots?|quantum|5G|6G)\b/i,
  politics:/\b(politic\w*|government|election\w*|parliament|president|minister|congress|senate|fiscal|tariffs?)\b/i,
  industries:/\b(indust\w*|manufactur\w*|aviation|aerospace|automotive|pharmaceutical\w*|retail|airlines?|factories|factory|logistics|shipping|construction|automakers?)\b/i,
  energy:/\b(energy|oil|gas|electric\w*|renewables?|solar|wind|power|crude|OPEC)\b/i,
  analysis:/\b(analysis|explainer|outlook|opinion)\b/i
};
// Search can match a passing mention in article bodies. Require a regional
// signal in non-US headlines so a generic US/global story cannot fill an edition.
const editionWords = {
  // London alone is ambiguous (for example London, Ontario); require a UK signal.
  uk:/\b(UK|U\.K\.|United Kingdom|Britain|British|England|English|Scotland|Scottish|Wales|Welsh|FTSE|sterling|Bank of England)\b/i,
  canada:/\b(Canada|Canadian|Toronto|Ottawa|Vancouver|Quebec|Alberta|TSX|loonie|Carney|Bank of Canada)\b/i,
  europe:/\b(Europe|European|eurozone|ECB|EU|Germany|German|France|French|Italy|Italian|Spain|Spanish|Euro|DAX|CAC|STOXX|Brussels|Frankfurt|Paris)\b/i,
  asia:/\b(Asia|Asian|China|Chinese|Japan|Japanese|India|Indian|Singapore|Korea|Korean|Taiwan|Taiwanese|Indonesia|Indonesian|Malaysia|Malaysian|Thailand|Thai|Vietnam|Vietnamese|Philippines|Hong Kong|Nikkei|Hang Seng|Shanghai|Tokyo|Seoul)\b/i,
  india:/\b(India|Indian|RBI|Mumbai|Delhi|Bengaluru|Bangalore|Sensex|Nifty|rupee|Modi)\b/i,
  'middle-east':/\b(Middle East|Saudi|UAE|Emirati|Dubai|Abu Dhabi|Qatar|Qatari|Israel|Israeli|Iran|Iranian|Iraq|Iraqi|Kuwait|Kuwaiti|Bahrain|Bahraini|Oman|Omani|Jordan|Jordanian|Lebanon|Lebanese|OPEC|Hormuz|Riyadh|Tehran)\b/i,
  africa:/\b(Africa|African|Nigeria|Nigerian|Kenya|Kenyan|Egypt|Egyptian|Ghana|Ghanaian|Morocco|Moroccan|Ethiopia|Ethiopian|Tunisia|Tunisian|Angola|Angolan|Johannesburg|Nairobi|Lagos|Cairo|JSE)\b/i,
  'latin-america':/\b(Latin America|Latin American|Latam|Brazil|Brazilian|Mexico|Mexican|Argentina|Argentine|Argentinian|Chile|Chilean|Colombia|Colombian|Peru|Peruvian|Uruguay|Uruguayan|Venezuela|Venezuelan|Ecuador|Ecuadorian|Bolivia|Bolivian|Panama|Panamanian|Costa Rica|Bovespa|Sao Paulo|São Paulo|Buenos Aires)\b/i,
  japan:/\b(Japan|Japanese|Tokyo|Nikkei|TOPIX|yen|BoJ|Bank of Japan)\b/i,
  australia:/\b(Australia|Australian|Sydney|Melbourne|Canberra|ASX|RBA|Reserve Bank of Australia)\b/i
};
function matchesEdition(item, edition) { return !editionWords[edition] || editionWords[edition].test(item.title); }
function matchesCategory(item, category) {
  if (category === 'all') return true;
  // Aggregators can match navigation text or passing body mentions. Every
  // source must provide a headline signal for the selected desk; fewer relevant
  // records are preferable to filling a technology desk with unrelated news.
  return !!categoryWords[category]?.test(item.title);
}
function trimItems(items, now, hours) { return (items || []).filter(item => validDate(item.pubDate, now, hours)); }
function setCache(key, value) {
  if(!cache.size){cacheSizes.clear();cacheBytes=0;}
  cacheBytes-=cacheSizes.get(key)||0;const size=Buffer.byteLength(JSON.stringify(value));cacheSizes.set(key,size);cacheBytes+=size;cache.delete(key);cache.set(key,value);
  while(cache.size>MAX_CACHE_ENTRIES||cacheBytes>MAX_FEED_CACHE_BYTES){const oldest=cache.keys().next().value;cacheBytes-=cacheSizes.get(oldest)||0;cacheSizes.delete(oldest);cache.delete(oldest);}
}
function recordKey(item) { return [item.edition || 'us',item.kind === 'official-release' ? 'official' : item.category || 'all',item.symbol || '',Reader.articleId(item.link)].join(':'); }
function publicRows(items, edition, category, kind, now) {
  const pool = items.map(item => ({...item,edition,category,kind:kind === 'official-releases' ? 'official-release' : item.kind || 'headline'}));
  for (const item of pool) {
    const key = recordKey(item); articleRecords.delete(key); articleRecords.set(key,{item,seenAt:now});
  }
  while (articleRecords.size > 1800) articleRecords.delete(articleRecords.keys().next().value);
  return pool.map(item => {
    const decorated = Reader.decorate(item,pool,now);
    // Raw publisher text stays in the process cache. Public responses carry
    // only the explicitly bounded, attributed brief and its evidence snippets.
    return {...decorated,description:''};
  });
}
async function envelope(kind, edition, category, data, now = Date.now()) {
  const hours = retentionHours(category, kind === 'official-releases', data.windowHours || 24);
  const retained = trimItems(data.items, now, hours);
  const decorated = publicRows(retained,edition,category,kind,now);
  let readerStorageStatus='available';
  try {await ReaderStore.persistRows(decorated,now);}catch {readerStorageStatus='unavailable';}
  // A public publisher feed remains usable during an optional reader-store outage.
  // Official releases are a separate, thirty-day reference feature. Preserve
  // its existing payload and latency instead of forcing news-photo enrichment
  // into central-bank calendars and historical release lists.
  if (kind === 'official-releases') {
    const items = decorated.map(({feedPreview, ...row}) => row);
    return {...data,kind,edition,category,language:'en',freshForMs:FRESH_MS,retentionHours:hours,cutoffAt:new Date(now-hours*HOUR_MS).toISOString(),items,publishedAt:items[0]?.pubDate || null};
  }
  // One publication order, one title, one image selection. Legacy reader aliases
  // remain for old app versions and internal-reader links during rollout.
  const canonical = canonicalRows(decorated).slice(0, hours>24?200:50);
  const enriched = await NewsImages.enrich(canonical, {now,maxRows:hours>24?200:50});
  const items = enriched.map(({feedPreview, ...row}) => ({...row,
    ...(row.reader ? {reader:{...row.reader,schemaVersion:2,
      imageUrl:row.imageUrl,imageWidth:row.imageWidth,imageHeight:row.imageHeight,
      imageOrigin:row.imageOrigin || null,imageStatus:row.imageStatus || null,
      imageError:row.imageError || null,imageCheckedAt:row.imageCheckedAt || data.fetchedAt,
      ...Object.fromEntries(['imageKind','imageProvider','imageCredit','imagePhotographerURL','imageProviderURL','editorialType','sourceFetchedAt','sourceCached'].filter(key=>row[key]!==undefined).map(key=>[key,row[key]]))}} : {})
  }));
  return {...data,readerStorageStatus,schemaVersion:2,section:'today',kind,edition,category,language:'en',freshForMs:FRESH_MS,retentionHours:hours,cutoffAt:new Date(now - hours * HOUR_MS).toISOString(),items,publishedAt:items[0]?.publishedAt || null,ranking:'publishedAt descending, id ascending'};
}
function canonicalRows(items) {
  return items.map(row => ({...row,
    id:row.articleId || Reader.articleId(row.link),
    title:row.reader?.title || row.title,
    source:row.reader?.source || row.source,
    category:row.category || 'all', url:Reader.safeURL(row.link), link:Reader.safeURL(row.link),
    publishedAt:new Date(row.pubDate).toISOString(),
    summary:row.reader?.summary || '',
    imageUrl:null, imageWidth:null, imageHeight:null
  })).sort((a,b) => Date.parse(b.publishedAt)-Date.parse(a.publishedAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
async function canonicalArticleResult(result,imageFailed) {
  if (!result?.article) return result;
  const article = result.article;
  if(imageFailed)await NewsImages.repair({id:article.id,url:article.sourceUrl},imageFailed);
  const [enriched] = await NewsImages.enrich([{
    ...article, ...(editorialType({link:article.sourceUrl})?{editorialType:editorialType({link:article.sourceUrl})}:{}), schemaVersion:2, url:article.sourceUrl, imageUrl:null, imageWidth:null, imageHeight:null
  }], {now:Date.now()});
  return {...result,schemaVersion:2,article:enriched};
}
async function load(category = 'all', edition = 'us', requestedWindow = 24) {
  validateSelectors(category, edition);
  const hours=historyWindow(requestedWindow),indexHours=hours>24?168:24;
  const key='headlines:'+edition+':'+category+(indexHours>24?':168':'');
  const render=raw=>{
    const renderKey='envelope:'+key+':'+hours,previous=renderedFeeds.get(renderKey);
    if(previous?.raw===raw&&previous.data.fetchedAt===raw.fetchedAt&&Date.now()-previous.at<FRESH_MS)return NewsImages.cached(previous.data.items.filter(row=>validDate(row.publishedAt,Date.now(),hours))).then(rows=>({...previous.data,items:rows.map(row=>({...row,...(row.reader?{reader:{...row.reader,...Object.fromEntries(['imageUrl','imageWidth','imageHeight','imageOrigin','imageStatus','imageError','imageCheckedAt','imageKind','imageProvider','imageCredit','imagePhotographerURL','imageProviderURL'].map(key=>[key,row[key]??null]))}}:{})}))}));
    if(pending.has(renderKey))return pending.get(renderKey);
    const work=envelope('headlines',edition,category,{...raw,windowHours:hours}).then(data=>{renderedBytes-=renderedFeeds.get(renderKey)?.bytes||0;const bytes=Buffer.byteLength(JSON.stringify(data));renderedFeeds.delete(renderKey);renderedFeeds.set(renderKey,{raw,data,at:Date.now(),bytes});renderedBytes+=bytes;while(renderedFeeds.size>MAX_CACHE_ENTRIES||renderedBytes>MAX_FEED_CACHE_BYTES){const oldest=renderedFeeds.keys().next().value;renderedBytes-=renderedFeeds.get(oldest).bytes;renderedFeeds.delete(oldest);}return data;}).finally(()=>pending.delete(renderKey));
    pending.set(renderKey,work);return work;
  };
  const now=Date.now();let old=cache.get(key);
  if(old&&now-Date.parse(old.fetchedAt)<FRESH_MS)return render(old);
  if(pending.has(key))return render(await pending.get(key));
  const task=(async()=>{
    if(!old)try{old=await FeedStore.read(key);if(old)setCache(key,old);}catch{}
    if(old&&Date.now()-Date.parse(old.fetchedAt)<FRESH_MS)return old;
    const sources=newsSources(category,edition,indexHours);
    const results=await Promise.allSettled(sources.map(async source=>{
      const rows=parseFeed(await fetchXML(source.url),Date.now(),{category,windowHours:indexHours,via:source.via,source:source.via?undefined:source.name});
      const fetchedAt=new Date().toISOString();
      return {fetchedAt,items:rows.filter(item=>matchesCategory(item,category)&&matchesEdition(item,edition)).map(item=>({...item,sourceId:source.id,via:source.via||null,edition,category,kind:category==='analysis'?'analysis':'headline',sourceFetchedAt:fetchedAt,sourceCached:false}))};
    }));
    const current=results.flatMap(result=>result.status==='fulfilled'?result.value.items:[]);
    const retained=trimItems(old?.items,Date.now(),indexHours).map(item=>({...item,sourceCached:true}));
    if(!results.some(result=>result.status==='fulfilled')){
      if(old&&Date.now()-Date.parse(old.fetchedAt)<indexHours*HOUR_MS)return {...old,items:retained,stale:true,sources:(old.sources||[]).map(source=>({...source,status:source.fetchedAt?'cached':'unavailable',message:'Refresh unavailable; showing retained coverage'}))};
      throw new Error('All publishers unavailable');
    }
    const freshIDs=new Set(current.map(item=>Reader.articleId(item.link)));
    const history=retained.filter(item=>!freshIDs.has(Reader.articleId(item.link)));
    const fetchedAt=results.some(result=>result.status==='fulfilled')?new Date().toISOString():old.fetchedAt;
    const raw={items:Reader.rankHeadlines(mergeFeeds([current,history],300),Date.now(),indexHours>24?200:30),fetchedAt,windowHours:indexHours,stale:history.length>0&&results.some(result=>result.status==='rejected'),sources:sources.map((source,i)=>{
      const result=results[i],prior=old?.sources?.find(x=>x.id===source.id);
      const available=history.some(item=>item.sourceId===source.id);
      return {id:source.id,name:source.name,website:source.url,status:result.status==='fulfilled'?'fresh':available?'cached':'unavailable',fetchedAt:result.status==='fulfilled'?result.value.fetchedAt:available?prior?.fetchedAt||old.fetchedAt:null,message:result.status==='fulfilled'?'Updated from source':available?'Refresh unavailable; showing retained coverage':'Source could not be refreshed'};
    })};
    setCache(key,raw);
    try{await FeedStore.write(key,raw);}catch{raw.feedStorageStatus='unavailable';}
    return raw;
  })().finally(()=>pending.delete(key));
  pending.set(key,task);return render(await task);
}
async function loadOfficialReleases(edition = 'us', category = 'all') {
  validateSelectors(category, edition);
  const key = 'official-releases:' + edition + ':' + category;
  if (pending.has(key)) return pending.get(key);
  const task = (async () => {
    try {
      const selected = officialSources.filter(source => edition === 'global' || source.editions.includes(edition));
      const results = await Promise.all(selected.map(async source => {
        const sourceKey = key + ':' + source.id, old = cache.get(sourceKey), now = Date.now();
        const meta = {id:source.id,name:source.name,website:source.website};
        if (old && now - Date.parse(old.fetchedAt) < FRESH_MS) return {...meta,items:trimItems(old.items,now,720),status:'fresh',fetchedAt:old.fetchedAt,message:'Updated from the official source'};
        try {
          const items = parseFeed(await fetchXML(source.url), Date.now(), {...source,official:true,source:source.name}).filter(item => matchesCategory(item, category)).map(item => ({...item,sourceId:source.id,via:null,edition,category,kind:'official-release'}));
          const fetchedAt = new Date().toISOString(); setCache(sourceKey,{items,fetchedAt});
          return {...meta,items,status:'fresh',fetchedAt,message:'Updated from the official source'};
        } catch {
          if (old && now - Date.parse(old.fetchedAt) < RELEASE_CACHE_MS) return {...meta,items:trimItems(old.items,now,720),status:'cached',fetchedAt:old.fetchedAt,message:'Refresh unavailable; showing saved releases'};
          return {...meta,items:[],status:'unavailable',fetchedAt:null,message:'Feed unavailable; the official source remains linked'};
        }
      }));
      const items = mergeFeeds(results.map(result => result.items),150), available = results.filter(result => result.status !== 'unavailable');
      return envelope('official-releases', edition, category, {items,fetchedAt:available.length ? new Date(Math.min(...available.map(source => Date.parse(source.fetchedAt)))).toISOString() : null,stale:!results.length || results.some(source => source.status !== 'fresh'),sources:results.map(({items,...source}) => source),...(!selected.length ? {message:'No configured official-release feed for this edition'} : {})});
    } finally { pending.delete(key); }
  })(); pending.set(key, task); return task;
}
async function loadSymbol(raw,windowHours=24) {
  const data = await require('./symbol-news')._test.search(raw,{windowHours});
  const items = Reader.rankHeadlines(data.items.map(item => ({...item,source:item.source || item.author,edition:'us',category:'stocks',symbol:data.query,kind:'headline'})),Date.now(),windowHours>24?200:30);
  return {...await envelope('symbol','us','stocks',{...data,items,stale:!!data.stale,windowHours}),query:data.query};
}
async function loadArticle(id, edition, category, symbol) {
  if (typeof id !== 'string' || !/^[a-f0-9]{64}$/.test(id)) throw Object.assign(new Error('Invalid article identifier'),{status:400});
  validateSelectors(category === 'official' ? 'all' : category,edition);
  if (symbol !== undefined) {
    require('./symbol-news')._test.queryFor(symbol);
    if (edition !== 'us' || category !== 'stocks') throw Object.assign(new Error('Invalid symbol reader selection'),{status:400});
    symbol = symbol.trim();
  }
  const key = [edition,category,symbol || '',id].join(':');
  let record = articleRecords.get(key);
  // Verify an issued link through shared durable storage before refetching a
  // changing top-news list. Another function instance may serve this request.
  if (!record || Date.now() - record.seenAt > 7 * 24 * HOUR_MS || (record.expiresAt || Date.parse(record.item.pubDate)+(category==='official'?30:7)*24*HOUR_MS)<=Date.now()) {
    articleRecords.delete(key);record=null;
    const saved = await ReaderStore.read(id,{edition,category,symbol:symbol || ''});
    if (saved) {record=saved;articleRecords.set(key,saved);Reader.restoreVerified(saved.item,saved.brief);}
  }
  if (!record) {
    articleRecords.delete(key);
    if (symbol) await loadSymbol(symbol);
    else if (category === 'official') await loadOfficialReleases(edition,'all');
    else await load(category,edition);
    record = articleRecords.get(key);
  }
  if (!record) throw Object.assign(new Error('This article is no longer available in the selected feed. Open the latest news to choose a current story.'),{status:404});
  const pool = [...articleRecords.values()].map(value => value.item).filter(item => item.edition === edition && (category === 'official' ? item.kind === 'official-release' : item.category === category) && (!symbol || item.symbol === symbol) && validDate(item.pubDate,Date.now(),category === 'official' ? 720 : 24));
  const article = await Reader.enhance(record.item,pool);
  article.contentExpiresAt=new Date(Date.parse(record.item.pubDate)+(category==='official'?30:7)*24*HOUR_MS).toISOString();
  return {kind:'article',article,fetchedAt:article.updatedAt,freshForMs:FRESH_MS};
}
async function optionalWithin(operation,fallback,timeoutMs=4000){
  let timer;try{return await Promise.race([Promise.resolve().then(operation).catch(()=>fallback),new Promise(resolve=>{timer=setTimeout(()=>resolve(fallback),timeoutMs);})]);}finally{clearTimeout(timer);}
}
async function resolveArticle(query,{enrichmentTimeoutMs=4000}={}) {
  const id=query.url!==undefined?Reader.articleId(query.url):query.id;
  if(typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id))throw Object.assign(new Error('Invalid article identifier'),{status:400});
  if(query.id!==undefined&&query.url!==undefined&&query.id!==id)throw Object.assign(new Error('The source URL does not match this article.'),{status:400});
  // The current publisher feeds also serve native cards. Resolve their exact
  // records in parallel with storage so a new headline need not wait for a
  // website visitor to seed the database or the next static-index publication.
  const [stored,live]=await Promise.allSettled([
    ReaderStore.resolve(id),require('./publisher-feed-reader.cjs').resolve(id,{sourceURL:query.url})
  ]);
  let record=stored.status==='fulfilled'?stored.value:null,storageFailure=stored.status==='rejected'?stored.reason:null;
  if(storageFailure&&storageFailure.newsStoreStage!=='resolve')throw storageFailure;
  const current=live.status==='fulfilled'?live.value:null;
  if(current){
    const sameStored=record&&record.item.title===current.item.title&&record.item.pubDate===current.item.pubDate;
    if(sameStored&&!Reader.articleCache.has(id))Reader.restoreVerified(current.item,record.brief);
    const base=Reader.prime(current.item,current.pool);
    // Save the exact public base before optional enrichment. Keep the write
    // bounded and awaited; do not rely on serverless background persistence.
    if(!sameStored)try{await ReaderStore.persistRows([{...current.item,reader:base}],Date.now(),{timeoutMs:900,runCleanup:false});}catch{console.warn('FYNX verified news store unavailable',{stage:'resolve-write'});}
    const [article,context]=await Promise.all([
      optionalWithin(()=>Reader.enhance(current.item,current.pool),base,enrichmentTimeoutMs),
      optionalWithin(()=>require('./published-intelligence.cjs').contextFor(current.item),[],enrichmentTimeoutMs)
    ]);
    article.contentExpiresAt=new Date(current.expiresAt).toISOString();
    article.image=Reader.approvedImage(article.image,current.item,{expiresAt:current.expiresAt});
    if(article.coverageLevel!==base.coverageLevel||article.summary!==base.summary)try{await ReaderStore.persistRows([{...current.item,reader:article}],Date.now(),{timeoutMs:750,runCleanup:false});}catch{console.warn('FYNX verified news store unavailable',{stage:'resolve-enrichment-write'});}
    return {kind:'article',article:{...article,marketContext:context},fetchedAt:current.fetchedAt,freshForMs:FRESH_MS};
  }
  if(!record){
    // A cold/unavailable database must not prevent an exact match in the
    // separately validated public index. This yields headline metadata only,
    // never an expired stored excerpt or an arbitrary-URL publisher fetch.
    let published;
    try{published=await require('./published-intelligence.cjs').resolve(id);}catch(error){throw storageFailure||error;}
    if(published)return published;
    if(storageFailure)throw storageFailure;
    if(live.status==='rejected')throw live.reason;
    throw Object.assign(new Error('This exact story is not currently available in the shared newsroom.'),{status:404});
  }
  // Enrichment receives only a previously ingested exact record. Its existing
  // publisher allowlist, robots checks and paywall checks still apply.
  if(!Reader.articleCache.has(id))Reader.restoreVerified(record.item,record.brief);
  const [enriched,context]=await Promise.all([optionalWithin(()=>Reader.enhance(record.item,[]),record.brief,enrichmentTimeoutMs),optionalWithin(()=>require('./published-intelligence.cjs').contextFor(record.item),[],enrichmentTimeoutMs)]);
  const article={...enriched,marketContext:context,intelligence:require('./story-evidence.cjs').sections(enriched)};
  article.context=article.intelligence.context.map(x=>({title:'Reported background',text:x.text,sourceURL:x.sourceURL}));article.questions=[];
  article.contentExpiresAt=new Date(record.expiresAt).toISOString();
  article.isCurrent=Date.now()-Date.parse(article.publishedAt)<=24*HOUR_MS;
  return {kind:'article',article,fetchedAt:new Date(record.seenAt).toISOString(),freshForMs:FRESH_MS};
}
async function handler(req, res) {
  res.set('Access-Control-Allow-Origin','*'); res.set('X-Content-Type-Options','nosniff');
  if (req.method === 'OPTIONS') { res.set('Access-Control-Allow-Methods','GET'); return res.status(204).send(''); }
  if (req.method !== 'GET') return res.status(405).json({error:'Use GET'});
  const query = req.query || {}, kind = query.kind === undefined ? 'headlines' : query.kind;
  if (kind === 'image') return NewsImages.imageHandler(req, res);
  const category = query.category === undefined ? 'all' : query.category, edition = query.edition === undefined ? 'us' : query.edition;
  try {
    if (typeof kind !== 'string' || !['headlines','releases','article','symbol','resolve','preview'].includes(kind)) throw new Error('Unknown kind');
    if (query.section !== undefined && query.section !== 'today') throw new Error('Unknown section');
    if(query.windowHours!==undefined)historyWindow(query.windowHours);
    if (query.limit !== undefined && (typeof query.limit !== 'string' || !/^[1-9][0-9]{0,2}$/.test(query.limit) || Number(query.limit)>(Number(query.windowHours)>24?200:50))) throw new Error('Invalid limit');
    validateSelectors(kind === 'article' && category === 'official' ? 'all' : category,edition);
    if(query.imageFailed!==undefined&&(typeof query.imageFailed!=='string'||query.imageFailed.length>4096||!NewsImages._test.safeRemoteURL(query.imageFailed)))throw new Error('Invalid failed image');
    if(kind==='preview'&&(typeof query.id!=='string'||!query.url||Reader.articleId(query.url)!==query.id||Reader.safeURL(query.url)!==query.url))throw new Error('Invalid preview');
    if(kind==='resolve'&&((query.url!==undefined&&!Reader.safeURL(query.url))||(query.id!==undefined&&(typeof query.id!=='string'||!/^[a-f0-9]{64}$/.test(query.id)))||(query.url===undefined&&query.id===undefined)))throw new Error('Invalid source identifier');
    if (kind === 'symbol') require('./symbol-news')._test.queryFor(query.q);
    if (kind === 'article' && (typeof query.id !== 'string' || !/^[a-f0-9]{64}$/.test(query.id))) throw new Error('Invalid article identifier');
    if (kind === 'article' && query.symbol !== undefined) require('./symbol-news')._test.queryFor(query.symbol);
  } catch { return res.status(400).json({error:'Unknown feed selector or article identifier'}); }
  try {
    if(kind==='preview'){const data=await NewsImages.preview(query);res.set('Cache-Control','no-store');return res.json(data);}
    let data = kind === 'resolve' ? await resolveArticle(query) : kind === 'article' ? await loadArticle(query.id,edition,category,query.symbol) : kind === 'symbol' ? await loadSymbol(query.q,historyWindow(query.windowHours)) : kind === 'releases' ? await loadOfficialReleases(edition,category) : await load(category,edition,historyWindow(query.windowHours));
    if (data.article) data = await canonicalArticleResult(data,query.imageFailed);
    if (Array.isArray(data.items) && query.limit !== undefined) data = {...data,items:data.items.slice(0,Number(query.limit))};
    // Instance cache and HTTP cache together never extend freshness past 5 min.
    const age = Date.now() - Date.parse(data.fetchedAt), contentTTL = data.article?.contentExpiresAt ? Math.max(0,Math.floor((Date.parse(data.article.contentExpiresAt)-Date.now())/1000)) : 60;
    const remaining = Number.isFinite(age) && Number.isFinite(contentTTL) ? Math.min(contentTTL,Math.max(0,Math.floor((FRESH_MS - age) / 1000))) : 0;
    // Story/image metadata can change independently of headline freshness.
    // Revalidate it so a shared preview repair is visible on the very next
    // feed request. Immutable image bytes keep their separate cache policy.
    res.set('Cache-Control',data.stale || !remaining ? 'no-store' : kind==='releases' ? 'public,max-age=' + Math.min(60,remaining) : 'no-cache,max-age=0,must-revalidate'); return res.json(data);
  } catch (error) {
    if(error.newsStoreStage)console.warn('FYNX verified news store unavailable',{stage:error.newsStoreStage,kind,edition,category});
    res.set('Cache-Control','no-store');
    return res.status(error.status || 503).json({error:error.status ? error.message : 'News is temporarily unavailable. Please try again.',edition,category,language:'en'});
  }
}
function runtimeOptions(env=process.env){
  const options={timeoutSeconds:60,memory:'256MB',maxInstances:4};
  // Do not reference an uncreated secret in the normal disabled deployment.
  if(env.FYNX_UNSPLASH_APPROVED_USE==='true'&&env.FYNX_UNSPLASH_PRODUCTION_APPROVED==='true')options.secrets=['UNSPLASH_ACCESS_KEY'];
  return options;
}
exports.webMarketFeed = functions.runWith(runtimeOptions()).https.onRequest(handler);
exports._test = {parseFeed,mergeFeeds,load,loadOfficialReleases,loadSymbol,loadArticle,resolveArticle,articleRecords,cache,pending,safeURL,fetchXML,officialSources,handler,newsSources,editions,queries,publicationTime,feedImage,feedPreview,canonicalRows,canonicalArticleResult,envelope,retentionHours,historyWindow,editorialType,runtimeOptions,PROVIDER_TIMEOUT_MS,FRESH_MS,MAX_CACHE_ENTRIES};
