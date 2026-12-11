'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { loadBars, summarize, MARKET_PROVENANCE } = require('./refresh-public-research.cjs');

const DAY = 86400000;
const day = i => new Date(Date.UTC(2025, 0, 1) + i * DAY).toISOString();
const market = { id: 'XAUUSD', dukascopy: 'xauusd' };
const dates = { from: day(0), to: day(401) };
const sourceURL = 'https://www.dukascopy.com/swiss/english/marketwatch/historical/';
const observedBars = () => Array.from({ length: 400 }, (_, i) => ({
  time: day(i), open: 100 + i, high: 102 + i, low: 99 + i, close: 101 + i, volume: null,
}));
function archive() {
  const bars = observedBars();
  return { symbol: market.id, timeframe: 'D1', source: 'Dukascopy', sourceURL,
    requestedFrom: dates.from, requestedTo: day(400), from: bars[0].time, to: bars.at(-1).time,
    updatedAt: day(400), status: 'historical', priceSide: 'bid', completeBarsOnly: true, bars };
}
async function fixture(t, previous = archive()) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fynx-research-contract-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'bars', `${market.id}-D1.json`);
  await fs.mkdir(path.dirname(file));
  const bytes = previous ? JSON.stringify(previous) + '\n' : null;
  if (bytes) await fs.writeFile(file, bytes);
  return { dir, previous, unchanged: async () => {
    if (bytes) assert.equal(await fs.readFile(file, 'utf8'), bytes, 'loadBars never mutates the published archive');
    else await assert.rejects(fs.readFile(file), { code: 'ENOENT' });
  } };
}
function mixedArchive() {
  const data = archive();
  data.source = 'Dukascopy + Yahoo';
  data.recentSource = 'Yahoo Finance (scaled to Dukascopy)';
  data.recentSourceURL = 'https://finance.yahoo.com/';
  data.recentFrom = day(350);
  // Outside the usual fourteen-day correction overlap: this used to survive
  // primary recovery while all indication of its different source disappeared.
  data.bars[360] = { time: day(360), open: 777, high: 777, low: 777, close: 777, volume: null };
  return data;
}

for (const providerFailure of ['access-denied', 'connection', 'rate-limited']) {
  test(`${providerFailure} preserves genuine observations and retrieval dates without replacing the quote basis`, async t => {
    const saved = await fixture(t);
    let calls = 0;
    const result = await loadBars(saved.dir, market, dates, { history: async () => {
      calls++;
      throw Object.assign(new Error('private-upstream-detail'), { providerFailure });
    } });
    assert.equal(calls, 1);
    assert.equal(result.status, 'stale');
    assert.equal(result.updatedAt, saved.previous.updatedAt);
    assert.equal(result.to, saved.previous.to);
    assert.equal(result.requestedTo, saved.previous.requestedTo);
    assert.equal(result.source, 'Dukascopy');
    assert.equal(result.priceSide, 'bid');
    assert.deepEqual(result.bars, saved.previous.bars);
    assert.doesNotMatch(JSON.stringify(result), /private-upstream-detail|Yahoo/);
    assert.deepEqual(summarize(result), { ...summarize(saved.previous), status: 'stale' });
    await saved.unchanged();
  });
}

for (const [label, mark] of [
  ['scaled futures fallback', rows => Object.assign(rows, { fallback: true, fallbackTicker: 'GC=F', fallbackScale: 0.98 })],
  ['fallback scale without the transient flag', rows => Object.assign(rows, { fallbackScale: 1 })],
  ['unadjusted Yahoo quote', rows => Object.assign(rows, { source: 'Yahoo Finance', priceSide: 'last' })],
  ['non-bid quote', rows => Object.assign(rows, { priceSide: 'ask' })],
  ['row-level fallback attribution', rows => { rows[0].source = 'Yahoo Finance'; return rows; }],
]) {
  test(`loadBars refuses a ${label} without losing genuine saved observations`, async t => {
    const saved = await fixture(t);
    const result = await loadBars(saved.dir, market, dates, { history: async ({ from }) => mark(observedBars().filter(b => b.time >= from)) });
    assert.equal(result.status, 'stale');
    assert.deepEqual(result.bars, saved.previous.bars);
    assert.equal(result.updatedAt, saved.previous.updatedAt);
    assert.equal(result.source, 'Dukascopy');
    await saved.unchanged();
  });
}

