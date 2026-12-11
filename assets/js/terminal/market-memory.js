/* FYNX Terminal plugin: MEMORY. FYNX Market Memory inside the Terminal (same engine and data as /market-memory):
 * how a market moved after Fed decisions, US jobless claims and archived releases, against ordinary days.
 * Opens on the market in focus when it is one of the 17 archived markets. Command: MEMORY (or MM). */
(window.FynxTerminalPlugins = window.FynxTerminalPlugins || []).push((T, PG) => {
  'use strict';
  if (!PG || !window.FynxMarketMemoryUI) return;
  const archived = new Set(window.FynxMarketMemoryUI.MARKETS.map(m => m[0]));
  const ALIAS = {GOLD: 'XAUUSD', XAU: 'XAUUSD', SILVER: 'XAGUSD', SPX: 'SPX500', SPY: 'SPX500', ES: 'SPX500', NDX: 'NAS100', QQQ: 'NAS100', NQ: 'NAS100', DJI: 'US30', DIA: 'US30', YM: 'US30', BTC: 'BTCUSD', ETH: 'ETHUSD'};
  function focusMarket() {
    const raw = String(T.S?.sym?.symbol ? (T.shortOf?.(T.S.sym.symbol) || T.S.sym.symbol) : '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (archived.has(raw)) return raw;
    if (ALIAS[raw]) return ALIAS[raw];
    const pair = raw.replace(/=X$/, ''); return archived.has(pair) ? pair : null;
  }
  function render(host) {
    PG.setHead?.('MEMORY', 'Market Memory', 'How markets reacted to past events · daily prices since 2016');
    host.append(T.el('p', 'pg-note', 'How markets moved after Federal Reserve decisions, US jobless claims and major releases, compared with ordinary days. Daily prices; sources linked on every event.'));
    const box = T.el('div'); host.append(box);
    const m = focusMarket();
    window.FynxMarketMemoryUI.mount(box, m ? {variant: 'terminal', market: m} : {variant: 'terminal'});
  }
  for (const n of ['memory', 'mm']) PG.add(n, 'Market Memory', render);
  T.PAGE_NAMES.push('MEMORY', 'MM');
  T.Trader?.addNav?.('memory', 'Memory', 'Market Memory: how markets reacted to past events');
});
