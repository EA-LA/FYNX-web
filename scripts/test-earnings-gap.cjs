// Earnings gap reaction worksheet (site-qa run 137): hand-worked examples, an independent
// check of the readings, validation, the saved log and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const E = require('../assets/js/earnings-gap.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const base = { close: 100, high: null, low: null, open: 108, later: 103, shares: 100, entry: null, stop: null };

test('lesson example: 100 -> 108 -> 103 is up on the day but a buyer at the open is losing', () => {
  const r = E.analyse(base);
  assert.equal(r.gap, 8);
  assert.equal(r.gapPct, 8);
  assert.equal(r.day, 3);
  assert.equal(r.dayPct, 3);
  assert.equal(r.fromOpen, -5);
  near(r.fromOpenPct, -4.62962963);
  assert.equal(r.buyerPL, -500);
  assert.equal(r.sellerPL, 500);
  assert.equal(r.givenBack, 62.5);
  assert.equal(r.reading, 'holding'); // above the prior close, no range entered
  assert.equal(r.openedOutside, null);
  assert.equal(r.faded, true);
  const note = E.explain(base, r, (v) => '$' + v.toFixed(2), (v) => v.toFixed(2)).join(' ');
  assert.match(note, /up on the day, yet a buyer at the open is losing \$500\.00/);
  assert.match(note, /63% of the gap has been given back/);
});

test('gap and go, back inside the range and a down gap through a stop', () => {
  const go = E.analyse({ ...base, close: 50, high: 50.8, low: 49.2, open: 53, later: 54.6, shares: 200 });
  assert.equal(go.reading, 'extended');
  assert.equal(go.openedOutside, true);
  near(go.buyerPL, 320);
  near(go.givenBack, -53.33333333);
  assert.equal(go.faded, false);

  const inside = E.analyse({ ...base, high: 101, low: 98, open: 104, later: 100.5 });
  assert.equal(inside.reading, 'inside');
  assert.equal(inside.givenBack, 87.5);
  assert.equal(inside.buyerPL, -350);

  const down = { ...base, close: 80, high: 81, low: 78.5, open: 72, later: 74.5, entry: 79, stop: 76 };
  const r = E.analyse(down);
  assert.equal(r.dir, -1);
  assert.equal(r.reading, 'holding'); // still below the prior low
  near(r.gapPct, -10);
  assert.equal(r.gapStop.side, 'long');
  assert.equal(r.gapStop.skipped, true);
  assert.equal(r.gapStop.planned, 300);
  assert.equal(r.gapStop.loss, 700);
  assert.equal(r.gapStop.extra, 400);
  near(r.gapStop.times, 7 / 3);
  // a short held through an up gap, stop above: skipped too
  const short = E.analyse({ ...base, entry: 101, stop: 104 });
  assert.equal(short.gapStop.side, 'short');
  assert.equal(short.gapStop.skipped, true);
  assert.equal(short.gapStop.loss, 700);
  // a long held through an up gap: not hit, open P/L
  const won = E.analyse({ ...base, entry: 99, stop: 97 });
  assert.equal(won.gapStop.skipped, false);
  assert.equal(won.gapStop.openPL, 900);
});

test('edges: at the open is holding, at the prior close is filled, past the far side is reversed', () => {
  const cl = (later) => E.analyse({ ...base, high: 101, low: 98, later }).reading;
  assert.equal(cl(108), 'holding');
  assert.equal(cl(108.01), 'extended');
  assert.equal(cl(101.01), 'holding');
  assert.equal(cl(101), 'inside');
  assert.equal(cl(100), 'filled');
  assert.equal(cl(98), 'filled');
  assert.equal(cl(97.99), 'reversed');
  assert.equal(E.analyse({ ...base, later: 100 }).reading, 'filled');
  assert.equal(E.analyse({ ...base, later: 90 }).reading, 'filled'); // no range: nothing to reverse through
  const flat = E.analyse({ ...base, open: 100 });
  assert.equal(flat.dir, 0);
  assert.equal(flat.givenBack, null);
  assert.equal(flat.reading, 'above');
  assert.deepEqual(E.scenarioRows({ ...base, open: 100 }), []);
  const opened = E.analyse({ ...base, high: 110, low: 98 });
  assert.equal(opened.openedOutside, false);
});

