/* FYNXPlan dialogs for paying members and the server's UTC allowance day.
 * Essential and Plus members already have a subscription, which the server refuses to duplicate, so the paywall and
 * locked card must explain how to switch instead of starting a checkout that can only fail. Server-synced meters
 * follow the server's resetAt, not the device's local midnight. */
const assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const {JSDOM} = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/fynx-plan.js'), 'utf8');
function load(state, svc = {call: async () => { throw new Error('unexpected server call'); }}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><button id="opener">open</button></body></html>', {url: 'https://www.fynxfinanceworld.com/terminal', runScripts: 'outside-only'});
  const w = dom.window; w.__FYNX_PLAN_TEST__ = true; w.eval(source);
  w.FYNXPlan._test.set(svc, state);
  return {w, doc: w.document, P: w.FYNXPlan};
}
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  // Plus member at the daily limit: no "Unlock with Plus", no checkout, focus lands on a usable control.
  {
    let checkoutCalls = 0;
    const {doc, P} = load({tier: 'plus', uid: 'plus-user', signedIn: true, verified: true}, {call: async d => { if (d.action === 'checkout') checkoutCalls++; return {}; }});
    doc.getElementById('opener').focus();
    P.paywall({cat: 'analysis', feature: 'Monte Carlo VaR'});
    const box = doc.querySelector('.fxp-box');
    assert.match(box.querySelector('.fxp-lead').textContent, /Professional removes every daily limit/);
    assert.doesNotMatch(box.querySelector('.fxp-lead').textContent, /Plus opens every Terminal lab/, 'a Plus member is not sold Plus');
    const buttons = [...box.querySelectorAll('.fxp-cta')].map(b => [b.textContent, b.disabled]);
    assert.deepEqual(buttons, [['Included in your plan', true], ['Your current plan', true], ['Switch to Professional', false]]);
    await wait(50);
    assert.equal(doc.activeElement.textContent, 'Switch to Professional', 'focus moves into the dialog, not onto a disabled button');
    doc.activeElement.click(); await wait(0);
    assert.equal(checkoutCalls, 0, 'paid members never start a second checkout');
    const note = box.querySelector('[role=status] .fxp-switch');
    assert.ok(note, 'switching guidance is announced');
    assert.match(note.textContent, /already have the Plus plan/);
    assert.match(note.textContent, /Professional \(\$30\.99\/month\)/);
    assert.deepEqual([...note.querySelectorAll('a')].map(a => a.getAttribute('href')), ['/pro', '/contact']);
    // Tab and Shift+Tab stay inside the dialog.
    const tab = shiftKey => doc.dispatchEvent(new doc.defaultView.KeyboardEvent('keydown', {key: 'Tab', shiftKey, bubbles: true, cancelable: true}));
    const focusables = [...box.querySelectorAll('button:not(:disabled), a[href]')];
    focusables.at(-1).focus(); tab(false);
    assert.equal(doc.activeElement, focusables[0], 'Tab from the last control wraps to the first');
    tab(true);
    assert.equal(doc.activeElement, focusables.at(-1), 'Shift+Tab from the first control wraps to the last');
    doc.getElementById('opener').focus(); tab(false);
    assert.ok(box.contains(doc.activeElement), 'focus outside the dialog is brought back in');
    P.closePaywall();
    assert.equal(doc.activeElement.id, 'opener', 'closing returns focus to the control that opened the dialog');

    const card = P.lockedCard({cat: 'analysis', feature: 'Monte Carlo VaR'});
    doc.body.append(card);
    assert.doesNotMatch(card.textContent, /Unlock with Plus|Plus gives you/);
    assert.match(card.textContent, /Professional removes every daily limit/);
    const b1 = card.querySelector('.fxp-cta');
    assert.equal(b1.textContent, 'How to switch to Professional');
    b1.click(); await wait(0);
    assert.equal(checkoutCalls, 0);
    assert.match(card.querySelector('[role=status]').textContent, /Contact support/);
  }
  // Essential member: offered Plus as a switch, still no checkout.
  {
    let checkoutCalls = 0;
    const {doc, P} = load({tier: 'starter', uid: 'ess-user', signedIn: true, verified: true}, {call: async d => { if (d.action === 'checkout') checkoutCalls++; return {}; }});
    P.paywall({cat: 'backtest'});
    const buttons = [...doc.querySelectorAll('.fxp-cta')].map(b => b.textContent);
    assert.deepEqual(buttons, ['Your current plan', 'Switch to Plus', 'Switch to Professional']);
    assert.doesNotMatch(doc.querySelector('.fxp-lead').textContent, /one click away/);
    doc.querySelectorAll('.fxp-cta')[1].click(); await wait(0);
    assert.equal(checkoutCalls, 0);
    assert.match(doc.querySelector('.fxp-switch').textContent, /move to Plus \(\$10\.99\/month\)/);
    P.closePaywall();
    const card = P.lockedCard({cat: 'backtest', feature: 'Backtester'});
    assert.equal(card.querySelector('.fxp-cta').textContent, 'How to switch to Plus');
    assert.match(card.textContent, /Plus gives you 50 a day/);
  }
  // Free member keeps the direct checkout path.
  {
    let requested = null;
    const {doc, P} = load({tier: 'free', uid: 'free-user', signedIn: true, verified: true}, {config: {auth: {currentUser: {uid: 'free-user'}}}, call: async d => { requested = d; throw new Error('stop before redirect'); }});
    P.paywall({cat: 'ai', feature: 'Kronos'});
    const buttons = [...doc.querySelectorAll('.fxp-cta')].map(b => b.textContent);
    assert.deepEqual(buttons, ['Get Essential', 'Get Plus', 'Get Professional']);
    assert.match(doc.querySelector('.fxp-lead').textContent, /Kronos is one click away/);
    await wait(50);
    assert.equal(doc.activeElement.textContent, 'Get Plus', 'free members still land on the highlighted plan');
    doc.activeElement.click(); await wait(10);
    assert.equal(requested?.action, 'checkout'); assert.equal(requested.tier, 'plus');
    assert.equal(doc.querySelector('.fxp-switch'), null);
    assert.match(doc.querySelector('.fxp-err').textContent, /stop before redirect/);
    P.closePaywall();
    const card = P.lockedCard({cat: 'ai'});
    assert.equal(card.querySelector('.fxp-cta').textContent, 'Unlock with Plus · $10.99/mo');
  }
  // Server-synced meters follow the server's UTC reset, not local midnight.
  {
    const {w, P} = load({tier: 'free', uid: 'u1', signedIn: true, verified: true});
    const localDay = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })();
    const put = v => w.localStorage.setItem('fynx.usage.v1', JSON.stringify(v));
    // Recorded on an earlier local day, but the server day has not ended yet: the count still applies.
    put({day: '2000-01-01', who: 'u1', counts: {analysis: 5}, keys: {}, server: true, resetAt: Date.now() + 3600e3});
    assert.equal(P.meter('analysis').left, 0, 'a new local day does not show a fresh allowance before the server resets');
    // Same local day, but the server day already ended: the allowance is fresh.
    put({day: localDay, who: 'u1', counts: {analysis: 5}, keys: {}, server: true, resetAt: Date.now() - 1000});
    assert.equal(P.meter('analysis').left, 5, 'a passed server reset clears the meter even before local midnight');
    // An implausible reset time is not trusted.
    put({day: localDay, who: 'u1', counts: {analysis: 5}, keys: {}, server: true, resetAt: Date.now() + 5 * 86400e3});
    assert.equal(P.meter('analysis').left, 5);
    // Another account's count never applies.
    put({day: localDay, who: 'u2', counts: {analysis: 5}, keys: {}, server: true, resetAt: Date.now() + 3600e3});
    assert.equal(P.meter('analysis').left, 5);
    // Local-only counts keep the device-midnight rule.
    put({day: localDay, who: 'u1', counts: {analysis: 3}, keys: {}});
    assert.equal(P.meter('analysis').left, 2);
    put({day: '2000-01-01', who: 'u1', counts: {analysis: 3}, keys: {}});
    assert.equal(P.meter('analysis').left, 5);
    // The paywall meter states the server reset in local time instead of "midnight".
    put({day: localDay, who: 'u1', counts: {analysis: 5}, keys: {}, server: true, resetAt: Date.now() + 3600e3});
    P.paywall({cat: 'analysis'});
    assert.match(w.document.querySelector('.fxp-meter').textContent, /resets .+ your time/);
    assert.doesNotMatch(w.document.querySelector('.fxp-meter').textContent, /midnight/);
  }
  console.log('FYNXPlan upgrade UI: paid members get switching guidance (no failing checkout), usable dialog focus, and UTC-aligned meters passed');
})().catch(e => { console.error(e); process.exit(1); });
