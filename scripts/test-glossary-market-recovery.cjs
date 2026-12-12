#!/usr/bin/env node
// Regression checks execute the production glossary controller against the real page DOM.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'trading-glossary.html'), 'utf8');
const productionCode = fs.readFileSync(path.join(root, 'assets/js/glossary-search.js'), 'utf8');
const markup = '<div class="glossary"><article class="term"><strong>uniquemarketterm</strong><p>A useful market term</p></article></div>';
const nonmatchingMarkup = '<div class="glossary"><article class="term"><strong>Other concept</strong><p>A different definition</p></article></div>';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));
async function flush() { await tick(); await tick(); await tick(); }

function open(fetcher, code = productionCode) {
  const dom = new JSDOM(html, {
    url: 'https://www.fynxfinanceworld.com/trading-glossary.html',
    runScripts: 'outside-only'
  });
  dom.window.fetch = fetcher;
  dom.window.matchMedia = () => ({ matches: false });
  dom.window.eval(code);
  const doc = dom.window.document;
  const input = doc.getElementById('glossarySearch');
  const status = doc.querySelector('[data-glossary-status]');
  const retry = doc.querySelector('[data-glossary-retry]');
  const more = doc.querySelector('[data-glossary-more]');
  assert.ok(input && status && retry && more, 'real page exposes the controls');
  function search(query) {
    input.value = query;
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
  }
  return { dom, input, status, retry, more, search };
}

function response(body = nonmatchingMarkup) {
  return { ok: true, text: async () => body };
}

