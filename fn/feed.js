/* FYNX fast feed (Vercel serverless, served through Vercel's CDN).
 *   ?kind=news&edition=us&category=all   the FYNX market feed (same JSON as the webMarketFeed Cloud Function)
 *   ?kind=videos                         latest videos from financial broadcasters' YouTube channels (no Shorts)
 *   ?kind=library                      Video page library: more videos per channel, plus documentary and reporting channels
 *   ?kind=live                           broadcasters streaming live on YouTube right now, plus their latest full broadcasts
 *   ?kind=podcasts                       latest episodes of leading markets podcasts (Apple Podcasts directory data)
 *
 * Why: the Cloud Function selects story photos before it answers, which can take many seconds. Here the CDN keeps
 * the last good answer and serves it at once (stale-while-revalidate) while it refreshes in the background, so a
 * first-time visitor never waits on the slow path. Nothing is stored beyond Vercel's HTTP cache. */
'use strict';
const FEED = 'https://us-central1-fynx-c7a28.cloudfunctions.net/webMarketFeed';
const AGENT = 'Mozilla/5.0 (compatible; FYNXFinanceWorld/1.0; +https://www.fynxfinanceworld.com/news.html)';
const EDITIONS = new Set(['global', 'us', 'uk', 'canada', 'europe', 'asia', 'india', 'middle-east', 'africa', 'latin-america', 'japan', 'australia']);
const CATEGORIES = new Set(['all', 'forex', 'crypto', 'stocks', 'macro', 'commodities', 'world', 'finance', 'economics', 'technology', 'politics', 'industries', 'energy', 'analysis']);
// Financial broadcasters on YouTube. CNBC Television and Bloomberg Television match the FYNX iOS app (PublicMediaCatalog).
const CHANNELS = [
  {id: 'cnbc-tv', publisher: 'CNBC', show: 'CNBC Television', channel: 'UCrp_UI8XtuYfpiqluWLD7Lw', live: true},
  {id: 'bloomberg-tv', publisher: 'Bloomberg', show: 'Bloomberg Television', channel: 'UCIALMKvObZNtJ6AmdCLP7Lg', live: true},
  {id: 'yahoo-finance', publisher: 'Yahoo Finance', show: 'Yahoo Finance', channel: 'UCEAZeUIeJs0IjQiqTCdVSIg', live: true},
  {id: 'cnbc-international', publisher: 'CNBC', show: 'CNBC International', channel: 'UCo7a6riBFJ3tkeHjvkXPn1g', live: true},
  {id: 'schwab-network', publisher: 'Schwab Network', show: 'Schwab Network', channel: 'UCqoSrYgusd8ZddtMoWhjHYA', live: true}
];
// 24-hour world news channels that stream live on YouTube; shown only under Live coverage.
const WORLD_LIVE = [
  {id: 'dw-news', publisher: 'DW News', show: 'DW News', channel: 'UCknLrEdhRCp1aegoMqRaCZg', live: true, world: true},
  {id: 'sky-news', publisher: 'Sky News', show: 'Sky News', channel: 'UCoMdktPbSTixAyNGwb-UYkQ', live: true, world: true}
];
// Markets podcasts, found in the Apple Podcasts directory by title and publisher (so a renamed ID never shows the wrong show).
const PODCASTS = [
  {term: 'Odd Lots', artist: 'bloomberg', publisher: 'Bloomberg'},
  {term: 'The Journal', artist: 'wall street journal', publisher: 'The Wall Street Journal'},
  {term: 'Squawk Pod', artist: 'cnbc', publisher: 'CNBC'},
  {term: 'Unhedged', artist: 'financial times', publisher: 'Financial Times'},
  {term: 'Planet Money', artist: 'npr', publisher: 'NPR'},
  {term: 'Marketplace', artist: 'marketplace', publisher: 'Marketplace'},
  {term: 'Bloomberg Surveillance', artist: 'bloomberg', publisher: 'Bloomberg'},
  {term: 'Motley Fool Money', artist: 'motley fool', publisher: 'The Motley Fool'},
  // Extra shows so the Podcasts tab always fills a full 3 x 3 grid even if one lookup misses.
  {term: 'The Indicator from Planet Money', artist: 'npr', publisher: 'NPR'},
  {term: "What's News", artist: 'wall street journal', publisher: 'The Wall Street Journal'},
  {term: 'Money Stuff', artist: 'bloomberg', publisher: 'Bloomberg'},
  {term: 'Mad Money', artist: 'cnbc', publisher: 'CNBC'}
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
    // Vertical Shorts look broken in a 16:9 player and card; keep full videos only.
    if (/youtube\.com\/shorts\//.test(attr(entry, 'link', 'href')) || /#shorts\b/i.test(title)) continue;
    // hqdefault is always generated, 16:9 friendly once cropped; the feed's own thumbnail is the same image.
    out.push({id, title: title.slice(0, 300), url: 'https://www.youtube.com/watch?v=' + id, publishedAt: new Date(publishedAt).toISOString(),
      thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg', publisher: ch.publisher, show: ch.show, source: ch.id,
      description: tag(entry, 'media:description').slice(0, 400)});
  }
  return out;
}

