/* FYNX "Smart-Beta Fund Comparison" overlap and concentration box (site-qa run 149).
 * The reader pastes the largest holdings of two funds (name, weight % of the fund,
 * optional sector) and how they would split money between them. With a_i and b_i
 * the weights of company i in fund A and fund B (percent of each fund):
 *   Overlap by weight          = sum over shared companies of min(a_i, b_i)
 *   Top-5 share                = sum of the five largest listed weights
 *   Effective number of names  = 10000 / sum(w_i^2)   (1 / Herfindahl index)
 *     From listed holdings only; unlisted weight can only add to sum(w^2), so with
 *     holdings missing the true figure is at most this number.
 *   Your mix (s = share of money in A, 0..1)
 *                              c_i = s x a_i + (1 - s) x b_i, sectors the same way.
 * Companies are matched by name, ignoring case, spaces and punctuation, so the
 * reader must spell a company the same way in both lists. Nothing here is real fund
 * data: the presets use made-up companies. Inputs stay in this browser
 * (localStorage) and are never written to the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxSmartBetaOverlap = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-smart-beta-overlap-v1';
  const MAX_LINES = 100;
  const TOTAL_SLACK = 0.5; // rounding allowed above 100% in a pasted list
  const NO_SECTOR = 'Sector not given';
  const NOT_LISTED = 'Not listed';
  const clean = (v) => Math.round(v * 1e10) / 1e10 || 0;

  const keyOf = (name) => String(name).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

  // One holding per line: "Name, weight, sector". Commas, semicolons or tabs
  // separate the fields; the weight may carry a % sign. "Name 8.5%" without a
  // separator also works (no sector then).
  function parseHoldings(text) {
    const lines = String(text == null ? '' : text).split(/\r?\n/);
    const rows = [];
    for (let n = 0; n < lines.length; n++) {
      const line = lines[n].replace(/−/g, '-').trim();
      if (line === '') continue;
      let name, weight, sector = '';
      const parts = line.split(/\s*[,;\t]\s*/);
      const num = (s) => {
        const m = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?$/.exec(String(s || '').trim());
        return m ? Number(m[1]) : NaN;
      };
      if (parts.length >= 2 && Number.isFinite(num(parts[1]))) {
        name = parts[0]; weight = num(parts[1]); sector = parts.slice(2).join(', ').trim();
      } else {
        const m = /^(.*?)\s+([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*%?$/.exec(line);
        if (!m || parts.length > 1) return { rows, bad: { line: n + 1, text: line } };
        name = m[1]; weight = Number(m[2]);
      }
      name = String(name).trim();
      if (!name || !keyOf(name)) return { rows, bad: { line: n + 1, text: line } };
      rows.push({ line: n + 1, name: name.slice(0, 60), key: keyOf(name), weight, sector: sector.slice(0, 40) });
    }
    return { rows, bad: null };
  }

  function parseNumber(text) {
    const s = String(text == null ? '' : text).replace(/−/g, '-').trim();
    const m = /^([+-]?(?:\d+(?:\.\d+)?|\.\d+))%?$/.exec(s);
    return m ? Number(m[1]) : NaN;
  }

  function validateFund(label, parsed) {
    if (parsed.bad) return `${label}, line ${parsed.bad.line}: “${String(parsed.bad.text).slice(0, 30)}” needs a name and a weight, such as “Company A, 6.5, Technology”.`;
    if (!parsed.rows.length) return `Enter at least one holding for ${label}: a name and its weight in percent on each line.`;
    if (parsed.rows.length > MAX_LINES) return `${label} has ${parsed.rows.length} lines. Enter at most ${MAX_LINES} holdings (the largest ones are enough).`;
    for (const r of parsed.rows) {
      if (!(r.weight > 0) || r.weight > 100) return `${label}, line ${r.line}: the weight of ${r.name} must be above 0% and at most 100%.`;
    }
    const total = parsed.rows.reduce((t, r) => t + r.weight, 0);
    if (total > 100 + TOTAL_SLACK) return `${label} weights add up to ${total.toFixed(1)}%. A fund’s holdings cannot add up to more than 100%.`;
    return '';
  }

  // Merge repeated names within one fund and total the sectors.
  function summarise(rows) {
    const byKey = new Map();
    let dupes = 0;
    for (const r of rows) {
      const found = byKey.get(r.key);
      if (found) { found.weight += r.weight; if (!found.sector && r.sector) found.sector = r.sector; dupes++; }
      else byKey.set(r.key, { key: r.key, name: r.name, weight: r.weight, sector: r.sector });
    }
    const list = [...byKey.values()].map((h) => ({ ...h, weight: clean(h.weight) })).sort((x, y) => y.weight - x.weight || x.name.localeCompare(y.name));
    const total = clean(list.reduce((t, h) => t + h.weight, 0));
    const sumSq = list.reduce((t, h) => t + h.weight * h.weight, 0);
    const sectors = new Map();
    for (const h of list) {
      const s = h.sector || NO_SECTOR;
      const k = s.toLowerCase();
      const cur = sectors.get(k) || { name: s, weight: 0 };
      cur.weight += h.weight;
      sectors.set(k, cur);
    }
    const unlisted = clean(Math.max(0, 100 - total));
    return {
      holdings: list,
      count: list.length,
      dupes,
      total,
      unlisted,
      top5: clean(list.slice(0, 5).reduce((t, h) => t + h.weight, 0)),
      effective: clean(10000 / sumSq),
      effectiveIsCap: unlisted > TOTAL_SLACK,
      largest: list[0],
      sectors,
    };
  }

  function analyse(input) {
    const la = input.labelA || 'Fund A', lb = input.labelB || 'Fund B';
    const error = validateFund(la, input.a) || validateFund(lb, input.b) ||
      (!Number.isFinite(input.split) || input.split < 0 || input.split > 100 ? `Enter the share of your money in ${la} between 0% and 100%.` : '');
    if (error) return { error };
    const A = summarise(input.a.rows), B = summarise(input.b.rows);
    const s = input.split / 100;
    const bMap = new Map(B.holdings.map((h) => [h.key, h]));
    const aMap = new Map(A.holdings.map((h) => [h.key, h]));
    const shared = [];
    let overlap = 0;
    for (const h of A.holdings) {
      const o = bMap.get(h.key);
      if (!o) continue;
      const min = Math.min(h.weight, o.weight);
      overlap += min;
      shared.push({ name: h.name, a: h.weight, b: o.weight, both: clean(min), mix: clean(s * h.weight + (1 - s) * o.weight) });
    }
    shared.sort((x, y) => y.mix - x.mix || x.name.localeCompare(y.name));
    // Your mix across every listed company.
    const mixRows = [];
    for (const h of A.holdings) mixRows.push({ name: h.name, weight: clean(s * h.weight + (1 - s) * (bMap.get(h.key) ? bMap.get(h.key).weight : 0)), shared: bMap.has(h.key) });
    for (const h of B.holdings) if (!aMap.has(h.key)) mixRows.push({ name: h.name, weight: clean((1 - s) * h.weight), shared: false });
    mixRows.sort((x, y) => y.weight - x.weight || x.name.localeCompare(y.name));
    const mixSq = mixRows.reduce((t, r) => t + r.weight * r.weight, 0);
    const mixUnlisted = clean(s * A.unlisted + (1 - s) * B.unlisted);
    // Sectors: union of both funds, plus the unlisted remainder.
    const keys = new Set([...A.sectors.keys(), ...B.sectors.keys()]);
    const sectors = [];
    for (const k of keys) {
      const sa = A.sectors.get(k), sb = B.sectors.get(k);
      const a = clean(sa ? sa.weight : 0), b = clean(sb ? sb.weight : 0);
      sectors.push({ name: (sa || sb).name, a, b, gap: clean(b - a), mix: clean(s * a + (1 - s) * b) });
    }
    sectors.sort((x, y) => (x.name === NO_SECTOR) - (y.name === NO_SECTOR) || y.mix - x.mix || x.name.localeCompare(y.name));
    if (A.unlisted > 0.05 || B.unlisted > 0.05) sectors.push({ name: NOT_LISTED, a: A.unlisted, b: B.unlisted, gap: clean(B.unlisted - A.unlisted), mix: mixUnlisted, unlisted: true });
    const named = sectors.filter((r) => !r.unlisted && r.name !== NO_SECTOR);
    const top = (list, f) => list.reduce((best, r) => (!best || r[f] > best[f] ? r : best), null);
    const biggestGap = named.reduce((best, r) => (!best || Math.abs(r.gap) > Math.abs(best.gap) ? r : best), null);
    return {
      labelA: la, labelB: lb, split: input.split,
      A, B,
      overlap: clean(overlap),
      shared,
      mix: {
        top: mixRows[0],
        effective: clean(10000 / mixSq),
        effectiveIsCap: mixUnlisted > TOTAL_SLACK,
        unlisted: mixUnlisted,
        top5: clean(mixRows.slice(0, 5).reduce((t, r) => t + r.weight, 0)),
      },
      sectors,
      topSectorA: top(named, 'a'),
      topSectorB: top(named, 'b'),
      biggestGap,
      anyUnlisted: A.unlisted > TOTAL_SLACK || B.unlisted > TOTAL_SLACK,
    };
  }

  const pct = (v, d = 1) => {
    const r = Math.abs(v) < 0.5 * Math.pow(10, -d) ? 0 : v;
    return (r < 0 ? '−' : '') + Math.abs(r).toFixed(d) + '%';
  };
  const pts = (v) => {
    const r = Math.abs(v) < 0.05 ? 0 : v;
    return (r > 0 ? '+' : r < 0 ? '−' : '±') + Math.abs(r).toFixed(1) + ' pts';
  };
  const effText = (n, cap) => (cap ? 'at most ' : 'about ') + (n >= 10 ? Math.round(n) : n.toFixed(1));

  // Notes in plain language, built from the analysis only.
  function explain(r) {
    const parts = [];
    const sharedN = r.shared.length;
    if (sharedN === 0) parts.push(`${r.labelA} and ${r.labelB} share none of the companies you listed, so they overlap by 0% on these lists.`);
    else parts.push(`${sharedN} compan${sharedN === 1 ? 'y appears' : 'ies appear'} in both lists. Counting each shared company at the smaller of its two weights, ${pct(r.overlap)} of each fund is the same holdings.`);
    if (r.overlap >= 50) parts.push('That is more than half: owning both adds less diversification than two different labels suggest.');
    else if (r.overlap >= 25) parts.push('That is a meaningful overlap: check whether the second fund adds the exposure you want or mostly repeats the first.');
    else if (sharedN > 0) parts.push('That is a low overlap on these lists.');
    if (r.anyUnlisted) parts.push('Holdings you did not list are not compared, so the true overlap can be higher.');
    for (const [label, f, topSector] of [[r.labelA, r.A, r.topSectorA], [r.labelB, r.B, r.topSectorB]]) {
      if (topSector && topSector[f === r.A ? 'a' : 'b'] >= 35) parts.push(`${label} puts ${pct(topSector[f === r.A ? 'a' : 'b'])} in ${topSector.name}: a factor screen that concentrates in one sector moves with that sector.`);
      if (f.top5 >= 40) parts.push(`${label}’s five largest holdings are ${pct(f.top5)} of the fund, so a few companies drive its results.`);
    }
    if (r.biggestGap && Math.abs(r.biggestGap.gap) >= 10) {
      const more = r.biggestGap.gap > 0 ? r.labelB : r.labelA, less = r.biggestGap.gap > 0 ? r.labelA : r.labelB;
      parts.push(`The biggest sector difference is ${r.biggestGap.name}: ${more} holds ${Math.abs(r.biggestGap.gap).toFixed(1)} percentage points more of its fund in it than ${less}.`);
    }
    const t = r.mix.top;
    if (t) {
      const sharedTop = r.shared.find((x) => keyOf(x.name) === keyOf(t.name));
      parts.push(`With ${pct(r.split, 0)} in ${r.labelA} and ${pct(100 - r.split, 0)} in ${r.labelB}, your largest company is ${t.name} at ${pct(t.weight)} of your money${sharedTop ? ', because both funds own it' : ''}.`);
    }
    return parts.join(' ');
  }

  const PRESETS = {
    quality: {
      labelA: 'Quality (profit)', labelB: 'Quality (profit + debt)', split: '50',
      a: ['Company A, 9, Technology', 'Company B, 8, Technology', 'Company C, 7, Health care', 'Company D, 6, Technology', 'Company E, 6, Consumer staples', 'Company F, 5, Financials', 'Company G, 5, Industrials', 'Company H, 4, Health care', 'Company I, 4, Consumer discretionary', 'Company J, 3, Communication'],
      b: ['Company A, 7, Technology', 'Company C, 6, Health care', 'Company E, 6, Consumer staples', 'Company K, 6, Consumer staples', 'Company L, 5, Industrials', 'Company H, 5, Health care', 'Company M, 5, Utilities', 'Company G, 4, Industrials', 'Company N, 4, Health care', 'Company B, 3, Technology'],
    },
    value: {
      labelA: 'Value', labelB: 'Low volatility', split: '60',
      a: ['Company P, 9, Financials', 'Company Q, 8, Financials', 'Company R, 7, Energy', 'Company S, 7, Financials', 'Company T, 6, Energy', 'Company U, 6, Financials', 'Company W, 6, Financials', 'Company V, 5, Materials', 'Company X, 4, Industrials', 'Company Y, 3, Utilities'],
      b: ['Company Y, 6, Utilities', 'Company K, 6, Consumer staples', 'Company M, 5, Utilities', 'Company E, 5, Consumer staples', 'Company P, 4, Financials', 'Company Z, 4, Utilities', 'Company C, 4, Health care', 'Company N, 4, Health care', 'Company S, 3, Financials', 'Company L, 3, Industrials'],
    },
    copies: {
      labelA: 'Momentum 1', labelB: 'Momentum 2', split: '50',
      a: ['Company A, 12, Technology', 'Company B, 10, Technology', 'Company D, 9, Technology', 'Company J, 8, Communication', 'Company I, 7, Consumer discretionary', 'Company F, 6, Financials', 'Company C, 6, Health care', 'Company E, 4, Consumer staples'],
      b: ['Company A, 11, Technology', 'Company B, 11, Technology', 'Company D, 8, Technology', 'Company J, 8, Communication', 'Company I, 6, Consumer discretionary', 'Company C, 6, Health care', 'Company E, 5, Consumer staples', 'Company G, 5, Industrials'],
    },
  };

  const FIELDS = ['sbLabelA', 'sbLabelB', 'sbHoldA', 'sbHoldB', 'sbSplit'];

  function mount(doc) {
    const box = doc.getElementById('sbBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('sbStatus'), out = f('sbResult');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) if (typeof saved[id] === 'string' && saved[id].length <= 8000) f(id).value = saved[id];
      }
    } catch (e) { /* ignore unreadable saved values */ }

    const short = (s) => (s.length > 24 ? s.slice(0, 23) + '…' : s);
    function read() {
      return {
        labelA: f('sbLabelA').value.trim().slice(0, 30) || 'Fund A',
        labelB: f('sbLabelB').value.trim().slice(0, 30) || 'Fund B',
        a: parseHoldings(f('sbHoldA').value),
        b: parseHoldings(f('sbHoldB').value),
        split: parseNumber(f('sbSplit').value),
      };
    }
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
    }
    function fillRows(body, rows, cells, cls) {
      body.textContent = '';
      for (const r of rows) {
        const tr = doc.createElement('tr');
        if (cls && cls(r)) tr.className = cls(r);
        cells(r).forEach((text, i) => {
          const td = doc.createElement(i === 0 ? 'th' : 'td');
          if (i === 0) td.scope = 'row';
          td.textContent = text;
          tr.appendChild(td);
        });
        body.appendChild(tr);
      }
    }
    function render() {
      const input = read();
      const countA = f('sbCountA'), countB = f('sbCountB');
      const total = (p) => p.rows.reduce((t, r) => t + r.weight, 0);
      countA.textContent = `${input.a.rows.length} holdings · ${pct(total(input.a))} of the fund listed`;
      countB.textContent = `${input.b.rows.length} holdings · ${pct(total(input.b))} of the fund listed`;
      const res = analyse(input);
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return;
      }
      status.hidden = true;
      out.hidden = false;
      const A = short(res.labelA), B = short(res.labelB);
      f('sbOverlap').textContent = pct(res.overlap);
      f('sbOverlapSub').textContent = `${res.shared.length} shared companies · ${res.A.count} and ${res.B.count} listed`;
      f('sbConcA').textContent = `${pct(res.A.top5)} top 5`;
      f('sbConcASub').textContent = `${res.labelA} · largest ${res.A.largest.name} ${pct(res.A.largest.weight)} · ${effText(res.A.effective, res.A.effectiveIsCap)} equal-sized names`;
      f('sbConcB').textContent = `${pct(res.B.top5)} top 5`;
      f('sbConcBSub').textContent = `${res.labelB} · largest ${res.B.largest.name} ${pct(res.B.largest.weight)} · ${effText(res.B.effective, res.B.effectiveIsCap)} equal-sized names`;
      f('sbMix').textContent = `${pct(res.mix.top.weight)}`;
      f('sbMixSub').textContent = `Largest company in your mix (${res.mix.top.name}) · ${effText(res.mix.effective, res.mix.effectiveIsCap)} equal-sized names`;
      f('sbColA').textContent = A; f('sbColB').textContent = B;
      f('sbSecA').textContent = A; f('sbSecB').textContent = B;
      f('sbMixHead').textContent = f('sbSecMix').textContent = `Your mix (${pct(res.split, 0)}/${pct(100 - res.split, 0)})`;
      const sharedBody = f('sbShared');
      if (res.shared.length) fillRows(sharedBody, res.shared, (r) => [r.name, pct(r.a), pct(r.b), pct(r.mix)]);
      else fillRows(sharedBody, [{}], () => ['No shared companies', '—', '—', '—']);
      fillRows(f('sbSectors'), res.sectors, (r) => [r.name, pct(r.a), pct(r.b), pct(r.mix)], (r) => (r.unlisted ? 'sb-unlisted' : ''));
      let note = explain(res);
      const d = res.A.dupes + res.B.dupes;
      if (d) note += ` ${d} repeated name${d === 1 ? ' was' : 's were'} added together.`;
      f('sbNote').textContent = note;
    }
    function update() { render(); save(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-sb-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = PRESETS[btn.getAttribute('data-sb-preset')];
        if (!p) return;
        f('sbLabelA').value = p.labelA; f('sbLabelB').value = p.labelB; f('sbSplit').value = p.split;
        f('sbHoldA').value = p.a.join('\n'); f('sbHoldB').value = p.b.join('\n');
        update();
      });
    });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { PRESETS, parseHoldings, parseNumber, validateFund, summarise, analyse, explain, keyOf, pct };
});
