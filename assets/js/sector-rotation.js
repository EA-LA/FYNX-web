/* FYNX sector relative strength worksheet (site-qa run 142).
 * "Sector Rotation Playbook" lesson: enter one benchmark and two to four
 * sectors with their total returns over two fixed windows (the second window
 * is optional). It measures each sector against the benchmark as a simple
 * difference in percentage points and as a ratio ((1 + sector) / (1 + benchmark)
 * - 1), ranks them in each window, flags outperformance that was still an
 * absolute loss, and says whether leadership held or changed between windows,
 * which is the lesson's practice task.
 * Pure functions are exported for tests; the widget mounts on #srBox.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxSectorRotation = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'fynx-sector-rotation-v1';
  const MAX = 4;
  const TIE_PP = 0.05; // relative gaps smaller than this are treated as a tie
  const FIELDS = ['b1', 'b2'];
  for (let i = 1; i <= MAX; i += 1) FIELDS.push(`n${i}`, `a${i}`, `c${i}`);

  // Made-up returns, not market data. Order: benchmark w1, w2, then name, w1, w2 per sector.
  const PRESETS = {
    lesson: { label: 'Lesson example: sector −2%, benchmark −5%', v: ['-5', '', 'Sector A', '-2', '', 'Sector B', '-7', '', '', '', '', '', '', ''] },
    flip: { label: 'Leadership flips between windows', v: ['4', '1', 'Sector A', '9', '-3', 'Sector B', '2', '4', 'Sector C', '-1', '2.5', '', '', ''] },
    falling: { label: 'Everything falls', v: ['-8', '-3', 'Sector A', '-4', '-6', 'Sector B', '-10', '-1', 'Sector C', '-6', '-2', '', '', ''] },
  };

  function parseNumber(text) {
    // Allow surrounding whitespace and one trailing percent sign, never embedded separators.
    const s = String(text == null ? '' : text).trim().replace(/\s*%$/, '').replace(/[−–]/g, '-');
    if (!s) return NaN;
    return /^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(s) ? Number(s) : NaN;
  }

  // Raw field text -> { bench: [r1, r2|null], sectors: [{ name, r1, r2|null }], two } or { error }.
  function readInputs(raw) {
    const get = (k) => String(raw[k] == null ? '' : raw[k]).trim();
    const ret = (t, label) => {
      const v = parseNumber(t);
      if (!Number.isFinite(v) || v <= -100 || v > 1000) throw new Error(`Enter ${label} as a percentage above −100 and up to 1000, for example −2 or 3.5.`);
      return v;
    };
    try {
      const b1 = ret(get('b1'), 'the benchmark return for window 1');
      const two = get('b2') !== '';
      const b2 = two ? ret(get('b2'), 'the benchmark return for window 2') : null;
      const sectors = [];
      const names = new Set();
      for (let i = 1; i <= MAX; i += 1) {
        const n = get(`n${i}`), a = get(`a${i}`), c = get(`c${i}`);
        if (!a && !c) continue; // a name with no returns is just an empty row
        const name = (n || `Sector ${i}`).slice(0, 30);
        if (!a) throw new Error(`Enter ${name}'s window 1 return, or clear its row.`);
        const r1 = ret(a, `${name}'s window 1 return`);
        let r2 = null;
        if (two) {
          if (!c) throw new Error(`Enter ${name}'s window 2 return, or clear the benchmark's window 2 to compare one window.`);
          r2 = ret(c, `${name}'s window 2 return`);
        } else if (c) throw new Error('Enter the benchmark return for window 2, or clear every window 2 return.');
        const keyName = name.toLowerCase();
        if (names.has(keyName)) throw new Error(`Two rows are both called ${name}. Give each sector its own name.`);
        names.add(keyName);
        sectors.push({ name, r1, r2 });
      }
      if (!sectors.length) throw new Error('Enter at least one sector with a window 1 return.');
      return { bench: [b1, b2], sectors, two };
    } catch (e) {
      return { error: e.message };
    }
  }

  const round = (v, dp) => Math.round(v * Math.pow(10, dp)) / Math.pow(10, dp);
  const diffPp = (r, b) => round(r - b, 6); // simple return difference, percentage points
  const ratioPct = (r, b) => round(((1 + r / 100) / (1 + b / 100) - 1) * 100, 6); // relative return of sector vs benchmark

  // Ranks by relative return (1 = best). Ties within TIE_PP share the better rank.
  function rank(values) {
    const order = values.map((v, i) => i).sort((p, q) => values[q] - values[p]);
    const out = new Array(values.length);
    order.forEach((idx, pos) => {
      if (pos > 0 && Math.abs(values[order[pos - 1]] - values[idx]) < TIE_PP) out[idx] = out[order[pos - 1]];
      else out[idx] = pos + 1;
    });
    return out;
  }

  function windowSummary(sectors, b, w) {
    const rel = sectors.map((s) => diffPp(w === 1 ? s.r1 : s.r2, b));
    const ranks = rank(rel);
    const top = ranks.map((r, i) => (r === 1 ? i : -1)).filter((i) => i >= 0);
    return { rel, ranks, top, beat: rel.filter((v) => v >= TIE_PP).length };
  }

  function analyse(x) {
    const [b1, b2] = x.bench;
    const w1 = windowSummary(x.sectors, b1, 1);
    const w2 = x.two ? windowSummary(x.sectors, b2, 2) : null;
    const rows = x.sectors.map((s, i) => {
      const row = {
        name: s.name, r1: s.r1, r2: s.r2,
        rel1: w1.rel[i], ratio1: ratioPct(s.r1, b1), rank1: w1.ranks[i],
        lossButBeat1: s.r1 < 0 && w1.rel[i] >= TIE_PP,
      };
      if (w2) Object.assign(row, { rel2: w2.rel[i], ratio2: ratioPct(s.r2, b2), rank2: w2.ranks[i], lossButBeat2: s.r2 < 0 && w2.rel[i] >= TIE_PP, rankChange: w1.ranks[i] - w2.ranks[i] });
      return row;
    });
    const r = { n: rows.length, bench: x.bench, two: x.two, rows, w1, w2 };
    if (w2 && rows.length > 1) {
      const held = w1.top.some((i) => w2.top.includes(i));
      r.leadership = held ? 'held' : 'changed';
      // Did the window 1 order carry over? Count sector pairs whose order flipped.
      let pairs = 0, flipped = 0;
      for (let i = 0; i < rows.length; i += 1) for (let j = i + 1; j < rows.length; j += 1) {
        const d1 = rows[i].rel1 - rows[j].rel1, d2 = rows[i].rel2 - rows[j].rel2;
        if (Math.abs(d1) < TIE_PP || Math.abs(d2) < TIE_PP) continue;
        pairs += 1;
        if (Math.sign(d1) !== Math.sign(d2)) flipped += 1;
      }
      r.pairs = pairs;
      r.flipped = flipped;
    }
    return r;
  }

  const fix = (v, dp) => (Math.abs(v) < 0.5 * Math.pow(10, -dp) ? 0 : v);
  function signed(v, unit, dp = 1) {
    const n = fix(v, dp);
    return n === 0 ? (0).toFixed(dp) + unit : (n > 0 ? '+' : '−') + Math.abs(n).toFixed(dp) + unit;
  }
  const pct = (v, dp) => signed(v, '%', dp);
  const pp = (v, dp) => signed(v, ' pp', dp);
  const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th'));
  const list = (a) => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);
  const leaders = (rows, w) => w.top.map((i) => rows[i].name);

  function explain(x, r) {
    const out = [];
    const [b1, b2] = r.bench;
    const lead1 = leaders(r.rows, r.w1);
    const top1 = r.rows[r.w1.top[0]];
    if (r.n === 1) {
      out.push(`In window 1 ${top1.name} returned ${pct(top1.r1)} against the benchmark's ${pct(b1)}: ${pp(top1.rel1)} as a simple difference, or ${pct(top1.ratio1, 2)} as a ratio. Add a second sector to see which one leads.`);
    } else {
      out.push(`Window 1 (benchmark ${pct(b1)}): ${list(lead1)} led at ${pp(top1.rel1)}; ${r.w1.beat} of ${r.n} sectors beat the benchmark.`);
    }
    const losers = [];
    for (const row of r.rows) if (row.lossButBeat1) losers.push(`${row.name} in window 1 (${pct(row.r1)}, ${pp(row.rel1)})`);
    for (const row of r.rows) if (row.lossButBeat2) losers.push(`${row.name} in window 2 (${pct(row.r2)}, ${pp(row.rel2)})`);
    if (losers.length) out.push(`Outperformed but still lost money: ${list(losers)}. Relative strength is measured against the benchmark, so a leader in a falling market can still be a losing holding.`);
    if (r.two) {
      const top2 = r.rows[r.w2.top[0]];
      const lead2 = leaders(r.rows, r.w2);
      out.push(r.n === 1
        ? `Window 2 (benchmark ${pct(b2)}): ${top2.name} ${top2.rel2 >= TIE_PP ? 'beat' : top2.rel2 <= -TIE_PP ? 'lagged' : 'matched'} it at ${pp(top2.rel2)}.`
        : `Window 2 (benchmark ${pct(b2)}): ${list(lead2)} led at ${pp(top2.rel2)}; ${r.w2.beat} of ${r.n} sectors beat the benchmark.`);
      if (r.leadership === 'held') {
        out.push(`Leadership held: ${list(lead1.filter((n) => lead2.includes(n)))} led in both windows.${r.pairs ? ` ${r.flipped} of ${r.pairs} sector pairs swapped order.` : ''} Two windows that agree are more convincing than one, but still a small sample.`);
      } else if (r.leadership === 'changed') {
        const firstNow = lead1.map((n) => { const row = r.rows.find((q) => q.name === n); return `${n} ${ord(row.rank1)} → ${ord(row.rank2)}`; });
        out.push(`Leadership changed: ${list(firstNow)} of ${r.n}.${r.pairs ? ` ${r.flipped} of ${r.pairs} sector pairs swapped order.` : ''} A ranking that flips with the window is weak evidence of a lasting rotation; write down which window your rule would have used at the decision date.`);
      }
    } else if (r.n > 1) {
      out.push('Add window 2 returns (the same sectors and benchmark over a different, fixed period) to check whether the leadership repeats.');
    }
    const gap = r.rows.reduce((m, row) => Math.max(m, Math.abs(row.ratio1 - row.rel1), r.two ? Math.abs(row.ratio2 - row.rel2) : 0), 0);
    if (gap >= 0.5) out.push(`The ratio and the simple difference disagree by up to ${gap.toFixed(1)} points here because the returns are large; pick one measure and use it for every window.`);
    return out;
  }

  function saveState(store, state) {
    try { if (!store) return false; store.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function loadState(store) {
    try {
      const s = store && JSON.parse(store.getItem(KEY));
      if (!s || typeof s !== 'object') return null;
      for (const k of FIELDS) if (typeof s[k] !== 'string' || s[k].length > 40) return null;
      return s;
    } catch (e) { return null; }
  }

  function mount(doc) {
    const box = doc.getElementById('srBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const id = (k) => 'sr' + k.charAt(0).toUpperCase() + k.slice(1);
    let store = null;
    try { store = doc.defaultView.localStorage; } catch (e) { store = null; }
    const saved = loadState(store);
    if (saved) for (const k of FIELDS) f(id(k)).value = saved[k];
    const raw = () => { const o = {}; for (const k of FIELDS) o[k] = f(id(k)).value; return o; };

    function cell(tr, main, sub, tag) {
      const c = doc.createElement(tag || 'td');
      if (tag === 'th') c.scope = 'row';
      c.textContent = main;
      if (sub) { const s = doc.createElement('span'); s.className = 'sr-sub'; s.textContent = sub; c.appendChild(s); }
      tr.appendChild(c);
    }

    function render(persist) {
      const x = readInputs(raw());
      const status = f('srStatus'), out = f('srResult');
      if (x.error) { status.textContent = x.error; status.hidden = false; out.hidden = true; if (persist) f('srSaveMsg').textContent = 'Current inputs are not saved.'; return; }
      status.hidden = true; out.hidden = false;
      const r = analyse(x);
      const top1 = r.rows[r.w1.top[0]];
      f('srLead1').textContent = leaders(r.rows, r.w1).join(' & ');
      f('srLead1Sub').textContent = `${pp(top1.rel1)} vs benchmark (${pct(top1.r1)} absolute)`;
      if (r.two) {
        const top2 = r.rows[r.w2.top[0]];
        f('srLead2').textContent = leaders(r.rows, r.w2).join(' & ');
        f('srLead2Sub').textContent = `${pp(top2.rel2)} vs benchmark (${pct(top2.r2)} absolute)`;
      } else {
        f('srLead2').textContent = '—';
        f('srLead2Sub').textContent = 'Add window 2 returns';
      }
      f('srHeld').textContent = r.leadership === 'held' ? 'Held' : r.leadership === 'changed' ? 'Changed' : '—';
      f('srHeldSub').textContent = r.leadership ? `${r.flipped} of ${r.pairs} pairs swapped order` : (r.n === 1 ? 'Needs two or more sectors' : 'Needs window 2');
      f('srBench').textContent = r.two ? `${pct(r.bench[0])} / ${pct(r.bench[1])}` : pct(r.bench[0]);
      f('srBenchSub').textContent = r.two ? 'window 1 / window 2' : 'window 1';
      box.classList.toggle('sr-one', !r.two);
      const body = f('srRows');
      body.textContent = '';
      for (const row of r.rows) {
        const tr = doc.createElement('tr');
        if (r.n > 1 && (row.rank1 === 1 || (r.two && row.rank2 === 1))) tr.className = 'lesson-yours';
        cell(tr, row.name, null, 'th');
        cell(tr, pp(row.rel1), `${pct(row.r1)} abs · ${ord(row.rank1)}`);
        cell(tr, r.two ? pp(row.rel2) : '—', r.two ? `${pct(row.r2)} abs · ${ord(row.rank2)}` : '');
        body.appendChild(tr);
      }
      const note = f('srNote');
      note.textContent = '';
      for (const line of explain(x, r)) { const p = doc.createElement('p'); p.textContent = line; note.appendChild(p); }
      if (persist) f('srSaveMsg').textContent = saveState(store, raw()) ? 'Saved in this browser only.' : 'Could not save in this browser (private mode or storage blocked); results still work.';
    }
    box.addEventListener('input', () => render(true));
    box.addEventListener('submit', (e) => { e.preventDefault(); render(true); });
    box.querySelectorAll('[data-sr-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-sr-preset')];
        if (!p) return;
        FIELDS.forEach((k, i) => { f(id(k)).value = p.v[i]; });
        render(true);
      });
    });
    const clear = f('srClear');
    if (clear) clear.addEventListener('click', () => {
      FIELDS.forEach((k) => { f(id(k)).value = ''; });
      f('srB1').focus();
      render(false);
      f('srSaveMsg').textContent = saveState(store, raw()) ? 'Saved inputs cleared in this browser.' : 'Inputs cleared on screen only; browser storage could not be updated.';
    });
    render(false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEY, MAX, FIELDS, PRESETS, TIE_PP, parseNumber, readInputs, diffPp, ratioPct, rank, analyse, explain, signed, saveState, loadState };
});
