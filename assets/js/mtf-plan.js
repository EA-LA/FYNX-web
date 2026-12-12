/* FYNX "Top-Down Multi-Timeframe Setup" box (site-qa run 155).
 * The reader enters one forex trade plan (direction, entry, stop at the invalidation level,
 * target), the daily (D1) range it sits in, the daily bias, and the average true range (ATR,
 * in pips) of the three charts the lesson uses: D1 for context, H1 for structure and M15 for
 * the trigger.
 * The box works out:
 *   Risk and reward in pips and the reward-to-risk ratio.
 *   The stop and the target as multiples of each timeframe's ATR. A stop smaller than the
 *     chosen multiple of the M15 ATR sits inside ordinary trigger-chart noise; a target larger
 *     than the chosen multiple of the D1 ATR needs more than a typical day's range.
 *   Where the entry sits in the daily range (0% = range low, 100% = range high) and the room
 *     to the daily range edge in the trade's direction. When the target lies past that edge,
 *     the higher-timeframe level stands between entry and target, so the reward to the edge
 *     (in R) is shown too.
 *   Whether the trade runs with or against the daily bias (the lesson: an hourly rise can
 *     sit inside a daily downtrend; the holding period decides which idea is being tested).
 * Examples are made up. Inputs stay in this browser (localStorage), never in the address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxMtfPlan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-mtf-plan-v1';
  const LIMIT = 1e7;
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  function parseNumber(text) {
    let s = String(text == null ? '' : text).replace(/−/g, '-').replace(/\s+/g, '');
    while (/(\d),(\d{3})(?!\d)/.test(s)) s = s.replace(/(\d),(\d{3})(?!\d)/, '$1$2');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }

  const PIP_SIZES = { '0.0001': 0.0001, '0.01': 0.01 };
  const TIMEFRAMES = [
    { key: 'atrD1', label: 'D1', job: 'context' },
    { key: 'atrH1', label: 'H1', job: 'structure' },
    { key: 'atrM15', label: 'M15', job: 'trigger' },
  ];

  // input: { side: 'long'|'short', pip: '0.0001'|'0.01', bias: 'up'|'down'|'range',
  //          entry, stop, target, high, low, atrD1, atrH1, atrM15, minStop, maxTarget }
  function analyse(input) {
    const raw = input || {};
    const side = raw.side === 'short' ? 'short' : 'long';
    const dir = side === 'long' ? 1 : -1;
    const pip = PIP_SIZES[String(raw.pip)] || 0.0001;
    const bias = raw.bias === 'down' || raw.bias === 'range' ? raw.bias : 'up';
    const num = {};
    const names = { entry: 'Entry', stop: 'Stop', target: 'Target', high: 'Daily range high', low: 'Daily range low', atrD1: 'D1 ATR', atrH1: 'H1 ATR', atrM15: 'M15 ATR' };
    for (const k of Object.keys(names)) {
      const v = parseNumber(raw[k]);
      if (!Number.isFinite(v) || v <= 0 || v > LIMIT) return { error: `${names[k]}: enter a number above 0.` };
      num[k] = v;
    }
    const minStop = String(raw.minStop == null ? '' : raw.minStop).trim() === '' ? 1 : parseNumber(raw.minStop);
    const maxTarget = String(raw.maxTarget == null ? '' : raw.maxTarget).trim() === '' ? 1 : parseNumber(raw.maxTarget);
    if (!Number.isFinite(minStop) || minStop < 0 || minStop > 100) return { error: 'Smallest stop: enter a multiple from 0 to 100.' };
    if (!Number.isFinite(maxTarget) || maxTarget <= 0 || maxTarget > 100) return { error: 'Largest target: enter a multiple above 0 and up to 100.' };
    const { entry, stop, target, high, low } = num;
    if (high <= low) return { error: 'Daily range high must be above the daily range low.' };
    if (side === 'long' && !(stop < entry && target > entry)) return { error: 'For a long, the stop must be below the entry and the target above it.' };
    if (side === 'short' && !(stop > entry && target < entry)) return { error: 'For a short, the stop must be above the entry and the target below it.' };

    const pips = (a, b) => clean(Math.abs(a - b) / pip);
    const risk = pips(entry, stop);
    const reward = pips(entry, target);
    const rr = clean(reward / risk);
    const rows = TIMEFRAMES.map((tf) => {
      const atr = num[tf.key];
      return { label: tf.label, job: tf.job, atr, stopX: clean(risk / atr), targetX: clean(reward / atr) };
    });
    const m15 = rows[2], d1 = rows[0];
    const stopTight = minStop > 0 && m15.stopX < minStop;
    const targetFar = d1.targetX > maxTarget;

    // Position in the daily range and room to the edge the trade is heading towards.
    const pos = clean((entry - low) / (high - low) * 100);
    const edge = dir > 0 ? high : low;
    const beyond = dir > 0 ? entry >= high : entry <= low;
    let room = null, roomR = null, pastEdge = false;
    if (!beyond) {
      room = pips(entry, edge);
      roomR = clean(room / risk);
      pastEdge = dir > 0 ? target > edge : target < edge;
    }
    const align = bias === 'range' ? 'range' : (bias === 'up') === (dir > 0) ? 'with' : 'against';
    const issues = (stopTight ? 1 : 0) + (targetFar ? 1 : 0) + (pastEdge ? 1 : 0);
    return { side, dir, pip, bias, align, entry, stop, target, high, low, edge, risk, reward, rr, rows, minStop, maxTarget, stopTight, targetFar, pos, beyond, room, roomR, pastEdge, issues };
  }

  const fmt = (v, dp) => {
    const s = Math.abs(Number(v)).toFixed(dp);
    const [int, dec] = s.split('.');
    const body = int.replace(/\B(?=(\d{3})+$)/g, ',') + (dec ? '.' + dec : '');
    return Number(v) < 0 && Number(s) !== 0 ? '−' + body : body;
  };
  const pipText = (v) => `${fmt(v, Number.isInteger(v) ? 0 : 1)} pips`;
  const xText = (v) => `${fmt(v, 2)}×`;

  function reading(r, row) {
    if (row.label === 'M15') {
      if (r.stopTight) return `Stop is ${xText(row.stopX)} the M15 ATR, under your ${fmt(r.minStop, 2)}× floor: one ordinary trigger-chart bar could reach it.`;
      return `Stop is ${xText(row.stopX)} the M15 ATR: wider than a typical trigger-chart bar.`;
    }
    if (row.label === 'H1') return `Stop is ${xText(row.stopX)} and target ${xText(row.targetX)} a typical H1 bar.`;
    if (r.targetFar) return `Target needs ${xText(row.targetX)} the D1 ATR, over your ${fmt(r.maxTarget, 2)}× limit: more than a typical day's range.`;
    return `Target needs ${xText(row.targetX)} the D1 ATR: within a typical day's range.`;
  }

  function targetRangeText(r) {
    if (r.target > r.high) return 'target above the daily range';
    if (r.target < r.low) return 'target below the daily range';
    if (r.target === r.high) return 'target at the daily range high';
    if (r.target === r.low) return 'target at the daily range low';
    return 'target inside the daily range';
  }

  function rangeText(r) {
    const where = r.side === 'long' ? 'range high' : 'range low';
    if (r.beyond) return `Entry is ${r.entry === r.edge ? 'at' : 'already past'} the daily ${where}, so no daily range edge stands before the target.`;
    if (r.pastEdge) return `Target is past the daily ${where}: that level sits ${pipText(r.room)} away (${fmt(r.roomR, 2)}R) and may stop the move first.`;
    return `Room to the daily ${where}: ${pipText(r.room)} (${fmt(r.roomR, 2)}R), ${r.target === r.edge ? 'at' : 'beyond'} the target.`;
  }

  function explain(r) {
    const parts = [];
    if (r.align === 'against') parts.push(`This ${r.side} runs against the daily ${r.bias}trend. Both can be true at once; decide whether you are testing the shorter-timeframe move or the daily trend, and hold for that timeframe.`);
    else if (r.align === 'range') parts.push('The daily chart is a range, so the range edges matter more than a trend direction.');
    else parts.push(`This ${r.side} runs with the daily ${r.bias}trend. A daily and an hourly breakout can be the same move, so count it as one observation, not two confirmations.`);
    if (!r.issues) parts.push(`The stop and target meet your selected ATR limits; ${targetRangeText(r)}.`);
    else {
      if (r.stopTight) parts.push('Widen the stop to the real invalidation level and size down, or wait for a trigger with clearer structure; do not tighten it just to improve the ratio.');
      if (r.pastEdge) parts.push(`At the daily edge the reward would be ${fmt(r.roomR, 2)}R, not ${fmt(r.rr, 2)}R.`);
      if (r.targetFar) parts.push('Reaching the target likely takes more than a day: check that your holding period allows it.');
    }
    parts.push('Keep the three timeframes fixed before you look at the outcome.');
    return parts.join(' ');
  }

  const PRESETS = {
    fits: { side: 'long', pip: '0.0001', bias: 'up', entry: '1.0850', stop: '1.0830', target: '1.0890', high: '1.0920', low: '1.0780', atrD1: '70', atrH1: '14', atrM15: '6', minStop: '1', maxTarget: '1' },
    tight: { side: 'short', pip: '0.01', bias: 'down', entry: '151.40', stop: '151.48', target: '151.00', high: '152.10', low: '150.20', atrD1: '95', atrH1: '18', atrM15: '9', minStop: '1', maxTarget: '1' },
    edge: { side: 'long', pip: '0.0001', bias: 'down', entry: '1.2700', stop: '1.2675', target: '1.2790', high: '1.2740', low: '1.2600', atrD1: '85', atrH1: '17', atrM15: '7', minStop: '1', maxTarget: '1' },
  };
  const FIELDS = { side: 'mtSide', pip: 'mtPip', bias: 'mtBias', entry: 'mtEntry', stop: 'mtStop', target: 'mtTarget', high: 'mtHigh', low: 'mtLow', atrD1: 'mtAtrD1', atrH1: 'mtAtrH1', atrM15: 'mtAtrM15', minStop: 'mtMinStop', maxTarget: 'mtMaxTarget' };
  const CHOICES = { side: ['long', 'short'], pip: ['0.0001', '0.01'], bias: ['up', 'down', 'range'] };

  function mount(doc) {
    const box = doc.getElementById('mtBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('mtStatus'), out = f('mtResult'), body = f('mtBody'), list = f('mtReadings');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    const read = () => Object.fromEntries(Object.entries(FIELDS).map(([k, id]) => [k, f(id).value]));
    function fill(state) {
      if (!state || typeof state !== 'object') return;
      for (const [k, id] of Object.entries(FIELDS)) {
        const v = state[k];
        if (typeof v !== 'string' || v.length > 20) continue;
        if (CHOICES[k] && CHOICES[k].indexOf(v) === -1) continue;
        f(id).value = v;
      }
    }
    try { fill(storage && JSON.parse(storage.getItem(STORE) || 'null')); } catch (e) { /* ignore unreadable saved values */ }
    function save() {
      if (!storage) return;
      try { storage.setItem(STORE, JSON.stringify(read())); } catch (e) { /* storage full or blocked */ }
    }
    function cell(tr, text, head) {
      const td = doc.createElement(head ? 'th' : 'td');
      if (head) td.scope = 'row';
      td.textContent = text;
      tr.appendChild(td);
    }
    function render() {
      const r = analyse(read());
      body.textContent = '';
      list.textContent = '';
      if (r.error) {
        status.textContent = r.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      f('mtRisk').textContent = pipText(r.risk);
      f('mtRiskSub').textContent = `reward ${pipText(r.reward)}`;
      f('mtRR').textContent = `${fmt(r.rr, 2)}R`;
      f('mtRRSub').textContent = r.pastEdge ? `${fmt(r.roomR, 2)}R to the daily edge` : targetRangeText(r);
      f('mtPos').textContent = `${fmt(Math.max(-999, Math.min(999, r.pos)), 0)}%`;
      f('mtPosSub').textContent = r.beyond ? 'past the daily edge' : `of the daily range (0% = low)`;
      f('mtFit').textContent = r.issues ? `${r.issues} to check` : 'Checks met';
      f('mtFitSub').textContent = r.align === 'against' ? 'against the daily bias' : r.align === 'with' ? 'with the daily bias' : 'daily range';
      for (const row of r.rows) {
        const tr = doc.createElement('tr');
        if ((row.label === 'M15' && r.stopTight) || (row.label === 'D1' && r.targetFar)) tr.className = 'mt-flag';
        cell(tr, `${row.label} (${row.job})`, true);
        cell(tr, pipText(row.atr));
        cell(tr, xText(row.stopX));
        cell(tr, xText(row.targetX));
        body.appendChild(tr);
      }
      for (const text of [...r.rows.slice().reverse().map((row) => `${row.label}: ${reading(r, row)}`), `D1 range: ${rangeText(r)}`]) {
        const li = doc.createElement('li');
        li.textContent = text;
        list.appendChild(li);
      }
      f('mtNote').textContent = explain(r);
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-mt-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-mt-preset')];
        if (!p) return;
        fill(p);
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { PRESETS, parseNumber, analyse, explain, reading, rangeText, targetRangeText, pipText, xText };
});
