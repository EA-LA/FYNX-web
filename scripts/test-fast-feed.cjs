/* fn/feed.js: YouTube channel feeds become FYNX TV video records; bad entries are skipped. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const {parseYouTube} = require('../fn/feed.js');
const ch = {id: 'cnbc-tv', publisher: 'CNBC', show: 'CNBC Television'};
const entry = (id, title, published) => `<entry><yt:videoId>${id}</yt:videoId><title>${title}</title><published>${published}</published><media:group><media:description>About &amp; more</media:description></media:group></entry>`;
test('parses videos with thumbnail, link and decoded text', () => {
  const xml = '<feed>' + entry('AbCdEfGhIj0', 'Stocks &amp; bonds rally', '2026-12-03T20:00:00+00:00') + entry('bad', 'Skip me', '2026-12-03T20:00:00Z') + entry('AbCdEfGhIj1', '', '2026-12-03T20:00:00Z') + entry('AbCdEfGhIj2', 'No date', 'x') + '</feed>';
  const v = parseYouTube(xml, ch);
  assert.equal(v.length, 1);
  assert.deepEqual({...v[0], description: undefined}, {id: 'AbCdEfGhIj0', title: 'Stocks & bonds rally', url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', publishedAt: '2026-12-03T20:00:00.000Z',
    thumbnail: 'https://i.ytimg.com/vi/AbCdEfGhIj0/hqdefault.jpg', publisher: 'CNBC', show: 'CNBC Television', source: 'cnbc-tv', description: undefined});
  assert.equal(v[0].description, 'About & more');
});
test('caps a feed at 30 entries', () => {
  const xml = '<feed>' + Array.from({length: 40}, (_, i) => entry('AbCdEfGhI' + String(i).padStart(2, '0'), 'T' + i, '2026-12-03T20:00:00Z')).join('') + '</feed>';
  assert.equal(parseYouTube(xml, ch).length, 30);
});

test('invalid numeric XML entities do not discard a channel or later videos', () => {
  const xml = '<feed>' + entry('AbCdEfGhIj0', 'Bad &#x110000; &#999999999999999999999999; &#xD800; &#0;', '2026-12-03T20:00:00Z') + entry('AbCdEfGhIj1', 'Market &#x1F4C8; &#65; &constructor; &unknown;', '2026-12-03T20:00:00Z') + '</feed>';
  const videos = parseYouTube(xml, ch);
  assert.equal(videos.length, 2);
  assert.equal(videos[0].title, 'Bad \uFFFD \uFFFD \uFFFD \uFFFD');
  assert.equal(videos[1].title, 'Market 📈 A &constructor; &unknown;');
});

test('live page: only a stream that is on air now is returned, with its live thumbnail', () => {
  const {parseLivePage} = require('../fn/feed.js');
  const ch = {id: 'bloomberg-tv', publisher: 'Bloomberg', show: 'Bloomberg Television'};
  const page = '<link rel="canonical" href="https://www.youtube.com/watch?v=dp8PhLsUcFE"><meta name="title" content="Bloomberg Business News Live &amp; Markets">"liveBroadcastDetails":{"isLiveNow":true,"startTimestamp":"2026-12-03T13:00:00+00:00"}';
  const v = parseLivePage(page, ch);
  assert.equal(v.id, 'dp8PhLsUcFE');
  assert.equal(v.title, 'Bloomberg Business News Live & Markets');
  assert.equal(v.live, true);
  assert.equal(v.thumbnail, 'https://i.ytimg.com/vi/dp8PhLsUcFE/hqdefault_live.jpg');
  assert.equal(parseLivePage(page.replace('"isLiveNow":true', '"isLiveNow":false,"isUpcoming":true'), ch), null, 'scheduled streams are not live');
  assert.equal(parseLivePage('<html>consent</html>', ch), null);
});

test('YouTube Shorts are left out of the video feed', () => {
  const {parseYouTube} = require('../fn/feed.js');
  const entry = (id, link) => `<entry><yt:videoId>${id}</yt:videoId><title>T ${id}</title><link rel="alternate" href="${link}"/><published>2026-12-03T10:00:00+00:00</published></entry>`;
  const xml = '<feed>' + entry('aaaaaaaaaaa', 'https://www.youtube.com/watch?v=aaaaaaaaaaa') + entry('bbbbbbbbbbb', 'https://www.youtube.com/shorts/bbbbbbbbbbb') + '</feed>';
  assert.deepEqual(parseYouTube(xml, {id: 'x', publisher: 'X', show: 'X'}).map(v => v.id), ['aaaaaaaaaaa']);
});

test('podcasts: newest playable episodes with large artwork; shows without audio are dropped', () => {
  const {parsePodcast} = require('../fn/feed.js');
  const p = {term: 'Odd Lots', publisher: 'Bloomberg'};
  const show = {wrapperType: 'track', kind: 'podcast', collectionId: 1056200096, collectionName: 'Odd Lots', artworkUrl600: 'https://is1-ssl.mzstatic.com/image/thumb/a/100x100bb.jpg', collectionViewUrl: 'https://podcasts.apple.com/us/podcast/odd-lots/id1056200096'};
  const ep = (n, day, audio) => ({wrapperType: 'podcastEpisode', kind: 'podcast-episode', trackId: n, trackName: 'Episode ' + n, releaseDate: `2026-12-0${day}T10:00:00Z`, episodeUrl: audio, trackTimeMillis: 2400000, description: '<p>About <b>rates</b></p>'});
  const out = parsePodcast({results: [show, ep(1, 1, 'https://a/1.mp3'), ep(2, 3, 'https://a/2.mp3'), ep(3, 2, 'http://insecure/3.mp3')]}, p);
  assert.equal(out.artwork, 'https://is1-ssl.mzstatic.com/image/thumb/a/600x600bb.jpg');
  assert.deepEqual(out.episodes.map(e => e.title), ['Episode 2', 'Episode 1']);
  assert.equal(out.episodes[0].duration, 2400);
  assert.equal(out.episodes[0].description, 'About rates');
  assert.equal(parsePodcast({results: [show]}, p), null);
  assert.equal(parsePodcast({}, p), null);
});

// Mock upstream feeds; no external requests or live publisher credentials needed.
test('video and live endpoints deduplicate upstream videos and keep on-air items out of broadcasts', async () => {
  const handler = require('../fn/feed.js');
  const priorFetch = global.fetch;
  const timestamp = '2026-12-03T20:00:00Z';
  const xml = '<feed>' + entry('AbCdEfGhIj0', 'Full show', timestamp) + entry('AbCdEfGhIj0', 'Full show duplicate', timestamp) + entry('AbCdEfGhIj1', 'Market update', timestamp) + entry('AbCdEfGhIj2', 'Another update', timestamp) + '</feed>';
  global.fetch = async url => ({ok: true, text: async () => String(url).includes('/live') ? '<link rel="canonical" href="https://www.youtube.com/watch?v=AbCdEfGhIj0">"isLiveNow":true' : xml});
  const request = async kind => {
    const response = {setHeader() {}, status(code) { this.code = code; return this; }, json(body) { this.body = body; return this; }};
    await handler({method: 'GET', query: {kind}}, response);
    assert.equal(response.code, 200);
    return response.body;
  };
  try {
    const videos = await request('videos');
    assert.deepEqual(videos.items.map(v => v.id), ['AbCdEfGhIj0', 'AbCdEfGhIj1', 'AbCdEfGhIj2']);
    const live = await request('live');
    assert.deepEqual(live.items.map(v => v.id), ['AbCdEfGhIj0']);
    assert.deepEqual(live.broadcasts.map(v => v.id), ['AbCdEfGhIj1', 'AbCdEfGhIj2']);
  } finally { global.fetch = priorFetch; }
});
