'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/terminal/heatmaps.js'), 'utf8');

function fixture(t, moves) {
  const dom = new JSDOM('<main></main>');
  t.after(() => dom.window.close());
  const host = dom.window.document.querySelector('main');
  const el = (tag,c='',label='') => {
    const node = dom.window.document.createElement(tag);
    node.className = c; node.textContent = label; return node;
  };
  const svg = (tag,attrs={}) => {
    const node = dom.window.document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (tag === 'text') node.getComputedTextLength = () => node.textContent.length * 6;
    for (const [key,value] of Object.entries(attrs)) node.setAttribute(key,value);
    return node;
  };
  const values = new Map(), fieldNames = ['symbol','name','price','changePct','volume','marketCap','themes'];
  const symbol = i => 'FIX' + i;
  const quotes = Object.fromEntries(moves.map((move,i) => [symbol(i), {changePercent:move,vol20:1}]));
  const T = {S:{}, el, svg, btn: (label,c,click) => {
    const b = el('button',c,label); b.addEventListener('click',click); return b;
  }, panel: () => host, setText: (id,text) => values.set(id,text),
  store: new Map(), PANELS:{}, PANEL_DESC:{}, LINK_LABEL:{}, RENDER:{}, EXTRA_GROUPS:[], PAGE_NAMES:[],
  finite:Number.isFinite, quoteFor:id => quotes[id], universe:([group]) => group === 'Equity futures' ? Object.keys(quotes) : [],
  nameOf:id => id, shortOf:id => id, big:n => String(n), signed:(n,d,s) => n.toFixed(d)+s, ago:() => 'fixture',
  loadScanner:async() => ({stocks:{fields:fieldNames,rows:moves.map((move,i) => [symbol(i),'Fixture '+i,100,move,1000,1e10,['ai']])}}),
  report:(id,e) => {throw e;}};
  const routes = new Map(), PG = {add:(id,name,fn) => routes.set(id,fn),setHead(){},pageTabs:() => el('div')};
  const window = {};
  class ResizeObserver { constructor(callback) { this.callback=callback; } observe() { this.callback(); } }
  vm.runInNewContext(source,{window,innerWidth:1365,ResizeObserver,setInterval(){}});
  window.FynxTerminalPlugins[0](T,PG);
  return {host,T,values,full:arg => {host.replaceChildren(); return routes.get('heatmaps')(host,arg);}};
}

test('AIMAP counts positive, zero and negative moves separately and uses the neutral zero color', async t => {
  const {host,full} = fixture(t,[2,0,-1,NaN,null]);
  await full('AIMAP');
  const kpi = [...host.querySelectorAll('.hm-kpis div')].find(n => n.firstChild.textContent.startsWith('UP /'));
  assert.equal(kpi.firstChild.textContent,'UP / FLAT / DOWN');
  assert.equal(kpi.lastChild.textContent,'1 / 1 / 1');
  const circles = [...host.querySelectorAll('circle')];
  assert.equal(circles.length,3,'unknown changes do not become flat');
  const [up,flat,down] = circles.map(n => n.getAttribute('fill'));
  assert.equal(flat,'#4b5353');
  assert.notEqual(up,flat);
  assert.notEqual(down,flat);
});

test('FUTMAP summary keeps exact zero and missing quotes out of decliners in both display modes', async t => {
  const {host,T,values} = fixture(t,[1,0,-0,-2,undefined,null]);
  await T.RENDER.futmap();
  assert.equal(values.get('n-futmap'),'1 up · 2 flat · 1 down');
  assert.equal(host.querySelectorAll('.hm-ftile').length,4);
  const neutral = host.querySelectorAll('.hm-ftile')[2].style.background;
  assert.equal(neutral,'rgb(75, 83, 83)');
  host.querySelectorAll('.hm-tabs button')[1].click();
  assert.equal(values.get('n-futmap'),'1 up · 2 flat · 1 down');
  assert.equal(host.querySelectorAll('.hm-ftile')[2].style.background,neutral);
});

test('no move is not a decline, including an entirely flat map', async t => {
  const {host,T,values,full} = fixture(t,[0,-0]);
  await T.RENDER.futmap();
  assert.equal(values.get('n-futmap'),'0 up · 2 flat · 0 down');
  await full('AIMAP');
  assert.match(host.textContent,/UP \/ FLAT \/ DOWN0 \/ 2 \/ 0/);
});
