(function (root) {
  'use strict';
  function readPips(raw, locale) {
    const text = String(raw ?? '').trim();
    if (!text || text.length > 24) return null;
    const normalize = root.FynxDecimalInput?.normalize;
    if (!normalize) return null;
    const canonical = normalize(text, locale);
    if (canonical === null) return null;
    const pips = Number(canonical);
    return Number.isFinite(pips) && pips >= 0 && pips <= 1000000 ? pips : null;
  }
  function calculate({entry, distance, pip, side, pips}) {
    if (![entry, distance, pip, pips].every(Number.isFinite) ||
        entry <= 0 || distance <= 0 || pip <= 0 || pips < 0 || !['buy','sell'].includes(side)) return null;
    const total = distance + pips * pip;
    const result = {
      fill: side === 'buy' ? entry - total : entry + total,
      plannedPips: distance / pip,
      totalPips: total / pip,
      riskMultiple: total / distance
    };
    return result.fill > 0 && Object.values(result).every(Number.isFinite) ? result : null;
  }
  const api = {readPips, calculate};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FynxATRStopFill = api;
})(typeof window === 'undefined' ? globalThis : window);
