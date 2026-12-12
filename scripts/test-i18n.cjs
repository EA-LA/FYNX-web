/* FYNX multilingual SEO: segmenting, validation, page localisation, build output and the translation pipeline. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-i18n-'));
process.env.I18N_SEGMENTS_DIR = path.join(tmp, 'segments');
process.env.I18N_STATUS_FILE = path.join(tmp, 'status.json');
const C = require('./i18n/core.cjs');

const PAGE = `<!doctype html><html lang="en"><head><title>Latest financial news | FYNX</title>
<meta name="description" content="Markets, economy and world headlines.">
<link rel="canonical" href="https://www.fynxfinanceworld.com/news">
<meta property="og:url" content="https://www.fynxfinanceworld.com/news"><meta property="og:locale" content="en_US">
<script type="application/ld+json">{"@type":"WebPage","url":"https://www.fynxfinanceworld.com/news","name":"Latest financial news | FYNX","inLanguage":"en"}</script>
</head><body><h1>Latest financial news</h1><p>Gold rose 1.2% to $3,584.</p><span class="price">3,584.10</span><code>npm run build</code>
<p translate="no">Do not translate me</p><a href="/calendar">Economic calendar</a><a href="/journal">Journal</a><img alt="Trading desk chart" src="x.png"><p>EURUSD</p><p>Untranslated line here</p></body></html>`;

test('segments: visible text, title, description and alt only; prices, code, symbols and translate=no are skipped', () => {
  const s = [...C.segments(PAGE).values()];
  for (const x of ['Latest financial news | FYNX', 'Markets, economy and world headlines.', 'Latest financial news', 'Gold rose 1.2% to $3,584.', 'Trading desk chart', 'Economic calendar']) assert.ok(s.includes(x), x);
  for (const x of ['3,584.10', 'npm run build', 'Do not translate me', 'EURUSD']) assert.ok(!s.includes(x), x);
});

test('validation: numbers, market symbols, links and the brand must survive; ordinary acronyms may be localised', () => {
  assert.deepEqual(C.validate('The ECB held rates at 2.15%', 'El BCE mantuvo los tipos en el 2,15 %'), []);
  assert.match(C.validate('Gold rose 1.2%', 'El oro subió un 2,1 %').join(), /numbers changed/);
  assert.match(C.validate('EUR/USD fell', 'El euro cayó').join(), /EUR\/USD missing/);
  assert.match(C.validate('Read FYNX briefs', 'Lee los resúmenes').join(), /brand/);
  assert.match(C.validate('See https://fred.stlouisfed.org', 'Consulta FRED').join(), /link/);
  assert.match(C.validate('Five steps', 'Cinco pasos 5').join(), /numbers changed/);
});

test('localize: language, direction, canonical, social URL, structured data, hreflang, links and fallback marking', () => {
  C.addTranslations('fa', {'Latest financial news | FYNX': 'آخرین اخبار مالی | FYNX', 'Markets, economy and world headlines.': 'بازارها، اقتصاد و سرخط اخبار جهان.',
    'Latest financial news': 'آخرین اخبار مالی', 'Gold rose 1.2% to $3,584.': 'طلا 1.2% بالا رفت و به $3,584 رسید.', 'Economic calendar': 'تقویم اقتصادی'}, 'editorial');
  const r = C.localize(PAGE, {code: 'fa', route: '/news', available: ['fa'], routes: new Set(['/news', '/calendar'])});
  assert.ok(r.core.title && r.core.description && r.core.h1);
  assert.match(r.html, /<html lang="fa" dir="rtl" data-fynx-localized="fa">/);
  assert.match(r.html, /<link rel="canonical" href="https:\/\/www\.fynxfinanceworld\.com\/fa\/news">/);
  assert.match(r.html, /property="og:locale" content="fa_IR"/);
  assert.match(r.html, /"url":"https:\/\/www\.fynxfinanceworld\.com\/fa\/news","name":"آخرین اخبار مالی \| FYNX","inLanguage":"fa"/);
  assert.match(r.html, /hreflang="en" href="https:\/\/www\.fynxfinanceworld\.com\/news"/);
  assert.match(r.html, /hreflang="fa" href="https:\/\/www\.fynxfinanceworld\.com\/fa\/news"/);
  assert.match(r.html, /hreflang="x-default" href="https:\/\/www\.fynxfinanceworld\.com\/news"/);
  assert.match(r.html, /<a href="\/fa\/calendar"[^>]*>تقویم اقتصادی<\/a>/, 'links go to the same language where that page exists');
  assert.match(r.html, /<a href="\/journal"/, 'other links are unchanged');
  assert.match(r.html, /<h1 translate="no" class="notranslate">آخرین اخبار مالی<\/h1>/, 'translated text is protected from in-browser re-translation');
  assert.match(r.html, /<p lang="en">Untranslated line here<\/p>/, 'fallback English is marked as English');
  assert.match(r.html, /<span class="price">3,584.10<\/span>/);
  assert.match(r.html, /src="\/x\.png"/, 'relative asset URLs keep pointing at the English location');
  const nested = C.localize(PAGE.replace('<p>EURUSD</p>', '<a href="tools/x?a=1#b">Tool</a><img srcset="a.png 1x, /b.png 2x" alt="Trading desk chart">'), {code: 'fa', route: '/news/search', available: ['fa'], routes: new Set()});
  assert.match(nested.html, /href="\/news\/tools\/x\?a=1#b"/);
  assert.match(nested.html, /srcset="\/news\/a\.png 1x, \/b\.png 2x"/);
  C.addTranslations('fa', {'Sign in': 'ورود', 'API': 'API'}, 'editorial');
  const ui = C.localize(PAGE, {code: 'fa', route: '/news', available: ['fa'], routes: new Set()}).html.match(/<script type="application\/json" id="fynx-ui-strings">(.*?)<\/script>/);
  assert.ok(ui, 'script-drawn labels ship with the page');
  assert.equal(JSON.parse(ui[1])['Sign in'], 'ورود');
  assert.ok(!('API' in JSON.parse(ui[1])), 'labels that stay the same are not shipped');
  assert.ok(r.coverage > 0.5 && r.coverage < 1);
});

test('build: writes /<lang>/ pages, hreflang on the English page, sitemaps and robots lines; incomplete stories are not published', () => {
  const dist = path.join(tmp, 'dist'); fs.mkdirSync(path.join(dist, 'intelligence', 'gold-story-abcdef'), {recursive: true});
  fs.writeFileSync(path.join(dist, 'robots.txt'), 'User-agent: *\nAllow: /\n');
  const cfg = C.CONFIG, savedPages = cfg.pages; cfg.pages = [{file: 'news.html', route: '/news'}];
  fs.writeFileSync(path.join(dist, 'news.html'), PAGE);
  fs.writeFileSync(path.join(dist, 'intelligence', 'gold-story-abcdef', 'index.html'), PAGE.replace(/news/g, 'intelligence/gold-story-abcdef/').replace('<h1>Latest financial news</h1>', '<h1>Gold story</h1>'));
  try {
    const B = require('./build-i18n-pages.cjs');
    const out = B.build(dist, {log: () => {}});
    assert.deepEqual(out.published.get('/news'), ['fa']);
    assert.ok(fs.existsSync(path.join(dist, 'fa', 'news.html')));
    assert.ok(!fs.existsSync(path.join(dist, 'fa', 'intelligence', 'gold-story-abcdef', 'index.html')), 'story below 90% coverage stays English only');
    assert.match(fs.readFileSync(path.join(dist, 'news.html'), 'utf8'), /hreflang="fa"/);
    const sm = fs.readFileSync(path.join(dist, 'sitemap-languages.xml'), 'utf8');
    assert.match(sm, /<loc>https:\/\/www\.fynxfinanceworld\.com\/fa\/news<\/loc>/);
    assert.match(fs.readFileSync(path.join(dist, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/www\.fynxfinanceworld\.com\/sitemap-languages\.xml/);
  } finally { cfg.pages = savedPages; }
});

test('pipeline: without a key nothing is sent; with a key, valid translations are stored and invalid ones rejected', async () => {
  const dist = path.join(tmp, 'dist2'); fs.mkdirSync(dist, {recursive: true});
  const cfg = C.CONFIG, savedPages = cfg.pages; cfg.pages = [{file: 'tiny.html', route: '/tiny'}];
  fs.writeFileSync(path.join(dist, 'tiny.html'), '<html><head><title>Market hours</title><meta name="description" content="Trading sessions in 3 regions."></head><body><h1>Market hours</h1></body></html>');
  process.argv[2] = dist;
  const realFetch = global.fetch;
  try {
    delete process.env.GEMINI_API_KEY;
    delete require.cache[require.resolve('./i18n/translate.cjs')];
    let calls = 0; global.fetch = async () => { calls++; throw new Error('should not be called'); };
    await require('./i18n/translate.cjs').main();
    assert.equal(calls, 0);
    assert.match(JSON.parse(fs.readFileSync(process.env.I18N_STATUS_FILE, 'utf8')).lastRun.stopped, /GEMINI_API_KEY/);
    process.env.GEMINI_API_KEY = 'test'; process.env.I18N_MAX_REQUESTS = '2';
    delete require.cache[require.resolve('./i18n/translate.cjs')];
    global.fetch = async (url, init) => {
      calls++;
      assert.match(url, /\/models\/gemini-3\.5-flash-lite:generateContent$/);
      const body = JSON.parse(init.body); const items = JSON.parse(body.contents[0].parts[0].text.split('Items:\n')[1]);
      assert.ok(!('temperature' in body.generationConfig), 'new models must not receive deprecated sampling parameters');
      const langs = Object.keys(body.generationConfig.responseSchema.items.properties);
      const arr = items.map(en => Object.fromEntries(langs.map(l => [l, en === 'Trading sessions in 3 regions.' && l === 'de' ? 'Handelssitzungen in 4 Regionen.' : `[${l}] ${en}`])));
      return {ok: true, status: 200, json: async () => ({candidates: [{content: {parts: [{text: JSON.stringify(arr)}]}}]})};
    };
    await require('./i18n/translate.cjs').main();
    assert.equal(calls, 1, 'all pending text in one request for all languages');
    assert.equal(C.loadSegments('es')[C.key('Market hours')].t, '[es] Market hours');
    assert.equal(C.loadSegments('es')[C.key('Market hours')].src, 'machine');
    assert.equal(C.loadSegments('de')[C.key('Trading sessions in 3 regions.')], undefined, 'a changed number is rejected');
    const st = JSON.parse(fs.readFileSync(process.env.I18N_STATUS_FILE, 'utf8'));
    assert.equal(st.failures[C.key('Trading sessions in 3 regions.')].lang, 'de');
    assert.equal(st.coverage['/tiny'].es, 1);
  } finally { global.fetch = realFetch; cfg.pages = savedPages; delete process.env.GEMINI_API_KEY; }
});

test('build: links only to language editions that pass the publication gate', () => {
  const dist = path.join(tmp, 'language-links');
  fs.mkdirSync(dist, {recursive: true});
  const cfg = C.CONFIG, previous = cfg.pages;
  cfg.pages = ['/news', '/calendar', '/markets'].map(route => ({file: route.slice(1) + '.html', route}));
  fs.writeFileSync(path.join(dist, 'news.html'), PAGE.replace('href="/calendar"', 'href="/calendar?day=friday#events"').replace('href="/journal">Journal', 'href="/markets?sort=latest#open">Economic calendar'));
  // Nearly all text is translated, but this description is not. The route must
  // stay English, even though it clears the aggregate coverage requirement.
  fs.writeFileSync(path.join(dist, 'calendar.html'), PAGE.replace('Markets, economy and world headlines.', 'New.').replace('<body>', '<body id="events">'));
  fs.writeFileSync(path.join(dist, 'markets.html'), PAGE.replace('<body>', '<body id="open">'));
  try {
    const out = require('./build-i18n-pages.cjs').build(dist, {log: () => {}});
    assert.deepEqual(out.published.get('/news'), ['fa']);
    assert.equal(out.published.has('/calendar'), false);
    assert.deepEqual(out.published.get('/markets'), ['fa']);
    const localized = fs.readFileSync(path.join(dist, 'fa', 'news.html'), 'utf8');
    assert.match(localized, /href="\/calendar\?day=friday#events"/);
    assert.match(localized, /href="\/fa\/markets\?sort=latest#open"/);
    assert.doesNotMatch(fs.readFileSync(path.join(dist, 'sitemap-languages.xml'), 'utf8'), /\/fa\/calendar/);
  } finally { cfg.pages = previous; }
});
