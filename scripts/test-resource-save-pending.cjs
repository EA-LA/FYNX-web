const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const source = fs.readFileSync(path.resolve(__dirname, '../assets/js/discovery.js'), 'utf8');
const key = 'fynx.saved-resources.v1';
const resource = '/tools/position-size.html';
const secondResource = '/tools/debt-payoff.html';
// Keep legacy inputs and saved IDs; new saves and visible destinations are clean.
const cleanResource = '/tools/position-size', cleanSecondResource = '/tools/debt-payoff';

function setup({ secondURL=resource, savedPaths=[] } = {}) {
  const html = `<!doctype html><html><head><link rel="canonical" href="https://www.fynxfinanceworld.com${resource}"></head>
    <body><button id="one" data-save-resource>Save resource</button>
    <button id="two" data-save-resource="${secondURL}">Save resource</button></body></html>`;
  const dom = new JSDOM(html, {
    url: 'https://www.fynxfinanceworld.com/explore.html',
    runScripts: 'outside-only'
  });
  if(savedPaths.length) dom.window.localStorage.setItem(key, JSON.stringify(savedPaths));
  const requests = [];
  dom.window.fetch = url => new Promise(resolve => requests.push({ url, resolve }));
  dom.window.eval(source);
  const one = dom.window.document.getElementById('one');
  const two = dom.window.document.getElementById('two');
  return { dom, requests, one, two };
}

const flush = async () => {
  for (let i=0; i<5; i++) await new Promise(resolve => setImmediate(resolve));
};

test('quick taps during index lookup toggle a resource only once and restore buttons', async () => {
  const { dom, requests, one, two } = setup();
  one.click();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, '/assets/resource-index.json');
  assert.equal(one.disabled, true);
  assert.equal(two.disabled, true);
  assert.equal(one.getAttribute('aria-busy'), 'true');
  two.click();
  requests[0].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }] });
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [cleanResource]);
  assert.equal(one.disabled, false);
  assert.equal(two.disabled, false);
  assert.equal(one.hasAttribute('aria-busy'), false);
  assert.equal(one.getAttribute('aria-pressed'), 'true');
  one.click();
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), []);
  dom.window.close();
});

test('failed index request unlocks buttons and allows a successful retry', async () => {
  const { dom, requests, one } = setup();
  one.click();
  requests[0].resolve({ ok: false });
  await flush();
  assert.equal(one.disabled, false);
  assert.equal(one.hasAttribute('aria-busy'), false);
  assert.equal(dom.window.localStorage.getItem(key), null);
  assert.match(dom.window.document.querySelector('.discovery-toast').textContent, /cannot be saved/i);
  one.click();
  assert.equal(requests.length, 2, 'failed index fetch must not be cached forever');
  requests[1].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }] });
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [cleanResource]);
  dom.window.close();
});

test('distinct resources remain independently actionable during a pending save', async () => {
  const { dom, requests, one, two } = setup({ secondURL: secondResource });
  one.click();
  assert.equal(one.disabled, true);
  assert.equal(two.disabled, false);
  two.click();
  assert.equal(requests.length, 1, 'same index request should be shared');
  requests[0].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }, { url: secondResource, title: 'Debt payoff' }] });
  await flush();
  assert.deepEqual(new Set(JSON.parse(dom.window.localStorage.getItem(key))), new Set([cleanResource, cleanSecondResource]));
  assert.equal(one.disabled, false);
  assert.equal(two.disabled, false);
  dom.window.close();
});