test('independent check: 500 random reactions against a direct reading', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let i = 0; i < 500; i++) {
    const close = Math.round((20 + rnd() * 200) * 100) / 100;
    const low = Math.round((close - rnd() * 5) * 100) / 100;
    const high = Math.round((close + rnd() * 5) * 100) / 100;
    const open = Math.round((close * (1 + (rnd() - 0.5) * 0.3)) * 100) / 100;
    const later = Math.round((close * (1 + (rnd() - 0.5) * 0.4)) * 100) / 100;
    const ranged = rnd() < 0.6;
    const input = { ...base, close, open, later, high: ranged ? high : null, low: ranged ? low : null, shares: 1 + Math.floor(rnd() * 500) };
    const r = E.analyse(input);
    assert.equal(r.error, undefined);
    let want;
    if (open === close) want = later > close ? 'above' : later < close ? 'below' : 'flat';
    else {
      // flip a down gap into an up gap by negating prices
      const s = open > close ? 1 : -1;
      const O = s * open, C = s * close, P = s * later;
      const edge = ranged ? (s > 0 ? high : -low) : C;
      const far = ranged ? (s > 0 ? low : -high) : -Infinity;
      want = P > O ? 'extended' : P > edge ? 'holding' : ranged && P > C ? 'inside' : P >= far ? 'filled' : 'reversed';
      near(r.givenBack, ((open - later) / (open - close)) * 100, 1e-5);
    }
    assert.equal(r.reading, want, JSON.stringify(input));
    near(r.buyerPL, (later - open) * input.shares, 1e-5);
    near(r.dayPct, ((later - close) / close) * 100, 1e-5);
  }
});

test('scenario rows: sorted in the gap direction, yours marked, duplicates merged', () => {
  const rows = E.scenarioRows({ ...base, high: 101, low: 98 });
  assert.deepEqual(rows.map((r) => r.price), [112, 108, 104, 103, 101, 100, 98]);
  assert.deepEqual(rows.map((r) => r.reading), ['extended', 'holding', 'holding', 'holding', 'inside', 'filled', 'filled']);
  assert.equal(rows.find((r) => r.yours).price, 103);
  assert.equal(rows.find((r) => r.price === 104).givenBack, 50);
  assert.equal(rows.find((r) => r.price === 100).buyerPL, -800);
  const merged = E.scenarioRows({ ...base, later: 104 });
  const half = merged.find((r) => r.price === 104);
  assert.deepEqual(half.labels, ['Half the gap given back', 'Your later price']);
  const down = E.scenarioRows({ ...base, close: 80, high: 81, low: 78.5, open: 72, later: 74.5 });
  assert.deepEqual(down.map((r) => r.price), [68, 72, 74.5, 76, 78.5, 80, 81]);
});

test('validation and parsing', () => {
  assert.match(E.validate({ ...base, close: NaN }), /prior close/);
  assert.match(E.validate({ ...base, open: 0 }), /opening price/);
  assert.match(E.validate({ ...base, later: -1 }), /later price/);
  assert.match(E.validate({ ...base, high: 101 }), /both the prior high and the prior low/);
  assert.match(E.validate({ ...base, high: 98, low: 99 }), /cannot be above/);
  assert.match(E.validate({ ...base, high: 99, low: 98 }), /inside the prior day/);
  assert.match(E.validate({ ...base, shares: 1.5 }), /whole number/);
  assert.match(E.validate({ ...base, entry: 100 }), /both an entry and a stop/);
  assert.match(E.validate({ ...base, entry: 100, stop: 100 }), /must differ/);
  assert.equal(E.validate(base), '');
  assert.equal(E.parseNumber('1,234.50'), 1234.5);
  assert.equal(E.parseNumber('$108'), 108);
  assert.ok(Number.isNaN(E.parseNumber('-5')));
  assert.ok(Number.isNaN(E.parseNumber('1,23')));
  assert.equal(E.parseOptional('  '), null);
  assert.equal(E.decimalsOf('100', '74.5'), 2);
  assert.equal(E.decimalsOf('1.23456'), 4);
});

