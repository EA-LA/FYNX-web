(function (Decimal, doc) {
  'use strict';
  if (!Decimal) return;
  const D = Decimal.clone({ precision: 96 });
  // Generous bounds keep decimal operations exact at the scale of real inputs.
  const maxDollars = new D('1000000000000');
  const maxContracts = new D('1000000000');
  const amount = raw => {
    const text = String(raw ?? '').trim();
    if (!/^(?:[0-9]+(?:\.[0-9]+)?|\.[0-9]+)$/.test(text) || text.length > 30) return null;
    const value = new D(text);
    return value.lte(maxDollars) ? value : null;
  };

  function solve({ type, position, strike, premium, contracts, target }) {
    const k = amount(strike), p = amount(premium), count = amount(contracts), goal = amount(target);
    if (!goal || !goal.gt(0) || goal.decimalPlaces() > 2) return { state: 'invalid-target' };
    if (!['call', 'put'].includes(type) || !['long', 'short'].includes(position)
        || !k || !p || !count || !count.isInteger() || count.lt(1) || count.gt(maxContracts)) {
      return { state: 'invalid-setup' };
    }
    const units = count.times(100);
    const paidOrReceived = p.times(units);
    const long = position === 'long';
    const call = type === 'call';
    if (!long && goal.gt(paidOrReceived)) {
      return { state: 'unreachable', max: paidOrReceived.toFixed(2, D.ROUND_FLOOR), cause: 'credit' };
    }

    // Work in total dollars for the expiry intrinsic requirement, then divide
    // only at the end; this avoids rounding an intermediate per-share target.
    const intrinsic = long ? paidOrReceived.plus(goal) : paidOrReceived.minus(goal);
    const priceNumerator = call ? k.times(units).plus(intrinsic) : k.times(units).minus(intrinsic);
    if (long && !call && priceNumerator.lt(0)) {
      return { state: 'unreachable', max: k.times(units).minus(paidOrReceived).toFixed(2, D.ROUND_FLOOR), cause: 'zero' };
    }
    if (!long && !call && priceNumerator.lte(0)) return { state: 'any' };

    const atLeast = call === long;
    const scaledNumerator = priceNumerator.times(100);
    let cents = scaledNumerator.divToInt(units);
    if (atLeast && !scaledNumerator.mod(units).isZero()) cents = cents.plus(1);
    return { state: 'price', atLeast, price: cents.div(100).toFixed(2) };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { solve };
  if (!doc) return;
  const get = id => doc.getElementById(id);
  const target = get('optionProfitTarget'), output = get('optionTargetResult');
  const fields = ['optionType', 'positionType', 'strikePrice', 'premium', 'contracts'].map(get);
  if (!target || !output || fields.some(input => !input)) return;
  const dollars = value => {
    const [whole, fraction] = value.split('.');
    const group = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return group.startsWith('-') ? '−$' + group.slice(1) + '.' + fraction : '$' + group + '.' + fraction;
  };
  function show(message) {
    if (output.textContent !== message) output.textContent = message;
  }
  function update() {
    target.removeAttribute('aria-invalid');
    if (!target.value && !target.validity?.badInput) {
      show('Enter a profit target to see the expiration price needed.');
      return;
    }
    const [type, position, strike, premium, contracts] = fields.map(field => field.value);
    const result = solve({ type, position, strike, premium, contracts, target: target.value });
    if (result.state === 'invalid-target') {
      target.setAttribute('aria-invalid', 'true');
      show('Enter a profit target from $0.01 to $1 trillion with at most two decimals.');
    } else if (result.state === 'invalid-setup') {
      show('Enter a valid strike, premium and whole contract count to compare a target.');
    } else if (result.state === 'unreachable') {
      show(result.cause === 'credit'
        ? `Not reachable in this model: the premium received supports a target of at most ${dollars(result.max)} in whole cents.`
        : `Not reachable in this model: even at a $0.00 stock price the modeled P/L, rounded down to cents, is ${dollars(result.max)}.`);
    } else if (result.state === 'any') {
      show('Any nonnegative expiration price reaches this modeled target with the inputs entered.');
    } else {
      show(`Expiration price: ${dollars(result.price)} or ${result.atLeast ? 'higher' : 'lower'} to reach this modeled target.`);
    }
  }
  target.disabled = false;
  for (const input of [target, ...fields]) {
    input.addEventListener('input', update);
    input.addEventListener('change', update);
  }
  get('clearBtn')?.addEventListener('click', () => {
    target.value = '';
    update();
  });
  update();
})(typeof module !== 'undefined' && module.exports ? require('../vendor/decimal.js') : globalThis.Decimal,
  typeof document === 'undefined' ? null : document);
