'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM } = require('jsdom');
const html = fs.readFileSync('welcome.html', 'utf8');
const source = fs.readFileSync('assets/js/welcome.js', 'utf8');

async function setup({initial = {uid: 'paid-a', signedIn: true}, response, refresh} = {}) {
  const dom = new JSDOM(html, {
    url: 'https://www.fynxfinanceworld.com/welcome.html?plan=pro',
    runScripts: 'outside-only'
  });
  const w = dom.window;
  let calls = 0, meter = {limit: 15, left: 12}, listener;
  w.setTimeout = fn => { fn(); return 0; };
  w.FYNXPlan = {
    ready: async () => initial,
    refresh: async () => { calls++; return refresh ? refresh(calls, state => listener(state)) : response; },
    OWNER_LABEL: 'FYNX Owner — Lifetime Unlimited Access',
    NAMES: {starter: 'Essential', plus: 'Plus', pro: 'Professional'},
    PRICES: {starter: '$5.99', plus: '$10.99', pro: '$30.99'},
    PERKS: {starter: ['Six Pro tools'], plus: ['Seven Pro tools'], pro: ['Eight Pro tools']},
    meter: () => meter,
    onChange: fn => { listener = fn; }
  };
  w.eval(source);
  await new Promise(resolve => setImmediate(resolve));
  return {dom, document: w.document, get calls() { return calls; }, emit: (state, nextMeter = meter) => { meter = nextMeter; listener(state); }};
}

test('verified existing membership shows actual tier and published rate, not a new payment receipt', async () => {
  const h = await setup({response: {uid: 'paid-a', signedIn: true, verified: true, tier: 'starter'}});
  try {
    const d = h.document;
    assert.equal(d.getElementById('wlWelcome').hidden, false);
    assert.equal(d.getElementById('wlPlan').textContent, 'Essential');
    assert.equal(d.getElementById('wlPrice').textContent, '$5.99 / month');
    assert.match(d.getElementById('wlPrice').parentElement.textContent, /WEBSITE LIST PRICE/);
    assert.match(d.getElementById('wlVerificationNote').textContent, /not a new payment/);
    assert.match(d.getElementById('wlVerificationNote').textContent, /Apple/);
    assert.match(d.querySelector('.wl-unlocked h2').textContent, /Included with your membership/);
    assert.equal(d.getElementById('wlStart').getAttribute('href'), '/pro?tool=analytics#workbench');
    assert.equal(h.calls, 1);
  } finally { h.dom.window.close(); }
});

test('unverified paid-tier hint cannot open the welcome tour', async () => {
  const h = await setup({response: {uid: 'paid-a', signedIn: true, verified: false, tier: 'pro'}});
  try {
    const d = h.document;
    assert.equal(d.getElementById('wlWelcome').hidden, true);
    assert.equal(d.getElementById('wlPending').hidden, false);
    assert.match(d.getElementById('wlPending').textContent, /membership could not be verified/);
    assert.doesNotMatch(d.getElementById('wlPending').textContent, /Stripe has not confirmed/);
    assert.equal(h.calls, 6);
  } finally { h.dom.window.close(); }
});

test('sign-out during verification returns to sign-in instead of polling for payment', async () => {
  const h = await setup({response: {signedIn: false, verified: true, tier: 'guest'}});
  try {
    assert.equal(h.document.getElementById('wlGuest').hidden, false);
    assert.equal(h.document.getElementById('wlWelcome').hidden, true);
    assert.equal(h.calls, 1);
  } finally { h.dom.window.close(); }
});

test('paid welcome refreshes the allowance when server usage arrives without restarting the tour', async () => {
  const membership = {uid: 'paid-a', signedIn: true, verified: true, tier: 'starter'};
  const h = await setup({response: membership});
  try {
    const d = h.document;
    d.getElementById('wlNext').click();
    assert.equal(d.querySelector('#wlSteps h3').textContent, 'More room in the Terminal');
    h.emit(membership, {limit: 15, left: 4});
    assert.equal(d.getElementById('wlToday').textContent, '4 of 15 analyses left');
    assert.equal(d.querySelector('#wlSteps h3').textContent, 'More room in the Terminal');
    assert.match(d.querySelector('#wlWelcome > .wl-fine').textContent, /00:00 UTC/);
    assert.match(d.querySelector('#wlWelcome > .wl-fine').textContent, /local allowance/);
  } finally { h.dom.window.close(); }
});

