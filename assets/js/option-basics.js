/* FYNX single option: buyer and writer at expiration (site-qa run 129).
 * One call or put, strike K, premium P per unit, multiplier m, contracts q,
 * fees F ($ total, charged to each side separately), expiration price S.
 *   Exercise (intrinsic) value per unit: call max(S - K, 0), put max(K - S, 0)
 *   Buyer (holder) P/L  = (value - P) x m x q - F
 *   Writer P/L          = (P - value) x m x q - F
 *   Buyer max loss = P x m x q + F; writer max gain = P x m x q - F.
 *   Call: buyer gain and writer loss have no upper limit.
 *   Put:  worst case at S = 0: buyer gains (K - P) x m x q - F, writer loses (K - P) x m x q + F.
 *   Break-even before fees: call K + P, put K - P; with fees the buyer needs
 *   F / (m x q) more and the writer F / (m x q) less room.
 * Assumes the option is held to expiration and settles at its exercise value.
 * All inputs are the reader's own hypothetical numbers; nothing is a quote.
 * Pure functions are exported for tests; the widget is wired on the
 * "Options Contract Basics" lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxOptionBasics = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;

  function validate(input) {
    const { type, strike, premium, multiplier, contracts, fees, price } = input;
    if (type !== 'call' && type !== 'put') return 'Choose a call or a put.';
    if (!Number.isFinite(strike) || strike <= 0 || strike > 1e7) return 'Enter the strike price above 0.';
    if (!Number.isFinite(premium) || premium <= 0 || premium > 1e7) return 'Enter the premium per unit above 0.';
    if (type === 'put' && premium >= strike) return `A put premium of ${strike} or more is at least the strike, so the buyer could never make money. Enter less than ${strike}.`;
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 1e6) return 'Enter the contract multiplier above 0 (standard US equity options commonly use 100).';
    if (!Number.isInteger(contracts) || contracts < 1 || contracts > 10000) return 'Enter a whole number of contracts from 1 to 10,000.';
    if (!Number.isFinite(fees) || fees < 0 || fees > 1e9) return 'Enter fees of $0 or more (leave blank for none).';
    if (price != null && (!Number.isFinite(price) || price < 0 || price > 1e8)) return 'Enter a price at expiration of 0 or more, or leave it blank.';
    return '';
  }

  function exerciseValue(type, strike, s) {
    return clean(Math.max(type === 'call' ? s - strike : strike - s, 0));
  }

  function payoff(input, s) {
    const units = input.multiplier * input.contracts;
    const value = exerciseValue(input.type, input.strike, s);
    const unit = clean(value - input.premium);
    return {
      value,
      unit,
      buyer: clean(unit * units - input.fees),
      writer: clean(-unit * units - input.fees),
    };
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const { type, strike: K, premium: P, fees: F } = input;
    const units = clean(input.multiplier * input.contracts);
    const cash = clean(P * units);
    const feeUnit = clean(F / units);
    const call = type === 'call';
    const res = {
      type,
      units,
      cash,
      breakEven: clean(call ? K + P : K - P),
      buyerBreakEven: clean(call ? K + P + feeUnit : K - P - feeUnit),
      writerBreakEven: clean(call ? K + P - feeUnit : K - P + feeUnit),
      buyerMaxLoss: clean(cash + F),
      writerMaxGain: clean(cash - F),
      buyerMaxGain: call ? null : clean((K - P) * units - F),
      writerMaxLoss: call ? null : clean((K - P) * units + F),
      assignment: clean(K * units),
    };
    // A put buyer can break even at zero; beyond that, fees exceed the maximum gross gain.
    if (!call && F > (K - P) * units) res.buyerBreakEven = null;
    // The writer cannot break even at any price if fees exceed the premium received.
    if (F > P * units) res.writerBreakEven = null;
    // Rows: around the strike in premium-sized steps, the break-evens and the reader's price.
    const pts = [-2, -1, -0.5, 0, 0.5, 1, 2].map((k) => ({ price: clean(K + k * P), label: k === 0 ? 'strike' : '' }))
      .filter((p) => p.price >= 0);
    pts.push({ price: res.breakEven, label: 'break-even' });
    if (F > 0) {
      if (res.buyerBreakEven != null) pts.push({ price: res.buyerBreakEven, label: 'buyer break-even' });
      if (res.writerBreakEven != null && res.writerBreakEven >= 0) pts.push({ price: res.writerBreakEven, label: 'writer break-even' });
    }
    if (input.price != null) pts.push({ price: input.price, label: '', yours: true });
    const map = new Map();
    for (const p of pts) {
      const key = Math.round(p.price * 1e6);
      const prev = map.get(key);
      if (prev) {
        if (p.yours) prev.yours = true;
        if (p.label && !prev.label) prev.label = p.label;
        continue;
      }
      map.set(key, { price: p.price, label: p.label, yours: !!p.yours });
    }
    res.rows = [...map.values()].sort((a, b) => a.price - b.price).map((r) => ({ ...r, ...payoff(input, r.price) }));
    if (input.price != null) res.atPrice = payoff(input, input.price);
    return res;
  }

  function parseNumber(text) {
    const cleaned = String(text == null ? '' : text).replace(/[,$\s]/g, '');
    if (cleaned === '' || !/^\d*\.?\d+$/.test(cleaned)) return NaN;
    return Number(cleaned);
  }
  function parseOptional(text) {
    return String(text == null ? '' : text).trim() === '' ? null : parseNumber(text);
  }

  function money(v) {
    const a = Math.abs(v);
    const whole = a >= 100000;
    const s = a.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    return (v < -0.004 ? '−$' : '$') + s;
  }
  const signedMoney = (v) => (v > 0.004 ? '+' + money(v) : money(v));
  const num = (v) => (+v.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 4 });
  const count = (v) => v.toLocaleString('en-US');

  function mount(doc) {
    const box = doc.getElementById('obBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('obStatus'), out = f('obResult'), body = f('obBody'), note = f('obNote');
    function read() {
      return {
        type: f('obType').value,
        strike: parseNumber(f('obStrike').value),
        premium: parseNumber(f('obPrem').value),
        multiplier: parseNumber(f('obMult').value),
        contracts: parseNumber(f('obQty').value),
        fees: parseOptional(f('obFees').value) ?? 0,
        price: parseOptional(f('obPrice').value),
      };
    }
    function render() {
      const input = read();
      const res = analyse(input);
      body.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const fees = input.fees > 0;
      const call = res.type === 'call';
      const K = num(input.strike);
      f('obBuyLoss').textContent = money(res.buyerMaxLoss);
      f('obBuyLossSub').textContent = `${call ? 'At or below' : 'At or above'} ${K}: the premium${fees ? ' + fees' : ''} is gone`;
      f('obWriteGain').textContent = money(res.writerMaxGain);
      f('obWriteGainSub').textContent = `${call ? 'At or below' : 'At or above'} ${K}: keeps the premium${fees ? ' − fees' : ''}`;
      f('obWriteLoss').textContent = call ? 'No limit' : money(res.writerMaxLoss);
      f('obWriteLossSub').textContent = call
        ? `Grows ${money(res.units)} for each 1.00 above ${num(res.breakEven)}`
        : `If the price fell to 0 (strike − premium${fees ? ' + fees' : ''})`;
      f('obBe').textContent = num(res.breakEven);
      f('obBeSub').textContent = fees
        ? `Before fees. Buyer needs ${res.buyerBreakEven == null ? 'no attainable price' : num(res.buyerBreakEven)}, writer ${res.writerBreakEven == null ? 'no attainable price' : num(res.writerBreakEven)}`
        : `Strike ${call ? '+' : '−'} premium, before fees`;
      f('obUnitsHead').textContent = `Buyer (× ${count(input.multiplier)} × ${count(input.contracts)})`;
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'lesson-yours';
        const th = doc.createElement('th');
        th.scope = 'row';
        th.textContent = num(r.price);
        const tag = r.yours ? (r.label ? `your price · ${r.label}` : 'your price') : r.label;
        if (tag) {
          const span = doc.createElement('span');
          span.className = 'ob-tag';
          span.textContent = tag;
          th.appendChild(span);
        }
        tr.appendChild(th);
        for (const text of [num(r.value), signedMoney(r.buyer), signedMoney(r.writer)]) {
          const td = doc.createElement('td');
          td.textContent = text;
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      const units = `${count(input.contracts)} contract${input.contracts === 1 ? '' : 's'} × ${count(input.multiplier)}`;
      const parts = [];
      parts.push(`The buyer pays ${num(input.premium)} per unit, ${money(res.cash)} for ${units}, for the right to ${call ? 'buy' : 'sell'} at ${K}; the writer receives it and takes on the obligation.`);
      if (res.atPrice) {
        const a = res.atPrice;
        let s = `At your price of ${num(input.price)} the ${res.type} is worth ${num(a.value)} per unit at expiration, so the buyer would ${a.buyer >= 0 ? 'make' : 'lose'} ${money(Math.abs(a.buyer))} and the writer would ${a.writer >= 0 ? 'make' : 'lose'} ${money(Math.abs(a.writer))}.`;
        if (a.value > 0 && a.unit < 0) s += ` It has exercise value but less than the ${num(input.premium)} premium paid, so the buyer still loses ${num(-a.unit)} per unit.`;
        parts.push(s);
      }
      parts.push(call
        ? `If assigned, the writer must deliver ${count(res.units)} units at ${K} (${money(res.assignment)} at the strike), whatever the market price is.`
        : `If assigned, the writer must buy ${count(res.units)} units at ${K}, ${money(res.assignment)} in cash, whatever the market price is.`);
      parts.push(fees ? 'Each side pays the fees you entered; they are taken off every row.' : 'Before fees, slippage and taxes.');
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-ob-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [type, strike, prem, mult, qty, fees, price] = btn.getAttribute('data-ob-preset').split(',');
        f('obType').value = type; f('obStrike').value = strike; f('obPrem').value = prem;
        f('obMult').value = mult; f('obQty').value = qty; f('obFees').value = fees; f('obPrice').value = price;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { validate, exerciseValue, payoff, analyse, parseNumber, parseOptional, money };
});