test('log: summary, CSV, storage failures', () => {
  const log = [
    { note: 'A "q"', close: 100, open: 108, later: 103, gapPct: 8, dayPct: 3, fromOpenPct: -4.63, givenBack: 62.5, reading: 'holding', faded: true, skipped: null },
    { note: '', close: 80, open: 72, later: 74.5, gapPct: -10, dayPct: -6.875, fromOpenPct: 3.47, givenBack: 31.25, reading: 'holding', faded: true, skipped: true },
    { note: 'C', close: 50, open: 53, later: 54.6, gapPct: 6, dayPct: 9.2, fromOpenPct: 3.02, givenBack: -53.33, reading: 'extended', faded: false, skipped: null },
  ];
  const s = E.summarise(log);
  assert.deepEqual(s.counts, { holding: 2, extended: 1 });
  assert.equal(s.faded, 2);
  assert.equal(s.skipped, 1);
  near(s.avgGivenBack, (62.5 + 31.25 - 53.33) / 3);
  const csv = E.toCSV(log).split('\n');
  assert.equal(csv.length, 4);
  assert.match(csv[1], /^"A ""q""",100,108,103,8,3,-4\.63,62\.5,"Gap holding",$/);
  assert.match(csv[2], /,yes$/);
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  assert.equal(E.saveLog(mem, log), true);
  assert.equal(E.loadLog(mem).length, 3);
  assert.equal(E.saveLog({ setItem() { throw new Error('quota'); } }, log), false);
  assert.equal(E.saveLog(null, log), false);
  assert.deepEqual(E.loadLog({ getItem() { return '{bad'; } }), []);
  assert.deepEqual(E.loadLog({ getItem() { return JSON.stringify([{ reading: 'nope', gapPct: 1, dayPct: 1 }]); } }), []);
});

test('CSV treats formula-like reaction notes as text without changing the saved log', () => {
  const notes = ['=1+1', '+1', '-1', '@SUM(A1)', '  =1+1', '\t=1', '\rtext', '\ntext', '＝1+1', '＋1', '－1', '＠A1'];
  const record = { close: 100, open: 108, later: 103, gapPct: 8, dayPct: 3, fromOpenPct: -4.63, givenBack: 62.5, reading: 'holding', faded: true, skipped: null };
  for (const note of notes) {
    const row = { ...record, note };
    const data = E.toCSV([row]);
    assert.ok(data.includes('\n"' + "'" + note + '",100,108,103,8,3,-4.63,62.5,"Gap holding",'));
    assert.equal(row.note, note);
  }
  for (const note of ['Normal note', 'A, B', 'A "q"', "'Already text", '']) {
    const data = E.toCSV([{ ...record, note }]);
    assert.ok(data.includes('\n"' + note.replace(/"/g, '""') + '",100,108,103,8,3,-4.63,62.5,"Gap holding",'));
  }
});

test('lesson page carries the box, its TOC link and assets; config matches', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/stocks/earnings-trading-gap-fade-or-continuation.html'), 'utf8');
  assert.match(html, /<a href="#egBox">Try the numbers<\/a><a href="#practice">/);
  assert.match(html, /<\/section><form class="lesson-tool" id="egBox"[\s\S]*<\/form><section id="practice">/);
  assert.match(html, /\/assets\/js\/earnings-gap\.js\?v=[\w-]+" defer/);
  for (const id of ['egName', 'egClose', 'egHigh', 'egLow', 'egOpen', 'egLater', 'egShares', 'egEntry', 'egStop', 'egStatus', 'egResult', 'egReading', 'egGap', 'egDay', 'egFromOpen', 'egBack', 'egStopOut', 'egNote', 'egRows', 'egRowsWrap', 'egAdd', 'egUndo', 'egCopy', 'egClear', 'egLogBody', 'egLogWrap', 'egLogSummary', 'egSaveMsg']) {
    assert.match(html, new RegExp(`id="${id}"`), id);
  }
  const cfg = require('../content/lesson-tools.cjs');
  const entry = cfg['/learn/lessons/stocks/earnings-trading-gap-fade-or-continuation.html'];
  assert.ok(entry && html.includes(entry.html) && html.includes(entry.head));
});


test('reject embedded whitespace instead of silently changing prices or share counts', () => {
  for (const text of ['1 08', '10\t0', '1\n03', '1, 234.50', '1. 25', '$1 00', '1\u00a0234']) {
    assert.ok(Number.isNaN(E.parseNumber(text)), text);
    assert.ok(Number.isNaN(E.parseOptional(text)), text);
  }
  for (const [text, expected] of [[' $ 108 ', 108], ['$108', 108], [' 108 ', 108], ['1,234.50', 1234.5], ['.25', 0.25]]) {
    assert.equal(E.parseNumber(text), expected);
  }
  assert.equal(E.parseOptional('  '), null);
  assert.match(E.validate({ ...base, open: E.parseNumber('1 08') }), /opening price/);
  assert.match(E.validate({ ...base, shares: E.parseNumber('1 00') }), /whole number/);
  assert.match(E.validate({ ...base, stop: E.parseOptional('9 9'), entry: 100 }), /entry and stop/);
});
