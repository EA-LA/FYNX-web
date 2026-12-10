'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
process.env.TZ = 'America/Los_Angeles';
const html = fs.readFileSync('tools/calendar-alerts.html', 'utf8');
const match = html.match(/<script>\s*(const THEME_KEY = "fynx_theme";[\s\S]*?)<\/script>/);
assert.ok(match, 'Calendar browser-alert source is present');
const source = match[1];
function mount(alerts, nowISO, Notification, download = {}) {
  const nodes = new Map(), listeners = {};
  let interval;
  const exported = [];
  const saved = { fynx_calendar_alerts: JSON.stringify(alerts) };
  const classes = { add() {}, remove() {}, contains() { return false; } };
  const get = id => {
    if (!nodes.has(id)) nodes.set(id, {
      value: '', textContent: '', innerHTML: '', className: '',
      querySelectorAll() { return []; },
      addEventListener(type, cb) { listeners[id + ':' + type] = cb; },
      classList: classes
    });
    return nodes.get(id);
  };
  class FixedDate extends Date {
    constructor(...args) { if (args.length) super(...args); else super(nowISO); }
    static now() { return new Date(nowISO).getTime(); }
  }
  const context = {
    document: { body: { classList: classes, appendChild() {} }, getElementById: get,
      createElement() { return { click() { if (download.failClick) throw new Error('Download blocked'); }, remove() { download.removed = (download.removed || 0) + 1; } }; } },
    Blob: class { constructor(parts) { exported.push(parts.join('')); } },
    URL: { createObjectURL() { if (download.failURL) throw new Error('URL unavailable'); return 'blob:fixture'; }, revokeObjectURL() { download.revoked = (download.revoked || 0) + 1; } },
    setTimeout(callback) { if (download.runCleanup) callback(); },
    window: { FynxPreferences: { getItem() { return null; }, setItem() {} }, addEventListener() {} },
    localStorage: {
      getItem(key) { return Object.hasOwn(saved, key) ? saved[key] : null; },
      setItem(key, value) { saved[key] = value; }
    },
    crypto: { randomUUID() { return 'new-test-alert'; } },
    Date: FixedDate, TextEncoder, setInterval(callback) { interval = callback; }, console
  };
  if (Notification) {
    context.Notification = Notification;
    context.window.Notification = Notification;
  }
  vm.runInNewContext(source, context, { timeout: 1500 });
  return { get, listeners, saved, context, exported, tick(iso) { nowISO = iso; interval(); } };
}
const malicious = {
  id: 'a" onmouseover="alert(1)',
  name: '<img src=x onerror=alert(1)>',
  note: '</div><script>alert(1)</script>',
  category: '<svg onload=alert(1)>',
  impact: 'high',
  date: '2026-12-01', time: '12:00', reminderOffset: 15,
  notified: false
};
const a = mount([malicious], '2026-11-10T01:30:00Z');
const markup = a.get('alertsList').innerHTML;
assert.ok(markup.includes('&lt;img src=x onerror=alert(1)&gt;'), 'name escaped as text');
assert.ok(markup.includes('&lt;script&gt;alert(1)&lt;/script&gt;'), 'note escaped as text');
assert.ok(markup.includes('&lt;svg onload=alert(1)&gt;'), 'category escaped as text');
assert.ok(markup.includes('a&quot; onmouseover=&quot;alert(1)'), 'identifier escaped in attribute');
assert.ok(!markup.includes('<img') && !markup.includes('<script') && !markup.includes('<svg'), 'no executable injected markup');
assert.ok(!markup.includes(' onclick='), 'deletion no longer uses inline JS');
assert.ok(markup.includes('aria-label="Delete '), 'delete control has an accessible name');
assert.ok(markup.includes('data-ics-id='), 'existing calendar download action is preserved');
assert.match(markup, /Legacy alert: uses device-local time/);
assert.equal(a.get('eventDate').value, '2026-11-09', 'defaults to local day, not UTC day');
assert.equal(a.get('eventTime').value, '18:30', 'defaults to local time plus one hour');
const handler = a.listeners['alertsList:click'];
assert.equal(typeof handler, 'function', 'delegated delete handler is installed');
handler({ target: { closest(selector) {
  return selector === '[data-delete-id]' ? { getAttribute(name) {
    assert.equal(name, 'data-delete-id'); return malicious.id;
  } } : null;
} } });
assert.equal(JSON.parse(a.saved.fynx_calendar_alerts).length, 0, 'delete works without inline JavaScript');
const b = mount([], '2026-11-09T07:30:00Z');
assert.equal(b.get('eventDate').value, '2026-11-09', 'midnight rollover uses local date');
assert.equal(b.get('eventTime').value, '00:30', 'midnight rollover uses local time');
const c = mount({ unexpected: 'data' }, '2026-11-10T01:30:00Z');
assert.ok(c.get('alertsList').innerHTML.includes('No alerts saved yet'), 'invalid stored shape cannot crash render');
const d = mount([null, false, 'bad', [], malicious], '2026-11-10T01:30:00Z');
assert.ok(d.get('alertsList').innerHTML.includes('&lt;img'), 'invalid entries are ignored while valid alerts remain');
// An unavailable or failing browser popup must not consume a reminder.
const pending = { ...malicious, id: 'pending', name: 'Scheduled release',
  date: '2026-11-09', time: '18:40', reminderOffset: 15 };
