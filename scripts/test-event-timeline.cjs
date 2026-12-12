// Event-Day Positioning timeline box (site-qa run 153). Expected values worked by hand.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const E = require('../assets/js/event-timeline.js');

const close = (a, b, tol = 1e-9) => assert.ok(Math.abs(a - b) <= tol, `${a} != ${b}`);
const run = (key) => { const p = E.PRESETS[key]; return E.analyse({ text: p.text, wait: p.wait, value: p.value }); };

test('lesson example: small rise on the decision reverses on the projections', () => {
  const r = run('lesson');
  assert.deepEqual(r.from, [0, 6, -16, -28, -21]);
  assert.deepEqual(r.steps, [null, 6, -22, -12, 7]);
  assert.equal(r.outcome, 'reversed'); close(r.kept, -350);
  assert.equal(r.largest, 4);
  assert.deepEqual(r.turns, [3, 5]); assert.deepEqual(r.crosses, [3]);
  // Follow: long at 5006, last 4979 -> -27; worst checkpoint 4972 -> -34 at row 4.
  assert.deepEqual([r.plans.first.dir, r.plans.first.points, r.plans.first.worst, r.plans.first.worstRow], [1, -27, -34, 4]);
  // Wait for row 4: -28 from before -> short at 4972, last 4979 -> -7.
  assert.deepEqual([r.plans.wait.dir, r.plans.wait.points, r.plans.wait.worst, r.plans.wait.worstRow], [-1, -7, -7, 5]);
  const text = E.explain(r);
  assert.match(text, /first reaction, row 2 \(Rate decision\), was \+6 points \(\+0\.12%\)/);
  assert.match(text, /reversed through the pre-event level/);
  assert.match(text, /largest move .* row 4 \(Press conference\): −28 points, not at the headline/);
  assert.match(text, /changed direction at row 3 \(Projections\), row 5 \(Close\) and crossed the pre-event level at row 3/);
  assert.match(text, /waiting until row 4 \(Press conference\) did better \(−7 points against −27 points\)/);
});

test('reverse preset with money per point; continue preset never goes against the first plan', () => {
  const r = run('reverse');
  assert.equal(r.outcome, 'reversed'); assert.equal(r.largest, 3);
  assert.deepEqual(r.turns, [4]); assert.deepEqual(r.crosses, [5]);
  assert.equal(r.plans.first.points, -45); assert.equal(r.plans.first.money, -2250);
  assert.equal(r.plans.wait.dir, 1); assert.equal(r.plans.wait.points, -28); assert.equal(r.plans.wait.worstMoney, -1400);
  const c = run('continue');
  assert.equal(c.outcome, 'continued'); close(c.kept, 139 / 56 * 100);
  assert.deepEqual(c.turns, [4, 5]); assert.deepEqual(c.crosses, []);
  assert.deepEqual([c.plans.first.dir, c.plans.first.points, c.plans.first.worstRow], [-1, 83, null]);
  assert.deepEqual([c.plans.wait.points, c.plans.wait.worst, c.plans.wait.worstRow], [51, -18, 4]);
  assert.equal(c.plans.first.money, null);
});

