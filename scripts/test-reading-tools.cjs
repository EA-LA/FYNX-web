/* Reading tools: "How this affects you" only appears for stories that clearly fit a topic. */
'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
global.window = {}; global.document = {readyState: 'complete', querySelector: () => null, getElementById: () => null, head: {append() {}}, createElement: () => ({})}; global.addEventListener = () => {};
require('../assets/js/reading-tools.js');
const t = (title, body) => window.FynxReadingTools.topicsFor(title, body).map(x => x.id);
test('stories are matched to plain-language topics from their own title and text', () => {
  assert.deepEqual(t('Fed cuts rates by a quarter point', 'The Federal Reserve lowered interest rates; Treasury yields fell.'), ['rates']);
  assert.deepEqual(t('US inflation cools in November', 'CPI rose 0.2% as consumer prices eased'), ['inflation']);
  assert.deepEqual(t('Oil jumps as OPEC extends cuts', 'Brent crude rose; gasoline may follow'), ['energy']);
  assert.ok(t('10-year Treasury yield holds above 5% as traders look ahead to jobs data', 'payrolls').includes('rates'));
});
test('stories that do not clearly fit get no section, and at most two topics are shown', () => {
  assert.deepEqual(t('Apple unveils new iPhone design', 'The company showed a thinner phone.'), []);
  assert.deepEqual(t('Weather delays launch', 'A storm moved in.'), []);
  assert.ok(t('Fed, inflation, jobs, oil and the dollar', 'rates inflation payrolls crude dollar tariffs bitcoin').length <= 2);
});
test('every topic has a title and at least three points', () => {
  for (const x of window.FynxReadingTools.TOPICS) { assert.ok(x.title); assert.ok(x.points.length >= 3); }
});
