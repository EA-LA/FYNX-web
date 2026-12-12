#!/usr/bin/env node
// Behaviour test for the Explore library search in assets/js/discovery.js (target of every header search box).
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'explore.html'), 'utf8').replace(/<script\b[^>]*src=[^>]*><\/script>/gi, '');
const code = fs.readFileSync(path.join(root, 'assets/js/discovery.js'), 'utf8');

const site = 'https://www.fynxfinanceworld.com';
const testStoryPath = '/intelligence/test-search-headline/';
const retiredStoryPath = '/intelligence/test-retired-headline/';
const sitemap = (paths, includeHub = true) => '<?xml version="1.0"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  + [...(includeHub ? ['/intelligence/'] : []), ...paths].map(url => '<url><loc>' + (url.startsWith('/') ? site + url : url) + '</loc></url>').join('') + '</urlset>';

function search(query, { fixture = false, category, response = sitemap([testStoryPath]), initialURL, savedURLs } = {}) {
  const dom = new JSDOM(html, { url: initialURL || 'https://www.fynxfinanceworld.com/explore?q=' + encodeURIComponent(query), runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  window.fetch = url => {
    if (!fixture || url !== '/intelligence/sitemap.xml' || response === 'offline') return Promise.reject(new Error('offline'));
    if (response === 'stalled') return new Promise(() => {});
    return Promise.resolve({ok: true, text: async () => response});
  };
  if (response === 'stalled') {
    const setTimer = window.setTimeout.bind(window);
    window.setTimeout = (cb, ms) => setTimer(cb, ms === 4000 ? 0 : ms);
  }
  window.matchMedia = () => ({ matches: false });
  if (savedURLs) window.localStorage.setItem('fynx.saved-resources.v1', JSON.stringify(savedURLs));
  if (fixture) {
    window.localStorage.setItem('fynx.saved-resources.v1', JSON.stringify([testStoryPath + 'index.html', retiredStoryPath + 'index.html']));
    for (const [pathname, label] of [[testStoryPath,'Qalzor releases a fictional market report'], [retiredStoryPath,'Qalzor reports retired news']]) {
      const story = window.document.createElement('article');
      story.className = 'discovery-card';
      story.dataset.resourceUrl = pathname + 'index.html';
      story.dataset.category = 'News & events';
      story.dataset.search = label;
      const title = window.document.createElement('h2');
      const link = window.document.createElement('a');
      link.href = story.dataset.resourceUrl;
      link.textContent = label;
      title.append(link);
      story.append(title);
      window.document.querySelector('.discovery-grid').append(story);
    }
  }
  window.eval(code);
  if (category) {
    [...window.document.querySelectorAll('[data-filter]')].find((button) => button.dataset.filter === category).click();
  }
  const result = () => {
    const visible = [...window.document.querySelectorAll('.discovery-card')].filter((card) => !card.hidden);
    const status = window.document.getElementById('discovery-count').textContent;
    const titles = visible.map(card => card.querySelector('h2').textContent.trim());
    const links = visible.map(card => card.querySelector('h2 a').getAttribute('href'));
    const notice = window.document.getElementById('discovery-intelligence-message');
    const noticeText = notice?.textContent;
    const browse = notice?.querySelector('a').getAttribute('href');
    const saved = JSON.parse(window.localStorage.getItem('fynx.saved-resources.v1') || '[]');
    const activeCategory = window.document.querySelector('[data-filter][aria-pressed="true"]')?.dataset.filter;
    window.close();
    return { count: visible.length, status, titles, links, browse, saved, noticeText, activeCategory };
  };
  if (response === 'stalled') {
    assert.match(window.document.getElementById('discovery-count').textContent, /^Checking Intelligence/);
    assert.ok(window.document.getElementById('discovery-empty').hidden);
    return new Promise(resolve => setTimeout(() => resolve(result()), 15));
  }
  return fixture ? new Promise(resolve => setImmediate(() => resolve(result()))) : result();
}

// Joined spellings match the spaced/hyphenated forms ("break-even", "stop loss").
for (const [joined, spaced] of [['breakeven', 'break-even'], ['stoploss', 'stop loss'], ['positionsize', 'position size']]) {
  const a = search(joined);
  assert.ok(a.count > 0, `"${joined}" should find resources`);
  assert.ok(!/No exact match/.test(a.status), `"${joined}" is an exact match`);
  assert.ok(a.count <= search(spaced).count, `"${joined}" should not find more than "${spaced}"`);
}
assert.ok(search('breakeven').titles.some((t) => /break-even/i.test(t)), 'breakeven lists the Break-even calculator');

// A typo in a joined spelling is corrected to the joined form.
const typo = search('brekeven');
assert.ok(typo.count > 0 && /Showing \d+ resources? for “breakeven”/.test(typo.status), `brekeven status: ${typo.status}`);

// Existing behaviour stays: short tokens only match word starts, typos are forgiven, nonsense finds nothing.
assert.ok(!search('rsi').titles.some((t) => /currency conversion/i.test(t)), '"rsi" must not match "conversion"');
assert.ok(/for “fibonacci”/.test(search('fibonaci').status), 'fibonaci is corrected');
assert.strictEqual(search('zzqxjv').count, 0);
// Corrections must not swap in an unrelated or generic word.
assert.ok(!/for “takes”/.test(search('taxes').status), 'taxes must not become takes');
assert.ok(/for “fibonacci”/.test(search('fibonxcci', { category: 'Tools' }).status), 'stable title substitution works in Tools');
assert.ok(!/trading stop/.test(search('trailing stop').status), 'trailing must not become trading');
assert.ok(/for “forex”/.test(search('forx').status), 'forx is corrected to forex');
// Trader shorthand and symbols.
for (const q of ['take profit', 'take-profit', 'tp', 's&p']) assert.ok(search(q).count > 0, `"${q}" should find resources`);
// Regex characters in a query are harmless.
assert.doesNotThrow(() => search('c++( [risk'));
 
// Arbitrary query tokens must never resolve to inherited Object properties.
for (const query of ['constructor', '__proto__', 'constructor cpi', 'forex __proto__']) {
  assert.doesNotThrow(() => search(query), query + ' must remain a normal search');
}
assert.ok(search('cpi').count > 0, 'known synonym still matches');

// Typing an arbitrary token must not leave the existing search stuck.
{
  const dom = new JSDOM(html, { url: site + '/explore?q=forex', runScripts: 'outside-only' });
  const { window } = dom;
  window.fetch = () => Promise.reject(new Error('offline'));
  const errors = [];
  window.addEventListener('error', event => { errors.push(event.error); event.preventDefault(); });
  window.eval(code);
  const input = window.document.getElementById('resource-query');
  const status = window.document.getElementById('discovery-count');
  const change = query => {
    input.value = query;
    input.dispatchEvent(new window.Event('input', { bubbles: true }));
  };
  change('__proto__');
  change('constructor');
  change('cpi');
  assert.deepEqual(errors, [], 'search input events must not throw');
  assert.match(status.textContent, /^\d+ resources? found$/);
  assert.ok(parseInt(status.textContent, 10) > 0, 'search recovers to known matches');
  window.close();
}


// Home previews six resources; its static link must open the complete Saved library.
const home = JSDOM.fragment(fs.readFileSync(path.join(root, 'home.html'), 'utf8'));
const savedLink = home.querySelector('details.nr-saved > .nr-section-head > a');
assert.ok(savedLink, 'Home has a saved-library link outside the dynamically replaced preview');
const savedURL = new URL(savedLink.getAttribute('href'), site);
assert.equal(savedURL.href, site + '/explore?category=Saved');
const savedURLs = ['/tools/position-size.html', '/tools/margin.html', '/tools/risk-reward.html',
  '/tools/economic-calendar.html', '/tools/basic-calculator.html', '/tools/atr-stop.html', '/tools/market-hours.html'];
const fullSaved = search('', { initialURL: savedURL.href, savedURLs });
assert.equal(fullSaved.activeCategory, 'Saved');
const cleanSavedURLs = savedURLs.map(url => url.replace(/\.html$/, ''));
assert.deepEqual([...fullSaved.links].sort(), [...cleanSavedURLs].sort(), 'all seven legacy saved resources remain visible at clean links');
assert.deepEqual(fullSaved.saved, savedURLs, 'opening the library does not modify saved resources');
const cleanSaved = search('', { initialURL: savedURL.href, savedURLs: cleanSavedURLs });
assert.deepEqual([...cleanSaved.links].sort(), [...cleanSavedURLs].sort(), 'new clean saved resources remain visible');
assert.deepEqual(cleanSaved.saved, cleanSavedURLs, 'opening the library preserves clean saved resources');
const legacyEntry = search('', { initialURL: site + '/explore.html?category=Saved', savedURLs });
assert.deepEqual([...legacyEntry.links].sort(), [...cleanSavedURLs].sort(), 'legacy entry URLs still show saved resources');
const emptySaved = search('', { initialURL: savedURL.href, savedURLs: [] });
assert.equal(emptySaved.activeCategory, 'Saved');
assert.equal(emptySaved.count, 0, 'empty saved filter does not expose unrelated resources');

// Calculator directory: free-only filter composes with search and preserves the complete inventory.
{
  const calculator = fs.readFileSync(path.join(root, 'calculator.html'), 'utf8');
  const dom = new JSDOM(calculator, { runScripts: 'outside-only' });
  const doc = dom.window.document;
  const script = [...doc.scripts].find(s => s.textContent.includes('const tools = ['));
  const cards = () => [...doc.querySelectorAll('#toolsGrid .tool-card')];
  const access = card => card.querySelector('.tool-chip').textContent;
  const allLinks = cards().map(card => card.querySelector('a').getAttribute('href'));
  const freeLinks = cards().filter(card => access(card) === 'Free tool').map(card => card.querySelector('a').getAttribute('href'));
  const checkbox = doc.getElementById('freeOnly');
  const searchInput = doc.getElementById('searchInput');
  const empty = doc.getElementById('toolsEmpty');
  const status = doc.getElementById('countText');
  assert.ok(allLinks.length > freeLinks.length && freeLinks.length > 0);
  assert.ok(doc.getElementById('freeFilter').hidden, 'no inactive checkbox without JavaScript');
  dom.window.eval(script.textContent);
  const links = () => cards().map(card => card.querySelector('a').getAttribute('href'));
  assert.deepEqual(links(), allLinks);
  assert.ok(!doc.getElementById('freeFilter').hidden);
  assert.equal(status.getAttribute('role'), 'status');
  checkbox.click();
  assert.deepEqual(links(), freeLinks);
  assert.ok(cards().every(card => access(card) === 'Free tool'));
  searchInput.value = '  FOREX  ';
  searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  const freeForex = links();
  assert.ok(freeForex.length > 0 && freeForex.length < freeLinks.length);
  assert.ok(freeForex.every(link => freeLinks.includes(link)));
  const searchCalculators = value => {
    searchInput.value = value;
    searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    return links();
  };
  // Direct title matches lead description-only matches, without dropping the latter.
  const marginSearch = searchCalculators('margin');
  assert.equal(marginSearch[0], '/tools/margin');
  assert.ok(marginSearch.includes('/tools/company-screener'), 'description-only match retained');
  const positionSearch = searchCalculators('position');
  assert.equal(positionSearch[0], '/tools/crypto');
  assert.ok(positionSearch.indexOf('/tools/position-size') < positionSearch.indexOf('/edge-radar/audusd/'));
  assert.ok(positionSearch.indexOf('/tools/stock') < positionSearch.indexOf('/edge-radar/audusd/'));
  assert.ok(positionSearch.includes('/edge-radar/audusd/'), 'related market research retained');
  checkbox.click();
  assert.equal(searchCalculators('margin')[0], '/tools/margin', 'ranking also applies with all tools');
  const allPositionSearch = searchCalculators('position');
  assert.ok(allPositionSearch.indexOf('/tools/position-risk-planner') < allPositionSearch.indexOf('/edge-radar/audusd/'));
  checkbox.click();
  assert.deepEqual(searchCalculators('  '), freeLinks, 'empty query retains original directory order');
  const marginResults = searchCalculators('margin forex');
  assert.ok(marginResults.includes('/tools/margin'), 'search terms can appear in reverse order');
  assert.ok(marginResults.every(link => freeLinks.includes(link)), 'multi-term search respects free-only');
  assert.deepEqual(searchCalculators('  FOREX   MARGIN  '), marginResults, 'case and extra spaces do not matter');
  assert.ok(searchCalculators('fibonacci swing').includes('/tools/fibonacci'), 'terms can match different fields');
  assert.deepEqual(searchCalculators('swing fibonacci'), searchCalculators('fibonacci swing'));
  assert.deepEqual(searchCalculators('fibonacci zzqxjv'), [], 'every term must match');
  assert.ok(searchCalculators('EUR/USD').includes('/edge-radar/eurusd/'), 'literal punctuation still matches');
  // The public directory accepts common symbol formats, without losing free-only filtering.
  const pairLinks = freeLinks.filter(link => /^\/edge-radar\/[a-z]{6}\/$/.test(link));
  assert.ok(pairLinks.length > 0, 'market-pair resources exist');
  for (const link of pairLinks) {
    const symbol = link.split('/')[2];
    const base = symbol.slice(0, 3);
    const quote = symbol.slice(3);
    for (const query of [symbol.toUpperCase(), base + '-' + quote, 'radar ' + symbol]) {
      const found = searchCalculators(query);
      assert.ok(found.includes(link), query + ' should find ' + link);
      assert.ok(found.every(url => freeLinks.includes(url)), 'pair search respects free-only');
    }
    assert.ok(searchCalculators(base + '/' + quote).includes(link), 'slash spelling still works');
  }
  // Common market names lead to their specific free USD-quoted research page.
  const marketNames = [
    ['gold', '/edge-radar/xauusd/'], ['silver', '/edge-radar/xagusd/'],
    ['bitcoin', '/edge-radar/btcusd/'], ['ethereum', '/edge-radar/ethusd/']
  ];
  for (const freeOnly of [true, false]) {
    if (checkbox.checked !== freeOnly) checkbox.click();
    for (const [name, url] of marketNames) {
      for (const query of [name, '  ' + name.toUpperCase() + '  ', 'radar ' + name, name + ' usd']) {
        const found = searchCalculators(query);
        assert.ok(found.includes(url), query + ' should find ' + url);
        assert.ok(!freeOnly || found.every(link => freeLinks.includes(link)), 'market-name search respects free-only');
        for (const [other, otherUrl] of marketNames) {
          if (other !== name) assert.ok(!found.includes(otherUrl), 'market-name search does not match unrelated radar');
        }
      }
      assert.deepEqual(searchCalculators(name + ' zzqxjv'), [], 'every term must match');
      assert.ok(!searchCalculators(name + 'zzqxjv').includes(url), 'market name is an exact token');
    }
  }
  // Localized asset names are scoped to the active language; English aliases and symbols still work.
  const localizedCases = [
    ["es","oro","plata","bitcoin","ethereum"],
    ["fr","or","argent","bitcoin","éthereum"],
    ["de","gold","silber","bitcoin","ethereum"],
    ["pt","ouro","prata","bitcoin","ethereum"],
    ["it","oro","argento","bitcoin","ethereum"],
    ["ar","ذهب","فضة","بيتكوين","إيثريوم"],
    ["fa","طلا","نقره","بیت‌کوین","اتریوم"],
    ["tr","altın","gümüş","bitcoin","ethereum"],
    ["ru","золото","серебро","биткоин","эфириум"],
    ["zh-CN","黄金","白银","比特币","以太坊"],
    ["ja","金","銀","ビットコイン","イーサリアム"],
    ["hi","सोना","चांदी","बिटकॉइन","एथेरियम"]
  ];
  const radarLinks = marketNames.map(([, url]) => url);
  const englishOr = searchCalculators('or');
  for (const onlyFree of [false, true]) {
    if (checkbox.checked !== onlyFree) checkbox.click();
    for (const [language, ...names] of localizedCases) {
      dom.window.FynxTranslate = { language };
      for (const [index, name] of names.entries()) {
        for (const query of [name, '  ' + name.toUpperCase() + '  ', 'radar ' + name, name + ' usd']) {
          const found = searchCalculators(query);
          assert.ok(found.includes(radarLinks[index]), language + ' ' + query + ' should find its radar');
          assert.ok(radarLinks.every((url, other) => other === index || !found.includes(url)), 'unrelated radar is excluded');
          assert.ok(!onlyFree || found.every(url => freeLinks.includes(url)), 'localized names respect free-only');
        }
        assert.deepEqual(searchCalculators(name + ' zzqxjv'), [], 'every term must match');
        assert.ok(!searchCalculators(name + 'zzqxjv').includes(radarLinks[index]), 'localized alias is an exact token');
      }
      assert.ok(searchCalculators('EURUSD').includes('/edge-radar/eurusd/'), 'symbols stay searchable');
      assert.ok(searchCalculators('gold').includes(radarLinks[0]), 'English names remain searchable');
    }
  }
  dom.window.FynxTranslate = { language: 'fr' };
  assert.ok(searchCalculators('e\u0301thereum').includes(radarLinks[3]), 'decomposed accent matches');
  dom.window.FynxTranslate = undefined;
  doc.documentElement.lang = 'es';
  assert.ok(searchCalculators('plata').includes(radarLinks[1]), 'document language fallback');
  doc.documentElement.lang = 'en';
  checkbox.click(); // English comparison uses the same all-tools mode as above.
  assert.deepEqual(searchCalculators('or'), englishOr, 'French alias does not change English search');
  checkbox.click(); // Restore free-only for the remaining assertions.
  assert.deepEqual(searchCalculators('eurusd zzqxjv'), [], 'every term must match');
  assert.deepEqual(searchCalculators('eurusd-'), [], 'compact alias is not a substring match');
  assert.deepEqual(searchCalculators('  '), freeLinks, 'whitespace-only search shows the current filter');
  assert.deepEqual(searchCalculators('FOREX'), freeForex);
  checkbox.click();
  assert.ok(freeForex.every(link => links().includes(link)));
  searchInput.value = 'zzqxjv';
  searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.equal(cards().length, 0);
  assert.equal(status.textContent, '0 tools');
  assert.ok(!empty.hidden);
  checkbox.click();
  assert.match(empty.textContent, /turn off Free tools only/);
  searchInput.value = '';
  searchInput.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  assert.deepEqual(links(), freeLinks);
  assert.ok(empty.hidden);
  checkbox.click();
  assert.deepEqual(links(), allLinks);
  dom.window.close();
}

async function verifyStories() {
  const story = { fixture: true, category: 'News & events' };
  // A headline-only same-length neighbor cannot turn on autocorrection.
  assert.strictEqual((await search('qalzop', story)).count, 0, 'a headline must not introduce unrelated substitution');
  const exact = await search('qalzor', story);
  assert.ok(!/No exact match/.test(exact.status));
  assert.deepEqual(exact.titles, ['Qalzor releases a fictional market report']);
  assert.deepEqual(exact.links, [testStoryPath], 'existing current link goes to its canonical route');
  assert.equal(exact.browse, '/intelligence/');

  const saved = await search('qalzor', {...story, category: 'Saved'});
  assert.deepEqual(saved.links, [testStoryPath], 'current saved legacy paths still match');
  assert.deepEqual(saved.saved, [testStoryPath + 'index.html', retiredStoryPath + 'index.html'], 'saved URLs were not rewritten or dropped');

  for (const response of ['offline', 'stalled', '<urlset>', sitemap([testStoryPath], false)]) {
    const result = await search('qalzor', {...story, response});
    assert.equal(result.count, 0);
    assert.match(result.noticeText, /Could not verify/);
    assert.equal(result.browse, '/intelligence/');
  }
  const foreign = await search('qalzor', {...story, response: sitemap(['https://example.invalid' + testStoryPath])});
  assert.equal(foreign.count, 0, 'a different origin cannot establish a valid article');

  console.log('discovery search behaviour checks passed');
}
async function verifyRecentPaths() {
  const cases = [
    ['/tools/atr-stop.html', '/tools/atr-stop', true],
    ['/tools/atr-stop', '/tools/atr-stop', true],
    ['/learn/lessons/risk/index.html', '/learn/lessons/risk/', true],
    ['/markets/forex.html', '/markets/forex', true],
    ['/tools/unknown.html', '/tools/atr-stop', false],
    ['/profile.html', '/profile', false]
  ];
  for (const [pathname, url, shouldRecord] of cases) {
    const dom = new JSDOM('<!doctype html><html><body></body></html>', {
      url: site + pathname, runScripts: 'outside-only'
    });
    const {window} = dom;
    try {
      const key = 'fynx.recent-resources.v1';
      const initial = ['/tools/margin.html', url];
      window.localStorage.setItem(key, JSON.stringify(initial));
      let requests = 0;
      window.fetch = async () => {
        requests++;
        return {ok: true, json: async () => [{url, title: 'Fixture'}]};
      };
      window.eval(code);
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(JSON.parse(window.localStorage.getItem(key)),
        shouldRecord ? [url, '/tools/margin'] : initial, pathname);
      if (pathname === '/profile.html') assert.equal(requests, 0, 'private page never loads the resource index');
    } finally { window.close(); }
  }
  console.log('recent resource clean-path checks passed');
}
async function verifyResourceIndexTitles() {
  const url = '/tools/atr-stop';
  const key = 'fynx.saved-resources.v1';
  for (const title of [undefined, '', '   ', 42]) {
    const dom = new JSDOM('<!doctype html><html><body><div data-workspace-saved></div></body></html>', {
      url: site + '/home', runScripts: 'outside-only'
    });
    const {window} = dom;
    try {
      window.localStorage.setItem(key, JSON.stringify([url]));
      let requests = 0;
      window.fetch = async () => ({
        ok: true, json: async () => [{url, title: ++requests === 1 ? title : 'ATR Stop-Loss Calculator'}]
      });
      window.eval(code);
      await new Promise(resolve => setImmediate(resolve));
      const host = window.document.querySelector('[data-workspace-saved]');
      assert.equal(host.querySelector('a'), null, 'invalid title must not render an unnamed link');
      assert.match(host.textContent, /could not be loaded/);
      assert.equal(window.localStorage.getItem(key), JSON.stringify([url]));
      const retry = host.querySelector('button');
      assert.ok(retry, 'invalid index remains retryable');
      retry.click();
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(host.querySelector('a').textContent, 'ATR Stop-Loss Calculator');
      assert.equal(host.querySelector('a').getAttribute('href'), url);
      assert.equal(requests, 2);
    } finally { window.close(); }
  }
  console.log('resource index title and retry checks passed');
}
verifyStories().then(verifyRecentPaths).then(verifyResourceIndexTitles).catch(error => { console.error(error); process.exitCode = 1; });
