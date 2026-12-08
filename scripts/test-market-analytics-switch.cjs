'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/market-analytics.js'), 'utf8');

function element(tag = 'div') {
  const listeners = {};
  return {
    tag, children: [], textContent: '', disabled: false, value: '', href: '', hidden: false,
    attributes: new Map(),
    setAttribute(name, value) { this.attributes.set(name, value); },
    removeAttribute(name) { this.attributes.delete(name); },
    focus() { this.focused = true; }, select() { this.selected = true; },
    listeners,
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    addEventListener(type, listener) { (listeners[type] ||= []).push(listener); },
    trigger(type, event = {}) { return Promise.all((listeners[type] || []).map(listener => listener(event))); }
  };
}

function setup(kind = 'liquidity', { search = '', clipboard, abortSupported = true, focusMarkup = 'full', roundTripMarkup = true } = {}) {
  const select = element('select');
  select.value = kind === 'liquidity' ? 'BTC-USD' : '30';
  select.options = (kind === 'liquidity' ? ['BTC-USD', 'ETH-USD'] : ['30', '60', '90']).map(value => ({value}));
  const button = element('button'), status = element('p');
  const shareButton = element('button'), shareStatus = element('p'), shareFallback = element('input');
  shareFallback.hidden = true;
  const output = element('div'), link = element('a');
  const sizeForm = element('form'), sizeInput = element('input'), sizeSide = element('select');
  const sizeLabel = element('span'), sizeResult = element('p'), roundTripNote = element('p');
  roundTripNote.hidden = true;
  sizeForm.hidden = true;
  sizeSide.value = 'buy';
  sizeForm.querySelector = name => ({
    '#liquidityOrderSize': sizeInput, '#liquiditySizeSide': sizeSide,
    '[data-size-label]': sizeLabel, '[data-size-result]': sizeResult,
    '[data-round-trip-note]': roundTripMarkup ? roundTripNote : null
  }[name] || null);
  const focusPanel = element('section'), focusSelect = element('select');
  const focusStatus = element('p'), focusList = element('ol');
  focusPanel.hidden = true;
  focusSelect.disabled = true;
  focusPanel.querySelector = name => ({
    '#correlationPair': focusSelect,
    '[data-correlation-focus-status]': focusStatus,
    '[data-correlation-focus-list]': focusMarkup === 'partial' ? null : focusList
  }[name] || null);
  const scanPanel=element('section'), scanThreshold=element('select'), scanDirection=element('select'), scanStatus=element('p'), scanList=element('ol');
  scanPanel.hidden=true;scanThreshold.value='0.7';scanDirection.value='both';
  scanThreshold.disabled=scanDirection.disabled=true;
  scanPanel.querySelector=name=>({'#correlationThreshold':scanThreshold,'#correlationDirection':scanDirection,'[data-correlation-scan-status]':scanStatus,'[data-correlation-scan-list]':scanList}[name]||null);
  link.href = 'https://www.coinbase.com/advanced-trade/spot/BTC-USD';
  const root = {
    dataset: { marketAnalysis: kind },
    querySelector(name) {
      return {
        select, button, '[data-analysis-feed-status]': status, '[role=status]': status,
        '[data-analysis-output]': output, '[data-market-source]': link,
        '[data-analysis-share]': shareButton, '[data-analysis-share-status]': shareStatus,
        '[data-analysis-share-fallback]': shareFallback,
        '[data-liquidity-size]': kind === 'liquidity' ? sizeForm : null,
        '[data-correlation-scan]': kind === 'correlation' && focusMarkup !== 'old' ? scanPanel : null,
        '[data-correlation-focus]': kind === 'correlation' && focusMarkup !== 'old' ? focusPanel : null
      }[name] || null;
    }
  };
  const calls = [], intervals = [], reports = [], timeouts = new Map();
  let timerId = 0;
  const document = {
    hidden: false,
    querySelector(name) { return name === '[data-market-analysis]' ? root : null; },
    createElement: element,
    addEventListener() {}
  };
  const window = {
    addEventListener() {},
    location: {
      origin: 'https://www.fynxfinanceworld.com',
      pathname: kind === 'liquidity' ? '/markets/liquidity.html' : '/markets/correlation.html',
      search
    },
    navigator: { clipboard },
    FynxMonitor: { report(...args) { reports.push(args); } }
  };
  const context = {
    document, window, AbortController: abortSupported ? AbortController : undefined, URL, URLSearchParams, Date, Number,
    setInterval(callback) { intervals.push(callback); return intervals.length; },
    clearInterval() {}, setTimeout(callback, ms) { const id=++timerId; timeouts.set(id,{callback,ms}); return id; }, clearTimeout(id) { timeouts.delete(id); },
    fetch(url, options) {
      return new Promise((resolve, reject) => {
        calls.push({ url: String(url), signal: options.signal, resolve, reject });
      });
    }
  };
  vm.runInNewContext(source, context, { filename: 'market-analytics.js' });
  return { select, button, status, output, link, shareButton, shareStatus, shareFallback, calls, intervals, reports, timeouts,
    sizeForm, sizeInput, sizeSide, sizeLabel, sizeResult, roundTripNote, checkSize: () => sizeForm.trigger('submit', { preventDefault(){} }),
    focusPanel, focusSelect, focusStatus, focusList, scanPanel, scanThreshold, scanDirection, scanStatus, scanList };
}

