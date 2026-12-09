#!/usr/bin/env node
// [site-qa] run 80: market glossary terms have stable anchors and Trading Glossary results open on them.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const markets = ['stocks', 'funds', 'futures', 'options', 'forex', 'crypto', 'indices', 'bonds', 'economy'];
const pages = {};

(async () => {
  for (const m of markets) {
    const file = path.join(root, 'learn', `${m}-glossary.html`);
    const html = fs.readFileSync(file, 'utf8');
    pages[`/learn/${m}-glossary`] = html;
    // Static markup (what search fetches): every term has a unique id derived from its name.
    const doc = new JSDOM(html).window.document;
    const terms = [...doc.querySelectorAll('.glossary article.term')];
    assert.ok(terms.length >= 5, `${m}: static terms present`);
    const ids = terms.map(t => t.id);
    terms.forEach(t => assert.equal(t.id, 'term-' + slug(t.querySelector('strong').textContent), `${m}: id matches term`));
    assert.equal(new Set(ids).size, ids.length, `${m}: ids are unique`);
    // Rendered page (inline script re-renders the list): ids survive and the #hash target exists.
    const first = ids[0];
    const dom = new JSDOM(html, { url: `https://www.fynxfinanceworld.com/learn/${m}-glossary.html#${first}`, runScripts: 'dangerously', pretendToBeVisual: true });
    await new Promise(r => dom.window.addEventListener('load', r));
    const rendered = [...dom.window.document.querySelectorAll('.glossary article.term')];
    assert.ok(rendered.length >= terms.length, `${m}: rendered terms`);
    rendered.forEach(t => assert.equal(t.id, 'term-' + slug(t.querySelector('strong').textContent), `${m}: rendered id matches term`));
    assert.ok(dom.window.document.getElementById(first), `${m}: #${first} exists after render`);
    dom.window.close();
  }

  // Trading Glossary market results link to the term anchor.
  const html = fs.readFileSync(path.join(root, 'trading-glossary.html'), 'utf8');
  const code = fs.readFileSync(path.join(root, 'assets/js/glossary-search.js'), 'utf8');
  const dom = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/trading-glossary.html', runScripts: 'outside-only' });
  dom.window.fetch = href => Promise.resolve({ ok: true, text: async () => pages[href] || '' });
  dom.window.matchMedia = () => ({ matches: false });
  dom.window.eval(code);
  const doc = dom.window.document;
  const input = doc.getElementById('glossarySearch');
  input.value = 'theta';
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0));
  const link = [...doc.querySelectorAll('[data-glossary-more] a')].find(a => a.textContent === 'Theta');
  assert.ok(link, 'Theta result shown');
  assert.equal(link.getAttribute('href'), '/learn/options-glossary#term-theta');
  dom.window.close();
  // Use deterministic synthetic market definitions to exercise the eight-result preview.
  const broad = new JSDOM(html, { url: 'https://www.fynxfinanceworld.com/trading-glossary.html', runScripts: 'outside-only' });
  const win = broad.window;
  let fetches = 0;
  win.fetch = href => {
    fetches++;
    const market = href.split('/').pop().replace(/-glossary(?:\.html)?$/, '');
    return Promise.resolve({ ok: true, text: async () => `<div class="glossary"><article class="term" id="term-${market}-one"><strong>Fixtureterm ${market} one</strong><p>Definition unique-${market}.</p></article><article class="term" id="term-${market}-two"><strong>Fixtureterm ${market} two</strong><p>Another definition.</p></article></div>` });
  };
  win.matchMedia = () => ({ matches: false });
  win.eval(code);
  const d = win.document;
  const search = d.getElementById('glossarySearch');
  const topic = d.getElementById('glossaryTopic');
  const toggle = d.querySelector('[data-glossary-more-toggle]');
  const note = d.querySelector('[data-glossary-more-note]');
  const links = () => [...d.querySelectorAll('#glossary-market-results a')];
  const query = value => { search.value = value; search.dispatchEvent(new win.Event('input', { bubbles: true })); };
  query('fixtureterm');
  for (let i = 0; i < 6; i++) await new Promise(r => setTimeout(r, 0));
  assert.equal(links().length, 8, 'preview remains bounded');
  assert.equal(toggle.hidden, false);
  assert.equal(toggle.getAttribute('aria-controls'), 'glossary-market-results');
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  assert.match(note.textContent, /Showing 8 of 18/);
  toggle.focus();
  toggle.click();
  assert.equal(links().length, 18, 'all matching results are reachable');
  assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(d.activeElement, toggle, 'toggle retains focus');
  assert.equal(new Set(links().map(a => a.getAttribute('href'))).size, 18);
  assert.match(note.textContent, /Showing all 18/);
  toggle.click();
  assert.equal(links().length, 8);
  assert.equal(toggle.getAttribute('aria-expanded'), 'false');
  toggle.click();
  query('FIXTURETERM ');
  assert.equal(links().length, 18, 'equivalent query retains expansion');
  query('unique-stocks');
  assert.equal(links().length, 1);
  assert.equal(toggle.hidden, true);
  query('fixtureterm');
  assert.equal(links().length, 8, 'new query starts with preview');
  toggle.click();
  topic.value = topic.options[1].value;
  topic.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(d.querySelector('[data-glossary-more]').hidden, true);
  assert.equal(toggle.hidden, true);
  topic.value = '';
  topic.dispatchEvent(new win.Event('change', { bubbles: true }));
  assert.equal(links().length, 8, 'topic changes reset expansion');
  assert.equal(fetches, 9, 'no additional requests when expanding or filtering');
  query('');
  assert.equal(toggle.hidden, true);
  assert.equal(d.querySelector('[data-glossary-more]').hidden, true);
  // Enter must not leave a keyboard user at the document body.
  const finder = d.getElementById('glossary-search');
  const status = finder.querySelector('[data-glossary-status]');
  search.focus();
  const submit = new win.Event('submit', { bubbles: true, cancelable: true });
  finder.dispatchEvent(submit);
  assert.equal(submit.defaultPrevented, true);
  assert.equal(d.activeElement, status, 'search submission moves focus to results status');

  // Browser history changes can hide the currently focused cross-market controls.
  const restoreQuery = suffix => {
    win.history.pushState(null, '', '/trading-glossary.html' + suffix);
    win.dispatchEvent(new win.PopStateEvent('popstate'));
  };
  query('fixtureterm');
  toggle.focus();
  restoreQuery('');
  assert.equal(d.activeElement, search, 'clearing via history restores focus');
  query('fixtureterm');
  toggle.focus();
  restoreQuery('?q=unique-stocks');
  assert.equal(toggle.hidden, true);
  assert.equal(d.activeElement, search, 'narrowing via history restores focus');
  query('fixtureterm');
  toggle.focus();
  restoreQuery('?q=fixtureterm&topic=' + encodeURIComponent(topic.options[1].value));
  assert.equal(d.querySelector('[data-glossary-more]').hidden, true);
  assert.equal(d.activeElement, search, 'topic filter restores focus from hidden results');
  topic.value = '';
  query('fixtureterm');
  links()[0].focus();
  restoreQuery('');
  assert.equal(d.activeElement, search, 'hidden result link returns focus to search');
  status.focus();
  restoreQuery('?q=fixtureterm');
  assert.equal(d.activeElement, status, 'unrelated focus is preserved');
  // Alphabet navigation and anchor targets may also be focused during history changes.
  const alphaA = d.querySelector('.alpha-nav a[href="#letter-a"]');
  const sectionA = d.getElementById('letter-a');
  for (const target of [alphaA, sectionA]) {
    restoreQuery('');
    target.focus();
    assert.equal(d.activeElement, target, 'alphabet target is focusable before filtering');
    restoreQuery('?q=zzzz-no-such-term');
    assert.equal(target.hidden, true, 'unmatched alphabet target is hidden');
    assert.equal(d.activeElement, search, 'focus returns to search before hiding an alphabet target');
    restoreQuery('');
    target.focus();
    restoreQuery('?q=ask%20price');
    assert.equal(target.hidden, false, 'matching alphabet target stays visible');
    assert.equal(d.activeElement, target, 'visible alphabet target retains focus');
  }
  broad.window.close();
  console.log('Glossary term anchors and expandable market search results passed.');
})().catch(e => { console.error(e); process.exit(1); });
