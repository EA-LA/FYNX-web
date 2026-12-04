/* FYNX opening range breakout planner (site-qa run 134).
 * The reader's own hypothetical opening range high H and low L (H > L), a
 * breakout side, an entry buffer b beyond the range, the value V of one point
 * per contract, a loss budget B, an optional round-trip cost C per contract,
 * an optional custom stop and an optional price to check against the range.
 *   Range width W               = H - L
 *   Entry E (long / short)      = H + b  /  L - b
 *   Stops compared              = the far side of the range (L / H), the
 *                                 range midpoint (H + L) / 2, and the custom stop
 *   Stop distance d             = |E - S|
 *   Risk per contract           = d x V + C
 *   Whole contracts             = floor(B / (d x V + C))
 *   Loss at the stop            = contracts x (d x V + C)   (never above B)
 *   Range-sized target          = E + W (long) / E - W (short)
 *   Reward per contract there   = W x V - C;  R multiple = reward / risk
 * Simplifications: stops fill at the stop price (no slippage or gaps beyond
 * it), no partial fills, one entry per side. All inputs are the reader's own
 * hypothetical numbers; nothing is a quote, a signal or a forecast.
 * Pure functions are exported for tests; the widget is wired on the
 * "Opening Range Strategy" indices lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxOpeningRange = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const EPS = 1e-9;

  function validate(input) {
    const { side, high, low, buffer, pointValue, budget, cost, stop, check } = input;
    if (side !== 'long' && side !== 'short') return 'Choose a breakout above the high or below the low.';
    if (!Number.isFinite(high) || high <= 0 || high > 1e9) return 'Enter the range high as a price above 0.';
    if (!Number.isFinite(low) || low <= 0 || low > 1e9) return 'Enter the range low as a price above 0.';
    if (!(high > low) || clean(high - low) === 0) return 'The range high must be above the range low.';
    if (!Number.isFinite(buffer) || buffer < 0 || buffer > 1e9) return 'Enter an entry buffer of 0 points or more, or leave it blank.';
    if (side === 'short' && !(low - buffer > 0)) return 'The buffer puts the short entry at or below 0. Use a smaller buffer.';
    if (!Number.isFinite(pointValue) || pointValue <= 0 || pointValue > 1e9) return 'Enter the value of one point per contract in $ above 0.';
    if (!Number.isFinite(budget) || budget <= 0 || budget > 1e12) return 'Enter the loss budget in $ above 0.';
    if (!Number.isFinite(cost) || cost < 0 || cost > 1e9) return 'Enter a round-trip cost per contract of $0 or more, or leave it blank.';
    if (cost >= budget) return 'The cost of one contract uses the whole loss budget. Enter a cost below the budget.';
    if (stop != null) {
      const entry = side === 'long' ? high + buffer : low - buffer;
      if (!Number.isFinite(stop) || stop < 0 || stop > 1e9) return 'Enter your own stop as a price of 0 or more, or leave it blank.';
      if (side === 'long' && !(stop < entry)) return 'For a breakout above the high, your own stop must be below the entry price.';
      if (side === 'short' && !(stop > entry)) return 'For a breakout below the low, your own stop must be above the entry price.';
      if (clean(Math.abs(entry - stop)) === 0) return 'Enter your own stop farther from the entry price.';
    }
    if (check != null && (!Number.isFinite(check) || check <= 0 || check > 1e9)) return 'Enter the price to check above 0, or leave it blank.';
    return '';
  }

  function plan(input, entry, width, stop, key, hasTarget) {
    const { pointValue, budget, cost } = input;
    const distance = clean(Math.abs(entry - stop));
    const risk = clean(distance * pointValue + cost);
    const contracts = Math.max(Math.floor(budget / risk + EPS), 0);
    const loss = clean(contracts * risk);
    const reward = hasTarget ? clean(width * pointValue - cost) : null;
    return {
      key, stop, distance, risk, contracts, loss,
      unused: clean(budget - loss),
      reward,
      r: hasTarget ? clean(reward / risk) : null,
      targetProfit: hasTarget ? clean(contracts * reward) : null,
    };
  }

  function locate(input, entry) {
    const { side, high, low, check } = input;
    if (check == null) return null;
    const pos = check > high + EPS ? 'above' : check < low - EPS ? 'below' : 'inside';
    const beyond = pos === 'above' ? clean(check - high) : pos === 'below' ? clean(low - check) : 0;
    const reached = side === 'long' ? check >= entry - EPS : check <= entry + EPS;
    return { price: check, pos, beyond, reached, share: clean(beyond / (high - low)) };
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const { side, high, low, buffer } = input;
    const width = clean(high - low);
    const entry = clean(side === 'long' ? high + buffer : low - buffer);
    const mid = clean((high + low) / 2);
    const raw = clean(side === 'long' ? entry + width : entry - width);
    const target = raw > 0 ? raw : null; // a short target below 0 is not a price
    const plans = [
      plan(input, entry, width, side === 'long' ? low : high, 'far', target != null),
      plan(input, entry, width, mid, 'mid', target != null),
    ];
    if (input.stop != null) plans.push(plan(input, entry, width, input.stop, 'own', target != null));
    if (plans.some((p) => !Number.isSafeInteger(p.contracts))) {
      return { error: 'The contract count is too large to calculate reliably. Reduce the budget or check the point value.' };
    }
    return {
      side, width, entry, mid, target,
      widthPct: clean((width / low) * 100),
      plans,
      check: locate(input, entry),
    };
  }

  function parseNumber(text) {
    // Validate grouping and affixes before stripping formatting: "1,5" is not 15.
    const raw = String(text == null ? '' : text).trim();
    const value = raw.startsWith('$') ? raw.slice(1).trim() : raw;
    if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(value)) return NaN;
    return Number(value.replace(/,/g, ''));
  }
  function parseOptional(text, fallback) {
    return String(text == null ? '' : text).trim() === '' ? fallback : parseNumber(text);
  }

  function money(v) {
    const a = Math.abs(v);
    const whole = a >= 100000;
    const s = a.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    return (v < -0.004 ? '−$' : '$') + s;
  }
  const num = (v, d = 4) => (+v.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: d });
  const pts = (v) => `${num(v)} point${Math.abs(v - 1) < EPS ? '' : 's'}`;
  const contractText = (n) => `${n.toLocaleString('en-US')} contract${n === 1 ? '' : 's'}`;
  const rText = (r) => (r == null ? 'below 0' : r <= 0 ? 'costs exceed it' : `${num(r, 2)}R`);
  const LABELS = { far: 'Far side of the range', mid: 'Range midpoint', own: 'Your stop' };

  function mount(doc) {
    const box = doc.getElementById('orBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('orStatus'), out = f('orResult'), body = f('orBody'), head = f('orHead'), note = f('orNote');
    function read() {
      return {
        side: f('orSide').value,
        high: parseNumber(f('orHigh').value),
        low: parseNumber(f('orLow').value),
        buffer: parseOptional(f('orBuffer').value, 0),
        pointValue: parseNumber(f('orPoint').value),
        budget: parseNumber(f('orBudget').value),
        cost: parseOptional(f('orCost').value, 0),
        stop: parseOptional(f('orStop').value, null),
        check: parseOptional(f('orCheck').value, null),
      };
    }
    function render() {
      const input = read();
      const res = analyse(input);
      body.textContent = '';
      head.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const [far, mid] = res.plans;
      const long = res.side === 'long';
      f('orWidth').textContent = pts(res.width);
      f('orWidthSub').textContent = `${num(res.widthPct, 2)}% of the range low; ${money(res.width * input.pointValue)} per contract.`;
      f('orEntry').textContent = num(res.entry);
      f('orEntrySub').textContent = `${long ? 'Above the high' : 'Below the low'}${input.buffer > 0 ? ` by ${pts(input.buffer)}` : ', no buffer'}. ${res.target == null ? 'A range-sized target would be below 0.' : `Range-sized target ${num(res.target)}.`}`;
      f('orFar').textContent = contractText(far.contracts);
      f('orFarSub').textContent = far.contracts
        ? `Stop ${num(far.stop)}, ${pts(far.distance)} away: ${money(far.loss)} at the stop.`
        : `One contract would risk ${money(far.risk)}, more than the ${money(input.budget)} budget.`;
      f('orMid').textContent = contractText(mid.contracts);
      f('orMidSub').textContent = mid.contracts
        ? `Stop ${num(mid.stop)}, ${pts(mid.distance)} away: ${money(mid.loss)} at the stop.`
        : `One contract would risk ${money(mid.risk)}, more than the ${money(input.budget)} budget.`;
      if (res.check) {
        const c = res.check;
        f('orCheckOut').textContent = c.pos === 'inside' ? 'Inside the range' : `${c.pos === 'above' ? 'Above' : 'Below'} by ${pts(c.beyond)}`;
        f('orCheckSub').textContent = c.pos === 'inside'
          ? `${num(c.price)} is between ${num(input.low)} and ${num(input.high)}: no breakout yet.`
          : `${num(c.price)} is ${num(c.share * 100, 1)}% of the range width outside it; ${c.reached ? 'it has reached' : 'it has not reached'} the ${long ? 'long' : 'short'} entry at ${num(res.entry)}.`;
      } else {
        f('orCheckOut').textContent = '—';
        f('orCheckSub').textContent = 'Enter a price to see where it sits against the range.';
      }
      const cols = ['', ...res.plans.map((p) => LABELS[p.key])];
      for (const c of cols) {
        const th = doc.createElement('th');
        th.scope = 'col';
        th.textContent = c;
        head.appendChild(th);
      }
      const costs = input.cost > 0;
      const rows = [
        ['Stop price', (p) => num(p.stop)],
        ['Stop distance (points)', (p) => num(p.distance)],
        [costs ? 'Risk per contract with costs' : 'Risk per contract', (p) => money(p.risk)],
        ['Whole contracts', (p) => p.contracts.toLocaleString('en-US'), true],
        ['Loss at the stop', (p) => (p.contracts ? money(p.loss) : '—'), true],
        ['Budget left unused', (p) => money(p.unused)],
        [res.target == null ? 'At a range-sized target' : `At the range-sized target (${num(res.target)})`, (p) => rText(p.r)],
        ['Profit at that target', (p) => (p.contracts && p.reward > 0 ? money(p.targetProfit) : '—')],
      ];
      for (const [label, fn, bold] of rows) {
        const tr = doc.createElement('tr');
        if (bold) tr.className = 'lesson-yours';
        const th = doc.createElement('th');
        th.scope = 'row';
        th.textContent = label;
        tr.appendChild(th);
        for (const p of res.plans) {
          const td = doc.createElement('td');
          td.textContent = fn(p);
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      const parts = [`A range of ${pts(res.width)} with the stop on the far side puts ${pts(far.distance)} between entry and stop, so the ${money(input.budget)} budget allows ${contractText(far.contracts)}.`];
      if (mid.contracts !== far.contracts) parts.push(`A midpoint stop is closer (${pts(mid.distance)}) and allows ${contractText(mid.contracts)}, but price can come back inside the range and reach it more easily.`);
      parts.push('A wider opening range means a wider stop and fewer contracts for the same budget. Decide the entry rule (a touch or a close beyond the range) and the stop before the session.');
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-or-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [side, high, low, buffer, point, budget, cost, stop, check] = btn.getAttribute('data-or-preset').split('|');
        f('orSide').value = side; f('orHigh').value = high; f('orLow').value = low; f('orBuffer').value = buffer;
        f('orPoint').value = point; f('orBudget').value = budget; f('orCost').value = cost; f('orStop').value = stop; f('orCheck').value = check;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { validate, analyse, parseNumber, parseOptional, money };
});
