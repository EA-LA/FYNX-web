/* FYNX Greeks P&L estimate (site-qa run 133).
 * For one option the reader describes with its own hypothetical Greeks, quoted
 * per share for a LONG contract (the usual provider convention):
 *   price P, delta D (call 0..1, put -1..0), gamma G (>= 0),
 *   theta T ($ per calendar day, usually negative), vega V ($ per 1 point of
 *   implied volatility, >= 0).
 * Scenario: underlying move dS ($), days passing d, IV change dv (points).
 *   Delta part   D x dS
 *   Gamma part   1/2 x G x dS^2
 *   Theta part   T x d
 *   Vega part    V x dv
 *   Change per share (long) = sum of the four parts; an option cannot be worth
 *   less than 0, so the estimated price is max(0, P + change) and the change
 *   is capped at -P.
 *   Position $ = side (+1 long, -1 short) x contracts x multiplier x change.
 *   Delta after the move ~ D + G x dS (outside the possible range means the
 *   move is too big for a local estimate).
 * This is a second-order Taylor estimate around today's Greeks, not a pricing
 * model: Greeks themselves change with time, IV and price. All numbers are the
 * reader's own hypothetical inputs; nothing is a quote.
 * Pure functions are exported for tests; the widget is wired on the
 * "Reading the Greeks in Real Time" options lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxGreeksPnl = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const MOVE_STEPS = [-2, -1, -0.5, 0, 0.5, 1, 2];

  function validate(input) {
    const { type, side, contracts, multiplier, price, delta, gamma, theta, vega, move, days, ivChange } = input;
    if (type !== 'call' && type !== 'put') return 'Pick a call or a put.';
    if (side !== 'long' && side !== 'short') return 'Pick long (you bought it) or short (you sold it).';
    if (!Number.isFinite(contracts) || contracts < 1 || contracts > 100000 || Math.floor(contracts) !== contracts) return 'Enter a whole number of contracts from 1 to 100,000.';
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 100000) return 'Enter the contract multiplier above 0 (100 for most US stock options).';
    if (!Number.isFinite(price) || price <= 0 || price > 1e6) return 'Enter the option price per share above 0.';
    if (!Number.isFinite(delta)) return 'Enter the delta.';
    if (type === 'call' && (delta < 0 || delta > 1)) return 'A call’s delta is between 0 and 1 (for example 0.40).';
    if (type === 'put' && (delta < -1 || delta > 0)) return 'A put’s delta is between −1 and 0 (for example −0.30).';
    if (!Number.isFinite(gamma) || gamma < 0 || gamma > 10) return 'Enter a gamma from 0 to 10 (it is never negative for a long option).';
    if (!Number.isFinite(theta) || Math.abs(theta) > price) return 'Enter theta as $ per day; it cannot be bigger than the option price (for example −0.04).';
    if (!Number.isFinite(vega) || vega < 0 || vega > price * 10) return 'Enter vega as $ per 1 point of implied volatility, 0 or more (for example 0.10).';
    if (!Number.isFinite(move) || Math.abs(move) > 1e6) return 'Enter the underlying move in $ (negative for a fall), or 0.';
    if (!Number.isFinite(days) || days < 0 || days > 365) return 'Enter the days passing, from 0 to 365.';
    if (!Number.isFinite(ivChange) || ivChange < -100 || ivChange > 200) return 'Enter the change in implied volatility in points, from −100 to 200 (for example −10).';
    return '';
  }

  // Change in one long option's price per share, with the price floored at 0.
  function perShare(input, dS, parts) {
    const p = {
      delta: input.delta * dS,
      gamma: parts.gamma ? 0.5 * input.gamma * dS * dS : 0,
      theta: parts.time ? input.theta * input.days : 0,
      vega: parts.time ? input.vega * input.ivChange : 0,
    };
    const raw = p.delta + p.gamma + p.theta + p.vega;
    const floored = raw < -input.price;
    // Keep per-share precision until after multiplying by the position size.
    return { parts: p, raw, change: floored ? -input.price : raw, floored };
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const sign = input.side === 'short' ? -1 : 1;
    const size = sign * input.contracts * input.multiplier;
    const all = { gamma: true, time: true };
    const est = perShare(input, input.move, all);
    const breakdown = ['delta', 'gamma', 'theta', 'vega'].map((k) => ({
      greek: k,
      perShare: clean(est.parts[k]),
      position: clean(size * est.parts[k]),
    }));
    const driver = breakdown.reduce((a, b) => (Math.abs(b.position) > Math.abs(a.position) + 1e-9 ? b : a));
    const newDelta = clean(input.delta + input.gamma * input.move);
    const stretched = input.type === 'call' ? newDelta < 0 || newDelta > 1 : newDelta > 0 || newDelta < -1;
    const step = Math.abs(input.move) || 1;
    const moves = [...new Set([...MOVE_STEPS.map((k) => k * step), input.move])];
    moves.sort((a, b) => a - b);
    const rows = moves.map((m) => ({
      move: m,
      yours: m === input.move,
      deltaOnly: clean(size * perShare(input, m, { gamma: false, time: false }).change),
      deltaGamma: clean(size * perShare(input, m, { gamma: true, time: false }).change),
      full: clean(size * perShare(input, m, all).change),
    }));
    return {
      size,
      change: est.change,
      rawChange: est.raw,
      floored: est.floored,
      newPrice: clean(input.price + est.change),
      pnl: clean(size * est.change),
      premium: clean(input.contracts * input.multiplier * input.price),
      breakdown,
      driver: driver.greek,
      newDelta,
      stretched,
      rows,
    };
  }

  function parseNumber(text, allowNegative) {
    // Validate grouping and affixes before stripping formatting: "1,5" is not 15.
    let raw = String(text == null ? '' : text).trim().replace(/^[−–]/, '-').replace(/^\+/, '');
    let sign = 1;
    if (allowNegative && raw.startsWith('-')) { sign = -1; raw = raw.slice(1).trim(); }
    const value = raw.startsWith('$') ? raw.slice(1).trim() : raw;
    if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(value)) return NaN;
    return sign * Number(value.replace(/,/g, ''));
  }
  function parseOptional(text, fallback, allowNegative) {
    return String(text == null ? '' : text).trim() === '' ? fallback : parseNumber(text, allowNegative);
  }

  function money(v) {
    const a = Math.abs(v);
    const whole = a >= 100000;
    const s = a.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    return (v <= -0.005 ? '−$' : v >= 0.005 ? '+$' : '$') + s;
  }
  function plain(v, d) {
    const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    return (v <= -0.5 * Math.pow(10, -d) ? '−' : '') + s;
  }
  function moveLabel(m) {
    if (m === 0) return 'No move';
    const magnitude = Math.abs(m);
    return (m < 0 ? '−$' : '+$') + (magnitude < 0.00005 ? magnitude.toExponential(3) : magnitude.toLocaleString('en-US', { maximumFractionDigits: 4 }));
  }
  const NAMES = { delta: 'Delta (direction)', gamma: 'Gamma (delta changing)', theta: 'Theta (time)', vega: 'Vega (implied volatility)' };
  const SHORT = { delta: 'delta', gamma: 'gamma', theta: 'theta (time decay)', vega: 'vega (the change in implied volatility)' };

  function mount(doc) {
    const box = doc.getElementById('grkBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('grkStatus'), out = f('grkResult'), parts = f('grkParts'), body = f('grkBody'), note = f('grkNote');
    function read() {
      return {
        type: f('grkType').value,
        side: f('grkSide').value,
        contracts: parseNumber(f('grkQty').value),
        multiplier: parseNumber(f('grkMult').value),
        price: parseNumber(f('grkPrice').value),
        delta: parseNumber(f('grkDelta').value, true),
        gamma: parseOptional(f('grkGamma').value, 0),
        theta: parseOptional(f('grkTheta').value, 0, true),
        vega: parseOptional(f('grkVega').value, 0),
        move: parseOptional(f('grkMove').value, 0, true),
        days: parseOptional(f('grkDays').value, 0),
        ivChange: parseOptional(f('grkIv').value, 0, true),
      };
    }
    function cell(tr, tag, text) {
      const c = doc.createElement(tag);
      if (tag === 'th') c.scope = 'row';
      c.textContent = text;
      tr.appendChild(c);
    }
    function render() {
      const input = read();
      const res = analyse(input);
      parts.textContent = '';
      body.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const units = `${input.contracts.toLocaleString('en-US')} contract${input.contracts === 1 ? '' : 's'} × ${input.multiplier.toLocaleString('en-US')}`;
      f('grkNew').textContent = '$' + plain(res.newPrice, 2);
      f('grkNewSub').textContent = `From $${plain(input.price, 2)} per share (${money(res.change)}).`;
      f('grkPnl').textContent = money(res.pnl);
      f('grkPnlSub').textContent = `${input.side === 'short' ? 'Short' : 'Long'} ${units}.`;
      f('grkDriver').textContent = NAMES[res.driver].split(' (')[0];
      const d = res.breakdown.find((b) => b.greek === res.driver);
      f('grkDriverSub').textContent = Math.abs(d.position) < 0.005 ? 'Nothing moves in this scenario.' : `${money(d.position)} of the estimate.`;
      f('grkNewDelta').textContent = plain(res.newDelta, 2);
      f('grkNewDeltaSub').textContent = res.stretched
        ? 'Outside the possible range: the move is too big for this estimate.'
        : `Per long option, from ${plain(input.delta, 2)} (delta + gamma × move).`;
      for (const b of res.breakdown) {
        const tr = doc.createElement('tr');
        cell(tr, 'th', NAMES[b.greek]);
        cell(tr, 'td', money(b.perShare));
        cell(tr, 'td', money(b.position));
        parts.appendChild(tr);
      }
      const tot = doc.createElement('tr');
      tot.className = 'lesson-yours';
      cell(tot, 'th', res.floored ? 'Total (option price stops at $0)' : 'Total');
      cell(tot, 'td', money(res.change));
      cell(tot, 'td', money(res.pnl));
      parts.appendChild(tot);
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'lesson-yours';
        cell(tr, 'th', moveLabel(r.move) + (r.yours ? ' (yours)' : ''));
        cell(tr, 'td', money(r.deltaOnly));
        cell(tr, 'td', money(r.deltaGamma));
        cell(tr, 'td', money(r.full));
        body.appendChild(tr);
      }
      const msg = [];
      const dPart = res.breakdown[0].position;
      if (Math.abs(res.pnl - dPart) >= 0.005 && Math.abs(dPart) >= 0.005 && Math.sign(dPart) !== Math.sign(res.pnl)) {
        msg.push(`Delta alone says ${money(dPart)}, but the full estimate is ${money(res.pnl)}: ${SHORT[res.driver]} outweighs the move in price. This is why delta alone cannot tell you what happens around an event like earnings.`);
      } else if (Math.abs(res.pnl - dPart) >= 0.005) {
        msg.push(`Delta alone says ${money(dPart)}; adding gamma, time and volatility changes it to ${money(res.pnl)}.`);
      }
      if (input.side === 'short') msg.push('You sold the option, so every part works the other way: you gain from time passing and lose when implied volatility rises.');
      if (res.floored) msg.push(`The Greeks point below $0, but an option cannot be worth less than nothing, so the ${input.side === 'short' ? 'gain' : 'loss'} stops at the full premium of ${money(res.premium).replace('+', '')}.`);
      if (res.stretched) msg.push('Delta would leave its possible range after this move, so the Greeks have changed too much for a local estimate. Reprice the option with a pricing model instead.');
      else if (Math.abs(input.move) > 0 && input.gamma > 0) msg.push(`After the move, delta is about ${plain(res.newDelta, 2)} instead of ${plain(input.delta, 2)}, so the next dollar moves the option differently.`);
      note.textContent = msg.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-grk-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const ids = ['grkType', 'grkSide', 'grkQty', 'grkMult', 'grkPrice', 'grkDelta', 'grkGamma', 'grkTheta', 'grkVega', 'grkMove', 'grkDays', 'grkIv'];
        btn.getAttribute('data-grk-preset').split('|').forEach((v, i) => { f(ids[i]).value = v; });
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { validate, analyse, perShare, parseNumber, parseOptional, money, moveLabel, MOVE_STEPS };
});
