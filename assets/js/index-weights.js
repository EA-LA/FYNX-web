/* FYNX "Index Trading Fundamentals" weighting comparer (site-qa run 138).
 * The reader's own basket of 2-8 hypothetical members, each with a share price P, shares
 * outstanding S (any unit, the same for every member) and a move r in % for one day.
 *   Market value (cap) = P x S.
 *   Weights: price-weighted w = P / sum(P); cap-weighted w = P x S / sum(P x S); equal w = 1 / n.
 *   Index return = sum(w x r) in %, contribution of a member = w x r in percentage points.
 *     (A price-weighted index is sum(P) / divisor; with the divisor unchanged during the day its
 *     return is sum(P x r) / sum(P), the same formula.)
 *   Breadth: members up / down / flat; share of each index's weight that sits in members that rose.
 *   Concentration (cap-weighted): largest weight and the effective number of members 1 / sum(w^2).
 *   Drift: cap weight after the move = P x S x (1 + r/100) / sum(...), until the next rebalance.
 *   One-member test: replace one member's move with your own and recompute all three returns.
 * Nothing here is a real index, quote or methodology; real indices add float adjustments, caps,
 * divisors and rebalancing rules. The basket is kept in this browser only.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxIndexWeights = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-index-weights-v1';
  const MIN = 2;
  const MAX = 8;
  const METHODS = ['cap', 'price', 'equal'];
  const LABEL = { cap: 'Cap-weighted', price: 'Price-weighted', equal: 'Equal-weighted' };
  const clean = (v) => Math.round(v * 1e10) / 1e10 || 0;

  // Positive or signed decimal; accepts 1,234.5, $ and % signs, a leading + and the minus sign −.
  function parseNumber(text, signed) {
    let s = String(text == null ? '' : text).trim().replace(/−/g, '-');
    s = signed ? s.replace(/\s*%$/, '') : s.replace(/^\$\s*/, '');
    if (!s) return NaN;
    const re = signed ? /^[+-]?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^[+-]?\.\d+$/ : /^(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$|^\.\d+$/;
    if (!re.test(s)) return NaN;
    return Number(s.replace(/,/g, ''));
  }

  const blank = (m) => !String(m.name || '').trim() && ['price', 'shares', 'change'].every((k) => String(m[k] == null ? '' : m[k]).trim() === '');

  // Raw text rows -> { members: [{name, price, shares, change}], error }
  function readRows(rows) {
    const members = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (blank(r)) continue;
      const label = String(r.name || '').trim() || `Member ${i + 1}`;
      const price = parseNumber(r.price, false);
      const shares = parseNumber(r.shares, false);
      const change = parseNumber(r.change, true);
      if (!(price > 0)) return { members, error: `${label}: enter a share price above 0.` };
      if (!(shares > 0)) return { members, error: `${label}: enter shares outstanding above 0 (any unit, the same for every member).` };
      if (!Number.isFinite(change)) return { members, error: `${label}: enter today’s move in %, e.g. 5 or −5.` };
      if (change <= -100 || change > 1000) return { members, error: `${label}: the move must be above −100% and at most +1,000%.` };
      members.push({ name: label.slice(0, 30), price, shares, change });
    }
    if (members.length < MIN) return { members, error: 'Enter at least two members to compare weighting methods.' };
    if (members.length > MAX) return { members, error: `Use at most ${MAX} members.` };
    return { members, error: '' };
  }

  function weightsFor(method, members) {
    const n = members.length;
    if (method === 'equal') return members.map(() => 1 / n);
    const v = members.map((m) => (method === 'price' ? m.price : m.price * m.shares));
    const total = v.reduce((a, b) => a + b, 0);
    return v.map((x) => x / total);
  }

  function indexReturn(method, members) {
    const w = weightsFor(method, members);
    return clean(w.reduce((a, x, i) => a + x * members[i].change, 0));
  }

  function analyse(members) {
    if (!Array.isArray(members) || members.length < MIN) return { error: 'Enter at least two members to compare weighting methods.' };
    const n = members.length;
    const methods = {};
    for (const k of METHODS) {
      const weights = weightsFor(k, members);
      const contrib = weights.map((w, i) => clean(w * members[i].change));
      const ret = clean(contrib.reduce((a, b) => a + b, 0));
      const upShare = clean(weights.reduce((a, w, i) => a + (members[i].change > 0 ? w : 0), 0) * 100);
      let top = 0;
      contrib.forEach((c, i) => { if (Math.abs(c) > Math.abs(contrib[top])) top = i; });
      methods[k] = { weights: weights.map((w) => clean(w * 100)), contrib, ret, upShare, topContributor: top };
    }
    const up = members.filter((m) => m.change > 0).length;
    const down = members.filter((m) => m.change < 0).length;
    const capW = weightsFor('cap', members);
    let topCap = 0;
    capW.forEach((w, i) => { if (w > capW[topCap]) topCap = i; });
    const effective = clean(1 / capW.reduce((a, w) => a + w * w, 0));
    const after = members.map((m) => m.price * m.shares * (1 + m.change / 100));
    const afterTotal = after.reduce((a, b) => a + b, 0);
    const rets = METHODS.map((k) => methods[k].ret);
    return {
      error: '',
      n,
      methods,
      breadth: { up, down, flat: n - up - down },
      topCap: { index: topCap, before: clean(capW[topCap] * 100), after: afterTotal > 0 ? clean(after[topCap] / afterTotal * 100) : 0 },
      effective,
      spread: clean(Math.max(...rets) - Math.min(...rets)),
      signsDiffer: rets.some((r) => r > 0) && rets.some((r) => r < 0),
    };
  }

  // Replace one member's move with `change` and return the three index returns, before and after.
  function oneMember(members, index, change) {
    if (!members[index] || !Number.isFinite(change) || change <= -100) return null;
    const swapped = members.map((m, i) => (i === index ? { ...m, change } : m));
    const out = {};
    for (const k of METHODS) {
      const now = indexReturn(k, members);
      const then = indexReturn(k, swapped);
      out[k] = { now, then, diff: clean(then - now) };
    }
    return out;
  }

  const sign = (v, dp) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(dp);
  const pct = (v, dp = 2) => sign(v, dp) + '%';
  const pts = (v, dp = 2) => sign(v, dp) + ' pts';

  function explain(members, r) {
    const out = [];
    const m = r.methods;
    out.push(`Same members, same moves: cap-weighted ${pct(m.cap.ret)}, price-weighted ${pct(m.price.ret)}, equal-weighted ${pct(m.equal.ret)}. The ${r.spread.toFixed(2)}-point gap between them comes from the weighting rule alone.`);
    const { up, down } = r.breadth;
    const tc = members[m.cap.topContributor];
    if (m.cap.ret > 0 && down > up) out.push(`The cap-weighted index rose although ${down} of ${r.n} members fell: ${tc.name} alone added ${pts(m.cap.contrib[m.cap.topContributor])}. A rising index does not mean most members are rising.`);
    else if (m.cap.ret < 0 && up > down) out.push(`The cap-weighted index fell although ${up} of ${r.n} members rose: ${tc.name} alone took off ${pts(Math.abs(m.cap.contrib[m.cap.topContributor]))}.`);
    let gapI = 0, gap = 0;
    members.forEach((x, i) => { const d = m.price.weights[i] - m.cap.weights[i]; if (Math.abs(d) > Math.abs(gap)) { gap = d; gapI = i; } });
    if (Math.abs(gap) >= 10) {
      const x = members[gapI];
      out.push(`${x.name} is ${m.price.weights[gapI].toFixed(1)}% of the price-weighted index but ${m.cap.weights[gapI].toFixed(1)}% of the cap-weighted one: price weighting follows the share price, not the size of the company, so a stock split or a high share price changes its influence.`);
    }
    const top = members[r.topCap.index];
    if (r.effective < r.n * 0.7) out.push(`Cap-weighted, ${top.name} is ${r.topCap.before.toFixed(1)}% of the index and the ${r.n} members behave like about ${r.effective.toFixed(1)} equally weighted ones.`);
    if (Math.abs(r.topCap.after - r.topCap.before) >= 0.05) out.push(`After these moves ${top.name}’s cap weight ${r.topCap.after > r.topCap.before ? 'grows' : 'shrinks'} from ${r.topCap.before.toFixed(1)}% to ${r.topCap.after.toFixed(1)}%: cap weights drift with prices until the next rebalance, while an equal-weighted index is reset back to ${(100 / r.n).toFixed(1)}% each.`);
    return out;
  }

  const PRESETS = {
    lesson: { name: 'Lesson example', shock: '10', rows: [['Large Co', '100', '8', '5'], ['Small Co', '50', '4', '-5']] },
    narrow: { name: 'Narrow leadership', shock: '-10', rows: [['Mega', '200', '50', '4'], ['Bank', '80', '20', '-1'], ['Retail', '60', '20', '-1.5'], ['Energy', '40', '25', '-0.5'], ['Telecom', '30', '20', '-2']] },
    pricey: { name: 'One high share price', shock: '10', rows: [['High price', '500', '1', '-3'], ['Big Co', '50', '40', '1'], ['Mid Co', '40', '30', '1'], ['Value Co', '20', '50', '1.5']] },
  };

  function loadState(storage) {
    try {
      const raw = storage && storage.getItem(STORE);
      if (!raw) return null;
      const s = JSON.parse(raw);
      if (!s || !Array.isArray(s.rows) || s.rows.length < MIN || s.rows.length > MAX) return null;
      const rows = s.rows.map((r) => (Array.isArray(r) ? r.slice(0, 4).map((v) => String(v == null ? '' : v).slice(0, 30)) : null));
      if (rows.some((r) => !r || r.length !== 4)) return null;
      return { rows, pick: Number.isInteger(s.pick) ? s.pick : 0, shock: String(s.shock == null ? '' : s.shock).slice(0, 12) };
    } catch (e) { return null; }
  }

  function saveState(storage, state) {
    try { if (!storage) return false; storage.setItem(STORE, JSON.stringify(state)); return true; } catch (e) { return false; }
  }

  function mount(doc, storage) {
    const box = doc.getElementById('ixBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const list = f('ixMembers'), status = f('ixStatus'), out = f('ixResult');
    let uid = 0;
    let current = null;

    function rowValues() {
      return [...list.querySelectorAll('fieldset.ix-member')].map((fs) => {
        const v = (k) => fs.querySelector(`[data-ix="${k}"]`).value;
        return { name: v('name'), price: v('price'), shares: v('shares'), change: v('change') };
      });
    }

    function field(fs, key, label, value, mode) {
      const id = `ix${key}${uid}`;
      const lab = doc.createElement('label');
      lab.htmlFor = id;
      lab.textContent = label;
      const input = doc.createElement('input');
      input.id = id; input.type = 'text'; input.autocomplete = 'off'; input.value = value;
      input.setAttribute('data-ix', key);
      if (mode) input.setAttribute('inputmode', mode);
      if (key === 'name') { input.maxLength = 30; input.placeholder = 'e.g. Company A'; }
      lab.appendChild(input);
      fs.querySelector('.lesson-tool-fields').appendChild(lab);
    }

    function addRow(vals) {
      uid += 1;
      const fs = doc.createElement('fieldset');
      fs.className = 'ix-member';
      const lg = doc.createElement('legend');
      fs.appendChild(lg);
      const grid = doc.createElement('div');
      grid.className = 'lesson-tool-fields';
      fs.appendChild(grid);
      const v = vals || ['', '', '', ''];
      field(fs, 'name', 'Name', v[0], '');
      field(fs, 'price', 'Share price', v[1], 'decimal');
      field(fs, 'shares', 'Shares outstanding', v[2], 'decimal');
      field(fs, 'change', 'Move today (%)', v[3], 'text');
      const rm = doc.createElement('button');
      rm.type = 'button'; rm.className = 'ix-remove'; rm.textContent = 'Remove';
      rm.addEventListener('click', () => { fs.remove(); relabel(); render(); });
      fs.appendChild(rm);
      list.appendChild(fs);
    }

    function relabel() {
      const sets = [...list.querySelectorAll('fieldset.ix-member')];
      sets.forEach((fs, i) => {
        fs.querySelector('legend').textContent = `Member ${i + 1}`;
        const rm = fs.querySelector('.ix-remove');
        rm.disabled = sets.length <= MIN;
        rm.setAttribute('aria-label', `Remove member ${i + 1}`);
      });
      f('ixAddRow').disabled = sets.length >= MAX;
    }

    function setRows(rows) {
      list.textContent = '';
      rows.forEach((r) => addRow(r));
      relabel();
    }

    const cell = (tr, tag, text, scope) => { const c = doc.createElement(tag); if (scope) c.scope = scope; c.textContent = text; tr.appendChild(c); return c; };

    function fillPick(members) {
      const sel = f('ixPick');
      const prev = sel.selectedIndex;
      sel.textContent = '';
      members.forEach((m, i) => { const o = doc.createElement('option'); o.value = String(i); o.textContent = m.name; sel.appendChild(o); });
      sel.selectedIndex = prev >= 0 && prev < members.length ? prev : 0;
    }

    function renderShock(members) {
      const k = f('ixPick').selectedIndex;
      const raw = f('ixShock').value;
      const shock = parseNumber(raw, true);
      const msg = f('ixShockOut');
      const tb = f('ixShockRows');
      tb.textContent = '';
      if (String(raw).trim() === '') { f('ixShockWrap').hidden = true; msg.textContent = 'Enter a move to see what one member does to each index.'; return; }
      const res = Number.isFinite(shock) && shock > -100 && shock <= 1000 ? oneMember(members, k, shock) : null;
      if (!res) { f('ixShockWrap').hidden = true; msg.textContent = 'Enter a move above −100% and at most +1,000%.'; return; }
      f('ixShockWrap').hidden = false;
      const name = members[k].name;
      msg.textContent = `${name} moving ${pct(shock)} instead of ${pct(members[k].change)}, everything else unchanged:`;
      for (const key of METHODS) {
        const tr = doc.createElement('tr');
        cell(tr, 'th', LABEL[key], 'row');
        cell(tr, 'td', pct(res[key].now));
        cell(tr, 'td', pct(res[key].then));
        cell(tr, 'td', pts(res[key].diff));
        tb.appendChild(tr);
      }
    }

    function render() {
      const rows = rowValues();
      const { members, error } = readRows(rows);
      current = null;
      if (error) { status.textContent = error; status.hidden = false; out.hidden = true; persist(rows); return; }
      status.hidden = true; out.hidden = false;
      const r = analyse(members);
      current = { members, r };
      f('ixCap').textContent = pct(r.methods.cap.ret);
      f('ixPrice').textContent = pct(r.methods.price.ret);
      f('ixEqual').textContent = pct(r.methods.equal.ret);
      const { up, down, flat } = r.breadth;
      f('ixBreadth').textContent = `${up} of ${r.n} rose`;
      f('ixBreadthSub').textContent = `${down} fell${flat ? `, ${flat} unchanged` : ''}. Weight in members that rose: ${r.methods.cap.upShare.toFixed(1)}% cap-weighted, ${r.methods.price.upShare.toFixed(1)}% price-weighted, ${r.methods.equal.upShare.toFixed(1)}% equal-weighted.`;
      const top = members[r.topCap.index];
      f('ixTop').textContent = `${top.name}: ${r.topCap.before.toFixed(1)}%`;
      f('ixTopSub').textContent = `Largest cap weight; ${r.topCap.after.toFixed(1)}% after today’s moves. The ${r.n} members act like ${r.effective.toFixed(1)} equal ones.`;
      const tb = f('ixRows');
      tb.textContent = '';
      members.forEach((m, i) => {
        const tr = doc.createElement('tr');
        const th = cell(tr, 'th', m.name, 'row');
        const sub = doc.createElement('span'); sub.className = 'ix-sub'; sub.textContent = pct(m.change); th.appendChild(sub);
        for (const k of METHODS) {
          const td = cell(tr, 'td', pts(r.methods[k].contrib[i]));
          const w = doc.createElement('span'); w.className = 'ix-sub'; w.textContent = `${r.methods[k].weights[i].toFixed(1)}%`; td.appendChild(w);
        }
        tb.appendChild(tr);
      });
      const tr = doc.createElement('tr');
      tr.className = 'lesson-yours';
      cell(tr, 'th', 'Index return', 'row');
      for (const k of METHODS) cell(tr, 'td', pct(r.methods[k].ret));
      tb.appendChild(tr);
      f('ixNote').textContent = explain(members, r).join(' ');
      fillPick(members);
      renderShock(members);
      persist(rows);
    }

    function persist(rows) {
      const saved = saveState(storage, { rows: rows.map((r) => [r.name, r.price, r.shares, r.change]), pick: f('ixPick').selectedIndex, shock: f('ixShock').value });
      f('ixSaveMsg').textContent = saved ? 'Your basket is kept in this browser only, so it is here next time.' : 'This browser is not saving data (private mode or storage blocked); the basket lasts for this visit only.';
    }

    function applyPreset(key) {
      const p = PRESETS[key];
      if (!p) return;
      setRows(p.rows);
      f('ixShock').value = p.shock;
      f('ixPick').textContent = '';
      render();
    }

    list.addEventListener('input', render);
    f('ixPick').addEventListener('change', () => { if (current) { renderShock(current.members); persist(rowValues()); } });
    f('ixShock').addEventListener('input', () => { if (current) { renderShock(current.members); persist(rowValues()); } });
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    f('ixAddRow').addEventListener('click', () => {
      if (list.querySelectorAll('fieldset.ix-member').length >= MAX) return;
      addRow(null); relabel(); render();
      const last = list.querySelector('fieldset.ix-member:last-of-type input');
      if (last) last.focus();
    });
    box.querySelectorAll('[data-ix-preset]').forEach((btn) => btn.addEventListener('click', () => applyPreset(btn.getAttribute('data-ix-preset'))));

    const saved = loadState(storage);
    if (saved) {
      setRows(saved.rows);
      f('ixShock').value = saved.shock;
      render();
      if (current && saved.pick >= 0 && saved.pick < current.members.length) { f('ixPick').selectedIndex = saved.pick; renderShock(current.members); }
    } else applyPreset('lesson');
  }

  if (typeof document !== 'undefined') {
    const go = () => { let s = null; try { s = window.localStorage; } catch (e) { s = null; } mount(document, s); };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
    else go();
  }

  return { parseNumber, readRows, weightsFor, indexReturn, analyse, oneMember, explain, loadState, saveState, PRESETS, STORE, MIN, MAX };
});
