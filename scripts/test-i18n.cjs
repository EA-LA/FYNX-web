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
  C.addTranslations('fa',{'Journal':'دفتر معاملات','Untranslated line here':'متن دیگری در این بخش'},'editorial');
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
    assert.ok(!fs.existsSync(path.join(dist, 'fa', 'intelligence', 'gold-story-abcdef', 'index.html')), 'story missing required content stays English only');
    assert.match(fs.readFileSync(path.join(dist, 'news.html'), 'utf8'), /hreflang="fa"/);
    const sm = fs.readFileSync(path.join(dist, 'sitemap-languages.xml'), 'utf8');
    assert.match(sm, /<loc>https:\/\/www\.fynxfinanceworld\.com\/fa\/news<\/loc>/);
    assert.match(fs.readFileSync(path.join(dist, 'robots.txt'), 'utf8'), /Sitemap: https:\/\/www\.fynxfinanceworld\.com\/sitemap-languages\.xml/);
  } finally { cfg.pages = savedPages; }
});

test('pipeline counts real attempts, checkpoints partial keyed responses, resumes and retains rejected pairs', async () => {
  const {main}=require('./i18n/translate.cjs'), file=path.join(tmp,'queue-status.json');
  const lines=['Quarterly earnings rose','A loss of -2.5%','Read the market report'];
  const collect=()=>({ui:new Map(lines.map(t=>[C.key(t),t])),pages:new Map(),archive:new Map(),recent:new Map()});
  fs.writeFileSync(path.join(tmp,'index.html'),PAGE);
  const opts={dist:tmp,statusFile:file,langs:[C.lang('es'),C.lang('it')],limit:2,gap:0,collect,now:()=>100000};
  let calls=0;
  const fetcher=async (url, init)=>{
    calls++; assert.match(url,/gemini-3\.5-flash-lite:generateContent$/);
    const body=JSON.parse(init.body);
    const items=JSON.parse(body.contents[0].parts[0].text.split('Items:\n')[1]);
    assert.ok(!body.generationConfig.temperature);
    if(calls===2) return {ok:false,status:429};
    const rows=[{id:items[1].id,translation:'Una pérdida del +2.5%'},{id:items[0].id,translation:'Subieron los beneficios trimestrales'}];
    return {ok:true,json:async()=>({candidates:[{content:{parts:[{text:JSON.stringify(rows)}]}}]})};
  };
  const absent=await main({...opts,key:'',fetcher});assert.equal(calls,0);assert.equal(absent.counts.pendingTranslations,6);
  const first=await main({...opts,key:'fixture',fetcher});assert.equal(calls,2);
  assert.equal(first.stats.requests,2);assert.equal(first.stats.translated,1);assert.equal(first.counts.pendingTranslations,5);
  assert.equal(first.failures.es[C.key(lines[2])].attempts,1);
  assert.equal(first.failures.it[C.key(lines[2])],undefined);
  assert.equal(first.stats.stopped,'provider HTTP 429');
  assert.ok(C.loadSegments('es')[C.key(lines[0])]);
  const failed=await main({...opts,key:'fixture',limit:1,now:()=>800000,fetcher:async()=>{calls++;throw Error('sensitive fixture message');}});
  assert.equal(calls,3);assert.equal(failed.counts.pendingTranslations,5);
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/sensitive fixture message/);
  assert.equal(failed.stats.requests,1);
  const billing=await main({...opts,key:'fixture',now:()=>1600000,fetcher:async()=>({ok:false,status:402})});
  assert.equal(billing.stats.requests,1);
  assert.equal(billing.stats.stopped,'provider HTTP 402: payment required');
  assert.equal(billing.stats.rejected,0);
  assert.deepEqual(billing.failures,failed.failures);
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

test('publishes complete archive records, excludes future/old news and withdraws a corrected body until ready',()=>{
  const B=require('./build-i18n-pages.cjs'), dist=path.join(tmp,'archive-case'), slug='archive-fixture-12abcd',route='/intelligence/'+slug+'/';
  const file=B.routeFile(dist,route), translated=B.routeFile(path.join(dist,'es'),route), index=path.join(dist,'intelligence/data');
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.mkdirSync(index,{recursive:true});
  const publishedAt='2026-01-01T01:00:00.000Z',origin=C.CONFIG.site+route;
  const record={slug,url:origin,publishedAt,updatedAt:publishedAt,headline:'Editorial fixture title',description:'Archived fixture description.'};
  fs.writeFileSync(path.join(index,'archive-index.json'),JSON.stringify({articles:[record]}));
  const main='A fixture paragraph describing the historical figures and their provenance.';
  const html='<html><head><title>'+record.headline+'</title><meta name="description" content="'+record.description+'"><link rel="canonical" href="'+origin+'"></head><body><article><h1>'+record.headline+'</h1><p>'+main+'</p></article></body></html>';
  fs.writeFileSync(file,html);
  const pairs={[record.headline]:'Título de prueba editorial',[record.description]:'Descripción de archivo.',[main]:'Un párrafo de prueba explica los datos históricos y su procedencia.'};
  C.addTranslations('es',pairs,'editorial');
  B.build(dist,{now:Date.parse(publishedAt)+3600000,log:()=>{}});
  assert.match(fs.readFileSync(path.join(dist,'news-sitemap-languages.xml'),'utf8'),/2026-01-01T01:00:00/);
  B.build(dist,{now:Date.parse(publishedAt)+9*86400000,log:()=>{}});
  assert.match(fs.readFileSync(translated,'utf8'),/procedencia/);assert.doesNotMatch(fs.readFileSync(path.join(dist,'news-sitemap-languages.xml'),'utf8'),/<news:news>/);
  fs.writeFileSync(file,html.replace(main,'The corrected text must have a fresh translation.'));
  C.addTranslations('es',{[main]:'Los datos históricos proceden de esta fuente.'},'machine');
  B.build(dist,{log:()=>{}});
  assert.equal(C.loadSegments('es')[C.key(main)].t,pairs[main]);assert.equal(fs.existsSync(translated),false);
  assert.doesNotMatch(fs.readFileSync(file,'utf8'),/hreflang="es"/);
});
test('splits news sitemaps at 1000 entries and preserves signed quantities, scale and placeholders',()=>{
  const dist=fs.mkdtempSync(path.join(tmp,'split-')),B=require('./build-i18n-pages.cjs');
  B.sitemap('news.xml',Array.from({length:1001},()=>'<url/>'),'xmlns:news="urn:test"',1000,dist);
  assert.match(fs.readFileSync(path.join(dist,'news.xml'),'utf8'),/<sitemapindex/);
  assert.equal((fs.readFileSync(path.join(dist,'news-1.xml'),'utf8').match(/<url\/>/g)||[]).length,1000);
  for (const [en,t] of [['Down -1.25%','Baja +1.25%'],['Value 215','Valor 2,15'],['Value 1.25','Valor 125'],['Step {x}','Paso {y}'],['Up 50 basis points','Sube 50 por ciento']]) assert.ok(C.validate(en,t,'es').length,en);
});


test('numeric Korean dates preserve the day, month and year in market observations', () => {
  const source='USD/CHF at 0.8569 on Dec 10, 2026.';
  assert.deepEqual(C.validate(source,'2026년 12월 10일 USD/CHF는 0.8569였다.','ko'),[]);
  assert.match(C.validate(source,'2026년 10월 12일 USD/CHF는 0.8569였다.','ko').join(),/numbers changed/);
});


test('translation labels preserve literal dollar signs in serialized and embedded text', () => {
  const label = 'Precio $&';
  const dict = {[C.key('Sign in')]:{en:'Sign in',t:label}};
  const output = C.localize(PAGE,{code:'es',route:'/news',dict}).html;
  const embedded = output.match(/id="fynx-ui-strings">([^<]*)<\/script>/);
  assert.equal(JSON.parse(embedded[1])['Sign in'],label);
});


test('magnitude belongs to the individual amount across counting systems', () => {
  assert.deepEqual(C.validate('−1,000.5%', '−١٬٠٠٠٫٥٪', 'ar'),[]);
  assert.deepEqual(C.validate('1,000.5%', '1 000,5 %', 'fr'),[]);
  assert.deepEqual(C.validate('1 billion', '10억', 'ko'),[]);
  assert.match(C.validate('1 billion', '1억', 'ko').join(),/numbers changed/);
  assert.deepEqual(C.validate('1 million', '10 लाख', 'hi'),[]);
  assert.match(C.validate('1 million', '1 लाख', 'hi').join(),/numbers changed/);
  assert.deepEqual(C.validate('2 million and 3 billion', '2 millones y 3 mil millones', 'es'),[]);
  assert.match(C.validate('2 million and 3 billion', '3 millones y 2 mil millones', 'es').join(),/numbers changed/);
});
