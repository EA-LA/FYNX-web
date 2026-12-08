// Compound calculator "Goal and inflation check": deposit needed for a goal, time to goal, today's money.
// Expected values from an independent Python month-by-month simulation (12%/yr monthly, end-of-month deposits).
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync(path.resolve(__dirname, "../tools/compound.html"), "utf8");
const pick = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const src = pick("    function formatCurrency(value){", "    function formatMultiple(")
  + pick("    function simulateBalance(", "    document.getElementById(\"calculateBtn\")");
assert.ok(html.includes('data-scenario-optional="goalAmount,inflationRate"'), "goal/inflation must be optional scenario fields");

function run(goal, inflation, opts = {}) {
  const dom = new JSDOM(`<!doctype html><div id="goalBox" hidden><ul id="goalList"></ul></div>
    <input id="goalAmount" value="${goal}"><input id="inflationRate" value="${inflation}">`);
  const ctx = { document: dom.window.document, Intl, Math, Number, parseFloat };
  vm.runInNewContext(src + "\nglobalThis.r = renderGoalCheck; globalThis.s = simulateBalance;", ctx);
  const start = opts.start ?? 1000, dep = opts.dep ?? 200, years = opts.years ?? 10, rate = 0.01;
  const endingBalance = ctx.s(start, dep, rate, years * 12, "end");
  ctx.r({ startingBalance: start, monthlyDeposit: dep, monthlyRateEquivalent: rate, years, depositTiming: "end", endingBalance, totalContributions: start + dep * 12 * years });
  const doc = dom.window.document;
  return { hidden: doc.getElementById("goalBox").hidden, items: [...doc.querySelectorAll("#goalList li")].map(li => li.textContent) };
}

test("goal: shortfall, deposit needed (rounded up), time to goal, today's money", () => {
  const { hidden, items } = run("100000", "3");
  assert.equal(hidden, false);
  assert.match(items[0], /Short of goal: \$49,308\.12 vs \$100,000\.00/);
  assert.match(items[1], /\$420\.37\/month reaches it in 10 years.*\$220\.37 more than your deposit/);
  assert.match(items[2], /14 years 8 months.*\$100,998\.80/);
  assert.match(items[3], /In today's money: \$36,689\.88/);
});

test("blank optional fields hide the box", () => {
  assert.equal(run("", "").hidden, true);
});

test("goal below the starting balance, unreachable goal, bad inflation", () => {
  assert.match(run("500", "").items[0], /Goal already reached/);
  const none = run("1000000000", "", { dep: 0, start: 1 });
  assert.ok(none.items.some(t => /Not reached within 100 years/.test(t)));
  assert.match(run("", "80").items[0], /between 0% and 50%/);
});


// Execute the actual inline calculator, with a minimal DOM for synchronous result paths.
function projectionHarness(page) {
  const start = page.indexOf("    function formatCurrency(value){");
  const end = page.indexOf("</script>", start);
  if (start < 0 || end <= start) throw new Error("calculator script not found");
  const defaults = { startingBalance: "1000", monthlyDeposit: "200", annualRate: "12",
    years: "10", compoundFrequency: "12", depositTiming: "end" };
  const nodes = new Map();
  const document = {
    getElementById(id) {
      if (!nodes.has(id)) nodes.set(id, {
        value: defaults[id] ?? "", textContent: "", innerHTML: "", hidden: false,
        disabled: false, validity: { badInput: false }, attrs: {},
        addEventListener() {}, focus() {},
        setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; }
      });
      return nodes.get(id);
    }
  };
  const run = new Function("document", page.slice(start, end) + "\nreturn calculateCompound;")(document);
  return { run, get: id => document.getElementById(id) };
}

test("primary projection rejects missing returns and malformed number inputs, then recovers", () => {
  const { run, get } = projectionHarness(html);
  assert.equal(get("endingBalance").textContent, "$49,308.12");
  for (const id of ["annualRate", "startingBalance", "monthlyDeposit"]) {
    const previous = get(id).value;
    get(id).value = "";
    get(id).validity.badInput = id !== "annualRate";
    run();
    assert.equal(get("endingBalance").textContent, "—", id);
    assert.equal(get("downloadCompoundCsv").disabled, true, id);
    assert.equal(get("goalBox").hidden, true, id);
    assert.equal(get(id).attrs["aria-invalid"], "true", id);
    get(id).value = previous;
    get(id).validity.badInput = false;
    run();
    assert.equal(get(id).attrs["aria-invalid"], undefined, id);
    assert.equal(get("endingBalance").textContent, "$49,308.12", id);
    assert.equal(get("downloadCompoundCsv").disabled, false, id);
  }
  get("annualRate").value = "0";
  run();
  assert.equal(get("endingBalance").textContent, "$25,000.00");
  get("annualRate").value = "-12";
  run();
  assert.ok(!get("downloadCompoundCsv").disabled);
  assert.ok(!/NaN|∞/.test(get("endingBalance").textContent));
  get("annualRate").value = "-1200";
  run();
  assert.equal(get("endingBalance").textContent, "—");
  assert.equal(get("annualRate").attrs["aria-invalid"], "true");
});

