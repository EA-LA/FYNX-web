/* Stock calculators (../../tools/stock, ../../tools/profit-loss):
   "Targets and cash check" card under the result.
   - 1R/2R/3R target prices (entry +/- k x risk per share) and the profit at the sized share count
   - cash check: when the shares cost more than the account, how many shares the cash covers
   Before commissions, slippage and gaps. No margin assumed for the cash check. */
(function (root) {
  "use strict";

  function decimalsOf(value) {
    var s = String(value);
    var i = s.indexOf(".");
    return i < 0 ? 0 : s.length - i - 1;
  }

  function plan(input) {
    var account = Number(input.accountSize);
    var entry = Number(input.entryPrice);
    var stop = Number(input.stopLoss);
    var shares = Math.floor(Number(input.shares));
    if (!(account > 0) || !(entry > 0) || !(stop > 0) || entry === stop || !(shares >= 0)) return null;
    var risk = Math.abs(entry - stop);
    var long = entry > stop;
    // Price movement is relative to entry, not to the account or position size.
    var stopDistancePct = risk / entry * 100;
    if (!Number.isFinite(stopDistancePct) || !(stopDistancePct > 0)) stopDistancePct = null;
    var dp = Math.min(4, Math.max(2, decimalsOf(entry), decimalsOf(stop)));
    var targets = [1, 2, 3].map(function (k) {
      var price = long ? entry + k * risk : entry - k * risk;
      return { r: k, price: price > 0 ? Number(price.toFixed(dp)) : null, profit: shares * k * risk };
    });
    var cost = shares * entry;
    var cash = null;
    if (cost > account) {
      var fit = Math.floor(account / entry);
      cash = { shares: fit, cost: fit * entry, loss: fit * risk, lossPct: (fit * risk) / account * 100 };
    }
    // Percentage at the calculated whole-share size, not the requested budget or cash-limited size.
    var lossAtStop = shares * risk;
    var actualRiskPct = lossAtStop / account * 100;
    if (!Number.isFinite(account) || !Number.isFinite(lossAtStop) || !Number.isFinite(actualRiskPct) ||
        (shares > 0 && !(actualRiskPct > 0))) actualRiskPct = null;
    return { long: long, shares: shares, dp: dp, targets: targets, cash: cash, actualRiskPct: actualRiskPct, stopDistancePct: stopDistancePct, streak: streak(account, input.riskPercent) };
  }

  // Losing streak when every trade is re-sized to risk the same % of the current balance:
  // balance after k losses = account x (1 - r)^k; gain to recover = drawdown / (1 - drawdown).
  function streak(account, riskPercent) {
    var r = Number(riskPercent) / 100;
    if (!(account > 0) || !(r > 0) || !(r < 1)) return null;
    return [3, 5, 10, 20].map(function (k) {
      // Work with the remaining fraction in log space: subtracting drawdown
      // from 1 loses the remaining balance when drawdown rounds to 100%.
      var logRemaining = k * Math.log1p(-r);
      var remaining = Math.exp(logRemaining);
      var balance = remaining > 0 ? account * remaining : Math.exp(Math.log(account) + logRemaining);
      var drawdown = -Math.expm1(logRemaining) * 100;
      var recover = Math.expm1(-logRemaining) * 100;
      return { losses: k, balance: balance, drawdown: drawdown, recover: Number.isFinite(recover) ? recover : null };
    });
  }

  function money(n) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  }
  function money0(n) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n);
  }
  function streakBalance(n) {
    // The model risks less than 100% each time, so a rounded zero is not a wipeout.
    return n < 0.01 ? "<$0.01" : n < 1 ? money(n) : money0(n);
  }
  function streakDrawdown(n) {
    if (n >= 99.95) return ">99.9%";
    if (n > 0 && n < 0.05) return "<0.1%";
    return n.toFixed(1) + "%";
  }
  function streakRecovery(n) {
    if (n == null) return "Beyond numeric range";
    if (n > 0 && n < 0.05) return "<0.1%";
    return "+" + (n >= 1e9 ? n.toExponential(2) : n.toFixed(1)) + "%";
  }
  function sizedRiskLabel(n) {
    if (n > 0 && n < 0.01) return "<0.01%";
    return (n >= 1e9 ? n.toExponential(2) : n.toFixed(2)) + "%";
  }
  function price(n, dp) {
    return n.toLocaleString("en-US", { minimumFractionDigits: dp, maximumFractionDigits: dp });
  }

  function el(doc, tag, text, cls) {
    var e = doc.createElement(tag);
    if (text != null) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }

  function render(input, doc) {
    doc = doc || root.document;
    var box = doc && doc.getElementById("stockPlan");
    if (!box) return null;
    var p = plan(input);
    var body = doc.getElementById("stockPlanBody");
    body.textContent = "";
    if (!p) { box.hidden = true; return null; }

    if (p.stopDistancePct != null) {
      body.appendChild(el(doc, "div", "Calculated stop distance: " + sizedRiskLabel(p.stopDistancePct) +
        (p.long ? " below" : " above") + " entry price (price movement, not account risk).", "stock-plan-note stock-plan-stop-distance"));
    }

    if (p.actualRiskPct != null) {
      body.appendChild(el(doc, "div", "Risk at calculated share count: " + sizedRiskLabel(p.actualRiskPct) +
        " of the account if filled at the stop, before costs and price gaps.", "stock-plan-note stock-plan-sized-risk"));
    }

    if (p.shares > 0) {
      var table = el(doc, "table", null, "stock-plan-table");
      var head = el(doc, "tr");
      ["Target", "Price", "Profit at " + p.shares + (p.shares === 1 ? " share" : " shares")].forEach(function (h) {
        var th = el(doc, "th", h); th.scope = "col"; head.appendChild(th);
      });
      var thead = el(doc, "thead"); thead.appendChild(head); table.appendChild(thead);
      var tbody = el(doc, "tbody");
      p.targets.forEach(function (t) {
        var tr = el(doc, "tr");
        tr.appendChild(el(doc, "td", t.r + "R"));
        tr.appendChild(el(doc, "td", t.price == null ? "below 0" : price(t.price, p.dp)));
        tr.appendChild(el(doc, "td", t.price == null ? "—" : "+" + money(t.profit)));
        tbody.appendChild(tr);
      });
      table.appendChild(tbody);
      var targetWrap = el(doc, "div", null, "stock-target-scroll");
      targetWrap.tabIndex = 0; targetWrap.setAttribute("role", "region"); targetWrap.setAttribute("aria-label", "Profit target table");
      targetWrap.appendChild(table);
      body.appendChild(targetWrap);
      body.appendChild(el(doc, "div", (p.long ? "Long: targets above entry" : "Short: targets below entry") +
        ", each one risk-distance further (1R = your risk per share). Before costs.", "stock-plan-note"));
    }

    if (p.cash) {
      body.appendChild(el(doc, "div", p.cash.shares > 0
        ? "Cash check: your account covers " + p.cash.shares + (p.cash.shares === 1 ? " share" : " shares") +
          " (" + money(p.cash.cost) + ") without margin. At that size the loss at your stop is " +
          money(p.cash.loss) + " (" + p.cash.lossPct.toFixed(2) + "% of the account)."
        : "Cash check: your account cannot buy one share at this price without margin.", "stock-plan-cash"));
    }
    if (p.streak) {
      body.appendChild(el(doc, "div", "If you hit a losing streak", "stock-plan-sub"));
      var st = el(doc, "table", null, "stock-plan-table stock-streak-table");
      var sh = el(doc, "tr");
      ["Losses", "Balance", "Draw\u00ADdown", "To recover"].forEach(function (h) {
        var th = el(doc, "th", h); th.scope = "col"; sh.appendChild(th);
      });
      var sth = el(doc, "thead"); sth.appendChild(sh); st.appendChild(sth);
      var stb = el(doc, "tbody");
      p.streak.forEach(function (row) {
        var tr = el(doc, "tr");
        tr.appendChild(el(doc, "td", String(row.losses)));
        tr.appendChild(el(doc, "td", streakBalance(row.balance)));
        tr.appendChild(el(doc, "td", streakDrawdown(row.drawdown)));
        tr.appendChild(el(doc, "td", streakRecovery(row.recover)));
        stb.appendChild(tr);
      });
      st.appendChild(stb);
      // Very large balances can outgrow a small phone: scroll inside the card, never the page.
      var wrap = el(doc, "div", null, "stock-streak-scroll");
      wrap.tabIndex = 0; wrap.setAttribute("role", "region"); wrap.setAttribute("aria-label", "Losing streak table");
      wrap.appendChild(st);
      body.appendChild(wrap);
      body.appendChild(el(doc, "div", "Losses in a row, re-sizing each trade to risk " + Number(input.riskPercent) +
        "% of the balance left. \"To recover\" is the gain needed to get back to the starting balance. Before costs; an example, not a forecast.", "stock-plan-note"));
    }
    box.hidden = !body.firstChild;
    return p;
  }

  function clear(doc) {
    doc = doc || root.document;
    var box = doc && doc.getElementById("stockPlan");
    if (box) { box.hidden = true; doc.getElementById("stockPlanBody").textContent = ""; }
  }

  var api = { plan: plan, render: render, clear: clear };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.FynxStockPlan = api;
})(typeof window !== "undefined" ? window : globalThis);