async function channelVideos(list) {
  const lists = await Promise.allSettled(list.map(async ch => parseYouTube(await fetchText('https://www.youtube.com/feeds/videos.xml?channel_id=' + ch.channel, {timeout: 8000, accept: 'application/atom+xml,application/xml,text/xml', limit: 3e6}), ch)));
  return {lists, sources: list.map((ch, i) => ({id: ch.id, publisher: ch.publisher, show: ch.show, status: lists[i].status === 'fulfilled' ? 'fresh' : 'unavailable'}))};
}

// Upstream feeds can contain the same video more than once; retain the first ranked record.
function uniqueVideos(items, excluded = []) {
  const seen = new Set(excluded);
  return items.filter(v => {
    if (seen.has(v.id)) return false;
    seen.add(v.id);
    return true;
  });
}

async function videos() {
  const {lists, sources} = await channelVideos(CHANNELS);
  // At most 10 per channel so one busy channel cannot crowd out the others.
  const items = uniqueVideos(lists.flatMap(r => r.status === 'fulfilled' ? uniqueVideos(r.value).slice(0, 10) : []).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))).slice(0, 48);
  return {kind: 'videos', items, sources, fetchedAt: new Date().toISOString()};
}

// Extra publishers for the FYNX Video page library (documentaries, explainers and reporting). Not used by the Newsroom tabs.
const LIBRARY_EXTRA = [
  {id: 'bloomberg-originals', publisher: 'Bloomberg', show: 'Bloomberg Originals', channel: 'UCUMZ7gohGI9HcU9VNsr2FJQ'},
  {id: 'wsj', publisher: 'The Wall Street Journal', show: 'The Wall Street Journal', channel: 'UCK7tptUDHh-RYDsdxO1-5QQ'},
  {id: 'financial-times', publisher: 'Financial Times', show: 'Financial Times', channel: 'UCoUxsWakJucWg46KW5RsvPw'},
  {id: 'reuters', publisher: 'Reuters', show: 'Reuters', channel: 'UChqUTb7kYRX8-EiaN3XFrSQ'},
  {id: 'the-economist', publisher: 'The Economist', show: 'The Economist', channel: 'UC0p5jTq6Xx_DosDFxVXnWaQ'}
];

/** Video page library: up to 15 recent full videos per channel (markets broadcasters plus LIBRARY_EXTRA), newest first. */
async function library() {
  const list = [...CHANNELS, ...LIBRARY_EXTRA];
  const {lists, sources} = await channelVideos(list);
  const items = uniqueVideos(lists.flatMap(r => r.status === 'fulfilled' ? uniqueVideos(r.value).slice(0, 15) : []).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))).slice(0, 150);
  return {kind: 'library', items, sources, fetchedAt: new Date().toISOString()};
}

/** A channel's /live page → the stream that is on air now, or null (offline or only scheduled). */
function parseLivePage(html, ch) {
  const text = String(html || '');
  if (!/"isLiveNow"\s*:\s*true/.test(text)) return null;
  const id = (text.match(/<link rel="canonical" href="https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})"/) || text.match(/"videoDetails"\s*:\s*\{\s*"videoId"\s*:\s*"([\w-]{11})"/) || [])[1];
  if (!id) return null;
  const title = decode((text.match(/<meta name="title" content="([^"]*)"/) || text.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || ch.show + ' live');
  const started = (text.match(/"startTimestamp"\s*:\s*"([^"]+)"/) || [])[1];
  return {id, title: title.slice(0, 300), url: 'https://www.youtube.com/watch?v=' + id, live: true,
    publishedAt: Number.isFinite(Date.parse(started)) ? new Date(started).toISOString() : new Date().toISOString(),
    thumbnail: 'https://i.ytimg.com/vi/' + id + '/hqdefault_live.jpg', publisher: ch.publisher, show: ch.show, source: ch.id, world: !!ch.world};
}

async function live() {
  const all = [...CHANNELS.filter(ch => ch.live), ...WORLD_LIVE];
  const recent = channelVideos(CHANNELS);
  const checks = await Promise.allSettled(all.map(async ch => parseLivePage(await fetchText('https://www.youtube.com/channel/' + ch.channel + '/live', {timeout: 8000, accept: 'text/html', limit: 4e6}), ch)));
  let now = checks.map(r => r.status === 'fulfilled' ? r.value : null).filter(Boolean);
  // Markets channels first, then world news.
  now.sort((a, b) => (a.world - b.world) || all.findIndex(c => c.id === a.source) - all.findIndex(c => c.id === b.source));
  now = uniqueVideos(now);
  // Recent full broadcasts (long programmes) from the same channels, for when few streams are on air.
  const {lists} = await recent;
  const onAir = now.map(v => v.id);
  const broadcasts = uniqueVideos(lists.flatMap(r => r.status === 'fulfilled' ? uniqueVideos(r.value.filter(v => /full (episode|show)|live|\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/i.test(v.title)), onAir).slice(0, 3) : [])
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)), onAir).slice(0, 9);
  // Never leave the tab empty: top up with the newest videos from the same broadcasters.
  if (broadcasts.length < 9) {
    const have = [...onAir, ...broadcasts.map(v => v.id)];
    broadcasts.push(...uniqueVideos(lists.flatMap(r => r.status === 'fulfilled' ? uniqueVideos(r.value, have).slice(0, 4) : []).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)), have).slice(0, 9 - broadcasts.length));
  }
  return {kind: 'live', items: now, broadcasts, sources: all.map((ch, i) => ({id: ch.id, publisher: ch.publisher, show: ch.show, status: checks[i].status === 'fulfilled' ? (checks[i].value ? 'live' : 'offline') : 'unavailable'})), fetchedAt: new Date().toISOString()};
}