function sample(product = 'BTC-USD') {
  const now = new Date().toISOString();
  return {
    product, bid: 102, ask: 103, spread: 1, spreadBps: 98,
    bidSize: 3, askSize: 4, source: 'Coinbase',
    observationTime: now, fetchedAt: now, stale: false
  };
}
function correlation(observations) {
  const now = new Date().toISOString();
  // Keep simulated ECB observations recent across subsequent calendar dates.
  const startDate = new Date(Date.now() - 45 * 86400000).toISOString().slice(0, 10);
  return {
    observations, pairs: ['EURUSD'], matrix: [[1]],
    source: 'ECB', startDate,
    observationDate: now.slice(0, 10), fetchedAt: now, stale: false
  };
}
async function settle(call, data) {
  call.resolve({ ok: true, json: async () => data });
  await new Promise(resolve => setImmediate(resolve));
}
async function fail(call) {
  call.reject(new Error('network unavailable'));
  await new Promise(resolve => setImmediate(resolve));
}

test('market selector stays enabled while a request is loading', () => {
  const h = setup();
  assert.equal(h.calls.length, 1);
  assert.match(h.calls[0].url, /product=BTC-USD/);
  assert.equal(h.button.disabled, true);
  assert.equal(h.select.disabled, false);
});

test('switching markets immediately cancels and ignores old results', async () => {
  const h = setup(), first = h.calls[0];
  h.select.value = 'ETH-USD';
  h.select.trigger('change');
  assert.equal(first.signal.aborted, true);
  assert.equal(h.calls.length, 2);
  assert.match(h.calls[1].url, /product=ETH-USD/);
  assert.match(h.link.href, /ETH-USD$/);
  await settle(first, sample('BTC-USD')); // Simulates a server response after cancellation.
  assert.equal(h.output.children.length, 0);
  await settle(h.calls[1], sample('ETH-USD'));
  assert.equal(h.output.children.length, 1);
  assert.match(h.output.children[0].children[0].textContent, /ETH-USD/);
  assert.match(h.status.textContent, /Coinbase/);
  assert.equal(h.button.disabled, false);
  assert.equal(h.reports.length, 0);
});

test('selected market source link remains correct when its feed fails', async () => {
  const h = setup(), first = h.calls[0];
  h.select.value = 'ETH-USD';
  h.select.trigger('change');
  await fail(h.calls[1]);
  assert.match(h.status.textContent, /unavailable/);
  assert.match(h.link.href, /ETH-USD$/);
  assert.equal(h.output.children.length, 0);
  assert.equal(h.button.disabled, false);
  // Resolving the cancelled old request cannot restore the BTC data.
  await settle(first, sample());
  assert.equal(h.output.children.length, 0);
});

test('timer does not start overlapping requests and can refresh after completion', async () => {
  const h = setup();
  h.intervals[0]();
  assert.equal(h.calls.length, 1);
  await settle(h.calls[0], sample());
  h.intervals[0]();
  assert.equal(h.calls.length, 2);
  await settle(h.calls[1], sample());
  assert.equal(h.output.children.length, 1);
});

test('mismatched market responses are rejected instead of shown as another market', async () => {
  const h = setup();
  await settle(h.calls[0], sample('ETH-USD'));
  assert.equal(h.output.children.length, 0);
  assert.match(h.status.textContent, /unavailable/);
  assert.equal(h.button.disabled, false);
});

test('correlation windows can be switched during a pending request', async () => {
  const h = setup('correlation'), first = h.calls[0];
  h.select.value = '90';
  h.select.trigger('change');
  assert.equal(first.signal.aborted, true);
  assert.match(h.calls[1].url, /window=90/);
  await settle(h.calls[1], correlation(90));
  await settle(first, correlation(30));
  assert.match(h.output.children[0].children[0].textContent, /90 daily returns/);
  assert.match(h.status.textContent, /ECB/);
});


test('malformed liquidity observations are rejected rather than rendered as prices', async () => {
  const h = setup();
  await settle(h.calls[0], { ...sample(), bid: null });
  assert.equal(h.output.children.length, 0, 'a missing bid must not become $0.00');
  assert.match(h.status.textContent, /unavailable/i);
  assert.equal(h.button.disabled, false, 'user can retry');
  assert.equal(h.reports.length, 1, 'invalid feed is reported');
});

