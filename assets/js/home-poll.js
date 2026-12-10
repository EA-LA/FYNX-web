// Daily community vote across markets.
// The box always shows three headline markets (S&P 500, Bitcoin, Gold); anyone can search any other market in
// the catalog below and vote on it too. One vote per signed-in account per market per New York day, changeable
// until the day ends. Counts come from Firestore aggregate queries; only the market on screen is read.
// The S&P 500 keeps its original path (communityVotes/{day}/votes) because its result feeds the FYNX Mood Index.
import {auth, app} from '../../auth/firebase.js?v=20261206-clean-urls-1';
import {onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js';
import {getFirestore, collection, doc, getDoc, setDoc, serverTimestamp, query, where, getCountFromServer} from 'https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js';

const host = document.getElementById('heVote');
const db = getFirestore(app);
const nyDay = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit'}).format(new Date());

// id, short label, full name, class, search aliases. Ids match the Firestore rule pattern ^[a-z0-9-]{2,24}$.
const MARKETS = [
  ['spx', 'S&P 500', 'the S&P 500', 'Index', 'spx spy us500 sp500 s&p'],
  ['btc', 'BTC', 'Bitcoin', 'Crypto', 'btcusd btc/usd bitcoin'],
  ['xau', 'XAU/USD', 'Gold', 'Metal', 'xauusd gold'],
  ['ndx', 'Nasdaq 100', 'the Nasdaq 100', 'Index', 'ndx qqq nas100 us100 nasdaq'],
  ['dji', 'Dow Jones', 'the Dow Jones', 'Index', 'dji dia us30 dow'],
  ['rut', 'Russell 2000', 'the Russell 2000', 'Index', 'rut iwm small caps'],
  ['dax', 'DAX 40', 'the DAX 40', 'Index', 'dax ger40 germany'],
  ['ftse', 'FTSE 100', 'the FTSE 100', 'Index', 'ftse uk100 uk'],
  ['nikkei', 'Nikkei 225', 'the Nikkei 225', 'Index', 'nikkei jp225 japan'],
  ['hsi', 'Hang Seng', 'the Hang Seng', 'Index', 'hsi hk50 hong kong'],
  ['stoxx50', 'Euro Stoxx 50', 'the Euro Stoxx 50', 'Index', 'sx5e eu50 eurostoxx'],
  ['vix', 'VIX', 'the VIX', 'Volatility', 'vix volatility fear'],
  ['eth', 'ETH', 'Ethereum', 'Crypto', 'ethusd eth/usd ethereum'],
  ['sol', 'SOL', 'Solana', 'Crypto', 'solusd solana'],
  ['xrp', 'XRP', 'XRP', 'Crypto', 'xrpusd ripple'],
  ['bnb', 'BNB', 'BNB', 'Crypto', 'bnbusd binance'],
  ['doge', 'DOGE', 'Dogecoin', 'Crypto', 'dogeusd dogecoin'],
  ['ada', 'ADA', 'Cardano', 'Crypto', 'adausd cardano'],
  ['eurusd', 'EUR/USD', 'EUR/USD', 'Forex', 'eurusd euro dollar fiber'],
  ['gbpusd', 'GBP/USD', 'GBP/USD', 'Forex', 'gbpusd pound cable sterling'],
  ['usdjpy', 'USD/JPY', 'USD/JPY', 'Forex', 'usdjpy yen'],
  ['usdchf', 'USD/CHF', 'USD/CHF', 'Forex', 'usdchf franc swissy'],
  ['audusd', 'AUD/USD', 'AUD/USD', 'Forex', 'audusd aussie'],
  ['usdcad', 'USD/CAD', 'USD/CAD', 'Forex', 'usdcad loonie'],
  ['nzdusd', 'NZD/USD', 'NZD/USD', 'Forex', 'nzdusd kiwi'],
  ['eurgbp', 'EUR/GBP', 'EUR/GBP', 'Forex', 'eurgbp'],
  ['eurjpy', 'EUR/JPY', 'EUR/JPY', 'Forex', 'eurjpy'],
  ['gbpjpy', 'GBP/JPY', 'GBP/JPY', 'Forex', 'gbpjpy'],
  ['dxy', 'DXY', 'the US Dollar Index', 'Forex', 'dxy dollar index usd'],
  ['xag', 'XAG/USD', 'Silver', 'Metal', 'xagusd silver'],
  ['xpt', 'XPT/USD', 'Platinum', 'Metal', 'xptusd platinum'],
  ['copper', 'Copper', 'Copper', 'Metal', 'hg copper'],
  ['wti', 'WTI Crude', 'WTI crude oil', 'Energy', 'wti usoil cl crude oil'],
  ['brent', 'Brent', 'Brent crude', 'Energy', 'brent ukoil crude oil'],
  ['natgas', 'Natural Gas', 'natural gas', 'Energy', 'ng natgas gas'],
  ['us10y', 'US 10Y yield', 'the US 10-year yield', 'Bonds', 'us10y tnx treasury 10 year bond yield'],
  ['us2y', 'US 2Y yield', 'the US 2-year yield', 'Bonds', 'us2y treasury 2 year bond yield'],
  ['tlt', 'TLT', 'TLT (long Treasuries)', 'Bonds', 'tlt treasury bonds etf'],
  ['aapl', 'AAPL', 'Apple', 'Stock', 'aapl apple'],
  ['msft', 'MSFT', 'Microsoft', 'Stock', 'msft microsoft'],
  ['nvda', 'NVDA', 'NVIDIA', 'Stock', 'nvda nvidia'],
  ['tsla', 'TSLA', 'Tesla', 'Stock', 'tsla tesla'],
  ['amzn', 'AMZN', 'Amazon', 'Stock', 'amzn amazon'],
  ['googl', 'GOOGL', 'Alphabet', 'Stock', 'googl goog google alphabet'],
  ['meta', 'META', 'Meta', 'Stock', 'meta facebook'],
  ['amd', 'AMD', 'AMD', 'Stock', 'amd'],
  ['nflx', 'NFLX', 'Netflix', 'Stock', 'nflx netflix'],
  ['jpm', 'JPM', 'JPMorgan Chase', 'Stock', 'jpm jpmorgan'],
  ['coin', 'COIN', 'Coinbase', 'Stock', 'coin coinbase'],
  ['mstr', 'MSTR', 'MicroStrategy', 'Stock', 'mstr microstrategy strategy']
].map(([id, label, name, kind, aliases]) => ({id, label, name, kind, aliases}));
const FEATURED = ['spx', 'btc', 'xau'];
const byId = id => MARKETS.find(m => m.id === id) || null;
const store = (() => { try { return globalThis.localStorage || null; } catch { return null; } })();
const PICK_KEY = 'fynx.homeVote.extra.v1';
let extra = (() => { try { const id = store && store.getItem(PICK_KEY); return byId(id) && !FEATURED.includes(id) ? id : null; } catch { return null; } })();

let user = null, active = 'spx', epoch = 0, searchOpen = false, searchText = '';
const markets = {};
const entry = id => markets[id] || (markets[id] = {mine: null, counts: null, state: 'loading', message: '', loadedDay: null});
// Keep the original single-market names for the S&P 500 so the Mood Index contract is unchanged.
const votesRef = (id, day) => id === 'spx' ? collection(db, 'communityVotes', day, 'votes') : collection(db, 'communityVotes', day, 'markets', id, 'votes');

const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined && text !== null) n.textContent = String(text); return n; };
function countsIncludeMine(m) {
  // Own document and aggregate queries are independent snapshots. Never imply a
  // split when the totals do not yet include the signed-in user's vote.
  return m.counts && (!m.mine || ((m.mine === 'bull' || m.mine === 'bear') && m.counts[m.mine] > 0));
}
function share() {
  const m = entry('spx');
  const detail = countsIncludeMine(m) ? {available: true, bull: m.counts.bull, bear: m.counts.bear, total: m.counts.bull + m.counts.bear, mine: m.mine} : {available: false};
  try { document.dispatchEvent(new CustomEvent('fynx:community-poll', {detail})); } catch {}
}
function resetAll() { for (const id of Object.keys(markets)) Object.assign(markets[id], {mine: null, counts: null, message: '', loadedDay: null, state: 'loading'}); }

