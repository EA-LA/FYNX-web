'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

async function verify(html, assert) {
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]).find(s => s.includes('async function fetchNews(userQuery)'));
  assert.ok(script, 'symbol news controller exists');
  const elements = new Map(), pending = [];
  function element(id) {
    if (!elements.has(id)) elements.set(id, {
      value: '', textContent: '', innerHTML: '', style: {}, listeners: {},
      addEventListener(type, fn) { this.listeners[type] = fn; },
      setAttribute() {}, querySelectorAll() { return []; }, appendChild() {},
      blur() { document.activeElement = element('body'); }
    });
    return elements.get(id);
  }
  const document = {getElementById: element, createElement: () => element('card'), addEventListener() {}, hidden: false};
  const location = {hostname: 'localhost', origin: 'https://www.fynxfinanceworld.com', search: ''};
  const fetch = () => new Promise((resolve, reject) => pending.push({resolve, reject}));
  const run = new Function('document','window','location','fetch','setTimeout','clearTimeout','setInterval','AbortController','URLSearchParams','URL',script);
  run(document, {}, location, fetch, () => 1, () => {}, () => {}, AbortController, URLSearchParams, URL);
  const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
  const reply = (q, extra = {}) => ({ok: true, json: async () => ({kind:'symbol',query:q,items:[],fetchedAt:new Date().toISOString(),...extra})});
  const enter = q => {
    document.activeElement = element('query');
    element('query').value = q;
    element('query').listeners.keydown({key:'Enter', preventDefault(){}});
  };
  const checks = [];
  function check(name, fn) { try { fn(); checks.push({name, pass:true}); } catch (e) { checks.push({name, pass:false, error:String(e)}); } }
  enter('AAPL');
  check('initial search identifies the symbol while pending', () => assert.match(element('statusLeft').textContent, /Checking current reporting for AAPL/));
  check('Enter retains search input focus', () => assert.equal(document.activeElement, element('query')));
  pending.shift().resolve(reply('AAPL')); await settle();
  check('successful empty feed is distinguished from a failure', () => assert.match(element('statusLeft').textContent, /No articles published.*AAPL/));
  enter('MSFT');
  check('new search does not display old symbol status', () => assert.match(element('statusLeft').textContent, /Checking current reporting for MSFT/));
  pending.shift().reject(new Error('offline')); await settle();
  check('failed empty feed does not assert no news exists', () => assert.match(element('statusLeft').textContent, /Could not verify current reporting for MSFT/));
  check('failed empty feed gives an actionable empty state', () => assert.match(element('empty').textContent, /could not be verified.*Retry/i));
  enter('MSFT');
  check('retry hides prior empty state while pending', () => assert.equal(element('empty').style.display,'none'));
  pending.shift().resolve(reply('MSFT',{stale:true})); await settle();
  check('stale empty response is not a verified absence', () => assert.match(element('statusLeft').textContent, /Could not verify current reporting for MSFT/));
  enter('NVDA');
  pending.shift().resolve(reply('NVDA')); await settle();
  check('successful retry clears failure wording', () => assert.match(element('statusLeft').textContent, /No articles published.*NVDA/));
  check('successful response clears error alert', () => assert.equal(element('errorBox').style.display,'none'));
  return checks;
}

verify(fs.readFileSync(path.join(__dirname, '../tools/symbol-news.html'),'utf8'), assert).then(checks => {
  for (const check of checks) console.log((check.pass ? 'PASS ' : 'FAIL ') + check.name + (check.error ? ': ' + check.error : ''));
  if (checks.some(check => !check.pass)) process.exitCode = 1;
}).catch(error => { console.error(error); process.exitCode = 1; });
