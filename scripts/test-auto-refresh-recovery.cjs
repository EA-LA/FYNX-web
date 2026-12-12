'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/auto-refresh.js'), 'utf8');

async function setup() {
  const dom = new JSDOM(`<!doctype html><html><head></head><body>
    <main>
      <button id="refreshBtn">Refresh</button>
      <button id="retryVix">Try again</button>
      <button id="check-alerts">Check now</button>
      <div id="hiddenPanel" hidden><button id="hiddenRefresh">Refresh</button></div>
      <div id="ariaPanel" aria-hidden="true"><button id="ariaRefresh">Refresh</button></div>
      <div id="cssPanel" style="display:none"><button id="cssRefresh">Refresh</button></div>
      <div id="inertPanel" inert><button id="inertRefresh">Refresh</button></div>
      <fieldset id="disabledGroup" disabled><button id="fieldsetRefresh" type="button">Refresh</button></fieldset>
      <button id="ariaDisabledRefresh" aria-disabled="true">Refresh</button>
      <button id="billing-refresh">Refresh</button>
      <form id="refreshForm"><button id="submit" type="submit">Refresh</button><button id="implicitSubmit">Refresh</button><button id="formRefresh" type="button">Refresh</button></form>
      <button id="associatedSubmit" form="refreshForm">Refresh</button>
    </main>
  </body></html>`, {url: 'https://www.fynxfinanceworld.com/', runScripts: 'outside-only'});
  const {window} = dom;
  // JSDOM reports a background tab by default; exercise foreground refresh semantics.
  Object.defineProperty(window.document, 'hidden', {configurable: true, value: false});
  let now = 1000000000000;
  const ticks = [];
  window.Date.now = () => now;
  window.setInterval = callback => { ticks.push(callback); return ticks.length; };
  const ready = new Promise(resolve => window.document.addEventListener('DOMContentLoaded', resolve, {once: true}));
  window.eval(source);
  await ready;
  return {
    window, document: window.document, ticks,
    advance: milliseconds => { now += milliseconds; ticks.forEach(callback => callback()); },
    close: () => window.close()
  };
}

test('manual refresh and retry remain visible, keyboard-focusable, and actionable', async () => {
  const app = await setup();
  try {
    for (const id of ['refreshBtn', 'retryVix', 'check-alerts']) {
      const button = app.document.getElementById(id);
      assert.equal(button.dataset.fxAuto, '1', id + ' auto-refresh registration');
      assert.notEqual(button.getAttribute('aria-hidden'), 'true', id + ' must be accessible');
      assert.notEqual(button.tabIndex, -1, id + ' must remain focusable');
      assert.equal(app.window.getComputedStyle(button).display === 'none', false, id + ' must remain visible');
      const chip = button.nextElementSibling;
      assert.equal(chip.classList.contains('fx-auto'), true);
      assert.equal(chip.getAttribute('aria-hidden'), 'true', 'countdown must not announce every second');
      let clicked = 0;
      button.addEventListener('click', () => clicked++);
      button.click();
      assert.equal(clicked, 1, id + ' manual recovery works without a timer');
    }
  } finally { app.close(); }
});

test('automatic updates still trigger after fifteen minutes without requiring user action', async () => {
  const app = await setup();
  try {
    const button = app.document.getElementById('refreshBtn');
    let calls = 0;
    button.addEventListener('click', () => calls++);
    assert.equal(app.ticks.length, 1, 'one background clock');
    app.advance(14 * 60 * 1000);
    assert.equal(calls, 0, 'do not refresh prematurely');
    app.advance(61 * 1000);
    assert.equal(calls, 1, 'refresh at next interval');
    button.click();
    assert.equal(calls, 2, 'manual refresh remains available after automatic refresh');
  } finally { app.close(); }
});