test("primary projection clears unrepresentable balances, totals and schedules", () => {
  for (const values of [
    { startingBalance: "1e308", annualRate: "1200" },
    { monthlyDeposit: "1e308", annualRate: "0" },
    { annualRate: "1e308", compoundFrequency: "365" },
    { startingBalance: "1e308", monthlyDeposit: "1e307", annualRate: "-12", years: "2" }
  ]) {
    const { run, get } = projectionHarness(html);
    for (const [id, value] of Object.entries(values)) get(id).value = value;
    run();
    assert.match(get("summaryText").textContent, /supported numeric range/);
    for (const id of ["endingBalance", "totalContributions", "totalGrowth", "returnMultiple"]) assert.equal(get(id).textContent, "—", id);
    assert.match(get("scheduleBody").innerHTML, /No calculation yet/);
    assert.equal(get("downloadCompoundCsv").disabled, true);
    assert.equal(get("goalBox").hidden, true);
  }
});

test("malformed optional number edits show warnings without discarding the primary projection", () => {
  const { run, get } = projectionHarness(html);
  for (const [id, warning, validId, validValue, validResult] of [
    ["goalAmount", /Enter a goal above/, "inflationRate", "3", /In today's money: \$36,689\.88/],
    ["inflationRate", /Enter inflation between/, "goalAmount", "100000", /\$420\.37\/month reaches it/]
  ]) {
    get(id).value = "";
    get(id).validity.badInput = true;
    get(validId).value = validValue;
    run();
    assert.equal(get("goalBox").hidden, false, id);
    assert.match(get("goalList").innerHTML, warning);
    assert.match(get("goalList").innerHTML, validResult);
    assert.equal(get("endingBalance").textContent, "$49,308.12");
    assert.equal(get("downloadCompoundCsv").disabled, false);
    get(id).validity.badInput = false;
    get(validId).value = "";
    run();
    assert.equal(get("goalBox").hidden, true, id);
  }
});

test("optional goal and inflation warnings clear when corrected, including explicit zero inflation", () => {
  const { run, get } = projectionHarness(html);
  for (const id of ["goalAmount", "inflationRate"]) get(id).validity.badInput = true;
  run();
  assert.match(get("goalList").innerHTML, /Enter a goal above/);
  assert.match(get("goalList").innerHTML, /Enter inflation between/);
  get("goalAmount").validity.badInput = false;
  get("inflationRate").validity.badInput = false;
  get("goalAmount").value = "100000";
  get("inflationRate").value = "0";
  run();
  assert.match(get("goalList").innerHTML, /\$420\.37\/month reaches it/);
  assert.match(get("goalList").innerHTML, /In today's money: \$49,308\.12/);
  assert.doesNotMatch(get("goalList").innerHTML, /Enter a goal above|Enter inflation between/);
});

test("a goal reached today can still be short at the projection horizon", () => {
  const { run, get } = projectionHarness(html);
  get("startingBalance").value = "1000";
  get("monthlyDeposit").value = "0";
  get("annualRate").value = "-12";
  get("years").value = "1";
  get("goalAmount").value = "1000";
  run();
  assert.equal(get("endingBalance").textContent, "$886.38");
  assert.match(get("goalList").innerHTML, /Goal reached today, but not at the end/);
  assert.match(get("goalList").innerHTML, /Short of goal: \$886\.38 vs \$1,000\.00/);
  assert.match(get("goalList").innerHTML, /\$113\.62 short after 1 year/);
  assert.match(get("goalList").innerHTML, /\$10\.0[01]\/month reaches it/);
  assert.doesNotMatch(get("goalList").innerHTML, /Time to goal|Not reached within/);
  assert.equal(get("downloadCompoundCsv").disabled, false);
  get("monthlyDeposit").value = "10.01";
  run();
  assert.equal(get("endingBalance").textContent, "$1,000.11");
  assert.match(get("goalList").innerHTML, /Goal already reached/);
  assert.doesNotMatch(get("goalList").innerHTML, /Short of goal|not at the end/);
});

test("unrepresentable goal deposits do not display infinite, zero or imprecise monthly requirements", () => {
  for (const values of [
    { annualRate: "0", years: "1", goalAmount: "1e308" },
    { annualRate: "0", years: "1", goalAmount: "1e16" },
    { startingBalance: "0", monthlyDeposit: "0", annualRate: "1200", years: "100", goalAmount: "100000" }
  ]) {
    const { run, get } = projectionHarness(html);
    for (const [id, value] of Object.entries(values)) get(id).value = value;
    run();
    assert.match(get("goalList").innerHTML, /Monthly deposit estimate unavailable/);
    assert.doesNotMatch(get("goalList").innerHTML, /∞|NaN|\/month reaches it/);
    assert.notEqual(get("endingBalance").textContent, "—");
    assert.equal(get("downloadCompoundCsv").disabled, false);
    get("startingBalance").value = "1000";
    get("monthlyDeposit").value = "200";
    get("annualRate").value = "12";
    get("years").value = "10";
    get("goalAmount").value = "100000";
    run();
    assert.match(get("goalList").innerHTML, /\$420\.37\/month reaches it/);
    assert.doesNotMatch(get("goalList").innerHTML, /estimate unavailable/);
  }
});

test("time-to-goal overflow beyond the valid projection is disclosed separately", () => {
  const { run, get } = projectionHarness(html);
  for (const [id, value] of Object.entries({
    startingBalance: "1e300", monthlyDeposit: "0", annualRate: "1200", years: "1", goalAmount: "1.7e308"
  })) get(id).value = value;
  run();
  assert.match(get("goalList").innerHTML, /Time to goal estimate unavailable/);
  assert.doesNotMatch(get("goalList").innerHTML, /∞|NaN|Balance then:/);
  assert.notEqual(get("endingBalance").textContent, "—");
  assert.equal(get("downloadCompoundCsv").disabled, false);
});
