'use strict';
const {test} = require('node:test'), assert = require('node:assert/strict');
const K = require('./investor-kit-core.cjs'), {createResearchService} = require('./research-data.cjs');

test('FRED CSV parses both header styles, skips missing values and rejects bad layouts', () => {
  const rows = K.parseFredCsv('observation_date,UNRATE\n2026-02-01,4.2\n2026-01-01,4.1\n2026-03-01,.\n', 'UNRATE');
  assert.deepEqual(rows, [{date: '2026-01-01', value: 4.1}, {date: '2026-02-01', value: 4.2}]);
  assert.equal(K.parseFredCsv('DATE,FEDFUNDS\n2026-01-01,3.5', 'FEDFUNDS')[0].value, 3.5);
  assert.throws(() => K.parseFredCsv('DATE,OTHER\n2026-01-01,1', 'UNRATE'));
  assert.throws(() => K.parseFredCsv('DATE,UNRATE\n2026-01-01,1\n2026-01-01,2', 'UNRATE'));
});
test('year-over-year inflation compares the same month a year earlier', () => {
  const r = K.yoy([{date: '2025-01-01', value: 100}, {date: '2025-02-01', value: 101}, {date: '2026-01-01', value: 103}, {date: '2026-02-01', value: 103.02}]);
  assert.deepEqual(r, [{date: '2026-01-01', value: 3}, {date: '2026-02-01', value: 2}]);
});
test('macro series reports latest, previous and change; story names the biggest move and the real rate', () => {
  const cpi = K.macroSeries(K.FRED_SERIES[0], [{date: '2025-01-01', value: 100}, {date: '2025-02-01', value: 100}, {date: '2026-01-01', value: 103}, {date: '2026-02-01', value: 103.5}], '2016-01-01');
  assert.equal(cpi.latest.value, 3.5); assert.equal(cpi.change, 0.5);
  const ff = K.macroSeries(K.FRED_SERIES[3], [{date: '2026-01-01', value: 4.33}, {date: '2026-02-01', value: 4.33}], '2016-01-01');
  const story = K.macroStory([cpi, ff]);
  assert.match(story[0], /Biggest move.*Consumer prices.*\+0\.50/);
  assert.ok(story.some(s => /Real policy rate.*0\.83%.*restrictive/.test(s)));
});

const para = (seed, n = 40) => Array.from({length: n}, (_, i) => `w${seed}x${i}`).join(' ');
const doc = paras => `<html><body><p>Table of Contents</p><p>Item 1A. Risk Factors ........ 12</p><p>Item 1B. Unresolved Staff Comments 30</p>
  <p>Item 1. Business</p><p>${'filler '.repeat(400)}</p><p>Item 1A. Risk Factors</p>${paras.map(p => `<p>${p}</p>`).join('')}<p>${'more '.repeat(450)}</p>
  <p>Item 1B. Unresolved Staff Comments</p><p>None.</p><p>Item 2. Properties</p></body></html>`;