test('billing refresh, form submit, and disabled controls are not auto-clicked', async () => {
  const app = await setup();
  try {
    const billing = app.document.getElementById('billing-refresh');
    const submit = app.document.getElementById('submit');
    const retry = app.document.getElementById('retryVix');
    let billingCalls = 0, submitCalls = 0, retryCalls = 0;
    billing.addEventListener('click', () => billingCalls++);
    submit.addEventListener('click', event => { event.preventDefault(); submitCalls++; });
    retry.addEventListener('click', () => retryCalls++);
    retry.disabled = true;
    assert.equal(billing.dataset.fxAuto, undefined);
    assert.equal(submit.dataset.fxAuto, undefined);
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(billingCalls, 0);
    assert.equal(submitCalls, 0);
    assert.equal(retryCalls, 0);
    assert.notEqual(retry.getAttribute('aria-hidden'), 'true');
  } finally { app.close(); }
});
 

test('inactive sections never auto-click and become eligible again after reopening', async () => {
  const app = await setup();
  try {
    const ids = ['hiddenRefresh', 'ariaRefresh', 'cssRefresh', 'inertRefresh', 'fieldsetRefresh', 'ariaDisabledRefresh'];
    const clicks = new Map(ids.map(id => [id, 0]));
    for (const id of ids) {
      const button = app.document.getElementById(id);
      assert.equal(button.dataset.fxAuto, '1', id + ' still retains its manual control');
      button.addEventListener('click', () => clicks.set(id, clicks.get(id) + 1));
    }

    app.advance(115 * 60 * 1000 + 1);
    for (const id of ids) assert.equal(clicks.get(id), 0, id + ' must not be triggered while inactive');

    app.document.getElementById('hiddenPanel').hidden = false;
    app.document.getElementById('ariaPanel').removeAttribute('aria-hidden');
    app.document.getElementById('cssPanel').style.display = 'block';
    app.document.getElementById('inertPanel').removeAttribute('inert');
    app.document.getElementById('disabledGroup').disabled = false;
    app.document.getElementById('ariaDisabledRefresh').removeAttribute('aria-disabled');

    app.advance(115 * 60 * 1000 + 1);
    for (const id of ids) assert.equal(clicks.get(id), 1, id + ' should resume once its section is active');
  } finally { app.close(); }
});

test('visibility:hidden ancestors prevent timer actions without disabling manual refresh', async () => {
  const app = await setup();
  try {
    const button = app.document.getElementById('refreshBtn');
    let calls = 0;
    button.addEventListener('click', () => calls++);
    button.parentElement.style.visibility = 'hidden';
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(calls, 0, 'hidden parent must prevent background clicks');
    button.parentElement.style.visibility = 'visible';
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(calls, 1, 'visible parent allows the next regular refresh');
    button.click();
    assert.equal(calls, 2, 'manual refresh remains available');
  } finally { app.close(); }
});

test('implicit and externally associated submit buttons are not automatically activated', async () => {
  const app = await setup();
  try {
    let submissions = 0, refreshes = 0;
    app.document.getElementById('refreshForm').addEventListener('submit', event => {
      event.preventDefault();
      submissions++;
    });
    for (const id of ['implicitSubmit', 'associatedSubmit']) {
      assert.equal(app.document.getElementById(id).dataset.fxAuto, undefined, id);
    }
    const refresh = app.document.getElementById('formRefresh');
    refresh.addEventListener('click', () => refreshes++);
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(submissions, 0);
    assert.equal(refreshes, 1, 'explicit non-submit refresh still works');
  } finally { app.close(); }
});

test('timer rechecks form ownership and manual-only opt-out after registration', async () => {
  const app = await setup();
  try {
    const button = app.document.getElementById('refreshBtn');
    const retry = app.document.getElementById('retryVix');
    let clicks = 0, retryClicks = 0;
    button.addEventListener('click', event => { event.preventDefault(); clicks++; });
    retry.addEventListener('click', () => retryClicks++);
    button.setAttribute('form', 'refreshForm');
    retry.setAttribute('data-no-auto-refresh', '');
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(clicks, 0);
    assert.equal(retryClicks, 0);
    button.removeAttribute('form');
    retry.removeAttribute('data-no-auto-refresh');
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(clicks, 1);
    assert.equal(retryClicks, 1);
  } finally { app.close(); }
});