test('a stalled resource index times out, unlocks Save, and supports a new request', async () => {
  const { dom, requests, one } = setup();
  const realSetTimeout = dom.window.setTimeout.bind(dom.window);
  let triggerTimeout;
  // Advance just the 8-second index deadline without sleeping or changing other UI timers.
  dom.window.setTimeout = (callback, delay, ...args) => {
    if (delay === 8000) {
      triggerTimeout = callback;
      return 999999;
    }
    return realSetTimeout(callback, delay, ...args);
  };
  one.click();
  assert.equal(requests.length, 1);
  assert.equal(typeof triggerTimeout, 'function');
  assert.equal(one.disabled, true);
  triggerTimeout();
  await flush();
  assert.equal(one.disabled, false);
  assert.equal(one.hasAttribute('aria-busy'), false);
  assert.equal(dom.window.localStorage.getItem(key), null);
  assert.match(dom.window.document.querySelector('.discovery-toast').textContent, /cannot be saved/i);
  one.click();
  assert.equal(requests.length, 2, 'timed-out index request must be retryable');
  requests[1].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }] });
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [cleanResource]);
  assert.equal(one.disabled, false);
  dom.window.close();
});

test('HTTP 200 with an empty index remains retryable instead of caching a false empty library', async () => {
  const { dom, requests, one } = setup();
  one.click();
  requests[0].resolve({ ok: true, json: async () => [] });
  await flush();
  assert.equal(one.disabled, false);
  assert.match(dom.window.document.querySelector('.discovery-toast').textContent, /cannot be saved/i);
  one.click();
  assert.equal(requests.length, 2, 'empty index should be fetched again after recovery');
  requests[1].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }] });
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [cleanResource]);
  dom.window.close();
});

test('malformed index rows fail safely without freezing Save and can recover', async () => {
  const { dom, requests, one } = setup();
  one.click();
  requests[0].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }, null] });
  await flush();
  assert.equal(one.disabled, false);
  assert.equal(one.hasAttribute('aria-busy'), false);
  assert.equal(dom.window.localStorage.getItem(key), null);
  one.click();
  assert.equal(requests.length, 2, 'malformed index should be retryable');
  requests[1].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }] });
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [cleanResource]);
  dom.window.close();
});

test('index entries with unsafe off-site paths fail closed and can recover', async () => {
  const { dom, requests, one } = setup();
  one.click();
  requests[0].resolve({ ok: true, json: async () => [{ url: 'https://example.com/', title: 'External fixture' }] });
  await flush();
  assert.equal(one.disabled, false);
  assert.equal(dom.window.localStorage.getItem(key), null);
  one.click();
  assert.equal(requests.length, 2);
  requests[1].resolve({ ok: true, json: async () => [{ url: resource, title: 'Position size' }] });
  await flush();
  assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [cleanResource]);
  dom.window.close();
});

function setupWorkspace({ stored = true, savedPaths = [resource], recentPaths = [secondResource] } = {}) {
  const dom = new JSDOM('<main><div data-workspace-saved></div><div data-workspace-recent></div></main>', {
    url: 'https://www.fynxfinanceworld.com/home.html', runScripts: 'outside-only'
  });
  if (stored) {
    dom.window.localStorage.setItem(key, JSON.stringify(savedPaths));
    dom.window.localStorage.setItem('fynx.recent-resources.v1', JSON.stringify(recentPaths));
  }
  const requests = [];
  dom.window.fetch = url => new Promise(resolve => requests.push({url, resolve}));
  dom.window.eval(source);
  return {dom, requests, saved: dom.window.document.querySelector('[data-workspace-saved]'),
    recent: dom.window.document.querySelector('[data-workspace-recent]')};
}

test('home resource index failure preserves saved paths and retry restores both lists', async () => {
  const {dom, requests, saved, recent} = setupWorkspace();
  try {
    requests[0].resolve({ok: false});
    await flush();
    assert.match(saved.textContent, /could not be loaded/);
    assert.match(recent.textContent, /could not be loaded/);
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [resource]);
    const retry = saved.querySelector('button');
    retry.focus();
    retry.click();
    retry.click();
    assert.equal(requests.length, 2);
    assert.equal(retry.getAttribute('aria-disabled'), 'true');
    requests[1].resolve({ok: true, json: async () => [
      {url: resource, title: 'Position size'}, {url: secondResource, title: 'Debt payoff'}
    ]});
    await flush();
    assert.equal(saved.querySelector('a').getAttribute('href'), cleanResource);
    assert.equal(recent.querySelector('a').getAttribute('href'), cleanSecondResource);
    assert.equal(dom.window.document.activeElement, saved.querySelector('a'));
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [resource]);
  } finally { dom.window.close(); }
});

