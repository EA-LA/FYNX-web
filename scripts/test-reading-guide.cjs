'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/reading-guide.js'), 'utf8');
const settle = () => new Promise(resolve => setTimeout(resolve, 45));
function page(body) {
  const dom = new JSDOM('<!doctype html><html lang="en"><head><style>[hidden]{display:none}.rg-guide{position:sticky}html[data-reading-mode=simple] [data-rt-full]{display:none}</style></head><body>' + body + '</body></html>', {url:'https://www.fynxfinanceworld.com/intelligence/example/', runScripts:'outside-only', pretendToBeVisual:true});
  const w = dom.window, errors = [], scrolls = [];
  w.addEventListener('error', event => errors.push(event.error?.message || event.message));
  w.scrollTo = options => { scrolls.push(options); w.scrollY = options.top; };
  w.HTMLElement.prototype.getBoundingClientRect = function () {
    const y = Number(this.dataset.y || 0) - w.scrollY, height = Number(this.dataset.height || (this.classList.contains('rg-guide') ? 120 : 100));
    return {x:0, y, top:y, bottom:y + height, left:0, right:500, width:500, height};
  };
  w.eval(source);
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  return {dom, w, d:w.document, errors, scrolls};
}
const story = '<article class="fx-article" data-intel-id="example"><header><h1 data-y="100">A market story</h1></header>' +
  '<section data-y="500" data-height="700"><h2 id="overview">Overview <span class="fx-tag">Verified data</span></h2><p>One two three four.</p><ul><li><p>Five six.</p></li></ul><details><summary>More</summary><p>Do not count hidden evidence.</p></details></section>' +
  '<section data-rt-full data-y="1200" data-height="900"><h2 id="analysis">Analysis</h2><p>' + 'Market context. '.repeat(250) + '</p></section>' +
  '<section data-rt-skip data-y="2100"><h2 id="sources-h">Sources</h2><p>' + 'Publisher links. '.repeat(250) + '</p></section>' +
  '<section data-rt-skip><h2 id="related-h">Related</h2><p>Other stories</p></section></article>';

