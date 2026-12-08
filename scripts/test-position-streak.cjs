// Position Size "If you hit a losing streak" table: balance, drawdown and recovery
// after 3/5/10/20 losses, for percent-of-balance and fixed-dollar risk.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync(path.resolve(__dirname, "../tools/position-size.html"), "utf8");
const start = html.indexOf("    function renderStreaks(bal, risk){");
const end = html.indexOf("    function computeAccountRiskUSD(){", start);
assert.ok(start >= 0 && end > start, "renderStreaks must be present in position-size.html");
assert.ok(html.includes('id="streakRows"') && html.includes("renderStreaks(bal, risk);"), "table and live update hook must be present");

function run(bal, risk, percent, after) {
  const dom = new JSDOM('<!doctype html><small id="streakMode"></small><small id="streakThreshold"></small><table><tbody id="streakRows"></tbody></table>');
  const ctx = { document: dom.window.document, usePercentRisk: percent, fmt: (n, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "—"), Math };
  vm.runInNewContext(html.slice(start, end) + "\nglobalThis.r = renderStreaks;", ctx);
  ctx.r(bal, risk);
  if (after) ctx.r(...after);
  const rows = [...dom.window.document.querySelectorAll("#streakRows tr")].map(tr => [...tr.cells].map(c => c.textContent));
  return { rows, mode: dom.window.document.getElementById("streakMode").textContent, threshold: dom.window.document.getElementById("streakThreshold").textContent };
}

test("percent risk compounds on the current balance", () => {
  const { rows, mode } = run(10000, 200, true); // 2%
  assert.match(mode, /2\.00% of the current balance/);
  assert.deepEqual(rows, [
    ["3", "$9,412", "5.9%", "+6.2%"],
    ["5", "$9,039", "9.6%", "+10.6%"],
    ["10", "$8,171", "18.3%", "+22.4%"],
    ["20", "$6,676", "33.2%", "+49.8%"],
  ]);
});

test("small balances keep cents", () => {
  const { rows } = run(500, 5, true); // 1%
  assert.deepEqual(rows[0], ["3", "$485.15", "3.0%", "+3.1%"]);
});

test("fixed dollar risk is linear and stops at zero", () => {
  const { rows, mode } = run(10000, 1500, false);
  assert.match(mode, /fixed \$1500\.00/);
  assert.deepEqual(rows[0], ["3", "$5,500", "45.0%", "+81.8%"]);
  assert.deepEqual(rows[1], ["5", "$2,500", "75.0%", "+300.0%"]);
  assert.deepEqual(rows[2], ["10", "$0", "100%", "—"]);
});

test("invalid inputs show guidance instead of numbers", () => {
  assert.equal(run(0, 10, true).rows[0].length, 1);
  assert.equal(run(1000, 0, true).rows[0].length, 1);
  assert.equal(run(1000, 1000, true).rows[0].length, 1); // 100% risk
});

test("10% drawdown estimate distinguishes compounding and fixed-dollar risk", () => {
  assert.match(run(10000, 200, true).threshold, /10% drawdown: 6 consecutive losses/);
  assert.match(run(10000, 200, false).threshold, /10% drawdown: 5 consecutive losses/);
  assert.match(run(10000, 100, true).threshold, /10% drawdown: 11 consecutive losses/);
  assert.match(run(10000, 100, false).threshold, /10% drawdown: 10 consecutive losses/);
  for (const percent of [true, false]) {
    assert.match(run(10000, 1000, percent).threshold, /10% drawdown: 1 consecutive loss\./);
    assert.match(run(10000, 0.000001, percent).threshold, /More than 1,000,000 consecutive losses/);
  }
});

test("drawdown estimate clears when valid risk becomes invalid", () => {
  assert.ok(run(10000, 200, true).threshold);
  for (const after of [[0, 0], [10000, 0], [10000, 10000]]) {
    const result = run(10000, 200, true, after);
    assert.equal(result.threshold, "");
    assert.equal(result.mode, "Losses in a row at this risk, before costs.");
  }
  assert.equal(run(10000, 200, false, [10000, 0]).threshold, "");
});

test("drawdown estimate agrees with a independent loss-by-loss simulation", () => {
  for (const percent of [true, false]) {
    for (const risk of [0.5, 1, 10, 25, 75, 100, 200, 500, 1000, 2000]) {
      let balance = 10000, losses = 0;
      while (balance > 9000 + 1e-8) {
        balance -= percent ? balance * risk / 10000 : risk;
        losses++;
      }
      assert.match(run(10000, risk, percent).threshold, new RegExp("10% drawdown: " + losses.toLocaleString("en-US") + " consecutive loss"));
    }
  }
});
