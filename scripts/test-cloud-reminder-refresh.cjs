'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../assets/js/cloud-reminders.js'), 'utf8')
  .replace(/^import .*;\r?\n/gm, '');
const planner = fs.readFileSync(path.join(__dirname, '../tools/calendar-alerts.html'), 'utf8');
const resolver = planner.match(/function resolveLocalEvent\(date, time\)\{[\s\S]*?\n    \}/)?.[0];
assert(resolver, 'The actual planner local-time resolver must be present');

function deferred() {
  let resolve, reject;
  const promise = new Promise((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function harness(options = {}) {
  const calls = [];
  const status = { textContent: '' };
  const list = {
    rows: [],
    textContent: '',
    replaceChildren() { this.rows = []; this.textContent = ''; },
    append(item) { this.rows.push(item); }
  };
  const save = { disabled: false, onclick: null };
  const refreshButton = { onclick: null };
  const consent = { checked: options.emailConsent ?? true };
  const nodes = {
    '#cloudReminderStatus': status,
    '#cloudReminderList': list,
    '#saveCloudReminder': save,
    '#refreshCloudReminders': refreshButton,
    '#cloudReminderConsent': consent
  };
  const section = {
    style: {},
    querySelector(selector) { return nodes[selector]; }
  };
  const inputs = {
    eventDate: '2026-11-12', eventTime: '08:30', eventName: 'CPI',
    eventNote: 'Check DXY', reminderOffset: '15', ...options.inputs
  };
  const document = {
    createElement(tag) {
      if (tag === 'section') return section;
      return {
        textContent: '', style: {}, children: [], disabled: false,
        append(item) { this.children.push(item); }
      };
    },
    querySelector(selector) {
      return selector === '.alerts-wrap' ? { before() {} } : { append() {} };
    },
    getElementById(id) { return { value: inputs[id] }; }
  };
  const auth = { currentUser: { uid: 'trader-1' } };
  let authChanged;
  const cloudCall = (name, data, options) => {
    const request = { name, data, options, ...deferred() };
    calls.push(request);
    return request.promise;
  };
  const context = vm.createContext({
    document, auth, cloudCall, Date, console,
    crypto: { randomUUID: () => 'test-id' },
    onAuthStateChanged(_auth, callback) {
      authChanged = callback;
      callback(auth.currentUser);
    }
  });
  context.window = context;
  if (!options.missingResolver) vm.runInContext(resolver, context, { filename: 'calendar-alerts-local-time.js' });
  vm.runInContext(source, context, { filename: 'cloud-reminders.js' });
  return {
    calls, status, list, save, refreshButton,
    changeUser(user) { auth.currentUser = user; authChanged(user); }
  };
}

async function settle() {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function reminder(name, status = 'sent') {
  return { id: name, name, status, reminderAt: '2026-11-12T16:15:00Z' };
}

test('last requested reminder list wins, even when earlier responses arrive later', async () => {
  const h = harness();
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].options.expectedUid, 'trader-1');
  h.refreshButton.onclick();
  h.refreshButton.onclick();
  assert.equal(h.calls.length, 3);
  h.calls[2].resolve({ reminders: [reminder('Newest')] });
  await settle();
  assert.equal(h.list.rows.length, 1);
  assert.match(h.list.rows[0].children[0].textContent, /Newest/);
  h.calls[0].resolve({ reminders: [reminder('Outdated')] });
  h.calls[1].resolve({ reminders: [reminder('Also outdated')] });
  await settle();
  assert.equal(h.list.rows.length, 1);
  assert.match(h.list.rows[0].children[0].textContent, /Newest/);
});

test('a stale failed refresh does not replace the newer successful state with an error', async () => {
  const h = harness();
  h.refreshButton.onclick();
  h.calls[1].resolve({ reminders: [reminder('Fresh')] });
  await settle();
  h.calls[0].reject(new Error('Old network failure'));
  await settle();
  assert.doesNotMatch(h.status.textContent, /Old network failure/);
  assert.match(h.list.rows[0].children[0].textContent, /Fresh/);
});

test('signing out while a request is running cannot restore the previous account list', async () => {
  const h = harness();
  h.changeUser(null);
  assert.match(h.status.textContent, /Sign in/);
  h.calls[0].resolve({ reminders: [reminder('Private')] });
  await settle();
  assert.equal(h.list.rows.length, 0);
});

test('a successful schedule with a failed list refresh reports schedule success truthfully', async () => {
  const h = harness();
  h.calls[0].resolve({ reminders: [] });
  await settle();
  const promise = h.save.onclick();
  assert.equal(h.calls[1].data.action, 'create');
  h.calls[1].resolve({ ok: true });
  await settle();
  assert.equal(h.calls[2].data.action, 'list');
  h.calls[2].reject(new Error('List offline'));
  await promise;
  assert.match(h.status.textContent, /Email reminder scheduled, but the list could not refresh/);
  assert.doesNotMatch(h.status.textContent, /Reminder could not be scheduled/);
});

test('a failed schedule still reports the actual create error', async () => {
  const h = harness();
  h.calls[0].resolve({ reminders: [] });
  await settle();
  const promise = h.save.onclick();
  h.calls[1].reject(new Error('Verify your email first'));
  await promise;
  assert.equal(h.status.textContent, 'Verify your email first');
});

test('a schedule finishing after account switch cannot show success for the previous account', async () => {
  const h = harness();
  h.calls[0].resolve({ reminders: [] });
  await settle();
  const promise = h.save.onclick();
  h.changeUser({ uid: 'trader-2' });
  h.calls[1].resolve({ ok: true });
  await promise;
  assert.doesNotMatch(h.status.textContent, /Email reminder scheduled/);
  assert.equal(h.calls[2].options.expectedUid, 'trader-2');
  h.calls[2].resolve({ reminders: [] });
  await settle();
});

test('successful cancellation with failed list refresh never claims the cancellation failed', async () => {
  const h = harness();
  h.calls[0].resolve({ reminders: [reminder('Upcoming CPI', 'pending')] });
  await settle();
  const cancel = h.list.rows[0].children[1];
  assert.equal(cancel.textContent, 'Cancel reminder');
  const promise = cancel.onclick();
  assert.equal(h.calls[1].data.action, 'cancel');
  assert.equal(h.calls[1].options.expectedUid, 'trader-1');
  h.calls[1].resolve({ ok: true });
  await settle();
  h.calls[2].reject(new Error('List failed'));
  await promise;
  assert.match(h.status.textContent, /Email reminder cancelled, but the list could not refresh/);
  assert.equal(cancel.disabled, true);
});

test('failed cancellation retains retry access and reports the actual error', async () => {
  const h = harness();
  h.calls[0].resolve({ reminders: [reminder('Upcoming CPI', 'pending')] });
  await settle();
  const cancel = h.list.rows[0].children[1];
  const promise = cancel.onclick();
  h.calls[1].reject(new Error('Could not cancel on server'));
  await promise;
  assert.equal(cancel.disabled, false);
  assert.equal(h.status.textContent, 'Could not cancel on server');
});

for (const [zone, date, time, problem, iso] of [
  ['America/Boise', '2027-03-14', '02:30', 'does not exist'],
  ['America/Boise', '2027-11-07', '01:30', 'occurs twice'],
  ['Australia/Lord_Howe', '2027-10-03', '02:15', 'does not exist'],
  ['Australia/Lord_Howe', '2027-04-04', '01:45', 'occurs twice'],
  ['America/Boise', '2026-12-09', '12:00', null, '2026-12-09T19:00:00Z'],
  ['Asia/Kathmandu', '2027-03-14', '02:30', null, '2027-03-13T20:45:00Z']
]) test(`email scheduling uses the planner resolver in ${zone} at ${date} ${time}`, async t => {
  const previous = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; });
  const h = harness({ inputs: { eventDate: date, eventTime: time } });
  h.calls[0].resolve({ reminders: [] }); await settle();
  const pending = h.save.onclick();
  if (problem) {
    await pending;
    assert.equal(h.calls.length, 1, 'Invalid local time must not reach create');
    assert.match(h.status.textContent, new RegExp(problem));
    assert.equal(h.save.disabled, false, 'The form remains usable after validation fails');
  } else {
    assert.deepEqual(JSON.parse(JSON.stringify(h.calls[1].data)), {
      action: 'create', id: 'test-id', name: 'CPI', note: 'Check DXY',
      eventAt: Date.parse(iso), reminderAt: Date.parse(iso) - 15 * 60000, emailConsent: true
    });
    h.calls[1].resolve({ ok: true }); await settle();
    h.calls[2].resolve({ reminders: [] }); await pending;
    assert.match(h.status.textContent, /Email reminder scheduled/);
  }
});

test('a missing planner resolver fails closed without scheduling or changing consent', async () => {
  const h = harness({ missingResolver: true });
  h.calls[0].resolve({ reminders: [] }); await settle();
  await h.save.onclick();
  assert.equal(h.calls.length, 1);
  assert.match(h.status.textContent, /Could not validate the event time/);
  assert.equal(h.save.disabled, false);
});

test('unchecked email consent remains false for server validation', async () => {
  const h = harness({ emailConsent: false });
  h.calls[0].resolve({ reminders: [] }); await settle();
  const pending = h.save.onclick();
  assert.equal(h.calls[1].data.emailConsent, false, 'Scheduling must not silently opt in');
  h.calls[1].reject(new Error('Email consent required')); await pending;
  assert.equal(h.status.textContent, 'Email consent required');
});
