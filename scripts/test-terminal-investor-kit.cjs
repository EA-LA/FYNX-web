/* Investor kit plugin: every page and alias registers, the commands are known to the command bar, the help page lists
 * them, and the PRC figure rebases price and SPY to 100 with revenue bars on the lower axis. */
const fs = require('fs'), path = require('path');
global.window = {FynxTerminalPlugins: []}; global.document = {head: {append() {}}}; global.location = {hostname: 'www.fynxfinanceworld.com'};
const stubEl = (tag, cls, text) => ({
  tag, text, isConnected: true, children: [], handlers: {}, style: {setProperty() {}},
  append(...kids) { this.children.push(...kids); }, setAttribute() {},
  addEventListener(type, handler) { this.handlers[type] = handler; }
});
const T = {el: stubEl, btn: (text, cls) => ({...stubEl('button', cls, text), type: 'button'}), svg: stubEl, $: () => null, panel: stubEl, setText() {}, store: {get: () => null, set() {}}, empty() {}, finite: v => typeof v === 'number' && Number.isFinite(v), report() {},
  PANELS: {}, PANEL_DESC: {}, LINK_LABEL: {}, RENDER: {}, EXTRA_GROUPS: [['AI lab', []]], PAGE_NAMES: [], TABBED: new Set(), DESK_ORDER: ['all'], DESK_DEFS: {all: {}}, premium() {}, S: {}};
const pages = {}; const PG = {add: (n, l, r) => { pages[n] = r; }, setHead() {}, rerender() {}};
const dir = path.join(__dirname, '..', 'assets/js/terminal');
window.FynxInvestorKit = require(path.join(dir, 'investor-kit-core.js'));
for (const f of ['quantlab.js', 'quantlab-research.js', 'investor-kit.js']) eval(fs.readFileSync(path.join(dir, f), 'utf8'));
for (const f of window.FynxTerminalPlugins) f(T, PG);
let fail = 0; const ok = (c, m) => { if (!c || process.env.VERBOSE) console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };

const names = ['econ', 'fred', 'risks', 'riskfactors', 'rivals', 'peers', 'industry', 'prc', 'pricerev', 'brief', 'mybrief', 'import', 'wealthfolio', 'realreturn'];
ok(names.every(n => typeof pages[n] === 'function'), 'all six pages and their aliases register');
ok(names.every(n => T.PAGE_NAMES.includes(n.toUpperCase())), 'command bar knows ECON, RISKS, RIVALS, PRC, BRIEF, IMPORT and aliases');
const html = fs.readFileSync(path.join(__dirname, '..', 'terminal.html'), 'utf8');
const iCore = html.indexOf('investor-kit-core.js'), iKit = html.indexOf('investor-kit.js'), iApp = html.indexOf('terminal/app.js'), iQR = html.indexOf('quantlab-research.js');
ok(iCore > 0 && iQR < iCore && iCore < iKit && iKit < iApp, 'terminal.html loads quantlab-research → core → plugin → app');
ok(/Investor kit/.test(fs.readFileSync(path.join(dir, 'pages.js'), 'utf8')), 'HELP lists the investor kit');

// The directory search covers loaded peers without changing order or membership.
const searchPeers = [{symbol:'BRK.B', name:'Berkshire Hathaway'}, {symbol:'CAFE', name:'Café Partners'},
  {symbol:'ABC', name:'Example Holdings'}, {symbol:'XYZ', name:'EXAMPLE Industries'}, {symbol:'NOPE', name:null}];
const searchCases = [
  ['brk-b', ['BRK.B']], ['  CAFE partners ', ['CAFE']], ['abc holdings', ['ABC']],
  ['holdings abc', ['ABC']], ['example', ['ABC', 'XYZ']], ['NOPE', ['NOPE']],
  ['not loaded', []], ['  ', []], ['...', []], ['保険', []]
];
for (const [query, expected] of searchCases) {
  const found = T.InvestorKit.peerSearch?.(Object.freeze(searchPeers), query)?.map(c => c.symbol);
  ok(JSON.stringify(found) === JSON.stringify(expected), 'RIVALS local peer search: ' + JSON.stringify(query));
}

// The reference uses only positive numeric observations from the shown rivals.
const {rivalBenchmark} = T.InvestorKit;
const peers = [{cap: 12, revenue: 80}, {cap: 4, revenue: null}, {cap: 0, revenue: 20},
  {cap: '1', revenue: -5}, {cap: 8, revenue: 50}, {cap: 20, revenue: 0}];
if (typeof rivalBenchmark === 'function') {
  const bench = rivalBenchmark({cap: 20, revenue: 25}, peers);
  ok(JSON.stringify(bench) === JSON.stringify([
    {label: 'Market cap', value: 20, median: 10, ratio: 2, used: 4, total: 6},
    {label: 'Reported annual revenue', value: 25, median: 50, ratio: 0.5, used: 3, total: 6}
  ]), 'RIVALS compares the company with separate even and odd peer medians');
  const sparse = rivalBenchmark({cap: 0, revenue: '25'}, peers.slice(0, 2));
  ok(sparse[0].value === null && sparse[0].median === 8 && sparse[0].ratio === null &&
    sparse[1].value === null && sparse[1].used === 1 && sparse[1].median === null &&
    sparse[1].ratio === null, 'missing subject and insufficient peers are not treated as zero');
  const empty = rivalBenchmark(null, []);
  ok(empty.every(row => row.total === 0 && row.used === 0 && row.median === null &&
    row.ratio === null), 'an empty closest-rival list has no benchmark');
} else {
  ok(false, 'RIVALS exposes the closest-peer benchmark calculation');
}