async function load(id = active) {
  const m = entry(id), request = ++epoch, day = nyDay();
  if (!user) { resetAll(); m.state = 'guest'; draw(); share(); return; }
  // A different New York day or account must never inherit the old selection.
  if (m.loadedDay !== day) {
    m.loadedDay = day; m.counts = null; m.mine = null; m.message = ''; if (id === 'spx') share();
  }
  m.state = 'loading'; draw();
  try {
    const votes = votesRef(id, day);
    const [own, bull, bear] = await Promise.all([
      getDoc(doc(votes, user.uid)),
      getCountFromServer(query(votes, where('side', '==', 'bull'))),
      getCountFromServer(query(votes, where('side', '==', 'bear')))
    ]);
    if (request !== epoch) return;
    if (day !== nyDay()) return load(id);
    m.mine = own.exists() ? own.data().side : null;
    m.counts = {bull: bull.data().count, bear: bear.data().count};
    m.state = 'ready'; m.message = '';
  } catch (error) {
    if (request !== epoch) return;
    if (day !== nyDay()) return load(id);
    m.counts = null; m.mine = null;
    m.state = error?.code === 'permission-denied' ? 'closed' : 'error';
  }
  draw(); if (id === 'spx') share();
}

async function vote(side) {
  const id = active, m = entry(id);
  if (!user || m.state !== 'ready') return;
  const day = nyDay(), previous = m.mine;
  // The visible buttons may have been rendered before midnight ET.
  if (day !== m.loadedDay) return load(id);
  const request = ++epoch;
  m.state = 'saving'; draw();
  try {
    await setDoc(doc(votesRef(id, day), user.uid), {side, at: serverTimestamp()});
    if (request !== epoch) return;
    if (day !== nyDay()) return load(id);
    m.message = previous && previous !== side ? 'Vote changed.' : 'Vote counted.';
    await load(id);
  } catch {
    if (request !== epoch) return;
    if (day !== nyDay()) return load(id);
    m.state = 'ready'; m.message = 'Your vote could not be saved. Try again.'; draw();
  }
}

