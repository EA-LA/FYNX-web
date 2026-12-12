/* FYNX "Cross-Market Confirmation" box (site-qa run 154).
 * The reader tests one idea against two or three markets over the same window. For each
 * market: a name, the direction the idea expects (rise or fall), whether it is quoted as a
 * price or a yield, and a start and end time with the value at each.
 * The box works out:
 *   The move of each market: percent for prices, basis points for yields
 *     (1 bp = 0.01 percentage point).
 *   A verdict per market: confirms (moved the expected way by at least the minimum),
 *     contradicts (moved the other way by at least the minimum), too small to count, or
 *     not comparable when its start or end time differs from market 1 by more than the
 *     allowed gap (the lesson: a delayed quote can create a false divergence).
 *   A summary: whether the checks (markets 2 and 3) agree with the idea, and a reminder
 *     that agreement is one observation of a shared driver, not independent proof.
 * Examples are made up. Inputs stay in this browser (localStorage), never in the address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxCrossMarket = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-cross-market-v1';
  const COUNT = 3;
  const VALUE_LIMIT = 1e7;
  const clean = (v) => Math.round(v * 1e9) / 1e9 || 0;

  function parseNumber(text) {
    let s = String(text == null ? '' : text).replace(/−/g, '-').replace(/\s+/g, '').replace(/^\$/, '').replace(/%$/, '');
    while (/(\d),(\d{3})(?!\d)/.test(s)) s = s.replace(/(\d),(\d{3})(?!\d)/, '$1$2');
    if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return NaN;
    return Number(s);
  }
  const decimalsOf = (text) => {
    const m = /\.(\d+)%?$/.exec(String(text == null ? '' : text).trim());
    return m ? m[1].length : 0;
  };
  // "HH:MM" (24-hour, as an <input type="time"> gives it) -> minutes after midnight.
  function parseTime(text) {
    const m = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(String(text == null ? '' : text).trim());
    if (!m) return NaN;
    const h = Number(m[1]), min = Number(m[2]);
    if (h > 23 || min > 59) return NaN;
    return h * 60 + min;
  }

  // market: { name, expect: 'up'|'down', kind: 'price'|'yield', t0, v0, t1, v1 }
  // Returns { blank: true } for an empty optional row, { error } or a parsed market.
  function readMarket(m, index, optional) {
    const n = index + 1;
    const raw = m || {};
    const name = String(raw.name == null ? '' : raw.name).trim().slice(0, 32) || `Market ${n}`;
    const empty = ['t0', 'v0', 't1', 'v1'].every((k) => String(raw[k] == null ? '' : raw[k]).trim() === '');
    if (empty && optional) return { blank: true };
    const kind = raw.kind === 'yield' ? 'yield' : 'price';
    const expect = raw.expect === 'down' ? -1 : 1;
    const t0 = parseTime(raw.t0), t1 = parseTime(raw.t1);
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) return { error: `${name}: enter a start and an end time.` };
    if (t1 <= t0) return { error: `${name}: the end time must be after the start time (same day).` };
    const v0 = parseNumber(raw.v0), v1 = parseNumber(raw.v1);
    const bad = (v) => !Number.isFinite(v) || v > VALUE_LIMIT || (kind === 'price' ? v <= 0 : v < -20 || v > 100);
    if (bad(v0) || bad(v1)) {
      return { error: kind === 'price'
        ? `${name}: enter the start and end prices as numbers above 0.`
        : `${name}: enter the start and end yields in percent, for example 4.25.` };
    }
    const dp = Math.max(decimalsOf(raw.v0), decimalsOf(raw.v1));
    return { name, kind, expect, t0, t1, v0, v1, dp };
  }

  function analyse(input) {
    const opts = input || {};
    const gap = opts.gap === undefined || String(opts.gap).trim() === '' ? 5 : parseNumber(opts.gap);
    if (!Number.isFinite(gap) || gap < 0 || gap > 600) return { error: 'Allowed time gap: enter minutes from 0 to 600.' };
    const minPct = opts.minPct === undefined || String(opts.minPct).trim() === '' ? 0.1 : parseNumber(opts.minPct);
    if (!Number.isFinite(minPct) || minPct < 0 || minPct > 50) return { error: 'Smallest price move: enter a percent from 0 to 50.' };
    const minBp = opts.minBp === undefined || String(opts.minBp).trim() === '' ? 2 : parseNumber(opts.minBp);
    if (!Number.isFinite(minBp) || minBp < 0 || minBp > 500) return { error: 'Smallest yield move: enter basis points from 0 to 500.' };
    const list = Array.isArray(opts.markets) ? opts.markets : [];
    const markets = [];
    for (let i = 0; i < COUNT; i++) {
      const m = readMarket(list[i], i, i === 2);
      if (m.error) return { error: m.error };
      if (!m.blank) markets.push(m);
    }
    const ref = markets[0];
    const rows = markets.map((m, i) => {
      const move = m.kind === 'price' ? clean(((m.v1 - m.v0) / m.v0) * 100) : clean((m.v1 - m.v0) * 100);
      const min = m.kind === 'price' ? minPct : minBp;
      const off0 = m.t0 - ref.t0, off1 = m.t1 - ref.t1;
      const aligned = i === 0 || (Math.abs(off0) <= gap && Math.abs(off1) <= gap);
      let verdict;
      if (!aligned) verdict = 'misaligned';
      else if (Math.abs(move) < min || move === 0) verdict = 'small';
      else verdict = Math.sign(move) === m.expect ? 'confirms' : 'contradicts';
      return { ...m, index: i, move, min, off0, off1, aligned, verdict };
    });
    const checks = rows.slice(1);
    const tally = (v) => checks.filter((r) => r.verdict === v).length;
    const counts = { confirms: tally('confirms'), contradicts: tally('contradicts'), small: tally('small'), misaligned: tally('misaligned') };
    let summary;
    if (rows[0].verdict === 'small') summary = 'no-idea';
    else if (rows[0].verdict === 'contradicts') summary = 'idea-failed';
    else if (counts.misaligned) summary = 'align-first';
    else if (counts.contradicts && counts.confirms) summary = 'mixed';
    else if (counts.contradicts) summary = 'against';
    else if (counts.confirms === checks.length) summary = 'agree';
    else if (counts.confirms) summary = 'partly';
    else summary = 'quiet';
    return { rows, counts, checks: checks.length, summary, gap, minPct, minBp, window: [ref.t0, ref.t1] };
  }

  const pad = (n) => String(n).padStart(2, '0');
  const clock = (min) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`;
  function num(v, dp) {
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }
  function signed(v, dp) {
    const r = Number(v.toFixed(dp));
    if (r === 0) return num(0, dp);
    return (r > 0 ? '+' : '−') + num(Math.abs(r), dp);
  }
  function moveText(r) {
    return r.kind === 'price' ? `${signed(r.move, 2)}%` : `${signed(r.move, 1)} bp`;
  }
  function timingText(r) {
    if (r.index === 0) return `${clock(r.t0)}–${clock(r.t1)} (reference)`;
    if (r.off0 === 0 && r.off1 === 0) return 'same times';
    const parts = [];
    if (r.off0) parts.push(`start ${Math.abs(r.off0)} min ${r.off0 > 0 ? 'later' : 'earlier'}`);
    if (r.off1) parts.push(`end ${Math.abs(r.off1)} min ${r.off1 > 0 ? 'later' : 'earlier'}`);
    return parts.join(', ');
  }
  const VERDICT = { confirms: 'Confirms', contradicts: 'Contradicts', small: 'Too small to count', misaligned: 'Not comparable: times differ' };

  function explain(res) {
    if (!res || res.error) return '';
    const idea = res.rows[0];
    const named = (v) => res.rows.slice(1).filter((r) => r.verdict === v).map((r) => r.name).join(' and ');
    const base = {
      'no-idea': `${idea.name} itself moved less than your minimum (${moveText(idea)}), so there is no move to confirm yet.`,
      'idea-failed': `${idea.name} moved against the idea (${moveText(idea)}). Check your invalidation level first; other markets agreeing would not rescue it.`,
      'align-first': `${named('misaligned')} ${res.counts.misaligned > 1 ? 'were' : 'was'} measured over a different window than ${idea.name} (more than ${res.gap} min apart). Line up the times before comparing: a delayed quote or a different session close can create a divergence that is not there.`,
      mixed: `${named('confirms')} agreed with the idea but ${named('contradicts')} moved the other way. Write down an alternative explanation that fits all three moves before treating this as confirmation.`,
      against: `${named('contradicts')} moved against what the idea expects while ${idea.name} moved as expected. One shared driver may not explain the move; state the alternative explanation and what would contradict it.`,
      agree: `${res.checks > 1 ? 'Both checks' : 'The check'} moved the way the idea expects. That is one observation of a shared driver, not independent proof, and it does not replace your original invalidation level.`,
      partly: `${named('confirms')} agreed; ${named('small')} barely moved (below your minimum), so it neither confirms nor contradicts.`,
      quiet: `The ${res.checks > 1 ? 'checks' : 'check'} barely moved (below your minimums), so they say little about the idea either way.`,
    }[res.summary];
    const risk = res.counts.confirms ? ' If you also trade the confirming markets, one surprise can move every leg at once: correlated positions can add up to one larger bet.' : '';
    return base + risk;
  }

  const PRESETS = {
    lesson: {
      gap: '5', minPct: '0.10', minBp: '2',
      markets: [
        { name: 'Equity index future', expect: 'up', kind: 'price', t0: '09:30', v0: '5000', t1: '15:30', v1: '5040' },
        { name: '10-year yield', expect: 'up', kind: 'yield', t0: '09:30', v0: '4.20', t1: '15:30', v1: '4.27' },
        { name: 'Bond future', expect: 'down', kind: 'price', t0: '09:30', v0: '110.50', t1: '15:30', v1: '110.05' },
      ],
    },
    mixed: {
      gap: '5', minPct: '0.10', minBp: '2',
      markets: [
        { name: 'Equity index future', expect: 'up', kind: 'price', t0: '10:00', v0: '5000', t1: '14:00', v1: '5045' },
        { name: '10-year yield', expect: 'up', kind: 'yield', t0: '10:00', v0: '4.20', t1: '14:00', v1: '4.13' },
        { name: 'Dollar index', expect: 'down', kind: 'price', t0: '10:00', v0: '104.00', t1: '14:00', v1: '103.70' },
      ],
    },
    misaligned: {
      gap: '5', minPct: '0.10', minBp: '2',
      markets: [
        { name: 'Equity index future', expect: 'up', kind: 'price', t0: '09:30', v0: '5000', t1: '16:00', v1: '5030' },
        { name: 'Bond future', expect: 'down', kind: 'price', t0: '09:30', v0: '110.50', t1: '15:00', v1: '110.60' },
        { name: '', expect: 'up', kind: 'price', t0: '', v0: '', t1: '', v1: '' },
      ],
    },
  };
  const FIELDS = ['name', 'expect', 'kind', 't0', 'v0', 't1', 'v1'];

  function mount(doc) {
    const box = doc.getElementById('cmBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('cmStatus'), out = f('cmResult'), body = f('cmBody'), note = f('cmNote');
    const fld = (i, k) => f(`cm${i + 1}${k}`);
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }

    function read() {
      return {
        gap: f('cmGap').value, minPct: f('cmMinPct').value, minBp: f('cmMinBp').value,
        markets: [0, 1, 2].map((i) => Object.fromEntries(FIELDS.map((k) => [k, fld(i, k).value]))),
      };
    }
    function fill(state) {
      if (!state || typeof state !== 'object') return;
      for (const k of ['gap', 'minPct', 'minBp']) {
        const el = f(`cm${k[0].toUpperCase()}${k.slice(1)}`);
        if (typeof state[k] === 'string' && state[k].length <= 12) el.value = state[k];
      }
      if (!Array.isArray(state.markets)) return;
      state.markets.slice(0, COUNT).forEach((m, i) => {
        if (!m || typeof m !== 'object') return;
        for (const k of FIELDS) {
          const v = m[k];
          if (typeof v !== 'string' || v.length > 40) continue;
          if (k === 'expect' && v !== 'up' && v !== 'down') continue;
          if (k === 'kind' && v !== 'price' && v !== 'yield') continue;
          fld(i, k).value = v;
        }
      });
    }
    try { fill(storage && JSON.parse(storage.getItem(STORE) || 'null')); } catch (e) { /* ignore unreadable saved values */ }

    function save() {
      if (!storage) return;
      try { storage.setItem(STORE, JSON.stringify(read())); } catch (e) { /* storage full or blocked */ }
    }
    function cell(tr, content, head) {
      const td = doc.createElement(head ? 'th' : 'td');
      if (head) td.scope = 'row';
      td.textContent = content;
      tr.appendChild(td);
    }
    function syncUnits() {
      for (let i = 0; i < COUNT; i++) {
        const unit = fld(i, 'kind').value === 'yield' ? 'yield, %' : 'price';
        f(`cm${i + 1}u0`).textContent = unit;
        f(`cm${i + 1}u1`).textContent = unit;
      }
    }
    function render() {
      syncUnits();
      const res = analyse(read());
      body.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const idea = res.rows[0];
      f('cmIdea').textContent = moveText(idea);
      f('cmIdeaSub').textContent = `${idea.name}: ${VERDICT[idea.verdict].toLowerCase()}`;
      f('cmAgree').textContent = `${res.counts.confirms} of ${res.checks}`;
      f('cmAgreeSub').textContent = res.counts.contradicts ? `${res.counts.contradicts} against` : 'none against';
      f('cmTiming').textContent = res.counts.misaligned ? `${res.counts.misaligned} off` : 'Aligned';
      f('cmTimingSub').textContent = `window ${clock(res.window[0])}–${clock(res.window[1])}, ±${num(res.gap, 0)} min`;
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.verdict === 'contradicts' || r.verdict === 'misaligned') tr.className = 'cm-flag';
        cell(tr, `${r.index === 0 ? 'Idea: ' : ''}${r.name}`, true);
        cell(tr, `${num(r.v0, r.dp)} → ${num(r.v1, r.dp)}${r.kind === 'yield' ? '%' : ''}`);
        cell(tr, moveText(r));
        cell(tr, `${VERDICT[r.verdict]} (expected a ${r.expect > 0 ? 'rise' : 'fall'})`);
        cell(tr, timingText(r));
        body.appendChild(tr);
      }
      note.textContent = explain(res);
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-cm-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-cm-preset')];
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

  return { PRESETS, parseNumber, parseTime, readMarket, analyse, explain, moveText, timingText };
});
