/* FYNX share size for two stops (site-qa run 131).
 * Same loss budget B, entry price P, one or two stop prices S (below P for a
 * long, above P for a short), optional round-trip fees F, slippage per share s,
 * cash or buying power K and an adverse opening (gap) price G.
 *   Stop distance d               = |P - S|
 *   Risk per share                = d + s
 *   Shares before costs           = B / d
 *   Whole shares after costs      = floor((B - F) / (d + s))
 *   Capital required              = shares x P
 *   Planned loss at the stop      = shares x (d + s) + F   (never above B)
 *   Shares that fit the cash      = floor(K / P)
 *   Gap through the stop (G beyond S): the stop fills near G,
 *     loss = shares x |P - G| + F; otherwise the stop is not triggered and the
 *     open loss is shares x |P - G| (fees not yet paid).
 * Simplifications: no borrow cost or dividends for a short, no partial fills,
 * slippage beyond the gap price is not added. All inputs are the reader's own
 * hypothetical numbers; nothing is a quote.
 * Pure functions are exported for tests; the widget is wired on the
 * "Position Sizing Without Guesswork" stocks lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxShareSize = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const EPS = 1e-9;

  function stopError(side, entry, stop, which) {
    if (!Number.isFinite(stop) || stop < 0 || stop > 1e9) return `Enter ${which} as a price of 0 or more.`;
    if (side === 'long' && !(stop < entry)) return `For a long, ${which} must be below the entry price.`;
    if (side === 'short' && !(stop > entry)) return `For a short, ${which} must be above the entry price.`;
    if (clean(Math.abs(entry - stop)) === 0) return `Enter ${which} farther from the entry price; the distance is too small for this calculator.`;
    return '';
  }

  function validate(input) {
    const { side, budget, entry, stop1, stop2, fees, slippage, cash, gap } = input;
    if (side !== 'long' && side !== 'short') return 'Choose long or short.';
    if (!Number.isFinite(budget) || budget <= 0 || budget > 1e12) return 'Enter the loss budget in $ above 0.';
    if (!Number.isFinite(entry) || entry <= 0 || entry > 1e9) return 'Enter the entry price above 0.';
    let e = stopError(side, entry, stop1, 'stop 1');
    if (e) return e;
    if (stop2 != null) {
      e = stopError(side, entry, stop2, 'stop 2');
      if (e) return e;
    }
    if (!Number.isFinite(fees) || fees < 0) return 'Enter round-trip fees of $0 or more, or leave them blank.';
    if (fees >= budget) return 'The fees use the whole loss budget. Enter fees below the budget.';
    if (!Number.isFinite(slippage) || slippage < 0 || slippage > 1e9) return 'Enter slippage per share of $0 or more, or leave it blank.';
    if (cash != null && (!Number.isFinite(cash) || cash <= 0 || cash > 1e12)) return 'Enter the cash or buying power in $ above 0, or leave it blank.';
    if (gap != null) {
      if (!Number.isFinite(gap) || gap < 0 || gap > 1e9) return 'Enter the gap price as a price of 0 or more, or leave it blank.';
      if (side === 'long' && !(gap < entry)) return 'For a long, enter a gap price below the entry (a gap against you).';
      if (side === 'short' && !(gap > entry)) return 'For a short, enter a gap price above the entry (a gap against you).';
    }
    return '';
  }

  function sizeFor(input, stop) {
    const { side, budget, entry, fees, slippage, cash, gap } = input;
    const distance = clean(Math.abs(entry - stop));
    const risk = clean(distance + slippage);
    const before = clean(budget / distance);
    const shares = Math.max(Math.floor((budget - fees) / risk + EPS), 0);
    const value = clean(shares * entry);
    const loss = shares > 0 ? clean(shares * risk + fees) : 0;
    const res = {
      stop, distance, risk, before, shares, value, loss,
      unused: shares > 0 ? clean(budget - loss) : budget,
      oneShare: clean(risk + fees),
      fitsCash: null, cashShares: null, cashShort: 0, cashLoss: null,
      gap: null,
    };
    if (cash != null) {
      res.cashShares = Math.floor(cash / entry + EPS);
      res.fitsCash = value <= cash + EPS;
      res.cashShort = res.fitsCash ? 0 : clean(value - cash);
      if (!res.fitsCash) res.cashLoss = res.cashShares > 0 ? clean(res.cashShares * risk + fees) : 0;
    }
    if (gap != null) {
      const hit = side === 'long' ? gap <= stop + EPS : gap >= stop - EPS;
      const move = clean(Math.abs(entry - gap));
      const amount = clean(shares * move + (hit && shares > 0 ? fees : 0));
      res.gap = { hit, move, loss: amount, times: shares > 0 && hit ? clean(amount / budget) : null };
    }
    return res;
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const one = sizeFor(input, input.stop1);
    const two = input.stop2 != null ? sizeFor(input, input.stop2) : null;
    if ([one, two].some((r) => r && (!Number.isSafeInteger(r.shares) || (r.cashShares != null && !Number.isSafeInteger(r.cashShares))))) {
      return { error: 'The share count is too large to calculate reliably. Increase the stop distance or reduce the budget or buying power.' };
    }
    const res = { side: input.side, one, two };
    if (two) {
      res.distanceRatio = clean(two.distance / one.distance);
      res.shareRatio = one.shares > 0 ? clean(two.shares / one.shares) : null;
    }
    return res;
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
  function price(v) {
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  const num = (v, d = 2) => (+v.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: d });
  const shareText = (n) => `${n.toLocaleString('en-US')} share${n === 1 ? '' : 's'}`;

  function mount(doc) {
    const box = doc.getElementById('pzBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('pzStatus'), out = f('pzResult'), body = f('pzBody'), note = f('pzNote'), head = f('pzHead');
    function read() {
      return {
        side: f('pzSide').value,
        budget: parseNumber(f('pzBudget').value),
        entry: parseNumber(f('pzEntry').value),
        stop1: parseNumber(f('pzStop1').value),
        stop2: parseOptional(f('pzStop2').value, null),
        fees: parseOptional(f('pzFees').value, 0),
        slippage: parseOptional(f('pzSlip').value, 0),
        cash: parseOptional(f('pzCash').value, null),
        gap: parseOptional(f('pzGap').value, null),
      };
    }
    function sharesSub(r, input) {
      if (r.shares === 0) return `Does not fit: one share would risk ${money(r.oneShare)} with costs, more than the ${money(input.budget)} budget.`;
      let t = `${price(r.distance)} stop distance. Capital required ${money(r.value)}`;
      if (r.fitsCash === false) t += `, ${money(r.cashShort)} more than your cash (${shareText(r.cashShares)} fit)`;
      return t + '.';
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
      const { one, two } = res;
      const costs = input.fees > 0 || input.slippage > 0;
      f('pzS1').textContent = shareText(one.shares);
      f('pzS1Sub').textContent = sharesSub(one, input);
      if (two) {
        f('pzS2').textContent = shareText(two.shares);
        f('pzS2Sub').textContent = sharesSub(two, input);
      } else {
        f('pzS2').textContent = '—';
        f('pzS2Sub').textContent = 'Enter a second stop to compare.';
      }
      f('pzLoss').textContent = money(one.loss);
      f('pzLossSub').textContent = one.shares === 0
        ? 'No position at stop 1.'
        : `At stop 1${costs ? ', with fees and slippage' : ''}; ${one.unused < 0.005 ? 'the whole budget is used.' : `${money(one.unused)} of the budget left unused by rounding down.`}`;
      if (one.gap) {
        const g = one.gap;
        f('pzGapL').textContent = one.shares === 0 ? '—' : money(g.loss);
        f('pzGapSub').textContent = one.shares === 0
          ? 'No position at stop 1.'
          : g.hit
            ? `If the shares open at ${price(input.gap)}, through stop 1: ${num(g.times)}x the loss budget.`
            : `An open loss at ${price(input.gap)}; stop 1 is not triggered yet.`;
      } else {
        f('pzGapL').textContent = '—';
        f('pzGapSub').textContent = 'Enter a gap price to see an opening beyond your stop.';
      }
      const cols = ['', 'Stop 1'];
      if (two) cols.push('Stop 2');
      for (const c of cols) {
        const th = doc.createElement('th');
        th.scope = 'col';
        th.textContent = c;
        head.appendChild(th);
      }
      const both = two ? [one, two] : [one];
      const rows = [
        ['Stop price', (r) => price(r.stop)],
        ['Stop distance per share', (r) => price(r.distance)],
      ];
      if (input.slippage > 0) rows.push(['Risk per share with slippage', (r) => price(r.risk)]);
      rows.push(['Shares before costs (budget ÷ distance)', (r) => num(r.before)]);
      rows.push([costs ? 'Whole shares after costs' : 'Whole shares', (r) => r.shares.toLocaleString('en-US'), true]);
      rows.push(['Capital required at entry', (r) => money(r.value)]);
      if (input.cash != null) rows.push([`Fits ${money(input.cash)} cash?`, (r) => (r.fitsCash ? 'Yes' : `No: ${shareText(r.cashShares)} fit`)]);
      rows.push(['Planned loss at the stop', (r) => (r.shares ? money(r.loss) : '—'), true]);
      rows.push(['Budget left unused', (r) => money(r.unused)]);
      if (input.gap != null) rows.push([`Opens at ${price(input.gap)}`, (r) => (r.shares === 0 ? '—' : r.gap.hit ? `${money(r.gap.loss)} loss` : `${money(r.gap.loss)} open, stop not hit`)]);
      for (const [label, fn, bold] of rows) {
        const tr = doc.createElement('tr');
        if (bold) tr.className = 'lesson-yours';
        const th = doc.createElement('th');
        th.scope = 'row';
        th.textContent = label;
        tr.appendChild(th);
        for (const r of both) {
          const td = doc.createElement('td');
          td.textContent = fn(r);
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      const parts = [];
      if (one.shares > 0) parts.push(`With a ${money(input.budget)} budget and a ${price(one.distance)} stop distance, the plan allows ${shareText(one.shares)} (${money(one.value)} of stock). The budget sets the loss; the purchase value is a separate number.`);
      if (two && one.shares > 0) {
        parts.push(`Stop 2 is ${num(res.distanceRatio)}x as far away, so it allows ${shareText(two.shares)}${res.shareRatio != null && two.shares > 0 ? ` (${num(res.shareRatio)}x as many)` : ''}: the same budget spread over a longer distance buys fewer shares${costs ? ', and costs and rounding down shift the ratio a little' : ''}.`);
      }
      if (one.fitsCash === false) parts.push(`At stop 1 the position needs ${money(one.value)}, more than ${money(input.cash)}; with only ${shareText(one.cashShares)} the planned loss falls to ${money(one.cashLoss)}. Do not widen the budget to make it fit.`);
      if (one.gap && one.gap.hit && one.shares > 0) parts.push(`A stop is not a guaranteed price: opening at ${price(input.gap)} would cost ${money(one.gap.loss)} instead of the planned ${money(one.loss)}.`);
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-pz-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [side, budget, entry, s1, s2, fees, slip, cash, gap] = btn.getAttribute('data-pz-preset').split('|');
        f('pzSide').value = side; f('pzBudget').value = budget; f('pzEntry').value = entry; f('pzStop1').value = s1;
        f('pzStop2').value = s2; f('pzFees').value = fees; f('pzSlip').value = slip; f('pzCash').value = cash; f('pzGap').value = gap;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { validate, sizeFor, analyse, parseNumber, parseOptional, money };
});
