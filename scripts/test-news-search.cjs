/* fn/search.js: person/company search parsers. Real upstream formats, trimmed to the fields used. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const S = require('../fn/search.js');

test('queries: names in any script are accepted; links, markup and junk are refused', () => {
  assert.equal(S.cleanQuery('  Elon   Musk '), 'Elon Musk');
  assert.equal(S.cleanQuery('Christine Lagarde'), 'Christine Lagarde');
  assert.equal(S.cleanQuery('孫正義'), '孫正義');
  assert.equal(S.cleanQuery("O'Leary"), "O'Leary");
  assert.equal(S.cleanQuery('AT&T'), 'AT&T');
  for (const bad of ['', 'a', 'x'.repeat(81), 'https://evil.test', '<script>', 'a{b}', null, 42]) assert.equal(S.cleanQuery(bad), null, String(bad));
});

const wiki = {query: {pages: [{pageid: 1, index: 1, title: 'Elon Musk', description: 'Businessman (born 1971)',
  extract: 'Elon Reeve Musk (born June 28, 1971) is a businessman known for his leadership of Tesla, SpaceX, X, and xAI. He is the wealthiest person.',
  thumbnail: {source: 'https://upload.wikimedia.org/wikipedia/commons/thumb/x/Elon.jpg/480px-Elon.jpg'}, pageprops: {wikibase_item: 'Q317521'}}]}};

test('Wikipedia profile: title, description, short extract without the birth parenthetical, photo and Wikidata id', () => {
  const p = S.parseWikiSearch(wiki);
  assert.equal(p.title, 'Elon Musk');
  assert.equal(p.description, 'Businessman (born 1971)');
  assert.match(p.extract, /^Elon Reeve Musk is a businessman known for his leadership of Tesla/);
  assert.equal(p.image, 'https://upload.wikimedia.org/wikipedia/commons/thumb/x/Elon.jpg/480px-Elon.jpg');
  assert.equal(p.url, 'https://en.wikipedia.org/wiki/Elon_Musk');
  assert.equal(p.wikidata, 'Q317521');
});

test('Wikipedia profile: disambiguation pages, no result and unrelated titles are not shown', () => {
  assert.equal(S.parseWikiSearch({query: {pages: [{title: 'Mercury', pageprops: {disambiguation: ''}}]}}), null);
  assert.equal(S.parseWikiSearch({}), null);
  assert.ok(S.profileMatches(S.parseWikiSearch(wiki), 'elon musk'));
  assert.ok(S.profileMatches(S.parseWikiSearch(wiki), 'Musk'));
  assert.equal(S.profileMatches(S.parseWikiSearch(wiki), 'Jeff Bezos'), false);
});

const claim = (id, extra = {}) => ({rank: 'normal', mainsnak: {datavalue: {value: {id}}}, ...extra});
test('Wikidata: a person, the companies they own or work for now (past jobs left out)', () => {
  const e = S.parseEntity({entities: {Q317521: {claims: {
    P31: [claim('Q5')],
    P1830: [claim('Q478214'), claim('Q193701')],
    P108: [claim('Q478214'), claim('Q483959', {qualifiers: {P582: [{}]}}), claim('Q116758847')]
  }}}}, 'Q317521');
  assert.equal(e.kind, 'person');
  assert.deepEqual(e.companies, ['Q478214', 'Q193701', 'Q116758847']);
});

test('Wikidata: company names and tickers; dissolved organisations and non-businesses are dropped', () => {
  const list = S.parseCompanies({entities: {
    Q478214: {labels: {en: {value: 'Tesla, Inc.'}}, claims: {P31: [claim('Q891723')], P414: [{rank: 'normal', mainsnak: {datavalue: {value: {id: 'Q82059'}}}, qualifiers: {P249: [{datavalue: {value: 'TSLA'}}]}}]}},
    Q193701: {labels: {en: {value: 'SpaceX'}}, claims: {P31: [claim('Q5621421')], P856: [{mainsnak: {datavalue: {value: 'https://www.spacex.com'}}}]}},
    Q116758847: {labels: {en: {value: 'xAI'}}, claims: {P31: [claim('Q4830453')]}},
    Q1: {labels: {en: {value: 'Old Co'}}, claims: {P31: [claim('Q4830453')], P576: [{}]}},
    Q2: {labels: {en: {value: 'A mansion'}}, claims: {P31: [claim('Q3947')]}}
  }}, ['Q478214', 'Q193701', 'Q116758847', 'Q1', 'Q2']);
  assert.deepEqual(list.map(c => [c.name, c.ticker, c.exchange]), [['Tesla, Inc.', 'TSLA', 'NASDAQ'], ['SpaceX', null, null], ['xAI', null, null]]);
  assert.equal(list[1].website, 'https://www.spacex.com/');
});

test('Google News: titles lose the publisher suffix; old, future, duplicate and unsafe items are skipped', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const item = (title, src, date, link = 'https://news.google.com/rss/articles/abc') => `<item><title>${title}</title><link>${link}</link><pubDate>${date}</pubDate><source url="https://www.reuters.com">${src}</source></item>`;
  const xml = '<rss><channel>' + [
    item('Musk&#39;s xAI raises new funding - Reuters', 'Reuters', 'Wed, 10 Dec 2026 09:00:00 GMT'),
    item('Tesla shares climb after Musk comments - CNBC', 'CNBC', 'Wed, 10 Dec 2026 11:00:00 GMT'),
    item('Tesla shares climb after Musk comments - CNBC', 'CNBC', 'Wed, 10 Dec 2026 10:00:00 GMT'),
    item('Old story - AP', 'AP', 'Mon, 01 Dec 2025 10:00:00 GMT'),
    item('From the future - AP', 'AP', 'Fri, 12 Dec 2026 10:00:00 GMT'),
    item('Bad link - AP', 'AP', 'Wed, 10 Dec 2026 10:00:00 GMT', 'javascript:alert(1)')
  ].join('') + '</channel></rss>';
  const n = S.parseNews(xml, now);
  assert.deepEqual(n.map(x => [x.title, x.source]), [['Tesla shares climb after Musk comments', 'CNBC'], ["Musk's xAI raises new funding", 'Reuters']]);
  assert.equal(n[1].sourceUrl, 'https://www.reuters.com/');
});

test('YouTube search: videos with channel, age and length; Shorts, upcoming premieres and duplicates are skipped', () => {
  const v = (id, title, extra = {}) => ({videoRenderer: {videoId: id, title: {runs: [{text: title}]}, ownerText: {runs: [{text: 'CNBC Television'}]}, publishedTimeText: {simpleText: '2 days ago'}, lengthText: {simpleText: '12:04'}, shortViewCountText: {simpleText: '1.2M views'}, ...extra}});
  const data = {contents: {twoColumnSearchResultsRenderer: {primaryContents: {sectionListRenderer: {contents: [{itemSectionRenderer: {contents: [
    v('AbCdEfGhIj0', 'Elon Musk on AI'),
    v('AbCdEfGhIj0', 'Duplicate'),
    v('AbCdEfGhIj1', 'Musk #shorts'),
    v('AbCdEfGhIj2', 'Premiere', {lengthText: undefined}),
    v('AbCdEfGhIj3', 'Live now', {lengthText: undefined, badges: [{metadataBadgeRenderer: {style: 'BADGE_STYLE_TYPE_LIVE_NOW'}}]}),
    {reelShelfRenderer: {items: [v('AbCdEfGhIj4', 'Short in shelf')]}},
    v('bad', 'Bad id')
  ]}}]}}}}};
  const html = '<html><script>var ytInitialData = ' + JSON.stringify(data) + ';</script></html>';
  const out = S.parseYouTubeSearch(html);
  assert.deepEqual(out.map(x => [x.id, x.title, x.live]), [['AbCdEfGhIj0', 'Elon Musk on AI', false], ['AbCdEfGhIj3', 'Live now', true]]);
  assert.deepEqual({channel: out[0].channel, published: out[0].published, duration: out[0].duration, views: out[0].views, url: out[0].url, thumbnail: out[0].thumbnail},
    {channel: 'CNBC Television', published: '2 days ago', duration: '12:04', views: '1.2M views', url: 'https://www.youtube.com/watch?v=AbCdEfGhIj0', thumbnail: 'https://i.ytimg.com/vi/AbCdEfGhIj0/hqdefault.jpg'});
  assert.throws(() => S.parseYouTubeSearch('<html>consent page</html>'));
});

test('endpoint refuses a bad query without calling any source', async () => {
  let code, body; const res = {setHeader() {}, status(c) { code = c; return this; }, json(b) { body = b; return this; }, end() { return this; }};
  await S({method: 'GET', query: {q: 'https://x.test'}}, res);
  assert.equal(code, 400); assert.match(body.error, /2 to 80/);
});


async function exerciseNewsSearch(source, evaluate, check) {
  const elements = new Map(), handlers = {}, requests = [], saved = new Map();
  const classList = () => { const set = new Set(); return {add: x => set.add(x), remove: x => set.delete(x), contains: x => set.has(x)}; };
  const document = {title: 'FYNX News Search', activeElement: null, documentElement: {classList: classList()}, addEventListener() {}};
  const element = () => ({
    hidden: true, value: '', textContent: '', innerHTML: '', classList: classList(), attrs: {}, handlers: {},
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(k, fn) { this.handlers[k] = fn; },
    focus() { document.activeElement = this; },
    querySelector() { return this.child || (this.child = element()); }
  });
  const root = element();
  root.querySelector = k => { if (!elements.has(k)) elements.set(k, element()); return elements.get(k); };
  document.querySelector = () => root;
  const el = k => root.querySelector('[data-ns-' + k + ']');
  el('intro').hidden = false;
  let companyMarkup = '';
  Object.defineProperty(el('companies'), 'innerHTML', {
    get() { return companyMarkup; },
    set(v) { companyMarkup = v; this.children = v ? [element()] : []; }
  });
  const location = {hostname: 'localhost', origin: 'https://localhost', href: 'https://localhost/news/search', search: ''};
  function navigate(q) {
    location.search = q === null ? '' : '?q=' + encodeURIComponent(q);
    location.href = location.origin + '/news/search' + location.search;
  }
  const history = {pushState(state) { navigate(state.q); }};
  const localStorage = {getItem: k => saved.get(k), setItem: (k, v) => saved.set(k, v)};
  let rememberedFeeds = 0;
  const window = {FYNXNewsReaderData: {href() {}, remember() { rememberedFeeds++; }}};
  const fetch = url => new Promise(resolve => requests.push({url, resolve: body => resolve({ok: true, json: async () => body})}));
  // URL parsing is injected from the native Node environment when this fixture runs in CI.
  const globals = {document, location, history, localStorage, window, fetch,
    AbortSignal: {timeout: () => ({})}, addEventListener: (name, fn) => { handlers[name] = fn; }, scrollTo() {}};
  evaluate(source, globals);
  const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
  const submit = q => { el('input').value = q; el('form').handlers.submit({preventDefault() {}}); };
  const back = q => { navigate(q); handlers.popstate(); };
  const respond = (start, profile = null) => {
    requests[start].resolve({profile, news: {status: 'ok', items: []}, videos: {status: 'ok', items: []}});
    requests[start + 1].resolve({items: []});
  };
  const home = prefix => {
    check(prefix + ': results hidden', el('results').hidden);
    check(prefix + ': intro shown', !el('intro').hidden);
    check(prefix + ': input cleared', el('input').value === '');
    check(prefix + ': title restored', document.title === 'FYNX News Search');
    check(prefix + ': not busy', el('results').attrs['aria-busy'] === 'false');
    check(prefix + ': status cleared', el('status').textContent === '');
    check(prefix + ': results class removed', !root.classList.contains('ns-has-results'));
    check(prefix + ': player closed', el('player').hidden && !el('player').innerHTML && !document.documentElement.classList.contains('ns-playing'));
    check(prefix + ': old result markup cleared', !el('news').innerHTML && !el('videos').innerHTML && !el('companies').innerHTML && !el('profile').innerHTML);
    check(prefix + ': focus returned to search', document.activeElement === el('input'));
  };
  submit('Tesla'); check('search started', requests.length === 2 && el('results').attrs['aria-busy'] === 'true');
  back(null); home('Back while loading');
  const initialCache = rememberedFeeds;
  respond(0); await flush();
  home('late search response'); check('late search did not write feed cache', rememberedFeeds === initialCache);
  const start = requests.length;
  back('Jensen Huang');
  check('Forward starts correct query', requests.length === start + 2 && el('input').value === 'Jensen Huang');
  respond(start, {kind: 'person', title: 'Jensen Huang', url: 'https://example.test', companies: [{name: 'Nvidia'}]}); await flush();
  check('Forward results render', !el('results').hidden && el('status').textContent === 'Results for Jensen Huang');
  check('company fetch started', requests.length === start + 3);
  const video = {dataset: {video: 'AbCdEfGhIj0', title: 'Interview'}};
  root.handlers.click({target: {closest: sel => sel === '[data-video]' ? video : null}});
  check('player opened', !el('player').hidden && document.documentElement.classList.contains('ns-playing'));
  const companyBox = el('companies').children[0].querySelector('.ns-co-list');
  const cache = rememberedFeeds;
  back(' '); home('Back to whitespace query');
  requests[start + 2].resolve({items: []}); await flush();
  home('late company response');
  check('late company did not write detached markup', companyBox.innerHTML === '');
  check('late company did not write feed cache', rememberedFeeds === cache);
  check('recent searches preserved', [...saved.values()].some(v => v.includes('Tesla') && v.includes('Jensen Huang')));
  const final = requests.length;
  back('Apple'); respond(final); await flush();
  check('new search after reset works', el('status').textContent === 'Results for Apple' && !el('results').hidden);
  back('x'); home('Back to one-character query');
  const mediaStart = requests.length;
  submit('Media test');
  requests[mediaStart].resolve({profile: null, news: {status: 'ok', items: [
    {title: 'Wide report with no URL'},
    {title: 'Wide report with blank URL', url: '   '},
    {title: 'Wide report with valid URL', url: 'https://publisher.test/wide'}
  ]}, videos: {status: 'ok', items: []}});
  requests[mediaStart + 1].resolve({items: [
    {title: 'Newest valid report without image', link: 'https://publisher.test/valid', pubDate: '2026-12-11T12:00:00Z'},
    {title: 'Feed missing destination'},
    {title: 'Feed null destination', link: null, sourceUrl: null},
    {title: 'Feed blank destination', link: '   ', sourceUrl: ''},
    {title: 'Feed fallback report', link: '   ', sourceUrl: 'https://publisher.test/fallback'},
    {title: 'Feed internal reader', articleId: 'abc', readerUrl: '/news/article?id=abc'},
    {title: 'Feed invalid scheme', link: 'javascript:alert(1)'},
    {title: 'Feed real image', link: 'https://publisher.test/photo', imageUrl: 'https://publisher.test/photo.jpg'}
  ]});
  await flush();
  const markup = el('news').innerHTML;
  for (const title of ['Wide report with no URL', 'Wide report with blank URL', 'Feed missing destination', 'Feed null destination', 'Feed blank destination', 'Feed invalid scheme']) check('omit ' + title, !markup.includes(title));
  check('valid external link retained', markup.includes('href="https://publisher.test/valid"'));
  check('no synthetic lead image', !markup.includes('ns-story-img'));
  check('valid secondary URL retained', markup.includes('href="https://publisher.test/fallback"'));
  check('valid internal reader retained', markup.includes('href="/news/article?id=abc"'));
  check('valid wide report retained', markup.includes('href="https://publisher.test/wide"'));
  check('valid image report retained', markup.includes('href="https://publisher.test/photo"'));
  const imageStart = requests.length;
  submit('Image test');
  requests[imageStart].resolve({profile: null, news: {status: 'ok', items: []}, videos: {status: 'ok', items: []}});
  requests[imageStart + 1].resolve({items: [{title: 'Image report', link: 'https://publisher.test/photo', imageUrl: 'https://publisher.test/photo.jpg'}]});
  await flush();
  check('valid lead image retained', el('news').innerHTML.includes('src="https://publisher.test/photo.jpg"'));

}

test('public news search resets Back/Forward state and ignores late search/company responses', async () => {
  const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/news-search.js'), 'utf8');
  const failures = [];
  await exerciseNewsSearch(source, (code, globals) => vm.runInNewContext(code, {...globals, URL, URLSearchParams}),
    (name, ok) => { if (!ok) failures.push(name); });
  assert.deepEqual(failures, []);
});

// The release rewriter must not restore a cache identity predating the URL fix.
test('public news search release keeps the corrected script cache identity', () => {
  const fs = require('node:fs'), path = require('node:path');
  const {ASSET_VERSIONS, ASSETS, rewriteReferences} = require('./build-release-assets.cjs');
  const asset = 'assets/js/news-search.js';
  const version = '20261212-international-1';
  const page = fs.readFileSync(path.join(__dirname, '../news/search.html'), 'utf8');
  const targets = new Set([asset]);
  assert.ok(ASSETS.includes(asset));
  assert.equal(ASSET_VERSIONS[asset], version);
  assert.equal([...page.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]).filter(url => url.split('?')[0] === '/' + asset).join(','), '/' + asset + '?v=' + version);
  assert.equal(rewriteReferences(page, 'news/search.html', targets), page);
  const stale = '<script src="/' + asset + '?v=20261210-search-1"></script>';
  const fresh = '<script src="/' + asset + '?v=' + version + '"></script>';
  assert.equal(rewriteReferences(stale, 'news/search.html', targets), fresh);
  assert.equal(rewriteReferences(fresh, 'news/search.html', targets), fresh);
});
