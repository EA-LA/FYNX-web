/* FYNX drawdown recovery table (site-qa run 118).
 * For a set of drawdown depths: the gain needed to get back to the peak,
 * how many losses in a row at a fixed risk % produce that drawdown, and how
 * many wins at that risk % and reward-to-risk climb back out. Fixed-fractional
 * risk on the current balance (each loss = -r%, each win = +r% x RR).
 * Pure functions are exported for tests; the widget is wired on
 * risk-management.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FynxDrawdownRecovery = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const DEPTHS = [5, 10, 15, 20, 25, 30, 40, 50, 75];
  const EPS = 1e-9;

  // Gain (%) needed after a d% drawdown to return to the starting balance.
  function gainNeeded(d) {
    return (d / (100 - d)) * 100;
  }

  // Smallest k with (1 - r)^k <= 1 - d.
  function lossesToReach(d, r) {
    const k = Math.log(1 - d / 100) / Math.log(1 - r / 100);
    return Math.max(1, Math.ceil(k - EPS));
  }

  // Smallest k with (1 + r x RR)^k >= 1 / (1 - d).
  function winsToRecover(d, r, rr) {
    const k = Math.log(1 / (1 - d / 100)) / Math.log(1 + (r * rr) / 100);
    return Math.max(1, Math.ceil(k - EPS));
  }

  function validate({ riskPct, rr, drawdown, balance }) {
    if (!Number.isFinite(riskPct) || riskPct < 0.1 || riskPct > 20) return 'Enter a risk per trade between 0.1% and 20%.';
    if (!Number.isFinite(rr) || rr < 0.1 || rr > 20) return 'Enter a reward-to-risk between 0.1 and 20.';
    if (drawdown != null && (!Number.isFinite(drawdown) || drawdown < 0.1 || drawdown > 99)) return 'Enter a drawdown between 0.1% and 99%.';
    if (balance != null && (!Number.isFinite(balance) || balance <= 0 || balance > 1e12)) return 'Enter a starting balance above 0, or leave it empty.';
    return '';
  }

  function rows({ riskPct, rr, drawdown = null, balance = null }) {
    const error = validate({ riskPct, rr, drawdown, balance });
    if (error) return { error };
    const depths = DEPTHS.slice();
    const mine = drawdown == null ? null : drawdown;
    if (mine != null && !depths.includes(mine)) depths.push(mine);
    depths.sort((a, b) => a - b);
    return {
      rows: depths.map((d) => ({
        drawdown: d,
        yours: d === mine,
        gain: gainNeeded(d),
        losses: lossesToReach(d, riskPct),
        wins: winsToRecover(d, riskPct, rr),
        left: balance == null ? null : balance * (1 - d / 100),
        needed: balance == null ? null : balance * (d / 100),
      })),
    };
  }

  // Export only validated numeric assumptions and modeled rows; no network request.
  function recoveryCSV({riskPct, rr, drawdown = null, balance = null}) {
    const result = rows({riskPct, rr, drawdown, balance});
    if (result.error) return null;
    const header = ['Drawdown (%)', 'Your drawdown', 'Gain to recover (%)',
      'Consecutive losses to reach', 'Consecutive wins from depth', 'Risk per trade (%)', 'Reward-to-risk (R)'];
    if (balance != null) header.push('Starting balance (USD)', 'Balance left (USD)', 'Amount lost (USD)');
    const lines = result.rows.map(r => {
      const values = [r.drawdown, r.yours ? 'Yes' : 'No', r.gain.toFixed(6), r.losses, r.wins, riskPct, rr];
      if (balance != null) values.push(balance.toFixed(2), r.left.toFixed(2), r.needed.toFixed(2));
      return values.join(',');
    });
    return [header.join(','), ...lines].join('\r\n') + '\r\n';
  }

  // Final equity relative to the original peak. The order changes interim
  // drawdown, but not the product of fixed-fractional win/loss factors.
  function mixedRecovery({riskPct, rr, drawdown, wins, losses}) {
    if (validate({riskPct, rr, drawdown}) || !Number.isFinite(drawdown) ||
        ![wins, losses].every(n => Number.isInteger(n) && n >= 0 && n <= 100)) return null;
    const risk = riskPct / 100;
    const logRatio = Math.log1p(-drawdown / 100) + wins * Math.log1p(risk * rr) + losses * Math.log1p(-risk);
    return { ratio: Math.exp(logRatio), gapPct: 100 * Math.expm1(logRatio) };
  }

  // Solve the same fixed-fractional model for the minimum whole number of wins
  // that offsets both the original drawdown and the specified additional losses.
  function winsNeededWithLosses({riskPct, rr, drawdown}, losses) {
    if (validate({riskPct, rr, drawdown}) || !Number.isFinite(drawdown) ||
        !Number.isInteger(losses) || losses < 0 || losses > 100) return null;
    const risk = riskPct / 100;
    const gap = Math.log1p(-drawdown / 100) + losses * Math.log1p(-risk);
    return Math.max(1, Math.ceil(-gap / Math.log1p(risk * rr) - EPS));
  }

  function parseNumber(text, unit) {
    let value = String(text == null ? '' : text).trim();
    if (value === '') return null;
    // Only strip an appropriate affix and valid thousands grouping.
    if ((unit === 'USD' || unit == null) && value.startsWith('$')) value = value.replace(/^\$\s*/, '');
    else if (unit === '%' || unit == null) value = value.replace(/\s*%$/, '');
    if (!/^(?:\d+(?:\.\d+)?|\.\d+|[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?)$/.test(value)) return NaN;
    return Number(value.replace(/,/g, ''));
  }

  function pct(v) {
    return (v >= 100 ? v.toFixed(0) : v.toFixed(1)).replace(/\.0$/, '') + '%';
  }

  function money(v) {
    return '$' + v.toLocaleString('en-US', { minimumFractionDigits: v >= 1000 ? 0 : 2, maximumFractionDigits: v >= 1000 ? 0 : 2 });
  }

  function mount(doc) {
    const box = doc.getElementById('ddrBox');
    if (!box) return;
    const f = (id) => doc.getElementById(id);
    const status = f('ddrStatus'), body = f('ddrBody'), note = f('ddrNote'), balHead = f('ddrBalHead'), lossHead = f('ddrLossHead');
    const mixWins = f('ddrMixWins'), mixLosses = f('ddrMixLosses'), mixStatus = f('ddrMixResult');
    const exportLink = f('ddrExport');
    let mixBase = null;
    // Small screens should not be forced to render very long cash amounts.
    const concise = (value, decimals) => value >= 1e9 ? value.toExponential(3) :
      value.toLocaleString('en-US', {minimumFractionDigits:decimals, maximumFractionDigits:decimals});
    function renderMix() {
      if (!mixWins || !mixLosses || !mixStatus) return;
      const raw = [mixWins, mixLosses].map(field => field.value.trim());
      if (raw.every(text => !text)) { mixStatus.textContent = ''; return; }
      if (!mixBase) { mixStatus.textContent = 'Correct the recovery-table inputs above to see this scenario.'; return; }
      const counts = raw.map(text => text === '' ? 0 : /^\d{1,3}$/.test(text) ? Number(text) : NaN);
      const result = mixedRecovery({...mixBase, wins: counts[0], losses: counts[1]});
      if (!result) { mixStatus.textContent = 'Use whole numbers from 0 to 100 for wins and losses.'; return; }
      const {ratio, gapPct} = result;
      const distance = Math.abs(gapPct);
      const relative = distance < 1e-9 ? 'back at the old peak' :
        (distance < 0.005 ? 'less than 0.005' : concise(distance, 2)) + '% ' + (gapPct > 0 ? 'above' : 'below') + ' the old peak';
      const needed = raw[1] ? winsNeededWithLosses(mixBase, counts[1]) : null;
      const threshold = needed == null ? '' :
        ` With ${counts[1]} ${counts[1] === 1 ? 'loss' : 'losses'}, the model needs at least ${needed.toLocaleString('en-US')} ${needed === 1 ? 'win' : 'wins'} in total to reach the old peak.` +
        (needed > 100 ? ' That is above the 100-win input limit.' : '');
      mixStatus.textContent = `Starting ${mixBase.drawdown}% below the peak: ${counts[0]} ${counts[0] === 1 ? 'win' : 'wins'} and ${counts[1]} ${counts[1] === 1 ? 'loss' : 'losses'} leave equity ${relative}.` +
        (mixBase.balance == null ? '' : ` Modeled ending balance: $${concise(mixBase.balance * ratio, 2)}.`) + threshold;
    }
    function render() {
      const riskPct = parseNumber(f('ddrRisk').value, '%');
      const rr = parseNumber(f('ddrRR').value, 'R');
      const drawdown = parseNumber(f('ddrDepth').value, '%');
      const balance = parseNumber(f('ddrBalance').value, 'USD');
      const inputs = { riskPct: riskPct == null ? NaN : riskPct, rr: rr == null ? NaN : rr, drawdown, balance };
      const res = rows(inputs);
      if (exportLink) {
        const csv = res.error ? null : recoveryCSV(inputs);
        exportLink.hidden = csv == null;
        if (csv == null) exportLink.removeAttribute('href');
        else exportLink.href = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
      }
      body.textContent = '';
      mixBase = null;
      if (res.error) {
        balHead.hidden = true;
        lossHead.hidden = true;
        status.textContent = res.error;
        status.hidden = false;
        note.textContent = '';
        renderMix();
        return;
      }
      status.hidden = true;
      const showBal = balance != null;
      balHead.hidden = !showBal;
      lossHead.hidden = !showBal;
      for (const r of res.rows) {
        const tr = doc.createElement('tr');
        if (r.yours) tr.className = 'ddr-yours';
        const cells = [r.drawdown + '%', pct(r.gain), String(r.losses), String(r.wins)];
        if (showBal) cells.splice(1, 0, money(r.left), money(r.needed));
        cells.forEach((text, i) => {
          const td = doc.createElement(i === 0 ? 'th' : 'td');
          if (i === 0) td.scope = 'row';
          td.textContent = text;
          if (i === 0 && r.yours) {
            const tag = doc.createElement('span');
            tag.className = 'ddr-tag';
            tag.textContent = 'yours';
            td.appendChild(tag);
          }
          tr.appendChild(td);
        });
        body.appendChild(tr);
      }
      const ref = res.rows.find((r) => r.yours) || res.rows.find((r) => r.drawdown === 20);
      note.textContent = `At ${riskPct}% risk, ${ref.losses} consecutive ${ref.losses === 1 ? 'loss reaches or exceeds' : 'losses reach or exceed'} a ${ref.drawdown}% drawdown. From exactly ${ref.drawdown}% down, recovery needs a ${pct(ref.gain)} gain: ${ref.wins} consecutive ${ref.wins === 1 ? 'win' : 'wins'} at ${rr}R, or more trades with losses in between.` +
        (showBal ? ` At that drawdown, on ${money(balance)} that is ${money(ref.needed)} lost and ${money(ref.left)} left.` : '');
      mixBase = {riskPct, rr, drawdown: ref.drawdown, balance};
      renderMix();
    }
    box.addEventListener('input', (e) => {
      if (e.target === mixWins || e.target === mixLosses) renderMix();
      else render();
    });
    box.addEventListener('submit', (e) => { e.preventDefault(); render(); });
    render();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => mount(document));
    else mount(document);
  }

  return { DEPTHS, gainNeeded, lossesToReach, winsToRecover, rows, recoveryCSV, mixedRecovery, winsNeededWithLosses, parseNumber, validate };
});