test('paid welcome hides the previous membership after account, tier, or verification changes', async () => {
  const membership = {uid: 'paid-a', signedIn: true, verified: true, tier: 'starter'};
  for (const next of [
    {...membership, uid: 'paid-b'},
    {...membership, tier: 'plus'},
    {...membership, verified: false},
    {uid: null, signedIn: false, verified: true, tier: 'guest'}
  ]) {
    const h = await setup({response: membership});
    try {
      h.emit(next);
      assert.equal(h.document.getElementById('wlWelcome').hidden, true);
      assert.equal(h.document.getElementById(next.signedIn ? 'wlPending' : 'wlGuest').hidden, false);
    } finally { h.dom.window.close(); }
  }
});

const paid = (uid = 'paid-a', tier = 'starter') => ({uid, signedIn: true, verified: true, tier});
const guest = {uid: null, signedIn: false, verified: true, tier: 'guest'};
const tick = () => new Promise(resolve => setImmediate(resolve));

test('welcome ignores a paid result from before an account switch during verification', async () => {
  const h = await setup({refresh: (_, emit) => { emit(paid('paid-b', 'pro')); return paid(); }});
  try {
    assert.equal(h.document.getElementById('wlWelcome').hidden, true);
    assert.equal(h.document.getElementById('wlPending').hidden, false);
    assert.equal(h.calls, 1);
  } finally { h.dom.window.close(); }
});

test('welcome ignores a paid result after sign-out and sign-in to the same UID', async () => {
  const h = await setup({refresh: (_, emit) => { emit(guest); emit(paid()); return paid(); }});
  try {
    assert.equal(h.document.getElementById('wlWelcome').hidden, true);
    assert.equal(h.document.getElementById('wlPending').hidden, false);
    assert.equal(h.calls, 1);
  } finally { h.dom.window.close(); }
});

test('welcome refuses a different returned UID even without an auth event', async () => {
  const h = await setup({response: paid('paid-b', 'pro')});
  try {
    assert.equal(h.document.getElementById('wlWelcome').hidden, true);
    assert.equal(h.document.getElementById('wlPending').hidden, false);
    assert.equal(h.calls, 1);
  } finally { h.dom.window.close(); }
});

test('welcome retries using the new account instead of the cached initial guest snapshot', async () => {
  const h = await setup({initial: guest, response: paid('paid-b', 'plus')});
  try {
    assert.equal(h.document.getElementById('wlGuest').hidden, false);
    h.emit(paid('paid-b', 'plus'));
    assert.equal(h.document.getElementById('wlPending').hidden, false);
    h.document.getElementById('wlRetry').click();
    await tick();
    assert.equal(h.document.getElementById('wlWelcome').hidden, false);
    assert.equal(h.document.getElementById('wlPlan').textContent, 'Plus');
    assert.equal(h.calls, 1);
  } finally { h.dom.window.close(); }
});

test('welcome offers retry on rejected membership refresh', async () => {
  const h = await setup({refresh: () => { throw Error('network unavailable'); }});
  try {
    assert.equal(h.document.getElementById('wlChecking').hidden, true);
    assert.equal(h.document.getElementById('wlPending').hidden, false);
    assert.equal(h.document.getElementById('wlWelcome').hidden, true);
  } finally { h.dom.window.close(); }
});

test('welcome rejects a paid response when a newer same-account event revokes verification', async () => {
  const h = await setup({refresh: (_, emit) => { emit({...paid(), verified: false}); return paid(); }});
  try {
    assert.equal(h.document.getElementById('wlWelcome').hidden, true);
    assert.equal(h.document.getElementById('wlPending').hidden, false);
    assert.equal(h.calls, 6);
  } finally { h.dom.window.close(); }
});

test('welcome ignores a superseded verification after a second retry succeeds', async () => {
  let resolveOld;
  const h = await setup({refresh: n => n === 1 ? new Promise(resolve => { resolveOld = resolve; }) : paid('paid-b', 'plus')});
  try {
    h.emit(paid('paid-b', 'plus'));
    h.document.getElementById('wlRetry').click();
    await tick();
    assert.equal(h.document.getElementById('wlPlan').textContent, 'Plus');
    resolveOld(paid());
    await tick();
    assert.equal(h.document.getElementById('wlWelcome').hidden, false);
    assert.equal(h.document.getElementById('wlPlan').textContent, 'Plus');
    assert.equal(h.calls, 2);
  } finally { h.dom.window.close(); }
});

