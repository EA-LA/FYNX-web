'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/partners-directory.js'), 'utf8');

function node(id = '') {
  const events = {}, attributes = {}, scrolls = [];
  const element = {
    id, hidden: false, value: '', textContent: '', dataset: {}, href: '', scrolls,
    classList: { values: new Set(), toggle(name, enabled) {
      if (enabled) this.values.add(name); else this.values.delete(name);
    } },
    setAttribute(name, value) { attributes[name] = value; },
    getAttribute(name) { return attributes[name] ?? null; },
    removeAttribute(name) { delete attributes[name]; },
    addEventListener(type, listener) { (events[type] ||= []).push(listener); },
    dispatch(type, { detail = 1, button = 0, ...modifiers } = {}) { const event = { detail, button, prevented: false, ...modifiers, preventDefault() { this.prevented = true; } }; (events[type] || []).forEach(fn => fn(event)); return event; },
    scrollIntoView(options) { scrolls.push(options); },
    focus(options) { this.focused = true; this.focusOptions = options; },
    hasAttribute(name) { return Object.prototype.hasOwnProperty.call(attributes, name); },
    querySelector(selector) { return selector === 'h2' ? (this.heading || null) : null; },
    querySelectorAll() { return []; },
    closest() { return this.resultContainer || null; },
    contains(other) { return other === this || other?.resultContainer === this; }
  };
  return element;
}
function setup({ reducedMotion = false, hash = '' } = {}) {
  const sections = ['funded', 'brokers', 'trading-tools'].map(id => node(id));
  sections.forEach(section => { section.heading = node(); section.heading.resultContainer = section; });
  const cards = sections.map((section, i) => {
    const card = node(); card.resultContainer = section;
    const values = [
      ['FTMO', 'Funded Platform', 'Evaluation and funded account pathways.'],
      ['IC Markets', 'Broker', 'Forex, indices, and CFD market access.'],
      ['Tradezella', 'Trading Tool', 'Trading journal and analytics.']
    ][i];
    card.textContent = [...values, 'FYNX may earn a commission from some partner links.'].join(' ');
    card.querySelectorAll = selector => selector === 'h3, .partner-category, p' ? values.map(textContent => ({ textContent })) : [];
    section.querySelectorAll = selector => selector === '.partner-card' ? [card] : [];
    return card;
  });
  const links = ['all', ...sections.map(s => s.id)].map(id => {
    const link = node(); link.dataset.partnerCategory = id; link.setAttribute('href', '#' + id); return link;
  });
  const elements = {
    partnerSearch: node(), clearPartnerSearch: node(), partnerResultCount: node(),
    partnerEmpty: node(), resetPartnerFilters: node(), all: node('all')
  };
  for (const section of sections) elements[section.id] = section;
  elements.all.heading = sections[0].heading;
  elements.partnerEmpty.heading = node();
  elements.partnerEmpty.heading.resultContainer = elements.partnerEmpty;
  elements.resetPartnerFilters.resultContainer = elements.partnerEmpty;
  const location = { hash, pathname: '/partners.html', search: '' };
  const history = {
    paths: [],
    pushState(state, title, next) { this.paths.push(next); location.hash = '#' + next.split('#')[1]; },
    replaceState(state, title, next) { this.paths.push(next); location.hash = '#' + next.split('#')[1]; }
  };
  const events = {};
  const frames = [];
  const window = {
    requestAnimationFrame(fn) { frames.push(fn); },
    matchMedia: () => ({ matches: reducedMotion }),
    addEventListener(type, fn) { (events[type] ||= []).push(fn); }
  };
  const body = node('body');
  const document = {
    body, activeElement: body,
    getElementById(id) { return elements[id] || null; },
    querySelectorAll(selector) {
      if (selector === '.partner-section') return sections;
      if (selector === '[data-partner-category]') return links;
      return [];
    }
  };
  elements.partnerSearch.focus = () => { document.activeElement = elements.partnerSearch; };
  vm.runInNewContext(source, { document, window, history, location }, { filename: 'partners-directory.js' });
  function click(category, detail = 1, modifiers = {}) { return links.find(link => link.dataset.partnerCategory === category).dispatch('click', { detail, ...modifiers }); }
  function totalScrolls() { return [...sections, elements.all, elements.partnerEmpty].reduce((n, el) => n + el.scrolls.length, 0); }
  function navigate(hash, type = 'popstate') { location.hash = hash; for (const fn of events[type]) fn(); }
  function flushFrames() { for (const fn of frames.splice(0)) fn(); }
  return { sections, cards, links, elements, location, history, window, events, click, totalScrolls, document, navigate, flushFrames };
}

