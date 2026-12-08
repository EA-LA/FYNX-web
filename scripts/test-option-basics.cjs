// Options Contract Basics lesson box (site-qa run 129). Expected values worked by hand:
// exercise value call max(S-K,0), put max(K-S,0); buyer = (value - premium) x m x q - fees,
// writer = (premium - value) x m x q - fees; break-even call K+P, put K-P before fees.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const O = require('../assets/js/option-basics.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const base = { type: 'call', strike: 50, premium: 2, multiplier: 100, contracts: 1, fees: 0, price: 51 };

test('lesson example: 50 call for 2, break-even 52, at 51 worth 1 but loses 1 per unit', () => {
  const r = O.analyse(base);
  close(r.cash, 200);
  close(r.breakEven, 52);
  close(r.buyerMaxLoss, 200);
  close(r.writerMaxGain, 200);
  assert.equal(r.writerMaxLoss, null); // unlimited
  assert.equal(r.buyerMaxGain, null);
  close(r.assignment, 5000);
  close(r.atPrice.value, 1);
  close(r.atPrice.unit, -1);
  close(r.atPrice.buyer, -100);
  close(r.atPrice.writer, 100);
  assert.deepEqual(r.rows.map((x) => x.price), [46, 48, 49, 50, 51, 52, 54]);
  assert.deepEqual(r.rows.map((x) => x.value), [0, 0, 0, 0, 1, 2, 4]);
  assert.deepEqual(r.rows.map((x) => x.buyer), [-200, -200, -200, -200, -100, 0, 200]);
  assert.deepEqual(r.rows.map((x) => x.writer), [200, 200, 200, 200, 100, 0, -200]);
  assert.equal(r.rows.find((x) => x.price === 50).label, 'strike');
  assert.equal(r.rows.find((x) => x.price === 52).label, 'break-even');
  assert.ok(r.rows.find((x) => x.price === 51).yours);
});

test('put 50 for 2: break-even 48, worst case at 0 is 48 per unit', () => {
  const r = O.analyse({ ...base, type: 'put', price: 47 });
  close(r.breakEven, 48);
  close(r.buyerMaxGain, 4800);
  close(r.writerMaxLoss, 4800);
  close(r.atPrice.value, 3);
  close(r.atPrice.buyer, 100);
  close(r.atPrice.writer, -100);
});

test('three written puts 50 for 1.25 with $6 fees per side', () => {
  const r = O.analyse({ type: 'put', strike: 50, premium: 1.25, multiplier: 100, contracts: 3, fees: 6, price: 44 });
  close(r.units, 300);
  close(r.cash, 375);
  close(r.writerMaxGain, 369); // 375 - 6
  close(r.writerMaxLoss, 14631); // 48.75 x 300 + 6
  close(r.buyerMaxLoss, 381);
  close(r.buyerBreakEven, 48.73); // 48.75 - 6/300
  close(r.writerBreakEven, 48.77); // 48.75 + 6/300
  close(r.assignment, 15000);
  close(r.atPrice.writer, -1431); // (1.25 - 6) x 300 - 6
  close(r.atPrice.buyer, 1419); // 4.75 x 300 - 6
  assert.equal(r.rows.find((x) => Math.abs(x.price - 48.77) < 1e-9).label, 'writer break-even');
  for (const row of r.rows) close(row.buyer + row.writer, -12); // zero-sum before fees
});

test('random cases: buyer + writer = -2 x fees, and values match a direct formula', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const type = rnd() < 0.5 ? 'call' : 'put';
    const strike = Math.round(rnd() * 500 * 100) / 100 + 1;
    const premium = Math.round(rnd() * Math.min(strike - 0.01, 40) * 100) / 100 + 0.01;
    const inp = { type, strike, premium, multiplier: [1, 10, 100][i % 3], contracts: 1 + (i % 5), fees: i % 4, price: Math.round(rnd() * strike * 200) / 100 };
    const r = O.analyse(inp);
    assert.ok(!r.error, r.error);
    const v = Math.max(type === 'call' ? inp.price - strike : strike - inp.price, 0);
    const u = inp.multiplier * inp.contracts;
    close(r.atPrice.buyer, (v - premium) * u - inp.fees, 1e-6);
    close(r.atPrice.buyer + r.atPrice.writer, -2 * inp.fees, 1e-6);
    close(O.payoff(inp, r.breakEven).buyer, -inp.fees, 1e-6);
  }
});

test('bad input gives a message; parser accepts $ and commas', () => {
  assert.match(O.analyse({ ...base, type: 'x' }).error, /call or a put/);
  assert.match(O.analyse({ ...base, strike: 0 }).error, /strike/);
  assert.match(O.analyse({ ...base, premium: 0 }).error, /premium/);
  assert.match(O.analyse({ ...base, type: 'put', premium: 50 }).error, /never make money/);
  assert.match(O.analyse({ ...base, multiplier: NaN }).error, /multiplier/);
  assert.match(O.analyse({ ...base, contracts: 1.5 }).error, /whole number/);
  assert.match(O.analyse({ ...base, fees: NaN }).error, /fees/);
  assert.match(O.analyse({ ...base, price: NaN }).error, /price at expiration/);
  assert.equal(O.analyse({ ...base, price: null }).atPrice, undefined);
  assert.equal(O.parseNumber('$1,000.5'), 1000.5);
  assert.equal(O.parseOptional(' '), null);
  assert.ok(Number.isNaN(O.parseNumber('-1')));
});

test('fee-adjusted break-evens respect attainable expiration prices', () => {
  const put = { ...base, type: 'put', fees: 4800, price: 0 };
  const atZero = O.analyse(put);
  assert.equal(atZero.buyerBreakEven, 0);
  assert.equal(atZero.atPrice.buyer, 0);
  assert.equal(atZero.rows.find((row) => row.price === 0).buyer, 0);
  assert.equal(O.analyse({ ...put, fees: 4801 }).buyerBreakEven, null);
  for (const type of ['call', 'put']) {
    const impossible = O.analyse({ ...base, type, fees: 201, price: null });
    assert.equal(impossible.writerBreakEven, null);
    assert.ok(impossible.rows.every((row) => row.writer < 0));
    assert.ok(!impossible.rows.some((row) => row.label === 'writer break-even'));
    const equal = O.analyse({ ...base, type, fees: 200 });
    assert.equal(equal.writerBreakEven, base.strike);
    assert.equal(O.payoff({ ...base, type, fees: 200 }, base.strike).writer, 0);
    const valid = O.analyse({ ...base, type, fees: 100 });
    assert.equal(O.payoff({ ...base, type, fees: 100 }, valid.writerBreakEven).writer, 0);
  }
});

test('lesson page and generator config both carry the widget', () => {
  const root = join(__dirname, '..');
  const route = '/learn/lessons/options/options-contract-basics.html';
  const html = readFileSync(join(root, route.slice(1)), 'utf8');
  for (const id of ['obBox', 'obType', 'obStrike', 'obPrem', 'obMult', 'obQty', 'obFees', 'obPrice', 'obBody', 'obNote']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /href="#obBox"/);
  const cfg = require('../content/lesson-tools.cjs')[route];
  assert.ok(cfg && cfg.html.includes('id="obBox"') && cfg.head.includes('option-basics.js'));
  assert.ok(html.includes(cfg.head));
  const i = html.indexOf('<form class="lesson-tool" id="obBox"');
  assert.equal(html.slice(i, html.indexOf('</form>', i) + 7), cfg.html);
});
