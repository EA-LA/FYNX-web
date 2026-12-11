// Understanding Currency Pair Behavior lesson box (site-qa run 152). Expected values are
// worked by hand; the random check uses an independent rule: when only currency X moves by
// p% against the rest, the change in account value equals the account-currency value held
// in X times p (or, when X is the account currency, minus the value held in other
// currencies times 1 - 1/(1+p)).
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const P = require('../assets/js/pair-exposure.js');

const close = (a, b, tol = 1e-6) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const pos = (pair, side, size, price, rate) => ({ pair, side, size, price, rate: rate == null ? NaN : rate });

test('lesson worked example: 10,000 EUR/USD, 1.1000 -> 1.1010 = 10 pips = $10', () => {
  const r = P.analyse({ account: 'USD', mover: 'EUR', move: (1.1010 / 1.1 - 1) * 100, a: pos('EUR/USD', 'buy', 10000, 1.1), b: pos('USD/JPY', 'buy', 10000, 150) });
  assert.equal(r.a.pip, 0.0001);
  assert.equal(r.a.pipValueQuote, 1);
  close(r.a.pipValueAccount, 1);
  close(r.a.newPrice, 1.101, 1e-12);
  close(r.a.pips, 10, 1e-6);
  close(r.a.pnlAccount, 10, 1e-6);
  assert.equal(r.b.moverRole, 'neither');
  close(r.b.pnlAccount, 0);
  assert.equal(P.exposureText(r.a), 'Long 10,000 EUR, short 11,000 USD');
});

test('lesson preset: stronger USD moves EUR/USD down and USD/JPY up', () => {
  const r = P.analyse({ account: 'USD', mover: 'USD', move: 1, a: pos('EUR/USD', 'buy', 10000, 1.1), b: pos('USD/JPY', 'buy', 10000, 150) });
  close(r.a.newPrice, 1.1 / 1.01, 1e-12);
  close(r.a.pnlAccount, -108.910891, 1e-5); // 10000 x (1.1/1.01 - 1.1)
  assert.equal(r.b.mode, 'inverse');
  close(r.b.conv, 1 / 150);
  close(r.b.pipValueAccount, 100 / 150); // 10000 x 0.01 JPY = 100 JPY
  close(r.b.newPrice, 151.5, 1e-9);
  close(r.b.pips, 150, 1e-6);
  close(r.b.pnlQuote, 15000, 1e-6);
  close(r.b.pnlAccount, 15000 / 151.5, 1e-6); // 99.0099
  close(r.total, -1000 * (1 - 1 / 1.01), 1e-6); // long 11,000 of EUR, short 10,000 of JPY
  const by = Object.fromEntries(r.exposure.map((e) => [e.ccy, e.value]));
  close(by.EUR, 11000); close(by.USD, -1000); close(by.JPY, -10000);
  assert.equal(r.sameWay, false);
  const t = P.explain(r);
  assert.match(t, /USD is the quote currency of EUR\/USD, so a stronger USD pushes the price down \(1\.10000 → 1\.08911\)/);
  assert.match(t, /USD is the base currency of USD\/JPY, so a stronger USD pushes the price up \(150\.000 → 151\.500\)/);
  assert.match(t, /partly offset/);
  assert.match(t, /USD is your account currency/);
});

test('same dollar bet twice: both lose when USD strengthens', () => {
  const r = P.analyse({ account: 'USD', mover: 'USD', move: 1, a: pos('EUR/USD', 'buy', 10000, 1.1), b: pos('USD/CHF', 'sell', 10000, 0.88) });
  assert.ok(r.a.pnlAccount < 0 && r.b.pnlAccount < 0 && r.sameWay);
  close(r.b.pnlQuote, -88, 1e-9); // -10000 x (0.8888 - 0.88)
  close(r.b.pnlAccount, -88 / 0.8888, 1e-9);
  close(r.moverExposure, -21000);
  assert.match(P.explain(r), /Both positions lose when USD strengthens/);
});

test('third-currency account uses the entered rate and moves it with the scenario', () => {
  const r = P.analyse({ account: 'EUR', mover: 'JPY', move: 2, a: pos('GBP/JPY', 'buy', 10000, 190, 0.0061), b: pos('AUD/USD', 'sell', 20000, 0.66, 0.92) });
  assert.equal(r.a.mode, 'rate'); assert.equal(r.b.mode, 'rate');
  close(r.a.pipValueAccount, 100 * 0.0061);
  close(r.a.newPrice, 190 / 1.02, 1e-9);
  // P&L in JPY = 10000 x (190/1.02 - 190); converted at 0.0061 x 1.02 EUR per JPY
  close(r.a.pnlAccount, 10000 * (190 / 1.02 - 190) * 0.0061 * 1.02, 1e-6); // = -10000 x 190 x 0.02 x 0.0061 = -231.8
  close(r.a.pnlAccount, -231.8, 1e-6);
  close(r.b.pnlAccount, 0);
  close(r.moverExposure, -10000 * 190 * 0.0061);
  assert.match(P.explain(r), /Net, you are short about 11,590\.00 EUR worth of JPY; a 2% move in JPY against the rest is roughly −231\.80 EUR/);
  assert.match(P.explain(r), /moved by the same scenario/);
});

