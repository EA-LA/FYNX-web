/* FYNX Terminal plugin: MEMORY. FYNX Market Memory inside the Terminal (same engine and data as /market-memory):
 * how a market moved after Fed decisions, US jobless claims and archived releases, against ordinary days.
 * Opens on the archived market in focus or an explicitly identified index proxy. Command: MEMORY (or MM). */
(window.FynxTerminalPlugins = window.FynxTerminalPlugins || []).push((T, PG) => {
  'use strict';
  if (!PG || !window.FynxMarketMemoryUI) return;
  const archived = new Map(window.FynxMarketMemoryUI.MARKETS);
  const spot = new Map([
    ['JPY=X', 'USDJPY'], ['CAD=X', 'USDCAD'], ['CHF=X', 'USDCHF'],
    ['BTC-USD', 'BTCUSD'], ['ETH-USD', 'ETHUSD']
  ]);
  const proxies = new Map([
    ['^GSPC', 'SPX500'], ['SPX', 'SPX500'], ['SPY', 'SPX500'], ['ES=F', 'SPX500'],
    ['^NDX', 'NAS100'], ['NDX', 'NAS100'], ['QQQ', 'NAS100'], ['NQ=F', 'NAS100'],
    ['^DJI', 'US30'], ['DJI', 'US30'], ['INDU', 'US30'], ['DIA', 'US30'], ['YM=F', 'US30']
  ]);
  function focusMarket() {
    const symbol = String(T.S?.sym?.symbol || '').trim().toUpperCase();
    if (!symbol) return {};
    if (archived.has(symbol)) return {market: symbol};
    const exact = spot.get(symbol) || (/^[A-Z]{6}=X$/.test(symbol) ? symbol.slice(0, -2) : '');
    if (archived.has(exact)) return {market: exact};
    const proxy = proxies.get(symbol);
    if (archived.has(proxy)) return {market: proxy, note: `This view opens with ${archived.get(proxy)} as a proxy for ${symbol}, not ${symbol}'s own price history.`};
    return {note: `No archived prices for ${symbol}. The history below is for the market selected in Market Memory.`};
  }
  function render(host) {
    PG.setHead?.('MEMORY', 'Market Memory', 'How markets reacted to past events · daily prices since 2016');
    host.append(T.el('p', 'pg-note', 'How markets moved after Federal Reserve decisions, US jobless claims and major releases, compared with ordinary days. Daily prices; sources linked on every event.'));
    const {market, note} = focusMarket();
    if (note) host.append(T.el('p', 'pg-note', note));
    const box = T.el('div'); host.append(box);
    window.FynxMarketMemoryUI.mount(box, market ? {variant: 'terminal', market} : {variant: 'terminal'});
  }
  for (const n of ['memory', 'mm']) PG.add(n, 'Market Memory', render);
  T.PAGE_NAMES.push('MEMORY', 'MM');
  T.Trader?.addNav?.('memory', 'Memory', 'Market Memory: how markets reacted to past events');
});