test('an unverified fallback cannot create a new public archive', async t => {
  const saved = await fixture(t, null);
  await assert.rejects(loadBars(saved.dir, market, dates, { history: async () => Object.assign(observedBars(), {
    fallback: true, fallbackTicker: 'GC=F', fallbackScale: 1,
  }) }), /instrument or price basis is unverified; no previous observations available/);
  await saved.unchanged();
});

test('normal primary corrections remain incremental and retain the unadjusted bid contract', async t => {
  const saved = await fixture(t);
  const result = await loadBars(saved.dir, market, dates, { history: async args => {
    assert.equal(args.from, day(385));
    assert.equal(args.to, dates.to);
    assert.equal(args.symbol, market);
    assert.equal(args.timeframe, 'D1');
    const rows = observedBars().filter(b => b.time >= args.from);
    rows[0].close += 0.5;
    return rows;
  } });
  assert.equal(result.status, 'historical');
  assert.equal(result.source, 'Dukascopy');
  assert.equal(result.priceSide, 'bid');
  assert.deepEqual(result.bars.slice(0, 385), saved.previous.bars.slice(0, 385));
  assert.equal(result.bars[385].close, saved.previous.bars[385].close + 0.5);
  await saved.unchanged();
});

test('primary recovery replaces all mixed-source history before restoring Dukascopy attribution', async t => {
  const saved = await fixture(t, mixedArchive());
  const result = await loadBars(saved.dir, market, dates, { history: async args => {
    assert.equal(args.from, dates.from, 'do not preserve old fallback rows outside the recent overlap');
    assert.equal(args.reference, undefined, 'no synthetic prices are supplied for alignment');
    return observedBars();
  } });
  assert.deepEqual(result.bars, observedBars());
  assert.notEqual(result.bars[360].close, 777);
  assert.equal(result.source, 'Dukascopy');
  assert.equal(result.priceSide, 'bid');
  assert.equal(result.recentSource, undefined);
  assert.equal(result.recentFrom, undefined);
  assert.equal(summarize(result).source, 'Dukascopy');
  await saved.unchanged();
});

for (const [label, history] of [
  ['primary outage', async () => { throw Object.assign(new Error('private-upstream-detail'), { providerFailure: 'access-denied' }); }],
  ['only a recent overlap', async () => observedBars().slice(385)],
  ['truncated history with more than 252 rows', async () => observedBars().slice(100)],
  ['another marked fallback', async () => Object.assign(observedBars(), { fallback: true })],
]) {
  test(`mixed-source recovery fails closed on ${label} and never relabels old proxy prices`, async t => {
    const saved = await fixture(t, mixedArchive());
    await assert.rejects(loadBars(saved.dir, market, dates, { history }), error => {
      assert.equal(error.code, MARKET_PROVENANCE);
      assert.match(error.message, /previous observations contain an unverified instrument or price basis/);
      assert.match(error.message, /complete primary-provider refresh is required/);
      assert.doesNotMatch(error.message, /private-upstream-detail/);
      return true;
    });
    await saved.unchanged();
  });
}

test('persisted row-level foreign provenance also requires full primary recovery', async t => {
  const previous = archive();
  previous.bars[360].source = 'Yahoo Finance';
  const saved = await fixture(t, previous);
  const result = await loadBars(saved.dir, market, dates, { history: async args => {
    assert.equal(args.from, dates.from);
    return observedBars();
  } });
  assert.equal(result.bars[360].source, undefined);
  assert.deepEqual(result.bars, observedBars());
  await saved.unchanged();
});
