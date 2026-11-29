(function (Decimal, normalize, doc) {
  'use strict';
  if (!Decimal || !normalize) return;
  const D = Decimal.clone({ precision: 72 });
  const max = new D('1000000000');
  const empty = raw => String(raw ?? '').trim() === '';
  function read(raw, places, allowZero, locale) {
    const text = String(raw ?? '').trim();
    if (!text || text.length > 32) return null;
    const value = normalize(text, locale);
    if (value === null) return null;
    const decimal = new D(value);
    return decimal.gte(0) && (allowZero || decimal.gt(0)) && decimal.lte(max) &&
      decimal.decimalPlaces() <= places ? decimal : null;
  }

  function calculate(purchases, feeText, locale = 'en-US') {
    if (!Array.isArray(purchases) || purchases.length < 2 || purchases.length > 3) {
      throw new Error('Enter two or three purchases.');
    }
    let shares = new D(0), cost = new D(0);
    purchases.forEach(({ quantity, price }, index) => {
      if (index === 2 && empty(quantity) && empty(price)) return;
      const q = read(quantity, 6, false, locale), p = read(price, 6, false, locale);
      if (!q || !p) {
        throw new Error(`Purchase ${index+1}: enter positive shares and price, each up to 1 billion and six decimal places.`);
      }
      shares = shares.plus(q);
      cost = cost.plus(q.times(p));
    });
    const fees = empty(feeText) ? new D(0) : read(feeText, 2, true, locale);
    if (!fees) throw new Error('Enter fees from $0 to $1 billion, with at most two decimal places.');
    const paid = cost.plus(fees);
    return { shares: shares.toFixed(shares.decimalPlaces()), paid: paid.toFixed(2),
      paidBelowCent: paid.lt('0.01'), average: paid.div(shares).toFixed(6) };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { calculate };
  if (!doc) return;
  const get = id => doc.getElementById(id);
  const form = get('stock-average-form'), fields = get('stock-average-fields');
  const status = get('stock-average-summary'), metrics = get('stock-average-metrics');
  const shares = get('stock-average-shares'), paid = get('stock-average-paid'), cost = get('stock-average-cost');
  const fees = get('stock-average-fees');
  const lots = [1, 2, 3].map(i => [get('stock-average-shares-' + i), get('stock-average-price-' + i)]);
  if (![form, fields, status, metrics, shares, paid, cost, fees, ...lots.flat()].every(Boolean)) return;

  function display(value, minDecimals = 0) {
    const [whole, fraction = ''] = value.split('.');
    const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const digits = fraction.replace(/0+$/, '').padEnd(minDecimals, '0');
    return digits ? grouped + '.' + digits : grouped;
  }

  let submitted = false;
  const prompt = 'Enter the share count and price for each purchase.';
  function reset(message) {
    metrics.hidden = true;
    for (const metric of [shares, paid, cost]) metric.textContent = '';
    status.textContent = message;
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    submitted = true;
    try {
      const values = lots.map(([quantity, price]) => ({ quantity: quantity.value, price: price.value }));
      const result = calculate(values, fees.value, globalThis.navigator?.language);
      shares.textContent = display(result.shares);
      paid.textContent = result.paidBelowCent ? 'Less than $0.01' : '$' + display(result.paid, 2);
      cost.textContent = '$' + display(result.average, 2);
      status.textContent = 'Average entry calculated from the purchases entered.';
      metrics.hidden = false;
    } catch (error) {
      reset(error.message);
    }
  });
  function invalidate() {
    if (submitted) reset('Purchases changed. Calculate again for the current inputs.');
  }
  for (const type of ['input', 'change']) form.addEventListener(type, invalidate);
  form.addEventListener('reset', () => {
    submitted = false;
    reset(prompt);
  });
  fields.disabled = false;
})(
  typeof module !== 'undefined' && module.exports ? require('../vendor/decimal.js') : globalThis.Decimal,
  typeof module !== 'undefined' && module.exports
    ? (require('./calculator-decimal-input.js'), globalThis.FynxDecimalInput?.normalize)
    : globalThis.FynxDecimalInput?.normalize,
  typeof document === 'undefined' ? null : document
);