const https = u => /^https:\/\//.test(String(u || '')) ? String(u) : '';
/** Apple Podcasts lookup (podcast + episodes) → {show, episodes[]} */
function parsePodcast(data, p) {
  const rows = Array.isArray(data?.results) ? data.results : [];
  const show = rows.find(r => r.kind === 'podcast' || r.wrapperType === 'track');
  if (!show) return null;
  const episodes = rows.filter(r => r.kind === 'podcast-episode' || r.wrapperType === 'podcastEpisode').map(r => ({
    id: String(r.trackId || ''), title: String(r.trackName || '').slice(0, 300), publishedAt: Number.isFinite(Date.parse(r.releaseDate)) ? new Date(r.releaseDate).toISOString() : '',
    audio: https(r.episodeUrl), url: https(r.trackViewUrl), duration: Number(r.trackTimeMillis) > 0 ? Math.round(r.trackTimeMillis / 1000) : null,
    description: String(r.description || r.shortDescription || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 400)
  })).filter(e => e.title && e.publishedAt && e.audio).sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 3);
  const art = https(show.artworkUrl600 || show.artworkUrl100);
  if (!art || !episodes.length) return null;
  return {id: 'apple-' + show.collectionId, show: String(show.collectionName || p.term), publisher: p.publisher, artwork: art.replace(/\/\d+x\d+bb\./, '/600x600bb.'), url: https(show.collectionViewUrl), episodes};
}

async function podcasts() {
  const found = await Promise.allSettled(PODCASTS.map(async p => {
    const search = JSON.parse(await fetchText('https://itunes.apple.com/search?' + new URLSearchParams({media: 'podcast', entity: 'podcast', term: p.term, limit: '8', country: 'US'}), {timeout: 8000, accept: 'application/json', limit: 1e6}));
    const norm = v => String(v || '').toLowerCase().replace(/[\u2018\u2019`]/g, "'");
    const rows = (search.results || []).filter(r => norm(r.artistName).includes(p.artist));
    // Prefer an exact title prefix; fall back to a title that contains the show name (publishers rename shows).
    const match = rows.find(r => norm(r.collectionName).startsWith(norm(p.term))) || rows.find(r => norm(r.collectionName).includes(norm(p.term)));
    if (!match) return null;
    const data = JSON.parse(await fetchText('https://itunes.apple.com/lookup?' + new URLSearchParams({id: String(match.collectionId), entity: 'podcastEpisode', limit: '6', country: 'US'}), {timeout: 8000, accept: 'application/json', limit: 2e6}));
    return parsePodcast(data, p);
  }));
  const items = found.map(r => r.status === 'fulfilled' ? r.value : null).filter(Boolean)
    .sort((a, b) => b.episodes[0].publishedAt.localeCompare(a.episodes[0].publishedAt));
  return {kind: 'podcasts', items, fetchedAt: new Date().toISOString()};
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
    if (q.kind === 'library') {
      const body = await library();
      if (!body.items.length) return res.status(502).json({error: 'The video library is unavailable right now.'});
      res.setHeader('Cache-Control', 'public, s-maxage=900, stale-while-revalidate=86400');
      return res.status(200).json(body);
    }
    if (q.kind === 'live') {
      const body = await live();
      if (!body.items.length && !body.broadcasts.length) return res.status(502).json({error: 'Live coverage is unavailable right now.'});
      // On-air status changes often: fresh for 2 minutes, a stale copy for up to an hour while the CDN refreshes.
      res.setHeader('Cache-Control', 'public, s-maxage=120, stale-while-revalidate=3600');
      return res.status(200).json(body);
    }
    if (q.kind === 'podcasts') {
      const body = await podcasts();
      if (!body.items.length) return res.status(502).json({error: 'Podcasts are unavailable right now.'});
      res.setHeader('Cache-Control', 'public, s-maxage=1800, stale-while-revalidate=604800');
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
    return res.status(400).json({error: 'Choose kind=news, videos, live or podcasts.'});
  } catch (e) {
    return res.status(502).json({error: 'Feed temporarily unavailable.'});
  }
};
module.exports.parseYouTube = parseYouTube;
module.exports.CHANNELS = CHANNELS;
module.exports.parseLivePage = parseLivePage;
module.exports.parsePodcast = parsePodcast;