test('home resource retry can fail again without losing stored entries or focus', async () => {
  const {dom, requests, saved} = setupWorkspace();
  try {
    requests[0].resolve({ok: false});
    await flush();
    const retry = saved.querySelector('button');
    retry.focus();
    retry.click();
    requests[1].resolve({ok: false});
    await flush();
    assert.equal(dom.window.document.activeElement, saved.querySelector('button'));
    assert.notEqual(saved.querySelector('button'), retry);
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [resource]);
    saved.querySelector('button').click();
    assert.equal(requests.length, 3);
    requests[2].resolve({ok: true, json: async () => [{url: resource, title: 'Position size'}]});
    await flush();
    assert.equal(saved.querySelector('a').getAttribute('href'), cleanResource);
  } finally { dom.window.close(); }
});

test('home with no stored resource paths retains truthful empty states on index failure', async () => {
  const {dom, requests, saved, recent} = setupWorkspace({stored: false});
  try {
    requests[0].resolve({ok: false});
    await flush();
    assert.match(saved.textContent, /Save tools and lessons/);
    assert.match(recent.textContent, /recently opened resources will appear/);
    assert.equal(saved.querySelector('button'), null);
    assert.equal(recent.querySelector('button'), null);
  } finally { dom.window.close(); }
});

const story = '/intelligence/current-saved-story/';
const retiredStory = '/intelligence/retired-saved-story/';
const storyRows = [
  {url: story + 'index.html', title: 'Current article'},
  {url: retiredStory + 'index.html', title: 'Retired article'},
  {url: resource, title: 'Position size'}
];
const sitemapResponse = (paths, includeHub=true) => ({ok: true, text: async () => '<urlset>'
  + [...(includeHub?['/intelligence/']:[]),...paths].map(href=>'<url><loc>'+(href.startsWith('/')?'https://www.fynxfinanceworld.com':'')+href+'</loc></url>').join('')
  + '</urlset>'});
const currentSitemap = () => sitemapResponse([story, 'https://other.example' + retiredStory]);
const hrefs = node => [...node.querySelectorAll('a')].map(a=>a.getAttribute('href'));

test('home suppresses retired saved links, canonicalizes current aliases and leaves stored IDs untouched', async () => {
  const savedPaths = [retiredStory + 'index.html', story + 'index.html', story, resource];
  const {dom, requests, saved, recent} = setupWorkspace({savedPaths, recentPaths: []});
  try {
    requests[0].resolve({ok: true, json: async () => storyRows});
    await flush();
    assert.deepEqual(requests.map(r=>r.url), ['/assets/resource-index.json','/intelligence/sitemap.xml']);
    requests[1].resolve(currentSitemap());
    await flush();
    assert.deepEqual(hrefs(saved), [story, cleanResource, '/intelligence/']);
    assert.match(saved.textContent, /no longer listed/);
    assert.doesNotMatch(saved.textContent, /Retired article/);
    assert.equal(saved.querySelector('button'), null);
    assert.match(recent.textContent, /recently opened resources will appear/);
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), savedPaths);
  } finally { dom.window.close(); }
});

test('home can recheck a failed or malformed story inventory without hiding stored tools or changing IDs', async () => {
  const savedPaths = [story + 'index.html', resource];
  const {dom, requests, saved} = setupWorkspace({savedPaths, recentPaths: []});
  try {
    requests[0].resolve({ok: true, json: async () => storyRows});
    await flush();
    requests[1].resolve(sitemapResponse([story],false));
    await flush();
    assert.deepEqual(hrefs(saved), [cleanResource, '/intelligence/']);
    assert.match(saved.textContent, /could not be verified/);
    const retry = saved.querySelector('button');
    retry.focus();
    retry.click();
    retry.click();
    await flush();
    assert.equal(requests.length, 3);
    assert.equal(retry.getAttribute('aria-disabled'), 'true');
    requests[2].resolve(currentSitemap());
    await flush();
    assert.deepEqual(hrefs(saved), [story, cleanResource]);
    assert.equal(dom.window.document.activeElement, saved.querySelector('a'));
    assert.equal(saved.querySelector('button'), null);
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), savedPaths);
  } finally { dom.window.close(); }
});