const now = '2026-11-10T02:30:00Z';
const wasNotified = fixture => JSON.parse(fixture.saved.fynx_calendar_alerts)[0].notified;
const unsupported = mount([pending], now);
assert.equal(wasNotified(unsupported), false, 'unsupported notifications leave the reminder pending');
assert.match(unsupported.get('statusTitle').textContent, /is close/, 'in-page warning still works');

let attempts = 0, delivered = 0, fail = true;
function MockNotification() {
  attempts++;
  if (fail) throw new TypeError('constructor unsupported');
  delivered++;
}
MockNotification.permission = 'denied';
const retry = mount([pending], now, MockNotification);
assert.equal(attempts, 0, 'denied permission does not attempt a popup');
assert.equal(wasNotified(retry), false, 'denied permission does not consume the reminder');
MockNotification.permission = 'granted';
vm.runInNewContext('checkAlerts()', retry.context);
assert.equal(attempts, 1);
assert.equal(wasNotified(retry), false, 'constructor failure leaves the reminder pending');
assert.match(retry.get('statusTitle').textContent, /is close/, 'constructor failure does not prevent the warning');
fail = false;
vm.runInNewContext('checkAlerts()', retry.context);
assert.equal(delivered, 1);
assert.equal(wasNotified(retry), true, 'successful construction records the reminder');
vm.runInNewContext('checkAlerts()', retry.context);
assert.equal(attempts, 2, 'successful reminders are not retried');
assert.equal(delivered, 1);

