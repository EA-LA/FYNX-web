/* FYNX News search (Vercel serverless):  /fn/search.js?q=Elon%20Musk
 *
 * One query → who or what it is, recent reporting, recent videos and the companies connected to it:
 *   profile   Wikipedia summary (title, one-line description, short extract, photo, link) and, from Wikidata,
 *             the companies a person owns or currently works for, or a company's stock ticker.
 *   news      Google News for the exact name over the past 7 days (publisher, link, time). The page also asks
 *             the FYNX market feed for the same name, which gives FYNX briefs; these items fill in around them.
 *   videos    YouTube videos uploaded this month that match the name (no Shorts); when YouTube search is not
 *             available, matching videos from the financial broadcasters on FYNX TV.
 * Every block reports its own status, so one slow source never hides the others. Nothing is invented: a block
 * that could not be checked says so. The CDN keeps an answer for 10 minutes. */
'use strict';
const AGENT = 'Mozilla/5.0 (compatible; FYNXFinanceWorld/1.0; +https://www.fynxfinanceworld.com/news/search)';
const BROWSER = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

function cleanQuery(raw) {
  const q = typeof raw === 'string' ? raw.normalize('NFC').replace(/\s+/g, ' ').trim() : '';
  if (q.length < 2 || q.length > 80 || /[<>{}\\`$]|:\/\//.test(q) || !/^[\p{L}\p{M}\p{N} .,&'’()\-/+]+$/u.test(q)) return null;
  return q;
}

async function fetchText(url, {timeout = 6000, accept = '*/*', limit = 3e6, headers = {}} = {}) {
  const res = await fetch(url, {headers: {'User-Agent': AGENT, Accept: accept, ...headers}, signal: AbortSignal.timeout(timeout), redirect: 'follow'});
  if (!res.ok) throw Object.assign(new Error('Upstream HTTP ' + res.status), {status: res.status});
  const text = await res.text();
  if (text.length > limit) throw new Error('Upstream response too large');
  return text;
}
const fetchJSON = (url, o) => fetchText(url, {accept: 'application/json', ...o}).then(JSON.parse);

const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' '};
const decode = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return Object.hasOwn(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
  const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return Number.isInteger(cp) && cp > 31 && cp <= 0x10FFFF && !(cp >= 0xD800 && cp <= 0xDFFF) ? String.fromCodePoint(cp) : '';
}).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const tag = (xml, name) => { const m = xml.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>')); return m ? decode(m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '')) : ''; };
const attr = (xml, name, a) => { const m = xml.match(new RegExp('<' + name + '\\s[^>]*' + a + '="([^"]+)"')); return m ? decode(m[1]) : ''; };
const httpsURL = v => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password ? u.href : ''; } catch { return ''; } };
const words = s => String(s || '').toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').match(/[\p{L}\p{N}]+/gu) || [];

/* ---------- Profile: Wikipedia + Wikidata ---------- */
function parseWikiSearch(json) {
  const page = (json?.query?.pages || []).slice().sort((a, b) => (a.index || 0) - (b.index || 0))[0];
  if (!page || page.missing || page.pageprops?.disambiguation !== undefined) return null;
  const extract = String(page.extract || '').replace(/\s*\([^()]*(?:\([^()]*\)[^()]*)*\)/, '').replace(/\s+/g, ' ').trim();
  return {
    title: String(page.title || ''), description: String(page.description || ''), extract: extract.slice(0, 700),
    image: httpsURL(page.thumbnail?.source) || null, url: 'https://en.wikipedia.org/wiki/' + encodeURIComponent(String(page.title || '').replace(/ /g, '_')),
    wikidata: /^Q\d+$/.test(page.pageprops?.wikibase_item || '') ? page.pageprops.wikibase_item : null
  };
}
/** The profile only stands when its title really is what was searched (no "closest article" guesses). */
function profileMatches(profile, q) {
  if (!profile) return false;
  const want = words(q), have = new Set(words(profile.title));
  return want.length > 0 && want.every(w => have.has(w));
}
const ids = (claims, p, {current = false} = {}) => (claims?.[p] || []).filter(c => c.rank !== 'deprecated' && c.mainsnak?.datavalue?.value?.id)
  .filter(c => !current || !c.qualifiers?.P582).map(c => c.mainsnak.datavalue.value.id);
const HUMAN = 'Q5';
const BUSINESS = new Set(['Q4830453', 'Q891723', 'Q6881511', 'Q783794', 'Q43229', 'Q167037', 'Q18388277', 'Q1058914', 'Q2005696', 'Q7275', 'Q15265344', 'Q219577', 'Q1589009', 'Q5621421', 'Q936518', 'Q1137809', 'Q658255']);
function parseEntity(json, id) {
  const e = json?.entities?.[id]; if (!e) return null;
  const claims = e.claims || {}, kind = ids(claims, 'P31').includes(HUMAN) ? 'person' : ids(claims, 'P31').some(x => BUSINESS.has(x)) || claims.P414 || claims.P249 ? 'company' : 'other';
  // Companies a person owns (P1830), runs (P1037 on the company is not reachable here) or works for now (P108).
  const companies = kind === 'person' ? [...new Set([...ids(claims, 'P1830', {current: true}), ...ids(claims, 'P108', {current: true})])].slice(0, 8) : [];
  return {kind, companies, ticker: tickerOf(claims), website: httpsURL(claims.P856?.[0]?.mainsnak?.datavalue?.value) || null};
}
function tickerOf(claims) {
  for (const c of claims?.P414 || []) {
    const t = c.qualifiers?.P249?.[0]?.datavalue?.value;
    if (typeof t === 'string' && /^[A-Z0-9.\-]{1,10}$/.test(t)) return {symbol: t, exchange: c.mainsnak?.datavalue?.value?.id || null};
  }
  const t = claims?.P249?.[0]?.mainsnak?.datavalue?.value;
  return typeof t === 'string' && /^[A-Z0-9.\-]{1,10}$/.test(t) ? {symbol: t, exchange: null} : null;
}
const EXCHANGES = {Q13677: 'NYSE', Q82059: 'NASDAQ', Q171240: 'LSE', Q217475: 'TSE', Q151139: 'Euronext', Q496672: 'HKEX', Q695346: 'SSE', Q1641049: 'Xetra'};
function parseCompanies(json, order) {
  return order.map(id => {
    const e = json?.entities?.[id]; if (!e) return null;
    const name = e.labels?.en?.value || ''; if (!name) return null;
    const claims = e.claims || {}, t = tickerOf(claims), kinds = ids(claims, 'P31');
    const business = kinds.some(x => BUSINESS.has(x)) || !!t || !!claims.P452 || !!claims.P2139 || !!claims.P1128;
    if (!business || claims.P576) return null;   // not a business, or dissolved
    return {id, name, ticker: t ? t.symbol : null, exchange: t && EXCHANGES[t.exchange] || null, website: httpsURL(claims.P856?.[0]?.mainsnak?.datavalue?.value) || null};
  }).filter(Boolean).slice(0, 6);
}
async function profile(q) {
  const params = new URLSearchParams({action: 'query', format: 'json', formatversion: '2', generator: 'search', gsrsearch: q, gsrlimit: '1', gsrnamespace: '0',
    prop: 'pageprops|pageimages|extracts|description', ppprop: 'wikibase_item|disambiguation', piprop: 'thumbnail', pithumbsize: '480', exintro: '1', explaintext: '1', exsentences: '3', redirects: '1', origin: '*'});
  const p = parseWikiSearch(await fetchJSON('https://en.wikipedia.org/w/api.php?' + params, {timeout: 5000}));
  if (!profileMatches(p, q)) return null;
  if (!p.wikidata) return {...p, kind: 'other', companies: [], ticker: null};
  let ent = null;
  try { ent = parseEntity(await fetchJSON('https://www.wikidata.org/w/api.php?' + new URLSearchParams({action: 'wbgetentities', ids: p.wikidata, props: 'claims', format: 'json'}), {timeout: 5000}), p.wikidata); } catch {}
  if (!ent) return {...p, kind: 'other', companies: [], ticker: null};
  let companies = [];
  if (ent.companies.length) {
    try { companies = parseCompanies(await fetchJSON('https://www.wikidata.org/w/api.php?' + new URLSearchParams({action: 'wbgetentities', ids: ent.companies.join('|'), props: 'labels|claims', languages: 'en', format: 'json'}), {timeout: 5000}), ent.companies); } catch {}
  }
  return {...p, kind: ent.kind, companies, ticker: ent.ticker ? {symbol: ent.ticker.symbol, exchange: EXCHANGES[ent.ticker.exchange] || null} : null, website: ent.website};
}

/* ---------- News: Google News RSS for the exact name ---------- */
function parseNews(xml, now = Date.now()) {
  const out = [], seen = new Set();
  for (const item of String(xml).split('<item>').slice(1, 61)) {
    const link = httpsURL(tag(item, 'link')), source = tag(item, 'source') || 'Publisher', at = Date.parse(tag(item, 'pubDate'));
    let title = tag(item, 'title');
    if (source && title.endsWith(' - ' + source)) title = title.slice(0, -(source.length + 3)).trim();
    const key = words(title).join(' ');
    if (!title || !link || !Number.isFinite(at) || at > now + 300000 || now - at > 8 * 86400000 || seen.has(key)) continue;
    seen.add(key);
    out.push({title: title.slice(0, 300), url: link, source: source.slice(0, 120), sourceUrl: httpsURL(attr(item, 'source', 'url')) || null, publishedAt: new Date(at).toISOString()});
  }
  return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 40);
}
async function news(q) {
  const term = /\s/.test(q) ? '"' + q.replace(/"/g, '') + '"' : q;
  return parseNews(await fetchText('https://news.google.com/rss/search?' + new URLSearchParams({q: term + ' when:7d', hl: 'en-US', gl: 'US', ceid: 'US:en'}), {timeout: 6000, accept: 'application/rss+xml,application/xml', limit: 2e6}));
}

/* ---------- Videos: YouTube search, then FYNX TV broadcasters ---------- */
function findRenderers(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 40 || out.length >= 40) return out;
  if (Array.isArray(node)) { for (const n of node) findRenderers(n, out, depth + 1); return out; }
  if (node.videoRenderer) { out.push(node.videoRenderer); return out; }
  for (const k of Object.keys(node)) if (k !== 'reelShelfRenderer' && k !== 'shortsLockupViewModel') findRenderers(node[k], out, depth + 1);
  return out;
}
const runs = v => v ? (v.simpleText || (v.runs || []).map(r => r.text).join('')) : '';
function parseYouTubeSearch(html) {
  const m = String(html).match(/var ytInitialData\s*=\s*(\{[\s\S]*?\});\s*<\/script>/) || String(html).match(/window\["ytInitialData"\]\s*=\s*(\{[\s\S]*?\});/);
  if (!m) throw new Error('No search data');
  const seen = new Set(), out = [];
  for (const v of findRenderers(JSON.parse(m[1]), [])) {
    const id = v.videoId, title = runs(v.title);
    if (!/^[\w-]{11}$/.test(id || '') || !title || seen.has(id)) continue;
    const url = v.navigationEndpoint?.commandMetadata?.webCommandMetadata?.url || '';
    if (/\/shorts\//.test(url) || /#shorts\b/i.test(title)) continue;
    const live = (v.badges || []).some(b => /LIVE/.test(b.metadataBadgeRenderer?.style || '')) || (v.thumbnailOverlays || []).some(o => o.thumbnailOverlayTimeStatusRenderer?.style === 'LIVE');
    if (!live && !runs(v.lengthText)) continue;   // upcoming premieres have no length yet
    seen.add(id);
    out.push({id, title: title.slice(0, 300), url: 'https://www.youtube.com/watch?v=' + id, channel: runs(v.ownerText || v.longBylineText).slice(0, 120),
      published: runs(v.publishedTimeText).slice(0, 40) || null, duration: runs(v.lengthText) || null, views: runs(v.shortViewCountText || v.viewCountText).slice(0, 40) || null,
      live, thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'});
  }
  return out.slice(0, 12);
}
async function videos(q) {
  // sp=EgQIBBAB: uploaded this month, videos only.
  const html = await fetchText('https://www.youtube.com/results?' + new URLSearchParams({search_query: q, sp: 'EgQIBBAB', hl: 'en', gl: 'US'}),
    {timeout: 7000, accept: 'text/html', limit: 4e6, headers: {'User-Agent': BROWSER, 'Accept-Language': 'en-US,en;q=0.8', Cookie: 'CONSENT=YES+cb; SOCS=CAI'}});
  return {items: parseYouTubeSearch(html), source: 'YouTube search'};
}
async function broadcasterVideos(q) {
  const feed = require('./feed.js'), want = words(q).filter(w => w.length > 2);
  const lists = await Promise.allSettled((feed.CHANNELS || []).map(async ch => feed.parseYouTube(await fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + ch.channel, {timeout: 6000, accept: 'application/atom+xml', limit: 2e6}), ch)));
  const items = lists.flatMap(r => r.status === 'fulfilled' ? r.value : []).filter(v => { const t = new Set(words(v.title + ' ' + v.description)); return want.length && want.every(w => t.has(w)); })
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 12)
    .map(v => ({id: v.id, title: v.title, url: v.url, channel: v.show || v.publisher, publishedAt: v.publishedAt, published: null, duration: null, views: null, live: false, thumbnail: v.thumbnail}));
  return {items, source: 'FYNX TV broadcasters'};
}

async function search(q) {
  const settle = async (fn, label) => { try { return {status: 'ok', ...(await fn())}; } catch (e) { return {status: 'unavailable', message: label + ' could not be checked right now.'}; } };
  const [p, n, v] = await Promise.all([
    settle(async () => ({data: await profile(q)}), 'Background'),
    settle(async () => ({items: await news(q)}), 'Publisher reporting'),
    settle(async () => { try { const r = await videos(q); if (r.items.length) return r; } catch {} return broadcasterVideos(q); }, 'Videos')
  ]);
  return {
    query: q, fetchedAt: new Date().toISOString(),
    profile: p.status === 'ok' ? p.data : null, profileStatus: p.status === 'ok' ? (p.data ? 'found' : 'none') : 'unavailable',
    news: {status: n.status, items: n.items || [], source: 'Google News', message: n.message || null},
    videos: {status: v.status, items: v.items || [], source: v.source || null, message: v.message || null}
  };
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'GET'); return res.status(204).end(); }
  if (req.method !== 'GET') return res.status(405).json({error: 'Use GET.'});
  const q = cleanQuery((req.query || {}).q);
  if (!q) return res.status(400).json({error: 'Search for a person, company or topic (2 to 80 characters).'});
  try {
    const body = await search(q);
    const empty = !body.profile && !body.news.items.length && !body.videos.items.length;
    res.setHeader('Cache-Control', empty ? 'public, s-maxage=60' : 'public, s-maxage=600, stale-while-revalidate=3600');
    return res.status(200).json(body);
  } catch {
    return res.status(502).json({error: 'Search is temporarily unavailable.'});
  }
};
module.exports.cleanQuery = cleanQuery;
module.exports.parseWikiSearch = parseWikiSearch;
module.exports.profileMatches = profileMatches;
module.exports.parseEntity = parseEntity;
module.exports.parseCompanies = parseCompanies;
module.exports.parseNews = parseNews;
module.exports.parseYouTubeSearch = parseYouTubeSearch;