test('selecting a platform category reveals its cards and preserves the shareable hash', () => {
  const app = setup();
  const event = app.click('brokers');
  assert.equal(event.prevented, true);
  assert.equal(app.location.hash, '#brokers');
  assert.equal(app.sections[1].hidden, false);
  assert.equal(app.sections[0].hidden, true);
  assert.equal(app.sections[1].scrolls.length, 1);
  assert.equal(app.sections[1].scrolls[0].block, 'start');
  assert.equal(app.sections[1].scrolls[0].behavior, 'smooth');
  assert.equal(app.totalScrolls(), 1);
  assert.equal(app.elements.partnerResultCount.textContent, '1 platform');
});

test('reduced-motion users do not receive animated scrolling', () => {
  const app = setup({ reducedMotion: true });
  app.click('funded');
  assert.equal(app.sections[0].scrolls[0].behavior, 'auto');
});

test('all-platforms filter navigates to the beginning of results', () => {
  const app = setup({ hash: '#brokers' });
  app.click('all');
  assert.equal(app.location.hash, '#all');
  assert.equal(app.elements.all.scrolls.length, 1);
  assert.equal(app.elements.partnerResultCount.textContent, '3 platforms');
});

test('when a search has no matches, category selection reveals the empty-state recovery', () => {
  const app = setup();
  app.elements.partnerSearch.value = 'not a listed platform';
  app.elements.partnerSearch.dispatch('input');
  app.click('funded');
  assert.equal(app.elements.partnerEmpty.hidden, false);
  assert.equal(app.elements.partnerEmpty.scrolls.length, 1);
  assert.equal(app.sections[0].scrolls.length, 0);
});

test('typing, hash changes, and browser history do not unexpectedly move the viewport', () => {
  const app = setup();
  app.elements.partnerSearch.value = 'FTMO';
  app.elements.partnerSearch.dispatch('input');
  app.location.hash = '#funded';
  for (const fn of app.events.popstate) fn();
  for (const fn of app.events.hashchange) fn();
  assert.equal(app.totalScrolls(), 0);
});

test('keyboard category activation focuses the visible results heading without a second scroll', () => {
  const app = setup();
  app.click('brokers', 0);
  const heading = app.sections[1].heading;
  assert.equal(heading.focused, true);
  assert.equal(heading.getAttribute('tabindex'), '-1');
  assert.equal(heading.focusOptions.preventScroll, true);
  assert.equal(app.sections[1].scrolls.length, 1);
});

test('pointer navigation never steals keyboard focus', () => {
  const app = setup();
  app.click('funded', 1);
  assert.equal(app.sections[0].heading.focused, undefined);
  assert.equal(app.sections[0].scrolls.length, 1);
});

test('keyboard navigation to empty results focuses the recovery heading', () => {
  const app = setup();
  app.elements.partnerSearch.value = 'not listed';
  app.elements.partnerSearch.dispatch('input');
  app.click('trading-tools', 0);
  assert.equal(app.elements.partnerEmpty.heading.focused, true);
  assert.equal(app.elements.partnerEmpty.scrolls.length, 1);
});

test('keyboard navigation to all platforms focuses the first visible section heading', () => {
  const app = setup({ hash: '#brokers' });
  app.click('all', 0);
  assert.equal(app.sections[0].heading.focused, true);
  assert.equal(app.elements.all.scrolls.length, 1);
});

test('modified or non-primary category clicks retain native link behavior', () => {
  for (const modifiers of [{metaKey:true},{ctrlKey:true},{shiftKey:true},{altKey:true},{button:1},{defaultPrevented:true}]) {
    const app = setup({ hash: '#funded' });
    const event = app.click('brokers', 1, modifiers);
    assert.equal(event.prevented, false);
    assert.equal(app.location.hash, '#funded');
    assert.equal(app.history.paths.length, 0);
    assert.equal(app.totalScrolls(), 0);
  }
});

test('all-platforms keyboard navigation focuses the first matching visible heading', () => {
  const app = setup({ hash: '#funded' });
  app.elements.partnerSearch.value = 'IC Markets';
  app.elements.partnerSearch.dispatch('input');
  app.click('all', 0);
  assert.equal(app.sections[0].hidden, true);
  assert.equal(app.sections[1].hidden, false);
  assert.equal(app.sections[0].heading.focused, undefined);
  assert.equal(app.sections[1].heading.focused, true);
  assert.equal(app.elements.all.scrolls.length, 1);
});

test('search ignores recurring disclosure text but keeps useful metadata searchable', () => {
  const app = setup();
  const { partnerSearch, partnerResultCount, partnerEmpty } = app.elements;
  for (const [term, expected] of [['commission', -1], ['forex', 1], ['broker', 1], ['FTMO', 0]]) {
    partnerSearch.value = term;
    partnerSearch.dispatch('input');
    assert.deepEqual(app.cards.map(card => !card.hidden), app.cards.map((_, i) => i === expected));
    assert.equal(partnerResultCount.textContent, expected < 0 ? '0 platforms found' : '1 platform found');
    assert.equal(partnerEmpty.hidden, expected >= 0);
  }
});

