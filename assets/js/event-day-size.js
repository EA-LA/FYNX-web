/* FYNX event-day sizing worksheet (site-qa run 146).
 * "Event-Day Positioning" lesson: one loss budget, one stop in index points,
 * and the execution conditions the lesson asks a plan to state. It sizes the
 * trade for usual conditions and for holding through the release (wider spread
 * plus a gap past the stop), shows what the usual size would lose if it were
 * held through, and checks an optional "widest spread I accept" rule.
 * Pure functions are exported for tests; the widget mounts on #edBox.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxEventDaySize = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'fynx-event-day-size-v1';
  const FIELDS = ['b', 'pv', 'step', 'stop', 'sp0', 'sp1', 'gap', 'max'];
  const GAP_MULTS = [0, 0.5, 1, 2]; // table rows: gap past the stop as multiples of the stop distance

  // Made-up numbers, not market data. Order follows FIELDS.
  const PRESETS = {
    lesson: { label: 'Index CFD: 30-pt stop, spread 1 → 5, 40-pt gap', v: ['1000', '1', '1', '30', '1', '5', '40', '3'] },
    futures: { label: 'Futures-style: $50 a point, 12-pt stop', v: ['2000', '50', '1', '12', '0.25', '1', '15', ''] },
    calm: { label: 'Quiet release: spread 1 → 1.5, 5-pt gap', v: ['500', '1', '0.1', '25', '1', '1.5', '5', '3'] },
  };

  function parseNumber(text) {
    const s = String(text == null ? '' : text).trim().replace(/[−–]/g, '-');
    // Validate formatting before stripping it: "1 00" must not become 100.
    if (!/^(?:[+-]?(?:\$\s*)?|\$\s*[+-])(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s.replace(/[$,\s]/g, ''));
  }

  // Raw field text -> numbers, or { error }.
  function readInputs(raw) {
    const get = (k) => String(raw[k] == null ? '' : raw[k]).trim();
    const pos = (k, label, max, example) => {
      const v = parseNumber(get(k));
      if (!Number.isFinite(v) || v <= 0 || v > max) throw new Error(`Enter ${label} above 0, for example ${example}.`);
      return v;
    };
    const nonNeg = (k, label, max, example) => {
      const v = parseNumber(get(k));
      if (!Number.isFinite(v) || v < 0 || v > max) throw new Error(`Enter ${label} (0 or more), for example ${example}.`);
      return v;
    };
    try {
      const x = {
        budget: pos('b', 'the loss budget per trade in dollars', 1e9, '1000'),
        pointValue: pos('pv', 'the dollar value of a one-point move for one unit', 1e6, '1 or 50'),
        step: pos('step', 'the smallest size step', 1e6, '1 or 0.1'),
        stop: pos('stop', 'the stop distance in points', 1e7, '30'),
        spread: nonNeg('sp0', 'the usual spread in points', 1e7, '1'),
        eventSpread: nonNeg('sp1', 'the spread you expect at the release in points', 1e7, '5'),
        gap: nonNeg('gap', 'how far past the stop a fill could land, in points', 1e7, '40'),
        maxSpread: null,
      };
      if (get('max')) x.maxSpread = pos('max', 'the widest spread you accept in points, or leave it blank', 1e7, '3');
      return x;
    } catch (e) {
      return { error: e.message };
    }
  }

  const decimals = (v) => { const s = String(v); const i = s.indexOf('.'); return i < 0 ? 0 : Math.min(6, s.length - i - 1); };
  const round = (v, dp) => Math.round(v * Math.pow(10, dp)) / Math.pow(10, dp);

  // Size that keeps the loss within budget, rounded DOWN to the step.
  function sizeFor(budget, lossPoints, pointValue, step) {
    const raw = budget / (lossPoints * pointValue);
    const dp = decimals(step);
    const size = round(Math.floor(raw / step + 1e-9) * step, dp);
    return { raw, size, loss: size * lossPoints * pointValue };
  }

  function analyse(x) {
    const usualPts = x.stop + x.spread;
    const eventPts = x.stop + x.eventSpread + x.gap;
    const usual = { points: usualPts, ...sizeFor(x.budget, usualPts, x.pointValue, x.step) };
    const held = { points: eventPts, ...sizeFor(x.budget, eventPts, x.pointValue, x.step) };
    const keptLoss = usual.size * eventPts * x.pointValue;
    const gaps = GAP_MULTS.map((m) => ({ gap: round(x.stop * m, 6), tag: null }));
    const mine = gaps.find((g) => Math.abs(g.gap - x.gap) < 1e-9);
    if (mine) mine.tag = 'yours';
    else gaps.push({ gap: x.gap, tag: 'yours' });
    gaps.sort((p, q) => p.gap - q.gap);
    const rows = gaps.map((g) => {
      const pts = x.stop + x.eventSpread + g.gap;
      const s = sizeFor(x.budget, pts, x.pointValue, x.step);
      const kept = usual.size * pts * x.pointValue;
      return { gap: g.gap, tag: g.tag, points: pts, size: s.size, raw: s.raw, kept, keptTimes: kept / x.budget };
    });
    const wait = x.maxSpread != null && x.eventSpread > x.maxSpread + 1e-12;
    return { usual, held, keptLoss, keptTimes: keptLoss / x.budget, cut: usual.raw > 0 ? held.raw / usual.raw : 0, wait, rows };
  }

  const fmt = (v, dp) => Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const num = (v) => fmt(v, Number.isInteger(round(v, 6)) ? 0 : Math.abs(v) >= 100 ? 1 : 2);
  const pts = (v) => num(v) + ' pts';
  const usd = (v) => '$' + fmt(v, Math.abs(v) >= 1000 || Number.isInteger(round(v, 6)) ? 0 : 2);
  const sizeText = (v, step) => fmt(v, decimals(step));
  const times = (v) => fmt(v, v >= 10 ? 1 : 2) + '×';
  const pct = (v) => fmt(v * 100, 0) + '%';

  function explain(x, r) {
    const out = [];
    const u = r.usual, h = r.held;
    out.push(`In usual conditions a stop of ${pts(x.stop)} plus a ${pts(x.spread)} spread costs ${pts(u.points)} per unit, so ${usd(x.budget)} carries ${sizeText(u.size, x.step)} (before rounding ${fmt(u.raw, 2)}).`);
    out.push(`Holding through the release with a ${pts(x.eventSpread)} spread and a fill ${pts(x.gap)} past the stop costs ${pts(h.points)} per unit, so the same budget carries ${sizeText(h.size, x.step)}: about ${pct(r.cut)} of the usual size.`);
    if (h.size === 0) out.push(`Even one size step (${sizeText(x.step, x.step)}) would lose ${usd(x.step * h.points * x.pointValue)} in that case, more than the budget. The plan says wait until after the release, use a smaller contract, or accept a bigger budget on purpose.`);
    if (u.size > 0 && r.keptTimes > 1 + 1e-9) out.push(`Keeping the usual size of ${sizeText(u.size, x.step)} through the release would lose ${usd(r.keptLoss)} in this case: ${times(r.keptTimes)} the budget. A stop is a trigger, not a guaranteed price.`);
    if (x.maxSpread != null) {
      out.push(r.wait
        ? `Your execution rule accepts spreads up to ${pts(x.maxSpread)}; ${pts(x.eventSpread)} at the release breaks it, so this plan waits for spreads to settle after the release instead of holding or entering into it.`
        : `The release spread of ${pts(x.eventSpread)} is within your ${pts(x.maxSpread)} limit, so the execution rule alone does not say wait.`);
    }
    out.push('Waiting avoids the gap, but the price may already have moved, so a post-release entry needs its own stop and size.');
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
    const box = doc.getElementById('edBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const id = (k) => 'ed' + k.charAt(0).toUpperCase() + k.slice(1);
    let store = null;
    try { store = doc.defaultView.localStorage; } catch (e) { store = null; }
    const saved = loadState(store);
    if (saved) for (const k of FIELDS) f(id(k)).value = saved[k];
    const raw = () => { const o = {}; for (const k of FIELDS) o[k] = f(id(k)).value; return o; };

    function cell(tr, main, sub, tag) {
      const c = doc.createElement(tag || 'td');
      if (tag === 'th') c.scope = 'row';
      c.textContent = main;
      if (sub) { const s = doc.createElement('span'); s.className = 'ed-sub'; s.textContent = sub; c.appendChild(s); }
      tr.appendChild(c);
    }

    function render(persist) {
      const x = readInputs(raw());
      const status = f('edStatus'), out = f('edResult');
      if (x.error) { status.textContent = x.error; status.hidden = false; out.hidden = true; }
      else {
        status.hidden = true; out.hidden = false;
        const r = analyse(x);
        f('edUsual').textContent = sizeText(r.usual.size, x.step);
        f('edUsualSub').textContent = `${pts(r.usual.points)} a unit · loss ${usd(r.usual.loss)}`;
        f('edHeld').textContent = sizeText(r.held.size, x.step);
        f('edHeldSub').textContent = `${pts(r.held.points)} a unit · loss ${usd(r.held.loss)}`;
        f('edKept').textContent = r.usual.size > 0 ? usd(r.keptLoss) : '—';
        f('edKeptSub').textContent = r.usual.size > 0 ? `${times(r.keptTimes)} the ${usd(x.budget)} budget` : 'usual size is below one step';
        f('edRule').textContent = x.maxSpread == null ? '—' : r.wait ? 'Wait' : 'Within limit';
        f('edRuleSub').textContent = x.maxSpread == null ? 'add your widest spread' : `release ${pts(x.eventSpread)} vs limit ${pts(x.maxSpread)}`;
        const body = f('edRows');
        body.textContent = '';
        for (const q of r.rows) {
          const tr = doc.createElement('tr');
          if (q.tag === 'yours') tr.className = 'lesson-yours';
          cell(tr, num(q.gap), q.tag === 'yours' ? 'yours' : q.gap === 0 ? 'fills at stop' : `${fmt(q.gap / x.stop, 1)}× stop`, 'th');
          cell(tr, num(q.points));
          cell(tr, sizeText(q.size, x.step), q.size === 0 ? 'below 1 step' : `raw ${fmt(q.raw, 2)}`);
          cell(tr, r.usual.size > 0 ? usd(q.kept) : '—', r.usual.size > 0 ? `${times(q.keptTimes)} budget` : '');
          body.appendChild(tr);
        }
        const note = f('edNote');
        note.textContent = '';
        for (const line of explain(x, r)) { const p = doc.createElement('p'); p.textContent = line; note.appendChild(p); }
      }
      if (persist) f('edSaveMsg').textContent = saveState(store, raw()) ? 'Saved in this browser only.' : 'Could not save in this browser (private mode or storage blocked); results still work.';
    }
    box.addEventListener('input', () => render(true));
    box.addEventListener('submit', (e) => { e.preventDefault(); render(true); });
    box.querySelectorAll('[data-ed-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-ed-preset')];
        if (!p) return;
        FIELDS.forEach((k, i) => { f(id(k)).value = p.v[i]; });
        render(true);
      });
    });
    const clear = f('edClear');
    if (clear) clear.addEventListener('click', () => { FIELDS.forEach((k) => { f(id(k)).value = ''; }); f('edB').focus(); render(true); });
    render(false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEY, FIELDS, GAP_MULTS, PRESETS, parseNumber, readInputs, sizeFor, analyse, explain, saveState, loadState };
});
