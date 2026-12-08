/* FYNX crypto stress test: asset move, collateral move, extra gap (site-qa run 130).
 * A leveraged crypto position of size E ($ at entry), long or short, backed by
 * collateral worth C ($ now), maintenance margin m (fraction of the position's
 * value). The stress: the price moves a against you (fraction of entry) while
 * the collateral loses c (fraction of its value); then, while you cannot trade,
 * the price moves a further g against you.
 *   Price loss at an adverse move x          = E x
 *   Collateral at x (falls at the same pace)  = C (1 - b x), b = c / a, floored at 0
 *   Equity                                    = collateral - E x
 *   Maintenance needed: long m E (1 - x), short m E (1 + x)
 *   Move that reaches maintenance (equity = needed, collateral above 0):
 *     long  x = (C - m E) / (C b + E - m E)
 *     short x = (C - m E) / (C b + E + m E)
 *   A long cannot move more than 100% against you (price 0).
 * Simplifications: no fees, funding, slippage, liquidation penalties, haircuts,
 * tiered margin or other positions sharing the collateral. All inputs are the
 * reader's own hypothetical numbers; nothing is a quote.
 * Pure functions are exported for tests; the widget is wired on the
 * "Risk During High-Volatility Regimes" crypto lesson.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxCryptoStress = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;

  // Percent inputs (move, collateralDrop, gap, maintenance) are given in percent.
  function validate(input) {
    const { side, size, collateral, move, collateralDrop, gap, maintenance } = input;
    if (side !== 'long' && side !== 'short') return 'Choose long or short.';
    if (!Number.isFinite(size) || size <= 0 || size > 1e12) return 'Enter the position size in $ above 0.';
    if (!Number.isFinite(collateral) || collateral <= 0 || collateral > 1e12) return 'Enter the collateral value in $ above 0.';
    const maxMove = side === 'long' ? 100 : 1000;
    if (!Number.isFinite(move) || move <= 0 || move > maxMove) {
      return side === 'long'
        ? 'Enter a price fall from above 0 up to 100% (a long cannot lose more than the price going to 0).'
        : 'Enter a price rise from above 0 up to 1,000%.';
    }
    if (!Number.isFinite(collateralDrop) || collateralDrop < 0 || collateralDrop > 100) return 'Enter how much the collateral falls, from 0% (a stablecoin that holds its value) to 100%.';
    if (!Number.isFinite(gap) || gap < 0) return 'Enter an extra move of 0% or more, or leave it blank.';
    if (move + gap > maxMove) {
      return side === 'long'
        ? `The move plus the extra move is more than 100%; a long can lose at most 100% of the price. Enter an extra move up to ${+(100 - move).toFixed(4)}%.`
        : 'The move plus the extra move is more than 1,000%. Enter a smaller extra move.';
    }
    if (!Number.isFinite(maintenance) || maintenance < 0 || maintenance >= 50) return 'Enter a maintenance margin from 0% to under 50% of the position.';
    return '';
  }

  // State of the account after an adverse move of x (fraction), collateral falling b per 1 of move.
  function at(input, x, b) {
    const E = input.size, C = input.collateral, m = input.maintenance / 100;
    const long = input.side === 'long';
    const collateral = clean(Math.max(C * (1 - b * x), 0));
    const priceLoss = clean(E * x);
    const equity = clean(collateral - priceLoss);
    const needed = clean(m * E * (long ? 1 - x : 1 + x));
    return { move: clean(x * 100), collateral, priceLoss, equity, needed, below: equity < needed - 1e-9, negative: equity < -1e-9 };
  }

  // Adverse move (in %) at which equity first equals maintenance; null if not reached.
  function reachMove(input, b) {
    const E = input.size, C = input.collateral, m = input.maintenance / 100;
    const long = input.side === 'long';
    if (C <= m * E) return 0;
    const x = (C - m * E) / (C * b + E + (long ? -m * E : m * E));
    if (!(x > 0)) return null;
    if (long && x >= 1) return null; // collateral still covers a fall to 0
    return clean(x * 100);
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const a = input.move / 100, g = input.gap / 100;
    const b = (input.collateralDrop / 100) / a; // collateral fall per 1 of adverse move
    const total = a + g;
    const res = {
      side: input.side,
      leverage: clean(input.size / input.collateral),
      pace: clean(b),
      stressed: at(input, a, b),
      stressedStable: at(input, a, 0),
      afterGap: g > 0 ? at(input, total, b) : null,
      afterGapStable: g > 0 ? at(input, total, 0) : null,
      gapCollateralDrop: g > 0 ? clean(Math.min(b * total, 1) * 100) : null,
      reach: reachMove(input, b),
      reachStable: reachMove(input, 0),
      startBelow: input.collateral <= (input.maintenance / 100) * input.size,
    };
    const steps = [5, 10, 15, 20, 25, 30, 40, 50].filter((p) => input.side === 'short' || p < 100);
    const pts = steps.map((p) => ({ x: p / 100, label: '' }));
    pts.push({ x: a, label: 'your move', yours: true });
    if (g > 0) pts.push({ x: total, label: 'after the extra move', yours: true });
    if (res.reach != null && res.reach > 0) pts.push({ x: res.reach / 100, label: 'reaches maintenance' });
    const map = new Map();
    for (const p of pts) {
      const key = Math.round(p.x * 1e8);
      const prev = map.get(key);
      if (prev) {
        if (p.label) prev.label = prev.label ? `${prev.label} · ${p.label}` : p.label;
        if (p.yours) prev.yours = true;
        continue;
      }
      map.set(key, { x: p.x, label: p.label, yours: !!p.yours });
    }
    res.rows = [...map.values()].sort((p, q) => p.x - q.x).map((p) => ({
      label: p.label,
      yours: p.yours,
      stable: at(input, p.x, 0),
      ...at(input, p.x, b),
    }));
    return res;
  }

  function parseNumber(text) {
    // Validate grouping and affixes before stripping formatting: "1,5" is not 15.
    const raw = String(text == null ? '' : text).trim();
    const value = raw.startsWith('$') ? raw.slice(1).trim() : raw.endsWith('%') ? raw.slice(0, -1).trim() : raw;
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
  const pct = (v) => (+v.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 1 }) + '%';

  function mount(doc) {
    const box = doc.getElementById('cxBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('cxStatus'), out = f('cxResult'), body = f('cxBody'), note = f('cxNote'), head = f('cxHead');
    function read() {
      return {
        side: f('cxSide').value,
        size: parseNumber(f('cxSize').value),
        collateral: parseNumber(f('cxColl').value),
        move: parseNumber(f('cxMove').value),
        collateralDrop: parseOptional(f('cxDrop').value, 0),
        gap: parseOptional(f('cxGap').value, 0),
        maintenance: parseOptional(f('cxMaint').value, 0),
      };
    }
    function state(s) {
      if (s.negative) return 'losses exceed collateral';
      if (s.below) return 'below maintenance';
      return '';
    }
    function cell(tr, s, tagText) {
      const td = doc.createElement('td');
      td.textContent = money(s.equity);
      const t = tagText == null ? state(s) : tagText;
      if (t) {
        const span = doc.createElement('span');
        span.className = 'cx-tag';
        span.textContent = t;
        td.appendChild(span);
      }
      tr.appendChild(td);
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
      const long = res.side === 'long';
      const dir = long ? 'fall' : 'rise';
      const s = res.stressed, st = res.stressedStable;
      const falls = input.collateralDrop > 0;
      f('cxLoss').textContent = money(s.priceLoss);
      f('cxLossSub').textContent = `A ${pct(input.move)} price ${dir} on ${money(input.size)} (${(+res.leverage.toFixed(2)).toLocaleString('en-US')}x the collateral)`;
      f('cxEq').textContent = money(s.equity);
      f('cxEqSub').textContent = (falls
        ? `Collateral ${money(input.collateral)} → ${money(s.collateral)}. With collateral that held its value: ${money(st.equity)}. `
        : 'Collateral holds its value. ')
        + (s.negative ? 'Losses are larger than the collateral.' : s.below ? `Below the ${money(s.needed)} maintenance: liquidation is likely.` : `${money(s.equity - s.needed)} above the ${money(s.needed)} maintenance.`);
      if (res.afterGap) {
        const gpp = res.afterGap;
        f('cxGapEq').textContent = money(gpp.equity);
        f('cxGapSub').textContent = `Price ${pct(gpp.move)} against you${falls ? `, collateral down ${pct(res.gapCollateralDrop)}` : ''}. `
          + (gpp.negative ? 'Losses exceed the collateral: a liquidation could leave a negative balance.' : gpp.below ? `Below the ${money(gpp.needed)} maintenance.` : `Still ${money(gpp.equity - gpp.needed)} above maintenance.`);
      } else {
        f('cxGapEq').textContent = '—';
        f('cxGapSub').textContent = 'Enter an extra move to see a period when you cannot trade.';
      }
      const reachText = (r) => (r === 0 ? 'Already there' : r == null ? (long ? 'Not before 0' : 'Not reached') : pct(r));
      f('cxReach').textContent = reachText(res.reach);
      f('cxReachSub').textContent = res.startBelow
        ? 'The collateral is already at or below the maintenance margin before any move.'
        : falls
          ? `Price ${dir} against you. ${reachText(res.reachStable)} if the collateral held its value.`
          : res.reach == null
            ? 'The collateral covers a fall all the way to 0 at this maintenance margin.'
            : `Price ${dir} against you, collateral unchanged.`;
      head.textContent = '';
      const cols = ['Move against you', 'Maintenance needed'];
      if (falls) cols.push('Equity, collateral holds value');
      cols.push(falls ? 'Equity, collateral falls too' : 'Equity');
      for (const c of cols) {
        const th = doc.createElement('th');
        th.scope = 'col';
        th.textContent = c;
        head.appendChild(th);
      }
      box.querySelector('.cx-table').classList.toggle('cx-3', !falls);
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'lesson-yours';
        const th = doc.createElement('th');
        th.scope = 'row';
        th.textContent = (long ? '−' : '+') + pct(r.move);
        if (r.label) {
          const span = doc.createElement('span');
          span.className = 'cx-tag';
          span.textContent = r.label;
          th.appendChild(span);
        }
        tr.appendChild(th);
        const td = doc.createElement('td');
        td.textContent = money(r.needed);
        tr.appendChild(td);
        if (falls) cell(tr, r.stable);
        cell(tr, r);
        body.appendChild(tr);
      }
      const parts = [];
      parts.push(`The price move alone costs ${money(s.priceLoss)}.`);
      if (falls) parts.push(`Because the collateral also loses ${pct(input.collateralDrop)}, equity falls to ${money(s.equity)} instead of ${money(st.equity)}: the same move hurts twice.${res.reach != null && res.reachStable != null && res.reach > 0 ? ` Maintenance is reached after a ${pct(res.reach)} move instead of ${pct(res.reachStable)}.` : ''}`);
      if (res.afterGap) parts.push(`If you cannot trade while the price moves another ${pct(input.gap)}, equity would be ${money(res.afterGap.equity)}${falls ? ` (${money(res.afterGapStable.equity)} with collateral that held its value)` : ''}; a stop order does not help while you cannot reach the venue.`);
      parts.push('The collateral is assumed to keep falling at the same pace as in your stress for every row.');
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-cx-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [side, size, coll, move, drop, gap, maint] = btn.getAttribute('data-cx-preset').split(',');
        f('cxSide').value = side; f('cxSize').value = size; f('cxColl').value = coll; f('cxMove').value = move;
        f('cxDrop').value = drop; f('cxGap').value = gap; f('cxMaint').value = maint;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { validate, at, reachMove, analyse, parseNumber, parseOptional, money };
});