test('invalid or future source timestamps cannot make prices look current', async () => {
  const invalid = setup();
  await settle(invalid.calls[0], { ...sample(), observationTime: 'not-a-time' });
  assert.equal(invalid.output.children.length, 0);
  assert.match(invalid.status.textContent, /unavailable/i);

  const future = setup();
  await settle(future.calls[0], { ...sample(), fetchedAt: '2099-01-01T00:00:00Z' });
  assert.equal(future.output.children.length, 0);
  assert.match(future.status.textContent, /unavailable/i);
});

test('a rejected refresh keeps the prior valid market snapshot and marks it stale', async () => {
  const h = setup();
  await settle(h.calls[0], sample());
  const previous = h.output.children[0];
  h.button.trigger('click');
  await settle(h.calls[1], { ...sample(), askSize: 'unavailable' });
  assert.equal(h.output.children[0], previous, 'valid prior table survives bad data');
  assert.match(h.status.textContent, /Stale data/);
  assert.match(h.status.textContent, /Refresh failed/);
  assert.equal(h.button.disabled, false);
});

test('incomplete and out-of-range correlation matrices cannot be shown', async () => {
  const h = setup('correlation');
  await settle(h.calls[0], { ...correlation(30), matrix: [[1.3]] });
  assert.equal(h.output.children.length, 0);
  assert.match(h.status.textContent, /unavailable/i);
  h.button.trigger('click');
  await settle(h.calls[1], { ...correlation(30), matrix: [] });
  assert.equal(h.output.children.length, 0);
  assert.match(h.status.textContent, /unavailable/i);
});

test('valid market observations still render after a rejected response', async () => {
  const h = setup('correlation');
  await settle(h.calls[0], { ...correlation(30), matrix: [[null, 1]] });
  assert.equal(h.output.children.length, 0);
  h.button.trigger('click');
  await settle(h.calls[1], correlation(30));
  assert.equal(h.output.children.length, 1);
  assert.match(h.status.textContent, /ECB/);
  assert.doesNotMatch(h.status.textContent, /Stale data/);
});

test('a feed for the wrong correlation window never replaces the selected window', async () => {
  const h = setup('correlation'); // Selector requests 30 observations.
  await settle(h.calls[0], correlation(90));
  assert.equal(h.output.children.length, 0, '90 observations must not be shown under 30');
  assert.match(h.status.textContent, /unavailable/i);
  h.button.trigger('click');
  await settle(h.calls[1], { ...correlation(30), window: 90 });
  assert.equal(h.output.children.length, 0, 'the explicit backend window must also match');
  h.button.trigger('click');
  await settle(h.calls[2], { ...correlation(30), window: 30 });
  assert.equal(h.output.children.length, 1, 'valid selected-window data still renders');
});

test('crossed or internally inconsistent order books cannot be shown as quotes', async () => {
  const h = setup();
  await settle(h.calls[0], { ...sample(), ask: 101, spread: 0 });
  assert.equal(h.output.children.length, 0, 'ask below bid must not render');
  h.button.trigger('click');
  await settle(h.calls[1], { ...sample(), spread: 0.2 });
  assert.equal(h.output.children.length, 0, 'displayed spread must match best bid and ask');
  h.button.trigger('click');
  await settle(h.calls[2], sample());
  assert.equal(h.output.children.length, 1, 'valid live quotes still render');
  assert.equal(h.button.disabled, false);
});

test('future-dated correlation observations are rejected but current dates still work', async () => {
  const h = setup('correlation');
  await settle(h.calls[0], { ...correlation(30), observationDate: '2099-01-01' });
  assert.equal(h.output.children.length, 0, 'future market data must not appear as verified');
  assert.match(h.status.textContent, /unavailable/i);
  assert.equal(h.button.disabled, false, 'retry remains available');
  h.button.trigger('click');
  await settle(h.calls[1], correlation(30));
  assert.equal(h.output.children.length, 1, 'a valid observation recovers after rejection');
  assert.match(h.status.textContent, /ECB/);
});

test('a future-dated correlation refresh cannot overwrite the last verified table', async () => {
  const h = setup('correlation');
  await settle(h.calls[0], correlation(30));
  const previous = h.output.children[0];
  h.button.trigger('click');
  await settle(h.calls[1], { ...correlation(30), observationDate: '2099-01-01' });
  assert.equal(h.output.children[0], previous);
  assert.match(h.status.textContent, /Stale data/);
  assert.match(h.status.textContent, /Refresh failed/);
  assert.equal(h.button.disabled, false);
});


