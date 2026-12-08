/* FYNX yield curve move worksheet (site-qa run 141).
 * "Yield Curve Signals" lesson: enter a 2-year and 10-year yield (and an
 * optional 5-year) before and after a move. It measures the 2s10s spread in
 * basis points, names the move (bull/bear steepener or flattener, twist or
 * roughly parallel), flags an inversion or dis-inversion, checks the middle of
 * the curve with a 2s5s10s butterfly, and estimates what the move, plus the
 * lesson's three practice scenarios, does to a short- and a long-duration
 * holding with "price change ~ -modified duration x yield change".
 * Pure functions are exported for tests; the widget mounts on #ycBox.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxYieldCurveMove = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const KEY = 'fynx-yield-curve-move-v1';
  const PARALLEL_BP = 5; // small spread changes without a meaningful opposing move are roughly parallel
  const STILL_BP = 1; // yield changes smaller than this count as unchanged
  const FIELDS = ['y2a', 'y10a', 'y5a', 'y2b', 'y10b', 'y5b', 'durShort', 'durLong'];

  // Made-up starting points, not quotes. Order: 2y, 10y, 5y before; 2y, 10y, 5y after.
  const PRESETS = {
    lesson: { label: 'Lesson example: two-year up 40 bp', v: ['4.0', '4.5', '', '4.4', '4.5', ''] },
    bullSteep: { label: 'Bull steepener out of inversion', v: ['4.6', '4.3', '4.25', '4.1', '4.2', '3.95'] },
    bearSteep: { label: 'Bear steepener', v: ['3.8', '4.2', '3.9', '3.9', '4.6', '4.2'] },
  };

  // Practice scenarios from the lesson: a parallel shift, a steepening and a flattening (bp).
  const SCENARIOS = [
    { name: 'Parallel shift +50 bp', d2: 50, d10: 50 },
    { name: 'Steepening: 10-year +50 bp', d2: 0, d10: 50 },
    { name: 'Flattening: 2-year +40 bp', d2: 40, d10: 0 },
  ];

  function parseNumber(text, signed) {
    let s = String(text == null ? '' : text).trim().replace(/^[−–]/, '-');
    // Only yields may have one trailing percent sign; never join separated digits.
    if (signed && s.endsWith('%')) s = s.slice(0, -1).trimEnd();
    if (!s) return NaN;
    const re = signed ? /^[+-]?(\d+(\.\d+)?|\.\d+)$/ : /^(\d+(\.\d+)?|\.\d+)$/;
    return re.test(s) ? Number(s) : NaN;
  }

  const bp = (pct) => Math.round(pct * 1e6) / 1e4; // percent -> basis points, rounded off float noise

  // Raw field text -> numbers or { error }.
  function readInputs(raw) {
    const yld = (key, label, optional) => {
      const t = String(raw[key] == null ? '' : raw[key]).trim();
      if (!t && optional) return null;
      const v = parseNumber(t, true);
      if (!Number.isFinite(v) || v < -5 || v > 50) throw new Error(`Enter the ${label} as a percentage from −5 to 50, for example 4.25.`);
      return v;
    };
    try {
      const out = {
        y2a: yld('y2a', 'two-year yield before'),
        y10a: yld('y10a', 'ten-year yield before'),
        y2b: yld('y2b', 'two-year yield after'),
        y10b: yld('y10b', 'ten-year yield after'),
        y5a: yld('y5a', 'five-year yield before', true),
        y5b: yld('y5b', 'five-year yield after', true),
      };
      if ((out.y5a == null) !== (out.y5b == null)) throw new Error('Enter the five-year yield both before and after, or leave both blank.');
      for (const [key, label] of [['durShort', 'short holding'], ['durLong', 'long holding']]) {
        const v = parseNumber(raw[key], false);
        if (!Number.isFinite(v) || v > 40) throw new Error(`Enter the ${label}'s modified duration from 0 to 40 years, for example 1.9.`);
        out[key] = v;
      }
      return out;
    } catch (e) {
      return { error: e.message };
    }
  }

  // Name a move from the change in each leg (basis points).
  function classify(d2, d10) {
    const ds = d10 - d2;
    const still = (d) => Math.abs(d) < STILL_BP;
    if (still(d2) && still(d10)) return { key: 'none', label: 'Little change', steeper: 0 };
    const kind = ds > 0 ? 'steepener' : 'flattener';
    if (!still(d2) && !still(d10) && Math.sign(d2) !== Math.sign(d10)) {
      return { key: (ds > 0 ? 'steep' : 'flat') + '-twist', label: (ds > 0 ? 'Steepening' : 'Flattening') + ' twist', steeper: Math.sign(ds), twist: true };
    }
    if (Math.abs(ds) < PARALLEL_BP) return { key: 'parallel', label: (d2 + d10 > 0 ? 'Roughly parallel rise' : 'Roughly parallel fall'), steeper: 0 };
    // Same direction (or one leg unchanged): the leg that moved more leads.
    const lead = Math.abs(d2) >= Math.abs(d10) ? d2 : d10;
    const bull = lead < 0;
    return { key: (bull ? 'bull-' : 'bear-') + kind, label: (bull ? 'Bull ' : 'Bear ') + kind, steeper: Math.sign(ds), bull, leadShort: Math.abs(d2) >= Math.abs(d10) };
  }

  const shape = (spreadBp) => (spreadBp < 0 ? 'inverted' : spreadBp < 10 ? 'flat' : 'upward-sloping');

  // Approximate % price change for a yield change in bp.
  const priceChange = (dur, dBp) => -dur * dBp / 100;

  function analyse(x) {
    const d2 = bp(x.y2b - x.y2a), d10 = bp(x.y10b - x.y10a);
    const before = bp(x.y10a - x.y2a), after = bp(x.y10b - x.y2b);
    const r = { d2, d10, before, after, change: Math.round((after - before) * 100) / 100, move: classify(d2, d10) };
    r.shapeBefore = shape(before);
    r.shapeAfter = shape(after);
    r.inverted = before >= 0 && after < 0;
    r.disinverted = before < 0 && after >= 0;
    if (x.y5a != null) {
      const fly = (a5, a2, a10) => bp(2 * a5 - a2 - a10);
      r.flyBefore = fly(x.y5a, x.y2a, x.y10a);
      r.flyAfter = fly(x.y5b, x.y2b, x.y10b);
      r.d5 = bp(x.y5b - x.y5a);
      r.flyChange = Math.round((r.flyAfter - r.flyBefore) * 100) / 100;
    }
    const row = (name, a, b, yours) => ({ name, d2: a, d10: b, spread: b - a, label: classify(a, b).label, shortPct: priceChange(x.durShort, a), longPct: priceChange(x.durLong, b), yours: !!yours });
    r.rows = [row('Your move', d2, d10, true)].concat(SCENARIOS.map((s) => row(s.name, s.d2, s.d10)));
    return r;
  }

  const fix = (v, dp) => (Math.abs(v) < 0.5 * Math.pow(10, -dp) ? 0 : v);
  function signedBp(v) {
    const n = Math.round(v * 10) / 10;
    if (n === 0) return '0 bp';
    const a = Math.abs(n);
    return (n > 0 ? '+' : '−') + (Number.isInteger(a) ? String(a) : a.toFixed(1)) + ' bp';
  }
  function signedPct(v, dp = 2) {
    const n = fix(v, dp);
    return n === 0 ? (0).toFixed(dp) + '%' : (n > 0 ? '+' : '−') + Math.abs(n).toFixed(dp) + '%';
  }

  function explain(x, r) {
    const out = [];
    const legs = `The two-year moved ${signedBp(r.d2)} and the ten-year ${signedBp(r.d10)}, so the 2s10s spread went from ${signedBp(r.before)} to ${signedBp(r.after)} (${signedBp(r.change)}).`;
    const m = r.move;
    let why;
    if (m.key === 'none') why = 'Neither yield moved by a basis point or more, so there is no curve move to name.';
    else if (m.key === 'parallel') why = `The slope changed by less than ${PARALLEL_BP} bp: a ${m.label.toLowerCase()}. Compare each holding's modified duration and its own yield change; a larger duration increases price sensitivity for the same yield move.`;
    else if (m.twist) why = `The two ends moved in opposite directions, so this is a ${m.label.toLowerCase()} rather than a bull or bear move.`;
    else {
      const leg = m.leadShort ? 'two-year' : 'ten-year';
      const dir = m.bull ? 'fell' : 'rose';
      why = `${m.label}: the ${leg} yield ${dir} more, and yields ${m.bull ? 'falling' : 'rising'} is what makes it "${m.bull ? 'bull' : 'bear'}" (bond prices ${m.bull ? 'up' : 'down'}). ` +
        (m.leadShort ? 'Moves led by the short end usually track changing expectations for the policy rate.' : 'Moves led by the long end can reflect growth or inflation expectations, term premium or supply, not one cause.');
    }
    out.push(legs + ' ' + why);
    if (r.inverted) out.push(`The curve inverted: the two-year now yields more than the ten-year. Inversions have often come before slowdowns, but the lag has varied widely and they do not give timing on their own.`);
    else if (r.disinverted) out.push(`The curve is no longer inverted. A curve can dis-invert because the two-year fell (often rate-cut expectations) or because the ten-year rose; ${-r.d2 === r.d10 ? 'here both contributed equally' : -r.d2 > r.d10 ? 'here the two-year falling did most of it' : 'here the ten-year rising did most of it'}.`);
    else out.push(r.shapeBefore === r.shapeAfter ? `The curve is still ${r.shapeAfter} (flat here means a 2s10s spread of 0 to less than 10 bp).` : `The curve went from ${r.shapeBefore} to ${r.shapeAfter} (flat here means a 2s10s spread of 0 to less than 10 bp).`);
    if (r.flyChange != null) {
      const mid = Math.abs(r.flyChange) < 2 ? 'The five-year moved in line with the ends, so the two-point spread tells most of the story.' :
        `The five-year moved ${signedBp(r.d5)}, so the middle ${r.flyChange > 0 ? 'cheapened (rose relative to the ends)' : 'richened (fell relative to the ends)'} by ${signedBp(r.flyChange).replace(/^[+−]/, '')}: a change the 2s10s spread alone does not show.`;
      out.push(`Butterfly (2 × five-year − two-year − ten-year): ${signedBp(r.flyBefore)} before, ${signedBp(r.flyAfter)} after. ${mid}`);
    }
    const y = r.rows[0];
    out.push(`With these durations, a holding tied to the two-year moves about ${signedPct(y.shortPct)} and one tied to the ten-year about ${signedPct(y.longPct)} in price.`);
    return out;
  }

  function saveState(store, state) {
    try { if (!store) return false; store.setItem(KEY, JSON.stringify(state)); return true; } catch (e) { return false; }
  }
  function loadState(store) {
    try {
      const s = store && JSON.parse(store.getItem(KEY));
      if (!s || typeof s !== 'object') return null;
      for (const k of FIELDS) if (typeof s[k] !== 'string' || s[k].length > 20) return null;
      return s;
    } catch (e) { return null; }
  }

  function mount(doc) {
    const box = doc.getElementById('ycBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const ids = { y2a: 'ycY2a', y10a: 'ycY10a', y5a: 'ycY5a', y2b: 'ycY2b', y10b: 'ycY10b', y5b: 'ycY5b', durShort: 'ycDurS', durLong: 'ycDurL' };
    let store = null;
    try { store = doc.defaultView.localStorage; } catch (e) { store = null; }
    const saved = loadState(store);
    if (saved) for (const k of FIELDS) f(ids[k]).value = saved[k];
    const raw = () => { const o = {}; for (const k of FIELDS) o[k] = f(ids[k]).value; return o; };

    function render(persist) {
      const x = readInputs(raw());
      const status = f('ycStatus'), out = f('ycResult');
      if (x.error) { status.textContent = x.error; status.hidden = false; out.hidden = true; return; }
      status.hidden = true; out.hidden = false;
      const r = analyse(x);
      f('ycMove').textContent = r.move.label;
      f('ycMoveSub').textContent = `2-year ${signedBp(r.d2)}, 10-year ${signedBp(r.d10)}`;
      f('ycSpread').textContent = signedBp(r.after);
      f('ycSpreadSub').textContent = `was ${signedBp(r.before)} (${signedBp(r.change)})`;
      f('ycShort').textContent = signedPct(r.rows[0].shortPct);
      f('ycShortSub').textContent = `duration ${x.durShort} × ${signedBp(r.d2)}`;
      f('ycLong').textContent = signedPct(r.rows[0].longPct);
      f('ycLongSub').textContent = `duration ${x.durLong} × ${signedBp(r.d10)}`;
      const body = f('ycRows');
      body.textContent = '';
      for (const row of r.rows) {
        const tr = doc.createElement('tr');
        if (row.yours) tr.className = 'lesson-yours';
        const th = doc.createElement('th');
        th.scope = 'row';
        th.textContent = row.name;
        const sm = doc.createElement('span');
        sm.className = 'yc-sub';
        sm.textContent = `${row.label}: 2y ${signedBp(row.d2)}, 10y ${signedBp(row.d10)}`;
        th.appendChild(sm);
        tr.appendChild(th);
        for (const t of [signedBp(row.spread), signedPct(row.shortPct), signedPct(row.longPct)]) {
          const td = doc.createElement('td');
          td.textContent = t;
          tr.appendChild(td);
        }
        body.appendChild(tr);
      }
      const note = f('ycNote');
      note.textContent = '';
      for (const line of explain(x, r)) { const p = doc.createElement('p'); p.textContent = line; note.appendChild(p); }
      if (persist) f('ycSaveMsg').textContent = saveState(store, raw()) ? 'Saved in this browser only.' : 'Could not save in this browser (private mode or storage blocked); results still work.';
    }
    box.addEventListener('input', () => render(true));
    box.addEventListener('submit', (e) => { e.preventDefault(); render(true); });
    box.querySelectorAll('[data-yc-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-yc-preset')];
        if (!p) return;
        ['y2a', 'y10a', 'y5a', 'y2b', 'y10b', 'y5b'].forEach((k, i) => { f(ids[k]).value = p.v[i]; });
        render(true);
      });
    });
    render(false);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEY, PRESETS, SCENARIOS, PARALLEL_BP, parseNumber, readInputs, classify, analyse, explain, priceChange, signedBp, signedPct, saveState, loadState };
});
