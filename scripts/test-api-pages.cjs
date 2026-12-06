const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const {routeManifest}=require('./url-routing.cjs');
const root = path.resolve(__dirname, '..');
const cleanSources=Object.fromEntries(Object.entries(routeManifest(root)).map(([source,clean])=>[clean,source]));
const files = fs.readdirSync(path.join(root, 'api')).filter(f => f.endsWith('.html'));
for (const file of files) {
 const doc = new JSDOM(fs.readFileSync(path.join(root, 'api', file), 'utf8')).window.document;
 assert.equal(doc.querySelectorAll('h1').length, 1, file);
 assert(doc.querySelector('meta[name="description"]')?.content, file);
 assert(doc.querySelector('main'), file);
 for (const node of doc.querySelectorAll('[href], script[src]')) {
  const href = node.getAttribute('href') || node.getAttribute('src');
  if (!href.startsWith('/') && !href.startsWith('#')) continue;
  const url = new URL(href, 'https://example.com/api/' + file);
  const target = path.join(root, cleanSources[url.pathname] || decodeURIComponent(url.pathname), url.pathname.endsWith('/') && !cleanSources[url.pathname] ? 'index.html' : '');
  assert(fs.existsSync(target), `${file}: missing ${href}`);
  if (url.hash && target.endsWith('.html')) {
   const targetDoc = new JSDOM(fs.readFileSync(target, 'utf8')).window.document;
   assert(targetDoc.getElementById(url.hash.slice(1)) || (target.endsWith('/api/workspace.html') && ['overview','keys','playground','history','rules','accounts','billing','settings'].includes(url.hash.slice(1))), `${file}: missing fragment ${href}`);
  }
 }
}
(async () => {
 const dom = new JSDOM(fs.readFileSync(path.join(root,'api/docs.html'),'utf8'), {runScripts:'outside-only',url:'https://example.com/api/docs.html'});
 const { window:w } = dom;
 let copied;
 Object.defineProperty(w.navigator,'clipboard',{value:{writeText:async text => {copied=text;}}});
 w.eval(fs.readFileSync(path.join(root,'api/api.js'),'utf8'));
 const d=w.document;
 d.querySelector('.menu-toggle').click();
 assert.equal(d.querySelector('.menu-toggle').getAttribute('aria-expanded'),'true');
 d.dispatchEvent(new w.KeyboardEvent('keydown',{key:'Escape'}));
 assert.equal(d.querySelector('.menu-toggle').getAttribute('aria-expanded'),'false');
 for(const lang of ['python','javascript','curl']) {
  d.querySelector(`[data-lang="${lang}"]`).click();
  assert.equal(d.querySelector(`[data-example="${lang}"]`).hidden,false);
  assert.equal([...d.querySelectorAll('[data-example]')].filter(p=>!p.hidden).length,1);
 }
 d.querySelector('[data-example="curl"] [data-copy]').click();
 await new Promise(resolve => setImmediate(resolve));
 assert(copied.includes('curl -X POST'));
 assert(d.getElementById('copy-status').textContent.includes('copied'));
 const example= d.querySelector('[data-example="javascript"] code').textContent;
 new Function('return (async()=>{'+example+'})');
 // A prior reset or a late rejection must not overwrite the latest copy feedback.
 const pending=[], timers=new Map(); let timerId=0;
 w.navigator.clipboard.writeText=()=>new Promise((resolve,reject)=>pending.push({resolve,reject}));
 w.setTimeout=fn=>{timers.set(++timerId,fn);return timerId;};
 w.clearTimeout=id=>timers.delete(id);
 const copy=d.querySelector('[data-example="curl"] [data-copy]');
 const settle=()=>new Promise(resolve=>setImmediate(resolve));
 copy.click(); pending[0].resolve(); await settle();
 const oldReset=timers.get(1);
 copy.click(); pending[1].resolve(); await settle();
 assert(!timers.has(1),'previous copy reset should be cancelled');
 oldReset();
 assert.equal(copy.textContent,'Copied');
 timers.get(2)();
 assert.equal(copy.textContent,'Copy');
 copy.click(); copy.click();
 pending[3].resolve(); await settle();
 pending[2].reject(); await settle();
 assert.equal(copy.textContent,'Copied');
 assert.equal(d.getElementById('copy-status').textContent,'Code copied to clipboard.');
 copy.click(); pending[4].reject(); await settle();
 assert.equal(copy.textContent,'Selected');
 assert(w.getSelection().toString().includes('curl -X POST'));
 w.getSelection=()=>null;
 copy.click(); pending[5].reject(); await settle();
 assert.equal(copy.textContent,'Copy failed');
 assert(d.getElementById('copy-status').textContent.includes('manually'));
 w.close();
 console.log(`${files.length} API pages: local links, fragments, metadata, mobile-menu state, language switching, copy control and JS example passed.`);
})();