test('refresh keeps verified source time and failure warning visible until recovery', async () => {
  const h = setup();
  await settle(h.calls[0], sample());
  const previous = h.output.children[0];

  h.button.trigger('click');
  assert.match(h.status.textContent, /Coinbase.*Source time/);
  assert.match(h.status.textContent, /Checking for updated observations/);
  assert.equal(h.output.children[0], previous, 'verified table remains available');

  await fail(h.calls[1]);
  assert.match(h.status.textContent, /Stale data/);
  assert.match(h.status.textContent, /Refresh failed/);

  // The scheduled tick must not erase the warning while a fresh request is pending.
  h.intervals[0]();
  assert.equal(h.calls.length, 3);
  assert.match(h.status.textContent, /Stale data/);
  assert.match(h.status.textContent, /Refresh failed/);
  assert.match(h.status.textContent, /Checking for updated observations/);
  assert.equal(h.output.children[0], previous);

  await settle(h.calls[2], sample());
  assert.match(h.status.textContent, /Coinbase/);
  assert.doesNotMatch(h.status.textContent, /Stale data|Refresh failed|Checking for updated observations/);
  assert.equal(h.button.disabled, false);
});

test('switching markets clears an earlier failure instead of mislabelling new quotes', async () => {
  const h = setup();
  await settle(h.calls[0], sample());
  h.button.trigger('click');
  await fail(h.calls[1]);
  assert.match(h.status.textContent, /Refresh failed/);

  h.select.value = 'ETH-USD';
  h.select.trigger('change');
  assert.equal(h.output.children.length, 0, 'old BTC table is removed');
  assert.match(h.status.textContent, /Loading source observations/);
  assert.doesNotMatch(h.status.textContent, /Refresh failed/);

  await settle(h.calls[2], sample('ETH-USD'));
  assert.match(h.status.textContent, /Coinbase/);
  assert.doesNotMatch(h.status.textContent, /Stale data|Refresh failed/);
  assert.match(h.output.children[0].children[0].textContent, /ETH-USD/);
});

test('market view links restore only allowlisted selections before source requests', () => {
  const eth = setup('liquidity', { search: '?product=ETH-USD' });
  assert.equal(eth.select.value, 'ETH-USD');
  assert.match(eth.calls[0].url, /product=ETH-USD/);
  assert.match(eth.link.href, /ETH-USD$/);

  const fx = setup('correlation', { search: '?window=90' });
  assert.equal(fx.select.value, '90');
  assert.match(fx.calls[0].url, /window=90/);
});

test('invalid or injected URL selections never change the active market', () => {
  const invalid = setup('liquidity', { search: '?product=BTC-USD%3Cscript%3E' });
  assert.equal(invalid.select.value, 'BTC-USD');
  assert.match(invalid.calls[0].url, /product=BTC-USD/);
  const invalidWindow = setup('correlation', { search: '?window=999' });
  assert.equal(invalidWindow.select.value, '30');
  assert.match(invalidWindow.calls[0].url, /window=30/);
});

test('copy view link includes the chosen public symbol but no incoming private query', async () => {
  const copied = [];
  const h = setup('liquidity', {
    search: '?product=BTC-USD&token=private-secret',
    clipboard: { writeText: async url => copied.push(url) }
  });
  h.select.value = 'ETH-USD';
  h.select.trigger('change');
  await h.shareButton.trigger('click');
  assert.deepEqual(copied, ['https://www.fynxfinanceworld.com/markets/liquidity.html?product=ETH-USD']);
  assert.match(h.shareStatus.textContent, /copied/);
  assert.equal(h.shareFallback.hidden, true);
});

test('denied clipboard offers a selectable manual link without claiming success', async () => {
  const h = setup('correlation', {
    clipboard: { writeText: async () => { throw new Error('denied'); } }
  });
  h.select.value = '60';
  h.select.trigger('change');
  await h.shareButton.trigger('click');
  assert.equal(h.shareFallback.hidden, false);
  assert.equal(h.shareFallback.value, 'https://www.fynxfinanceworld.com/markets/correlation.html?window=60');
  assert.equal(h.shareFallback.focused, true);
  assert.equal(h.shareFallback.selected, true);
  assert.doesNotMatch(h.shareStatus.textContent, /copied/i);
  h.select.value = '90';
  h.select.trigger('change');
  assert.equal(h.shareFallback.hidden, true);
  assert.equal(h.shareStatus.textContent, '');
});

test('clipboard not supported reveals manual share URL', async () => {
  const h = setup();
  await h.shareButton.trigger('click');
  assert.equal(h.shareFallback.hidden, false);
  assert.match(h.shareFallback.value, /product=BTC-USD$/);
});

test('both public market research views expose accessible share controls and current asset versions', () => {
  for (const name of ['liquidity', 'correlation']) {
    const html = fs.readFileSync(path.join(__dirname, '../markets', name + '.html'), 'utf8');
    assert.match(html, /data-analysis-share>/);
    assert.match(html, /data-analysis-share-status[^>]*role="status"/);
    assert.match(html, /data-analysis-share-fallback[^>]*aria-label=/);
    const version = name === 'liquidity' ? '20261203-round-trip-spread' : '20261208-correlation-share';
    assert.ok(html.includes('market-analytics.js?v=' + version), 'script version is refreshed on the affected route');
  }
});

