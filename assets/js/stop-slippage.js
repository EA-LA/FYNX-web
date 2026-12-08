/* FYNX stop slippage and gap example (site-qa run 128).
 * Simple linear futures contract, long or short:
 *   planned loss   = |entry - stop trigger| x multiplier x contracts
 *   stop-market    = fills at the gap price: loss = |entry - fill| x multiplier x contracts
 *   beyond plan    = |trigger - fill| x multiplier x contracts
 *   stop-limit     = limit = trigger -/+ offset (long/short). It fills only if the
 *                    gap price is at or better than the limit; otherwise the order
 *                    rests unfilled and the position stays open at the gap price.
 *   loss budget    = most whole contracts whose loss fits, at the planned stop
 *                    and at the gap fill.
 * All inputs are the reader's own hypothetical numbers; nothing is a quote,
 * an exchange rule or a prediction of how a real order will fill.
 * Pure functions are exported for tests; the widget is wired on the
 * "Stop Management in Fast Markets" lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxStopSlippage = api;
})(typeof self !== 'undefined' ? self : this, function () {
  // Table rows: slippage as a share of the planned stop distance.
  const SHARES = [0, 0.25, 0.5, 1, 2];
  const EPS = 1e-9;
  const clean = (v) => Math.round(v * 1e8) / 1e8;

  function validate(input) {
    const { side, entry, trigger, fill, multiplier, contracts, offset, budget } = input;
    if (side !== 'long' && side !== 'short') return 'Choose long or short.';
    if (!Number.isFinite(entry) || entry <= 0 || entry > 1e9) return 'Enter the entry price above 0.';
    if (!Number.isFinite(trigger) || trigger <= 0 || trigger > 1e9) return 'Enter the stop trigger price above 0.';
    if (side === 'long' && trigger >= entry) return 'For a long position the stop trigger must be below the entry price.';
    if (side === 'short' && trigger <= entry) return 'For a short position the stop trigger must be above the entry price.';
    if (!Number.isFinite(fill) || fill <= 0 || fill > 1e9) return 'Enter the price the stop actually fills at (the gap price) above 0.';
    if (side === 'long' && fill > trigger) return 'A long position’s sell stop fills at or below its trigger. Enter a fill price at or below the trigger.';
    if (side === 'short' && fill < trigger) return 'A short position’s buy stop fills at or above its trigger. Enter a fill price at or above the trigger.';
    if (!Number.isFinite(multiplier) || multiplier <= 0 || multiplier > 1e7) return 'Enter the contract multiplier ($ per 1.00 point) above 0.';
    if (!Number.isInteger(contracts) || contracts < 1 || contracts > 10000) return 'Enter a whole number of contracts from 1 to 10,000.';
    if (offset != null && (!Number.isFinite(offset) || offset < 0 || offset > 1e9)) return 'Enter the stop-limit offset in points (0 or more), or leave it blank.';
    if (offset != null && side === 'long' && trigger - offset <= 0) return 'The stop-limit offset puts the limit price at or below 0. Use a smaller offset.';
    if (budget != null && (!Number.isFinite(budget) || budget <= 0 || budget > 1e12)) return 'Enter a loss budget above $0, or leave it blank.';
    // The model rounds point and money values to eight decimals. Do not
    // present a zero loss or an unsafe whole-contract count for a positive stop.
    const stopPts = clean(Math.abs(entry - trigger));
    const perContract = stopPts * multiplier;
    if (stopPts === 0 || clean(perContract) === 0) return 'The planned stop loss is below the calculator’s supported precision. Use a larger stop distance or contract multiplier.';
    if (budget != null && !Number.isSafeInteger(fit(budget, perContract))) return 'The loss budget produces a contract count beyond the calculator’s supported precision. Use a smaller budget or a larger per-contract loss.';
    return '';
  }

  const fit = (budget, perContract) => (budget == null ? null : Math.floor(budget / perContract + EPS));

  // Outcome of a fill at `fill` for both order types.
  function outcome(input, fill) {
    const dir = input.side === 'long' ? 1 : -1;
    const n = input.contracts, m = input.multiplier;
    const stopPts = clean((input.entry - input.trigger) * dir);
    const slipPts = clean((input.trigger - fill) * dir);
    const lossPts = clean(stopPts + slipPts);
    const res = {
      fill: clean(fill),
      slipPts,
      lossPts,
      marketLoss: clean(lossPts * m * n),
      beyondPlan: clean(slipPts * m * n),
      limit: null,
    };
    if (input.offset != null) {
      const limitPrice = clean(input.trigger - dir * input.offset);
      const filled = (fill - limitPrice) * dir >= -EPS;
      res.limit = { price: limitPrice, filled, loss: filled ? res.marketLoss : null, openLoss: filled ? null : res.marketLoss };
    }
    return res;
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const dir = input.side === 'long' ? 1 : -1;
    const n = input.contracts, m = input.multiplier;
    const stopPts = clean((input.entry - input.trigger) * dir);
    const gap = outcome(input, input.fill);
    const res = {
      stopPts,
      plannedPerContract: clean(stopPts * m),
      planned: clean(stopPts * m * n),
      gap,
      gapPerContract: clean(gap.lossPts * m),
      // Extra loss as a share of the planned loss.
      beyondShare: clean(gap.slipPts / stopPts),
      limit: null,
      budget: input.budget,
      fitPlanned: fit(input.budget, stopPts * m),
      fitGap: fit(input.budget, gap.lossPts * m),
    };
    if (input.offset != null) {
      const worst = clean(stopPts + input.offset);
      res.limit = {
        price: gap.limit.price,
        filled: gap.limit.filled,
        // Most a stop-limit can lose if it does fill: at the limit price.
        worstIfFilled: clean(worst * m * n),
        // Gap beyond the limit at which the order stops filling.
        missBeyond: clean(input.offset),
      };
    }
    const rows = new Map();
    for (const share of SHARES) {
      const slip = clean(stopPts * share);
      const price = clean(input.trigger - dir * slip);
      if (price <= 0) continue;
      rows.set(slip, { ...outcome(input, price), share, yours: false });
    }
    rows.set(gap.slipPts, { ...gap, share: res.beyondShare, yours: true });
    res.rows = [...rows.values()].sort((a, b) => a.slipPts - b.slipPts);
    return res;
  }

  // Blank means "not entered" (null) for optional fields; anything else must be a plain positive number.
  function parseNumber(text) {
    const match = /^(?:(\$)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.exec(String(text == null ? '' : text).trim());
    if (!match) return NaN;
    return Number(match[2].replace(/,/g, ''));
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
  // Compare the selected position's hypothetical loss with the optional budget.
  function budgetComparison(budget, loss) {
    if (budget == null) return '';
    const difference = budget - loss;
    if (difference === 0) return 'Loss budget: exactly used';
    const amount = Math.abs(difference);
    const shown = amount < 0.005 ? 'less than $0.01' : amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
    return `Loss budget: ${shown} ${difference > 0 ? 'remaining' : 'over budget'}`;
  }
  const num = (v) => (+v.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: 8 });
  const count = (v) => v.toLocaleString('en-US');
  const plural = (n, word) => `${count(n)} ${word}${n === 1 ? '' : 's'}`;
  const pct = (v) => `${(+(v * 100).toFixed(1)).toLocaleString('en-US')}%`;

  function mount(doc) {
    const box = doc.getElementById('smBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('smStatus'), out = f('smResult'), body = f('smBody'), note = f('smNote');
    const limitHead = f('smLimitHead'), table = box.querySelector('.sm-table');
    function read() {
      return {
        side: f('smSide').value,
        entry: parseNumber(f('smEntry').value),
        trigger: parseNumber(f('smTrigger').value),
        fill: parseNumber(f('smFill').value),
        multiplier: parseNumber(f('smMult').value),
        contracts: parseNumber(f('smQty').value),
        offset: parseOptional(f('smOffset').value),
        budget: parseOptional(f('smBudget').value),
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
      const n = input.contracts;
      const g = res.gap;
      f('smPlanned').textContent = money(res.planned);
      f('smPlannedSub').textContent = `${num(res.stopPts)} points to the stop · ${money(res.plannedPerContract)} per contract`;
      f('smMarket').textContent = money(g.marketLoss);
      f('smMarketSub').textContent = g.slipPts > 0 ? `${money(g.beyondPlan)} beyond plan (${num(g.slipPts)} points, +${pct(res.beyondShare)})` : 'Filled at the trigger: no slippage';
      if (res.budget != null) {
        f('smPlannedSub').textContent += ' · ' + budgetComparison(res.budget, res.planned);
        f('smMarketSub').textContent += ' · ' + budgetComparison(res.budget, g.marketLoss);
      }
      if (!res.limit) {
        f('smLimit').textContent = '—';
        f('smLimitSub').textContent = 'Add a stop-limit offset to compare';
      } else if (res.limit.filled) {
        f('smLimit').textContent = money(g.marketLoss);
        f('smLimitSub').textContent = `Filled: ${num(g.fill)} is within the ${num(res.limit.price)} limit`;
      } else {
        f('smLimit').textContent = 'Not filled';
        f('smLimitSub').textContent = `Still open at ${num(g.fill)}, past the ${num(res.limit.price)} limit · ${money(g.marketLoss)} open loss and no cap`;
      }
      limitHead.hidden = !res.limit;
      table.classList.toggle('sm-nolimit', !res.limit);
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'lesson-yours';
        const cells = [num(r.fill) + (r.yours ? ' (yours)' : ''), num(r.slipPts), money(r.marketLoss), money(r.beyondPlan)];
        if (r.limit) cells.push(r.limit.filled ? `Filled, ${money(r.limit.loss)}` : 'Not filled, still open');
        cells.forEach((text, i) => {
          const td = doc.createElement(i === 0 ? 'th' : 'td');
          if (i === 0) td.scope = 'row';
          td.textContent = text;
          if (i === 4) td.className = r.limit.filled ? 'sm-filled' : 'sm-open';
          tr.appendChild(td);
        });
        body.appendChild(tr);
      }
      const side = input.side === 'long' ? 'long' : 'short';
      const parts = [];
      parts.push(`A ${side} from ${num(input.entry)} with a stop at ${num(input.trigger)} plans for ${num(res.stopPts)} points, or ${money(res.planned)} on ${plural(n, 'contract')} at ${money(input.multiplier)} per point.`);
      if (g.slipPts > 0) parts.push(`If the market jumps to ${num(g.fill)}, a stop-market order fills there: ${num(g.slipPts)} points of slippage add ${money(g.beyondPlan)}, so the loss is ${money(g.marketLoss)}, ${pct(res.beyondShare)} more than planned.`);
      else parts.push('A fill at the trigger matches the plan; the table shows what larger gaps would cost.');
      if (res.limit) {
        if (res.limit.filled) parts.push(`A stop-limit with its limit at ${num(res.limit.price)} would fill at ${num(g.fill)} too. It can never fill worse than ${num(res.limit.price)} (${money(res.limit.worstIfFilled)}), but a gap of more than ${num(res.limit.missBeyond)} points past the trigger would leave it unfilled.`);
        else parts.push(`A stop-limit with its limit at ${num(res.limit.price)} would not fill: the price is already past the limit, so the position is still open with ${money(g.marketLoss)} of open loss, and that loss keeps growing if the move continues. Its ${money(res.limit.worstIfFilled)} cap only applies if it fills.`);
      }
      if (res.budget != null) {
        const b = `A ${money(res.budget)} loss budget`;
        if (res.fitPlanned >= 1) parts.push(`${b} fits ${plural(res.fitPlanned, 'contract')} at the planned stop, but only ${plural(res.fitGap, 'contract')} if the stop fills at ${num(g.fill)}.`);
        else parts.push(`${b} is less than one contract’s ${money(res.plannedPerContract)} planned loss, so a smaller contract or a tighter plan would be needed.`);
        if (res.fitGap < n) parts.push(`Your ${plural(n, 'contract')} would lose ${money(g.marketLoss)} in this gap, more than the budget.`);
      }
      parts.push('Neither order type is risk-free: stop-market trades certainty of exit for price, stop-limit trades price for the chance of no exit.');
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-sm-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [side, entry, trigger, fill, mult, qty, offset, budget] = btn.getAttribute('data-sm-preset').split(',');
        f('smSide').value = side; f('smEntry').value = entry; f('smTrigger').value = trigger; f('smFill').value = fill;
        f('smMult').value = mult; f('smQty').value = qty; f('smOffset').value = offset; f('smBudget').value = budget;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { SHARES, validate, outcome, analyse, parseNumber, parseOptional, money, budgetComparison };
});
