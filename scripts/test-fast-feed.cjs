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
