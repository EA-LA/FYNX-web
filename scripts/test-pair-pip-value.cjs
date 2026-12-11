// Understanding Currency Pair Behavior lesson box (site-qa run 151). Expected values worked
// by hand: pip value (quote) = units x pip; account = quote -> x1, account = base -> / price,
// otherwise x the entered rate. A currency strengthening by s% lifts a pair where it is the
// base (x(1+s)) and lowers one where it is the quote (/(1+s)).
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const P = require('../assets/js/pair-pip-value.js');

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const side = (pair, price, units, opts = {}) => ({ pair: P.parsePair(pair), price, units, pipChoice: opts.pip || 'auto', rate: opts.rate == null ? NaN : opts.rate, spread: opts.spread == null ? null : opts.spread });

test('lesson worked example: EUR/USD and USD/JPY in a USD account, USD +1%', () => {
  const r = P.analyse({ account: 'usd', strong: 'USD', pct: '1', a: side('EUR/USD', 1.1, 10000, { spread: 0.8 }), b: side('usdjpy', 150, 10000, { spread: 1.2 }) });
  assert.equal(r.a.pip, 0.0001); assert.equal(r.b.pip, 0.01);
  close(r.a.pipQuote, 1); close(r.a.pipAccount, 1); // $1 a pip: 10 pips = $10, as in the lesson
  close(r.a.quoteAmount, 11000);
  close(r.b.pipQuote, 100); close(r.b.pipAccount, 100 / 150);
  close(r.a.spreadAccount, 0.8); close(r.b.spreadAccount, 1.2 * 100 / 150);
  assert.equal(r.a.effect.role, 'quote'); assert.equal(r.b.effect.role, 'base');
  close(r.a.newPrice, 1.1 / 1.01); close(r.a.movePips, (1.1 / 1.01 - 1.1) / 0.0001); // about −108.9 pips
  close(r.a.longAccount, 10000 * (1.1 / 1.01 - 1.1)); // about −108.91 USD
  close(r.b.newPrice, 151.5); close(r.b.movePips, 150);
  close(r.b.longQuote, 15000); close(r.b.longAccount, 15000 / 151.5); // converted at the new price
  const t = P.explain(r);
  assert.match(t, /EUR\/USD falls because USD is its quote currency; USD\/JPY rises because USD is its base currency/);
  assert.match(t, /One pip is worth 1\.50 times as much in EUR\/USD as in USD\/JPY/);
});

test('account in the base currency, entered rate, cross pair and weakening', () => {
  const r = P.analyse({ account: 'EUR', strong: 'USD', pct: '-2', a: side('EUR/USD', 1.25, 20000), b: side('GBP/JPY', 190, 10000, { rate: 0.0061 }) });
  assert.equal(r.a.kind, 'base'); assert.equal(r.b.kind, 'rate');
  close(r.a.pipAccount, 2 / 1.25); close(r.b.pipAccount, 100 * 0.0061);
  assert.equal(r.a.effect.role, 'quote'); close(r.a.newPrice, 1.25 / 0.98); // USD weakens: EUR/USD rises
  close(r.a.longAccount, 20000 * (1.25 / 0.98 - 1.25) / (1.25 / 0.98));
  assert.equal(r.b.effect.role, 'absent'); assert.equal(r.b.newPrice, undefined);
  const t = P.explain(r);
  assert.match(t, /USD weakens by 2%/);
  assert.match(t, /EUR\/USD rises because USD is its quote currency/);
  assert.match(t, /GBP\/JPY has no USD in it/);
  assert.match(t, /conversion you entered is held fixed/);
  assert.match(t, /account currency is the base/);
});

