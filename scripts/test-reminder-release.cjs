'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {ASSETS, ASSET_VERSIONS, SCOPED_ASSET_VERSIONS, VERSION, rewriteReferences} = require('./build-release-assets.cjs');

test('the planner fetches the local-time validation release even with the prior reminder module cached', () => {
  const asset = 'assets/js/cloud-reminders.js', pin = '20261210-reminder-local-time-1';
  assert.equal(SCOPED_ASSET_VERSIONS[asset], pin);
  assert.equal(ASSET_VERSIONS[asset], pin);
  assert(ASSETS.includes(asset));
  assert.notEqual(pin, VERSION, 'The reminder fix needs a new URL for warm clients');
  const page = fs.readFileSync(path.join(__dirname, '../tools/calendar-alerts.html'), 'utf8');
  const urls = [...page.matchAll(/<script\b[^>]*\bsrc="([^"]*cloud-reminders\.js[^"<>]*)"/g)].map(match => match[1]);
  assert.deepEqual(urls, ['/assets/js/cloud-reminders.js?v=' + pin]);
  assert.equal(rewriteReferences(page, 'tools/calendar-alerts.html', new Set(ASSETS)), page, 'The final build must preserve the checked-in release URL');

  const before = `<script src="/assets/js/cloud-reminders.js?v=${VERSION}"></script><script src="/assets/js/cloud-client.js?v=${VERSION}"></script>`;
  const after = rewriteReferences(before, 'tools/calendar-alerts.html', new Set([asset]));
  assert.equal(after, `<script src="/assets/js/cloud-reminders.js?v=${pin}"></script><script src="/assets/js/cloud-client.js?v=${VERSION}"></script>`);
  assert.equal(rewriteReferences(after, 'tools/calendar-alerts.html', new Set([asset])), after);
});
