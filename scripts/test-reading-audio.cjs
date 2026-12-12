'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/reading-tools.js'), 'utf8');
const story = '<article class="fx-article" data-intel-id="fixture"><header><h1>Weather changes near the coast</h1></header><section><h2>What happened</h2><p>A nearby storm moved into view.</p></section><section data-rt-full><h2>More detail</h2><p>Observers recorded changing conditions.</p></section><nav><h2>Navigation should not be spoken</h2></nav><section class="rg-guide" data-rt-skip><h2>Reading progress should not be spoken</h2></section></article>';
const reader = '<main data-news-reader><div class="reader-reading-controls"><label>Text size<select data-reader-text-size></select></label></div><p data-reader-status></p><article data-reader-content aria-busy="false"><header><h1 data-reader-title>Weather conditions change</h1></header><div class="reader-body"><section id="reader-brief"><h2>In brief</h2><div data-reader-summary><p>Observers reported a changing weather pattern.</p></div></section><section id="reader-key-points"><div data-reader-points></div></section><section><div data-reader-context></div></section></div></article></main>';

function fixture(t, html = story, {supported = true} = {}) {
  const dom = new JSDOM('<!doctype html><html lang="en"><head></head><body>' + html + '</body></html>', {url:'https://fynx.example/news/article', runScripts:'outside-only'});
  const {window} = dom;
  // jsdom has no layout engine. Model only the visibility contract used by the
  // narrator; speech delivery and callback order remain entirely controllable.
  Object.defineProperty(window.HTMLElement.prototype, 'innerText', {get() { return this.textContent; }});
  Object.defineProperty(window.HTMLElement.prototype, 'offsetParent', {get() {
    return this.closest('[hidden], [style="display:none"]') || (window.document.documentElement.dataset.readingMode === 'simple' && this.closest('[data-rt-full]')) ? null : window.document.body;
  }});
  const synth = {spoken:[], cancelled:0, resumed:0, paused:0, onCancel:null, onPause:null, throwSpeak:false,
    speak(u) { if (this.throwSpeak) throw Error('Voice unavailable'); this.spoken.push(u); },
    cancel() { this.cancelled++; this.onCancel?.(); },
    pause() { this.paused++; this.onPause?.(); },
    resume() { this.resumed++; }
  };
  if (supported) {
    window.speechSynthesis = synth;
    window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  }
  window.eval(source);
  window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  const controls = window.document.querySelector('.rt-listen');
  t.after(() => window.close());
  return {window, doc:window.document, synth, controls,
    play:controls?.querySelector('button'), stop:controls?.querySelectorAll('button')[1],
    rate:controls?.querySelector('select'), status:controls?.querySelector('[role=status]')};
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

test('cancelled and duplicate speech callbacks cannot stop or advance a new playback', t => {
  const f = fixture(t);
  f.play.click(); const old = f.synth.spoken[0];
  // Some browser engines fire cancellation errors inside cancel().
  f.synth.onCancel = () => old.onerror({error:'interrupted'});
  f.stop.click();
  assert.equal(f.status.textContent, 'Reading stopped.');
  f.play.click(); const current = f.synth.spoken[1];
  old.onend(); old.onerror({error:'canceled'});
  assert.equal(f.play.textContent, '❚❚ Pause');
  assert.equal(f.synth.spoken.length, 2);
  current.onend();
  assert.equal(f.synth.spoken.length, 3);
  current.onend(); current.onerror({error:'interrupted'});
  assert.equal(f.synth.spoken.length, 3);
  assert.equal(f.play.textContent, '❚❚ Pause');
  while (f.play.textContent === '❚❚ Pause') f.synth.spoken.at(-1).onend();
  assert.equal(f.status.textContent, 'Finished reading.');
  assert.equal(f.stop.hidden, true);
  assert.ok(f.synth.spoken.every(u => !u.text.includes('should not be spoken')));
});

test('pause at a paragraph boundary resumes the next paragraph exactly once', t => {
  const f = fixture(t);
  f.play.click(); const first = f.synth.spoken[0];
  f.synth.onPause = () => first.onend();
  f.play.click();
  assert.equal(f.play.textContent, '▶ Resume');
  assert.equal(f.synth.spoken.length, 1);
  f.play.click();
  assert.equal(f.play.textContent, '❚❚ Pause');
  assert.equal(f.synth.spoken.length, 2);
  assert.equal(f.synth.spoken[1].text, 'What happened');
  first.onend();
  assert.equal(f.synth.spoken.length, 2);
});

test('speech failures and synchronous engine errors are visible and retryable', t => {
  const f = fixture(t);
  assert.equal(f.status.getAttribute('aria-live'), 'polite');
  f.play.click();
  f.synth.spoken[0].onerror({error:'not-allowed'});
  assert.equal(f.play.textContent, '▶ Listen');
  assert.match(f.status.textContent, /Audio could not play/);
  f.synth.throwSpeak = true; f.play.click();
  assert.match(f.status.textContent, /Select Listen to try again/);
  assert.equal(f.stop.hidden, true);
  f.synth.throwSpeak = false; f.play.click();
  assert.equal(f.play.getAttribute('aria-pressed'), 'true');
  assert.equal(f.status.textContent, 'Reading aloud.');
});

test('empty source text gives a status instead of silently doing nothing', t => {
  const f = fixture(t);
  f.doc.querySelector('article').hidden = true;
  f.play.click();
  assert.equal(f.synth.spoken.length, 0);
  assert.match(f.status.textContent, /no readable story text/);
  assert.equal(f.play.getAttribute('aria-pressed'), 'false');
});

test('speed changes apply to the next paragraph and explain when they take effect', t => {
  const f = fixture(t);
  f.play.click(); const first = f.synth.spoken[0];
  assert.equal(first.rate, 1);
  f.rate.value = '1.2'; f.rate.dispatchEvent(new f.window.Event('change'));
  assert.match(f.status.textContent, /Faster.*next paragraph/);
  first.onend();
  assert.equal(f.synth.spoken[1].rate, 1.2);
});

test('pagehide cancels playback and restoring the page starts from a clean state', t => {
  const f = fixture(t);
  f.play.click(); const first = f.synth.spoken[0];
  f.play.click();
  f.window.dispatchEvent(new f.window.Event('pagehide'));
  assert.equal(f.play.textContent, '▶ Listen');
  assert.equal(f.stop.hidden, true);
  f.play.click(); first.onend(); first.onerror();
  assert.equal(f.synth.spoken.length, 2);
  assert.equal(f.synth.spoken[1].text, first.text);
  assert.equal(f.play.textContent, '❚❚ Pause');
});

test('changing the Intelligence reading view stops the old queue and reads visible text', t => {
  const f = fixture(t);
  f.play.click(); const first = f.synth.spoken[0];
  f.doc.querySelector('[data-v=simple]').click();
  assert.equal(f.play.textContent, '▶ Listen');
  assert.match(f.status.textContent, /Reading view changed/);
  f.play.click(); first.onend();
  while (f.play.textContent === '❚❚ Pause') f.synth.spoken.at(-1).onend();
  assert.ok(f.synth.spoken.every(u => !u.text.includes('Observers recorded')));
});

test('same-title accepted reader revisions stop old audio and refresh generated context', async t => {
  const f = fixture(t, reader);
  f.play.click(); const first = f.synth.spoken[0];
  f.doc.querySelector('[data-reader-status]').textContent = 'An updated brief is available.';
  await flush();
  assert.equal(f.play.textContent, '❚❚ Pause', 'Pending revision status preserves playback');
  f.doc.querySelector('[data-reader-summary]').innerHTML = '<p>Inflation, CPI and consumer prices are now the focus.</p>';
  f.doc.querySelector('[data-reader-content]').setAttribute('aria-busy', 'false');
  await flush();
  assert.equal(f.play.textContent, '▶ Listen');
  assert.match(f.status.textContent, /story changed/);
  assert.match(f.doc.querySelector('.rt-affects').textContent, /Everyday prices/);
  f.play.click(); first.onend(); first.onerror();
  assert.equal(f.play.textContent, '❚❚ Pause');
  assert.equal(f.doc.querySelectorAll('.rt-listen').length, 1);
  assert.equal(f.doc.querySelectorAll('.rt-affects').length, 1);
  // A guide's live reading progress never invalidates the source narration.
  const guide = f.doc.createElement('div'); guide.dataset.rtSkip = ''; guide.innerHTML = '<p>10% read</p>';
  f.doc.querySelector('[data-reader-content]').append(guide); await flush();
  guide.querySelector('p').textContent = '20% read'; await flush();
  assert.equal(f.play.textContent, '❚❚ Pause');
});

test('source text mutations and expiry are tracked even when the reader was loaded at startup', async t => {
  const f = fixture(t, reader);
  f.play.click();
  f.doc.querySelector('[data-reader-summary] p').firstChild.data = 'A later source correction.';
  await flush();
  assert.equal(f.play.textContent, '▶ Listen');
  f.play.click();
  f.doc.querySelector('[data-reader-content]').hidden = true;
  await flush();
  assert.equal(f.play.textContent, '▶ Listen');
  assert.equal(f.stop.hidden, true);
});

test('browsers without speech keep the other reading controls available', t => {
  const f = fixture(t, story, {supported:false});
  assert.equal(f.controls, null);
  assert.ok(f.doc.querySelector('[aria-label="Text size"]'));
  assert.ok(f.doc.querySelector('[aria-label="Reading view"]'));
});