test('search accepts mixed case and extra spaces within a platform name', () => {
  const app = setup({ hash: '#brokers' });
  app.elements.partnerSearch.value = '  iC   MARKETS  ';
  app.elements.partnerSearch.dispatch('input');
  assert.deepEqual(app.cards.map(card => card.hidden), [true, false, true]);
  app.elements.clearPartnerSearch.dispatch('click');
  assert.equal(app.elements.partnerSearch.value, '');
  assert.equal(app.location.hash, '#brokers');
  assert.equal(app.elements.partnerResultCount.textContent, '1 platform');
});

test('multiword searches match across platform name, category and description in any order', () => {
  const app = setup();
  for (const query of ['forex broker', 'broker forex', 'IC Markets CFD', 'journal Tradezella', 'FTMO evaluation']) {
    app.elements.partnerSearch.value = query;
    app.elements.partnerSearch.dispatch('input');
    const expected = query.includes('Tradezella') ? 2 : query.includes('FTMO') ? 0 : 1;
    assert.deepEqual(app.cards.map(card => !card.hidden), app.cards.map((_, i) => i === expected));
  }
});
test('multiword search still requires every word, respects category and excludes disclosures', () => {
  const app = setup({ hash: '#funded' });
  for (const query of ['forex broker', 'FTMO commission', 'FTMO nonexistent']) {
    app.elements.partnerSearch.value = query;
    app.elements.partnerSearch.dispatch('input');
    assert.equal(app.elements.partnerEmpty.hidden, false);
    assert.equal(app.elements.partnerResultCount.textContent, '0 platforms found');
  }
});

test('reselecting a category reveals results without adding duplicate history entries', () => {
  const app = setup({ hash: '#funded' });
  app.click('funded');
  app.click('funded', 0);
  assert.deepEqual(app.history.paths, []);
  assert.equal(app.sections[0].scrolls.length, 2);
  assert.equal(app.sections[0].heading.focused, true);
  app.click('brokers');
  app.click('brokers');
  assert.deepEqual(app.history.paths, ['#brokers']);
  assert.equal(app.location.hash, '#brokers');
  assert.equal(app.sections[1].scrolls.length, 2);
});

test('reselecting a category with no matches still reveals and focuses recovery', () => {
  const app = setup({ hash: '#funded' });
  app.elements.partnerSearch.value = 'not listed';
  app.elements.partnerSearch.dispatch('input');
  app.click('funded', 0);
  assert.deepEqual(app.history.paths, []);
  assert.equal(app.elements.partnerEmpty.scrolls.length, 1);
  assert.equal(app.elements.partnerEmpty.heading.focused, true);
});

test('history recovers focus after a heading or card is hidden by the new category', () => {
  for (const type of ['popstate', 'hashchange']) {
    for (const target of ['heading', 'card']) {
      const app = setup({ hash: '#funded' });
      app.document.activeElement = target === 'heading' ? app.sections[0].heading : app.cards[0];
      app.navigate('#brokers', type);
      assert.equal(app.sections[0].hidden, true);
      // Simulate native fragment navigation resetting focus to the body.
      app.document.activeElement = app.document.body;
      app.flushFrames();
      assert.equal(app.document.activeElement, app.elements.partnerSearch);
      assert.equal(app.totalScrolls(), 0);
    }
  }
});

test('history recovers focus from a disappearing empty-results control', () => {
  const app = setup({ hash: '#funded' });
  app.elements.partnerSearch.value = 'IC Markets';
  app.elements.partnerSearch.dispatch('input');
  assert.equal(app.elements.partnerEmpty.hidden, false);
  app.document.activeElement = app.elements.resetPartnerFilters;
  app.navigate('#brokers');
  app.flushFrames();
  assert.equal(app.elements.partnerEmpty.hidden, true);
  assert.equal(app.document.activeElement, app.elements.partnerSearch);
});

test('history preserves focus on visible results and unrelated controls', () => {
  for (const target of ['card', 'category', 'search']) {
    const app = setup();
    const active = target === 'card' ? app.cards[1] : target === 'category' ? app.links[0] : app.elements.partnerSearch;
    app.document.activeElement = active;
    app.navigate('#brokers');
    app.flushFrames();
    assert.equal(app.document.activeElement, active);
  }
});

test('deferred focus recovery never overrides a newly focused control or a restored result', () => {
  const app = setup({ hash: '#funded' });
  app.document.activeElement = app.cards[0];
  app.navigate('#brokers');
  app.document.activeElement = app.links[2];
  app.flushFrames();
  assert.equal(app.document.activeElement, app.links[2]);
  app.navigate('#funded');
  app.document.activeElement = app.cards[0];
  app.navigate('#brokers');
  app.document.activeElement = app.document.body;
  app.navigate('#funded');
  app.flushFrames();
  assert.equal(app.sections[0].hidden, false);
  assert.equal(app.document.activeElement, app.document.body);
});