test('cross-tab local storage clear resets saved controls', async () => {
  const {dom, requests, one, two} = setup();
  try {
    one.click();
    requests[0].resolve({ok: true, json: async () => [{ url: resource, title: 'Position size' }]});
    await flush();
    assert.equal(one.getAttribute('aria-pressed'), 'true');
    dom.window.localStorage.clear();
    dom.window.dispatchEvent(new dom.window.StorageEvent('storage', {key: null, storageArea: dom.window.localStorage}));
    assert.equal(one.getAttribute('aria-pressed'), 'false');
    assert.equal(two.getAttribute('aria-pressed'), 'false');
  } finally { dom.window.close(); }
});

test('cross-tab recent changes and storage clear refresh both home lists', async () => {
  const {dom, requests, saved, recent} = setupWorkspace();
  try {
    requests[0].resolve({ok: true, json: async () => [
      {url: resource, title: 'Position size'}, {url: secondResource, title: 'Debt payoff'}
    ]});
    await flush();
    assert.deepEqual(hrefs(saved), [cleanResource]);
    assert.deepEqual(hrefs(recent), [cleanSecondResource]);
    const recentKey = 'fynx.recent-resources.v1';
    dom.window.localStorage.setItem(recentKey, JSON.stringify([resource, secondResource]));
    dom.window.dispatchEvent(new dom.window.StorageEvent('storage', {key: recentKey, storageArea: dom.window.localStorage}));
    await flush();
    assert.deepEqual(hrefs(recent), [cleanResource, cleanSecondResource]);
    assert.deepEqual(hrefs(saved), [cleanResource]);
    dom.window.localStorage.clear();
    dom.window.dispatchEvent(new dom.window.StorageEvent('storage', {key: null, storageArea: dom.window.localStorage}));
    await flush();
    assert.deepEqual(hrefs(saved), []);
    assert.deepEqual(hrefs(recent), []);
    assert.match(saved.textContent, /Save tools and lessons/);
    assert.match(recent.textContent, /recently opened resources will appear/);
    assert.equal(requests.length, 1);
  } finally { dom.window.close(); }
});


test('saved resources can be removed without fetching the current publisher index', async () => {
  const {dom, requests, one, two} = setup({savedPaths:[resource]});
  try {
    assert.equal(one.getAttribute('aria-pressed'), 'true');
    one.click();
    await flush();
    assert.equal(requests.length, 0, 'removal must not depend on network or index membership');
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), []);
    assert.equal(one.getAttribute('aria-pressed'), 'false');
    assert.equal(two.getAttribute('aria-pressed'), 'false');
    assert.match(dom.window.document.querySelector('.discovery-toast').textContent, /Removed from saved/);
    one.click();
    assert.equal(requests.length, 1, 'new saves must still verify index membership');
    requests[0].resolve({ok:true,json:async()=>[{ url: secondResource, title: 'Debt payoff' }]});
    await flush();
    assert.equal(one.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), []);
  } finally { dom.window.close(); }
});

test('removing with unavailable storage reports a temporary removal rather than a save', async () => {
  const {dom, requests, one} = setup({savedPaths:[resource]});
  try {
    Object.defineProperty(dom.window.Storage.prototype,'setItem',{value(){throw new Error('Storage unavailable');}});
    one.click();
    await flush();
    assert.equal(requests.length, 0);
    assert.equal(one.getAttribute('aria-pressed'), 'false');
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)), [resource]);
    assert.match(dom.window.document.querySelector('.discovery-toast').textContent, /Removed for this visit/);
  } finally { dom.window.close(); }
});

