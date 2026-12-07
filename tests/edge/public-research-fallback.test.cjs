const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../../assets/js/edge/public-research.js'), 'utf8');
const snapshot = asOf => ({
  publicResearch: true, guest: true, asOf, generatedAt: asOf,
  markets: [{symbol: 'EURUSD', state: {regime: 'test'}, price: {}, events: {},
    positioning: {net: []}, fits: [], tradePlans: {}}],
  strategies: [], regimeMap: []
});
const older = snapshot('2026-11-22T00:00:00Z');
const newer = snapshot('2026-12-05T00:00:00Z');
const latest = snapshot('2026-12-06T00:00:00Z');

function fixture() {
  let now = 0, responses = [];
  const context = {
    window: {FynxResearchService: {production: true}},
    Date: class extends Date {static now() {return now;}},
    AbortSignal: {timeout: () => undefined},
    structuredClone,
    fetch: async () => {
      const payload = responses.shift();
      return {ok: !!payload, json: async () => payload};
    }
  };
  const load = vm.runInNewContext(source.replace('export async function', 'async function') + '\npublishedResearch;', context);
  return {load, next: (...values) => {now += 300001; responses = values;}};
}
test('published research retains newer data when scheduled mirror fails and release is older', async () => {
  const {load, next} = fixture();
  next(newer);
  assert.equal((await load()).asOf, newer.asOf);
  next(null, older);
  assert.equal((await load()).asOf, newer.asOf);
});
test('published research checks second mirror if first snapshot is older than cache', async () => {
  const {load, next} = fixture();
  next(newer);
  await load();
  next(older, latest);
  assert.equal((await load()).asOf, latest.asOf);
});
test('published research preserves last snapshot during complete outage and isolates view mutations', async () => {
  const {load, next} = fixture();
  next(newer);
  await load();
  next(null, null);
  const view = await load('EURUSD');
  assert.equal(view.asOf, newer.asOf);
  view.market.symbol = 'OTHER';
  assert.equal((await load('EURUSD')).market.symbol, 'EURUSD');
});