test('late clipboard denial cannot expose a link for an abandoned market', async () => {
  let rejectCopy;
  const h = setup('liquidity', {
    clipboard: { writeText: () => new Promise((_, reject) => { rejectCopy = reject; }) }
  });
  const pending = h.shareButton.trigger('click');
  assert.equal(h.shareButton.disabled, true);
  h.select.value = 'ETH-USD';
  await h.select.trigger('change');
  rejectCopy(new Error('denied'));
  await pending;
  assert.equal(h.shareFallback.hidden, true);
  assert.equal(h.shareFallback.value, '');
  assert.equal(h.shareStatus.textContent, '');
  assert.notEqual(h.shareFallback.focused, true);
  assert.equal(h.shareButton.disabled, false);
});

test('late clipboard success does not claim the new correlation window was copied', async () => {
  let resolveCopy;
  const h = setup('correlation', {
    clipboard: { writeText: () => new Promise(resolve => { resolveCopy = resolve; }) }
  });
  const pending = h.shareButton.trigger('click');
  h.select.value = '90';
  await h.select.trigger('change');
  resolveCopy();
  await pending;
  assert.equal(h.shareStatus.textContent, '');
  assert.equal(h.shareButton.disabled, false);
});

test('clipboard writes do not overlap and the next copy uses the current market', async () => {
  const writes = [];
  const h = setup('liquidity', {
    clipboard: { writeText: url => new Promise(resolve => { writes.push({ url, resolve }); }) }
  });
  const first = h.shareButton.trigger('click');
  h.select.value = 'ETH-USD';
  await h.select.trigger('change');
  await h.shareButton.trigger('click');
  assert.equal(writes.length, 1);
  writes[0].resolve();
  await first;
  const next = h.shareButton.trigger('click');
  assert.equal(writes.length, 2);
  assert.match(writes[1].url, /product=ETH-USD$/);
  writes[1].resolve();
  await next;
  assert.match(h.shareStatus.textContent, /copied/);
  assert.equal(h.shareButton.disabled, false);
});

async function expire(h) {
  assert.equal(h.timeouts.size, 1);
  const [id, timer] = [...h.timeouts][0];
  assert.equal(timer.ms, 20000);
  h.timeouts.delete(id);
  timer.callback();
  await new Promise(resolve => setImmediate(resolve));
}

test('deadline recovers from a fetch that ignores abort and ignores its late response', async () => {
  const h=setup(), stalled=h.calls[0];
  await expire(h);
  assert.equal(stalled.signal.aborted,true);
  assert.equal(h.button.disabled,false);
  assert.match(h.status.textContent,/unavailable/);
  assert.equal(h.reports[0][2].name,'TimeoutError');
  h.button.trigger('click');
  await settle(h.calls[1],sample());
  const table=h.output.children[0];
  await settle(stalled,sample());
  assert.equal(h.output.children[0],table);
  assert.equal(h.timeouts.size,0);
});

test('deadline covers a response with stalled JSON and preserves verified data', async () => {
  const h=setup();
  await settle(h.calls[0],sample());
  const table=h.output.children[0];
  h.button.trigger('click');
  let finish;
  h.calls[1].resolve({ok:true,json:()=>new Promise(resolve=>{finish=resolve;})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(typeof finish,'function');
  await expire(h);
  assert.equal(h.output.children[0],table);
  assert.match(h.status.textContent,/Stale data.*Refresh failed/);
  assert.equal(h.button.disabled,false);
  finish(sample());
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.output.children[0],table);
});

test('browsers without AbortController can switch markets and recover from a timeout', async () => {
  const h=setup('liquidity',{abortSupported:false}), old=h.calls[0];
  assert.equal(old.signal,undefined);
  h.select.value='ETH-USD';
  await h.select.trigger('change');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(h.timeouts.size,1);
  await expire(h);
  assert.equal(h.button.disabled,false);
  await settle(old,sample());
  assert.equal(h.output.children.length,0);
  h.button.trigger('click');
  await settle(h.calls[2],sample('ETH-USD'));
  assert.match(h.output.children[0].children[0].textContent,/ETH-USD/);
  assert.equal(h.timeouts.size,0);
});


test('only the free liquidity view enables the hypothetical size check', () => {
  assert.equal(setup('liquidity').sizeForm.hidden, false);
  assert.equal(setup('correlation').sizeForm.hidden, true);
  const html = fs.readFileSync(path.join(__dirname, '../markets/liquidity.html'), 'utf8');
  assert.match(html, /<form[^>]*data-liquidity-size[^>]*aria-labelledby="liquidity-size-title"/);
  assert.match(html, /role="status"[^>]*data-size-result/);
});

test('buy uses best ask size, sell uses best bid size, and neither requests data', async () => {
  const h = setup();
  await settle(h.calls[0], sample());
  h.sizeInput.value = '3.5';
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /3.5 BTC fits within the 4 BTC displayed at the best ask.*not a fill estimate/);
  h.sizeSide.value = 'sell';
  await h.sizeSide.trigger('change');
  assert.doesNotMatch(h.sizeResult.textContent, /fits within/);
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /3.5 BTC exceeds the 3 BTC displayed at the best bid/);
  h.sizeInput.value = '3';
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /3 BTC fits within the 3 BTC/);
  assert.equal(h.calls.length, 1);
});