function setupExplore() {
  const dom = new JSDOM(`<main><form><input id="resource-query"></form>
    <section data-discovery-library><button type="button" data-filter="All">All</button><button data-filter="Saved">Saved</button>
    <div id="discovery-count"></div><div id="discovery-empty"></div><div class="discovery-grid">
    <article class="discovery-card" data-resource-url="${resource}" data-category="Tools" data-search="position size">
      <h2><a href="${resource}">Position size</a></h2><button data-save-resource="${resource}">Save</button></article>
    <article class="discovery-card" data-resource-url="${secondResource}" data-category="Tools" data-search="debt payoff">
      <h2><a href="${secondResource}">Debt payoff</a></h2><button data-save-resource="${secondResource}">Save</button></article>
    </div></section></main>`, {url:'https://www.fynxfinanceworld.com/explore.html',runScripts:'outside-only'});
  const requests = [], doc = dom.window.document, input = doc.getElementById('resource-query');
  dom.window.fetch = url => new Promise(resolve => requests.push({url,resolve}));
  dom.window.eval(source);
  return {dom,doc,input,requests,button:doc.querySelector('[data-save-resource]')};
}

test('Explore keeps a focused Save control during a single pending request and after saving', async () => {
  const {dom,doc,button,requests} = setupExplore();
  try {
    button.focus(); button.click(); button.click();
    assert.equal(requests.length, 1);
    assert.equal(button.disabled, false);
    assert.equal(button.getAttribute('aria-disabled'),'true');
    assert.equal(doc.activeElement,button);
    requests[0].resolve({ok:true,json:async()=>[{ url: resource, title: 'Position size' }]});
    await flush();
    assert.equal(button.hasAttribute('aria-disabled'),false);
    assert.equal(button.getAttribute('aria-pressed'),'true');
    assert.deepEqual(JSON.parse(dom.window.localStorage.getItem(key)),[cleanResource]);
    assert.equal(doc.activeElement,button);
  } finally {dom.window.close();}
});

test('Explore leaves focus where the reader moved and re-enables a failed Save', async () => {
  const {dom,doc,input,button,requests} = setupExplore();
  try {
    button.focus(); button.click();
    assert.equal(button.getAttribute('aria-disabled'),'true');
    input.focus();
    requests[0].resolve({ok:false}); await flush();
    assert.equal(button.hasAttribute('aria-disabled'),false);
    assert.equal(doc.activeElement,input);
    assert.match(doc.querySelector('.discovery-toast').textContent,/cannot be saved/i);
    button.click();
    assert.equal(requests.length,2);
    requests[1].resolve({ok:true,json:async()=>[{ url: resource, title: 'Position size' }]});
    await flush();
    assert.equal(doc.activeElement,input);
    assert.equal(button.getAttribute('aria-pressed'),'true');
  } finally {dom.window.close();}
});

test('Explore sends focus to Search when removal hides the last focused saved card', async () => {
  const {dom,doc,input,button,requests} = setupExplore();
  try {
    button.click();
    requests[0].resolve({ok:true,json:async()=>[{ url: resource, title: 'Position size' }]});
    await flush();
    doc.querySelector('[data-filter="Saved"]').click();
    button.focus(); button.click();
    await flush();
    assert.equal(button.closest('article').hidden,true);
    assert.equal(doc.activeElement,input);
    assert.equal(requests.length,1);
  } finally {dom.window.close();}
});

test('Explore preserves a focused card link when a refresh reorders cards', async () => {
  const {dom,doc} = setupExplore();
  try {
    const link = doc.querySelector('h2 a');
    link.focus();
    dom.window.history.replaceState(null,'','?q=position');
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate'));
    assert.equal(doc.activeElement,link);
    assert.equal(doc.querySelector('[data-resource-url="/tools/debt-payoff.html"]').hidden,true);
  } finally {dom.window.close();}
});