test('replacing a refresh control removes its orphan countdown and registers the replacement', async () => {
  const app = await setup();
  try {
    const old = app.document.getElementById('refreshBtn');
    const orphan = old.nextElementSibling;
    const replacement = app.document.createElement('button');
    replacement.id = old.id;
    replacement.textContent = 'Refresh';
    old.replaceWith(replacement);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(orphan.isConnected, false);
    assert.equal(old.dataset.fxAuto, undefined);
    assert.equal(replacement.dataset.fxAuto, '1');
    assert.equal(replacement.nextElementSibling.classList.contains('fx-auto'), true);
    let calls = 0;
    replacement.addEventListener('click', () => calls++);
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(calls, 1);
  } finally { app.close(); }
});

test('moving a refresh control transfers its countdown without leaving a duplicate', async () => {
  const app = await setup();
  try {
    const button = app.document.getElementById('refreshBtn');
    const orphan = button.nextElementSibling;
    const toolbar = app.document.createElement('div');
    app.document.body.append(toolbar);
    toolbar.append(button);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(orphan.isConnected, false);
    assert.equal(toolbar.querySelectorAll('.fx-auto').length, 1);
    assert.equal(button.nextElementSibling.classList.contains('fx-auto'), true);
    let calls = 0;
    button.addEventListener('click', () => calls++);
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(calls, 1);
  } finally { app.close(); }
});

test('removing and reinserting the same refresh control restores registration', async () => {
  const app = await setup();
  try {
    const button = app.document.getElementById('refreshBtn');
    const parent = button.parentElement;
    const orphan = button.nextElementSibling;
    button.remove();
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(orphan.isConnected, false);
    assert.equal(button.dataset.fxAuto, undefined);
    parent.append(button);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, '1');
    assert.equal(button.nextElementSibling.classList.contains('fx-auto'), true);
  } finally { app.close(); }
});


test('closed native disclosures suppress hidden refreshes while preserving visible summary controls', async () => {
  const app = await setup();
  try {
    const box = app.document.createElement('details');
    box.innerHTML = '<summary>Outer <button id="summaryRefresh">Refresh</button></summary>' +
      '<button id="bodyRefresh">Refresh</button>' +
      '<details open><summary>Inner <button id="innerSummaryRefresh">Refresh</button></summary>' +
      '<button id="innerBodyRefresh">Refresh</button></details>';
    app.document.body.append(box);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    const ids = ['summaryRefresh', 'bodyRefresh', 'innerSummaryRefresh', 'innerBodyRefresh'];
    const calls = [0, 0, 0, 0];
    ids.forEach((id, index) => {
      const button = app.document.getElementById(id);
      assert.equal(button.dataset.fxAuto, '1', id);
      button.addEventListener('click', () => calls[index]++);
    });
    app.advance(115 * 60 * 1000 + 1);
    assert.deepEqual(calls, [1, 0, 0, 0]);
    box.open = true;
    app.advance(115 * 60 * 1000 + 1);
    assert.deepEqual(calls, [2, 1, 1, 1]);
    box.querySelector('details').open = false;
    app.advance(115 * 60 * 1000 + 1);
    assert.deepEqual(calls, [3, 2, 2, 1]);
  } finally { app.close(); }
});

test('a text-discovered refresh control cannot auto-activate a different action after reuse', async () => {
  const app = await setup();
  try {
    const button = app.document.createElement('button');
    button.type = 'button';
    button.textContent = 'Refresh';
    app.document.querySelector('main').append(button);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    const chip = button.nextElementSibling;
    assert.equal(button.dataset.fxAuto, '1');
    let calls = 0;
    button.addEventListener('click', () => calls++);
    button.textContent = 'Cancel';
    app.advance(1000);
    assert.equal(chip.hidden, true, 'no refresh countdown beside a different action');
    assert.equal(app.window.getComputedStyle(chip).display, 'none');
    app.advance(115 * 60 * 1000);
    assert.equal(calls, 0, 'never automatically click Cancel');
    button.click();
    assert.equal(calls, 1, 'manual action still works');
    button.textContent = 'Refresh';
    app.advance(1000);
    assert.equal(chip.hidden, false, 'countdown resumes when the refresh action returns');
    app.advance(115 * 60 * 1000);
    assert.equal(calls, 2, 'automatic refresh resumes');
  } finally { app.close(); }
});

