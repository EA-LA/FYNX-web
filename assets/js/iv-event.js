/* FYNX "IV around an event" worksheet (site-qa run 139).
 * Two expirations that both include one scheduled event (for example
 * earnings). Implied volatilities are annualised; T1 < T2 are days left
 * (calendar days with a 365-day year, or trading days with 252).
 * Assumption (stated on the page): the event day replaces one ordinary day,
 * and ordinary days have the same volatility in both expirations.
 *   s1^2 x T1 = b^2 x (T1 - 1) + E^2
 *   s2^2 x T2 = b^2 x (T2 - 1) + E^2
 *   => b^2 = (s2^2 T2 - s1^2 T1) / (T2 - T1)    (base / "ex-event" IV)
 *      E^2 = s1^2 T1 - b^2 (T1 - 1)              (event day, annualised units)
 *   Event-day move (one standard deviation) = sqrt(E^2 / Y)
 *   Typical size of the move = sqrt(2 / pi) x that (mean absolute move of a
 *   normal distribution).
 * The day after the event the front option is assumed to trade at the base
 * IV with T1 - 1 days left. Prices use Black-Scholes with zero rates and no
 * dividends for an at-the-money strike (strike = today's price).
 * Also: IV rank = (current - low) / (high - low), IV percentile = share of
 * past readings below the current one.
 * All inputs are the reader's hypothetical numbers; nothing is a quote.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxIvEvent = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-iv-event-v1';
  const MOVE_STEPS = [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2];
  const SQ2PI = Math.sqrt(2 / Math.PI);

  // Standard normal CDF (W. J. Cody style via erfc rational approximation,
  // |error| < 1.2e-7 which is far below the cent precision shown).
  function normCdf(x) {
    const z = Math.abs(x) / Math.SQRT2;
    const t = 1 / (1 + 0.5 * z);
    const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
    return x >= 0 ? 1 - r / 2 : r / 2;
  }

  // Black-Scholes call and put, zero rates. vol as a decimal, years >= 0.
  function bs(spot, strike, vol, years) {
    if (years <= 0 || vol <= 0) return { call: Math.max(0, spot - strike), put: Math.max(0, strike - spot) };
    const sd = vol * Math.sqrt(years);
    const d1 = (Math.log(spot / strike) + 0.5 * sd * sd) / sd;
    const d2 = d1 - sd;
    const call = spot * normCdf(d1) - strike * normCdf(d2);
    return { call, put: call - spot + strike };
  }

  function validate(i) {
    if (!Number.isFinite(i.spot) || i.spot <= 0 || i.spot > 1e7) return 'Enter the underlying price above 0.';
    if (i.year !== 365 && i.year !== 252) return 'Pick calendar days (365) or trading days (252).';
    if (!Number.isFinite(i.d1) || i.d1 < 1 || i.d1 > 730 || Math.floor(i.d1) !== i.d1) return 'Enter the front expiration’s days left as a whole number of at least 1 (the event must fall before it).';
    if (!Number.isFinite(i.d2) || i.d2 > 1095 || Math.floor(i.d2) !== i.d2) return 'Enter the back expiration’s days left as a whole number.';
    if (i.d2 <= i.d1) return 'The back expiration needs more days left than the front one.';
    if (!Number.isFinite(i.iv1) || i.iv1 <= 0 || i.iv1 > 500) return 'Enter the front implied volatility in % above 0 (for example 60).';
    if (!Number.isFinite(i.iv2) || i.iv2 <= 0 || i.iv2 > 500) return 'Enter the back implied volatility in % above 0 (for example 40).';
    return '';
  }

  function analyse(i) {
    const error = validate(i);
    if (error) return { error };
    const tot1 = i.iv1 * i.iv1 * i.d1;
    const tot2 = i.iv2 * i.iv2 * i.d2;
    const base2 = (tot2 - tot1) / (i.d2 - i.d1);
    if (!(base2 > 0)) {
      return { error: `With these numbers the back expiration carries less total variance than the front one (${round(i.iv2, 2)}% over ${i.d2} days vs ${round(i.iv1, 2)}% over ${i.d1}), so the two cannot be split into an ordinary part and an event part. Check that both expirations include the event and that the IVs are for similar strikes.` };
    }
    const base = Math.sqrt(base2);
    const event2 = tot1 - base2 * (i.d1 - 1);
    if (!(event2 > 0)) {
      return { error: 'With these numbers the front expiration carries no extra variance for the event: its IV is not above what the back expiration implies for ordinary days. There is no priced event move to show.', base };
    }
    const eventDay = Math.sqrt(event2 / i.year); // % move, one standard deviation
    const typical = SQ2PI * eventDay;
    const before = bs(i.spot, i.spot, i.iv1 / 100, i.d1 / i.year);
    const afterAt = (movePct) => bs(i.spot * (1 + movePct / 100), i.spot, base / 100, (i.d1 - 1) / i.year);
    const straddle0 = before.call + before.put;
    // The additive normal-move approximation can imply impossible stock prices.
    // Black-Scholes requires a positive underlying; omit only those scenarios.
    const rows = MOVE_STEPS.filter((k) => k * typical > -100).map((k) => {
      const m = k * typical;
      const a = afterAt(m);
      return {
        step: k,
        move: m,
        price: i.spot * (1 + m / 100),
        straddle: (a.call + a.put) - straddle0,
        call: a.call - before.call,
        put: a.put - before.put,
      };
    });
    // Break-even moves on the day after the event (bisection; values grow
    // monotonically with |move| for the straddle, with the move for the call).
    const solve = (fn, lo, hi) => {
      if (fn(lo) > 0 || fn(hi) < 0) return null;
      for (let n = 0; n < 200; n++) { const mid = (lo + hi) / 2; if (fn(mid) < 0) lo = mid; else hi = mid; }
      return (lo + hi) / 2;
    };
    const strUp = solve((m) => { const a = afterAt(m); return a.call + a.put - straddle0; }, 0, 1000);
    const strDown = solve((m) => { const a = afterAt(-m); return a.call + a.put - straddle0; }, 0, 99.999);
    const callUp = solve((m) => afterAt(m).call - before.call, 0, 1000);
    const noMove = afterAt(0);
    return {
      base,
      ivDrop: i.iv1 - base,
      eventDay,
      typical,
      typicalCash: i.spot * typical / 100,
      straddle: straddle0,
      straddlePct: straddle0 / i.spot * 100,
      call: before.call,
      put: before.put,
      noMoveStraddle: noMove.call + noMove.put,
      noMoveCall: noMove.call,
      straddleBreakeven: { up: strUp, down: strDown == null ? null : -strDown },
      callBreakeven: callUp,
      rows,
    };
  }

  function round(v, d) { const p = Math.pow(10, d); return Math.round(v * p) / p; }

  function parseNumber(text) {
    const raw = String(text == null ? '' : text).trim().replace(/%$/, '').replace(/^\$/, '').trim();
    if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(raw)) return NaN;
    return Number(raw.replace(/,/g, ''));
  }

  // Past readings: numbers separated by commas with spaces, spaces, semicolons
  // or new lines ("31.5, 28, 40"). A bare comma between digits is ambiguous
  // ("1,5"), so a reading list must use ", " or other separators.
  function parseReadings(text) {
    const parts = String(text == null ? '' : text).split(/[\s;]+|,\s+/).map((s) => s.trim()).filter(Boolean);
    const values = [];
    for (const p of parts) {
      const v = parseNumber(p.replace(/,$/, ''));
      if (!Number.isFinite(v) || v <= 0 || v > 500) return { error: `“${p}” is not an IV reading in % (for example 32.5).` };
      values.push(v);
    }
    return { values };
  }

  function history(current, readings) {
    if (!Number.isFinite(current) || current <= 0 || current > 500) return { error: 'Enter the current IV reading in % above 0.' };
    if (readings.length < 5) return { error: 'Add at least five past readings of the same measure (more is better: a year of daily closes is about 250).' };
    const low = Math.min(...readings);
    const high = Math.max(...readings);
    const below = readings.filter((v) => v < current).length;
    const percentile = below / readings.length * 100;
    const rank = high > low ? (current - low) / (high - low) * 100 : null;
    const sorted = readings.slice().sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return { low, high, median, count: readings.length, below, percentile, rank, outside: current > high ? 'above' : current < low ? 'below' : '' };
  }

  function loadState(storage) {
    try {
      const raw = storage && storage.getItem(STORE);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || typeof s !== 'object' || Array.isArray(s)) return null;
      const out = {};
      for (const k of FIELDS) { if (typeof s[k] === 'string' && s[k].length <= 4000) out[k] = s[k]; }
      return Object.keys(out).length ? out : null;
    } catch (e) { return null; }
  }
  function saveState(storage, state) {
    try { if (!storage) return false; storage.setItem(STORE, JSON.stringify(state)); return true; } catch (e) { return false; }
  }

  const FIELDS = ['spot', 'year', 'd1', 'iv1', 'd2', 'iv2', 'cur', 'hist'];
  const PRESETS = {
    lesson: { spot: '100', year: '365', d1: '7', iv1: '60', d2: '35', iv2: '40' },
    small: { spot: '250', year: '365', d1: '14', iv1: '32', d2: '42', iv2: '30' },
    trading: { spot: '50', year: '252', d1: '3', iv1: '80', d2: '23', iv2: '45' },
  };
  const EXAMPLE_HISTORY = '24, 26, 25, 31, 28, 35, 42, 38, 30, 27, 29, 33, 45, 52, 36, 31, 28, 26, 30, 34';

  function pct(v, d) {
    const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
    return (v <= -0.5 * Math.pow(10, -d) ? '−' : v >= 0.5 * Math.pow(10, -d) ? '+' : '') + s + '%';
  }
  function num(v, d) { return Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }); }
  function money(v, signed) {
    const s = '$' + num(v, 2);
    if (!signed) return s;
    return v <= -0.005 ? '−' + s : v >= 0.005 ? '+' + s : s;
  }

  function mount(doc, storage) {
    const box = doc.getElementById('iveBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const ids = { spot: 'iveSpot', year: 'iveYear', d1: 'iveD1', iv1: 'iveIv1', d2: 'iveD2', iv2: 'iveIv2', cur: 'iveCur', hist: 'iveHist' };
    const status = f('iveStatus'), out = f('iveResult'), body = f('iveRows'), note = f('iveNote');
    function cell(tr, tag, text) {
      const c = doc.createElement(tag);
      if (tag === 'th') c.scope = 'row';
      c.textContent = text;
      tr.appendChild(c);
    }
    function renderHistory(frontIv) {
      const hs = f('iveHistOut');
      const curText = f('iveCur').value.trim();
      const histText = f('iveHist').value.trim();
      if (!histText && !curText) { hs.textContent = 'Paste past readings of one IV measure to see where a reading sits in its own history.'; return; }
      const cur = curText === '' ? frontIv : parseNumber(curText);
      const parsed = parseReadings(histText);
      if (parsed.error) { hs.textContent = parsed.error; return; }
      const h = history(cur, parsed.values);
      if (h.error) { hs.textContent = h.error; return; }
      const parts = [`${num(cur, 1)}% is above ${h.below} of ${h.count} past readings: IV percentile ${num(h.percentile, 0)}.`];
      parts.push(h.rank == null
        ? 'Every past reading is the same, so IV rank cannot be worked out.'
        : `IV rank ${num(h.rank, 0)} (where it sits between the low of ${num(h.low, 1)}% and the high of ${num(h.high, 1)}%; median ${num(h.median, 1)}%).`);
      if (h.outside) parts.push(`It is ${h.outside} every past reading, so the window does not cover a level like this one.`);
      if (h.rank != null && Math.abs(h.rank - h.percentile) >= 15) parts.push('Rank and percentile disagree a lot here: one extreme reading stretches the range, so rank alone can mislead.');
      parts.push('Neither number says an option is cheap or expensive: that also needs the move you expect, the event calendar and how this IV is measured.');
      hs.textContent = parts.join(' ');
    }
    function render() {
      const raw = {};
      for (const k of FIELDS) raw[k] = f(ids[k]).value;
      const input = {
        spot: parseNumber(raw.spot), year: Number(raw.year), d1: parseNumber(raw.d1), iv1: parseNumber(raw.iv1), d2: parseNumber(raw.d2), iv2: parseNumber(raw.iv2),
      };
      const res = analyse(input);
      body.textContent = '';
      renderHistory(input.iv1);
      const saved = saveState(storage, raw);
      f('iveSaveMsg').textContent = saved ? 'Your numbers are kept in this browser only, so they are here next time.' : 'This browser is not saving data (private mode or storage blocked); your numbers last for this visit only.';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const unit = input.year === 252 ? 'trading days' : 'days';
      f('iveMove').textContent = '±' + num(res.typical, 2) + '%';
      f('iveMoveSub').textContent = `About ${money(res.typicalCash)} on ${money(input.spot)}. One standard deviation: ±${num(res.eventDay, 2)}%.`;
      f('iveBase').textContent = num(res.base, 1) + '%';
      f('iveBaseSub').textContent = `Ordinary days, from the gap between ${num(input.d1, 0)} and ${num(input.d2, 0)} ${unit}.`;
      f('iveDrop').textContent = (res.ivDrop >= 0.05 ? '−' : res.ivDrop <= -0.05 ? '+' : '') + num(res.ivDrop, 1) + ' pts';
      f('iveDropSub').textContent = `Front IV ${num(input.iv1, 1)}% → about ${num(res.base, 1)}% the day after, if the base holds.`;
      f('iveStr').textContent = money(res.straddle);
      f('iveStrSub').textContent = `At-the-money call ${money(res.call)} + put ${money(res.put)} per share (${num(res.straddlePct, 2)}% of the price).`;
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.step === 1 || r.step === -1) tr.className = 'lesson-yours';
        cell(tr, 'th', r.step === 0 ? 'None' : pct(r.move, 1));
        cell(tr, 'td', money(r.price));
        cell(tr, 'td', money(r.straddle, true));
        cell(tr, 'td', money(r.call, true));
        body.appendChild(tr);
      }
      const msg = [];
      if (res.rows.length < MOVE_STEPS.length) msg.push('Downside scenarios implying a price of zero or less are omitted because the option-pricing model requires a positive underlying price.');
      const be = res.straddleBreakeven;
      if (be.up != null && be.down != null) msg.push(`Bought the day before and sold the day after, the straddle needs a move beyond about ${pct(be.up, 2)} or ${pct(be.down, 2)} just to get its money back; with no move it loses ${money(res.straddle - res.noMoveStraddle)} per share (${money((res.straddle - res.noMoveStraddle) * 100)} per 100-share contract) as the event premium leaves.`);
      if (res.callBreakeven != null) msg.push(`The call alone needs a rise of about ${pct(res.callBreakeven, 2)} to break even. A smaller rise still loses money, as in the lesson’s worked example: the fall in implied volatility and the lost day outweigh the move.`);
      if (res.ivDrop < 3) msg.push('The event adds little to the front IV here, so most of its value is ordinary time and volatility.');
      if (input.d1 === 1) msg.push('The front option expires on the day of the event, so the day after only its intrinsic value is left.');
      msg.push('Sellers of the straddle have the mirror image: they keep the premium on small moves but lose more than the typical move suggests when the stock gaps far, since real event moves have fatter tails than this normal-curve estimate.');
      note.textContent = msg.join(' ');
    }
    box.addEventListener('input', render);
    box.addEventListener('change', render);
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    box.querySelectorAll('[data-ive-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-ive-preset')];
        for (const k of Object.keys(p)) f(ids[k]).value = p[k];
        render();
      });
    });
    f('iveHistExample').addEventListener('click', () => { f('iveHist').value = EXAMPLE_HISTORY; f('iveCur').value = '38'; render(); });
    f('iveHistClear').addEventListener('click', () => { f('iveHist').value = ''; f('iveCur').value = ''; render(); });
    const saved = loadState(storage);
    if (saved) for (const k of Object.keys(saved)) { if (k === 'year' && saved[k] !== '365' && saved[k] !== '252') continue; f(ids[k]).value = saved[k]; }
    render();
  }

  if (typeof document !== 'undefined') {
    const go = () => { let s = null; try { s = window.localStorage; } catch (e) { s = null; } mount(document, s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  }

  return { normCdf, bs, validate, analyse, parseNumber, parseReadings, history, loadState, saveState, PRESETS, EXAMPLE_HISTORY, STORE, MOVE_STEPS };
});
