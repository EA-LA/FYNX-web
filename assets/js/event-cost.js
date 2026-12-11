/* FYNX "News-Event Risk Control" release cost box (site-qa run 146).
 * The reader's own hypothetical forex plan, priced in three conditions:
 *   Stop distance D is measured on mid prices (entry to stop, in pips).
 *   A round trip crosses one full spread: half at entry, half at exit.
 *     Normal conditions:      pips lost per lot = D + s0
 *     Holding through it:     D + s0/2 + s1/2 + g   (entered before, stopped during)
 *     Trading the release:    D + s1 + g            (entered and stopped during)
 *   where s0 = normal spread, s1 = spread during the release, g = slippage
 *   past the stop during the release, all in pips.
 *   Loss = lots x pips lost per lot x pip value per 1.00 lot.
 *   Size that fits a loss budget B = floor(B / (pips x pip value) / step) x step.
 *   "Your size" defaults to the normal-conditions size.
 *   Optional no-trade rule: stand aside when s1 is above the widest spread you accept.
 * Nothing here is a quote, a broker's spread or a prediction of a fill. Inputs stay
 * in this browser (localStorage) and are never written to the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxEventCost = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const EPS = 1e-9;
  const STORE = 'fynx-event-cost-v1';
  const STEPS = [0.01, 0.1, 1];
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const ok = (v, lo, hi) => Number.isFinite(v) && v >= lo && v <= hi;

  function validate(i) {
    if (!ok(i.budget, EPS, 1e12)) return 'Enter a loss budget above $0.';
    if (!ok(i.pipValue, EPS, 1e6)) return 'Enter the pip value of 1.00 lot above $0 (about $10 for a pair quoted in US dollars).';
    if (!ok(i.stop, EPS, 1e5)) return 'Enter the stop distance in pips, above 0.';
    if (!ok(i.spread, 0, 1e4)) return 'Enter the normal spread in pips (0 or more).';
    if (!ok(i.eventSpread, 0, 1e4)) return 'Enter the spread you expect during the release in pips (0 or more).';
    if (i.eventSpread < i.spread) return 'The release spread is narrower than the normal spread. Enter a release spread at least as wide as the normal one.';
    if (!ok(i.slippage, 0, 1e5)) return 'Enter the slippage past your stop during the release in pips (0 or more).';
    if (!STEPS.includes(i.step)) return 'Choose a lot size step.';
    if (i.lots != null && !ok(i.lots, EPS, 1e5)) return 'Enter your size in lots above 0, or leave it blank to use the normal-conditions size.';
    if (i.maxSpread != null && !ok(i.maxSpread, 0, 1e4)) return 'Enter the widest spread you accept in pips, or leave it blank.';
    return '';
  }

  // Most lots in whole steps whose loss at `pips` fits the budget.
  function fit(budget, pips, pipValue, step) {
    const n = Math.floor(budget / (pips * pipValue * step) + EPS);
    return clean(n * step);
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const { budget, pipValue, stop, spread, eventSpread, slippage, step } = input;
    const rows = [
      { key: 'normal', label: 'Normal conditions', pips: clean(stop + spread) },
      { key: 'hold', label: 'Holding through the release', pips: clean(stop + spread / 2 + eventSpread / 2 + slippage) },
      { key: 'trade', label: 'Trading the release', pips: clean(stop + eventSpread + slippage) },
    ];
    const normalFit = fit(budget, rows[0].pips, pipValue, step);
    const lots = input.lots != null ? input.lots : normalFit;
    for (const r of rows) {
      r.perLot = clean(r.pips * pipValue);
      r.loss = clean(lots * r.perLot);
      r.over = clean(r.loss - budget);
      r.fit = fit(budget, r.pips, pipValue, step);
      r.extraPips = clean(r.pips - rows[0].pips);
    }
    const res = {
      rows,
      lots: clean(lots),
      lotsFromBudget: input.lots == null,
      normalFit,
      budget,
      noTrade: input.maxSpread == null ? null : eventSpread > input.maxSpread + EPS,
      maxSpread: input.maxSpread,
    };
    // How much smaller the release-time sizes are than the normal size.
    res.holdCut = normalFit > 0 ? clean(1 - rows[1].fit / normalFit) : null;
    res.tradeCut = normalFit > 0 ? clean(1 - rows[2].fit / normalFit) : null;
    return res;
  }

  function parseNumber(text) {
    const m = /^(?:(\$)\s*)?((?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.exec(String(text == null ? '' : text).trim());
    return m ? Number(m[2].replace(/,/g, '')) : NaN;
  }
  const parseOptional = (text) => (String(text == null ? '' : text).trim() === '' ? null : parseNumber(text));

  function money(v) {
    const a = Math.abs(v);
    const s = a.toLocaleString('en-US', { minimumFractionDigits: a >= 100000 ? 0 : 2, maximumFractionDigits: a >= 100000 ? 0 : 2 });
    return (v < -0.004 ? '−$' : '$') + s;
  }
  const num = (v) => (+v.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: 8 });
  const lotText = (v, step) => v.toLocaleString('en-US', { minimumFractionDigits: step === 1 ? 0 : step === 0.1 ? 1 : 2, maximumFractionDigits: 8 }) + ' lots';
  const pct = (v) => `${Math.round(v * 100)}%`;

  const FIELDS = ['ecBudget', 'ecPipValue', 'ecStop', 'ecSpread', 'ecEventSpread', 'ecSlip', 'ecStep', 'ecLots', 'ecMax'];

  function mount(doc) {
    const box = doc.getElementById('ecBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('ecStatus'), out = f('ecResult'), body = f('ecBody'), note = f('ecNote');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) if (typeof saved[id] === 'string' && saved[id].length <= 40) f(id).value = saved[id];
      }
    } catch (e) { /* ignore unreadable saved values */ }

    function read() {
      return {
        budget: parseNumber(f('ecBudget').value),
        pipValue: parseNumber(f('ecPipValue').value),
        stop: parseNumber(f('ecStop').value),
        spread: parseNumber(f('ecSpread').value),
        eventSpread: parseNumber(f('ecEventSpread').value),
        slippage: parseOptional(f('ecSlip').value) ?? 0,
        step: Number(f('ecStep').value),
        lots: parseOptional(f('ecLots').value),
        maxSpread: parseOptional(f('ecMax').value),
      };
    }
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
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
      const [normal, hold, trade] = res.rows;
      const step = input.step;
      f('ecNormal').textContent = lotText(res.normalFit, step);
      f('ecNormalSub').textContent = `${num(normal.pips)} pips × ${money(input.pipValue)} = ${money(normal.perLot)} per lot`;
      f('ecHold').textContent = money(hold.loss);
      f('ecHoldSub').textContent = `At ${lotText(res.lots, step)}${res.lotsFromBudget ? ' (the normal size)' : ''} · ` + (hold.over > 0.004 ? `${money(hold.over)} over budget` : 'within budget');
      f('ecFit').textContent = lotText(hold.fit, step);
      f('ecFitSub').textContent = `Keeps a held-through stop within ${money(res.budget)} · trading the release: ${lotText(trade.fit, step)}`;
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        const cells = [r.label, num(r.pips), money(r.loss), lotText(r.fit, step)];
        cells.forEach((text, i) => {
          const td = doc.createElement(i === 0 ? 'th' : 'td');
          if (i === 0) td.scope = 'row';
          td.textContent = text;
          if (i === 2 && r.over > 0.004) { td.className = 'ec-over'; td.textContent += ' (over)'; }
          tr.appendChild(td);
        });
        body.appendChild(tr);
      }
      const parts = [];
      parts.push(`In normal conditions the stop costs ${num(normal.pips)} pips per lot (${num(input.stop)}-pip stop plus a ${num(input.spread)}-pip spread), so ${money(res.budget)} fits ${lotText(res.normalFit, step)}.`);
      if (hold.extraPips > 0) parts.push(`If that stop is hit during the release, half the wider spread and ${num(input.slippage)} pips of slippage add ${num(hold.extraPips)} pips: ${money(hold.loss)} at ${lotText(res.lots, step)}${hold.over > 0.004 ? `, ${money(hold.over)} more than planned` : ''}.`);
      else parts.push('With no wider spread and no slippage the release costs the same as normal conditions.');
      if (res.normalFit > 0 && res.holdCut > 0) parts.push(`Keeping the same budget through the release means about ${pct(res.holdCut)} less size (${lotText(hold.fit, step)}); entering during the release, about ${pct(res.tradeCut)} less (${lotText(trade.fit, step)}).`);
      if (res.normalFit === 0) parts.push(`The budget is smaller than one ${num(step)}-lot step at this stop, so even the smallest size would go over it.`);
      if (res.noTrade === true) parts.push(`Your rule says stand aside: the ${num(input.eventSpread)}-pip release spread is wider than the ${num(res.maxSpread)} pips you accept. Staying flat risks nothing on this trade.`);
      else if (res.noTrade === false) parts.push(`The ${num(input.eventSpread)}-pip release spread is within your ${num(res.maxSpread)}-pip limit, but the actual spread and fill can still be worse than you entered.`);
      note.textContent = parts.join(' ');
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-ec-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const vals = btn.getAttribute('data-ec-preset').split('|');
        FIELDS.forEach((id, i) => { f(id).value = vals[i] || ''; });
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { STEPS, validate, fit, analyse, parseNumber, parseOptional, money };
});
