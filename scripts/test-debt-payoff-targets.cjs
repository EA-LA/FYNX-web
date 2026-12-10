// Debt Payoff "Debt-free by a target date": level payment per target term, rounded up to the cent.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const html = fs.readFileSync(path.resolve(__dirname, "../tools/debt-payoff.html"), "utf8");
const pick = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const src = pick("    function formatCurrency(value){", "    function resetOutput(){")
  + pick("    const MAX_PAYOFF_MONTHS =", "    function renderFasterOptions(")
  + pick("    function paymentForMonths(loan, monthlyRate, n){", "    function calculatePayoff(){");
assert.ok(html.includes('id="targetList"'), "target list must be on the page");

function run(loan, annual, current, custom) {
  const dom = new JSDOM('<!doctype html><ul id="targetList"></ul>');
  const ctx = { document: dom.window.document, Intl, Math };
  vm.runInNewContext(src + "\nglobalThis.t = renderTargets; globalThis.p = paymentForMonths; globalThis.r = readTargetMonths; globalThis.l = termLabel;", ctx);
  ctx.t(loan, annual / 100 / 12, current, custom);
  return { ctx, items: [...dom.window.document.querySelectorAll("#targetList li")].map(li => li.textContent) };
}

test("standard amortisation payments, rounded up", () => {
  const { items } = run(10000, 10, 300);
  assert.equal(items.length, 4);
  assert.match(items[0], /^12 months \(1 year\): \$879\.16\/month/);
  assert.match(items[0], /\$579\.16 more than your payment · \$549\.91 total interest/);
  assert.match(items[2], /36 months \(3 years\): \$322\.68\/month/);
  assert.match(items[3], /60 months \(5 years\): \$212\.48\/month\$87\.52 less than your payment · \$2,748\.06 total interest/);
});

test("zero interest splits the balance evenly", () => {
  const { ctx, items } = run(10000, 0, 50);
  assert.equal(ctx.p(10000, 0, 24), 416.67);
  assert.match(items[1], /\$416\.67\/month.*\$0\.00 total interest/);
});

test("your own target is added in order and marked", () => {
  const { items } = run(10000, 10, 300, 18);
  assert.equal(items.length, 5);
  assert.match(items[1], /^18 months \(1 year 6 months\), your target: \$600\.58\/month\$300\.58 more than your payment · \$810\.26 total interest/);
  const { items: later } = run(10000, 10, 300, 48);
  assert.match(later[3], /^48 months \(4 years\), your target: \$253\.63\/month\$46\.37 less than your payment · \$2,174\.00 total interest/);
});

test("a target that matches a standard term is marked, not duplicated", () => {
  const { items } = run(10000, 10, 300, 24);
  assert.equal(items.length, 4);
  assert.match(items[1], /^24 months \(2 years\), your target:/);
});

test("target field accepts blank or 1-600 whole months only", () => {
  const { ctx } = run(10000, 10, 300);
  assert.equal(ctx.r(""), 0);
  assert.equal(ctx.r(" 18 "), 18);
  for (const bad of ["0", "-3", "6.5", "601", "abc"]) assert.ok(Number.isNaN(ctx.r(bad)), bad);
  assert.equal(ctx.l(6), "6 months");
  assert.equal(ctx.l(13), "13 months (1 year 1 month)");
});