test('a registered refresh control hides its countdown during a manual-only opt-out', async () => {
  const app = await setup();
  try {
    const button = app.document.getElementById('refreshBtn');
    const chip = button.nextElementSibling;
    button.setAttribute('data-no-auto-refresh', '');
    app.advance(1000);
    assert.equal(chip.hidden, true);
    assert.equal(app.window.getComputedStyle(chip).display, 'none');
    button.removeAttribute('data-no-auto-refresh');
    app.advance(1000);
    assert.equal(chip.hidden, false);
  } finally { app.close(); }
});

test('a reused toolbar button registers when a text-only replacement makes it a refresh', async () => {
  const app = await setup();
  try {
    const button = app.document.createElement('button');
    button.type = 'button';
    button.textContent = 'Loading…';
    app.document.querySelector('main').append(button);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, undefined);
    button.textContent = 'Refresh';
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, '1');
    assert.equal(button.nextElementSibling.classList.contains('fx-auto'), true);
    let calls = 0;
    button.addEventListener('click', () => calls++);
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(calls, 1);
  } finally { app.close(); }
});

test('a direct label text-node edit registers exactly one refresh countdown', async () => {
  const app = await setup();
  try {
    const button = app.document.createElement('button');
    button.type = 'button';
    button.innerHTML = '<span>Loading…</span>';
    const toolbar = app.document.createElement('div');
    toolbar.append(button);
    app.document.querySelector('main').append(toolbar);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, undefined);
    button.firstChild.firstChild.data = 'Refresh';
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, '1');
    button.firstChild.firstChild.data = 'Refresh now';
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(toolbar.querySelectorAll('.fx-auto').length, 1);
    let calls = 0;
    button.addEventListener('click', () => calls++);
    app.advance(115 * 60 * 1000 + 1);
    assert.equal(calls, 1);
  } finally { app.close(); }
});

test('an explicit refresh marker assigned after insertion registers the control', async () => {
  const app = await setup();
  try {
    const button = app.document.createElement('button');
    button.type = 'button';
    button.textContent = 'Update coverage';
    app.document.querySelector('main').append(button);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, undefined);
    button.setAttribute('data-newsroom-refresh', '');
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    // News controls refresh silently every 15 minutes: hidden, no countdown chip.
    assert.equal(button.dataset.fxAuto, 'silent');
    assert.equal(button.classList.contains('fx-auto-silent'), true);
    assert.equal(button.nextElementSibling?.classList.contains('fx-auto') || false, false);
    let calls = 0;
    button.addEventListener('click', () => calls++);
    app.advance(15 * 60 * 1000 + 1);
    assert.equal(calls, 1);
    button.removeAttribute('data-newsroom-refresh');
    app.advance(15 * 60 * 1000 + 1);
    assert.equal(calls, 1, 'removed marker must not trigger an unrelated action');
  } finally { app.close(); }
});

test('a late refresh ID registers without bypassing manual-only opt-outs', async () => {
  const app = await setup();
  try {
    const toolbar = app.document.createElement('div');
    toolbar.innerHTML = '<button type="button">Update coverage</button><button type="button" data-no-auto-refresh>Update coverage</button>';
    app.document.querySelector('main').append(toolbar);
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    const [button, manual] = toolbar.querySelectorAll('button');
    button.id = 'refreshNewsBtn';
    manual.id = 'homeBriefingRefresh';
    await new Promise(resolve => app.window.setTimeout(resolve, 0));
    assert.equal(button.dataset.fxAuto, 'silent');
    assert.equal(manual.dataset.fxAuto, undefined);
    assert.equal(toolbar.querySelectorAll('.fx-auto').length, 0, 'news refresh controls show no countdown chip');
    let calls = 0, manualCalls = 0;
    button.addEventListener('click', () => calls++);
    manual.addEventListener('click', () => manualCalls++);
    app.advance(15 * 60 * 1000 + 1);
    assert.equal(calls, 1);
    assert.equal(manualCalls, 0);
  } finally { app.close(); }
});
