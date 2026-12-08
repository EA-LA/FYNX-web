/* FYNX volatility regime sizing worksheet (site-qa run 143).
 * "Volatility Regime Playbook" lesson: keep one loss budget and one ATR stop
 * rule, then see what a change in ATR does to the stop distance and the size
 * (the lesson's worked example: ATR 10 -> 20 with a 2-ATR stop doubles the stop
 * and halves the size). Optional index level turns ATR into a % of price, and an
 * optional implied volatility (annualised %) is turned into a one-day move in
 * points so the implied and realized measures can be compared in the same units.
 * Pure functions are exported for tests; the widget mounts on #vrBox.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxVolatilityRegime = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'fynx-volatility-regime-v1';
  const FIELDS = ['b', 'pv', 'step', 'k', 'a0', 'a1', 'px', 'iv'];
  const MULTS = [0.5, 1, 1.5, 2, 3]; // table rows as multiples of the calm ATR
  const DAYS = 252; // trading days used to turn annualised IV into one day
  const RANGE_PER_SD = Math.sqrt(8 / Math.PI); // mean high-low range of a random walk, in daily SDs (~1.6)

  // Made-up numbers, not market data. Order follows FIELDS.
  const PRESETS = {
    lesson: { label: 'Lesson example: ATR 10 → 20, 2-ATR stop', v: ['1000', '1', '1', '2', '10', '20', '', ''] },
    futures: { label: 'Futures-style: $50 a point, ATR 25 → 45', v: ['2000', '50', '1', '1.5', '25', '45', '5000', '20'] },
    quiet: { label: 'Range shrinks: ATR 20 → 10', v: ['1000', '1', '1', '2', '20', '10', '4000', '12'] },
  };

  function parseNumber(text) {
    const s = String(text == null ? '' : text).trim().replace(/[−–]/g, '-');
    // Validate formatting before stripping it: "1 00" must not become 100.
    if (!/^(?:[+-]?(?:\$\s*)?|\$\s*[+-])(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)(?:\s*%)?$/.test(s) ||
        (s.includes('$') && s.includes('%'))) return NaN;
    return Number(s.replace(/[$,%\s]/g, ''));
  }

  // Raw field text -> numbers, or { error }.
  function readInputs(raw) {
    const get = (k) => String(raw[k] == null ? '' : raw[k]).trim();
    const num = (k, label, min, max, example) => {
      const v = parseNumber(get(k));
      if (!Number.isFinite(v) || v < min || v > max) throw new Error(`Enter ${label}, for example ${example}.`);
      return v;
    };
    const pos = (k, label, max, example) => {
      const v = parseNumber(get(k));
      if (!Number.isFinite(v) || v <= 0 || v > max) throw new Error(`Enter ${label} above 0, for example ${example}.`);
      return v;
    };
    try {
      const x = {
        budget: pos('b', 'the loss budget per trade in dollars', 1e9, '1000'),
        pointValue: pos('pv', 'the dollar value of a one-point move for one unit', 1e6, '1 or 50'),
        step: pos('step', 'the smallest size step', 1e6, '1 or 0.1'),
        k: num('k', 'the stop multiple as a number of ATRs from 0.1 to 10', 0.1, 10, '2'),
        calm: pos('a0', 'the calm (usual) ATR in points', 1e7, '10'),
        now: pos('a1', "today's ATR in points", 1e7, '20'),
        price: null,
        iv: null,
      };
      if (get('px')) x.price = pos('px', 'the index level, or leave it blank', 1e9, '5000');
      if (get('iv')) {
        x.iv = num('iv', 'implied volatility as an annual % from 1 to 300, or leave it blank', 1, 300, '20');
        if (x.price == null) throw new Error('Enter the index level too: it turns implied volatility into points.');
      }
      return x;
    } catch (e) {
      return { error: e.message };
    }
  }

  const decimals = (v) => { const s = String(v); const i = s.indexOf('.'); return i < 0 ? 0 : Math.min(6, s.length - i - 1); };
  const round = (v, dp) => Math.round(v * Math.pow(10, dp)) / Math.pow(10, dp);

  // Size that keeps the loss at the stop within budget, rounded DOWN to the step.
  function sizeFor(budget, stopPoints, pointValue, step) {
    const raw = budget / (stopPoints * pointValue);
    const dp = decimals(step);
    const steps = Math.floor(raw / step + 1e-9);
    const size = round(steps * step, dp);
    return { raw, size, loss: size * stopPoints * pointValue };
  }

  function row(x, atr, tag) {
    const stop = x.k * atr;
    const s = sizeFor(x.budget, stop, x.pointValue, x.step);
    return { atr, tag, stop, raw: s.raw, size: s.size, loss: s.loss, atrPct: x.price ? (atr / x.price) * 100 : null };
  }

  function analyse(x) {
    const calm = row(x, x.calm, 'calm');
    const now = row(x, x.now, 'now');
    const ratio = x.now / x.calm;
    // Calm size carried into today's regime: what the same stop rule now risks.
    const keptLoss = calm.size * now.stop * x.pointValue;
    const rows = MULTS.map((m) => row(x, round(x.calm * m, 6), m === 1 ? 'calm' : null));
    const same = rows.find((r) => Math.abs(r.atr - x.now) < 1e-9);
    if (same) same.tag = same.tag === 'calm' ? 'calm-now' : 'now';
    else rows.push(now);
    rows.sort((p, q) => p.atr - q.atr);
    const r = { calm, now, ratio, keptLoss, keptTimes: keptLoss / x.budget, rows };
    if (x.iv != null) {
      const sd = x.price * (x.iv / 100) / Math.sqrt(DAYS);
      r.implied = { sd, range: sd * RANGE_PER_SD, atrVsRange: x.now / (sd * RANGE_PER_SD) };
    }
    return r;
  }

  const fmt = (v, dp) => Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const num = (v) => fmt(v, Number.isInteger(round(v, 6)) ? 0 : Math.abs(v) >= 100 ? 1 : 2);
  const pts = (v) => num(v) + ' pts';
  const usd = (v) => '$' + fmt(v, Math.abs(v) >= 1000 || Number.isInteger(round(v, 6)) ? 0 : 2);
  const sizeText = (v, step) => fmt(v, decimals(step));
  const times = (v) => fmt(v, v >= 10 ? 1 : 2) + '×';

  function explain(x, r) {
    const out = [];
    const c = r.calm, n = r.now;
    if (Math.abs(r.ratio - 1) < 1e-9) {
      out.push(`ATR is the same in both regimes, so the ${fmt(x.k, decimals(x.k))}-ATR stop stays at ${pts(n.stop)} and the size stays at ${sizeText(n.size, x.step)}. Change today's ATR to see the trade-off.`);
    } else {
      const dir = r.ratio > 1 ? 'rose' : 'fell';
      out.push(`ATR ${dir} from ${pts(x.calm)} to ${pts(x.now)} (${times(r.ratio)}), so the ${fmt(x.k, decimals(x.k))}-ATR stop moves from ${pts(c.stop)} to ${pts(n.stop)}. Keeping the same ${usd(x.budget)} budget, the size before rounding goes from ${fmt(c.raw, 2)} to ${fmt(n.raw, 2)}: ${times(1 / r.ratio)} the calm size.`);
    }
    if (n.size === 0) out.push(`At today's stop even one size step (${sizeText(x.step, x.step)}) would lose ${usd(x.step * n.stop * x.pointValue)}, more than the ${usd(x.budget)} budget. The rule says skip the trade, use a smaller contract or accept a bigger budget on purpose — not a tighter stop chosen to fit.`);
    else if (n.raw - n.size > 1e-9) out.push(`Rounding down to steps of ${sizeText(x.step, x.step)} leaves ${sizeText(n.size, x.step)}, so the loss at the stop is ${usd(n.loss)} of the ${usd(x.budget)} budget.`);
    if (r.ratio > 1 && c.size > 0) out.push(`Keeping the calm size of ${sizeText(c.size, x.step)} with today's wider stop would lose ${usd(r.keptLoss)} at the stop: ${times(r.keptTimes)} the budget. Volatility can rise after the losses have already happened, so the size check comes before the entry.`);
    if (r.ratio < 1) out.push(`A quieter range lets the same budget carry ${times(1 / r.ratio)} the size. Historical calm does not remove event risk: a gap through the stop costs ${usd(n.size * x.pointValue)} for every extra point at this size.`);
    if (r.implied) {
      const i = r.implied;
      out.push(`An implied volatility of ${fmt(x.iv, decimals(x.iv))}% a year at ${fmt(x.price, decimals(x.price))} is a one-day move of about ${pts(i.sd)} (one standard deviation, ${DAYS} trading days). For a random walk the average high-to-low range is about 1.6 of those, ${pts(i.range)}. Today's ATR is ${times(i.atrVsRange)} that figure: ${i.atrVsRange > 1.15 ? 'recent ranges have been wider than the option price implies' : i.atrVsRange < 0.85 ? 'options imply wider ranges than recent ones' : 'the two measures roughly agree'}. They use different windows and models, so a gap is a question to research, not a signal.`);
    }
    return out;
  }

  function saveState(store, state) {
    try { if (!store) return false; store.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function loadState(store) {
    try {
      const s = store && JSON.parse(store.getItem(KEY));
      if (!s || typeof s !== 'object') return null;
      for (const k of FIELDS) if (typeof s[k] !== 'string' || s[k].length > 30) return null;
      return s;
    } catch (e) { return null; }
  }

  function mount(doc) {
    const box = doc.getElementById('vrBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const id = (k) => 'vr' + k.charAt(0).toUpperCase() + k.slice(1);
    let store = null;
    try { store = doc.defaultView.localStorage; } catch (e) { store = null; }
    const saved = loadState(store);
    if (saved) for (const k of FIELDS) f(id(k)).value = saved[k];
    const raw = () => { const o = {}; for (const k of FIELDS) o[k] = f(id(k)).value; return o; };

    function cell(tr, main, sub, tag) {
      const c = doc.createElement(tag || 'td');
      if (tag === 'th') c.scope = 'row';
      c.textContent = main;
      if (sub) { const s = doc.createElement('span'); s.className = 'vr-sub'; s.textContent = sub; c.appendChild(s); }
      tr.appendChild(c);
    }

    function render(persist) {
      const x = readInputs(raw());
      const status = f('vrStatus'), out = f('vrResult');
      if (x.error) { status.textContent = x.error; status.hidden = false; out.hidden = true; return; }
      status.hidden = true; out.hidden = false;
      const r = analyse(x);
      f('vrStop').textContent = pts(r.now.stop);
      f('vrStopSub').textContent = `calm ${pts(r.calm.stop)}`;
      f('vrSize').textContent = sizeText(r.now.size, x.step);
      f('vrSizeSub').textContent = `calm ${sizeText(r.calm.size, x.step)} · before rounding ${fmt(r.now.raw, 2)}`;
      f('vrLoss').textContent = usd(r.now.loss);
      f('vrLossSub').textContent = `of ${usd(x.budget)} budget`;
      f('vrKept').textContent = r.ratio > 1 ? usd(r.keptLoss) : '—';
      f('vrKeptSub').textContent = r.ratio > 1 ? `${times(r.keptTimes)} budget if size is not cut` : 'only when ATR rises';
      box.classList.toggle('vr-nopx', x.price == null);
      const body = f('vrRows');
      body.textContent = '';
      for (const q of r.rows) {
        const tr = doc.createElement('tr');
        const label = q.tag === 'now' ? 'today' : q.tag === 'calm' ? 'calm' : q.tag === 'calm-now' ? 'calm & today' : `${fmt(q.atr / x.calm, 1)}× calm`;
        if (q.tag === 'now' || q.tag === 'calm-now') tr.className = 'lesson-yours';
        cell(tr, num(q.atr), label, 'th');
        cell(tr, num(q.stop), q.atrPct != null ? `${fmt((q.stop / x.price) * 100, 2)}% of price` : '');
        cell(tr, sizeText(q.size, x.step), q.size === 0 ? 'below 1 step' : `raw ${fmt(q.raw, 2)}`);
        cell(tr, usd(q.loss));
        body.appendChild(tr);
      }
      const note = f('vrNote');
      note.textContent = '';
      for (const line of explain(x, r)) { const p = doc.createElement('p'); p.textContent = line; note.appendChild(p); }
      if (persist) f('vrSaveMsg').textContent = saveState(store, raw()) ? 'Saved in this browser only.' : 'Could not save in this browser (private mode or storage blocked); results still work.';
    }
    box.addEventListener('input', () => render(true));
    box.addEventListener('submit', (e) => { e.preventDefault(); render(true); });
    box.querySelectorAll('[data-vr-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-vr-preset')];
        if (!p) return;
        FIELDS.forEach((k, i) => { f(id(k)).value = p.v[i]; });
        render(true);
      });
    });
    const clear = f('vrClear');
    if (clear) clear.addEventListener('click', () => { FIELDS.forEach((k) => { f(id(k)).value = ''; }); f('vrB').focus(); render(true); });
    render(false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEY, FIELDS, MULTS, DAYS, RANGE_PER_SD, PRESETS, parseNumber, readInputs, sizeFor, analyse, explain, saveState, loadState };
});