// Save in Boise, then reopen the exact stored bytes in Los Angeles.
function add(fixture, name, date, time) {
  Object.entries({eventName:name,eventDate:date,eventTime:time,reminderOffset:'15',eventCategory:'employment',eventImpact:'high'})
    .forEach(([k,v]) => { fixture.get(k).value = v; });
  fixture.listeners['addAlertBtn:click']();
}
process.env.TZ = 'America/Boise';
const boise = mount([], '2026-11-30T21:45:00Z');
add(boise, 'Synthetic release', '2026-12-10', '06:30');
const [instant] = JSON.parse(boise.saved.fynx_calendar_alerts);
assert.equal(instant.eventAt, Date.parse('2026-12-10T13:30:00Z'));
assert.match(boise.get('statusDesc').textContent, /06:30 AM.*MST/);
vm.runInNewContext('downloadCalendarFile("new-test-alert")', boise.context);
assert.match(boise.exported[0], /DTSTART:20261210T133000Z/);
for (const [date,time,message] of [
  ['2026-03-08','02:30',/does not exist/],
  ['2026-11-01','01:30',/occurs twice/],
  ['2026-02-30','12:00',/does not exist/]
]) {
  add(boise, 'Invalid local time', date, time);
  assert.match(boise.get('statusDesc').textContent, message);
  assert.equal(JSON.parse(boise.saved.fynx_calendar_alerts).length, 1);
}
process.env.TZ = 'America/Los_Angeles';
const {eventAt: _unused, ...legacy} = {...instant, id:'legacy'};
const la = mount([instant, legacy], '2026-12-10T13:14:00Z');
assert.match(la.get('alertsList').innerHTML, /05:30 AM.*PST/);
assert.match(la.get('alertsList').innerHTML, /06:30 AM.*PST/);
assert.match(la.get('alertsList').innerHTML, /Original time zone was not saved/);
vm.runInNewContext('downloadCalendarFile("new-test-alert"); downloadCalendarFile("legacy")', la.context);
assert.match(la.exported[0], /DTSTART:20261210T133000Z/);
assert.match(la.exported[0], /TRIGGER:-PT15M/);
assert.match(la.exported[1], /DTSTART:20261210T143000Z/);
assert.deepEqual(JSON.parse(la.saved.fynx_calendar_alerts), [instant,legacy], 'reading or exporting legacy records never guesses a stored instant');
const badInstant = mount([{...instant,eventAt:'bad'}], '2026-12-10T13:14:00Z');
assert.match(badInstant.get('alertsList').innerHTML, /Saved time unavailable/);
assert.doesNotMatch(badInstant.get('alertsList').innerHTML, /data-ics-id/);
vm.runInNewContext('downloadCalendarFile("new-test-alert")', badInstant.context);
assert.equal(badInstant.exported.length, 0, 'a corrupt explicit timestamp cannot fall back to wall time');
let due = 0;
function MockInstantNotification(){ due++; }
MockInstantNotification.permission = 'granted';
const dueLA = mount([instant,legacy], '2026-12-10T13:16:00Z', MockInstantNotification);
assert.deepEqual(JSON.parse(dueLA.saved.fynx_calendar_alerts).map(row=>row.notified), [true,false]);
assert.equal(due, 1, 'only the fixed-time alert fired at the stable UTC instant');
console.log('Calendar alerts: safe local date/time, legacy compatibility, fixed UTC display/export and notification retry passed.');

// Exports must preserve characters after an actual UTF-8 encode/decode,
// as Blob does in the browser, and count the fold's leading space.
function calendarBytes(name, note = '') {
  const t = mount([{...instant, name, note}], '2026-12-10T13:14:00Z');
  vm.runInNewContext('downloadCalendarFile("new-test-alert")', t.context);
  const text = Buffer.from(t.exported[0], 'utf8').toString('utf8');
  return {text, lines:text.split('\r\n'), unfolded:text.replace(/\r\n /g,'').split('\r\n')};
}
{
  const names = ['é'.repeat(62), 'a'.repeat(61) + '📅', '会議'.repeat(58) + '📈'];
  const note = '日程'.repeat(42) + ',;\\\r\nsecond\rthird\nlast';
  for (const name of names) {
    const {text, lines, unfolded} = calendarBytes(name,note);
    assert.ok(lines.every(line => Buffer.byteLength(line, 'utf8') <= 75), 'each physical line is at most 75 UTF-8 bytes');
    assert.ok(lines.some(line => line.startsWith(' ')), 'long values are folded');
    assert.doesNotMatch(text, /\uFFFD/, 'UTF-8 encoding never replaces a split surrogate pair');
    assert.ok(unfolded.includes('SUMMARY:'+name));
    assert.ok(unfolded.includes('DESCRIPTION:'+name), 'alarm repeats the whole title');
    assert.ok(unfolded.some(line=>line.includes('日程'.repeat(42)+'\\,\\;\\\\\\nsecond\\nthird\\nlast')), 'escape sequences unfold without losing delimiters or newlines');
    assert.ok(unfolded.includes('DTSTART:20261210T133000Z'));
    assert.ok(unfolded.includes('TRIGGER:-PT15M'));
  }
  for (const tail of ['📅', ',', ';', '\\']) {
    assert.ok(calendarBytes('a'.repeat(299)+tail).unfolded.includes('SUMMARY:'+'a'.repeat(299)), 'cap omits a whole scalar or escaped token');
  }
  assert.ok(calendarBytes('a'.repeat(298)+'📅').unfolded.includes('SUMMARY:'+'a'.repeat(298)+'📅'), 'a full scalar that fits the cap is preserved');
  const boundary = calendarBytes('a'.repeat(67)+'b').lines;
  const start = boundary.findIndex(line => line.startsWith('SUMMARY:'));
  assert.equal(Buffer.byteLength(boundary[start]), 75);
  assert.equal(boundary[start+1], ' b');
}
console.log('Calendar alerts: UTF-8 byte folding, continuation space, scalar-safe cap and escaped text passed.');