test('faded, flat and no-first-move outcomes; parsing and errors', () => {
  assert.equal(E.analyse({ text: '100\n110\n104', wait: 3 }).outcome, 'faded');
  assert.equal(E.analyse({ text: '100\n110\n100', wait: 3 }).outcome, 'flat');
  const none = E.analyse({ text: '100\n100\n95', wait: 3 });
  assert.equal(none.outcome, 'none'); assert.equal(none.plans.first.dir, 0);
  assert.match(E.explain(none), /no first reaction to follow/);
  const flatWait = E.analyse({ text: '100\n103\n100\n98', wait: 3 });
  assert.equal(flatWait.plans.wait.dir, 0);
  assert.match(E.explain(flatWait), /waiting gives no direction/);
  const atEnd = E.analyse({ text: '100\n104\n99', wait: 3 });
  assert.equal(atEnd.plans.wait.atEnd, true); assert.equal(atEnd.plans.wait.points, 0);
  assert.match(E.explain(atEnd), /Waiting until the last row leaves nothing to measure.*\(−5 points at the last row\)/);
  const p = E.parseRows('# levels\nBefore 4,985.50\nStatement\t$4,990.25\n5001');
  assert.deepEqual(p.rows.map((x) => [x.label, x.level, x.dp]), [['Before', 4985.5, 2], ['Statement', 4990.25, 2], ['Row 3', 5001, 0]]);
  assert.match(E.parseRows('a 1\nb 2').error, /at least three checkpoints/);
  assert.match(E.parseRows('a 1\nStatement\nc 3').error, /Line 2: end the line with the index level/);
  assert.match(E.parseRows('a 0\nb 1\nc 2').error, /Line 1/);
  assert.match(E.parseRows(Array(21).fill('x 1').join('\n')).error, /at most 20/);
  assert.match(E.analyse({ text: '1\n2\n3', wait: 4 }).error, /between row 3 and row 3/);
  assert.match(E.analyse({ text: '1\n2\n3', wait: 3, value: '-5' }).error, /money per index point/);
  assert.equal(E.analyse({ text: '1\n2\n3', wait: 3, value: '1,000' }).plans.first.money, 1000);
});

test('random timelines match an independent calculation', () => {
  let seed = 153;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  for (let k = 0; k < 300; k++) {
    const n = 3 + Math.floor(rnd() * 12);
    const lv = [4000 + Math.round(rnd() * 2000)];
    for (let i = 1; i < n; i++) lv.push(lv[i - 1] + Math.round((rnd() - 0.5) * 60));
    const wait = 3 + Math.floor(rnd() * (n - 2));
    const r = E.analyse({ text: lv.join('\n'), wait, value: '10' });
    const d0 = lv[1] - lv[0], dl = lv[n - 1] - lv[0];
    assert.equal(r.first, d0); assert.equal(r.last, dl);
    const expectOutcome = d0 === 0 ? 'none' : dl === 0 ? 'flat' : Math.sign(dl) !== Math.sign(d0) ? 'reversed' : Math.abs(dl) > Math.abs(d0) ? 'continued' : 'faded';
    assert.equal(r.outcome, expectOutcome);
    const check = (pl, entry, dir) => {
      assert.equal(pl.dir, dir);
      if (!dir) return;
      assert.equal(pl.points, dir * (lv[n - 1] - lv[entry - 1]) || 0);
      assert.equal(pl.money, pl.points * 10 || 0);
      const worst = Math.min(0, ...lv.slice(entry).map((x) => dir * (x - lv[entry - 1])));
      assert.equal(pl.worst, worst || 0);
    };
    check(r.plans.first, 2, Math.sign(d0));
    if (wait < n) check(r.plans.wait, wait, Math.sign(lv[wait - 1] - lv[0]));
    else assert.equal(r.plans.wait.dir ? r.plans.wait.atEnd : true, true);
    let turns = 0, prev = 0;
    for (let i = 1; i < n; i++) { const s = Math.sign(lv[i] - lv[i - 1]); if (s && prev && s !== prev) turns++; if (s) prev = s; }
    assert.equal(r.turns.length, turns);
    assert.ok(typeof E.explain(r) === 'string' && E.explain(r).length > 40);
  }
});

test('lesson page contains the generator html and head for this box', () => {
  const tool = require('../content/lesson-tools.cjs')['/learn/lessons/indices/event-day-positioning.html'];
  const page = fs.readFileSync(path.join(__dirname, '../learn/lessons/indices/event-day-positioning.html'), 'utf8');
  assert.ok(page.includes(tool.html)); assert.ok(page.includes(tool.head));
  assert.ok(page.includes('<a href="#edBox">Try the numbers</a>'));
});