test('presets all compute; random cases match the formulas', () => {
  for (const [key, v] of Object.entries(P.PRESETS)) {
    const s = (o) => side(v[o], +v[o + 1], +v[o + 2], { pip: v[o + 3], rate: v[o + 4] === '' ? NaN : +v[o + 4], spread: +v[o + 5] });
    const r = P.analyse({ account: v[0], strong: v[1], pct: v[2], a: s(3), b: s(9) });
    assert.equal(r.error, undefined, key);
  }
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let n = 0; n < 300; n++) {
    const price = 0.5 + rnd() * 200, units = Math.round(1000 + rnd() * 99000), pct = Math.round((rnd() * 10 - 5) * 100) / 100 || 1;
    const r = P.pairResult(side('USD/CAD', price, units), 'USD', 'USD', pct);
    close(r.pipAccount, units * 0.0001 / price, 1e-8);
    close(r.newPrice, price * (1 + pct / 100), 1e-8);
    const np = price * (1 + pct / 100);
    close(r.longAccount, units * (np - price) / np, 1e-6);
  }
});

test('parsing, pip choice and validation', () => {
  assert.deepEqual(P.parsePair(' gbp-usd '), { base: 'GBP', quote: 'USD', name: 'GBP/USD' });
  assert.equal(P.parsePair('EUR/EUR'), null);
  assert.equal(P.parsePair('EURO/USD'), null);
  assert.equal(P.pipSize(P.parsePair('EUR/JPY'), 'auto'), 0.01);
  assert.equal(P.pipSize(P.parsePair('EUR/JPY'), '0.0001'), 0.0001);
  assert.equal(P.parseNumber('10,000'), 10000);
  assert.equal(P.parseNumber('−1'), -1);
  assert.match(P.analyse({ account: 'US', a: side('EUR/USD', 1, 1), b: side('EUR/USD', 1, 1) }).error, /account currency/);
  assert.match(P.analyse({ account: 'USD', strong: 'US1', a: side('EUR/USD', 1, 1), b: side('EUR/USD', 1, 1) }).error, /currency that strengthens/);
  assert.match(P.analyse({ account: 'USD', strong: 'USD', pct: '0', a: side('EUR/USD', 1, 1), b: side('EUR/USD', 1, 1) }).error, /between −20 and 20/);
  assert.match(P.analyse({ account: 'USD', a: { ...side('EUR/USD', 1, 1), pair: null }, b: side('EUR/USD', 1, 1) }).error, /Pair A: enter a currency pair/);
  assert.match(P.analyse({ account: 'USD', a: side('EUR/USD', 1, 1), b: side('EUR/GBP', 0.85, 1) }).error, /Pair B: your account is in USD, which is not in EUR\/GBP\. Enter what 1 GBP is worth in USD/);
  assert.match(P.analyse({ account: 'USD', a: side('EUR/USD', -1, 1), b: side('EUR/USD', 1, 1) }).error, /Pair A: enter the price/);
  assert.match(P.analyse({ account: 'USD', a: side('EUR/USD', 1, 1, { spread: -1 }), b: side('EUR/USD', 1, 1) }).error, /spread/);
  assert.equal(P.analyse({ account: 'USD', strong: '', a: side('EUR/USD', 1.1, 1000), b: side('USD/JPY', 150, 1000) }).ccy, '');
  assert.equal(P.money(-1234.5, 'USD'), '−1,234.50 USD');
  assert.equal(P.money(15000, 'JPY'), '15,000 JPY');
  assert.equal(P.priceText(151.5, 0.01), '151.500');
});

test('lesson page and generator config carry the same box; no URL writes', () => {
  const route = '/learn/lessons/forex/understanding-currency-pair-behavior.html';
  const cfg = require('../content/lesson-tools.cjs')[route];
  const page = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.ok(page.includes(cfg.html), 'lesson page box matches content/lesson-tools.cjs');
  assert.ok(page.includes(cfg.head));
  assert.ok(page.includes('<a href="#cpBox">Try the numbers</a>'));
  const src = readFileSync(join(__dirname, '..', 'assets/js/pair-pip-value.js'), 'utf8');
  assert.ok(!/history\.(replace|push)State|location\.(search|hash)\s*=/.test(src));
  for (const id of [...P.FIELDS, 'cpStatus', 'cpResult', 'cpBody', 'cpNote', 'cpHeadA', 'cpHeadB', 'cpPipValA', 'cpPipValB', 'cpRateWrapA', 'cpRateWrapB']) assert.ok(cfg.html.includes(`id="${id}"`), id);
  for (const key of Object.keys(P.PRESETS)) assert.ok(cfg.html.includes(`data-cp-preset="${key}"`), key);
});