test('inputs recover from malformed quantities; asset switches clear the previous quantity and result', async () => {
  const h = setup('liquidity', {search:'?product=ETH-USD'});
  assert.match(h.sizeLabel.textContent, /ETH/);
  await settle(h.calls[0], sample('ETH-USD'));
  for (const bad of ['', '-1', '0', '1e-8', '0.000000001']) {
    h.sizeInput.value = bad;
    await h.checkSize();
    assert.equal(h.sizeInput.attributes.get('aria-invalid'), 'true');
  }
  h.sizeInput.value = '.00000001';
  await h.sizeInput.trigger('input');
  assert.equal(h.sizeInput.attributes.has('aria-invalid'), false);
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /0.00000001 ETH/);
  h.select.value = 'BTC-USD';
  await h.select.trigger('change');
  assert.equal(h.sizeInput.value, '');
  assert.match(h.sizeLabel.textContent, /BTC/);
  assert.doesNotMatch(h.sizeResult.textContent, /ETH/);
});

test('does not compare unavailable or stale snapshots, including after a failed refresh', async () => {
  const h = setup();
  h.sizeInput.value = '1';
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /No fresh snapshot/);
  await settle(h.calls[0], {...sample(), observationTime:new Date(Date.now() - 61000).toISOString()});
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /No fresh snapshot/);
  h.button.trigger('click');
  await settle(h.calls[1], sample());
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /fits within/);
  h.button.trigger('click');
  await fail(h.calls[2]);
  assert.match(h.status.textContent, /Refresh failed/);
  assert.match(h.sizeResult.textContent, /No fresh snapshot/);
  assert.equal(h.output.children.length, 1);
});

test('a new snapshot invalidates a prior check without silently reusing the old sizes', async () => {
  const h = setup();
  const first = sample();
  await settle(h.calls[0], first);
  h.sizeInput.value = '2';
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /fits within/);
  h.button.trigger('click');
  await settle(h.calls[1], first);
  assert.match(h.sizeResult.textContent, /fits within/);
  h.button.trigger('click');
  await settle(h.calls[2], {...first, askSize:1});
  assert.match(h.sizeResult.textContent, /snapshot changed/);
  assert.equal(h.sizeInput.value, '2');
  await h.checkSize();
  assert.match(h.sizeResult.textContent, /exceeds the 1 BTC/);
});


function focusFixture(window = 60) {
  return {
    ...correlation(window),
    pairs: ['EURUSD', 'USDCAD', 'GBPUSD', 'AUDUSD', 'EURJPY', 'USDJPY'],
    matrix: [
      [1, -0.85, 0.72, 0.0002, 0, null],
      [-0.85, 1, 0.1, 0.3, 0.4, null],
      [0.72, 0.1, 1, 0.21, -0.11, null],
      [0.0002, 0.3, 0.21, 1, 0.2, null],
      [0, 0.4, -0.11, 0.2, 1, null],
      [null, null, null, null, null, 1]
    ]
  };
}

test('focus shortlist ranks absolute magnitude, labels signs, and omits self and unavailable peers', async () => {
  const h = setup('correlation', {search: '?window=60'});
  assert.equal(h.focusPanel.hidden, false);
  assert.equal(h.focusSelect.disabled, true);
  await settle(h.calls[0], focusFixture());
  assert.equal(h.focusSelect.disabled, false);
  assert.deepEqual(h.focusSelect.children.map(x => x.value), ['', ...focusFixture().pairs]);
  h.focusSelect.value = 'EURUSD';
  await h.focusSelect.trigger('change');
  assert.deepEqual(h.focusList.children.map(x => x.textContent), ['USDCAD · −0.850', 'GBPUSD · +0.720', 'AUDUSD · +<0.001', 'EURJPY · 0.000']);
  assert.match(h.focusStatus.textContent, /60 daily returns: 4 measured peers, 1 without a coefficient/);
  assert.equal(h.output.children.length, 1);
  assert.equal(h.calls.length, 1);
  h.focusSelect.value = 'USDJPY';
  await h.focusSelect.trigger('change');
  assert.match(h.focusStatus.textContent, /No measured peers for USDJPY/);
  assert.equal(h.focusList.hidden, true);
});