(async () => {
  // Search input can contain text that tokenizes to no searchable term.
  let unsupportedRequests = 0;
  const noTerms = open(() => { unsupportedRequests++; return Promise.resolve(response()); });
  const clear = noTerms.dom.window.document.querySelector('[data-glossary-clear]');
  noTerms.search('—');
  assert.equal(clear.hidden, false, 'unsearchable input still exposes Clear');
  assert.match(noTerms.status.textContent, /No search applied.*spread/i);
  assert.equal(new URL(noTerms.dom.window.location.href).searchParams.has('q'), false);
  clear.focus();
  clear.click();
  assert.equal(noTerms.input.value, '');
  assert.equal(clear.hidden, true);
  assert.equal(noTerms.dom.window.document.activeElement, noTerms.input);
  noTerms.search('   ');
  assert.equal(clear.hidden, false);
  assert.match(noTerms.status.textContent, /from A to Z/);
  const topic = noTerms.dom.window.document.getElementById('glossaryTopic');
  topic.value = 'Risk';
  topic.dispatchEvent(new noTerms.dom.window.Event('change', { bubbles: true }));
  noTerms.search('🚀');
  assert.match(noTerms.status.textContent, /Showing \d+ terms? in Risk/);
  assert.equal(unsupportedRequests, 0);
  const unsupportedUrl = new URL(noTerms.dom.window.location.href);
  assert.equal(unsupportedUrl.searchParams.get('topic'), 'Risk');
  assert.equal(unsupportedUrl.searchParams.has('q'), false);
  noTerms.dom.window.close();

  // Pending lookups must not assert that a result is absent while remote glossaries are still loading.
  const pending = [];
  const a = open(() => new Promise(resolve => pending.push(resolve)));
  a.search('uniquemarketterm');
  assert.equal(pending.length, 9, 'all nine market glossaries are queried once');
  assert.match(a.status.textContent, /Checking the market glossaries/i);
  assert.equal(a.retry.hidden, true);
  pending.forEach((resolve, i) => resolve(response(i === 0 ? markup : nonmatchingMarkup)));
  await flush();
  assert.equal(a.more.hidden, false, 'the market result appears');
  assert.match(a.status.textContent, /market glossaries below/i);
  assert.equal(a.retry.hidden, true);
  assert.equal(a.more.querySelector('a')?.textContent, 'uniquemarketterm');
  a.dom.window.close();

  // A network outage must be distinguished from a complete no-match and let the user retry.
  let online = false;
  const b = open(() => online ? Promise.resolve(response(markup)) : Promise.reject(new Error('offline')));
  b.search('uniquemarketterm');
  await flush();
  assert.match(b.status.textContent, /unavailable/i);
  assert.equal(b.retry.hidden, false, 'retry is available when all requests fail');
  online = true;
  b.retry.click();
  assert.match(b.status.textContent, /Checking the market glossaries/i);
  await flush();
  assert.equal(b.retry.hidden, true, 'successful retry clears outage warning');
  assert.equal(b.more.hidden, false, 'retry returns matching market entries');
  b.dom.window.close();

  // History can hide Retry or Clear without activating either control.
  const focusRecovery = open(() => Promise.reject(new Error('offline')));
  focusRecovery.search('uniquemarketterm');
  await flush();
  const focusWin = focusRecovery.dom.window;
  const focusDoc = focusWin.document;
  const clearControl = focusDoc.querySelector('[data-glossary-clear]');
  const focusTopic = focusDoc.getElementById('glossaryTopic');
  const restore = suffix => {
    focusWin.history.pushState(null, '', '/trading-glossary' + suffix);
    focusWin.dispatchEvent(new focusWin.PopStateEvent('popstate'));
  };
  assert.equal(focusRecovery.retry.hidden, false);
  focusRecovery.retry.focus();
  restore('');
  assert.equal(focusRecovery.retry.hidden, true);
  assert.equal(focusDoc.activeElement, focusRecovery.input, 'clearing history restores focus from Retry');
  restore('?q=uniquemarketterm');
  focusRecovery.retry.focus();
  restore('?q=uniquemarketterm&topic=' + encodeURIComponent(focusTopic.options[1].value));
  assert.equal(focusRecovery.retry.hidden, true);
  assert.equal(focusDoc.activeElement, focusRecovery.input, 'topic history restores focus from Retry');
  restore('?q=drawdown');
  clearControl.focus();
  restore('');
  assert.equal(clearControl.hidden, true);
  assert.equal(focusDoc.activeElement, focusRecovery.input, 'clearing history restores focus from Clear');
  restore('?q=uniquemarketterm');
  focusRecovery.retry.focus();
  restore('?q=another');
  assert.equal(focusRecovery.retry.hidden, false);
  assert.equal(focusDoc.activeElement, focusRecovery.retry, 'visible Retry retains focus');
  focusRecovery.status.focus();
  restore('');
  assert.equal(focusDoc.activeElement, focusRecovery.status, 'unrelated focus remains unchanged');
  focusRecovery.dom.window.close();

  // Partial failures must not imply that the collection of results is exhaustive.
  const c = open(href => href.includes('/futures-') ? Promise.resolve({ ok: false }) : Promise.resolve(response(markup)));
  c.search('uniquemarketterm');
  await flush();
  assert.match(c.status.textContent, /could not be checked/i);
  assert.equal(c.retry.hidden, false);
  assert.equal(c.more.hidden, false);
  c.dom.window.close();

  // A 200 OK consent/error page is not a verified empty market glossary.
  // The failed market must remain retryable while healthy market results survive.
  const malformedUrls = [];
  let futuresMarkupHealthy = false;
  const malformed = open(href => {
    malformedUrls.push(href);
    if (href.includes('/futures-')) return Promise.resolve(response(
      futuresMarkupHealthy ? markup : '<html><body><h1>Please sign in to continue</h1></body></html>'
    ));
    return Promise.resolve(response(nonmatchingMarkup));
  });
  malformed.search('uniquemarketterm');
  await flush();
  assert.match(malformed.status.textContent, /could not be checked|unavailable/i,
    'unexpected successful HTML is not mistaken for a complete no-match');
  assert.equal(malformed.retry.hidden, false, 'the unexpected market response remains retryable');
  futuresMarkupHealthy = true;
  malformed.retry.click();
  await flush();
  assert.equal(malformedUrls.length, 10, 'retry fetches only the invalid market page');
  assert.match(malformedUrls.at(-1), /futures-glossary/);
  assert.equal(malformed.more.hidden, false, 'market term appears after valid markup returns');
  assert.equal(malformed.retry.hidden, true, 'a valid retry clears incomplete coverage');
  malformed.dom.window.close();

  // Empty shells and partial definitions must not silently count as complete coverage.
  const incompleteUrls = [];
  let healthy = false;
  const incomplete = open(href => {
    incompleteUrls.push(href);
    if (!healthy && href.includes('/futures-')) return Promise.resolve(response('<div class="glossary"></div>'));
    if (!healthy && href.includes('/options-')) return Promise.resolve(response('<div class="glossary"><article class="term"><strong>Missing definition</strong></article></div>'));
    return Promise.resolve(response(href.includes('/futures-') || href.includes('/options-') ? markup : nonmatchingMarkup));
  });
  incomplete.search('uniquemarketterm');
  await flush();
  assert.match(incomplete.status.textContent, /unavailable/i);
  assert.equal(incomplete.retry.hidden, false, 'incomplete markup remains retryable');
  healthy = true;
  incomplete.retry.click();
  await flush();
  assert.equal(incompleteUrls.length, 11, 'only the two incomplete markets are fetched again');
  assert.equal(incomplete.more.querySelectorAll('li').length, 2);
  assert.equal(incomplete.retry.hidden, true);
  incomplete.dom.window.close();

  // Even a fetch that never resolves must end in recoverable feedback rather than indefinite loading.
  const shortTimeoutCode = productionCode.replace('const EXTRA_TIMEOUT_MS = 8000;', 'const EXTRA_TIMEOUT_MS = 35;');
  assert.notEqual(shortTimeoutCode, productionCode, 'the actual production timeout is exercised');
  const d = open(() => new Promise(() => {}), shortTimeoutCode);
  d.search('uniquemarketterm');
  await new Promise(resolve => setTimeout(resolve, 75));
  assert.match(d.status.textContent, /unavailable/i);
  assert.equal(d.retry.hidden, false);
  d.dom.window.close();

  // If one market responds before the deadline while other pages stall, keep its result.
  const partialTimeout = open(href => href.includes('/stocks-')
    ? Promise.resolve(response(markup))
    : new Promise(() => {}), shortTimeoutCode);
  partialTimeout.search('uniquemarketterm');
  await new Promise(resolve => setTimeout(resolve, 75));
  assert.equal(partialTimeout.more.hidden, false, 'a completed result survives the timeout');
  assert.equal(partialTimeout.more.querySelector('a')?.textContent, 'uniquemarketterm');
  assert.match(partialTimeout.status.textContent, /could not be checked/i,
    'incomplete coverage remains visible with a partial result');
  assert.equal(partialTimeout.retry.hidden, false, 'unavailable markets can still be retried');
  partialTimeout.dom.window.close();

  // Retrying a failed market must retain already verified terms and avoid refetching them.
  const retryUrls = [];
  let retryFutures = false;
  let resolveFutures;
  const f = open(href => {
    retryUrls.push(href);
    if (href.includes('/futures-')) {
      if (!retryFutures) return Promise.reject(new Error('offline'));
      return new Promise(resolve => { resolveFutures = resolve; });
    }
    return Promise.resolve(response(markup));
  });
  f.search('uniquemarketterm');
  await flush();
  assert.equal(retryUrls.length, 9);
  assert.equal(f.more.hidden, false);
  assert.equal(f.more.querySelectorAll('li').length, 8);
  assert.equal(f.retry.hidden, false);
  retryFutures = true;
  f.retry.focus();
  f.retry.click();
  assert.equal(f.dom.window.document.activeElement, f.status,
    'retry moves focus to the status before hiding its focused button');
  assert.equal(f.status.tabIndex, -1, 'status is programmatically focusable, not a new Tab stop');
  assert.equal(retryUrls.length, 10, 'retry fetches only the missing market');
  assert.match(retryUrls[9], /futures-glossary/);
  assert.equal(f.more.querySelectorAll('li').length, 8, 'known results stay visible during retry');
  assert.equal(f.retry.hidden, true, 'no duplicate retry while request is running');
  assert.match(f.status.textContent, /Checking other market glossaries/i);
  // A reader may tab to an already verified result while the retry is pending.
  const existingLink = f.more.querySelector('a');
  const existingHref = existingLink.getAttribute('href');
  existingLink.focus();
  assert.equal(f.dom.window.document.activeElement, existingLink);
  resolveFutures(response(markup));
  await flush();
  assert.match(f.status.textContent, /9 terms in the market glossaries/i);
  assert.equal(f.retry.hidden, true);
  assert.equal(f.dom.window.document.activeElement.getAttribute('href'), existingHref,
    'async results preserve keyboard focus on the same glossary link');
  assert.ok(f.more.contains(f.dom.window.document.activeElement));
  f.dom.window.close();

  // A changed query while retrying must win, without moving the reader's focus.
  let recovering = false;
  const recoveryRequests = [];
  const h = open(() => recovering
    ? new Promise(resolve => recoveryRequests.push(resolve))
    : Promise.reject(new Error('offline')));
  h.search('uniquemarketterm');
  await flush();
  recovering = true;
  h.input.focus();
  h.retry.click();
  assert.equal(h.dom.window.document.activeElement, h.input,
    'activation without focus on Retry does not steal focus');
  h.search('drawdown');
  recoveryRequests.forEach(resolve => resolve(response(markup)));
  await flush();
  assert.equal(h.dom.window.document.activeElement, h.input,
    'late recovery does not steal focus from the updated search');
  assert.match(h.status.textContent, /drawdown/);
  assert.equal(h.more.hidden, true, 'old query results do not replace the newer query');
  h.dom.window.close();

  // When a topic is chosen, local terms are filtered without unnecessary remote requests.
  let calls = 0;
  const e = open(() => { calls++; return Promise.resolve(response()); });
  const select = e.dom.window.document.getElementById('glossaryTopic');
  select.value = select.options[1].value;
  select.dispatchEvent(new e.dom.window.Event('change', { bubbles: true }));
  e.search('uniquemarketterm');
  assert.equal(calls, 0);
  assert.equal(e.retry.hidden, true);
  e.dom.window.close();

  // Keyboard-activated topic shortcuts should land at the search control, not leave
  // focus behind in the hero. Pointer activation must not open a mobile keyboard.
  const g = open(() => Promise.resolve(response()));
  const shortcut = g.dom.window.document.querySelector('[data-glossary-topic="Risk"]');
  const finder = g.dom.window.document.getElementById('glossary-search');
  finder.scrollIntoView = () => {};
  shortcut.focus();
  shortcut.dispatchEvent(new g.dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }));
  assert.equal(g.dom.window.document.activeElement, g.input);
  shortcut.focus();
  shortcut.dispatchEvent(new g.dom.window.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  assert.equal(g.dom.window.document.activeElement, shortcut);
  // Modified topic links must keep the current tab's search intact and leave
  // new-tab/new-window navigation to the browser.
  g.input.value = 'drawdown';
  const currentTopic = g.dom.window.document.getElementById('glossaryTopic').value;
  const currentUrl = g.dom.window.location.href;
  let intercepted;
  shortcut.addEventListener('click', event => {
    intercepted = event.defaultPrevented;
    event.preventDefault(); // JSDOM cannot perform native new-tab navigation.
  });
  for (const modifiers of [{ctrlKey:true}, {metaKey:true}, {shiftKey:true}, {altKey:true}, {button:1}]) {
    intercepted = undefined;
    shortcut.dispatchEvent(new g.dom.window.MouseEvent('click', {
      bubbles:true, cancelable:true, detail:1, ...modifiers
    }));
    assert.equal(intercepted, false, 'modified click leaves browser navigation untouched');
    assert.equal(g.input.value, 'drawdown', 'modified click preserves current search');
    assert.equal(g.dom.window.document.getElementById('glossaryTopic').value, currentTopic);
    assert.equal(g.dom.window.location.href, currentUrl);
    assert.equal(g.dom.window.document.activeElement, shortcut);
  }
  // Ordinary activation is still enhanced in the current tab.
  shortcut.dispatchEvent(new g.dom.window.MouseEvent('click', {bubbles:true, cancelable:true, detail:1}));
  assert.equal(intercepted, true);
  assert.equal(g.input.value, '');
  g.dom.window.close();

  console.log('Glosssary market-search recovery: pending, success, outage/retry, partial failure, timeout and partial-timeout checks passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