function select(id) {
  if (!byId(id)) return;
  if (!FEATURED.includes(id)) { extra = id; try { store && store.setItem(PICK_KEY, id); } catch {} }
  searchOpen = false; searchText = '';
  if (active === id) { draw(); return; }
  active = id;
  const m = entry(id);
  if (user && m.loadedDay === nyDay() && (m.state === 'ready' || m.state === 'closed')) draw(); else load(id);
}

function matches(text) {
  const q = String(text || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!q) return MARKETS.filter(m => !FEATURED.includes(m.id)).slice(0, 8);
  const flat = q.replace(/[\s/]/g, '');
  return MARKETS.map(m => {
    const hay = (m.label + ' ' + m.name + ' ' + m.aliases + ' ' + m.kind).toLowerCase();
    const label = m.label.toLowerCase().replace(/[\s/]/g, '');
    const score = label === flat ? 0 : label.startsWith(flat) ? 1 : m.aliases.split(' ').some(a => a.startsWith(flat)) ? 2 : hay.includes(q) ? 3 : 9;
    return {m, score};
  }).filter(r => r.score < 9).sort((a, b) => a.score - b.score).slice(0, 8).map(r => r.m);
}

function drawSearch() {
  const box = el('div', 'he-vote-search');
  const input = el('input', 'he-vote-input');
  input.type = 'search'; input.placeholder = 'Search a market: EUR/USD, ETH, oil, NVDA…'; input.value = searchText;
  input.setAttribute('aria-label', 'Search a market to vote on'); input.setAttribute('autocomplete', 'off');
  const list = el('div', 'he-vote-results'); list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Markets');
  const fill = () => {
    list.replaceChildren();
    const found = matches(searchText);
    if (!found.length) { list.append(el('p', 'he-muted', 'No market matches. Try a ticker like EURUSD, ETH or NVDA.')); return; }
    for (const m of found) {
      const b = el('button', 'he-vote-result'); b.type = 'button'; b.setAttribute('role', 'option');
      b.append(el('b', '', m.label), el('span', '', m.kind));
      b.addEventListener('click', () => select(m.id));
      list.append(b);
    }
  };
  input.addEventListener('input', () => { searchText = input.value; fill(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); const first = matches(searchText)[0]; if (first) select(first.id); }
    if (e.key === 'Escape') { searchOpen = false; searchText = ''; draw(); }
  });
  fill(); box.append(input, list);
  setTimeout(() => { try { input.focus(); } catch {} }, 0);
  return box;
}