test('risk section skips the table of contents and keeps paragraphs', () => {
  const sec = K.riskSection(K.htmlToLines(doc([para(1), para(2)])));
  assert.ok(sec.includes('w1x0') && sec.includes('w2x39') && !/Unresolved/.test(sec));
  assert.equal(K.riskParagraphs(sec).length, 3);
});
test('risk diff counts new, rewritten, removed and unchanged paragraphs with FYNX topics', () => {
  const keep = para(1), edit = para(2), gone = para(3) + ' our supply chain depends on a single source supplier';
  const editNew = edit.split(' ').slice(0, 24).join(' ') + ' ' + para(9, 16);
  const added = para(4) + ' new tariffs and export controls on China and artificial intelligence regulation';
  const prev = K.riskSection(K.htmlToLines(doc([keep, edit, gone]))), next = K.riskSection(K.htmlToLines(doc([keep, editNew, added])));
  const d = K.diffRisks(prev, next);
  assert.equal(d.added, 1); assert.equal(d.removed, 1); assert.equal(d.rewritten, 1); assert.equal(d.unchanged, 2);
  for (const t of ['tariffs', 'export', 'china', 'ai', 'regulation']) assert.equal(d.addedTopics[t], 1, t);
  assert.equal(d.removedTopics.supply, 1);
  assert.ok(!JSON.stringify(d).includes('w4x'), 'no company text in the result');
});
test('annual reports pick the two latest 10-K main documents', () => {
  const sub = {filings: {recent: {form: ['8-K', '10-K', '10-Q', '10-K', '10-K'], accessionNumber: ['0000000001-26-000001', '0000000001-26-000002', '0000000001-25-000003', '0000000001-25-000004', '0000000001-24-000005'],
    primaryDocument: ['a.htm', 'k26.htm', 'q.htm', 'k25.htm', 'k24.htm'], filingDate: ['2026-03-01', '2026-02-01', '2025-11-01', '2025-02-01', '2024-02-01'], reportDate: ['', '2025-12-31', '', '2024-12-31', '2023-12-31']}}};
  assert.deepEqual(K.annualReports(sub).map(r => r.doc), ['k26.htm', 'k25.htm']);
});

test('SIC list, ticker index, frames and closest rivals', () => {
  const html = `<tr><td><a href="/cgi-bin/browse-edgar?action=getcompany&CIK=0000002488&owner=include">0000002488</a></td><td scope="row">ADVANCED MICRO DEVICES INC</td></tr>
    <tr><td><a href="/cgi-bin/browse-edgar?action=getcompany&CIK=0001045810&owner=include">0001045810</a></td><td scope="row">NVIDIA CORP</td></tr>`;
  assert.deepEqual(K.parseSicList(html), [{cik: 2488, name: 'ADVANCED MICRO DEVICES INC'}, {cik: 1045810, name: 'NVIDIA CORP'}]);
  const idx = K.tickerIndex({fields: ['cik', 'name', 'ticker', 'exchange'], data: [[2488, 'AMD', 'AMD', 'Nasdaq'], [1, 'X', 'XOTC', 'OTC'], [3, 'Pref', 'ABC-PA', 'NYSE'], [3, 'Pref', 'ABC', 'NYSE']]});
  assert.equal(idx.get(2488).symbol, 'AMD'); assert.equal(idx.has(1), false); assert.equal(idx.get(3).symbol, 'ABC');
  const fr = K.frameIndex({data: [{cik: 2488, val: 1.6e9, end: '2026-06-30'}, {cik: 2488, val: 1.5e9, end: '2026-03-31'}, {cik: 9, val: 0, end: '2026-06-30'}]});
  assert.equal(fr.get(2488).val, 1.6e9); assert.equal(fr.has(9), false);
  assert.deepEqual(K.recentFrames(Date.parse('2026-12-03T00:00:00Z'), 2), ['CY2026Q3I', 'CY2026Q2I']);
  assert.equal(K.sizeOf(250e9), 'mega'); assert.equal(K.sizeOf(5e9), 'mid'); assert.equal(K.sizeOf(100e6), 'micro'); assert.equal(K.sizeOf(null), 'unknown');
  const list = [{cik: 1, cap: 300e9}, {cik: 2, cap: 260e9}, {cik: 3, cap: 30e9}, {cik: 4, cap: null, revenue: 20e9}, {cik: 5, cap: null}];
  assert.deepEqual(K.closestRivals({cik: 1, cap: 300e9, revenue: 25e9}, list, 3).map(c => c.cik), [2, 4, 3]);
});
test('quarterly revenue keeps three-month periods and derives Q4 from the full year', () => {
  const f = (start, end, val, filed = '2026-02-01') => ({start, end, val, filed});
  const facts = {facts: {'us-gaap': {Revenues: {units: {USD: [f('2025-01-01', '2025-03-31', 10), f('2025-04-01', '2025-06-30', 11), f('2025-07-01', '2025-09-30', 12),
    f('2025-01-01', '2025-09-30', 33), f('2025-01-01', '2025-12-31', 47), f('2025-01-01', '2025-03-31', 10.5, '2026-05-01')]}}}}};
  assert.deepEqual(K.quarterlyRevenue(facts), [{end: '2025-03-31', value: 10.5}, {end: '2025-06-30', value: 11}, {end: '2025-09-30', value: 12}, {end: '2025-12-31', value: 14, derived: true}]);
});

