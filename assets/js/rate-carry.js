/* FYNX rate-gap carry estimate (site-qa run 116).
 * Turns the gap between two published policy rates into the theoretical
 * interest a held currency position would earn or pay, before broker markup.
 * Pure function `carry()` is exported for tests; the page widget listens for
 * `fynx:rate-difference` events from macro-data.js.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxRateCarry = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const LOT_UNITS = 100000;
  const PERIODS = [['1 day', 1], ['1 week (7 days)', 7], ['30 days', 30], ['1 year (365 days)', 365]];

  // Long base/quote: hold base (earns base rate), fund it in quote (pays quote rate).
  // Per day, measured in base currency: units x (baseRate - quoteRate) / 100 / 365.
  function carry({ lots, direction, baseRate, quoteRate }) {
    if (!Number.isFinite(lots) || lots < 0.01 || lots > 10000) return { error: 'Enter a position size between 0.01 and 10,000 lots.' };
    if (!Number.isFinite(baseRate) || !Number.isFinite(quoteRate)) return { error: 'Both published rates are needed.' };
    const units = lots * LOT_UNITS;
    const gap = baseRate - quoteRate;
    const sign = direction === 'short' ? -1 : 1;
    const perDay = sign * units * gap / 100 / 365;
    return {
      units,
      gap,
      perDay,
      periods: PERIODS.map(([label, days]) => ({ label, days, amount: perDay * days })),
      earns: perDay > 0,
      zero: perDay === 0,
    };
  }

  function carryShift(inputs, baseBps, quoteBps) {
    if (![baseBps, quoteBps].every(v => Number.isInteger(v) && Math.abs(v) <= 10000)) {
      return { error: 'Use whole basis points between −10,000 and +10,000.' };
    }
    const before = carry(inputs);
    if (before.error) return before;
    const shift = (baseBps - quoteBps) / 100;
    const after = carry({ ...inputs, baseRate: before.gap + shift, quoteRate: 0 });
    const delta = carry({ ...inputs, baseRate: shift, quoteRate: 0 });
    if (after.error || delta.error) return { error: 'This scenario is outside the supported calculation range.' };
    const amount = result => result.periods.find(p => p.days === 30).amount;
    const before30 = amount(before), after30 = amount(after), delta30 = amount(delta);
    return [before30, after30, delta30].every(Number.isFinite)
      ? {before, after, before30, after30, delta30}
      : {error: 'This scenario is outside the supported calculation range.'};
  }

  function parseLots(text) {
    const cleaned = String(text == null ? '' : text).trim().replace(/lots?$/i, '').trim();
    // Validate grouping before removing commas; never reinterpret a decimal comma as a larger position.
    if (!/^(?:\d*\.?\d+|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?)$/.test(cleaned)) return NaN;
    return Number(cleaned.replace(/,/g, ''));
  }

  function money(value, ccy) {
    const abs = Math.abs(value);
    const digits = abs >= 1000 ? 0 : 2;
    return (value < 0 ? '−' : value > 0 ? '+' : '') + abs.toLocaleString('en', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' ' + ccy;
  }

  function mount(doc) {
    const box = doc.getElementById('rateCarry');
    if (!box) return;
    const lotsInput = doc.getElementById('carryLots');
    const dirInput = doc.getElementById('carryDirection');
    const out = doc.getElementById('carryResult');
    const status = doc.getElementById('carryStatus');
    const baseShift = doc.getElementById('carryBaseShift');
    const quoteShift = doc.getElementById('carryQuoteShift');
    const shiftStatus = doc.getElementById('carryShiftStatus');
    let last = null;

    function drawShift() {
      if (!baseShift || !quoteShift || !shiftStatus) return;
      const badInput = baseShift.validity?.badInput || quoteShift.validity?.badInput;
      let message = '';
      if (badInput || baseShift.value !== '' || quoteShift.value !== '') {
        if (!last || !Number.isFinite(last.baseRate) || !Number.isFinite(last.quoteRate)) {
          message = 'A scenario needs two published numerical rates.';
        } else if (last.base === last.quote) {
          message = 'Pick two different currencies to test a rate change.';
        } else {
          const scenario = carryShift({ lots: parseLots(lotsInput.value), direction: dirInput.value,
            baseRate: last.baseRate, quoteRate: last.quoteRate },
            badInput ? NaN : Number(baseShift.value), Number(quoteShift.value));
          if (scenario.error) message = scenario.error;
          else {
            const side = dirInput.value === 'short' ? 'Short' : 'Long';
            message = `${side} ${last.base}/${last.quote}. Hypothetical rate gap: ${scenario.after.gap.toFixed(3)} percentage points. ` +
              `30-day carry: ${money(scenario.before30, last.base)} from published rates → ${money(scenario.after30, last.base)} in this scenario (change: ${money(scenario.delta30, last.base)}).`;
          }
        }
      }
      if (shiftStatus.textContent !== message) shiftStatus.textContent = message;
    }

    function draw() {
      drawShift();
      out.replaceChildren();
      if (!last || !Number.isFinite(last.baseRate) || !Number.isFinite(last.quoteRate)) {
        status.textContent = 'Needs a published rate for both currencies. Nothing is estimated when a rate is missing.';
        return;
      }
      if (last.base === last.quote) {
        status.textContent = 'Pick two different currencies to see a carry estimate.';
        return;
      }
      const lots = parseLots(lotsInput.value);
      if (!Number.isFinite(lots)) {
        status.textContent = 'Enter lots with a decimal point (e.g. 1.5) and correctly grouped thousands (e.g. 1,000).';
        return;
      }
      const r = carry({ lots, direction: dirInput.value, baseRate: last.baseRate, quoteRate: last.quoteRate });
      if (r.error) { status.textContent = r.error; return; }
      const pair = last.base + '/' + last.quote;
      const side = dirInput.value === 'short' ? 'Short' : 'Long';
      status.textContent = r.zero
        ? 'The two published rates are equal, so this gap adds no carry either way.'
        : side + ' ' + pair + ' ' + (r.earns ? 'would earn' : 'would pay') + ' about ' + money(r.perDay, last.base).replace(/^[+−]/, '') + ' a day on ' + r.units.toLocaleString('en') + ' ' + last.base + ' (policy-rate gap ' + (r.gap >= 0 ? '+' : '−') + Math.abs(r.gap).toFixed(3) + ' points), before your broker’s markup.';
      const table = doc.createElement('table');
      table.className = 'carry-table';
      const cap = doc.createElement('caption');
      cap.textContent = side + ' ' + pair + ', ' + r.units.toLocaleString('en') + ' ' + last.base + ', in ' + last.base;
      const head = doc.createElement('thead');
      head.innerHTML = '<tr><th scope="col">Held for</th><th scope="col">Theoretical carry</th></tr>';
      const body = doc.createElement('tbody');
      r.periods.forEach(p => {
        const tr = doc.createElement('tr');
        const th = doc.createElement('th'); th.scope = 'row'; th.textContent = p.label;
        const td = doc.createElement('td'); td.textContent = money(p.amount, last.base);
        tr.append(th, td); body.append(tr);
      });
      table.append(cap, head, body);
      out.append(table);
    }

    doc.addEventListener('fynx:rate-difference', e => { last = e.detail; draw(); });
    baseShift?.addEventListener('input', drawShift);
    quoteShift?.addEventListener('input', drawShift);
    lotsInput.addEventListener('input', draw);
    dirInput.addEventListener('change', draw);
    draw();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }
  return { carry, carryShift, parseLots, money, LOT_UNITS };
});