// Exercise the actual inline controller, including stale results and browser badInput.
function debtValidationFixture(html, execute) {
  const start = html.indexOf("    function formatCurrency(value){");
  const end = html.indexOf("</script>", start);
  assert.ok(start >= 0 && end > start);
  const elements = {};
  const defaults = {loanAmount: "10000", interestRate: "10", monthlyPayment: "300", extraPayment: "", targetMonths: "", upfrontPayment: ""};
  const document = { getElementById(id) {
    if (!elements[id]) elements[id] = {
      value: defaults[id] ?? "", validity: {badInput: false},
      textContent: "", innerHTML: "", className: "", disabled: false,
      events: {}, addEventListener(name, fn) { this.events[name] = fn; },
      setAttribute() {}, removeAttribute() {}
    };
    return elements[id];
  }};
  execute(html.slice(start, end), document);
  return { elements, calculate: () => elements.calculateBtn.events.click() };
}
function checkDebtInput(html, execute, id, value, badInput = false, extra = {}) {
  const {elements: el, calculate} = debtValidationFixture(html, execute);
  assert.equal(el.resultStatus.className, "result-status success");
  assert.equal(el.scheduleExportBtn.disabled, false);
  const old = el[id].value;
  el[id].value = value;
  el[id].validity.badInput = badInput;
  for (const [key, v] of Object.entries(extra)) el[key].value = v;
  calculate();
  assert.equal(el.resultStatus.className, "result-status error", id);
  assert.equal(el.scheduleExportBtn.disabled, true);
  assert.match(el.scheduleBody.innerHTML, /No payoff schedule yet/);
  assert.equal(el.monthsValue.textContent, "—");
  assert.match(el.targetList.innerHTML, /Calculate to see/);
  el[id].value = old;
  el[id].validity.badInput = false;
  for (const key of Object.keys(extra)) el[key].value = key === "extraPayment" ? "" : "10";
  calculate();
  assert.equal(el.resultStatus.className, "result-status success");
  assert.equal(el.scheduleExportBtn.disabled, false);
}
const debtInputCases = [
  ["interestRate", ""], ["interestRate", "abc"], ["interestRate", "Infinity"],
  ["interestRate", "", true], ["extraPayment", "", true], ["targetMonths", "", true],
  ["loanAmount", "Infinity"], ["monthlyPayment", "Infinity"],
  ["monthlyPayment", "1e308", false, {extraPayment: "1e308"}],
  ["loanAmount", "1e308", false, {interestRate: "1e308"}]
];
const executeDebt = (source, document) => vm.runInNewContext(source, {document, Intl, Math});
for (const args of debtInputCases) {
  test("payoff rejects invalid " + args[0] + " " + JSON.stringify(args.slice(1)), () => {
    checkDebtInput(html, executeDebt, ...args);
  });
}
test("explicit zero interest and blank optional fields remain supported", () => {
  const {elements: el, calculate} = debtValidationFixture(html, executeDebt);
  el.interestRate.value = "0";
  calculate();
  assert.equal(el.resultStatus.className, "result-status success");
  assert.equal(el.interestValue.textContent, "$0.00");
  assert.equal(el.monthsValue.textContent, "34 months");
  assert.equal(el.scheduleExportBtn.disabled, false);
});

test("near-zero positive APR produces finite debt-free targets", () => {
  const {elements: el, calculate} = debtValidationFixture(html, executeDebt);
  el.interestRate.value = "0.0000000000001";
  el.targetMonths.value = "12";
  calculate();
  assert.equal(el.resultStatus.className, "result-status success");
  assert.match(el.targetList.innerHTML, /12 months \(1 year\), your target: \$833\.34\/month/);
  assert.doesNotMatch(el.targetList.innerHTML, /Infinity|NaN|∞/);
  assert.match(el.summaryText.textContent, /pay \$833\.34 a month/);
});

test("small positive APR does not round a large balance's target payment down", () => {
  const {elements: el, calculate} = debtValidationFixture(html, executeDebt);
  el.loanAmount.value = "1000000";
  el.monthlyPayment.value = "50000";
  el.interestRate.value = "0.000001";
  el.targetMonths.value = "12";
  calculate();
  assert.equal(el.resultStatus.className, "result-status success");
  assert.match(el.targetList.innerHTML, /12 months \(1 year\), your target: \$83,333\.34\/month/);
  assert.match(el.summaryText.textContent, /pay \$83,333\.34 a month/);
});

test("summary shows the last modeled payment, including recurring extra", () => {
  const {elements: el, calculate} = debtValidationFixture(html, executeDebt);
  const cases = [
    {loan: "1000", apr: "0", base: "300", extra: "", month: 4, payment: "$100.00"},
    {loan: "1000", apr: "0", base: "200", extra: "100", month: 4, payment: "$100.00"},
    {loan: "900", apr: "0", base: "300", extra: "", month: 3, payment: "$300.00"},
    {loan: "100", apr: "12", base: "200", extra: "", month: 1, payment: "$101.00"}
  ];
  for (const {loan, apr, base, extra, month, payment} of cases) {
    el.loanAmount.value = loan;
    el.interestRate.value = apr;
    el.monthlyPayment.value = base;
    el.extraPayment.value = extra;
    el.upfrontPayment.value = "50";
    calculate();
    assert.ok(el.summaryText.textContent.includes(`Your estimated final scheduled payment is ${payment} in month ${month}.`));
    const rows = [...el.scheduleBody.innerHTML.matchAll(/<tr>([\s\S]*?)<\/tr>/g)];
    const cells = [...rows.at(-1)[1].matchAll(/<td(?: [^>]*)?>([^<]*)<\/td>/g)];
    assert.equal(rows.length, month);
    assert.equal(cells[3][1], payment);
  }
  el.loanAmount.events.input();
  assert.doesNotMatch(el.summaryText.textContent, /final scheduled payment/);
  el.loanAmount.value = "0";
  calculate();
  assert.doesNotMatch(el.summaryText.textContent, /final scheduled payment/);
  el.loanAmount.value = "100";
  calculate();
  assert.match(el.summaryText.textContent, /final scheduled payment/);
  el.resetBtn.events.click();
  assert.doesNotMatch(el.summaryText.textContent, /final scheduled payment/);
});