test('negative move means the currency weakens', () => {
  const r = P.analyse({ account: 'USD', mover: 'GBP', move: -2, a: pos('GBP/USD', 'sell', 5000, 1.25), b: pos('EUR/GBP', 'buy', 5000, 0.85, 1.25) });
  close(r.a.newPrice, 1.25 * 0.98, 1e-12);
  close(r.a.pnlAccount, 5000 * 1.25 * 0.02, 1e-9);
  close(r.b.newPrice, 0.85 / 0.98, 1e-12);
  assert.match(P.explain(r), /a weaker GBP pushes the price down/);
  assert.match(P.explain(r), /a weaker GBP pushes the price up/);
});

test('random positions: P&L equals the independent value-change rule', () => {
  let seed = 152;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  for (let n = 0; n < 300; n++) {
    const account = pick(P.CURRENCIES), mover = pick(P.CURRENCIES);
    const move = Math.round((rnd() * 10 - 5) * 100) / 100 || 0.5;
    const mk = () => {
      const pair = pick(P.PAIRS);
      const { quote } = P.split(pair);
      return pos(pair, rnd() < 0.5 ? 'buy' : 'sell', Math.round(1000 + rnd() * 99000), (quote === 'JPY' ? 80 : 0.5) + rnd() * (quote === 'JPY' ? 120 : 1.5), 0.005 + rnd() * 2);
    };
    const a = mk(), b = mk();
    const r = P.analyse({ account, mover, move, a, b });
    assert.equal(r.error, undefined, JSON.stringify({ account, mover, move, a, b, e: r.error }));
    let inMover = 0, other = 0;
    for (const e of r.exposure) {
      if (e.ccy === mover) inMover += e.value;
      if (e.ccy !== account) other += e.value;
    }
    const want = mover === account ? -other * (1 - 1 / (1 + move / 100)) : inMover * move / 100;
    close(r.total, want, 1e-6 * Math.max(1, Math.abs(want)));
    for (const p of [r.a, r.b]) {
      close(p.pips * p.pip, p.newPrice - p.price, 1e-6);
      close(p.pipValueQuote, p.size * (p.quote === 'JPY' ? 0.01 : 0.0001), 1e-9);
    }
  }
});

test('parsing, validation and formatting', () => {
  assert.equal(P.parseNumber('10,000'), 10000);
  assert.equal(P.parseNumber('−1.5%'), -1.5);
  assert.ok(Number.isNaN(P.parseNumber('1,5')));
  assert.equal(P.pipSize('JPY'), 0.01); assert.equal(P.pipSize('USD'), 0.0001);
  assert.equal(P.split('USD/USD'), null);
  const ok = pos('EUR/USD', 'buy', 10000, 1.1);
  assert.match(P.analyse({ account: 'USD', mover: 'USD', move: 0, a: ok, b: ok }).error, /not 0/);
  assert.match(P.analyse({ account: 'USD', mover: 'USD', move: 1, a: pos('EUR/USD', 'buy', 0, 1.1), b: ok }).error, /Pair A: enter the size in EUR/);
  assert.match(P.analyse({ account: 'USD', mover: 'USD', move: 1, a: ok, b: pos('EUR/USD', 'buy', 1, -1) }).error, /Pair B: enter the price of 1 EUR in USD/);
  assert.match(P.analyse({ account: 'CAD', mover: 'USD', move: 1, a: ok, b: ok }).error, /Pair A: your account is in CAD, so enter what 1 USD is worth in CAD/);
  assert.equal(P.analyse({ account: 'USD', mover: 'USD', move: 1, a: ok, b: ok }).exposure.length, 2);
  assert.match(P.explain(P.analyse({ account: 'USD', mover: 'EUR', move: 1, a: ok, b: ok })), /same pair in the same direction/);
  assert.equal(P.money(-1234.567, 'USD', true), '−1,234.57 USD');
  assert.equal(P.money(1234.4, 'JPY', true), '+1,234 JPY');
  assert.equal(P.money(-0.001, 'USD', true), '0.00 USD');
  assert.equal(P.pips(-108.91), '−108.9 pips');
});

test('lesson page and generator config carry the same box; no URL writes', () => {
  const route = '/learn/lessons/forex/understanding-currency-pair-behavior.html';
  const cfg = require('../content/lesson-tools.cjs')[route];
  const page = readFileSync(join(__dirname, '..', route), 'utf8');
  assert.ok(page.includes(cfg.html), 'lesson page box matches content/lesson-tools.cjs');
  assert.ok(page.includes(cfg.head));
  assert.ok(page.includes('<a href="#cpBox">Try the numbers</a>'));
  const src = readFileSync(join(__dirname, '..', 'assets/js/pair-exposure.js'), 'utf8');
  assert.ok(!/history\.(replace|push)State|location\.(search|hash)\s*=/.test(src));
  const ids = [...P.FIELDS, 'cpStatus', 'cpResult', 'cpBody', 'cpExpBody', 'cpNote', 'cpPipA', 'cpPipB', 'cpTotal', 'cpNet', 'cpColA', 'cpColB'];
  for (const s of ['A', 'B']) ids.push('cpSizeLabel' + s, 'cpPriceLabel' + s, 'cpRateWrap' + s, 'cpRateLabel' + s, 'cpPip' + s + 'Sub');
  for (const id of ids) assert.ok(cfg.html.includes(`id="${id}"`), id);
  for (const key of Object.keys(P.PRESETS)) {
    assert.ok(cfg.html.includes(`data-cp-preset="${key}"`), key);
    const v = P.PRESETS[key];
    assert.ok(cfg.html.includes(`<option value="${v[3]}"`) && cfg.html.includes(`<option value="${v[8]}"`));
  }
  for (const pair of P.PAIRS) assert.ok(cfg.html.includes(`<option value="${pair}"`), pair);
});
