/* FYNX ETF cost of owning (site-qa run 132).
 * Amount A, per-share NAV estimate N, price paid (ask) P, optional bid B,
 * optional commission c per trade, expense ratio e (% a year), years held t
 * and an optional hypothetical yearly return r of the holdings before costs.
 *   Whole shares            n = floor((A - c) / P)
 *   Premium (+) / discount  (P - N) / N; paid in $: n x (P - N)
 *   Spread                  s = P - B (0 when no bid); h = (s / 2) / N, the
 *                           half-spread as a share of NAV, assumed to stay the
 *                           same share of the price when you sell
 *   NAV after t years       N x ((1 + r)(1 - e))^t  (the fee is taken from the
 *                           fund's assets over time; without it N x (1 + r)^t)
 *   Expense ratio cost      n x N x (1 + r)^t x (1 - (1 - e)^t)
 *   Spread when you sell    n x NAV_t x h, at NAV minus half the spread
 *   Commissions             2c (buy and sell)
 *   Total cost              premium + commissions + expense ratio + exit spread
 *                           = what the same money would be worth owning the
 *                           same shares at NAV with no fee, spread or commission
 *                           (the premium and commissions kept as cash), minus
 *                           what you end with. The premium is assumed to be
 *                           gone when you sell.
 * Simplifications: no taxes, distributions are assumed reinvested inside r,
 * tracking difference other than the fee is ignored, no fractional shares.
 * All numbers are the reader's own hypothetical inputs; nothing is a quote.
 * Pure functions are exported for tests; the widget is wired on the
 * "ETF Basics for New Traders" funds lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxEtfCost = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const EPS = 1e-9;
  const HOLDS = [1 / 12, 1, 3, 5, 10, 20];

  function validate(input) {
    const { amount, nav, ask, bid, commission, expensePct, years, returnPct } = input;
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1e12) return 'Enter the amount to invest in $ above 0.';
    if (!Number.isFinite(nav) || nav <= 0 || nav > 1e7) return 'Enter the NAV per share above 0.';
    if (!Number.isFinite(ask) || ask <= 0 || ask > 1e7) return 'Enter the price you pay per share above 0.';
    if (Math.abs(ask - nav) / nav > 0.5) return 'The price you pay is more than 50% away from the NAV. Check both numbers.';
    if (bid != null) {
      if (!Number.isFinite(bid) || bid <= 0) return 'Enter the bid price above 0, or leave it blank.';
      if (!(bid < ask)) return 'The bid must be below the price you pay (the ask).';
      if ((ask - bid) / nav > 0.2) return 'The spread is more than 20% of the NAV. Check the bid and ask.';
    }
    if (!Number.isFinite(commission) || commission < 0 || commission > 1e6) return 'Enter a commission per trade of $0 or more, or leave it blank.';
    if (!Number.isFinite(expensePct) || expensePct < 0 || expensePct >= 10) return 'Enter an expense ratio from 0% to just under 10% a year.';
    if (!Number.isFinite(years) || years < 0.01 || years > 50) return 'Enter how many years you hold it, from 0.01 to 50.';
    if (!Number.isFinite(returnPct) || returnPct <= -50 || returnPct > 50) return 'Enter a yearly return from above −50% to 50%, or leave it blank.';
    if (Math.floor((amount - commission) / ask + EPS) < 1) return 'The amount does not buy one share after the commission.';
    return '';
  }

  function hold(base, t) {
    const { shares, nav, e, g, h } = base;
    const grossNav = nav * Math.pow(g, t);
    const netNav = grossNav * Math.pow(1 - e, t);
    const expense = clean(shares * (grossNav - netNav));
    const exitSpread = clean(shares * netNav * h);
    const total = clean(base.premium + base.commissions + expense + exitSpread);
    return {
      years: t,
      netNav: clean(netNav),
      expense,
      exitSpread,
      total,
      totalPct: clean((total / base.amount) * 100),
      endValue: clean(shares * netNav * (1 - h) - base.commission + base.leftover),
    };
  }

  // Years until the expense ratio has cost as much as the one-off trading costs.
  function crossover(base) {
    const oneOff = (t) => base.premium + base.commissions + hold(base, t).exitSpread;
    const diff = (t) => hold(base, t).expense - oneOff(t);
    if (base.e === 0 || oneOff(0) <= 0) return null;
    let lo = 0, hi = 100;
    // With negative returns, the dollar cost difference can peak and then
    // shrink toward zero. Search up to that peak to find the first crossing.
    if (base.g < 1) {
      const logGrowth = Math.log(base.g);
      const logFee = Math.log1p(-base.e);
      const peak = Math.log(logGrowth / ((1 + base.h) * (logGrowth + logFee))) / logFee;
      hi = Math.min(hi, peak);
    }
    if (diff(hi) < 0) return null;
    for (let i = 0; i < 80; i++) {
      const mid = (lo + hi) / 2;
      if (diff(mid) < 0) lo = mid; else hi = mid;
    }
    return clean(hi);
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const { amount, nav, ask, commission, expensePct, years, returnPct } = input;
    const bid = input.bid != null ? input.bid : null;
    const shares = Math.floor((amount - commission) / ask + EPS);
    const spent = clean(shares * ask + commission);
    const spread = bid != null ? clean(ask - bid) : 0;
    const base = {
      amount, nav, shares, commission,
      e: expensePct / 100,
      g: 1 + returnPct / 100,
      h: bid != null ? (ask - bid) / 2 / nav : 0,
      premium: clean(shares * (ask - nav)),
      commissions: clean(2 * commission),
      leftover: clean(amount - spent),
    };
    const yours = hold(base, years);
    const rows = HOLDS.filter((t) => Math.abs(t - years) > 1e-6).map((t) => hold(base, t));
    rows.push({ ...yours, yours: true });
    rows.sort((a, b) => a.years - b.years);
    return {
      shares,
      spent,
      leftover: base.leftover,
      premiumPct: clean(((ask - nav) / nav) * 100),
      premium: base.premium,
      spread,
      spreadPct: bid != null ? clean((spread / ((ask + bid) / 2)) * 100) : null,
      roundTripNow: bid != null ? clean(shares * spread + base.commissions) : null,
      commissions: base.commissions,
      yearlyFee: clean(shares * nav * base.e),
      yours,
      rows,
      crossover: crossover(base),
    };
  }

  function parseNumber(text, allowNegative) {
    // Validate grouping and affixes before stripping formatting: "1,5" is not 15.
    let raw = String(text == null ? '' : text).trim().replace(/^−/, '-');
    let sign = 1;
    if (allowNegative && raw.startsWith('-')) { sign = -1; raw = raw.slice(1).trim(); }
    let value = raw.startsWith('$') ? raw.slice(1).trim() : raw;
    if (value.endsWith('%')) value = value.slice(0, -1).trim();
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
    return (v < -0.004 ? '−$' : '$') + s;
  }
  const pct = (v, d = 2) => (v < 0 ? '−' : '') + Math.abs(+v.toFixed(8)).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) + '%';
  function holdLabel(t) {
    if (Math.abs(t - 1 / 12) < 1e-9) return '1 month';
    if (t < 1) {
      const m = t * 12;
      return Math.abs(m - Math.round(m)) < 1e-6 ? `${Math.round(m)} months` : `${(+t.toFixed(2)).toLocaleString('en-US')} years`;
    }
    const y = +t.toFixed(2);
    return `${y.toLocaleString('en-US')} year${y === 1 ? '' : 's'}`;
  }
  function yearsText(t) {
    if (t < 1) return `${Math.max(1, Math.round(t * 12))} month${Math.round(t * 12) === 1 ? '' : 's'}`;
    return `${(+t.toFixed(1)).toLocaleString('en-US')} years`;
  }

  function mount(doc) {
    const box = doc.getElementById('etfBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('etfStatus'), out = f('etfResult'), body = f('etfBody'), note = f('etfNote');
    function read() {
      return {
        amount: parseNumber(f('etfAmount').value),
        nav: parseNumber(f('etfNav').value),
        ask: parseNumber(f('etfAsk').value),
        bid: parseOptional(f('etfBid').value, null),
        commission: parseOptional(f('etfComm').value, 0),
        expensePct: parseOptional(f('etfEr').value, 0),
        years: parseNumber(f('etfYears').value),
        returnPct: parseOptional(f('etfRet').value, 0, true),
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
      const y = res.yours;
      const kind = res.premiumPct > 0.0000001 ? 'premium' : res.premiumPct < -0.0000001 ? 'discount' : 'at NAV';
      f('etfPrem').textContent = kind === 'at NAV' ? 'At NAV' : `${pct(Math.abs(res.premiumPct), 2)} ${kind}`;
      f('etfPremSub').textContent = kind === 'at NAV'
        ? `${res.shares.toLocaleString('en-US')} shares, no premium paid.`
        : `${res.shares.toLocaleString('en-US')} shares: ${money(Math.abs(res.premium))} ${kind === 'premium' ? 'paid above' : 'below'} their NAV value.`;
      if (res.spreadPct != null) {
        f('etfSpread').textContent = pct(res.spreadPct, 2);
        f('etfSpreadSub').textContent = `Buy and sell straight back: ${money(res.roundTripNow)} with commissions.`;
      } else {
        f('etfSpread').textContent = '—';
        f('etfSpreadSub').textContent = 'Add the bid price to include the spread.';
      }
      f('etfTotal').textContent = money(y.total);
      f('etfTotalSub').textContent = `${pct(y.totalPct, 2)} of ${money(input.amount)} over ${holdLabel(input.years)}.`;
      f('etfFee').textContent = money(y.expense);
      f('etfFeeSub').textContent = input.expensePct > 0
        ? `About ${money(res.yearlyFee)} in the first year at ${pct(input.expensePct, 2)} a year; taken from the fund, not billed.`
        : 'No expense ratio entered.';
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'lesson-yours';
        const th = doc.createElement('th');
        th.scope = 'row';
        th.textContent = holdLabel(r.years) + (r.yours ? ' (yours)' : '');
        tr.appendChild(th);
        const oneOff = res.premium + res.commissions + r.exitSpread;
        for (const v of [money(oneOff), money(r.expense), money(r.total), pct(r.totalPct, 2)]) {
          const td = doc.createElement('td');
          td.textContent = v;
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      const parts = [];
      parts.push(`${money(input.amount)} buys ${res.shares.toLocaleString('en-US')} whole shares for ${money(res.spent)}${res.leftover >= 0.005 ? `, leaving ${money(res.leftover)} as cash` : ''}.`);
      if (kind === 'premium') parts.push(`Paying ${pct(res.premiumPct, 2)} over NAV costs ${money(res.premium)} up front; it is lost if the premium has gone when you sell.`);
      if (kind === 'discount') parts.push(`Buying ${pct(-res.premiumPct, 2)} below NAV counts as a ${money(-res.premium)} gain here, but only if the discount has closed when you sell.`);
      if (res.crossover != null) {
        parts.push(`Trading costs are paid once; the expense ratio keeps going. At about ${yearsText(res.crossover)} the expense ratio first catches up with the premium, spread and commissions together. With falling prices, this comparison can reverse later.`);
      } else if (input.expensePct > 0 && res.premium + res.commissions <= 0 && res.spreadPct == null) {
        parts.push('Over a long hold the expense ratio becomes the main cost.');
      }
      if (input.returnPct !== 0) parts.push(`With a hypothetical ${pct(input.returnPct, 1)} a year, the fee is a share of a ${input.returnPct > 0 ? 'growing' : 'shrinking'} balance, so its dollar cost ${input.returnPct > 0 ? 'rises' : 'falls'} over time.`);
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-etf-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [amount, nav, ask, bid, comm, er, years, ret] = btn.getAttribute('data-etf-preset').split('|');
        f('etfAmount').value = amount; f('etfNav').value = nav; f('etfAsk').value = ask; f('etfBid').value = bid;
        f('etfComm').value = comm; f('etfEr').value = er; f('etfYears').value = years; f('etfRet').value = ret;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { validate, analyse, hold, parseNumber, parseOptional, money, holdLabel, HOLDS };
});