const c = {dates: ['2025-01-02', '2025-06-02', '2026-01-02'], series: {NVDA: [100, 150, 300], SPY: [500, 550, 600]}};
const f = T.InvestorKit.prcFigure('NVDA', c, {revenue: [{end: '2024-12-31', value: 1e9}, {end: '2025-03-31', value: 2e9}, {end: '2025-12-31', value: 3e9, derived: true}]});
ok(f.data[0].y.join() === '100,150,300' && f.data[1].y.join() === '100,110,120', 'price and SPY rebased to 100');
ok(f.data[2].yaxis === 'y2' && f.data[2].x.join() === '2025-03-31,2025-12-31' && f.data[2].y.join() === '2,3', 'revenue bars in $B on the lower axis, only inside the chart window');
ok(f.layout.xaxis.rangeslider.visible && f.layout.yaxis2.domain[1] < f.layout.yaxis.domain[0], 'zoom slider on; revenue panel sits under the price panel');

const rejects = (input, message) => { try { T.InvestorKit.prcFigure('NVDA', input, null); return false; } catch (e) { return message.test(e.message); } };
ok(rejects({dates: c.dates, series: {NVDA: [100, 150, 300]}}, /benchmark history is unavailable/), 'missing benchmark produces readable error');
ok(rejects({dates: c.dates, series: {SPY: [500, 550, 600]}}, /No price history/), 'missing stock produces readable error');
ok(rejects({dates: c.dates, series: {NVDA: [100, null, null], SPY: [null, 550, 600]}}, /No usable overlapping/), 'non-overlapping histories do not generate an invalid chart');
ok(rejects({dates: c.dates, series: {NVDA: [0, 150, 300], SPY: [500, 550, 600]}}, /No usable overlapping/), 'zero base cannot generate infinite chart values');
ok(rejects({dates: c.dates, series: {NVDA: [100, 150], SPY: [500, 550, 600]}}, /history is incomplete/), 'misaligned date and price arrays rejected');

// The shared Terminal button helper makes type=button. A brief form needs a
// real submit button so pointer activation and Enter use its submit handler.
const briefHost = stubEl('main');
pages.brief(briefHost);
const find = (node, tag) => node.tag === tag ? node : node.children?.map(child => find(child, tag)).find(Boolean);
const briefForm = find(briefHost, 'form');
const briefButton = find(briefForm, 'button');
ok(briefButton.text === 'Brief me' && briefButton.type === 'submit' &&
  typeof briefForm.handlers.submit === 'function', 'BRIEF button submits its holdings form');

async function checkBrief() {
  const fixture = {title:'SPY reports preliminary results',url:'https://fixture.example/spy',publishedAt:new Date().toISOString()};
  T.ago = () => 'now';
  const texts = node => [node.text,node.textContent,...node.children.flatMap(texts)].filter(Boolean).join(' ');
  const run = async (symbols, responses) => {
    const host = stubEl('main');
    const requests = [];
    T.fnMarket = async ({q}) => {
      requests.push(q);
      if (responses[q] instanceof Error) throw responses[q];
      return responses[q];
    };
    await pages.brief(host, symbols);
    ok(requests.join() === symbols.split(' ').join(), 'only the submitted symbols are fetched once by BRIEF');
    return texts(host);
  };
  const allFail = await run('AMD MSFT', {AMD:new Error('503'),MSFT:{quotes:[]}});
  ok(/Headlines unavailable for AMD, MSFT/.test(allFail) && !/No fresh news/.test(allFail), 'all failures do not masquerade as an empty brief');
  const partial = await run('SPY AMD MSFT', {SPY:{news:[fixture],quotes:[{symbol:'SPY',name:'SPY'}]},AMD:new Error('503'),MSFT:{news:[]}});
  ok(/2 of 3 holdings checked/.test(partial) && /unavailable for AMD/.test(partial) && partial.includes(fixture.title), 'partial coverage labels missing holdings but retains available headlines');
  const partialEmpty = await run('SPY AMD', {SPY:{news:[]},AMD:new Error('503')});
  ok(/No fresh news for the holdings that were checked/.test(partialEmpty), 'partial empty brief does not imply all holdings were checked');
  const empty = await run('SPY', {SPY:{news:[]}});
  ok(/No fresh news on these holdings/.test(empty) && !/unavailable/.test(empty), 'successful empty brief is still shown as empty');
}

checkBrief().then(() => {
  if (fail) { console.error(fail + ' investor-kit check(s) failed'); process.exitCode = 1; }
  else console.log('investor kit plugin: all checks passed');
}).catch(error => { console.error(error); process.exitCode = 1; });
