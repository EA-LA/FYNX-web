// Sector relative strength worksheet (site-qa run 142): the lesson's worked example,
// two-window leadership, losses that still beat the benchmark, validation, an
// independent random check, saved state and the lesson page wiring.
const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const S = require('../assets/js/sector-rotation.js');

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} vs ${b}`);
const raw = (v) => { const o = {}; S.FIELDS.forEach((k, i) => { o[k] = v[i] == null ? '' : v[i]; }); return o; };
const run = (v) => { const x = S.readInputs(raw(v)); assert.equal(x.error, undefined, x.error); return { x, r: S.analyse(x) }; };

test('lesson worked example: sector −2% vs benchmark −5% is +3 pp but an absolute loss', () => {
  const { x, r } = run(S.PRESETS.lesson.v);
  assert.equal(x.two, false);
  const a = r.rows[0];
  assert.equal(a.name, 'Sector A');
  near(a.rel1, 3);
  near(a.ratio1, (0.98 / 0.95 - 1) * 100); // +3.157...%
  assert.equal(a.rank1, 1);
  assert.equal(a.lossButBeat1, true);
  near(r.rows[1].rel1, -2);
  assert.equal(r.rows[1].lossButBeat1, false); // lost and lagged
  assert.equal(r.leadership, undefined);
  const note = S.explain(x, r).join(' ');
  assert.match(note, /Sector A led at \+3\.0 pp; 1 of 2 sectors beat the benchmark/);
  assert.match(note, /Outperformed but still lost money: Sector A in window 1 \(−2\.0%, \+3\.0 pp\)/);
  assert.match(note, /Add window 2 returns/);
});

test('leadership flips between windows', () => {
  const { x, r } = run(S.PRESETS.flip.v);
  // Window 1 vs +4: A +5, B −2, C −5. Window 2 vs +1: A −4, B +3, C +1.5.
  assert.deepEqual(r.rows.map((q) => q.rel1), [5, -2, -5]);
  assert.deepEqual(r.rows.map((q) => q.rel2), [-4, 3, 1.5]);
  assert.deepEqual(r.rows.map((q) => q.rank1), [1, 2, 3]);
  assert.deepEqual(r.rows.map((q) => q.rank2), [3, 1, 2]);
  assert.equal(r.leadership, 'changed');
  // Pairs: A-B flipped, A-C flipped, B-C kept order.
  assert.equal(r.pairs, 3);
  assert.equal(r.flipped, 2);
  const note = S.explain(x, r).join(' ');
  assert.match(note, /Leadership changed: Sector A 1st → 3rd of 3\. 2 of 3 sector pairs swapped order/);
  assert.match(note, /Window 2 \(benchmark \+1\.0%\): Sector B led at \+3\.0 pp; 2 of 3/);
  assert.doesNotMatch(note, /still lost money/);
});

test('everything falls: several leaders that still lost money', () => {
  const { x, r } = run(S.PRESETS.falling.v);
  // vs −8: A +4, B −2, C +2. vs −3: A −3, B +2, C +1.
  assert.deepEqual(r.rows.map((q) => q.rel1), [4, -2, 2]);
  assert.deepEqual(r.rows.map((q) => q.rel2), [-3, 2, 1]);
  assert.equal(r.leadership, 'changed');
  assert.equal(r.flipped, 3);
  const note = S.explain(x, r).join(' ');
  assert.match(note, /Sector A in window 1 \(−4\.0%, \+4\.0 pp\), Sector C in window 1 \(−6\.0%, \+2\.0 pp\), Sector B in window 2 \(−1\.0%, \+2\.0 pp\) and Sector C in window 2/);
});

test('leadership held and ties share a rank', () => {
  const { x, r } = run(['1', '2', 'Tech', '5', '6', 'Energy', '5.02', '3', 'Utilities', '0', '1']);
  assert.deepEqual(r.rows.map((q) => q.rank1), [1, 1, 3]); // 4 vs 4.02 is a tie
  assert.equal(r.leadership, 'held');
  assert.equal(r.pairs, 2); // the tied pair is skipped
  assert.equal(r.flipped, 0);
  assert.match(S.explain(x, r).join(' '), /Leadership held: Tech led in both windows/);
  assert.deepEqual(S.rank([3, 3.01, 1, 3]), [1, 1, 4, 1]);
});

test('ratio note appears only when the two measures differ by 0.5 points or more', () => {
  let { x, r } = run(['1', '', 'A', '2', '', 'B', '0']);
  assert.doesNotMatch(S.explain(x, r).join(' '), /ratio and the simple difference disagree/);
  ({ x, r } = run(['20', '', 'A', '50', '', 'B', '10']));
  near(r.rows[0].ratio1, 25); // 1.5 / 1.2 − 1
  assert.match(S.explain(x, r).join(' '), /disagree by up to 5\.0 points/);
});

test('one sector over two windows', () => {
  const { x, r } = run(['-5', '2', 'Solo', '-2', '1']);
  assert.equal(r.n, 1);
  assert.equal(r.leadership, undefined);
  const note = S.explain(x, r).join(' ');
  assert.match(note, /Solo returned −2\.0% against the benchmark's −5\.0%: \+3\.0 pp as a simple difference, or \+3\.16% as a ratio/);
  assert.match(note, /Window 2 \(benchmark \+2\.0%\): Solo lagged it at −1\.0 pp/);
});

test('input checks', () => {
  const err = (v) => S.readInputs(raw(v)).error;
  assert.match(err(['', '', 'A', '1']), /benchmark return for window 1/);
  assert.match(err(['1', '', '', '', '']), /at least one sector/);
  assert.match(err(['1', '', 'A', '3', '2']), /benchmark return for window 2, or clear every window 2/);
  assert.match(err(['1', '2', 'A', '3', '']), /A's window 2 return, or clear the benchmark's window 2/);
  assert.match(err(['1', '', 'A', '', '']), /at least one sector/); // a name alone is an empty row
  assert.match(err(['1', '', 'A', '-100']), /above −100/);
  assert.match(err(['1', '', 'A', 'abc']), /A's window 1 return/);
  assert.match(err(['1', '', 'A', '2', '', 'a', '3']), /Two rows are both called a/);
  assert.match(err(['1', '2', '', '', '3']), /Sector 1's window 1 return/);
  const ok = S.readInputs(raw(['−1.5%', '', ' ', '+2 %']));
  assert.deepEqual(ok.bench, [-1.5, null]);
  assert.equal(ok.sectors[0].name, 'Sector 1');
  assert.equal(ok.sectors[0].r1, 2);
});

test('independent random check of differences, ratios, ranks and leadership', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  for (let t = 0; t < 300; t += 1) {
    const n = 1 + Math.floor(rnd() * 4);
    const b1 = Math.round((rnd() * 40 - 20) * 10) / 10, b2 = Math.round((rnd() * 40 - 20) * 10) / 10;
    const v = [String(b1), String(b2)];
    const s = [];
    for (let i = 0; i < n; i += 1) {
      const r1 = Math.round((rnd() * 60 - 30) * 10) / 10, r2 = Math.round((rnd() * 60 - 30) * 10) / 10;
      s.push([r1, r2]);
      v.push('S' + i, String(r1), String(r2));
    }
    const { r } = run(v);
    s.forEach(([r1, r2], i) => {
      const row = r.rows[i];
      near(row.rel1, r1 - b1); near(row.rel2, r2 - b2);
      near(row.ratio1, ((100 + r1) / (100 + b1) - 1) * 100);
      near(row.ratio2, ((100 + r2) / (100 + b2) - 1) * 100);
      // rank = 1 + number of sectors clearly better (gap >= 0.05 pp) — differs from the
      // implementation's tie chaining only when ties chain, which 0.1 pp steps never produce.
      const better = (w) => s.filter((q) => (q[w] - [b1, b2][w]) - (s[i][w] - [b1, b2][w]) >= 0.05).length + 1;
      assert.equal(row.rank1, better(0));
      assert.equal(row.rank2, better(1));
      assert.equal(row.lossButBeat1, r1 < 0 && r1 - b1 >= 0.05);
    });
    if (n > 1) {
      const best = (w) => Math.max(...s.map((q) => q[w]));
      const lead = (w) => s.map((q, i) => (q[w] === best(w) ? i : -1)).filter((i) => i >= 0);
      const held = lead(0).some((i) => lead(1).includes(i));
      assert.equal(r.leadership, held ? 'held' : 'changed');
    }
  }
});

test('saved state round trip and storage failures', () => {
  const mem = { d: {}, getItem(k) { return this.d[k] || null; }, setItem(k, v) { this.d[k] = v; } };
  const state = raw(S.PRESETS.flip.v);
  assert.equal(S.saveState(mem, state), true);
  assert.deepEqual(S.loadState(mem), state);
  assert.equal(S.saveState({ setItem() { throw new Error('quota'); } }, state), false);
  assert.equal(S.saveState(null, state), false);
  assert.equal(S.loadState({ getItem() { return '{bad'; } }), null);
  assert.equal(S.loadState({ getItem() { return JSON.stringify({ b1: '4' }); } }), null);
  assert.equal(S.loadState({ getItem() { throw new Error('blocked'); } }), null);
  for (const p of Object.values(S.PRESETS)) assert.equal(p.v.length, S.FIELDS.length);
});

test('lesson page carries the box, its assets and the generator config', () => {
  const html = readFileSync(join(__dirname, '../learn/lessons/stocks/sector-rotation-playbook.html'), 'utf8');
  const t = require('../content/lesson-tools.cjs')['/learn/lessons/stocks/sector-rotation-playbook.html'];
  assert.ok(t, 'config entry');
  assert.ok(html.includes(t.html), 'page has the generator html');
  assert.ok(html.includes(t.head), 'page has the generator head');
  assert.ok(html.includes('<a href="#srBox">Try the numbers</a>'));
  for (const k of S.FIELDS) assert.ok(html.includes(`id="sr${k.charAt(0).toUpperCase() + k.slice(1)}"`), k);
  for (const id of ['srStatus', 'srLead1', 'srLead2', 'srHeld', 'srBench', 'srRows', 'srNote', 'srSaveMsg', 'srClear']) assert.ok(html.includes(`id="${id}"`), id);
});

test('clear persists empty inputs and reports storage failure accurately', () => {
  const vm = require('node:vm');
  const source = readFileSync(join(__dirname, '../assets/js/sector-rotation.js'), 'utf8');
  const state = raw(S.PRESETS.flip.v);
  function fixture(blocked) {
    const nodes = new Map();
    const store = { value: JSON.stringify(state), getItem() { return this.value; }, setItem(k, v) { if (blocked) throw Error('blocked'); this.value = v; } };
    const node = () => ({ value: '', textContent: '', hidden: false, classList: { toggle() {} }, appendChild() {}, focus() {}, querySelectorAll() { return []; }, addEventListener(name, fn) { this[name] = fn; } });
    const doc = { readyState: 'complete', defaultView: { localStorage: store }, createElement: node, getElementById(id) { if (!nodes.has(id)) nodes.set(id, node()); return nodes.get(id); } };
    vm.runInNewContext(source, { document: doc });
    return { store, nodes, doc };
  }
  const good = fixture(false);
  assert.equal(good.nodes.get('srB1').value, '4');
  good.nodes.get('srClear').click();
  assert.ok(Object.values(JSON.parse(good.store.value)).every(v => v === ''));
  assert.match(good.nodes.get('srSaveMsg').textContent, /Saved inputs cleared/);
  const blocked = fixture(true);
  blocked.nodes.get('srClear').click();
  assert.match(blocked.nodes.get('srSaveMsg').textContent, /screen only/);
  assert.equal(JSON.parse(blocked.store.value).b1, '4');
  const invalid = fixture(false);
  invalid.nodes.get('srB1').value = '';
  invalid.nodes.get('srBox').input();
  assert.match(invalid.nodes.get('srSaveMsg').textContent, /not saved/);
});

test('malformed percentage inputs cannot silently change benchmark or sector returns', () => {
  for (const value of ['1 2', '1\t2', '1. 5', '- 2', '1%2', '1%%', '%2', '2% 3', '1,5']) {
    assert.ok(Number.isNaN(S.parseNumber(value)), value);
    for (const index of [0, 1, 3, 4]) {
      const v = ['1', '2', 'A', '3', '4'];
      v[index] = value;
      assert.ok(S.readInputs(raw(v)).error, value + ' in field ' + index);
    }
  }
  for (const [value, expected] of [[' 2 ', 2], ['+2 %', 2], ['−1.5%', -1.5], ['–.5 %', -0.5], ['0%', 0], [' 2 % ', 2]]) {
    assert.equal(S.parseNumber(value), expected, value);
  }
});