test('same-tier billing identity updates without resetting the Professional tour', async () => {
  for (const owner of [true, false]) {
    const membership = {...paid('paid-a', 'pro'), owner};
    const h = await setup({response: membership});
    try {
      const d = h.document;
      assert.equal(d.getElementById('wlPrice').textContent, owner ? 'Lifetime · complimentary' : '$30.99 / month');
      d.getElementById('wlNext').click();
      const step = d.querySelector('#wlSteps h3');
      h.emit({...membership, owner: !owner});
      assert.equal(d.getElementById('wlPrice').textContent, owner ? '$30.99 / month' : 'Lifetime · complimentary');
      assert.equal(d.getElementById('wlPlan').textContent, owner ? 'Professional' : 'FYNX Owner — Lifetime Unlimited Access');
      assert.equal(d.querySelector('#wlSteps h3'), step);
      assert.equal(d.getElementById('wlWelcome').hidden, false);
    } finally { h.dom.window.close(); }
  }
});

test('welcome waits for matching owner status when a newer Professional membership event arrives', async () => {
  const membership = {...paid('paid-a', 'pro'), owner: false};
  const h = await setup({refresh: (n, emit) => {
    if (n === 1) { emit(membership); return {...membership, owner: true}; }
    return membership;
  }});
  try {
    assert.equal(h.calls, 2);
    assert.equal(h.document.getElementById('wlWelcome').hidden, false);
    assert.equal(h.document.getElementById('wlPlan').textContent, 'Professional');
    assert.equal(h.document.getElementById('wlPrice').textContent, '$30.99 / month');
  } finally { h.dom.window.close(); }
});

test('verified membership tour exposes named tabs, the active panel and keyboard focus for every paid tier', async () => {
  for (const tier of ['starter', 'plus', 'pro']) {
    const h = await setup({response: paid('paid-a', tier)});
    try {
      const d = h.document, dots = d.getElementById('wlDots'), panel = d.getElementById('wlSteps');
      const tabs = [...dots.querySelectorAll('button')];
      assert.equal(dots.getAttribute('aria-label'), 'Membership tour steps');
      assert.equal(panel.getAttribute('role'), 'tabpanel');
      assert.equal(panel.tabIndex, 0);
      const selected = index => {
        assert.ok(tabs[index].id);
        assert.equal(panel.getAttribute('aria-labelledby'), tabs[index].id);
        assert.match(tabs[index].getAttribute('aria-label'), /Tour step \d+: /);
        assert.ok(tabs[index].getAttribute('aria-label').endsWith(panel.querySelector('h3').textContent));
        for (const [i, tab] of tabs.entries()) {
          assert.equal(tab.getAttribute('aria-controls'), panel.id);
          assert.equal(tab.getAttribute('aria-selected'), String(i === index));
          assert.equal(tab.tabIndex, i === index ? 0 : -1);
        }
      };
      selected(0);
      const key = value => d.activeElement.dispatchEvent(new h.dom.window.KeyboardEvent('keydown', {key: value, bubbles: true, cancelable: true}));
      tabs[0].focus();
      key('End');
      selected(tabs.length - 1);
      assert.equal(d.activeElement, tabs.at(-1));
      key('Home');
      selected(0);
      assert.equal(d.activeElement, tabs[0]);
      key('ArrowRight');
      selected(1);
      assert.equal(d.activeElement, tabs[1]);
      d.getElementById('wlPrev').click();
      selected(0);
    } finally { h.dom.window.close(); }
  }
});

test('last tour action and primary action describe the actual tier-specific destination', async () => {
  for (const [tier, label, href] of [
    ['starter', 'Open your Pro workspace →', '/pro?tool=analytics#workbench'],
    ['plus', 'Open your Terminal →', '/terminal?desk=quant'],
    ['pro', 'Open your Terminal →', '/terminal?desk=strategy']
  ]) {
    const h = await setup({response: paid('paid-a', tier)});
    try {
      const d = h.document, start = d.getElementById('wlStart'), next = d.getElementById('wlNext');
      assert.equal(start.textContent, label);
      assert.equal(start.getAttribute('href'), href);
      const tabs = d.querySelectorAll('#wlDots button');
      tabs[tabs.length - 1].click();
      assert.equal(next.textContent, label);
      d.getElementById('wlPrev').click();
      assert.equal(next.textContent, 'Next →');
    } finally { h.dom.window.close(); }
  }
});
