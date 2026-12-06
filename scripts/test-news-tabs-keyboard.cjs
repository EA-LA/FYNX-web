'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');


// Public market-news navigation must reflow without hiding destinations and
// expose the active page consistently across the three standalone tools.
for (const current of ['heatmap.html', 'sentiment.html', 'challenges.html']) {
  const source = fs.readFileSync(path.join(__dirname, '..', 'news', current), 'utf8');
  const nav = source.match(/<div class="tabs-inner" role="navigation" aria-label="Market news sections">([\s\S]*?)<\/div>/);
  assert.ok(nav, 'Market news navigation must have an accessible name');
  assert.deepEqual([...nav[1].matchAll(/href="([^"]+)"/g)].map(match => match[1]),
    ['news.html', 'heatmap.html', 'sentiment.html', 'challenges.html']);
  assert.ok(nav[1].includes(`class="tab active" href="${current}" aria-current="page"`), current + ": active link must match the current page");
  assert.equal((nav[1].match(/aria-current="page"/g) || []).length, 1);
  assert.equal((nav[1].match(/<i[^>]*aria-hidden="true"/g) || []).length, 4);
  assert.match(source, /\.tabs-inner\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(source, /\.tab\s*\{[^}]*min-height:\s*44px/);
  assert.match(source, /\.tab span\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(source, /\.tab:focus-visible\s*\{[^}]*outline:\s*2px solid currentColor/);
  assert.match(source, /@media \(max-width: 700px\)\s*\{[\s\S]*?\.tabs-inner\s*\{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/);
  assert.match(source, /@media \(max-width: 700px\)\s*\{[\s\S]*?\.tabs\s*\{\s*position:\s*static/);
  console.log(current + ': navigation destinations, current page, responsive styles and focus passed');
}

const html = fs.readFileSync(path.join(__dirname, '..', 'news.html'), 'utf8');
const ids = ['feed', 'macro', 'markets', 'analysis', 'positioning'];

for (const id of ids) {
  assert.match(html, new RegExp('<button[^>]+role="tab"[^>]+id="news-tab-' + id + '"[^>]+aria-controls="news-panel-' + id + '"[^>]+data-news-tab="' + id + '"'));
  assert.match(html, new RegExp('<div[^>]+id="news-panel-' + id + '"[^>]+role="tabpanel"[^>]+aria-labelledby="news-tab-' + id + '"[^>]+data-news-panel="' + id + '"'));
}
for (const id of ids.slice(1)) {
  assert.match(html, new RegExp('<div[^>]+data-news-panel="' + id + '"[^>]+hidden>'));
}

const match = html.match(/<script>\s*(const isLightTheme[\s\S]*?)<\/script>/);
assert.ok(match, 'News tab controller should be present');
const { JSDOM } = require('jsdom');
const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/news.html', runScripts: 'outside-only' });
const { window } = dom;
const { document } = window;
const tabs = ids.map(id => document.getElementById('news-tab-' + id));
const panels = ids.map(id => document.getElementById('news-panel-' + id));

// Match the browser: the inline controller runs before the deferred shared loader.
// Both must run so bubbling keyboard events catch duplicate navigation handlers.
document.documentElement.dataset.theme = 'dark';
window.eval(match[1]);
window.eval(fs.readFileSync(path.join(__dirname, '..', 'assets/js/module-loader.js'), 'utf8'));

function expectActive(id) {
  const index = ids.indexOf(id);
  tabs.forEach((tab, i) => {
    assert.equal(tab.getAttribute('aria-selected'), i === index ? 'true' : 'false');
    assert.equal(tab.tabIndex, i === index ? 0 : -1);
    assert.equal(panels[i].hidden, i !== index);
    assert.equal(panels[i].getAttribute('aria-hidden'), i === index ? 'false' : 'true');
  });
}

try {
  expectActive('feed');
  tabs[0].focus();
  for (const [key, expected] of [['ArrowRight', 'macro'], ['End', 'positioning'], ['ArrowRight', 'feed'], ['ArrowLeft', 'positioning'], ['Home', 'feed']]) {
    const previousHistoryLength = window.history.length;
    const event = new window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    document.activeElement.dispatchEvent(event);
    assert.equal(event.defaultPrevented, true);
    assert.equal(document.activeElement.dataset.newsTab, expected, key + ' must move exactly once');
    expectActive(expected);
    assert.equal(new URL(window.location.href).searchParams.get('section'), expected, 'Keyboard navigation must update the shareable route');
    assert.equal(window.history.length, previousHistoryLength + 1, 'Each navigation should create exactly one history entry');
  }
  const tab = new window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
  document.activeElement.dispatchEvent(tab);
  assert.equal(tab.defaultPrevented, false, 'Tab must retain native browser behavior');
  tabs[3].click();
  expectActive('analysis');
  assert.equal(new URL(window.location.href).searchParams.get('section'), 'analysis');
  window.history.replaceState(null, '', '?section=macro&tool=%2Ftools%2Feconomic-indicators-heatmap.html');
  window.dispatchEvent(new window.PopStateEvent('popstate'));
  expectActive('macro');
  assert.equal(document.body.classList.contains('dark-mode'), true);
  console.log('News tabs: integrated keyboard navigation, route history, focus, and panel visibility passed');
} finally {
  // Drain queued DOM mutations before disposing the browser-like document.
  setImmediate(() => window.close());
}

// Practice Challenges uses two independent sets of native filter buttons,
// not tabs. The visual selection and accessible state must agree.
{
  const challengesHtml = fs.readFileSync(path.join(__dirname, '..', 'news/challenges.html'), 'utf8');
  const controller = [...challengesHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(source => source.includes('function setStatusFilter('));
  assert.ok(controller, 'Challenge filter controller should be present');
  const { window: challengesWin } = new JSDOM(challengesHtml, {
    url: 'https://www.fynxfinanceworld.com/news/challenges.html', runScripts: 'outside-only'
  });
  const doc = challengesWin.document;
  const completion = doc.querySelector('#statusFilters[role=group][aria-label="Completion status"]');
  const market = doc.querySelector('#categoryFilters[role=group][aria-label="Trading market"]');
  const live = doc.querySelector('#challengeFilterStatus[role=status][aria-atomic=true]');
  const cardCount = () => doc.querySelectorAll('#challengeGrid article').length;
  const expectSelection = (group, field, selected) => {
    assert.ok(group, field + ' filter group must have an accessible name');
    for (const button of group.querySelectorAll('button')) {
      assert.equal(button.getAttribute('aria-controls'), 'challengeGrid');
      const active = button.dataset[field] === selected;
      assert.equal(button.classList.contains('active'), active);
      assert.equal(button.getAttribute('aria-pressed'), String(active));
    }
  };
  try {
    assert.ok(live, 'Provide a live count where filtering updates the results');
    expectSelection(completion, 'status', 'all');
    expectSelection(market, 'category', 'all');
    challengesWin.eval(controller);
    assert.equal(live.textContent, '8 matching challenges.');
    assert.equal(cardCount(), 8);

    const forex = market.querySelector('[data-category=forex]');
    forex.focus();
    forex.click();
    expectSelection(completion, 'status', 'all');
    expectSelection(market, 'category', 'forex');
    assert.equal(cardCount(), 2);
    assert.equal(live.textContent, '2 matching challenges.');
    assert.equal(doc.activeElement, forex);

    const completed = completion.querySelector('[data-status=completed]');
    completed.focus();
    completed.click();
    expectSelection(completion, 'status', 'completed');
    expectSelection(market, 'category', 'forex');
    assert.equal(cardCount(), 0);
    assert.equal(live.textContent, 'No matching challenges.');
    assert.ok(doc.getElementById('emptyState').classList.contains('show'));
    assert.equal(doc.activeElement, completed);

    completion.querySelector('[data-status=active]').click();
    market.querySelector('[data-category=stocks]').click();
    expectSelection(completion, 'status', 'active');
    expectSelection(market, 'category', 'stocks');
    assert.equal(cardCount(), 1);
    assert.equal(live.textContent, '1 matching challenge.');
    assert.equal(challengesWin.localStorage.getItem('fynx_challenges_state_v1'), null);
    // Card actions and shared-account redraws replace the button nodes.
    const cardAction = action => doc.querySelector('#challengeGrid [data-id="stocks-1"][data-action="' + action + '"]');
    const all = completion.querySelector('[data-status=all]');
    const active = completion.querySelector('[data-status=active]');
    all.click();
    const originalDone = cardAction('done');
    originalDone.focus();
    originalDone.click();
    assert.notEqual(cardAction('done'), originalDone);
    assert.equal(doc.activeElement, cardAction('done'));
    assert.equal(doc.getElementById('completedCount').textContent, '1');
    cardAction('reset').focus();
    cardAction('reset').click();
    assert.equal(doc.activeElement, cardAction('reset'));
    assert.equal(doc.getElementById('completedCount').textContent, '0');

    active.click();
    cardAction('done').focus();
    cardAction('done').click();
    assert.equal(cardCount(), 0);
    assert.equal(doc.activeElement, active);
    completed.click();
    cardAction('reset').focus();
    cardAction('reset').click();
    assert.equal(cardCount(), 0);
    assert.equal(doc.activeElement, completed);

    all.click();
    cardAction('done').focus();
    challengesWin.eval('renderChallenges()');
    assert.equal(doc.activeElement, cardAction('done'), 'background redraw must restore the focused action');
    forex.focus();
    cardAction('done').click();
    assert.equal(doc.activeElement, forex, 'an unfocused action must not steal focus');
    cardAction('reset').click();
    assert.equal(doc.getElementById('completedCount').textContent, '0');
    console.log('Practice Challenges: accessible filter state, result totals, keyboard focus and read-only filtering passed');
  } finally {
    setImmediate(() => challengesWin.close());
  }
}


// The free practice page must remain usable when guest browser storage is
// denied or full, and must accurately describe session-only progress.
{
  const html = fs.readFileSync(path.join(__dirname, '..', 'news/challenges.html'), 'utf8');
  const controller = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(source => source.includes('function setStatusFilter('));
  for (const mode of ['denied', 'full', 'working']) {
    const { window: win } = new JSDOM(html, {
      url: 'https://www.fynxfinanceworld.com/news/challenges.html', runScripts: 'outside-only'
    });
    const doc = win.document;
    const key = 'fynx_challenges_state_v1';
    try {
      if (mode === 'denied') {
        Object.defineProperty(win, 'localStorage', {
          configurable: true,
          get() { throw new win.DOMException('Blocked', 'SecurityError'); }
        });
      } else {
        win.localStorage.setItem(key, JSON.stringify([{ id: 'fx-1', progress: 42, completed: false }]));
        if (mode === 'full') {
          win.Storage.prototype.setItem = function () {
            throw new win.DOMException('Full', 'QuotaExceededError');
          };
        }
      }
      win.eval(controller);
      assert.equal(doc.querySelectorAll('#challengeGrid article').length, 8);
      if (mode !== 'denied') {
        assert.match(doc.querySelector('#challengeGrid article').textContent, /42%/);
      }
      const status = doc.getElementById('challengeSyncStatus');
      if (mode === 'denied') assert.match(status.textContent, /lost when you reload/);
      doc.querySelector('[data-action="done"][data-id="fx-1"]').click();
      assert.equal(doc.getElementById('completedCount').textContent, '1');
      assert.match(doc.querySelector('#challengeGrid article').textContent, /Completed successfully/);
      doc.querySelector('#categoryFilters [data-category="forex"]').click();
      assert.equal(doc.querySelectorAll('#challengeGrid article').length, 2);
      assert.equal(doc.getElementById('completedCount').textContent, '1');
      if (mode === 'working') {
        assert.match(status.textContent, /stays in this browser/);
        assert.equal(JSON.parse(win.localStorage.getItem(key))[0].completed, true);
      } else {
        assert.match(status.textContent, /lost when you reload/);
        if (mode === 'full') assert.equal(JSON.parse(win.localStorage.getItem(key))[0].progress, 42);
      }
      doc.querySelector('[data-action="reset"][data-id="fx-1"]').click();
      assert.equal(doc.getElementById('completedCount').textContent, '0');
      assert.match(doc.querySelector('#challengeGrid article').textContent, /0%/);
    } finally {
      setImmediate(() => win.close());
    }
  }
  console.log('Practice Challenges: guest storage denial, quota failure and normal persistence passed');
}


// Public heatmap: defer hidden third-party widgets and preserve selection and theme.
function checkHeatmapEmbeds(source, assert) {
  const script = source.match(/<script>\s*(const THEME_KEY = "fynx_theme";[\s\S]*?)<\/script>/);
  assert.ok(script, 'Heatmap controller exists');
  const keys = ['stocks','crypto','forex','etf'];
  const ids = ['tv-stock-heatmap','tv-crypto-heatmap','tv-forex-cross','tv-etf-heatmap'];
  const nodes = new Map(), listeners = {}, windowListeners = {}, timers = new Map();
  const created = [];
  let nextTimer = 0, observeTheme;
  function node() {
    const classes = new Set(), attributes = new Map();
    return {style:{}, dataset:{}, textContent:'', classList:{
      add:k=>classes.add(k), remove:k=>classes.delete(k), contains:k=>classes.has(k),
      toggle(k,on){if(on)classes.add(k);else classes.delete(k);}
    }, setAttribute:(k,v)=>attributes.set(k,v), getAttribute:k=>attributes.get(k),
    replaceChildren(frame){this.frame=frame;created.push(frame);}};
  }
  const buttons = keys.map(view=>Object.assign(node(),{dataset:{view}}));
  for (const id of [...ids,...keys.map(k=>k+'Panel'),'currentViewLabel','themeStatus','viewButtons']) nodes.set(id,node());
  nodes.get('viewButtons').addEventListener=(name,fn)=>{listeners[name]=fn;};
  const body=node();
  const doc={body,getElementById:id=>nodes.get(id),querySelectorAll:()=>buttons,createElement:()=>node()};
  const win={FynxPreferences:{getItem:()=>null},addEventListener:(name,fn)=>{windowListeners[name]=fn;}};
  function Observer(fn){observeTheme=fn;this.observe=()=>{};}
  const setTimer=fn=>{const id=++nextTimer;timers.set(id,fn);return id;};
  const clearTimer=id=>timers.delete(id);
  new Function('document','window','MutationObserver','setTimeout','clearTimeout',script[1])(doc,win,Observer,setTimer,clearTimer);
  function selected(view) {
    for (const button of buttons) {
      assert.equal(button.getAttribute('aria-pressed'),String(button.dataset.view===view));
      assert.equal(button.classList.contains('active'),button.dataset.view===view);
      assert.equal(nodes.get(button.dataset.view+'Panel').style.display,button.dataset.view===view?'block':'none');
    }
  }
  function click(view){listeners.click({target:{closest:()=>buttons.find(b=>b.dataset.view===view)||{dataset:{view}}}});}
  function flush(){const queued=[...timers.values()];timers.clear();queued.forEach(fn=>fn());}
  assert.equal(created.length,1,'Only the visible stock widget should initialize');
  assert.ok(nodes.get(ids[0]).frame.srcdoc.includes('embed-widget-stock-heatmap.js'));
  selected('stocks');
  click('crypto');assert.equal(created.length,2);selected('crypto');
  const crypto=nodes.get(ids[1]).frame;
  click('crypto');assert.equal(created.length,2);assert.equal(nodes.get(ids[1]).frame,crypto);
  click('stocks');assert.equal(created.length,2);selected('stocks');
  body.classList.add('dark-mode');observeTheme();flush();
  assert.equal(created.length,3,'Only visible widget should rebuild on theme change');
  assert.ok(nodes.get(ids[0]).frame.srcdoc.includes('"theme":"dark"'));
  assert.equal(nodes.get(ids[1]).frame,crypto,'Hidden widget must not rebuild yet');
  click('crypto');assert.equal(created.length,4);selected('crypto');
  assert.ok(nodes.get(ids[1]).frame.srcdoc.includes('"colorTheme":"dark"'));
  click('forex');click('etf');assert.equal(created.length,6);selected('etf');
  assert.ok(nodes.get(ids[2]).frame.srcdoc.includes('embed-widget-forex-cross-rates.js'));
  assert.ok(nodes.get(ids[3]).frame.srcdoc.includes('embed-widget-etf-heatmap.js'));
  click('invalid');assert.equal(created.length,6);selected('etf');
  windowListeners.storage({key:'fynx_theme',newValue:'light'});flush();
  assert.equal(created.length,7);assert.ok(nodes.get(ids[3]).frame.srcdoc.includes('"theme":"light"'));
  observeTheme();flush();assert.equal(created.length,7,'Unchanged theme must not reload a widget');
  assert.match(source,/id="viewButtons" role="group" aria-label="Heatmap market"/);
  for (const key of keys) assert.match(source,new RegExp('data-view="'+key+'" aria-pressed="'+(key==='stocks')+'" aria-controls="'+key+'Panel"'));
}
checkHeatmapEmbeds(fs.readFileSync(path.join(__dirname, '..', 'news', 'heatmap.html'), 'utf8'), assert);
console.log('Market heatmap: deferred embeds, per-panel theme refresh and accessible selection passed');