test('Intelligence guide mounts once and counts only visible article text without nested duplicates', async () => {
  const p = page(story);
  try {
    await settle();
    assert.equal(p.d.querySelectorAll('.rg-guide').length, 1);
    assert.equal(p.d.querySelector('.rg-guide').hidden, false);
    assert.equal(Number(p.d.querySelector('.rg-time').dataset.wordCount), 509);
    assert.match(p.d.querySelector('.rg-time').textContent, /About 3 min read/);
    assert.deepEqual(Array.from(p.d.querySelectorAll('.rg-select option'), o => o.textContent), ['Overview', 'Analysis', 'Sources']);
    p.w.FynxReadingGuide.mount(p.d.querySelector('article'));
    assert.equal(p.d.querySelectorAll('.rg-guide').length, 1);
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('Simple view and opened evidence update the estimate and section choices', async () => {
  const p = page(story);
  try {
    await settle();
    p.d.documentElement.dataset.readingMode = 'simple';
    await settle();
    assert.equal(Number(p.d.querySelector('.rg-time').dataset.wordCount), 8);
    assert.equal(p.d.querySelector('.rg-select option[value="analysis"]'), null);
    p.d.querySelector('details').open = true;
    await settle();
    assert.equal(Number(p.d.querySelector('.rg-time').dataset.wordCount), 13);
    p.d.documentElement.dataset.readingMode = 'full';
    await settle();
    assert.equal(Number(p.d.querySelector('.rg-time').dataset.wordCount), 514);
    assert.equal(p.scrolls.length, 0, 'Recalculation must never move the reader');
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('pending selection stays intact on scroll; Go moves focus and reserves sticky guide height', async () => {
  const p = page(story);
  try {
    await settle();
    const select = p.d.querySelector('.rg-select');
    select.focus(); select.value = 'analysis';
    p.d.dispatchEvent(new p.w.Event('scroll')); await settle();
    assert.equal(select.value, 'analysis');
    p.d.querySelector('#analysis').dataset.y = '1200';
    p.d.querySelector('.rg-jump').dispatchEvent(new p.w.Event('submit', {bubbles:true, cancelable:true}));
    assert.equal(p.d.activeElement.id, 'analysis');
    assert.equal(p.scrolls.at(-1).top, 1064);
    assert.equal(p.w.location.hash, '', 'Section jumps do not rewrite the story URL');
    p.d.querySelector('.rg-guide').style.position = 'static';
    select.value = 'analysis';
    p.d.querySelector('.rg-jump').dispatchEvent(new p.w.Event('submit', {bubbles:true, cancelable:true}));
    assert.equal(p.scrolls.at(-1).top, 1184, 'Short screens reserve no space for the nonsticky guide');
    p.d.querySelector('.rg-start').click();
    assert.equal(p.d.activeElement.tagName, 'H1');
    assert.equal(p.scrolls.at(-1).top, 84, 'The article title stays 16px below the viewport edge without a sticky guide');
  } finally { p.dom.window.close(); }
});

test('position reaches the article end before source and related material', async () => {
  const p = page(story);
  try {
    await settle();
    const track = p.d.querySelector('[role="progressbar"]');
    assert.equal(track.getAttribute('aria-valuenow'), '0');
    p.w.scrollY = 1500; p.d.dispatchEvent(new p.w.Event('scroll')); await settle();
    assert.equal(track.getAttribute('aria-valuenow'), '100');
    assert.equal(track.getAttribute('aria-valuetext'), 'End of the article');
    p.w.scrollY = 750; p.d.dispatchEvent(new p.w.Event('scroll')); await settle();
    assert.ok(Number(track.getAttribute('aria-valuenow')) > 0 && Number(track.getAttribute('aria-valuenow')) < 100);
    assert.equal(track.hasAttribute('aria-live'), false, 'Scrolling does not create a stream of announcements');
  } finally { p.dom.window.close(); }
});

test('dynamic loading, same-title revisions and failure state stay in sync without moving focus', async () => {
  const p = page('<main data-news-reader><div class="reader-reading-controls" data-height="200"></div><article data-reader-content aria-busy="true"><header><h1>Source headline</h1></header><div data-reader-loaded hidden><div class="reader-body"><section data-y="500" data-height="800"><h2 id="brief">In brief</h2><div data-reader-summary><p>Original source text.</p></div></section><section class="reader-original"><h2 id="source">Source</h2><p>Publisher link</p></section></div></div></article></main>');
  try {
    await settle();
    const article = p.d.querySelector('article'), guide = p.d.querySelector('.rg-guide');
    assert.equal(guide.hidden, true);
    article.setAttribute('aria-busy', 'false');
    p.d.querySelector('[data-reader-loaded]').hidden = false;
    await settle();
    assert.equal(guide.hidden, false);
    assert.equal(Number(p.d.querySelector('.rg-time').dataset.wordCount), 5);
    const select = p.d.querySelector('.rg-select'); select.focus();
    p.d.querySelector('[data-reader-summary]').innerHTML = '<p>' + 'Updated reporting. '.repeat(250) + '</p>';
    await settle();
    assert.equal(Number(p.d.querySelector('.rg-time').dataset.wordCount), 502);
    assert.equal(p.d.activeElement, select);
    assert.equal(p.scrolls.length, 0);
    p.d.body.classList.add('reader-focus-view'); await settle();
    assert.equal(guide.style.getPropertyValue('--rg-sticky-top'), '208px');
    article.hidden = true; await settle();
    assert.equal(guide.hidden, true);
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('guide pauses on pagehide and refreshes correctly on bfcache restore', async () => {
  const p = page(story);
  try {
    await settle();
    p.w.dispatchEvent(new p.w.Event('pagehide'));
    p.d.documentElement.dataset.readingMode = 'simple';
    await settle();
    assert.match(p.d.querySelector('.rg-time').textContent, /3 min/);
    p.w.dispatchEvent(new p.w.Event('pageshow')); await settle();
    assert.match(p.d.querySelector('.rg-time').textContent, /1 min/);
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('guide follows Spanish language selection without resetting the article', async () => {
  const p = page(story);
  try {
    p.d.documentElement.lang = 'es-MX';
    await settle();
    const guide = p.d.querySelector('.rg-guide');
    assert.equal(guide.getAttribute('aria-label'), 'Guía de lectura');
    assert.equal(guide.querySelector('.rg-time').textContent, 'Aprox. 3 min de lectura');
    assert.match(guide.querySelector('.rg-position').textContent, /^Progreso de lectura/);
    assert.equal(guide.querySelector('.rg-track').getAttribute('aria-label'), 'Progreso de lectura');
    assert.match(guide.querySelector('.rg-track').getAttribute('aria-valuetext'), /% del artículo leído$/);
    assert.equal(guide.querySelector('button[type=submit]').getAttribute('aria-label'), 'Ir a la sección seleccionada');
    assert.equal(guide.querySelector('.rg-start').textContent, 'Volver al inicio');
    assert.equal(p.scrolls.length, 0);
    p.d.documentElement.lang = 'en';
    await settle();
    assert.equal(guide.querySelector('.rg-time').textContent, 'About 3 min read');
    assert.equal(guide.querySelector('.rg-start').textContent, 'Back to start');
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});
