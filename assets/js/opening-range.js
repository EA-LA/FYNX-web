/* FYNX opening-range breakout plan (site-qa run 134).
 * Opening range high H and low L (H > L > 0), breakout buffer b (points beyond
 * the range a price must trade before the entry), stop at the opposite side of
 * the range or at its middle M = (H + L) / 2, loss budget B ($), value per point
 * per unit V ($) and optional slippage s (points per unit, entry and stop fills
 * together).
 *   Width w                 = H - L, as % of the middle = w / M x 100
 *   Long:  entry E = H + b, stop S = L (opposite) or M (middle)
 *   Short: entry E = L - b, stop S = H (opposite) or M (middle)
 *   Stop distance d         = |E - S|
 *   Risk per unit           = (d + s) x V
 *   Whole units             = floor(B / ((d + s) x V))
 *   Loss at the stop        = units x (d + s) x V  (never above B)
 *   Targets                 = E +/- k x d for k = 1, 2 (planned R, before slippage)
 * Both sides are symmetric around the range, so the "other widths" table keeps the
 * middle M and the reader's buffer, stop rule, budget, V and slippage, and only
 * changes w. Fees, gaps and partial fills are not modelled. All inputs are the
 * reader's own hypothetical numbers; nothing is a quote or a signal.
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
  const WIDTHS = [0.5, 1, 1.5, 2, 3];

  function validate(input) {
    const { high, low, buffer, stopAt, budget, pointValue, slippage } = input;
    if (!Number.isFinite(high) || high <= 0 || high > 1e9) return 'Enter the opening range high as a price above 0.';
    if (!Number.isFinite(low) || low <= 0 || low > 1e9) return 'Enter the opening range low as a price above 0.';
    if (!(high > low) || clean(high - low) === 0) return 'The range high must be above the range low.';
    if (!Number.isFinite(buffer) || buffer < 0 || buffer > 1e9) return 'Enter a breakout buffer of 0 or more points.';
    if (!(clean(low - buffer) > 0)) return 'The buffer puts the short entry at or below 0. Enter a smaller buffer.';
    if (stopAt !== 'opposite' && stopAt !== 'middle') return 'Choose where the stop goes.';
    if (!Number.isFinite(budget) || budget <= 0 || budget > 1e12) return 'Enter the loss budget in $ above 0.';
    if (!Number.isFinite(pointValue) || pointValue <= 0 || pointValue > 1e7) return 'Enter the $ value of a 1-point move for one unit, above 0 (1 for shares or an ETF).';
    if (!Number.isFinite(slippage) || slippage < 0 || slippage > 1e9) return 'Enter slippage of 0 or more points, or leave it blank.';
    return '';
  }

  function side(dir, input, high, low) {
    const { buffer, stopAt, budget, pointValue, slippage } = input;
    const mid = clean((high + low) / 2);
    const entry = clean(dir === 'long' ? high + buffer : low - buffer);
    const stop = stopAt === 'middle' ? mid : dir === 'long' ? low : high;
    const distance = clean(Math.abs(entry - stop));
    const perUnit = clean((distance + slippage) * pointValue);
    const units = Math.max(Math.floor(budget / perUnit + EPS), 0);
    const loss = clean(units * perUnit);
    const target = (k) => {
      const t = clean(dir === 'long' ? entry + k * distance : entry - k * distance);
      return t > 0 ? t : null;
    };
    return {
      dir, entry, stop, distance, perUnit, units, loss,
      unused: clean(budget - loss),
      targets: [target(1), target(2)],
    };
  }

  function widthRows(input) {
    const mid = (input.high + input.low) / 2;
    const width = input.high - input.low;
    return WIDTHS.map((m) => {
      const w = clean(width * m);
      const low = clean(mid - w / 2);
      const high = clean(mid + w / 2);
      if (!(clean(low - input.buffer) > 0)) return { multiple: m, width: w, low: null, high: null, yours: m === 1, unavailable: 'Short entry at or below 0' };
      const s = side('long', input, high, low);
      if (!(s.distance > 0 && s.perUnit > 0) || !Number.isSafeInteger(s.units)) {
        return { multiple: m, width: w, low, high, yours: m === 1, unavailable: 'Outside supported calculation precision' };
      }
      return { multiple: m, width: w, low, high, distance: s.distance, perUnit: s.perUnit, units: s.units, loss: s.loss, yours: m === 1 };
    });
  }

  function analyse(input) {
    const error = validate(input);
    if (error) return { error };
    const width = clean(input.high - input.low);
    const mid = clean((input.high + input.low) / 2);
    const long = side('long', input, input.high, input.low);
    const short = side('short', input, input.high, input.low);
    if (![long, short].every((r) => Number.isSafeInteger(r.units))) {
      return { error: 'The unit count is too large to calculate reliably. Reduce the budget or increase the $ per point.' };
    }
    return { width, mid, widthPct: clean((width / mid) * 100), long, short, rows: widthRows(input) };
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
  // Show prices with as many decimals as the reader typed (2 to 6).
  function decimalsOf(...texts) {
    let d = 2;
    for (const t of texts) {
      const m = /\.(\d+)$/.exec(String(t == null ? '' : t).trim());
      if (m) d = Math.max(d, m[1].length);
    }
    return Math.min(d, 6);
  }

  function money(v) {
    const a = Math.abs(v);
    const whole = a >= 100000;
    const s = a.toLocaleString('en-US', { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
    return (v < -0.004 ? '−$' : '$') + s;
  }
  const fmt = (v, d) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const num = (v, d = 2) => (+v.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: d });
  const unitText = (n) => `${n.toLocaleString('en-US')} unit${n === 1 ? '' : 's'}`;

  function mount(doc) {
    const box = doc.getElementById('orbBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('orbStatus'), out = f('orbResult'), body = f('orbBody'), widths = f('orbWidths'), note = f('orbNote');
    function read() {
      return {
        high: parseNumber(f('orbHigh').value),
        low: parseNumber(f('orbLow').value),
        buffer: parseOptional(f('orbBuffer').value, 0),
        stopAt: f('orbStopAt').value,
        budget: parseNumber(f('orbBudget').value),
        pointValue: parseNumber(f('orbPoint').value),
        slippage: parseOptional(f('orbSlip').value, 0),
      };
    }
    function cell(tr, tag, text, scope) {
      const c = doc.createElement(tag);
      if (scope) c.scope = scope;
      c.textContent = text;
      tr.appendChild(c);
    }
    function render() {
      const input = read();
      const res = analyse(input);
      body.textContent = '';
      widths.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const d = decimalsOf(f('orbHigh').value, f('orbLow').value, f('orbBuffer').value, f('orbSlip').value);
      const p = (v) => (v == null ? 'below 0' : fmt(v, d));
      const { long, short } = res;
      const where = input.stopAt === 'middle' ? 'the middle of the range' : 'the other side of the range';
      f('orbRange').textContent = `${fmt(res.width, d)} points`;
      f('orbRangeSub').textContent = `${p(input.low)} to ${p(input.high)}; ${num(res.widthPct)}% of the middle (${p(res.mid)}).`;
      const planSub = (r) => (r.units === 0
        ? `Does not fit: one unit risks ${money(r.perUnit)}, more than the ${money(input.budget)} budget.`
        : `Entry ${p(r.entry)}, stop ${p(r.stop)} at ${where}; loss at the stop ${money(r.loss)}.`);
      f('orbLong').textContent = unitText(long.units);
      f('orbLongSub').textContent = planSub(long);
      f('orbShort').textContent = unitText(short.units);
      f('orbShortSub').textContent = planSub(short);
      const twice = res.rows.find((r) => r.multiple === 2);
      f('orbWide').textContent = twice.units == null ? '—' : unitText(twice.units);
      f('orbWideSub').textContent = twice.units == null
        ? `${twice.unavailable}.`
        : `If the first 30 minutes had spanned ${fmt(twice.width, d)} points instead, with the same budget and stop rule.`;
      const rows = [
        ['Entry (range edge + buffer)', (r) => p(r.entry)],
        ['Stop', (r) => p(r.stop)],
        ['Stop distance per unit (points)', (r) => fmt(r.distance, d)],
        ['Risk per unit at the stop', (r) => money(r.perUnit)],
        ['Whole units for the budget', (r) => r.units.toLocaleString('en-US'), true],
        ['Loss at the stop', (r) => (r.units ? money(r.loss) : '—'), true],
        ['Budget left unused', (r) => money(r.unused)],
        ['1R target', (r) => p(r.targets[0])],
        ['2R target', (r) => p(r.targets[1])],
      ];
      for (const [label, fn, bold] of rows) {
        const tr = doc.createElement('tr');
        if (bold) tr.className = 'lesson-yours';
        cell(tr, 'th', label, 'row');
        cell(tr, 'td', fn(long));
        cell(tr, 'td', fn(short));
        body.appendChild(tr);
      }
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'lesson-yours';
        cell(tr, 'th', `${num(r.multiple)}x${r.yours ? ' (yours)' : ''}: ${fmt(r.width, d)} pts`, 'row');
        if (r.units == null) {
          cell(tr, 'td', r.unavailable);
          cell(tr, 'td', '—');
          cell(tr, 'td', '—');
        } else {
          cell(tr, 'td', fmt(r.distance, d));
          cell(tr, 'td', r.units.toLocaleString('en-US'));
          cell(tr, 'td', r.units ? money(r.loss) : '—');
        }
        widths.appendChild(tr);
      }
      const parts = [];
      if (long.units > 0) {
        parts.push(`A ${fmt(res.width, d)}-point range with the stop at ${where} puts ${fmt(long.distance, d)} points between entry and stop, so a ${money(input.budget)} budget allows ${unitText(long.units)} on either side.`);
        const half = res.rows.find((r) => r.multiple === 0.5);
        if (twice.units != null && half.units != null) parts.push(`The same budget allows ${unitText(half.units)} if the range is half as wide and ${unitText(twice.units)} if it is twice as wide: a wider opening range means a farther stop and a smaller position, not a bigger loss.`);
      } else {
        parts.push(`One unit risks ${money(long.perUnit)} at the stop, more than the ${money(input.budget)} budget. A smaller instrument (lower $ per point), the middle stop or skipping the trade keeps the loss inside the plan.`);
      }
      if (input.buffer > 0) parts.push(`The ${fmt(input.buffer, d)}-point buffer is your written rule for what counts as outside the range; a close-based rule would enter later and at a different price.`);
      note.textContent = parts.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-orb-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [high, low, buffer, stopAt, budget, point, slip] = btn.getAttribute('data-orb-preset').split('|');
        f('orbHigh').value = high; f('orbLow').value = low; f('orbBuffer').value = buffer; f('orbStopAt').value = stopAt;
        f('orbBudget').value = budget; f('orbPoint').value = point; f('orbSlip').value = slip;
        render();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { WIDTHS, validate, side, widthRows, analyse, parseNumber, parseOptional, decimalsOf, money };
});
