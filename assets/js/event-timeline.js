/* FYNX "Event-Day Positioning" box (site-qa run 153).
 * The reader enters an event-day timeline: one checkpoint per line as a label (such as
 * "Statement" or "Press conference") and an index level. Row 1 is the level before the
 * event. The box works out:
 *   The move at each checkpoint since the previous one and since before the event
 *     (points and percent).
 *   The first reaction (row 2 versus row 1), the largest move from before the event, and
 *     the move at the last row, with how much of the first reaction was kept
 *     (last move / first move): continued (> 100%), partly faded (0-100%), back to the
 *     pre-event level (0) or reversed (< 0, the other side of the pre-event level).
 *   Where the move turned (a checkpoint step in the opposite direction to the previous
 *     non-zero step) and where it crossed the pre-event level.
 *   Three plans measured at the last row: follow the first reaction from row 2, wait
 *     until a chosen row and follow the move from before the event as it stands there,
 *     or stay out. For each: result in points (and money if a value per point is
 *     entered) and the worst checkpoint against the position.
 * Checkpoints are snapshots: prices between them can move further, so a stop could be
 * hit even if no checkpoint shows it. Examples are made up. Inputs stay in this browser
 * (localStorage), never in the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxEventTimeline = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-event-timeline-v1';
  const MAX_ROWS = 20;
  const LEVEL_LIMIT = 1e7;
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  function parseNumber(text) {
    const s = String(text == null ? '' : text).replace(/−/g, '-').replace(/\s+/g, '').replace(/^\$/, '');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }
  const decimalsOf = (token) => {
    const m = /\.(\d+)$/.exec(String(token));
    return m ? m[1].length : 0;
  };

  // One checkpoint per line: [label] level. The level is the last part; 4,985.50 is read
  // as one number. Lines starting with # are ignored.
  function parseRows(text) {
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    const rows = [];
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].trim();
      if (!raw || raw.startsWith('#')) continue;
      let s = raw;
      while (/(\d),(\d{3})(?!\d)/.test(s)) s = s.replace(/(\d),(\d{3})(?!\d)/, '$1$2');
      const parts = s.split(/[\s,;]+/).filter(Boolean);
      const line = i + 1;
      const levelText = parts[parts.length - 1].replace(/^\$/, '');
      const level = parseNumber(levelText);
      if (!Number.isFinite(level) || level <= 0 || level > LEVEL_LIMIT) {
        return { error: `Line ${line}: end the line with the index level, a number above 0 (for example “Statement 5004”).` };
      }
      if (rows.length >= MAX_ROWS) return { error: `Enter at most ${MAX_ROWS} checkpoints.` };
      const label = parts.slice(0, -1).join(' ').slice(0, 24) || `Row ${rows.length + 1}`;
      rows.push({ label, level, dp: decimalsOf(levelText) });
    }
    if (rows.length < 3) return { error: 'Enter at least three checkpoints: the level before the event, the first reaction and at least one later level.' };
    return { rows };
  }

  const sign = (v) => (Math.abs(v) < 1e-12 ? 0 : v > 0 ? 1 : -1);

  // A plan enters at row `entry` (1-based) in direction `dir` (+1 long, -1 short) and is
  // measured at the last row. Worst = most negative result at any later checkpoint.
  function plan(rows, entry, dir, value) {
    const n = rows.length;
    if (!dir) return { entry, dir: 0, points: 0, money: value ? 0 : null, worst: 0, worstRow: null };
    if (entry >= n) return { entry, dir, atEnd: true, points: 0, money: value ? 0 : null, worst: 0, worstRow: null };
    const start = rows[entry - 1].level;
    let worst = 0, worstRow = null;
    for (let i = entry; i < n; i++) {
      const r = clean(dir * (rows[i].level - start));
      if (r < worst) { worst = r; worstRow = i + 1; }
    }
    const points = clean(dir * (rows[n - 1].level - start));
    return { entry, dir, points, money: value ? clean(points * value) : null, worst, worstRow, worstMoney: value ? clean(worst * value) : null };
  }

  function analyse(input) {
    const parsed = parseRows(input.text);
    if (parsed.error) return { error: parsed.error };
    const rows = parsed.rows;
    const n = rows.length;
    const wait = Number(input.wait);
    if (!Number.isInteger(wait) || wait < 3 || wait > n) return { error: `Choose a row to wait for between row 3 and row ${n}.` };
    let value = null;
    if (input.value != null && String(input.value).trim() !== '') {
      value = parseNumber(String(input.value).replace(/,/g, ''));
      if (!Number.isFinite(value) || value <= 0 || value > 1e9) return { error: 'The money per index point must be a number above 0, or left blank to see points only.' };
    }
    const base = rows[0].level;
    const steps = rows.map((r, i) => (i === 0 ? null : clean(r.level - rows[i - 1].level)));
    const from = rows.map((r) => clean(r.level - base));
    const pct = from.map((v) => clean((v / base) * 100));
    const first = from[1];
    const last = from[n - 1];
    let largest = 1;
    for (let i = 1; i < n; i++) if (Math.abs(from[i]) > Math.abs(from[largest]) + 1e-12) largest = i;
    // Turns: a step against the previous non-zero step.
    const turns = [];
    let prev = 0;
    for (let i = 1; i < n; i++) {
      const s = sign(steps[i]);
      if (s && prev && s !== prev) turns.push(i + 1);
      if (s) prev = s;
    }
    // Crossings of the pre-event level (a move from one side to the other side).
    const crosses = [];
    let side = 0;
    for (let i = 1; i < n; i++) {
      const s = sign(from[i]);
      if (s && side && s !== side) crosses.push(i + 1);
      if (s) side = s;
    }
    let outcome, kept = null;
    if (!sign(first)) outcome = 'none';
    else {
      kept = clean((last / first) * 100);
      if (!sign(last)) outcome = 'flat';
      else if (sign(last) !== sign(first)) outcome = 'reversed';
      else if (Math.abs(last) > Math.abs(first) + 1e-12) outcome = 'continued';
      else outcome = 'faded';
    }
    const dp = Math.min(4, rows.reduce((m, r) => Math.max(m, r.dp), 0));
    return {
      rows, n, wait, value, dp, steps, from, pct, first, last, largest: largest + 1, turns, crosses, outcome, kept,
      plans: {
        first: plan(rows, 2, sign(first), value),
        wait: plan(rows, wait, sign(from[wait - 1]), value),
      },
    };
  }

  const num = (v, d) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return (r < 0 ? '−' : '') + Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const signed = (v, d) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return (r > 0 ? '+' : '') + num(r, d);
  };
  const money = (v) => {
    const r = Math.abs(v) < 0.005 ? 0 : v;
    const d = Math.abs(Math.abs(r) - Math.round(Math.abs(r))) < 0.005 ? 0 : 2; // whole amounts without .00 so the plans table fits small phones
    return (r < 0 ? '−' : r > 0 ? '+' : '') + Math.abs(r).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const pts = (v, d) => `${signed(v, d)} ${Math.abs(v) === 1 ? 'point' : 'points'}`;
  const rowName = (res, i) => {
    const l = res.rows[i - 1].label;
    return l === `Row ${i}` ? `row ${i}` : `row ${i} (${l})`;
  };
  const dirWord = (d) => (d > 0 ? 'long' : d < 0 ? 'short' : 'flat');

  function explain(res) {
    const d = res.dp, parts = [];
    const firstText = `The first reaction, ${rowName(res, 2)}, was ${pts(res.first, d)} (${signed(res.pct[1], 2)}%).`;
    if (res.outcome === 'none') parts.push(`${rowName(res, 2)[0].toUpperCase()}${rowName(res, 2).slice(1)} is level with the pre-event ${num(res.rows[0].level, d)}, so there was no first reaction to follow; by the last row the move from before the event was ${pts(res.last, d)}.`);
    else if (res.outcome === 'continued') parts.push(`${firstText} By the last row the move had grown to ${pts(res.last, d)}: it continued, keeping ${Math.round(res.kept)}% of the first reaction.`);
    else if (res.outcome === 'faded') parts.push(`${firstText} By the last row only ${pts(res.last, d)} was left: it partly faded, keeping ${Math.round(res.kept)}% of the first reaction.`);
    else if (res.outcome === 'flat') parts.push(`${firstText} By the last row the index was back at the pre-event level: the whole first reaction faded.`);
    else parts.push(`${firstText} By the last row it was ${pts(res.last, d)}: it reversed through the pre-event level, so the first move pointed the wrong way for the day.`);
    if (res.largest !== 2 && Math.abs(res.from[res.largest - 1]) > Math.abs(res.first) + 1e-12) parts.push(`The largest move from before the event came at ${rowName(res, res.largest)}: ${pts(res.from[res.largest - 1], d)}, not at the headline.`);
    if (res.turns.length) parts.push(`The move changed direction at ${res.turns.map((i) => rowName(res, i)).join(', ')}${res.crosses.length ? ` and crossed the pre-event level at ${res.crosses.map((i) => rowName(res, i)).join(', ')}` : ''}. These are the points the lesson asks you to mark.`);
    else parts.push('The move kept the same direction at every checkpoint.');
    const F = res.plans.first, W = res.plans.wait;
    if (W.atEnd) parts.push(`Waiting until the last row leaves nothing to measure: by the end it is the same as staying out. Choose an earlier row to compare with following the first reaction${F.dir ? ` (${pts(F.points, d)} at the last row)` : ''}.`);
    else if (F.dir && W.dir) {
      if (F.dir !== W.dir) parts.push(`Following the first reaction meant going ${dirWord(F.dir)} at row 2; by ${rowName(res, res.wait)} the move from before the event pointed the other way, so waiting meant going ${dirWord(W.dir)}.`);
      const better = F.points > W.points + 1e-12 ? 'first' : W.points > F.points + 1e-12 ? 'wait' : 'same';
      if (better === 'same') parts.push(`At the last row both plans end with ${pts(F.points, d)}.`);
      else parts.push(`At the last row, ${better === 'first' ? 'following the first reaction' : `waiting until ${rowName(res, res.wait)}`} did better (${pts(better === 'first' ? F.points : W.points, d)} against ${pts(better === 'first' ? W.points : F.points, d)}).`);
    } else if (!W.dir) parts.push(`At ${rowName(res, res.wait)} the index was back at the pre-event level, so waiting gives no direction to follow: staying out is the plan.`);
    if (F.worst < 0 || W.worst < 0) parts.push('The worst checkpoint shows how far a plan went against you before the end; prices between checkpoints can go further, so a stop placed inside that distance could have been hit.');
    parts.push('One event day shows one path, not what the next release will do.');
    return parts.join(' ');
  }

  const PRESETS = {
    lesson: { text: 'Before the release 5000\nRate decision 5006\nProjections 4984\nPress conference 4972\nClose 4979', wait: 4, value: '' },
    reverse: { text: 'Before 4200\nStatement 4231\n+15 min 4238\nPress conference 4214\nQ&A 4192\nClose 4186', wait: 4, value: '50' },
    continue: { text: 'Before 18000\nRelease 17944\n+30 min 17912\nMidday 17930\nClose 17861', wait: 3, value: '' },
  };

  function mount(doc) {
    const box = doc.getElementById('edBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const text = f('edRows'), sel = f('edWait'), valueIn = f('edValue');
    const status = f('edStatus'), out = f('edResult'), body = f('edBody'), pbody = f('edPlanBody'), note = f('edNote'), count = f('edCount');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    let want = PRESETS.lesson.wait;
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        if (typeof saved.text === 'string' && saved.text.length <= 2000) text.value = saved.text;
        if (typeof saved.value === 'string' && saved.value.length <= 20) valueIn.value = saved.value;
        if (Number.isInteger(saved.wait) && saved.wait >= 3 && saved.wait <= MAX_ROWS) want = saved.wait;
      }
    } catch (e) { /* ignore unreadable saved values */ }

    function fillWait(rows) {
      const n = rows ? rows.length : 0;
      sel.textContent = '';
      for (let i = 3; i <= Math.max(n, 3); i++) {
        const o = doc.createElement('option');
        o.value = String(i);
        o.textContent = n ? `Row ${i}: ${rows[i - 1].label === `Row ${i}` ? num(rows[i - 1].level, rows[i - 1].dp) : rows[i - 1].label}` : 'Row 3';
        sel.appendChild(o);
      }
      sel.value = String(Math.min(Math.max(3, want), Math.max(n, 3)));
    }
    function save() {
      if (!storage) return;
      try { storage.setItem(STORE, JSON.stringify({ text: text.value.slice(0, 2000), value: valueIn.value.slice(0, 20), wait: want })); } catch (e) { /* storage full or blocked */ }
    }
    function cell(tr, content, head) {
      const td = doc.createElement(head ? 'th' : 'td');
      if (head) td.scope = 'row';
      td.textContent = content;
      tr.appendChild(td);
    }
    function render() {
      const parsed = parseRows(text.value);
      fillWait(parsed.rows || null);
      count.textContent = parsed.rows ? `${parsed.rows.length} checkpoints read (up to ${MAX_ROWS}).` : `One checkpoint per line: label, then the index level (up to ${MAX_ROWS}).`;
      const res = analyse({ text: text.value, wait: Number(sel.value), value: valueIn.value });
      body.textContent = '';
      pbody.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const d = res.dp;
      f('edFirst').textContent = signed(res.first, d);
      f('edFirstSub').textContent = `${signed(res.pct[1], 2)}% at row 2`;
      f('edLargest').textContent = signed(res.from[res.largest - 1], d);
      f('edLargestSub').textContent = `${signed(res.pct[res.largest - 1], 2)}% at row ${res.largest}`;
      f('edLast').textContent = signed(res.last, d);
      f('edLastSub').textContent = `${signed(res.pct[res.n - 1], 2)}% at row ${res.n}`;
      const verdict = { none: 'No first move', continued: 'Continued', faded: 'Partly faded', flat: 'Fully faded', reversed: 'Reversed' }[res.outcome];
      f('edKept').textContent = verdict;
      f('edKeptSub').textContent = res.kept == null ? 'row 2 equals row 1' : res.outcome === 'reversed' ? 'ended on the other side of the pre-event level' : `kept ${Math.round(res.kept)}% of the first move`;
      res.rows.forEach((r, i) => {
        const tr = doc.createElement('tr');
        const marks = [];
        if (res.turns.includes(i + 1)) marks.push('turn');
        if (res.crosses.includes(i + 1)) marks.push('crossed');
        if (marks.length) tr.className = 'ed-turn';
        cell(tr, `${i + 1}. ${r.label}${marks.length ? ` (${marks.join(', ')})` : ''}`, true);
        cell(tr, num(r.level, Math.max(d, r.dp)));
        cell(tr, i === 0 ? '—' : signed(res.steps[i], d));
        cell(tr, i === 0 ? '—' : signed(res.from[i], d));
        cell(tr, i === 0 ? '—' : `${signed(res.pct[i], 2)}%`);
        body.appendChild(tr);
      });
      const plans = [
        ['Follow the first reaction', res.plans.first],
        [`Wait until row ${res.wait}`, res.plans.wait],
        ['Stay out', null],
      ];
      for (const [name, p] of plans) {
        const tr = doc.createElement('tr');
        cell(tr, name, true);
        if (!p) { cell(tr, '—'); cell(tr, '0'); cell(tr, '—'); }
        else if (!p.dir) { cell(tr, 'no direction'); cell(tr, '0'); cell(tr, '—'); }
        else if (p.atEnd) { cell(tr, 'enters at the last row'); cell(tr, '0'); cell(tr, '—'); }
        else {
          cell(tr, `${p.dir > 0 ? 'Long' : 'Short'} at row ${p.entry}`);
          cell(tr, signed(p.points, d) + (p.money != null ? ` (${money(p.money)})` : ''));
          cell(tr, p.worstRow ? `${signed(p.worst, d)}${p.worstMoney != null ? ` (${money(p.worstMoney)})` : ''} at row ${p.worstRow}` : 'never against you');
        }
        pbody.appendChild(tr);
      }
      note.textContent = explain(res);
    }
    function update(e) {
      if (e && e.target === sel) want = Number(sel.value) || 3;
      render();
      save();
    }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-ed-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-ed-preset')];
        if (!p) return;
        text.value = p.text;
        valueIn.value = p.value;
        want = p.wait;
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { PRESETS, MAX_ROWS, parseNumber, parseRows, plan, analyse, explain, num };
});