function draw() {
  if (!host) return;
  host.replaceChildren();
  const market = byId(active), m = entry(active);
  // Market switcher: three headline markets, the last market this browser searched, and search.
  const tabs = el('div', 'he-vote-tabs'); tabs.setAttribute('role', 'tablist'); tabs.setAttribute('aria-label', 'Vote market');
  for (const id of [...FEATURED, ...(extra ? [extra] : [])]) {
    const t = el('button', 'he-vote-tab' + (id === active ? ' is-active' : ''), byId(id).label);
    t.type = 'button'; t.setAttribute('role', 'tab'); t.setAttribute('aria-selected', String(id === active));
    t.addEventListener('click', () => select(id)); tabs.append(t);
  }
  const more = el('button', 'he-vote-tab he-vote-more' + (searchOpen ? ' is-active' : ''), searchOpen ? 'Close' : extra ? '＋' : '＋ Market');
  more.type = 'button'; more.setAttribute('aria-expanded', String(searchOpen)); more.setAttribute('aria-label', searchOpen ? 'Close market search' : 'Vote on another market');
  more.addEventListener('click', () => { searchOpen = !searchOpen; searchText = ''; draw(); });
  tabs.append(more); host.append(tabs);
  if (searchOpen) { host.append(drawSearch()); return; }

  host.append(el('p', 'he-vote-q', `Where will ${market.name} close today?`));
  if (!user) {
    const p = el('p', 'he-muted'), a = el('a', 'he-inline', 'Sign in');
    a.href = '/auth/login?returnTo=%2Fhome.html';
    p.append(a, document.createTextNode(' to vote and see how FYNX traders lean today. One vote per account per market per day.'));
    host.append(p); return;
  }
  if (m.state === 'closed') { host.append(el('p', 'he-muted', 'Voting on this market is being switched on. Check back shortly.')); return; }
  if (m.state === 'error') {
    const p = el('p', 'he-muted', 'The vote could not load. '), b = el('button', 'he-text-btn', 'Retry');
    b.type = 'button'; b.addEventListener('click', () => load(active)); p.append(b); host.append(p); return;
  }
  const buttons = el('div', 'he-vote-buttons');
  for (const [side, label] of [['bull', 'Higher ▲'], ['bear', 'Lower ▼']]) {
    const b = el('button', 'he-vote-btn he-vote-' + side + (m.mine === side ? ' is-mine' : ''), label);
    b.type = 'button'; b.disabled = m.state !== 'ready'; b.setAttribute('aria-pressed', String(m.mine === side));
    b.addEventListener('click', () => vote(side));
    buttons.append(b);
  }
  host.append(buttons);
  if (m.state === 'loading' && !m.counts) { host.append(el('p', 'he-muted', 'Loading today\'s vote…')); return; }
  if (m.counts) {
    const total = m.counts.bull + m.counts.bear;
    if (!m.mine) host.append(el('p', 'he-muted', total ? `${total} vote${total === 1 ? '' : 's'} so far. Vote to see the split.` : 'Be the first to vote today.'));
    else if (!countsIncludeMine(m)) {
      host.append(el('p', 'he-note', 'Your vote is recorded. Community totals are temporarily unavailable; check back shortly.'));
    } else {
      const bullPct = Math.round(m.counts.bull / total * 100);
      const bar = el('div', 'he-split'); bar.setAttribute('role', 'img'); bar.setAttribute('aria-label', `${bullPct}% higher, ${100 - bullPct}% lower`);
      const b1 = el('span', 'bull'); b1.style.width = bullPct + '%'; const b2 = el('span', 'bear'); b2.style.width = (100 - bullPct) + '%';
      bar.append(b1, b2);
      const legend = el('p', 'he-split-legend'); legend.append(el('b', 'terminal-up', `Higher ${bullPct}%`), el('b', 'terminal-down', `Lower ${100 - bullPct}%`));
      host.append(bar, legend, el('p', 'he-note', `${total} vote${total === 1 ? '' : 's'} today (New York day). You can change your vote until midnight ET.`));
    }
  }
  if (m.message) { const n = el('p', 'he-note'); n.setAttribute('role', 'status'); n.textContent = m.message; host.append(n); }
}

draw();
onAuthStateChanged(auth, u => {
  const next = u && !u.isAnonymous ? u : null;
  if (user?.uid !== next?.uid) resetAll();
  else if (entry(active).state === 'saving') return;
  user = next;
  load(active);
});
// Never let a polling read supersede an in-flight write for the same session. Only the market on screen is read.
setInterval(() => { if (!document.hidden && user && entry(active).state !== 'saving' && !searchOpen) load(active); }, 120000);
