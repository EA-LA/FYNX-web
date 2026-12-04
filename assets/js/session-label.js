/* FYNX opening drive vs balance day session labeller (site-qa run 135).
 * One fixed, written rule applied to the reader's own hypothetical (or historical)
 * numbers, using only what was known at the checkpoint:
 *   Opening range high H, low L (H > L > 0), width R = H - L.
 *   At the checkpoint: session high SH >= H, session low SL <= L (SL > 0),
 *   last price P with SL <= P <= SH. Extension threshold k (multiples of R), T = k x R.
 *   Beyond the high  up = SH - H;  beyond the low dn = L - SL.
 *   "Outside" means strictly beyond the edge (P > H or P < L); P on an edge is inside.
 *   Labels:
 *     neither side traded       -> balance-inside   (balance so far)
 *     both sides traded, inside -> balance-two-sided
 *     both sides traded, outside-> ambiguous
 *     one side, back inside     -> failed-up / failed-down (leans balance, not proven)
 *     one side, outside, ext>=T -> drive-up / drive-down
 *     one side, outside, ext< T -> ambiguous (holding outside, not extended enough)
 *   Position of P in the range = (P - L) / R x 100 (below 0 or above 100 when outside).
 *   Assumed entries (for the "cost of any assumed entries"): a long at H when the high
 *   broke and a short at L when the low broke, no stop, marked at P:
 *     long points = P - H, short points = L - P, $ = points x V - round-trip cost C.
 * Nothing here is a quote or a signal. The session log is kept only in this browser.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxSessionLabel = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const clean = (v) => Math.round(v * 1e8) / 1e8 || 0;
  const STORE = 'fynx-session-label-log-v1';
  const MAX_LOG = 50;
  const GROUPS = { 'drive-up': 'drive', 'drive-down': 'drive', 'balance-inside': 'balance', 'balance-two-sided': 'balance', 'failed-up': 'failed', 'failed-down': 'failed', ambiguous: 'ambiguous' };
  const NAMES = {
    'drive-up': 'Opening drive up',
    'drive-down': 'Opening drive down',
    'balance-inside': 'Balance so far (inside the range)',
    'balance-two-sided': 'Balance: both sides tested',
    'failed-up': 'Failed break above, back inside',
    'failed-down': 'Failed break below, back inside',
    ambiguous: 'Ambiguous: record it as such',
  };

  function validate(input) {
    const { minutes, checkpoint, high, low, sessionHigh, sessionLow, last, k, pointValue, cost } = input;
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 240) return 'Enter the opening interval as whole minutes from 1 to 240.';
    if (!Number.isInteger(checkpoint) || checkpoint <= minutes || checkpoint > 1440) return 'Enter the checkpoint as whole minutes after the open, later than the opening interval (up to 1440).';
    if (!Number.isFinite(high) || high <= 0 || high > 1e9) return 'Enter the opening range high as a price above 0.';
    if (!Number.isFinite(low) || low <= 0 || low > 1e9) return 'Enter the opening range low as a price above 0.';
    if (!(high > low) || clean(high - low) === 0) return 'The opening range high must be above its low.';
    if (!Number.isFinite(sessionHigh) || sessionHigh > 1e9) return 'Enter the session high at the checkpoint.';
    if (!Number.isFinite(sessionLow) || sessionLow <= 0) return 'Enter the session low at the checkpoint as a price above 0.';
    if (sessionHigh < high) return 'The session high at the checkpoint cannot be below the opening range high (it includes the opening range).';
    if (sessionLow > low) return 'The session low at the checkpoint cannot be above the opening range low (it includes the opening range).';
    if (!Number.isFinite(last) || last < sessionLow || last > sessionHigh) return 'The last price must be between the session low and high.';
    if (!Number.isFinite(k) || k <= 0 || k > 10) return 'Enter the extension needed for a drive as a multiple of the opening range, above 0 and up to 10.';
    if (!Number.isFinite(pointValue) || pointValue <= 0 || pointValue > 1e7) return 'Enter the $ value of a 1-point move above 0 (1 for shares or an ETF).';
    if (!Number.isFinite(cost) || cost < 0 || cost > 1e7) return 'Enter a round-trip cost of 0 or more, or leave it blank.';
    return '';
  }

  function classify(input) {
    const error = validate(input);
    if (error) return { error };
    const { high: H, low: L, sessionHigh: SH, sessionLow: SL, last: P, k, pointValue: V, cost: C } = input;
    const width = clean(H - L);
    const threshold = clean(k * width);
    const up = clean(SH - H);
    const dn = clean(L - SL);
    const above = clean(P - H) > 0;
    const below = clean(L - P) > 0;
    let label;
    if (up === 0 && dn === 0) label = 'balance-inside';
    else if (up > 0 && dn > 0) label = above || below ? 'ambiguous' : 'balance-two-sided';
    else if (up > 0) label = !above ? 'failed-up' : up >= threshold - 1e-9 ? 'drive-up' : 'ambiguous';
    else label = !below ? 'failed-down' : dn >= threshold - 1e-9 ? 'drive-down' : 'ambiguous';
    const entry = (dir) => {
      const points = clean(dir === 'long' ? P - H : L - P);
      return { dir, price: dir === 'long' ? H : L, points, dollars: clean(points * V - C) };
    };
    const entries = [];
    if (up > 0) entries.push(entry('long'));
    if (dn > 0) entries.push(entry('short'));
    return {
      label,
      group: GROUPS[label],
      name: NAMES[label],
      width,
      threshold,
      up, dn,
      upX: clean(up / width),
      dnX: clean(dn / width),
      spanX: clean((SH - SL) / width),
      position: clean(((P - L) / width) * 100),
      entries,
      entriesTotal: clean(entries.reduce((s, e) => s + e.dollars, 0)),
    };
  }

  // Why the label, and what would change it, in plain words.
  function explain(input, r, p) {
    const T = p(input.high + r.threshold), Tl = p(input.low - r.threshold);
    switch (r.label) {
      case 'balance-inside':
        return `Neither side of the ${p(input.low)} to ${p(input.high)} range has traded by the checkpoint. Your rule calls it a drive only if price later holds beyond ${T} or ${Tl}.`;
      case 'balance-two-sided':
        return `Price traded above ${p(input.high)} and below ${p(input.low)} and is back inside: two-sided trade. A later hold beyond either edge by ${num(r.threshold)} points would change the picture.`;
      case 'failed-up':
        return `Price broke above ${p(input.high)} by ${num(r.up)} points and is back inside the range. That weakens a simple breakout reading, but on its own it does not prove the rest of the day stays balanced.`;
      case 'failed-down':
        return `Price broke below ${p(input.low)} by ${num(r.dn)} points and is back inside the range. That weakens a simple breakdown reading, but on its own it does not prove the rest of the day stays balanced.`;
      case 'drive-up':
        return `Price is holding above ${p(input.high)} and has reached ${num(r.upX)}x the range beyond it (your rule needs ${num(input.k)}x, to ${T}) without trading below ${p(input.low)}. The label is invalidated if price trades back below ${p(input.high)}.`;
      case 'drive-down':
        return `Price is holding below ${p(input.low)} and has reached ${num(r.dnX)}x the range beyond it (your rule needs ${num(input.k)}x, to ${Tl}) without trading above ${p(input.high)}. The label is invalidated if price trades back above ${p(input.low)}.`;
      default:
        if (r.up > 0 && r.dn > 0) return 'Both sides of the range traded and price is now outside it: neither a clean drive nor balance under your rule. Count it as ambiguous instead of picking the label that fits a story.';
        return `Price is outside the range but has only reached ${num(Math.max(r.upX, r.dnX))}x the range beyond it; your rule needs ${num(input.k)}x. Count it as ambiguous rather than calling it early.`;
    }
  }

  function ruleKey(e) { return `${e.minutes}|${e.checkpoint}|${e.k}`; }
  function summarise(log) {
    const counts = { drive: 0, balance: 0, failed: 0, ambiguous: 0 };
    let entriesTotal = 0;
    for (const e of log) { counts[GROUPS[e.label]] = (counts[GROUPS[e.label]] || 0) + 1; entriesTotal = clean(entriesTotal + (e.entriesTotal || 0)); }
    const rules = [...new Set(log.map(ruleKey))];
    return { n: log.length, counts, entriesTotal, rules, mixed: rules.length > 1 };
  }

  function toCSV(log) {
    const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
    const rows = [['session', 'opening_minutes', 'checkpoint_minutes', 'drive_multiple', 'range_high', 'range_low', 'session_high', 'session_low', 'last', 'label', 'assumed_entries_usd']];
    for (const e of log) rows.push([q(e.note || ''), e.minutes, e.checkpoint, e.k, e.high, e.low, e.sessionHigh, e.sessionLow, e.last, q(NAMES[e.label]), e.entriesTotal]);
    return rows.map((r) => r.join(',')).join('\n');
  }

  function parseNumber(text) {
    const raw = String(text == null ? '' : text).trim();
    const value = raw.startsWith('$') ? raw.slice(1).trim() : raw;
    if (!/^(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(value)) return NaN;
    return Number(value.replace(/,/g, ''));
  }
  function parseOptional(text, fallback) {
    return String(text == null ? '' : text).trim() === '' ? fallback : parseNumber(text);
  }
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
    const s = a.toLocaleString('en-US', { minimumFractionDigits: a >= 100000 ? 0 : 2, maximumFractionDigits: a >= 100000 ? 0 : 2 });
    return (v < -0.004 ? '−$' : v > 0.004 ? '+$' : '$') + s;
  }
  function num(v, d = 2) { return (+v.toFixed(8)).toLocaleString('en-US', { maximumFractionDigits: d }); }
  const signed = (v, d) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });

  function loadLog(storage) {
    try {
      const raw = storage && storage.getItem(STORE);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list.filter((e) => e && NAMES[e.label]).slice(-MAX_LOG) : [];
    } catch (e) { return []; }
  }
  function saveLog(storage, log) {
    try { if (!storage) return false; storage.setItem(STORE, JSON.stringify(log.slice(-MAX_LOG))); return true; } catch (e) { return false; }
  }

  function mount(doc, storage) {
    const box = doc.getElementById('odbBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('odbStatus'), out = f('odbResult');
    let log = loadLog(storage);
    let current = null;
    const read = () => ({
      minutes: parseNumber(f('odbMinutes').value),
      checkpoint: parseNumber(f('odbCheckpoint').value),
      high: parseNumber(f('odbHigh').value),
      low: parseNumber(f('odbLow').value),
      sessionHigh: parseNumber(f('odbSessHigh').value),
      sessionLow: parseNumber(f('odbSessLow').value),
      last: parseNumber(f('odbLast').value),
      k: parseNumber(f('odbK').value),
      pointValue: parseOptional(f('odbPoint').value, 1),
      cost: parseOptional(f('odbCost').value, 0),
    });
    const cell = (tr, tag, text, scope) => { const c = doc.createElement(tag); if (scope) c.scope = scope; c.textContent = text; tr.appendChild(c); };

    function renderLog() {
      const body = f('odbLogBody'), sum = f('odbLogSummary');
      body.textContent = '';
      f('odbLogWrap').hidden = log.length === 0;
      f('odbUndo').disabled = log.length === 0;
      f('odbClear').disabled = log.length === 0;
      f('odbCopy').disabled = log.length === 0;
      log.forEach((e, i) => {
        const tr = doc.createElement('tr');
        cell(tr, 'th', `${i + 1}. ${e.note || 'Session'}`, 'row');
        cell(tr, 'td', NAMES[e.label]);
        cell(tr, 'td', `${num(e.upX)}x / ${num(e.dnX)}x`);
        cell(tr, 'td', e.hasEntries ? money(e.entriesTotal) : '—');
        body.appendChild(tr);
      });
      if (!log.length) { sum.textContent = 'No sessions saved yet. The lesson asks for ten, labelled with one fixed rule.'; return; }
      const s = summarise(log);
      const pct = (n) => `${Math.round((n / s.n) * 100)}%`;
      const parts = [`${s.n} of 10 sessions labelled${s.n >= 10 ? ' — the practice set is complete' : ''}. Drive ${s.counts.drive}, balance ${s.counts.balance}, failed break ${s.counts.failed}, ambiguous ${s.counts.ambiguous} (${pct(s.counts.ambiguous)}).`];
      if (log.some((e) => e.hasEntries)) parts.push(`Assumed entries at the first break, after costs and marked at each checkpoint: ${money(s.entriesTotal)} in total.`);
      if (s.mixed) parts.push(`Warning: this log mixes ${s.rules.length} different rules (opening interval, checkpoint or drive multiple). Compare sessions only under one rule, or clear the log and start again.`);
      sum.textContent = parts.join(' ');
    }

    function render() {
      const input = read();
      const res = classify(input);
      current = null;
      f('odbAdd').disabled = !!res.error;
      if (res.error) { status.textContent = res.error; status.hidden = false; out.hidden = true; return; }
      status.hidden = true; out.hidden = false;
      current = { input, res };
      const d = decimalsOf(f('odbHigh').value, f('odbLow').value, f('odbSessHigh').value, f('odbSessLow').value, f('odbLast').value);
      const p = (v) => v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
      f('odbLabel').textContent = res.name;
      f('odbLabel').setAttribute('data-group', res.group);
      f('odbLabelSub').textContent = `Rule: first ${input.minutes} minutes, checked ${input.checkpoint} minutes after the open; a drive needs ${num(input.k)}x the range beyond one edge.`;
      f('odbRange').textContent = `${p(res.width)} points`;
      f('odbRangeSub').textContent = `${p(input.low)} to ${p(input.high)}; whole session so far spans ${num(res.spanX)}x the range.`;
      f('odbUp').textContent = res.up > 0 ? `${p(res.up)} pts (${num(res.upX)}x)` : 'Not traded';
      f('odbUpSub').textContent = `Drive threshold ${p(res.threshold)} points, at ${p(input.high + res.threshold)}.`;
      f('odbDn').textContent = res.dn > 0 ? `${p(res.dn)} pts (${num(res.dnX)}x)` : 'Not traded';
      f('odbDnSub').textContent = `Drive threshold ${p(res.threshold)} points, at ${p(input.low - res.threshold)}.`;
      f('odbPos').textContent = `${num(res.position, 0)}% of the range`;
      f('odbPosSub').textContent = res.position > 100 ? 'Above the range high.' : res.position < 0 ? 'Below the range low.' : '0% = range low, 100% = range high.';
      const eb = f('odbEntries');
      eb.textContent = '';
      if (!res.entries.length) {
        const tr = doc.createElement('tr');
        cell(tr, 'th', 'No break yet', 'row'); cell(tr, 'td', '—'); cell(tr, 'td', '—'); cell(tr, 'td', '—');
        eb.appendChild(tr);
      }
      for (const e of res.entries) {
        const tr = doc.createElement('tr');
        cell(tr, 'th', e.dir === 'long' ? 'Long at the high' : 'Short at the low', 'row');
        cell(tr, 'td', p(e.price));
        cell(tr, 'td', signed(e.points, d));
        cell(tr, 'td', money(e.dollars));
        eb.appendChild(tr);
      }
      f('odbNote').textContent = explain(input, res, p);
    }

    function add() {
      if (!current) return;
      const { input, res } = current;
      const note = String(f('odbSession').value || '').trim().slice(0, 40);
      log.push({ note, minutes: input.minutes, checkpoint: input.checkpoint, k: input.k, high: input.high, low: input.low, sessionHigh: input.sessionHigh, sessionLow: input.sessionLow, last: input.last, label: res.label, upX: res.upX, dnX: res.dnX, hasEntries: res.entries.length > 0, entriesTotal: res.entriesTotal });
      if (log.length > MAX_LOG) log = log.slice(-MAX_LOG);
      const saved = saveLog(storage, log);
      f('odbSaveMsg').textContent = saved ? `Saved session ${log.length} in this browser.` : 'Added for this visit only: this browser is not saving data (private mode or storage blocked).';
      f('odbSession').value = '';
      renderLog();
    }

    box.addEventListener('input', (e) => { if (e.target.id !== 'odbSession') render(); });
    box.addEventListener('change', (e) => { if (e.target.id !== 'odbSession') render(); });
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    f('odbAdd').addEventListener('click', add);
    f('odbUndo').addEventListener('click', () => { log.pop(); const saved = saveLog(storage, log); f('odbSaveMsg').textContent = saved ? 'Removed the last session.' : 'Removed for this visit only: browser storage could not be updated.'; renderLog(); });
    f('odbClear').addEventListener('click', () => {
      if (typeof confirm === 'function' && !confirm('Clear all saved sessions from this browser?')) return;
      log = []; const saved = saveLog(storage, log); f('odbSaveMsg').textContent = saved ? 'Log cleared.' : 'Cleared for this visit only: browser storage could not be updated.'; renderLog();
    });
    f('odbCopy').addEventListener('click', () => {
      const csv = toCSV(log);
      const done = () => { f('odbSaveMsg').textContent = `Copied ${log.length} session${log.length === 1 ? '' : 's'} as CSV.`; };
      const fail = () => { f('odbSaveMsg').textContent = 'Could not copy here. Select the table and copy it instead.'; };
      try { if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(csv).then(done, fail); else fail(); } catch (e) { fail(); }
    });
    box.querySelectorAll('[data-odb-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const [high, low, sh, sl, last] = btn.getAttribute('data-odb-preset').split('|');
        f('odbHigh').value = high; f('odbLow').value = low; f('odbSessHigh').value = sh; f('odbSessLow').value = sl; f('odbLast').value = last;
        render();
      });
    });
    render();
    renderLog();
  }

  if (typeof document !== 'undefined') {
    const go = () => { let s = null; try { s = window.localStorage; } catch (e) { s = null; } mount(document, s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  }

  return { STORE, MAX_LOG, NAMES, GROUPS, validate, classify, explain, summarise, toCSV, parseNumber, parseOptional, decimalsOf, money, loadLog, saveLog };
});
