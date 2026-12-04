/* FYNX fast feed (Vercel serverless, served through Vercel's CDN).
 *   ?kind=news&edition=us&category=all   the FYNX market feed (same JSON as the webMarketFeed Cloud Function)
 *   ?kind=videos                         latest videos from the CNBC Television and Bloomberg Television YouTube channels
 *
 * Why: the Cloud Function selects story photos before it answers, which can take many seconds. Here the CDN keeps
 * the last good answer and serves it at once (stale-while-revalidate) while it refreshes in the background, so a
 * first-time visitor never waits on the slow path. Nothing is stored beyond Vercel's HTTP cache. */
'use strict';
const FEED = 'https://us-central1-fynx-c7a28.cloudfunctions.net/webMarketFeed';
const AGENT = 'Mozilla/5.0 (compatible; FYNXFinanceWorld/1.0; +https://www.fynxfinanceworld.com/news.html)';
const EDITIONS = new Set(['global', 'us', 'uk', 'canada', 'europe', 'asia', 'india', 'middle-east', 'africa', 'latin-america', 'japan', 'australia']);
const CATEGORIES = new Set(['all', 'forex', 'crypto', 'stocks', 'macro', 'commodities', 'world', 'finance', 'economics', 'technology', 'politics', 'industries', 'energy', 'analysis']);
// Same channels the FYNX iOS app uses for FYNX TV (PublicMediaCatalog).
const CHANNELS = [
  {id: 'cnbc-tv', publisher: 'CNBC', show: 'CNBC Television', channel: 'UCrp_UI8XtuYfpiqluWLD7Lw'},
  {id: 'bloomberg-tv', publisher: 'Bloomberg', show: 'Bloomberg Television', channel: 'UCIALMKvObZNtJ6AmdCLP7Lg'}
];

async function fetchText(url, {timeout, accept, limit}) {
  const res = await fetch(url, {headers: {'User-Agent': AGENT, Accept: accept}, signal: AbortSignal.timeout(timeout), redirect: 'follow'});
  if (!res.ok) throw Object.assign(new Error('Upstream HTTP ' + res.status), {status: res.status});
  const text = await res.text();
  if (text.length > limit) throw new Error('Upstream response too large');
  return text;
}

const ENT = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'"};
const decode = s => String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] !== '#') return Object.hasOwn(ENT, e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
  const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  // Malformed upstream numeric entities must not discard the entire channel.
  return Number.isInteger(cp) && (cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xD7FF) || (cp >= 0xE000 && cp <= 0xFFFD) || (cp >= 0x10000 && cp <= 0x10FFFF)) ? String.fromCodePoint(cp) : '\uFFFD';
}).trim();
const tag = (xml, name) => { const m = xml.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>')); return m ? decode(m[1].replace(/^<!\[CDATA\[|\]\]>$/g, '')) : ''; };
const attr = (xml, name, a) => { const m = xml.match(new RegExp('<' + name + '\\s[^>]*' + a + '="([^"]+)"')); return m ? decode(m[1]) : ''; };

/** YouTube channel Atom feed → [{id, title, url, publishedAt, thumbnail, publisher, show, description}] */
function parseYouTube(xml, ch) {
  const out = [];
  for (const entry of String(xml).split('<entry>').slice(1, 31)) {
    const id = tag(entry, 'yt:videoId'), title = tag(entry, 'title'), publishedAt = tag(entry, 'published');
    if (!/^[\w-]{11}$/.test(id) || !title || !Number.isFinite(Date.parse(publishedAt))) continue;
    // hqdefault is always generated, 16:9 friendly once cropped; the feed's own thumbnail is the same image.
    out.push({id, title: title.slice(0, 300), url: 'https://www.youtube.com/watch?v=' + id, publishedAt: new Date(publishedAt).toISOString(),
      thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', publisher: ch.publisher, show: ch.show, source: ch.id,
      description: tag(entry, 'media:description').slice(0, 400)});
  }
  return out;
}

async function videos() {
  const lists = await Promise.allSettled(CHANNELS.map(async ch => parseYouTube(await fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + ch.channel, {timeout: 8000, accept: 'application/atom+xml,application/xml,text/xml', limit: 3e6}), ch)));
  const items = lists.flatMap(r => r.status === 'fulfilled' ? r.value : []).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 40);
  const sources = CHANNELS.map((ch, i) => ({id: ch.id, publisher: ch.publisher, show: ch.show, status: lists[i].status === 'fulfilled' ? 'fresh' : 'unavailable'}));
  return {kind: 'videos', items, sources, fetchedAt: new Date().toISOString()};
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'OPTIONS') { res.setHeader('Access-Control-Allow-Methods', 'GET'); return res.status(204).end(); }
  if (req.method !== 'GET') return res.status(405).json({error: 'Use GET.'});
  const q = req.query || {};
  try {
    if (q.kind === 'videos') {
      const body = await videos();
      if (!body.items.length) return res.status(502).json({error: 'Video feeds are unavailable right now.'});
      // Fresh for 10 minutes; a stale copy may be served instantly for a day while the CDN refreshes it.
      res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=86400');
      return res.status(200).json(body);
    }
    if (q.kind === 'news') {
      const edition = String(q.edition || 'us'), category = String(q.category || 'all'), official = q.releases === '1';
      if (!EDITIONS.has(edition) || !CATEGORIES.has(category)) return res.status(400).json({error: 'Choose a valid edition and category.'});
      const params = new URLSearchParams(official ? {edition, category: 'all', kind: 'releases'} : {edition, category, section: 'today', limit: '50'});
      const text = await fetchText(FEED + '?' + params, {timeout: 55000, accept: 'application/json', limit: 1.5e6});
      const body = JSON.parse(text);
      if (!body || !Array.isArray(body.items)) return res.status(502).json({error: 'Feed unavailable.'});
      // Never pin an empty answer in the CDN for long: an empty desk is retried within a minute.
      res.setHeader('Cache-Control', body.items.length ? 'public, s-maxage=240, stale-while-revalidate=604800' : 'public, s-maxage=60');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(text);
    }
    return res.status(400).json({error: 'Choose kind=news or kind=videos.'});
  } catch (e) {
    return res.status(502).json({error: 'Feed temporarily unavailable.'});
  }
};
module.exports.parseYouTube = parseYouTube;
