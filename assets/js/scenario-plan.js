/* FYNX "Scenario Planning Before Releases" plan box (site-qa run 147).
 * The lesson's practice as a worksheet: write a scenario table for one release
 * before it comes out, lock it, then check which row the published numbers fall in.
 *   Headline reading: above if actual > consensus + band, below if actual < consensus - band,
 *   otherwise in line (the band edges count as in line). The same for the optional
 *   underlying measure (e.g. core), with its own consensus and band.
 *   Scenario: with no underlying measure, the headline's reading. When both readings agree,
 *   that reading. When they differ (one above and one below, or one in line and the other
 *   not), "mixed".
 *   Optional liquidity rule: if the spread you saw is wider than the widest you accept,
 *   the "unclear information or poor liquidity" row applies as well.
 * "Higher means" only changes the words (hotter/stronger or weaker); it never changes the maths.
 * No probabilities are assigned. Inputs stay in this browser (localStorage) and never
 * enter the page address.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxScenarioPlan = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const STORE = 'fynx-scenario-plan-v1';
  const LIMIT = 1e12;
  const KEYS = ['above', 'below', 'inline', 'mixed', 'unclear'];
  const has = (v) => v !== null && v !== undefined;
  const ok = (v) => Number.isFinite(v) && Math.abs(v) <= LIMIT;
  // Decimal-safe difference: inputs carry at most a few decimals.
  const diff = (a, b) => Math.round((a - b) * 1e9) / 1e9;

  function parseNumber(text) {
    let raw = String(text == null ? '' : text).trim().replace(/−/g, '-');
    if (raw.endsWith('%')) raw = raw.slice(0, -1).trimEnd();
    if (!/^[+-]?(?:(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|\.\d+)$/.test(raw)) return NaN;
    return Number(raw.replace(/,/g, ''));
  }
  const parseOptional = (text) => (String(text == null ? '' : text).trim() === '' ? null : parseNumber(text));

  // One measure against its consensus and band: 'above' | 'below' | 'inline'.
  function read(actual, consensus, band) {
    const d = diff(actual, consensus);
    if (d > band) return 'above';
    if (d < -band) return 'below';
    return 'inline';
  }

  function combine(head, core) {
    if (!has(core) || head === core) return head;
    return 'mixed';
  }

  function validate(i) {
    if (!ok(i.consensus)) return 'Enter the headline consensus (a number; a minus sign is fine).';
    if (!ok(i.band) || i.band < 0) return 'Enter how far from the consensus still counts as in line (0 or more, in the release’s units).';
    const coreParts = [i.coreConsensus, i.coreBand].filter(has).length;
    if (coreParts === 1) return 'For the underlying measure, enter both its consensus and its in-line band, or leave both blank.';
    if (has(i.coreConsensus) && !ok(i.coreConsensus)) return 'Enter the underlying consensus as a number, or leave it blank.';
    if (has(i.coreBand) && (!ok(i.coreBand) || i.coreBand < 0)) return 'Enter the underlying in-line band as 0 or more, or leave it blank.';
    if (has(i.actual) && !ok(i.actual)) return 'Enter the published headline as a number, or leave it blank until the release.';
    if (has(i.coreActual) && !ok(i.coreActual)) return 'Enter the published underlying figure as a number, or leave it blank.';
    if (has(i.coreActual) && !has(i.coreConsensus)) return 'Add the underlying consensus and band to compare the published underlying figure.';
    if (has(i.maxSpread) && !(Number.isFinite(i.maxSpread) && i.maxSpread >= 0)) return 'Enter the widest spread you accept as 0 or more, or leave it blank.';
    if (has(i.spread) && !(Number.isFinite(i.spread) && i.spread >= 0)) return 'Enter the spread you saw as 0 or more, or leave it blank.';
    return '';
  }

  // Thresholds for the table: in line from lo to hi (inclusive).
  function bounds(consensus, band) {
    return { lo: diff(consensus, band), hi: diff(consensus + band, 0) };
  }

  function analyse(i) {
    const error = validate(i);
    if (error) return { error };
    const hasCore = has(i.coreConsensus);
    const res = {
      head: bounds(i.consensus, i.band),
      core: hasCore ? bounds(i.coreConsensus, i.coreBand) : null,
      released: has(i.actual),
      headRead: null, coreRead: null, scenario: null, unclear: null,
      headGap: null, coreGap: null,
    };
    if (has(i.maxSpread) && has(i.spread)) res.unclear = diff(i.spread, i.maxSpread) > 0;
    if (!res.released) return res;
    res.headRead = read(i.actual, i.consensus, i.band);
    res.headGap = diff(i.actual, i.consensus);
    if (hasCore && has(i.coreActual)) {
      res.coreRead = read(i.coreActual, i.coreConsensus, i.coreBand);
      res.coreGap = diff(i.coreActual, i.coreConsensus);
    }
    res.scenario = combine(res.headRead, res.coreRead);
    return res;
  }

  // Plan rows that are still empty, and plan text that puts a number on the odds.
  function review(plans) {
    const missing = KEYS.filter((k) => !String((plans[k] && plans[k].plan) || '').trim());
    const odds = KEYS.filter((k) => {
      const t = `${(plans[k] && plans[k].plan) || ''} ${(plans[k] && plans[k].stop) || ''}`;
      return /\b\d{1,3}\s*%\s*(chance|odds|likely|probab)|\bprobab|\bodds\b|\b\d{1,3}\s*%\s*sure/i.test(t);
    });
    return { missing, odds };
  }

  function words(higher) {
    return higher === 'weak'
      ? { above: 'weaker', below: 'stronger' }
      : { above: 'hotter or stronger', below: 'cooler or weaker' };
  }

  const fmt = (v, unit) => {
    const s = (+v.toFixed(6)).toLocaleString('en-US', { maximumFractionDigits: 6 });
    return (v < 0 ? s.replace('-', '−') : s) + (unit === 'rate' ? '%' : '');
  };
  const gapText = (v, unit) => (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v), '') + (unit === 'rate' ? ' pp' : '');

  const TITLES = {
    above: 'Above expectations',
    below: 'Below expectations',
    inline: 'In line',
    mixed: 'Mixed information',
    unclear: 'Unclear information or poor liquidity',
  };

  function conditionText(key, res, unit, higher) {
    const w = words(higher);
    const h = res.head, c = res.core;
    const headAbove = `headline above ${fmt(h.hi, unit)}`, headBelow = `headline below ${fmt(h.lo, unit)}`;
    const headIn = h.lo === h.hi ? `headline exactly ${fmt(h.lo, unit)}` : `headline from ${fmt(h.lo, unit)} to ${fmt(h.hi, unit)}`;
    if (key === 'above') return c ? `${headAbove} and underlying above ${fmt(c.hi, unit)} (${w.above})` : `${headAbove} (${w.above})`;
    if (key === 'below') return c ? `${headBelow} and underlying below ${fmt(c.lo, unit)} (${w.below})` : `${headBelow} (${w.below})`;
    if (key === 'inline') return c ? `${headIn} and underlying from ${fmt(c.lo, unit)} to ${fmt(c.hi, unit)}` : headIn;
    if (key === 'mixed') return c ? 'headline and underlying measure point different ways (or one is in line and the other is not)' : 'add an underlying measure to define this row; until then, use it for details such as revisions that disagree with the headline';
    return 'figures delayed, disputed or hard to read, or the spread is wider than you accept';
  }

  const FIELDS = ['spName', 'spUnit', 'spHigher', 'spCons', 'spBand', 'spCoreCons', 'spCoreBand', 'spMaxSpread',
    'spAboveP', 'spAboveS', 'spBelowP', 'spBelowS', 'spInlineP', 'spInlineS', 'spMixedP', 'spMixedS', 'spUnclearP', 'spUnclearS',
    'spActual', 'spCoreActual', 'spSpread', 'spNotes'];
  const PLAN_FIELDS = FIELDS.slice(0, 18);
  const ROW_IDS = { above: 'Above', below: 'Below', inline: 'Inline', mixed: 'Mixed', unclear: 'Unclear' };

  function mount(doc) {
    const box = doc.getElementById('spBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('spStatus'), out = f('spResult'), list = f('spRows'), note = f('spNote'), lockMsg = f('spLockMsg');
    let storage = null;
    try { storage = window.localStorage; } catch (e) { storage = null; }
    let lock = null; // { at: ISO string, edited: boolean }
    try {
      const saved = storage && JSON.parse(storage.getItem(STORE) || 'null');
      if (saved && typeof saved === 'object') {
        for (const id of FIELDS) if (typeof saved[id] === 'string' && saved[id].length <= 400) f(id).value = saved[id];
        if (saved.lock && typeof saved.lock.at === 'string' && !Number.isNaN(Date.parse(saved.lock.at))) lock = { at: saved.lock.at, edited: !!saved.lock.edited };
      }
    } catch (e) { /* ignore unreadable saved values */ }

    function inputs() {
      return {
        consensus: parseNumber(f('spCons').value),
        band: parseNumber(f('spBand').value),
        coreConsensus: parseOptional(f('spCoreCons').value),
        coreBand: parseOptional(f('spCoreBand').value),
        actual: parseOptional(f('spActual').value),
        coreActual: parseOptional(f('spCoreActual').value),
        maxSpread: parseOptional(f('spMaxSpread').value),
        spread: parseOptional(f('spSpread').value),
      };
    }
    function plans() {
      const p = {};
      for (const k of KEYS) p[k] = { plan: f(`sp${ROW_IDS[k]}P`).value, stop: f(`sp${ROW_IDS[k]}S`).value };
      return p;
    }
    function save() {
      if (!storage) return;
      const v = {};
      for (const id of FIELDS) v[id] = f(id).value;
      if (lock) v.lock = lock;
      try { storage.setItem(STORE, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ }
    }
    function applyLock() {
      for (const id of PLAN_FIELDS) {
        const el = f(id);
        if (el.tagName === 'SELECT') el.disabled = !!lock; else el.readOnly = !!lock;
      }
      box.querySelectorAll('[data-sp-preset]').forEach((b) => { b.disabled = !!lock; });
      f('spLock').textContent = lock ? 'Unlock to edit the plan' : 'Lock the plan before the release';
      f('spLock').setAttribute('aria-pressed', lock ? 'true' : 'false');
      if (!lock) lockMsg.textContent = 'Not locked yet. Lock the plan before the release so you compare against what you wrote, not a version edited afterwards.';
      else {
        const when = new Date(lock.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
        lockMsg.textContent = `Plan locked ${when}${lock.edited ? ' (re-locked after it was unlocked for editing; keep that in mind when you review)' : ''}.`;
      }
    }
    function render() {
      const unit = f('spUnit').value, higher = f('spHigher').value;
      const res = analyse(inputs());
      list.textContent = '';
      if (res.error) {
        status.textContent = res.error;
        status.hidden = false;
        out.hidden = true;
        return res;
      }
      status.hidden = true;
      out.hidden = false;
      const p = plans();
      const match = res.scenario;
      for (const k of KEYS) {
        const li = doc.createElement('li');
        li.className = 'sp-row';
        const hit = k === match || (k === 'unclear' && res.unclear === true);
        if (hit) li.classList.add('sp-hit');
        const h = doc.createElement('h3');
        h.textContent = TITLES[k] + (hit ? ' — applies' : '');
        const cond = doc.createElement('p');
        cond.className = 'sp-cond';
        cond.textContent = 'If: ' + conditionText(k, res, unit, higher);
        const plan = doc.createElement('p');
        plan.textContent = 'Plan: ' + (p[k].plan.trim() || 'not written yet');
        if (!p[k].plan.trim()) plan.className = 'sp-empty';
        const stop = doc.createElement('p');
        stop.textContent = 'Wrong if: ' + (p[k].stop.trim() || 'not written yet');
        if (!p[k].stop.trim()) stop.className = 'sp-empty';
        li.append(h, cond, plan, stop);
        list.appendChild(li);
      }
      const rv = review(p);
      const name = f('spName').value.trim() || 'this release';
      const w = words(higher);
      f('spHead').textContent = res.released ? `${TITLES[res.headRead]}` : 'Waiting for the release';
      f('spHeadSub').textContent = res.released ? `${fmt(inputs().actual, unit)} vs ${fmt(inputs().consensus, unit)} consensus (${gapText(res.headGap, unit)})` : `In line from ${fmt(res.head.lo, unit)} to ${fmt(res.head.hi, unit)}`;
      f('spCore').textContent = !res.core ? 'Not used' : res.coreRead ? TITLES[res.coreRead] : (res.released ? 'Not entered' : 'Waiting for the release');
      f('spCoreSub').textContent = !res.core ? 'Add an underlying measure to plan a mixed case' : res.coreRead ? `${fmt(inputs().coreActual, unit)} vs ${fmt(inputs().coreConsensus, unit)} consensus (${gapText(res.coreGap, unit)})` : `In line from ${fmt(res.core.lo, unit)} to ${fmt(res.core.hi, unit)}`;
      f('spScenario').textContent = match ? TITLES[match] + (res.unclear ? ' + poor liquidity' : '') : (res.unclear ? 'Poor liquidity' : '—');
      f('spScenarioSub').textContent = res.unclear === true ? 'The spread you saw is wider than you accept' : res.unclear === false ? 'Spread within your limit' : (match ? 'Row highlighted below' : 'Enter the published figures after the release');
      const parts = [];
      if (rv.missing.length) parts.push(`${rv.missing.length} of 5 rows have no plan yet (${rv.missing.map((k) => TITLES[k].toLowerCase()).join(', ')}). “No action” is a valid plan; write it down.`);
      else parts.push('Every row has a plan, including the unclear case.');
      if (rv.odds.length) parts.push(`The ${rv.odds.map((k) => TITLES[k].toLowerCase()).join(', ')} row puts a number on the odds. The lesson warns against assigning probabilities without evidence; describe the condition instead.`);
      if (!res.core) parts.push('With only the headline, a mixed release (headline one way, details another) cannot be spotted automatically. Add an underlying measure such as core if the release has one.');
      if (match) {
        let s = `For ${name}: the headline reads ${TITLES[res.headRead].toLowerCase()}`;
        if (res.headRead !== 'inline') s += ` (${w[res.headRead]})`;
        if (res.coreRead) s += res.coreRead === res.headRead ? ' and the underlying measure agrees' : `, but the underlying measure reads ${TITLES[res.coreRead].toLowerCase()}`;
        s += `, so the ${TITLES[match].toLowerCase()} row applies.`;
        if (res.core && !res.coreRead) s += ' The underlying figure is not entered yet, so a mixed reading cannot be ruled out.';
        parts.push(s);
        if (!lock) parts.push('The plan was not locked, so it may have been edited after the numbers came out.');
      }
      if (res.unclear === true) parts.push('The spread you saw is wider than your limit, so the unclear-or-poor-liquidity row applies too.');
      note.textContent = parts.join(' ');
      return res;
    }
    // Grow each note box to show its whole text (2-row boxes clip a sentence on small phones).
    function grow() {
      box.querySelectorAll('textarea').forEach((el) => {
        if (!el.offsetParent) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight + 2}px`;
      });
    }
    function update() { render(); save(); grow(); }
    box.addEventListener('input', update);
    box.addEventListener('change', update);
    box.addEventListener('submit', (e) => { e.preventDefault(); update(); });
    box.querySelectorAll('[data-sp-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (lock) return;
        const vals = btn.getAttribute('data-sp-preset').split('|');
        FIELDS.forEach((id, i) => { f(id).value = vals[i] || ''; });
        if (f('spUnit').value === '') f('spUnit').value = 'rate';
        if (f('spHigher').value === '') f('spHigher').value = 'strong';
        update();
      });
    });
    f('spLock').addEventListener('click', () => {
      if (lock) lock = null;
      else {
        const res = analyse(inputs());
        if (res.error) { render(); return; }
        lock = { at: new Date().toISOString(), edited: box.dataset.spWasLocked === '1' };
      }
      box.dataset.spWasLocked = '1';
      applyLock();
      update();
    });
    f('spCopy').addEventListener('click', () => {
      const res = render();
      const msg = f('spCopyMsg');
      if (res.error) { msg.textContent = 'Fix the highlighted field first.'; return; }
      const unit = f('spUnit').value, higher = f('spHigher').value, p = plans();
      const lines = [`Scenario plan: ${f('spName').value.trim() || 'release'}`];
      if (lock) lines.push(`Locked: ${lock.at}${lock.edited ? ' (re-locked after an unlock)' : ''}`);
      for (const k of KEYS) {
        lines.push(`${TITLES[k]}${k === res.scenario || (k === 'unclear' && res.unclear) ? ' [APPLIES]' : ''}`);
        lines.push(`  If: ${conditionText(k, res, unit, higher)}`);
        lines.push(`  Plan: ${p[k].plan.trim() || '-'}`);
        lines.push(`  Wrong if: ${p[k].stop.trim() || '-'}`);
      }
      if (res.released) lines.push(`Published headline: ${fmt(inputs().actual, unit)}${res.coreRead ? `; underlying: ${fmt(inputs().coreActual, unit)}` : ''}`);
      if (f('spNotes').value.trim()) lines.push(`What happened: ${f('spNotes').value.trim()}`);
      const text = lines.join('\n');
      const done = () => { msg.textContent = 'Plan copied. Paste it into your journal.'; };
      const fail = () => { msg.textContent = 'Copy is blocked in this browser. Select the rows above and copy them by hand.'; };
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fail);
        else fail();
      } catch (e) { fail(); }
    });
    f('spReset').addEventListener('click', () => {
      lock = null;
      delete box.dataset.spWasLocked;
      for (const id of FIELDS) {
        const el = f(id);
        if (el.tagName === 'SELECT') el.selectedIndex = 0; else el.value = '';
      }
      f('spBand').value = '0';
      applyLock();
      update();
      f('spCopyMsg').textContent = 'Cleared. Enter a new release or pick an example.';
    });
    if (lock) box.dataset.spWasLocked = '1';
    applyLock();
    render();
    grow();
    if (typeof window !== 'undefined') window.addEventListener('resize', grow);
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { KEYS, TITLES, parseNumber, parseOptional, read, combine, validate, bounds, analyse, review, conditionText };
});