test('window changes and outages hide old rankings, but preserve a still-available selected pair', async () => {
  const h = setup('correlation', {search: '?window=60'});
  await settle(h.calls[0], focusFixture());
  h.focusSelect.value = 'EURUSD';
  await h.focusSelect.trigger('change');
  assert.equal(h.focusList.hidden, false);
  h.select.value = '30';
  h.select.trigger('change');
  assert.equal(h.focusList.hidden, true);
  assert.match(h.focusStatus.textContent, /Waiting/);
  await fail(h.calls[1]);
  assert.match(h.focusStatus.textContent, /No current matrix/);
  await h.focusSelect.trigger('change');
  assert.match(h.focusStatus.textContent, /No current matrix/);
  h.button.trigger('click');
  await settle(h.calls[2], focusFixture(30));
  assert.equal(h.focusSelect.value, 'EURUSD');
  assert.match(h.focusStatus.textContent, /30 daily returns/);
  assert.equal(h.focusList.hidden, false);
  h.button.trigger('click');
  await fail(h.calls[3]);
  assert.equal(h.focusList.hidden, true);
  assert.equal(h.output.children.length, 1, 'existing matrix falls back independently');
});

test('stale or non-unique pair feeds cannot be ranked', async () => {
  const h=setup('correlation', {search: '?window=60'});
  await settle(h.calls[0], {...focusFixture(), stale:true});
  assert.equal(h.focusSelect.disabled, true);
  assert.match(h.focusStatus.textContent, /No current matrix/);
  h.button.trigger('click');
  const payload=focusFixture();
  payload.pairs[1]='EURUSD';
  await settle(h.calls[1], payload);
  assert.equal(h.focusSelect.disabled, true);
  assert.match(h.focusStatus.textContent, /does not identify unique pairs/);
});

test('the current script still renders the original matrix with old or partial panel markup', async () => {
  for(const focusMarkup of ['old','partial']){
    const h=setup('correlation',{search:'?window=60',focusMarkup});
    await settle(h.calls[0], focusFixture());
    assert.equal(h.output.children.length, 1);
    assert.match(h.status.textContent, /ECB/);
    assert.equal(h.focusPanel.hidden, true);
  }
});

test('round-trip mode uses both displayed sizes and multiplies top-of-book spread without another request', async () => {
  const h=setup();
  assert.equal(h.roundTripNote.hidden,false);
  assert.deepEqual(h.sizeSide.children.map(o=>o.value),['round-trip']);
  await settle(h.calls[0],sample());
  h.sizeSide.value='round-trip';
  h.sizeInput.value='2.5';
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/Spread-only round trip: \$2.50 USD for 2.5 BTC/);
  h.sizeInput.value='3';
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/\$3.00 USD/);
  h.sizeInput.value='3.00000001';
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/exceeds the 3 BTC covered by both quotes/);
  assert.doesNotMatch(h.sizeResult.textContent,/\$|USD/);
  assert.equal(h.calls.length,1);
});

test('round trip distinguishes sub-cent cost from zero and clears on refresh failure or changed quotes', async () => {
  const h=setup('liquidity',{search:'?product=ETH-USD'});
  const quote=sample('ETH-USD');
  await settle(h.calls[0],quote);
  h.sizeSide.value='round-trip';
  h.sizeInput.value='0.001';
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/less than \$0.01 USD for 0.001 ETH/);
  h.button.trigger('click');
  await settle(h.calls[1],{...quote,ask:quote.bid,spread:0,spreadBps:0});
  assert.match(h.sizeResult.textContent,/snapshot changed/);
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/\$0.00 USD/);
  h.button.trigger('click');
  await fail(h.calls[2]);
  assert.match(h.sizeResult.textContent,/No fresh snapshot/);
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/No fresh snapshot/);
});

test('old liquidity markup and correlation never expose the third mode', async () => {
  const h=setup('liquidity',{roundTripMarkup:false});
  assert.equal(h.sizeSide.children.length,0);
  assert.equal(h.roundTripNote.hidden,true);
  await settle(h.calls[0],sample());
  h.sizeInput.value='2';
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/2 BTC fits within the 4 BTC displayed at the best ask/);
  h.sizeSide.value='round-trip';
  await h.checkSize();
  assert.match(h.sizeResult.textContent,/Choose a supported order side/);
  const c=setup('correlation');
  assert.equal(c.sizeSide.children.length,0);
  assert.equal(c.roundTripNote.hidden,true);
});