// Next Alert is ordered by reminder time, independently of Nearest Event.
// Use only reminder offsets available in the public form.
{
  const now = '2026-12-10T12:00:00Z';
  const start = Date.parse(now);
  const first = {...instant, id:'first', name:'First event', eventAt:start + 60 * 60000, reminderOffset:5};
  const early = {...instant, id:'early', name:'Earlier reminder', eventAt:start + 150 * 60000, reminderOffset:120};
  const passed = {...instant, id:'passed', name:'Past reminder', eventAt:start + 15 * 60000, reminderOffset:30};
  const invalid = {...instant, id:'invalid', name:'Invalid time', eventAt:'bad'};
  for (const [rows, next, nearest] of [
    [[first, early], early.name, first.name],
    [[early, first], early.name, first.name],
    [[passed, early, first], early.name, passed.name],
    [[first], first.name, first.name],
    [[passed], 'Passed', passed.name],
    [[], '—', '—'],
    [[invalid, first, early], early.name, first.name]
  ]) {
    const fixture = mount(rows, now);
    assert.equal(fixture.get('nextAlertValue').textContent, next);
    assert.equal(fixture.get('nearestEventValue').textContent, nearest);
    assert.deepEqual(JSON.parse(fixture.saved.fynx_calendar_alerts), rows, 'rendering must not reorder stored alerts');
    if (next === early.name) {
      assert.equal(fixture.get('nextAlertSub').textContent,
        'Reminder at ' + vm.runInNewContext('formatDateTime(new Date(' + (start + 30 * 60000) + '))', fixture.context));
    }
  }
}
console.log('Calendar alerts: future reminder ordering independent of event order passed.');

// Bulk export includes only future, usable browser events, preserves their UTC instants and lead times,
// and uses the same calendar identities as the existing single-alert action.
const batchNow = '2026-12-08T12:00:00Z';
const timely = [{...malicious, id:'later', name:'Later; release', eventAt:Date.parse('2026-12-09T17:30:00Z'), reminderOffset:30},
  {...malicious, id:'first', name:'First, release', eventAt:Date.parse('2026-12-09T15:30:00Z'), reminderOffset:10}];
const batchFixture = [...timely,
  {...timely[1], name:'Duplicate record'},
  {...timely[0], id:'old', name:'Past release', eventAt:Date.parse(batchNow)},
  {...timely[0], id:'invalid', name:'Invalid instant', eventAt:'2026-12-09T12:00:00Z'},
  {...timely[0], id:'sample-1', name:'US CPI'}];
const batch = mount(batchFixture,batchNow);
assert.equal(batch.get('exportUpcomingBtn').disabled,false);
const savedBeforeBatch = batch.saved.fynx_calendar_alerts;
batch.listeners['exportUpcomingBtn:click']();
assert.equal(batch.saved.fynx_calendar_alerts,savedBeforeBatch,'export never changes alerts');
const bulkIcs = batch.exported[0];
assert.equal((bulkIcs.match(/BEGIN:VCALENDAR/g)||[]).length,1);
assert.equal((bulkIcs.match(/BEGIN:VEVENT/g)||[]).length,2);
assert.match(bulkIcs,/UID:first@fynxfinanceworld\.com[\s\S]*DTSTART:20261209T153000Z[\s\S]*TRIGGER:-PT10M[\s\S]*UID:later@fynxfinanceworld\.com[\s\S]*DTSTART:20261209T173000Z[\s\S]*TRIGGER:-PT30M/);
assert.ok(bulkIcs.includes('SUMMARY:First\\, release'));
assert.ok(bulkIcs.includes('SUMMARY:Later\\; release'));
assert.doesNotMatch(bulkIcs,/Duplicate record|Past release|Invalid instant|US CPI/);
assert.match(batch.get('exportUpcomingStatus').textContent,/2 upcoming events/);
vm.runInNewContext("downloadCalendarFile('first')",batch.context);
assert.match(batch.exported[1],/UID:first@fynxfinanceworld\.com[\s\S]*TRIGGER:-PT10M/);
const emptyBulk = mount([batchFixture[3],batchFixture[4]],batchNow);
assert.equal(emptyBulk.get('exportUpcomingBtn').disabled,true);
emptyBulk.listeners['exportUpcomingBtn:click']();
assert.deepEqual(emptyBulk.exported,[]);