test('service: macro, rivals and risks run end to end on a fake network', async () => {
  const csv = id => 'observation_date,' + id + '\n' + Array.from({length: 140}, (_, i) => { const d = new Date(Date.UTC(2015, i, 1)).toISOString().slice(0, 10); return d + ',' + (100 + i); }).join('\n');
  const sub = {cik: 2488, name: 'AMD', sic: '3674', sicDescription: 'Semiconductors & Related Devices', filings: {recent: {form: ['10-K', '10-K'], accessionNumber: ['0000002488-26-000001', '0000002488-25-000001'], primaryDocument: ['k26.htm', 'k25.htm'], filingDate: ['2026-02-01', '2025-02-01'], reportDate: ['2025-12-31', '2024-12-31']}}};
  const routes = [
    [/fredgraph\.csv\?id=(\w+)/, m => csv(m[1])],
    [/submissions\/CIK0000002488/, () => JSON.stringify(sub)],
    [/browse-edgar.*SIC=3674/, () => '<td><a href="x?CIK=0000002488">0000002488</a></td><td>AMD</td><td><a href="x?CIK=0001045810">0001045810</a></td><td>NVIDIA</td>'],
    [/company_tickers_exchange/, () => JSON.stringify({fields: ['cik', 'name', 'ticker', 'exchange'], data: [[2488, 'AMD', 'AMD', 'Nasdaq'], [1045810, 'NVIDIA', 'NVDA', 'Nasdaq']]})],
    [/frames\/dei/, () => JSON.stringify({data: Array.from({length: 1200}, (_, i) => ({cik: i === 0 ? 2488 : i === 1 ? 1045810 : 10 + i, val: i === 0 ? 1.6e9 : 24e9, end: '2026-09-30'}))})],
    [/frames\/us-gaap/, () => JSON.stringify({data: [{cik: 2488, val: 30e9, end: '2025-12-31'}]})],
    [/spark/, () => JSON.stringify({spark: {result: [{symbol: 'AMD', response: [{indicators: {quote: [{close: [200, 210]}]}}]}, {symbol: 'NVDA', response: [{indicators: {quote: [{close: [180]}]}}]}]}})],
    [/k26\.htm/, () => doc([para(1), para(4) + ' tariffs'])],
    [/k25\.htm/, () => doc([para(1), para(3)])]
  ];
  const fetcher = async url => { const r = routes.find(([re]) => re.test(url)); if (!r) return {ok: false, status: 404, headers: {get: () => null}}; const text = r[1](url.match(r[0])); return {ok: true, status: 200, headers: {get: () => null}, text: async () => text}; };
  const svc = createResearchService({fetcher, now: () => Date.parse('2026-12-03T18:00:00Z')});
  const m = await svc.query({action: 'macro'});
  assert.equal(m.series.length, 4); assert.ok(m.series.every(s => s.rows.length > 100 && s.latest)); assert.ok(m.story.length >= 4);
  const r = await svc.query({action: 'rivals', cik: '2488'});
  assert.equal(r.industry, 'Semiconductors & Related Devices'); assert.equal(r.listed, 2);
  assert.equal(r.companies[0].symbol, 'NVDA'); assert.equal(r.companies[0].size, 'mega'); assert.equal(r.self.cap, 210 * 1.6e9); assert.equal(r.closest[0].symbol, 'NVDA');
  const k = await svc.query({action: 'risks', cik: '2488'});
  assert.equal(k.diff.added, 1); assert.equal(k.diff.removed, 1); assert.equal(k.diff.addedTopics.tariffs, 1); assert.match(k.latest.url, /k26\.htm$/);
  await assert.rejects(svc.query({action: 'risks', cik: 'x'}), /valid SEC company/);
});
