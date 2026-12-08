/* FYNX "Portfolio-Level Options Risk" risk table and stress grid (site-qa run 140).
 * The reader's own 2-6 hypothetical positions on ONE underlying. Each leg: quantity q (contracts,
 * + long / − short; a stock leg is shares with multiplier 1 and delta 1), multiplier m and the
 * per-share Greeks of ONE long unit: delta D, gamma G (delta change per $1), vega V ($ per 1 vol
 * point), theta T ($ per calendar day). Position Greeks = q x m x Greek, then summed:
 *   net delta (share-equivalent), net gamma (share-equivalent delta change per $1),
 *   net vega ($ per vol point), net theta ($ per day).
 * Stress estimate (second-order Taylor, Greeks held fixed):
 *   P&L = net delta x dS + 1/2 x net gamma x dS^2 + net vega x dVol + net theta x days.
 * Delta hedge: add -net delta shares (rounded to whole shares) and re-run the grid.
 * Gamma vs theta: |dS| = sqrt(2 x |theta| / |gamma|) is the one-day move at which the gamma term
 * equals one day of theta (when they have opposite signs).
 * The Greeks are what the reader enters, not live data; the estimate weakens for large moves
 * because real Greeks change as price, volatility and time change. Kept in this browser only.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxOptionsRisk = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-options-portfolio-risk-v1';
  const MIN = 2;
  const MAX = 6;
  const KEYS = ['name', 'qty', 'mult', 'delta', 'gamma', 'vega', 'theta'];
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  // Decimal; accepts 1,234.5, $ and % signs, a leading + and the minus sign −.
  function parseNumber(text, signed) {
    const s = String(text == null ? '' : text).trim().replace(/[$%\s]/g, '').replace(/[−–]/g, '-');
    if (!s) return NaN;
    const re = signed ? /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^[+-]?\.\d+$/ : /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^\.\d+$/;
    if (!re.test(s)) return NaN;
    return Number(s.replace(/,/g, ''));
  }

  const blank = (r) => KEYS.every((k) => String(r[k] == null ? '' : r[k]).trim() === '');

  // Raw text rows -> { legs: [{name, qty, mult, delta, gamma, vega, theta}], error }
  function readRows(rows) {
    const legs = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (blank(r)) continue;
      const label = String(r.name || '').trim() || `Position ${i + 1}`;
      const qty = parseNumber(r.qty, true);
      const mult = parseNumber(r.mult, false);
      const delta = parseNumber(r.delta, true);
      const gamma = String(r.gamma == null ? '' : r.gamma).trim() === '' ? 0 : parseNumber(r.gamma, false);
      const vega = String(r.vega == null ? '' : r.vega).trim() === '' ? 0 : parseNumber(r.vega, false);
      const theta = String(r.theta == null ? '' : r.theta).trim() === '' ? 0 : parseNumber(r.theta, true);
      if (!Number.isFinite(qty) || qty === 0 || Math.abs(qty) > 1e6) return { legs, error: `${label}: enter a quantity other than 0 (for example 2 for long, −2 for short).` };
      if (!(mult > 0) || mult > 1e6) return { legs, error: `${label}: enter a multiplier above 0 (100 for a standard equity option, 1 for shares).` };
      if (!Number.isFinite(delta) || delta < -1 || delta > 1) return { legs, error: `${label}: enter the delta of one long unit, between −1 and 1 (1 for shares).` };
      if (!Number.isFinite(gamma) || gamma > 10) return { legs, error: `${label}: enter the gamma of one long option, 0 or more (the quantity sign makes a short negative).` };
      if (!Number.isFinite(vega) || vega > 1e4) return { legs, error: `${label}: enter the vega of one long option in $ per vol point, 0 or more.` };
      if (!Number.isFinite(theta) || Math.abs(theta) > 1e4) return { legs, error: `${label}: enter theta in $ per day for one long unit, for example −0.05.` };
      legs.push({ name: label.slice(0, 30), qty, mult, delta, gamma, vega, theta });
    }
    if (legs.length < MIN) return { legs, error: 'Enter at least two positions to see how they offset.' };
    if (legs.length > MAX) return { legs, error: `Use at most ${MAX} positions.` };
    return { legs, error: '' };
  }

  function legGreeks(l) {
    const k = l.qty * l.mult;
    return { delta: clean(k * l.delta), gamma: clean(k * l.gamma), vega: clean(k * l.vega), theta: clean(k * l.theta) };
  }

  function totals(legs) {
    const per = legs.map(legGreeks);
    const sum = (key) => clean(per.reduce((a, g) => a + g[key], 0));
    return { per, delta: sum('delta'), gamma: sum('gamma'), vega: sum('vega'), theta: sum('theta'), grossDelta: clean(per.reduce((a, g) => a + Math.abs(g.delta), 0)) };
  }

  function estimate(t, dS, dVol, days) {
    return clean(t.delta * dS + 0.5 * t.gamma * dS * dS + t.vega * dVol + t.theta * days);
  }

  // Moves in % of price: -L, -L/2, -L/5, 0, +L/5, +L/2, +L (deduplicated, sorted).
  function moveSteps(largest) {
    const set = new Set([-1, -0.5, -0.2, 0, 0.2, 0.5, 1].map((f) => clean(f * largest)));
    return [...set].sort((a, b) => a - b);
  }

  // opts: {spot, largest (%), volShock (points), days, hedge (bool)}
  function analyse(legs, opts) {
    const spot = opts.spot;
    const t = totals(legs);
    const hedgeShares = Math.round(-t.delta) || 0;
    const used = opts.hedge ? { ...t, delta: clean(t.delta + hedgeShares) } : t;
    const vols = opts.volShock > 0 ? [-opts.volShock, 0, opts.volShock] : [0];
    const rows = moveSteps(opts.largest).map((pct) => {
      const dS = clean(spot * pct / 100);
      return { pct, price: clean(spot + dS), pnl: vols.map((v) => estimate(used, dS, v, opts.days)) };
    });
    let worst = null, best = null;
    rows.forEach((r) => r.pnl.forEach((p, j) => {
      if (!worst || p < worst.pnl) worst = { pnl: p, pct: r.pct, vol: vols[j] };
      if (!best || p > best.pnl) best = { pnl: p, pct: r.pct, vol: vols[j] };
    }));
    let coverMove = null;
    if (t.gamma !== 0 && t.theta !== 0 && Math.sign(t.gamma) !== Math.sign(t.theta)) {
      const d = Math.sqrt(2 * Math.abs(t.theta) / Math.abs(t.gamma));
      coverMove = { dollars: clean(d), pct: clean(d / spot * 100) };
    }
    const nearNeutral = Math.abs(t.delta) <= Math.max(1, 0.1 * t.grossDelta);
    return { totals: t, dollarDelta: clean(t.delta * spot), hedgeShares, hedged: !!opts.hedge, vols, rows, worst, best, coverMove, nearNeutral };
  }

  const num = (v, dp) => Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const signed = (v, dp) => (v >= 0.5 * Math.pow(10, -dp) ? '+' : v <= -0.5 * Math.pow(10, -dp) ? '−' : '') + num(v, dp);
  const money = (v, dp = 0) => (v >= 0.5 * Math.pow(10, -dp) ? '+' : v <= -0.5 * Math.pow(10, -dp) ? '−' : '') + '$' + num(v, dp);
  const pct = (v) => signed(v, Math.abs(v) < 1 && v !== 0 ? 1 : (Number.isInteger(v) ? 0 : 1)) + '%';

  function explain(r, opts) {
    const t = r.totals;
    const out = [];
    if (r.nearNeutral && !r.hedged) out.push(`Net delta is close to zero (${signed(t.delta, 1)} share-equivalents against ${num(t.grossDelta, 1)} gross), so a small move barely changes the value, but the other Greeks are not offset.`);
    else if (!r.hedged) out.push(`Net delta ${signed(t.delta, 1)} acts like ${t.delta > 0 ? 'owning' : 'being short'} about ${num(Math.abs(t.delta), 0)} shares: roughly ${money(t.delta, 0)} per $1 move. ${r.hedgeShares ? `${r.hedgeShares > 0 ? 'Buying' : 'Selling'} ${num(Math.abs(r.hedgeShares), 0)} shares would flatten it for small moves only.` : ''}`.trim());
    if (t.gamma < 0) out.push(`Net gamma is negative (${signed(t.gamma, 2)}): large moves hurt in either direction, and delta grows against you as the price runs.`);
    else if (t.gamma > 0) out.push(`Net gamma is positive (${signed(t.gamma, 2)}): large moves help in either direction.`);
    if (r.coverMove) {
      const p = `±$${num(r.coverMove.dollars, 2)} (about ±${num(r.coverMove.pct, 1)}%)`;
      out.push(t.gamma > 0 ? `Time decay costs ${money(t.theta, 0)} a day; the price has to move about ${p} in a day for gamma to pay for it.` : `Time decay earns ${money(t.theta, 0)} a day, but a one-day move beyond about ${p} costs more than that.`);
    }
    if (t.vega !== 0) out.push(`Net vega ${money(t.vega, 0)} per vol point: a ${num(opts.volShock || 1, 0)}-point ${t.vega < 0 ? 'rise' : 'fall'} in implied volatility alone costs ${money(-Math.abs(t.vega) * (opts.volShock || 1), 0)}.`);
    if (r.worst && r.worst.pnl < 0) out.push(`Worst cell in the grid: ${money(r.worst.pnl, 0)} at ${pct(r.worst.pct)} with volatility ${r.worst.vol > 0 ? 'up' : r.worst.vol < 0 ? 'down' : 'unchanged'}${r.worst.vol ? ` ${num(Math.abs(r.worst.vol), 0)} points` : ''}${r.nearNeutral || r.hedged ? ', even though net delta is about zero' : ''}.`);
    if (opts.largest >= 10) out.push('Treat the largest moves as rough: real Greeks change as price, volatility and time move, so the estimate drifts from a full repricing.');
    return out;
  }

  const PRESETS = {
    lesson: { name: 'Lesson example', spot: '100', largest: '10', vol: '5', days: '1', rows: [['Long calls', '2', '100', '0.40', '0.04', '0.12', '-0.05'], ['Short shares', '-80', '1', '1', '', '', '']] },
    straddle: { name: 'Short straddle', spot: '100', largest: '10', vol: '5', days: '1', rows: [['Short calls', '-5', '100', '0.50', '0.04', '0.20', '-0.06'], ['Short puts', '-5', '100', '-0.50', '0.04', '0.20', '-0.05']] },
    calendar: { name: 'Calendar spread', spot: '100', largest: '10', vol: '5', days: '1', rows: [['Short near calls', '-4', '100', '0.50', '0.08', '0.08', '-0.12'], ['Long later calls', '4', '100', '0.52', '0.03', '0.22', '-0.04']] },
  };

  function loadState(storage) {
    try {
      const raw = storage && storage.getItem(STORE);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.rows) || s.rows.length < MIN || s.rows.length > MAX) return null;
      const rows = s.rows.map((r) => (Array.isArray(r) && r.length === KEYS.length ? r.map((v) => String(v == null ? '' : v).slice(0, 30)) : null));
      if (rows.some((r) => !r)) return null;
      const str = (v) => String(v == null ? '' : v).slice(0, 12);
      return { rows, spot: str(s.spot), largest: str(s.largest), vol: str(s.vol), days: str(s.days), hedge: s.hedge === true };
    } catch (e) { return null; }
  }

  function saveState(storage, state) {
    try { if (!storage) return false; storage.setItem(STORE, JSON.stringify(state)); return true; } catch (e) { return false; }
  }

  function readOptions(raw) {
    const spot = parseNumber(raw.spot, false);
    const largest = parseNumber(raw.largest, false);
    const vol = String(raw.vol).trim() === '' ? 0 : parseNumber(raw.vol, false);
    const days = String(raw.days).trim() === '' ? 0 : parseNumber(raw.days, false);
    if (!(spot > 0) || spot > 1e7) return { error: 'Enter the underlying price above $0.' };
    if (!(largest > 0) || largest > 50) return { error: 'Enter the largest move as a % above 0 and at most 50.' };
    if (!Number.isFinite(vol) || vol > 50) return { error: 'Enter a volatility shock from 0 to 50 points.' };
    if (!Number.isInteger(days) || days > 30) return { error: 'Enter whole days passed, from 0 to 30.' };
    return { error: '', spot, largest, volShock: vol, days, hedge: !!raw.hedge };
  }

  function mount(doc, storage) {
    const box = doc.getElementById('porBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const list = f('porLegs'), status = f('porStatus'), out = f('porResult');
    let uid = 0;
    const LABELS = { name: 'Name', qty: 'Quantity (+ long, − short)', mult: 'Multiplier', delta: 'Delta (one long unit)', gamma: 'Gamma', vega: 'Vega ($ per vol pt)', theta: 'Theta ($ per day)' };
    const MODES = { name: '', qty: 'text', mult: 'decimal', delta: 'text', gamma: 'decimal', vega: 'decimal', theta: 'text' };

    function rowValues() {
      return [...list.querySelectorAll('fieldset.por-leg')].map((fs) => {
        const r = {};
        KEYS.forEach((k) => { r[k] = fs.querySelector(`[data-por="${k}"]`).value; });
        return r;
      });
    }

    function addRow(vals) {
      uid += 1;
      const fs = doc.createElement('fieldset');
      fs.className = 'por-leg';
      fs.appendChild(doc.createElement('legend'));
      const grid = doc.createElement('div');
      grid.className = 'lesson-tool-fields';
      fs.appendChild(grid);
      KEYS.forEach((k, j) => {
        const id = `por${k}${uid}`;
        const lab = doc.createElement('label');
        lab.htmlFor = id;
        lab.textContent = LABELS[k];
        if (k === 'name') lab.className = 'por-wide';
        const input = doc.createElement('input');
        input.id = id; input.type = 'text'; input.autocomplete = 'off';
        input.value = vals ? vals[j] : '';
        input.setAttribute('data-por', k);
        if (MODES[k]) input.setAttribute('inputmode', MODES[k]);
        if (k === 'name') { input.maxLength = 30; input.placeholder = 'e.g. Long calls'; }
        lab.appendChild(input);
        grid.appendChild(lab);
      });
      const rm = doc.createElement('button');
      rm.type = 'button'; rm.className = 'por-remove'; rm.textContent = 'Remove';
      rm.addEventListener('click', () => { fs.remove(); relabel(); render(); });
      fs.appendChild(rm);
      list.appendChild(fs);
    }

    function relabel() {
      const sets = [...list.querySelectorAll('fieldset.por-leg')];
      sets.forEach((fs, i) => {
        fs.querySelector('legend').textContent = `Position ${i + 1}`;
        const rm = fs.querySelector('.por-remove');
        rm.disabled = sets.length <= MIN;
        rm.setAttribute('aria-label', `Remove position ${i + 1}`);
      });
      f('porAddRow').disabled = sets.length >= MAX;
    }

    function setRows(rows) { list.textContent = ''; rows.forEach((r) => addRow(r)); relabel(); }

    const cell = (tr, tag, text, scope) => { const c = doc.createElement(tag); if (scope) c.scope = scope; c.textContent = text; tr.appendChild(c); return c; };
    const rawOpts = () => ({ spot: f('porSpot').value, largest: f('porMove').value, vol: f('porVol').value, days: f('porDays').value, hedge: f('porHedge').checked });

    function persist() {
      const o = rawOpts();
      const ok = saveState(storage, { rows: rowValues().map((r) => KEYS.map((k) => r[k])), spot: o.spot, largest: o.largest, vol: o.vol, days: o.days, hedge: o.hedge });
      f('porSaveMsg').textContent = ok ? 'Your positions are kept in this browser only, so they are here next time.' : 'This browser is not saving data (private mode or storage blocked); your positions last for this visit only.';
    }

    function render() {
      const { legs, error } = readRows(rowValues());
      const opts = readOptions(rawOpts());
      const err = error || opts.error;
      persist();
      if (err) { status.textContent = err; status.hidden = false; out.hidden = true; return; }
      status.hidden = true; out.hidden = false;
      const r = analyse(legs, opts);
      const t = r.totals;
      f('porDelta').textContent = signed(t.delta, 1);
      f('porDeltaSub').textContent = `Share-equivalents; ${money(t.delta, 0)} per $1 move, ${money(r.dollarDelta, 0)} of stock exposure at $${num(opts.spot, 2)}.`;
      f('porGamma').textContent = signed(t.gamma, 2);
      f('porGammaSub').textContent = `Change in net delta per $1 move; a 1% move (${'$' + num(opts.spot / 100, 2)}) shifts delta by ${signed(t.gamma * opts.spot / 100, 1)}.`;
      f('porVega').textContent = money(t.vega, 0);
      f('porVegaSub').textContent = 'Per 1 point change in implied volatility.';
      f('porTheta').textContent = money(t.theta, 0);
      f('porThetaSub').textContent = 'Per day passing, everything else unchanged.';
      const tb = f('porRows');
      tb.textContent = '';
      legs.forEach((l, i) => {
        const g = t.per[i];
        const tr = doc.createElement('tr');
        const th = cell(tr, 'th', l.name, 'row');
        const sub = doc.createElement('span'); sub.className = 'por-sub'; sub.textContent = `${signed(l.qty, Number.isInteger(l.qty) ? 0 : 2)} × ${num(l.mult, Number.isInteger(l.mult) ? 0 : 2)}`; th.appendChild(sub);
        cell(tr, 'td', signed(g.delta, 1));
        cell(tr, 'td', signed(g.gamma, 2));
        cell(tr, 'td', money(g.vega, 0));
        cell(tr, 'td', money(g.theta, 0));
        tb.appendChild(tr);
      });
      const tot = doc.createElement('tr');
      tot.className = 'lesson-yours';
      cell(tot, 'th', 'Net', 'row');
      cell(tot, 'td', signed(t.delta, 1)); cell(tot, 'td', signed(t.gamma, 2)); cell(tot, 'td', money(t.vega, 0)); cell(tot, 'td', money(t.theta, 0));
      tb.appendChild(tot);

      const head = f('porGridHead');
      head.textContent = '';
      const hr = doc.createElement('tr');
      cell(hr, 'th', 'Move', 'col');
      r.vols.forEach((v) => cell(hr, 'th', v === 0 ? (r.vols.length > 1 ? 'Vol unchanged' : 'P&L') : `Vol ${v > 0 ? '+' : '−'}${num(Math.abs(v), Number.isInteger(v) ? 0 : 1)} pts`, 'col'));
      head.appendChild(hr);
      const gb = f('porGrid');
      gb.textContent = '';
      r.rows.forEach((row) => {
        const tr = doc.createElement('tr');
        if (row.pct === 0) tr.className = 'lesson-yours';
        const th = cell(tr, 'th', pct(row.pct), 'row');
        const sub = doc.createElement('span'); sub.className = 'por-sub'; sub.textContent = '$' + num(row.price, row.price >= 1000 ? 0 : row.price >= 100 ? 1 : 2); th.appendChild(sub);
        row.pnl.forEach((p) => { const td = cell(tr, 'td', money(p, 0)); if (r.worst && p === r.worst.pnl && p < 0) td.className = 'por-worst'; });
        gb.appendChild(tr);
      });
      f('porGridCap').textContent = `Estimated P&L after ${opts.days} day${opts.days === 1 ? '' : 's'}${r.hedged ? `, with ${r.hedgeShares === 0 ? 'no hedge needed (delta already under half a share)' : `${num(Math.abs(r.hedgeShares), 0)} shares ${r.hedgeShares > 0 ? 'bought' : 'sold'} as a delta hedge`}` : ''}. Underlined = worst cell.`;
      f('porHedgeNote').textContent = r.hedgeShares === 0 ? 'Delta is already within half a share of zero.' : `Hedge = ${r.hedgeShares > 0 ? 'buy' : 'sell'} ${num(Math.abs(r.hedgeShares), 0)} shares, which only offsets delta.`;
      f('porNote').textContent = explain(r, opts).join(' ');
    }

    function applyPreset(key) {
      const p = PRESETS[key];
      if (!p) return;
      setRows(p.rows);
      f('porSpot').value = p.spot; f('porMove').value = p.largest; f('porVol').value = p.vol; f('porDays').value = p.days; f('porHedge').checked = false;
      render();
    }

    box.addEventListener('input', render);
    box.addEventListener('change', (e) => { if (e.target && e.target.id === 'porHedge') render(); });
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    f('porAddRow').addEventListener('click', () => {
      if (list.querySelectorAll('fieldset.por-leg').length >= MAX) return;
      addRow(null); relabel(); render();
      const last = list.querySelector('fieldset.por-leg:last-of-type input');
      if (last) last.focus();
    });
    box.querySelectorAll('[data-por-preset]').forEach((btn) => btn.addEventListener('click', () => applyPreset(btn.getAttribute('data-por-preset'))));

    const saved = loadState(storage);
    if (saved) {
      setRows(saved.rows);
      f('porSpot').value = saved.spot; f('porMove').value = saved.largest; f('porVol').value = saved.vol; f('porDays').value = saved.days; f('porHedge').checked = saved.hedge;
      render();
    } else applyPreset('lesson');
  }

  if (typeof document !== 'undefined') {
    const go = () => { let s = null; try { s = window.localStorage; } catch (e) { s = null; } mount(document, s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  }

  return { parseNumber, readRows, readOptions, legGreeks, totals, estimate, moveSteps, analyse, explain, loadState, saveState, PRESETS, STORE, MIN, MAX };
});