// Single and bulk downloads must report failures without leaking temporary
// elements or URLs. A stale per-row button must not export an expired event.
{
  const now = '2026-12-10T13:14:00Z';
  const row = { id:'export-test', name:'Synthetic release', date:'2026-12-10', time:'06:30', eventAt:Date.parse('2026-12-10T13:30:00Z'), impact:'high', category:'employment', reminderOffset:15, notified:false };
  const expired = mount([{...row, eventAt:Date.parse(now)}], now);
  vm.runInNewContext("downloadCalendarFile('export-test')", expired.context);
  assert.equal(expired.exported.length, 0);
  assert.equal(expired.get('statusTitle').textContent, 'Event already passed');
  for (const fail of ['failClick', 'failURL']) {
    const download = { [fail]:true, runCleanup:true };
    const fixture = mount([row], now, undefined, download);
    const stored = fixture.saved.fynx_calendar_alerts;
    vm.runInNewContext("downloadCalendarFile('export-test')", fixture.context);
    assert.equal(fixture.get('statusTitle').textContent, 'Calendar file unavailable');
    assert.match(fixture.get('statusDesc').textContent, /could not prepare/);
    fixture.listeners['exportUpcomingBtn:click']();
    assert.match(fixture.get('exportUpcomingStatus').textContent, /could not prepare/);
    assert.equal(download.removed || 0, fail === 'failClick' ? 2 : 0);
    assert.equal(download.revoked || 0, fail === 'failClick' ? 2 : 0);
    assert.equal(fixture.saved.fynx_calendar_alerts, stored);
    download[fail] = false;
    vm.runInNewContext("downloadCalendarFile('export-test')", fixture.context);
    assert.equal(fixture.get('statusTitle').textContent, 'Calendar file ready');
    assert.equal(download.removed || 0, fail === 'failClick' ? 3 : 1);
    assert.equal(download.revoked || 0, fail === 'failClick' ? 3 : 1);
    assert.equal(fixture.saved.fynx_calendar_alerts, stored);
  }
  const invalid = mount([{...row, eventAt:'invalid'}], now);
  vm.runInNewContext("downloadCalendarFile('export-test')", invalid.context);
  assert.equal(invalid.exported.length, 0);
  assert.match(invalid.get('statusDesc').textContent, /saved event time is unavailable/);
}
console.log('Calendar alerts: stale export guard, failure status, retry, and URL cleanup passed.');

const countdown = mount([{
  id:'countdown', name:'Synthetic release', date:'2026-12-10', time:'12:00',
  eventAt:Date.parse('2026-12-10T20:00:00Z'), impact:'high', category:'TEST',
  reminderOffset:5, notified:false
}], '2026-12-10T19:54:00Z');
assert.equal(countdown.get('nextAlertValue').textContent, 'Synthetic release');
assert.equal(countdown.get('nearestEventValue').textContent, 'Synthetic release');
const beforeTick = countdown.saved.fynx_calendar_alerts;
countdown.tick('2026-12-10T19:56:00Z');
assert.equal(countdown.get('nextAlertValue').textContent, 'Passed', 'summary follows the clock even when no notification is delivered');
assert.equal(countdown.get('nearestEventValue').textContent, 'Synthetic release');
countdown.tick('2026-12-10T20:00:00Z');
assert.equal(countdown.get('nearestEventValue').textContent, 'Passed', 'an event expires at its scheduled instant');
assert.equal(countdown.get('exportUpcomingBtn').disabled, true);
assert.equal(countdown.saved.fynx_calendar_alerts, beforeTick, 'display updates do not write saved alerts');