function scanFixture(observations=30){
  return {...correlation(observations),pairs:['EURUSD','GBPUSD','USDJPY','AUDUSD'],
    matrix:[[1,.85,-.95,null],[.85,1,.7,.6999],[-.95,.7,1,-.2],[null,.6999,-.2,1]]};
}
test('global correlation scan filters distinct relationships without another fetch', async()=>{
  const h=setup('correlation');
  assert.equal(h.scanPanel.hidden,false);
  assert.equal(h.scanThreshold.disabled,true);
  await settle(h.calls[0],scanFixture());
  assert.equal(h.scanThreshold.disabled,false);
  assert.match(h.scanStatus.textContent,/3 of 5 measured relationships.*1 unavailable/);
  assert.deepEqual(h.scanList.children.map(x=>x.textContent),['EURUSD / USDJPY · −0.950','EURUSD / GBPUSD · +0.850','GBPUSD / USDJPY · +0.700']);
  h.scanDirection.value='positive';await h.scanDirection.trigger('change');
  assert.equal(h.scanList.children.length,2);
  h.scanThreshold.value='0.9';await h.scanThreshold.trigger('change');
  assert.equal(h.scanList.hidden,true);assert.match(h.scanStatus.textContent,/No matches/);
  h.scanDirection.value='negative';await h.scanDirection.trigger('change');
  assert.equal(h.scanList.children.length,1);
  assert.equal(h.calls.length,1);
});
test('global scan clears stale results, preserves filters and excludes inconsistent coefficients',async()=>{
  const h=setup('correlation');await settle(h.calls[0],scanFixture());
  h.scanDirection.value='negative';await h.scanDirection.trigger('change');
  h.select.value='60';h.select.trigger('change');
  assert.equal(h.scanList.hidden,true);assert.equal(h.scanThreshold.disabled,true);
  const data=scanFixture(60);data.matrix[2][0]=-.8;
  await settle(h.calls[1],data);
  assert.equal(h.scanDirection.value,'negative');
  assert.match(h.scanStatus.textContent,/0 of 4 measured.*2 unavailable/);
  h.button.trigger('click');await fail(h.calls[2]);
  assert.equal(h.scanList.hidden,true);assert.equal(h.scanThreshold.disabled,true);
  assert.match(h.scanStatus.textContent,/No current matrix/);
  assert.equal(h.output.children.length,1);
});
test('global scan rejects duplicate symbols and supports older markup',async()=>{
  const h=setup('correlation');const data=scanFixture();data.pairs[1]=data.pairs[0];
  await settle(h.calls[0],data);
  assert.equal(h.scanList.hidden,true);assert.match(h.scanStatus.textContent,/unique pairs/);
  const old=setup('correlation',{focusMarkup:'old'});await settle(old.calls[0],scanFixture());
  assert.equal(old.scanPanel.hidden,true);assert.equal(old.output.children.length,1);
});

test('correlation scan links restore and share only allowlisted filters without extra requests', async()=>{
  const h=setup('correlation',{search:'?window=90&threshold=0.9&direction=negative&private=ignore#ignored'});
  assert.equal(h.select.value,'90');
  assert.equal(h.scanThreshold.value,'0.9');
  assert.equal(h.scanDirection.value,'negative');
  assert.equal(h.calls.length,1);
  assert.match(h.calls[0].url,/window=90$/);
  await settle(h.calls[0],scanFixture(90));
  assert.equal(h.scanList.children.length,1);
  await h.shareButton.trigger('click');
  assert.equal(h.shareFallback.value,'https://www.fynxfinanceworld.com/markets/correlation.html?window=90&threshold=0.9&direction=negative');
  h.scanDirection.value='both';await h.scanDirection.trigger('change');
  assert.equal(h.shareFallback.hidden,true);
  assert.equal(h.shareFallback.value,'');
  assert.equal(h.shareStatus.textContent,'');
  h.scanThreshold.value='0.7';await h.scanThreshold.trigger('change');
  await h.shareButton.trigger('click');
  assert.equal(h.shareFallback.value,'https://www.fynxfinanceworld.com/markets/correlation.html?window=90');
  assert.equal(h.calls.length,1);
});
test('invalid scan parameters and non-correlation pages cannot share arbitrary values',async()=>{
  const h=setup('correlation',{search:'?window=60&threshold=0.71&direction=secret'});
  assert.equal(h.scanThreshold.value,'0.7');
  assert.equal(h.scanDirection.value,'both');
  await h.shareButton.trigger('click');
  assert.equal(h.shareFallback.value,'https://www.fynxfinanceworld.com/markets/correlation.html?window=60');
  const old=setup('correlation',{focusMarkup:'old',search:'?window=90&threshold=0.9&direction=negative'});
  await old.shareButton.trigger('click');
  assert.equal(old.shareFallback.value,'https://www.fynxfinanceworld.com/markets/correlation.html?window=90');
  const liquidity=setup('liquidity',{search:'?product=ETH-USD&threshold=0.9&direction=negative'});
  await liquidity.shareButton.trigger('click');
  assert.equal(liquidity.shareFallback.value,'https://www.fynxfinanceworld.com/markets/liquidity.html?product=ETH-USD');
});
test('editing scan filters invalidates pending clipboard feedback',async()=>{
  let finish;
  const h=setup('correlation',{clipboard:{writeText:()=>new Promise(resolve=>{finish=resolve;})}});
  await settle(h.calls[0],scanFixture());
  const pending=h.shareButton.trigger('click');
  assert.equal(h.shareButton.disabled,true);
  h.scanDirection.value='negative';await h.scanDirection.trigger('change');
  finish();await pending;
  assert.equal(h.shareStatus.textContent,'');
  assert.equal(h.shareFallback.hidden,true);
  assert.equal(h.shareButton.disabled,false);
});