// Public access and catalog copy must not promise plan-independent quotas
// or advertise documented preview products as available in the test environment.
const accessPage = new JSDOM(fs.readFileSync(path.join(root, 'api/access.html'), 'utf8'));
const accessSection = accessPage.window.document.querySelector('.section');
assert.match(accessSection.textContent, /available plans, included live calls per UTC calendar month, and requests per second/);
assert.doesNotMatch(accessSection.textContent, /50,000 live calls|30 requests per second/);
assert.equal(accessSection.querySelector('a[href="/api/workspace#billing"]')?.textContent, 'Billing in your verified workspace');
assert(accessSection.querySelector('a[href="/api/pricing"]'), 'Public plan comparison remains reachable');
accessPage.window.close();

const overviewPage = new JSDOM(fs.readFileSync(path.join(root, 'api/index.html'), 'utf8'));
const overview = overviewPage.window.document;
const heroCopy = overview.querySelector('.hero .lead').textContent;
assert.match(heroCopy, /five API products with free test access/);
assert.match(heroCopy, /Finance Tools and Options are documented in preview and await activation/);
assert.match(heroCopy, /three new trader-intelligence products/);
const catalogCards = [...overview.querySelectorAll('.catalog-card')];
const status = card => card.querySelector('.card-number').textContent.split(' / ')[1];
assert.equal(catalogCards.filter(card => status(card) === 'AVAILABLE').length, 5);
assert.deepEqual(catalogCards.filter(card => status(card) === 'PREVIEW').map(card => card.getAttribute('href')),
  ['/api/finance', '/api/options', '/api/journal', '/api/strategy-lab', '/api/pre-trade']);
// Preview products are never labelled live, and every card states its scope and endpoint count.
for (const card of catalogCards) {
  assert.equal(card.querySelector('.pill.live') !== null, status(card) === 'AVAILABLE', card.getAttribute('href'));
  assert.match(card.querySelector('.card-meta').textContent, /\d+ endpoints?/);
}
// The trader-intelligence pages show real engine output for their documented requests.
const trader = require('../backend/developer-trader.cjs');
for (const [file, route] of [['pre-trade.html', 'plan/evaluate'], ['strategy-lab.html', 'simulation/risk-of-ruin']]) {
  const doc = new JSDOM(fs.readFileSync(path.join(root, 'api', file), 'utf8')).window.document;
  const blocks = [...doc.querySelectorAll('.code')];
  const req = blocks.find(b => b.querySelector('.code-top span').textContent.includes('request'));
  const input = JSON.parse(req.querySelector('code').textContent);
  const shown = JSON.parse(req.nextElementSibling.querySelector('code').textContent);
  const [g, n] = route.split('/');
  const real = trader.trader(g, n, input);
  for (const [k, v] of Object.entries(shown)) assert.deepEqual(v, real[k], `${file}: ${k} matches the engine`);
}
overviewPage.window.close();

// Execute the copyable product example, so missing contract metadata cannot
// silently make a public first request fail while the docs example still works.
const riskPage = new JSDOM(fs.readFileSync(path.join(root, 'api/risk.html'), 'utf8'));
const sizingInput = JSON.parse(riskPage.window.document.querySelector('pre code').textContent);
const sizing = require('../backend/developer-engine.cjs').risk('position-size', sizingInput);
assert.equal(sizing.position_size, '0.33');
assert.equal(sizing.actual_risk_amount, '99.00');
riskPage.window.close();
