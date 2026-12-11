'use strict';
// Curated search intent and additive page content. Existing tools, examples and account gates remain intact.
// Provider estimates are loaded with their measured keyword; missing data stays null, never zero.
const catalog = require('./company-products.cjs');
const toolGuides = require('./tool-guides.cjs');
const proGuides = require('./product-guides.cjs');
const proCatalog = require('../assets/js/pro-catalog.js');
const metric = () => ({monthlyVolume:null, competition:null, source:null});
const clean = href => href.replace(/\/index\.html(?=$|[?#])/g,'/').replace(/\.html(?=$|[?#])/g,'');
const keywords = {
  "About FYNX": {
    "primaryKeyword": "financial research tools company",
    "secondaryKeywords": [
      "trading tools platform",
      "financial education platform"
    ],
    "intent": "company"
  },
  "Meet the founder": {
    "primaryKeyword": "FYNX founder",
    "secondaryKeywords": [
      "Elham Amini",
      "FYNX company background"
    ],
    "intent": "company"
  },
  "Public roadmap": {
    "primaryKeyword": "trading tools product roadmap",
    "secondaryKeywords": [
      "financial research roadmap",
      "finance app development"
    ],
    "intent": "external"
  },
  "Contact & support": {
    "primaryKeyword": "trading tools support",
    "secondaryKeywords": [
      "FYNX contact",
      "finance platform support"
    ],
    "intent": "support"
  },
  "FYNX Terminal": {
    "primaryKeyword": "multi asset market research terminal",
    "secondaryKeywords": [
      "market dashboard",
      "stock forex crypto research platform"
    ],
    "intent": "workspace"
  },
  "My workspace": {
    "primaryKeyword": "saved trading research workspace",
    "secondaryKeywords": [
      "research notes and watchlists",
      "cross device trading workspace"
    ],
    "intent": "private"
  },
  "Finance World": {
    "primaryKeyword": "financial market research platform",
    "secondaryKeywords": [
      "trading research dashboard",
      "financial tools and learning"
    ],
    "intent": "workspace"
  },
  "FYNX Mobile": {
    "primaryKeyword": "trading journal and risk calculator app",
    "secondaryKeywords": [
      "iPhone trading tools",
      "forex risk calculator app"
    ],
    "intent": "external"
  },
  "FYNX Funded": {
    "primaryKeyword": "simulated trading evaluation platform",
    "secondaryKeywords": [
      "trading challenge rules",
      "prop evaluation risk limits"
    ],
    "intent": "external"
  },
  "FYNX Wallet": {
    "primaryKeyword": "crypto wallet waitlist",
    "secondaryKeywords": [
      "crypto wallet development",
      "wallet product updates"
    ],
    "intent": "external"
  },
  "Fynx Money": {
    "primaryKeyword": "money management for traders",
    "secondaryKeywords": [
      "trader cash planning",
      "funded account risk planning",
      "tax reserve planning"
    ],
    "intent": "external"
  },
  "FYNX Pro": {
    "primaryKeyword": "advanced trading analytics tools",
    "secondaryKeywords": [
      "trading journal analytics subscription",
      "portfolio stress testing tools"
    ],
    "intent": "membership"
  },
  "My accounts": {
    "primaryKeyword": "trading account analytics and statement import",
    "secondaryKeywords": [
      "broker statement analysis",
      "trading account performance dashboard"
    ],
    "intent": "private"
  },
  "Edge Radar": {
    "primaryKeyword": "market regime and positioning research",
    "secondaryKeywords": [
      "cross market research",
      "market regime analysis",
      "strategy fit research"
    ],
    "intent": "research"
  },
  "Quant Analyst": {
    "primaryKeyword": "strategy backtesting and portfolio research",
    "secondaryKeywords": [
      "historical backtesting tool",
      "Monte Carlo trading simulation",
      "portfolio optimizer"
    ],
    "intent": "research"
  },
  "Research Desk": {
    "primaryKeyword": "stock research tools",
    "secondaryKeywords": [
      "financial statement research",
      "research screener",
      "manual portfolio tracker"
    ],
    "intent": "hub"
  },
  "Market heatmap": {
    "primaryKeyword": "stock crypto and forex market heatmap",
    "secondaryKeywords": [
      "market performance heatmap",
      "asset percentage change comparison"
    ],
    "intent": "research"
  },
  "Economic calendar": {
    "primaryKeyword": "economic calendar with local timezone",
    "secondaryKeywords": [
      "economic release schedule",
      "inflation jobs central bank calendar"
    ],
    "intent": "calendar"
  },
  "Market hours & holidays": {
    "primaryKeyword": "stock market hours and forex sessions",
    "secondaryKeywords": [
      "market open close times",
      "forex session overlap",
      "exchange hours"
    ],
    "intent": "calendar"
  },
  "Symbol news": {
    "primaryKeyword": "stock symbol news search",
    "secondaryKeywords": [
      "ticker news",
      "forex symbol news",
      "company headline search"
    ],
    "intent": "research"
  },
  "Return correlation": {
    "primaryKeyword": "return correlation calculator",
    "secondaryKeywords": [
      "asset correlation calculator",
      "rolling correlation",
      "paired return analysis"
    ],
    "intent": "calculator"
  },
  "All calculators & tools": {
    "primaryKeyword": "free trading calculators",
    "secondaryKeywords": [
      "forex calculators",
      "stock risk calculators",
      "finance calculators"
    ],
    "intent": "hub"
  },
  "Trading Journal": {
    "primaryKeyword": "free online trading journal",
    "secondaryKeywords": [
      "trade tracking journal",
      "realized profit and loss journal",
      "trading session review"
    ],
    "intent": "journal"
  },
  "Position size": {
    "primaryKeyword": "forex position size calculator",
    "secondaryKeywords": [
      "forex lot size calculator",
      "risk per trade calculator",
      "gold lot size calculator"
    ],
    "intent": "calculator"
  },
  "Margin & leverage": {
    "primaryKeyword": "forex margin calculator",
    "secondaryKeywords": [
      "leverage calculator",
      "used margin and free margin calculator"
    ],
    "intent": "calculator"
  },
  "Pip value": {
    "primaryKeyword": "forex pip value calculator",
    "secondaryKeywords": [
      "pip profit calculator",
      "lot size pip value",
      "account currency conversion"
    ],
    "intent": "calculator"
  },
  "Risk / reward": {
    "primaryKeyword": "risk reward ratio calculator",
    "secondaryKeywords": [
      "trade target and stop calculator",
      "reward to risk calculator"
    ],
    "intent": "calculator"
  },
  "ATR stop distance": {
    "primaryKeyword": "ATR stop loss calculator",
    "secondaryKeywords": [
      "volatility stop distance",
      "ATR position size calculator"
    ],
    "intent": "calculator"
  },
  "Crypto profit & loss": {
    "primaryKeyword": "crypto profit calculator with fees",
    "secondaryKeywords": [
      "crypto profit loss calculator",
      "target crypto price calculator"
    ],
    "intent": "calculator"
  },
  "Stock position size": {
    "primaryKeyword": "stock position size calculator",
    "secondaryKeywords": [
      "share quantity risk calculator",
      "stock stop loss sizing"
    ],
    "intent": "calculator"
  },
  "Options payoff": {
    "primaryKeyword": "options payoff calculator",
    "secondaryKeywords": [
      "call put profit loss calculator",
      "option expiration breakeven"
    ],
    "intent": "calculator"
  },
  "Compound growth": {
    "primaryKeyword": "compound interest calculator with contributions",
    "secondaryKeywords": [
      "compound growth calculator",
      "savings goal calculator",
      "inflation adjusted growth"
    ],
    "intent": "calculator"
  },
  "Currency conversion": {
    "primaryKeyword": "manual currency conversion calculator",
    "secondaryKeywords": [
      "exchange rate calculator",
      "reverse exchange rate",
      "conversion rate check"
    ],
    "intent": "calculator"
  },
  "Fibonacci levels": {
    "primaryKeyword": "Fibonacci retracement calculator",
    "secondaryKeywords": [
      "Fibonacci extension levels",
      "swing retracement calculator"
    ],
    "intent": "calculator"
  },
  "Break-even price": {
    "primaryKeyword": "forex break even calculator",
    "secondaryKeywords": [
      "spread commission breakeven",
      "forex trading costs calculator"
    ],
    "intent": "calculator"
  },
  "Debt payoff": {
    "primaryKeyword": "debt payoff calculator",
    "secondaryKeywords": [
      "extra payment payoff calculator",
      "loan payoff schedule"
    ],
    "intent": "calculator"
  },
  "Journal intelligence": {
    "primaryKeyword": "trading journal analytics",
    "secondaryKeywords": [
      "trading expectancy",
      "profit factor calculator",
      "realized drawdown analysis"
    ],
    "intent": "pro"
  },
  "Position risk planner": {
    "primaryKeyword": "position risk planner",
    "secondaryKeywords": [
      "contract multiplier risk calculator",
      "stop loss position units"
    ],
    "intent": "pro"
  },
  "Scenario comparison": {
    "primaryKeyword": "trading risk scenario comparison",
    "secondaryKeywords": [
      "position risk budgets",
      "compare trade exposure"
    ],
    "intent": "pro"
  },
  "Trading process review": {
    "primaryKeyword": "trading process review checklist",
    "secondaryKeywords": [
      "trade review template",
      "trading decision journal"
    ],
    "intent": "pro"
  },
  "Journal export": {
    "primaryKeyword": "trading journal CSV export",
    "secondaryKeywords": [
      "export trade history to spreadsheet",
      "trading record download"
    ],
    "intent": "pro"
  },
  "Research watchlists": {
    "primaryKeyword": "trading research watchlists",
    "secondaryKeywords": [
      "symbol watchlist with notes",
      "research list manager"
    ],
    "intent": "pro"
  },
  "Portfolio stress test": {
    "primaryKeyword": "portfolio stress test calculator",
    "secondaryKeywords": [
      "portfolio gross net exposure",
      "parallel price shock calculator"
    ],
    "intent": "pro"
  },
  "Drawdown simulator": {
    "primaryKeyword": "Monte Carlo trading drawdown simulator",
    "secondaryKeywords": [
      "trading equity path simulation",
      "fixed fractional risk simulator"
    ],
    "intent": "pro"
  },
  "FYNX Newsroom": {
    "primaryKeyword": "financial market news and analysis",
    "secondaryKeywords": [
      "market intelligence",
      "attributed financial news",
      "macro news"
    ],
    "intent": "media"
  },
  "Your News": {
    "primaryKeyword": "personalized financial news reader",
    "secondaryKeywords": [
      "follow market news topics",
      "saved financial news",
      "reading history"
    ],
    "intent": "private"
  },
  "FYNX Journal · publication": {
    "primaryKeyword": "trading tools and product updates",
    "secondaryKeywords": [
      "trading preparation articles",
      "funded trading education"
    ],
    "intent": "external"
  },
  "Learning center": {
    "primaryKeyword": "free trading education lessons",
    "secondaryKeywords": [
      "forex stock crypto lessons",
      "trading quizzes",
      "trading glossary"
    ],
    "intent": "learning"
  },
  "Risk management": {
    "primaryKeyword": "trading risk management guide",
    "secondaryKeywords": [
      "position sizing risk management",
      "trading drawdown planning"
    ],
    "intent": "learning"
  },
  "Trading psychology": {
    "primaryKeyword": "trading psychology guide",
    "secondaryKeywords": [
      "trading discipline",
      "emotional trading review",
      "trading habits"
    ],
    "intent": "learning"
  },
  "FYNX API": {
    "primaryKeyword": "financial calculation API",
    "secondaryKeywords": [
      "trading tools API",
      "risk indicators market hours portfolio API"
    ],
    "intent": "api"
  },
  "Risk API": {
    "primaryKeyword": "forex risk calculation API",
    "secondaryKeywords": [
      "position sizing API",
      "pip value API",
      "margin calculation API"
    ],
    "intent": "api"
  },
  "Indicators & Screening API": {
    "primaryKeyword": "technical indicators API for OHLCV data",
    "secondaryKeywords": [
      "RSI MACD ATR API",
      "stock screening API",
      "indicator calculation API"
    ],
    "intent": "api"
  },
  "Market Hours & Holidays API": {
    "primaryKeyword": "market hours and holidays API",
    "secondaryKeywords": [
      "stock market status API",
      "forex sessions API",
      "exchange calendar API"
    ],
    "intent": "api"
  },
  "Portfolio Analytics API": {
    "primaryKeyword": "portfolio analytics API",
    "secondaryKeywords": [
      "drawdown API",
      "return correlation API",
      "portfolio performance API"
    ],
    "intent": "api"
  },
  "Prop Firm Rules API": {
    "primaryKeyword": "prop firm risk rules API",
    "secondaryKeywords": [
      "drawdown rules API",
      "trading evaluation rules engine",
      "daily loss limit API"
    ],
    "intent": "api"
  },
  "API documentation": {
    "primaryKeyword": "financial API documentation",
    "secondaryKeywords": [
      "trading API quickstart",
      "risk calculation API examples",
      "OpenAPI trading tools"
    ],
    "intent": "support"
  },
  "FYNX Docs": {
    "primaryKeyword": "trading app and tools documentation",
    "secondaryKeywords": [
      "FYNX product guides",
      "trading calculator help"
    ],
    "intent": "external"
  },
  "Advertising & partnerships": {
    "primaryKeyword": "financial tools advertising and partnerships",
    "secondaryKeywords": [
      "trading audience sponsorship",
      "finance product partnerships"
    ],
    "intent": "support"
  }
};
const products = [];
const source = (url, title='FYNX product instructions and model boundaries') => ({title,url});
function add(p) {
  const named = (p.catalogNames || []).map(name=>keywords[name]).find(Boolean);
  products.push({id:p.file.replace(/\.html$/,'').replace(/\/index$/,'').replaceAll('/','-'), name:p.h1,
    title:p.h1+' | FYNX', primaryKeyword:p.h1.toLowerCase(), secondaryKeywords:[], intent:'use a financial research tool',
    audience:'People reviewing their own financial and trading assumptions.', availability:'free', category:'Tools',
    catalogNames:[], image:'tools', related:[], sections:[], faq:[], sources:[source(clean('/'+p.file))], metrics:metric(),
    ...(named || {}), ...p});
}
function qa(question,answer) { return {question,answer}; }
function section(heading,body) { return {heading,body}; }
const toolDetails = {
  'basic-calculator': ['Basic Calculator for Arithmetic and Percentages', 'Check arithmetic, percentages, parentheses and decimal results with a free keyboard-friendly calculator.', 'People checking totals, percentage changes or the arithmetic behind a financial plan.', 'Use this for a quick arithmetic check before moving to a specialist risk or growth model. Parentheses make the intended order explicit, and the copy control lets you reuse a result without retyping it.', [['Why does adding 5% to 200 give 210?', 'A bare percentage after addition applies to the running total: 5% of 200 is 10. Parentheses change the expression: 200 + (5%) adds 0.05 instead.'], ['Can I calculate without clicking the keypad?', 'Focus the calculator and use numbers, operators and parentheses. Enter evaluates, Backspace removes the last character and Escape clears the expression.']]],
  'position-size': ['Forex Position Size and Lot Size Calculator', 'Calculate forex or gold position size from your account balance, risk budget, stop distance and contract assumptions.', 'Forex and gold traders comparing planned stop risk with a broker’s tradable lot increments.', 'Choose a risk budget before choosing the position quantity. This tool connects stop distance and pip value to lots; compare its broker lot-step check with the actual minimum, maximum and step shown in your contract specification.', [['Does the calculated lot size guarantee my maximum loss?', 'No. The calculation models the entered stop distance. A gap, slippage, spread or commission can make the realized loss larger. Check the broker’s size increments and execution terms.'], ['Why can two currency pairs need different lot sizes for the same risk?', 'Pip size, contract units and the account-currency conversion can differ. Use the pip value for the selected contract rather than copying a lot size from another pair.']]],
  'margin': ['Forex Margin and Leverage Calculator', 'Estimate required margin, used margin and remaining room from position notional, leverage and your account assumptions.', 'Traders checking collateral requirements separately from stop-loss risk.', 'Compare the new position’s required collateral with existing used margin and account equity. The result helps distinguish the order size a margin rule permits from the loss budget a trading plan permits.', [['Is required margin the maximum amount I can lose?', 'No. Margin is collateral. Price losses can exceed the initial margin, and a broker may close a position under its own maintenance rules.'], ['Why might my broker show a different margin figure?', 'Brokers can use different contract sizes, conversion rates, tiered leverage and instrument-specific requirements. Match those inputs and check the broker’s current specification.']]],
  'pip': ['Forex Pip Value and Price Move Calculator', 'Calculate pip value in account currency and compare the cash effect of an entered forex price move.', 'Forex traders translating pips into the currency used by their account.', 'Use pip value to connect a chart distance with money. Check whether the platform displays full pips, fractional pips or another point convention before applying the result to position sizing.', [['Is a pip the last decimal on my trading platform?', 'Not necessarily. Many platforms quote fractional pips. The pip size used in the calculation must match the currency pair and contract convention.'], ['Does a 25-pip move have the same cash value for every position?', 'No. Cash value changes with units, pip size and account-currency conversion. Doubling the units doubles the modeled value of the same move before costs.']]],
  'risk-reward': ['Risk Reward Ratio and Trade Target Calculator', 'Compare entry, stop and target prices, reward-to-risk ratios and optional win-rate assumptions before recording a trade plan.', 'Traders comparing exit plans without changing the underlying loss budget.', 'Use the price-distance ratio to describe a plan, then examine costs and the frequency with which similar plans reached their exits. A neat ratio is useful notation, but it is only one part of an outcome model.', [['Is a 3:1 reward-to-risk ratio automatically profitable?', 'No. Profitability also depends on the frequency of wins and losses, realized exit prices and costs. The target distance alone does not establish a positive expectancy.'], ['Can I compare long and short trades?', 'Yes. Place the stop on the appropriate side of entry and the target on the other side. Review the detected direction before interpreting the price distances.']]],
  'atr-stop': ['ATR Stop Loss Distance and Position Size Calculator', 'Compare ATR stop distances and optional position sizes using your volatility, direction and risk assumptions.', 'Traders studying how a volatility assumption changes stop distance and position size.', 'Keep the ATR timeframe aligned with the plan being studied. When the loss budget is fixed, a wider stop usually requires a smaller position; it does not create extra room in the budget.', [['Does ATR tell me where price will reverse?', 'No. ATR describes a historical range statistic. An ATR multiple is a way to compare distances, not a forecast or evidence of support and resistance.'], ['What happens to position size when I increase the ATR multiple?', 'With the same loss budget and contract assumptions, the larger stop distance reduces the calculated quantity. Check rounding and the permitted order increment.']]],
  'breakeven': ['Forex Break-Even Price Calculator with Trading Costs', 'Estimate forex break-even price after entered spread and commission, and compare net results for different pip moves.', 'Forex traders checking how explicit dealing costs change a price target.', 'Use the cost-adjusted break-even price to separate a favorable market move from a profitable net result. Keep the commission basis consistent: a round-trip cost differs from a per-side charge.', [['Which costs are included in the break-even price?', 'The result includes the spread and commission you enter. Financing, borrowing charges, taxes and other venue costs are not automatically retrieved.'], ['Can a trade move in my favor and still lose money?', 'Yes. A favorable move smaller than the modeled spread and commission leaves a negative net result. The example move table makes that difference visible.']]],
  'compound': ['Compound Interest Calculator with Contributions and Goals', 'Model compound growth, recurring contributions, a savings goal and optional inflation using your own assumptions.', 'People comparing savings arithmetic or hypothetical growth scenarios over time.', 'Start with the contribution schedule you can describe, then vary the assumed rate rather than treating one smooth curve as a forecast. Compare nominal balances with the optional inflation-adjusted result on the same time horizon.', [['Are the growth results forecasts?', 'No. The calculator applies your chosen rate and contribution assumptions. Actual investment returns can vary and include losses, fees and tax.'], ['How should I compare a savings goal with inflation?', 'Use a consistent date and purchasing-power basis. A future nominal target and a target expressed in today’s money are different amounts when the assumed inflation rate is positive.']]],
  'correlation': ['Return Correlation and Rolling Correlation Calculator', 'Compare paired return series, sample coverage and rolling correlation to understand how assets moved together.', 'Researchers checking diversification assumptions in historical return samples.', 'Align observations by date and frequency before calculating. Review the number of valid pairs and the stability across windows; a single full-period coefficient can hide changes during the sample.', [['Should I compare prices or returns?', 'This tool is intended for paired return series. Similar price levels do not establish a relationship between percentage changes. Use matching dates and return conventions.'], ['Why can correlation be unavailable?', 'A coefficient is undefined when one series has no variation or when there are too few usable paired observations. Missing values should not be replaced with invented returns.']]],
  'crypto': ['Crypto Profit and Loss Calculator with Fees', 'Estimate spot crypto profit, net loss, target exit price and optional stop risk using entered prices and trading fees.', 'People modeling a simple crypto purchase and sale with explicit fee assumptions.', 'Enter a price and quantity basis that refers to the same asset and venue. Compare gross profit with net profit after both transaction fees before using the target-price or stop-price scenario.', [['Does this calculator model perpetual futures liquidation?', 'No. The basic profit model is a simple position with entered fees. Perpetual funding, margin tiers and liquidation need a separate derivative model.'], ['Why is net profit lower than the price move suggests?', 'Fees can apply when entering and exiting. The calculator subtracts the modeled costs; different fee rates or order types can change the result.']]],
  'currency': ['Manual Currency Conversion and Exchange Rate Calculator', 'Convert amounts using an entered exchange rate, inspect its direction and compare a quoted conversion with a reference.', 'People checking conversion arithmetic with a rate supplied by their own bank, broker or reference source.', 'Write the rate as units of destination currency per one source unit. If a provider quotes the reverse direction, invert it before comparing results. The fixed examples illustrate arithmetic and are not current executable quotes.', [['Does the page provide a live executable exchange rate?', 'No. Use a rate you have checked with your chosen provider. Example rates do not establish the price available for a real conversion.'], ['Why does reversing a conversion require a different rate?', 'If one euro is 1.10 dollars, one dollar is 1 divided by 1.10 euros. Reusing 1.10 in the opposite direction changes the meaning of the calculation.']]],
  'fibonacci': ['Fibonacci Retracement and Extension Level Calculator', 'Calculate Fibonacci retracement and extension prices from a defined swing high, swing low and direction.', 'Traders documenting a consistent set of swing reference levels.', 'Choose the swing before examining the calculated levels. Recording the high, low and direction makes the reference reproducible and avoids silently changing the setup after seeing the result.', [['Why do my levels differ from another chart?', 'The chosen swing endpoints, direction and percentage conventions may differ. Match the same high and low before comparing the levels.'], ['Do Fibonacci levels guarantee a reversal?', 'No. They are arithmetic reference levels. Price can pass through any level, so they do not establish a trade or a loss limit.']]],
  'pivot': ['Pivot Point Support and Resistance Calculator', 'Calculate Standard, Fibonacci, Woodie and Camarilla pivot levels from the same completed session’s high, low and close.', 'Traders comparing reproducible session-based price reference methods.', 'Record the provider’s session boundary with the prices. Two charts can legitimately produce different pivots when their daily candles close at different times.', [['Which prices belong in a daily pivot calculation?', 'Use the high, low and close from one completed session. Mixing the current session’s high with the previous close changes the intended calculation.'], ['Why do the pivot methods give different levels?', 'They use different weights and range multiples. Compare methods as separate conventions rather than treating their disagreement as a data error.']]],
  'options': ['Options Payoff and Expiration Profit Calculator', 'Model call or put expiration profit and loss, break-even price and payoff scenarios from strike, premium and contract quantity.', 'Options learners comparing expiration outcomes for a stated contract position.', 'Distinguish the option premium from the underlying price and check the contract multiplier. The expiration payoff diagram answers a different question from the option’s market value before expiration.', [['Does this calculate an option’s current market price?', 'No. The payoff is modeled at expiration. Before expiration, time value and implied volatility can change the option price.'], ['Are exercise and assignment costs fully modeled?', 'No. The simple payoff model does not determine assignment, settlement, liquidity or every fee. Review the specific contract and position obligations separately.']]],
  'debt-payoff': ['Debt Payoff and Extra Payment Calculator', 'Compare payoff timing and interest using your balance, annual rate, recurring payment and extra-payment assumptions.', 'People comparing repayment arithmetic with a lender’s actual terms.', 'Keep the interest period and payment frequency consistent, then compare the base schedule with an extra-payment scenario. Use the lender’s own statement to check fees, rate changes and the treatment of additional payments.', [['Why might the balance fail to decrease?', 'If a payment does not cover the interest added in the modeled period, principal may not fall. A payoff date cannot be assumed for that schedule.'], ['Will the result exactly match my lender?', 'Not always. Daily interest, payment dates, fees and variable rates can differ from this simplified model. Compare the assumptions with the loan agreement.']]],
  'stock': ['Stock Position Size and Share Risk Calculator', 'Calculate share quantity from entry, stop and risk budget, then compare capital requirements and planned exit scenarios.', 'Stock traders translating a fixed cash risk budget into a share quantity.', 'Treat risk-sized shares and affordable shares as separate constraints. Compare the loss at the stop with the capital required to buy the position, and round down when only whole shares are available.', [['Does a stop order fix my loss at the displayed amount?', 'No. A gap or execution slippage can produce a worse exit price. The calculation describes the entered stop distance rather than a guaranteed fill.'], ['Why compare position value with the risk budget?', 'A small entry-to-stop distance can permit a large quantity mathematically. The cash or margin needed for that quantity may exceed what is available.']]],
  'forex': ['Forex Trade Planning Calculators', 'Plan a forex trade in order: pip value, stop distance, position size, risk-reward and margin requirements.', 'Forex learners organizing the separate calculations behind one hypothetical trade.', 'Begin with the contract and account currency, then calculate pip value and risk-sized quantity. Check margin only after the position is defined, because available leverage does not decide the appropriate risk budget.', [['Are pip value and margin the same calculation?', 'No. Pip value measures the cash effect of a price increment. Margin estimates collateral required for the position under a leverage assumption.'], ['Which tool should I use first?', 'Confirm the contract and currency conversion, then use Pip Value and Position Size. Risk/Reward and Margin answer the next questions about exits and collateral.']]],
  'liquidation-guard': ['Liquidation Risk and Leverage Scenario Calculator', 'Compare estimated liquidation conditions and leveraged price-move scenarios using explicit collateral and margin assumptions.', 'People studying how leverage changes the distance between an entry and a modeled liquidation boundary.', 'Compare the estimated liquidation boundary with the separate stop plan and the venue’s displayed value. Treat differences as a reason to review the contract model, not as spare risk capacity.', [['Why can the exchange show a different liquidation price?', 'Mark-price rules, cross margin, maintenance tiers, funding and inverse contracts can differ from the simplified assumptions entered here.'], ['Does a stop before liquidation remove liquidation risk?', 'No. A stop can slip or fail to fill as intended during a gap or liquidity event. Its modeled position relative to liquidation is not a guarantee.']]],
  'calendar-alerts': ['Economic Event Reminder Planner', 'Plan reminders for dated economic releases, check timezone assumptions and export a calendar event where available.', 'People preparing a research routine around a scheduled economic release.', 'A reminder is useful only if the original date, timezone and publisher are correct. Check the lead time against your preparation task and revisit rescheduled releases rather than relying on an old reminder.', [['Will reminders arrive if my browser is closed?', 'Browser notification behavior depends on permission and whether the page remains active. Use an exported calendar event in your own calendar when you need a separate reminder workflow.'], ['Can a release move after I save a reminder?', 'Yes. Schedules can change. Confirm the date and time with the release publisher before relying on a saved reminder.']]],
  'economic-calendar': ['Economic Calendar for Releases and Central Bank Events', 'Review economic release schedules in your local timezone and compare countries, reported values and source context.', 'Market researchers organizing release times before interpreting price reactions.', 'Check the event’s period and units before comparing actual, forecast or prior values. An annual growth rate, a monthly change and a revision answer different questions even when their labels sound similar.', [['Which timezone should I use for a release?', 'The calendar displays releases in your local timezone. Check that your device timezone is correct and compare important events with the publisher’s stated release time.'], ['Is the first reported value always final?', 'No. Many economic series are revised. Keep the release date and observation period with the value, and check revisions before comparing historical surprises.']]],
  'market-hours': ['Stock Market Hours and Forex Trading Sessions', 'Check exchange sessions, indicative forex hours and timezone overlap before planning market research or a trading session.', 'People coordinating a routine across venues and local timezones.', 'Choose the exchange or currency session that matches the instrument. A general market-open label does not describe every derivative, broker maintenance window or holiday exception.', [['Why does the London–New York overlap change?', 'The UK and US can change daylight-saving time on different dates. Compare actual dated local times during those transition weeks.'], ['Does an open session mean every instrument is tradable?', 'No. Individual products, brokers, holidays and extraordinary closures can have different schedules. Check the venue-specific information.']]],
  'market-holidays': ['Stock Market Holiday and Early Close Calendar', 'Review exchange-specific market holidays and early closes with date, timezone and source context.', 'People planning around a particular exchange’s annual schedule.', 'Identify the exchange first, then distinguish a full closure from a shortened session. Currency activity or another exchange staying open does not imply normal liquidity in the affected market.', [['Is a public holiday always a stock market holiday?', 'No. Holiday observance differs by exchange and jurisdiction. Use the exchange’s own calendar for the instrument you need.'], ['Can I treat an early close as a normal trading day?', 'No. A shorter session changes deadlines and may affect liquidity. Check the local closing time and any product-specific exceptions.']]],
  'interest-rates': ['Central Bank Policy Rate Comparison', 'Compare policy rate definitions, effective dates and central bank sources before studying rate differentials.', 'Macro and forex researchers comparing monetary-policy observations.', 'Read a target range as a range, not an invented single rate. Keep the effective date visible and distinguish the policy instrument from a deposit rate or the financing charge on a trading account.', [['What is the difference between basis points and percentage points?', 'One basis point is 0.01 percentage point. A move from 4.00% to 4.25% is 25 basis points, or 0.25 percentage point.'], ['Does a central bank policy rate equal my borrowing cost?', 'No. Banks and brokers apply their own products, spreads and terms. A policy comparison does not quote an available loan or deposit.']]],
  'economic-indicators-heatmap': ['GDP, Inflation and Unemployment Comparison', 'Compare economic indicators by country while keeping the observation year, definition and source visible.', 'People studying macroeconomic context across countries.', 'Use the same frequency and definition when comparing cells. A recent chart update does not mean every underlying observation refers to the current month or year.', [['Why can countries show different observation dates?', 'Publishers release and revise series on different schedules. The date attached to each value matters more than a shared page-update date.'], ['Does a favorable heatmap color predict an investment return?', 'No. Color summarizes a selected observation. It does not evaluate asset prices, exchange rates or future returns.']]],
  'recent-topics-discussed': ['Macro and Trading Research Topic Guide', 'Turn economic and market topics into sourced research questions with dates, assumptions and follow-up tools.', 'Researchers building a reading plan rather than following an unsupported trade signal.', 'Write down what the source reports, what you infer and what would change your view. Linking a topic to a release calendar or relevant symbol news makes the next research step specific.', [['Is a listed topic a recommendation to trade?', 'No. A topic is a prompt for research. Check the underlying source, publication date and competing explanations.'], ['How can I make a topic useful for a journal?', 'Record the question, evidence available at the time and a review date. Keep later interpretation separate from what was known before the event.']]],
  'symbol-news': ['Stock Symbol and Market News Search', 'Find reporting for a market symbol, review source timestamps and open related market context.', 'People researching a company or instrument behind a ticker.', 'Confirm the symbol’s exchange and instrument context before interpreting a headline. A company name, currency abbreviation or reused ticker can refer to a different subject.', [['Does no result mean there is no material news?', 'No. Provider coverage, connectivity and symbol matching can limit results. Check primary announcements when the absence of news matters.'], ['How should I compare a headline with a price move?', 'Keep the story’s publication time, the market session and any revisions together. A later article can explain a move without proving what caused it.']]]
};
const toolNames = {'position-size':['Position size'],'margin':['Margin & leverage'],'pip':['Pip value'],'risk-reward':['Risk / reward'],'atr-stop':['ATR stop distance'],'crypto':['Crypto profit & loss'],'stock':['Stock position size'],'options':['Options payoff'],'compound':['Compound growth'],'currency':['Currency conversion'],'fibonacci':['Fibonacci levels'],'breakeven':['Break-even price'],'debt-payoff':['Debt payoff'],'economic-calendar':['Economic calendar'],'market-hours':['Market hours & holidays'],'symbol-news':['Symbol news'],'correlation':['Return correlation']};
const aliases = {'profit-loss':'stock','options-payoff':'debt-payoff','heatmap':'research-heatmap'};
for (const [slug, row] of Object.entries(toolDetails)) {
  const guide=toolGuides[slug];
  add({file:'tools/'+slug+'.html', h1:row[0], description:row[1], audience:row[2], catalogNames:toolNames[slug]||[],
    primaryKeyword:row[0].toLowerCase(), secondaryKeywords:(toolNames[slug]?.[0]&&keywords[toolNames[slug][0]]?.secondaryKeywords)||[],
    image:['economic-calendar','market-hours','market-holidays','calendar-alerts','interest-rates','economic-indicators-heatmap'].includes(slug)?'calendar':'tools',
    sections:[section('When to use this tool',row[3])], faq:row[4].map(x=>qa(...x)),
    related:guide[5].map(id=>'/tools/'+(aliases[id]||id))});
}
// Further curated groups are appended below. The engine consumes this live registry.
const landingByName = {'My workspace':'/tools/saved-research-workspace','Finance World':'/','My accounts':'/tools/trading-account-analytics','Trading Journal':'/tools/trading-journal','Your News':'/news/personalized-financial-news','Advertising & partnerships':'/partnerships'};
function strategies() {
  return catalog.flatMap(group=>group.items.map(item=>{
    const href=clean(item.href), external=/^https?:/.test(href), landingUrl=landingByName[item.name]||href.split('?')[0];
    const p=products.find(p=>(p.catalogNames||[]).includes(item.name));
    return {name:item.name,href,landingUrl,eligibility:external?'external-canonical':p?'public-product':'public-information',
      reason:external?'The product owns a separate public website; retain its canonical destination and availability.':landingByName[item.name]?'Use a public explanation while preserving the existing functional or account destination.':'Preserve the established public URL and improve its unique page content.',
      ...(p?{primaryKeyword:p.primaryKeyword,secondaryKeywords:p.secondaryKeywords,intent:p.intent}:keywords[item.name]||{}),status:p?.availability||item.status||'information',metrics:metricsFor(p||keywords[item.name])};
  }));
}
module.exports = {products, get catalogStrategies(){return strategies();}};

const proFaq = {
 analytics:[['Is expectancy a forecast of my next trade?','No. Here it is average recorded realized P/L per trade. The sample, missing trades and accounting choices affect it.'],['Why is profit factor unavailable when there are no losses?','The denominator is total losing P/L. With no recorded losses the ratio is undefined; displaying an invented large number would be misleading.']],
 risk:[['How is this different from forex lot sizing?','The planner uses your explicit contract multiplier and quote-to-account conversion to calculate position units. You must translate those units to the actual broker contract and permitted increment.'],['Does the risk budget include all trading costs?','The simple model excludes fees, slippage, gaps and broker margin rules. Allow for those separately before interpreting modeled stop risk.']],
 scenarios:[['What changes between the four scenarios?','The risk budget is multiplied by 0.5, 1, 1.5 and 2. Entry, stop, target and contract assumptions stay fixed, so position units and modeled money outcomes scale together.'],['Does a larger scenario improve the reward-to-risk ratio?','No. With the same entry, stop and target, the price-based ratio stays the same. A larger size increases both modeled gains and losses.']],
 review:[['What does a 60% completion score mean?','Three of the five process checks are marked complete. It does not measure the quality of a strategy, verify the actions or predict profitability.'],['What should I write in a review note?','Record the original thesis, evidence available before the trade, execution differences and a specific lesson. Separate the decision process from the eventual profit or loss.']],
 export:[['Is this CSV a broker statement or tax report?','No. It exports the dated Journal records returned by your account, including the values and notes you entered. It does not independently verify execution or tax treatment.'],['Which columns are exported?','The export contains Date, Symbol, Session, Realized P/L and Notes from up to 1,000 returned dated trades. Entry, stop and target are not columns in this export.']],
 watchlist:[['Does this watchlist stream prices or send alerts?','No. This Pro tool organizes symbols and notes and links to symbol news. Use the separate research price-alert tool for supported browser crossing alerts.'],['What happens when I enter the same symbol twice?','The list normalizes symbols to uppercase and removes duplicates. Add exchange or instrument context to notes when a ticker could be ambiguous.']],
 portfolio:[['Is this stress test value at risk?','No. It applies one parallel percentage shock to signed position values. It does not estimate probabilities, correlations or a statistical loss quantile.'],['Why can net exposure be small while gross exposure is large?','Long and short signed values can offset in the net total. Gross exposure adds their absolute values and shows the size of both sides without that cancellation.']],
 simulation:[['Are the simulated percentiles confidence guarantees?','No. They describe 500 paths generated from the win rate, payoff and risk assumptions you enter. Actual trading can have dependent outcomes, changing conditions and unmodeled costs.'],['Why can I repeat a result with the same inputs?','A fixed random seed makes comparisons repeatable. Repeatability is useful for comparing assumptions, but it is not evidence that the assumptions will hold.']]
};
const proPrimary={analytics:'trading journal analytics',risk:'position risk planner',scenarios:'trading risk scenario comparison',review:'trading process review checklist',export:'trading journal CSV export',watchlist:'trading research watchlists',portfolio:'portfolio stress test calculator',simulation:'Monte Carlo trading drawdown simulator'};
for(const [key,[name,tier,description,href]] of Object.entries(proCatalog)) {
 const g=proGuides[key];
 add({file:href.replace(/^\//,'')+'.html',h1:g.title,description:g.intro,name,catalogNames:[name],primaryKeyword:proPrimary[key],
   availability:'paid',category:'Pro',image:'pro',featureUrl:'/pro?tool='+key+'#workbench',audience:key==='analytics'||key==='export'?'Traders reviewing their own saved Journal records.':'Traders comparing explicit inputs and saving named research workspaces.',
   sections:[section('Access and scope',`${name} is included in the ${tier} plan. The explanation and worked example are public; running the account workspace and saving its results require the applicable signed-in access. ${g.limitations}`)],
   related:g.related.map(id=>'/tools/'+(aliases[id]||id)),faq:proFaq[key].map(x=>qa(...x))});
}
add({file:'tools/trading-journal.html',h1:'Free Trading Journal for Trade Records and Review',description:'Record trades, planned prices, realized results and review notes. Read the public example, then use a free account to save your journal.',catalogNames:['Trading Journal'],primaryKeyword:'free online trading journal',availability:'free-account',category:'Journal',image:'journal',featureUrl:'/journal',audience:'Traders who want a dated record of their plan, actual result and review notes.',sections:[section('Choose the journal before advanced analysis','Start with complete trade records in one account currency. Optional Journal intelligence and CSV export are separate Pro products; neither is required to read this guide or use the free journal recording workflow.')],related:['/tools/journal-analytics','/tools/journal-export','/tools/trading-process-review'],faq:[qa('Do I need to pay to save trades?','A free FYNX account supports the Journal record and sync workflow. Separate Pro products provide additional analytics and CSV export.'),qa('Should I enter planned profit or the actual result?','Record actual realized P/L using a consistent accounting basis. Entry, stop and target document the plan; they do not replace the closed trade’s result.')]});

const research = [
 ['company-financials','Company Financial Statements and SEC Filing Research','Read annual revenue, earnings and cash flow from SEC company facts, compare periods and open the original filings.','Investors and researchers checking reported company facts.',
  'Search a company name or ticker, confirm the issuer and select a reported annual period. Compare the units, fiscal year and original filing before treating two values as comparable.',
  'For a company reporting revenue of 100 and net income of 8 in the same currency and period, net margin is 8%. That arithmetic does not explain whether a one-time item caused the result; the filing notes supply that context.',
  [['Why can a financial value be missing?','Issuers use different tags, reporting periods and units. An unsupported or unavailable fact remains missing rather than being estimated.'],['Are these company forecasts?','No. The tool presents reported annual facts from supported SEC filings. Later filings may revise earlier observations.']],['/tools/company-screener','/tools/financial-research-assistant','/tools/symbol-news']],
 ['company-screener','Company Screener for Revenue, Margin and Cash Flow','Filter companies you select by annual revenue, net margin, positive earnings and operating cash flow from SEC facts.','Researchers narrowing a selected list of companies with explicit financial criteria.',
  'Add companies from Company financials, define the revenue and margin thresholds, and run the screen. Review the periods used for each company before comparing the passing list.',
  'A revenue threshold can remove companies that are too small for a particular research question; a positive cash-flow filter asks a different question from positive net income. Passing both is a starting point for reading the filings.',
  [['Does this scan every listed stock?','No. It filters up to 30 companies that you select. It does not promise a market-wide stock universe.'],['Is a passing company a buy recommendation?','No. The result only indicates that available reported facts meet your filters. Valuation, business risks and missing information still require research.']],['/tools/company-financials','/tools/research-heatmap','/tools/financial-research-assistant']],
 ['research-heatmap','Stock, ETF, Crypto and Forex Market Heatmap','Compare percentage changes across market groups or a watchlist with equal-size tiles and quote timestamps.','Researchers taking a first look at cross-market moves.',
  'Choose a group or watchlist, sort the tiles and inspect the timestamp for the instruments being compared. Open the underlying instrument to investigate the move instead of treating tile color as an explanation.',
  'A stock’s previous-close change and a crypto asset’s rolling 24-hour change use different windows. Their colors can be displayed together, but their intervals should remain part of the interpretation.',
  [['Does tile area represent market capitalization?','No. This heatmap uses equal-size tiles. Color represents the displayed percentage change.'],['Are every asset’s percentages measured over the same interval?','No. Stocks, ETFs and FX use the previous close, while crypto uses a 24-hour change. Check timestamps and the market group.']],['/tools/correlation','/tools/symbol-news','/tools/research-watchlists']],
 ['financial-research-assistant','Company Research Assistant with Sourced Financial Briefs','Prepare a company research brief from SEC financial facts, with optional browser-supported on-device AI.','Readers organizing reported company facts into questions for further research.',
  'Select the issuer in Company financials and prepare a brief from its reported facts. Review the numbers and filing links before using the summary in a research note.',
  'If revenue rose while operating cash flow fell, record both observations and inspect the filing for working-capital or timing explanations. The brief organizes those facts; it does not establish the cause.',
  [['Do I need a paid AI account for the standard brief?','No. The standard sourced brief works without a paid AI account. Optional on-device AI depends on browser support and may require a model download.'],['Can I rely on the summary instead of the filing?','The original filing is the source for the reported figures. Check periods, definitions and notes there, especially when a summary leaves out context.']],['/tools/company-financials','/tools/company-screener','/tools/trading-process-review']],
 ['strategy-backtester','Moving Average Crossover Strategy Backtester','Test a long-only moving average crossover on historical daily prices or your CSV with explicit commission and slippage.','Researchers learning how execution assumptions affect a simple historical strategy.',
  'Choose the series, fast and slow windows, then enter cost assumptions. Review the trades, time range and missing-data notices alongside the equity path.',
  'A crossover signal observed at a daily close is filled at the next open in this model. A gap between those prices changes the result; assigning the earlier close to every fill would answer a different question.',
  [['Which strategy and fill rules are tested?','The tool tests a long-only moving average crossover, using next-open fills, fractional positions, entry and exit costs, and a final position close.'],['Does a strong backtest establish future performance?','No. Historical selection, parameters, transaction costs and changing market conditions can affect the outcome. The result is a hypothetical simulation.']],['/quant-analyst','/tools/drawdown-simulator','/tools/portfolio-stress-test']],
 ['portfolio-tracker','Manual Portfolio Tracker and Position Valuation','Track entered positions and cash with indicative USD marks, visible quote times and guest or signed-in storage.','People maintaining a manual research portfolio without a broker feed.',
  'Enter units, average cost and cash, then refresh marks and inspect each quote’s observation time. Missing marks leave the total explicitly incomplete rather than valuing the position at zero.',
  'For ten units marked at $50 with an average cost of $45, marked value is $500 and unrealized P/L is $50 before fees and other cash flows. This calculation does not reconstruct realized trades or dividends.',
  [['Does this connect to my broker or place orders?','No. Positions and cash are entered manually. Public quotes are indicative, and trading actions are outside this tool.'],['Where are my portfolio records saved?','Guest records stay in the browser. Signed-in supported holdings and cash use the shared account workspace. Check the storage-status message and keep an export when you need a separate backup.']],['/tools/portfolio-stress-test','/tools/correlation','/tools/saved-research-workspace']],
 ['price-alerts','Browser Price and Percentage Crossing Alerts','Set one-time crossing alerts for a watchlist while the page is open and visible, with timestamps and notification controls.','Researchers monitoring a specified threshold during an active browser session.',
  'Choose a symbol, threshold and direction. The first valid quote establishes a baseline; a later fresh quote must cross the boundary before the one-time alert triggers.',
  'If the baseline is 99 and the threshold is 100, a later valid quote at 101 crosses upward. Opening the page for the first time with a quote already at 101 does not establish that an observed crossing occurred.',
  [['Will these alerts run when the tab is closed?','No. This tool checks approximately once a minute while the page is visible. Browser notification permission does not turn it into an always-on background service.'],['Why did the first price above my threshold not trigger an alert?','The first valid observation establishes the baseline. A later fresh observation must cross the threshold in the selected direction.']],['/tools/research-watchlists','/tools/symbol-news','/tools/calendar-alerts']]
];
for(const [slug,h1,description,audience,how,example,faq,related] of research) add({file:'tools/'+slug+'.html',h1,description,audience,category:'Research',image:'research',catalogNames:slug==='research-heatmap'?['Market heatmap']:[],sections:[section('How to use this research tool',how),section('Interpret the result',example)],faq:faq.map(x=>qa(...x)),related,sources:['company-financials','company-screener','financial-research-assistant'].includes(slug)?[source('https://www.sec.gov/search-filings/edgar-application-programming-interfaces','SEC EDGAR company facts and filing data')]:[source('/tools/research-desk','FYNX Research Desk methodology and storage controls')]});

const apiDetails = [
 ['risk','Forex Risk Calculation API','Integrate position sizing, pip value, margin, break-even, risk-reward and ATR stop calculations using explicit contract metadata.',['Risk API'],'free-account','Developers adding transparent forex risk arithmetic to their applications.',
  'Use the developer beta with caller-supplied prices, contract units, account currency and conversion rates. Validate these inputs before sending them; the API does not discover a broker’s contract specification or cap an executed loss.',
  [['Does the Risk API retrieve broker prices or contract specifications?','No. The caller supplies the contract and conversion basis. Unknown metadata should not be guessed from a symbol name.'],['Why does the position-size example round 0.3333 lots down to 0.33?','The example uses a 0.01-lot step. Flooring keeps the modeled quantity within the supplied risk budget; rounding up would exceed it.']],['/tools/position-size','/api/pre-trade','/api/docs']],
 ['indicators','Technical Indicators and Screening API','Calculate SMA, EMA, RSI, MACD, Bollinger Bands, ATR, stochastic, VWAP and screens from your own price or OHLCV series.',['Indicators & Screening API'],'free-account','Developers calculating technical indicators from series they already control.',
  'Send ordered observations and preserve their timestamps in your application. Outputs align with the supplied series, including null warm-up positions. Handle those missing early values explicitly before running a screen or chart.',
  [['Does the Indicators API include a market-data feed?','No. It calculates from the prices and candles you send. Your application is responsible for the source, sequence and meaning of those observations.'],['Why are the first indicator values null?','Many indicators need a complete initial window or smoothing seed. Null warm-up values preserve alignment instead of fabricating an early result.']],['/api/docs','/tools/strategy-backtester','/api/portfolio']],
 ['markets','Market Hours, Holidays and Forex Sessions API','Query supported exchange status, next opens and closes, holidays and forex sessions with timezone-aware schedule coverage.',['Market Hours & Holidays API'],'free-account','Developers adding scheduled market status and calendar context to applications.',
  'Choose the exchange and timestamp, then read both the status and calendar coverage. Regular cash-equity schedules are distinct from extended hours, auctions and unexpected closures. An unknown response is a coverage boundary that the client should display.',
  [['Which exchanges are documented?', 'The public API documents NYSE, Nasdaq, LSE, TSX, TSXV, HKEX and TSE. Review the exchanges endpoint and published calendar coverage before planning an integration.'],['Why can a schedule return unknown?', 'A requested date can fall outside published coverage. Unknown avoids claiming the market is open when the service lacks a supported calendar.']],['/tools/market-hours','/tools/market-holidays','/api/docs']],
 ['portfolio','Portfolio Performance, Drawdown and Exposure API','Calculate performance statistics, equity drawdown and signed position exposure from caller-supplied trades and histories.',['Portfolio Analytics API'],'free-account','Developers presenting metrics from a defined trade, equity or position dataset.',
  'Specify the account currency, chronological equity series and any annualization basis. Check warnings and null statistics before displaying a ratio; a small sample or missing loss denominator can make a number unavailable.',
  [['Does this API synchronize brokerage accounts?', 'No. It processes the trades, equity points and positions supplied by the caller. Broker connectivity and data reconciliation are separate concerns.'],['Is a portfolio with small net exposure necessarily low risk?', 'No. Long and short values may cancel in net exposure while gross exposure remains large. Review concentration and the underlying instruments as well.']],['/tools/portfolio-stress-test','/tools/portfolio-tracker','/api/docs']],
 ['prop-firm','Prop Firm Rules and Drawdown Evaluation API','Evaluate submitted account events against versioned daily-loss, maximum-loss and eligibility rules with an audit trail.',['Prop Firm Rules API'],'free-account','Developers modeling evaluation rules from explicit account-event histories.',
  'Pin the rule version, create the phase account, then submit events in order with stable retry identifiers. Preserve the returned coverage and reason for each decision. A missing boundary observation prevents a definitive claim about that interval.',
  [['Does eligible mean a payout or funding is approved?', 'No. Eligibility is a result under submitted data and configured rules. Payout approval, funding and broker reconciliation are outside this API’s beta behavior.'],['Can a retry change an earlier account result?', 'An identical retry returns the original result. A conflicting or out-of-order event is rejected rather than silently rewriting the ledger.']],['/api/docs','/tools/trading-account-analytics','/api/pre-trade']],
 ['finance','Finance Calculation API for Growth, Loans and Returns','Preview compound growth, loan payment, CAGR, Kelly, drawdown recovery, trade P/L and real-return endpoints. ',[],'developer-preview','Developers reviewing planned decimal finance calculations before capability activation.',
  'These endpoints are documented in preview and remain unavailable until the service advertises the finance capability. Review request units and the example outputs now; do not build a production dependency on an inactive scope.',
  [['Are the Finance Tools endpoints active for every API key?', 'No. The current public product is preview with activation pending. After activation, a key must include the finance:calculate scope.'],['Is a modeled compound return an investment forecast?', 'No. It is arithmetic using the rate and schedule sent by the caller. Market uncertainty, fees and tax are not supplied automatically.']],['/tools/compound','/tools/debt-payoff','/api/docs']],
 ['options','Options Pricing, Greeks and Payoff API Preview','Review preview endpoints for European option pricing, Greeks, implied volatility, expiration payoff and expected-move models.',[],'developer-preview','Developers studying an explicit European-option model and payoff interface.',
  'Check the documented European exercise, continuous dividend yield and calendar-day assumptions before comparing a quote. A model price, risk-neutral probability and expiration payoff answer different questions and should be labeled separately.',
  [['Does the pricing model cover every option contract?', 'No. The documented pricing assumptions use European exercise and a continuous dividend yield. American exercise, discrete events and contract-specific settlement need separate treatment.'],['Can I call these endpoints with an existing Risk-only key?', 'No. Options is preview pending activation and requires its own options:calculate scope once supported. Existing explicitly scoped keys do not automatically gain a new product.']],['/tools/options','/api/docs','/learn/options-howto']],
 ['journal','Trade Journal Analytics API Preview','Review planned journal summary, trade breakdown and behavior-check endpoints using closed trades and explicit accounting inputs.',[],'developer-preview','Developers building descriptive trade-history reviews from supplied records.',
  'Separate recorded facts from labels applied by a rule. Timezone, fee treatment, risk amounts and trade completeness affect the statistics and behavior flags. A checklist or pattern score is not a diagnosis or an independent evaluation of a trader.',
  [['Does a behavior flag prove why someone traded?', 'No. The documented checks detect patterns in supplied timestamps, sizes and outcomes. They cannot establish intent or observe decisions missing from the records.'],['How does API access differ from the web Journal?', 'The web Journal is a user-facing account workflow. This API family is a separate developer preview that requires its advertised scope after activation.']],['/tools/trading-journal','/tools/journal-analytics','/api/docs']],
 ['strategy-lab','Monte Carlo and Trading Risk Simulation API Preview','Review preview Monte Carlo, risk-of-ruin and losing-streak endpoints with seeded runs and explicit outcome assumptions.',[],'developer-preview','Developers exploring distributions generated from assumed or resampled trade outcomes.',
  'Define what ruin means and inspect the entire simulated distribution. Seeded repeatability makes sensitivity comparisons possible, but the probability belongs to the specified model and input history rather than the unknown future.',
  [['Are simulation probabilities guarantees about future trading?', 'No. They are conditional on the independence, win-rate, payoff or resampled-history assumptions supplied. Real conditions can be materially different.'],['Is this the same product as the 500-path web Drawdown Simulator?', 'No. The web tool and developer API have separate interfaces and access. The API family is preview pending its simulation:calculate capability.']],['/tools/drawdown-simulator','/quant-analyst','/api/docs']],
 ['pre-trade','Pre-Trade Risk and Rule Check API Preview','Review planned position sizing and rule checks for trade risk, daily limits and caller-supplied scheduled events.',[],'developer-preview','Developers checking a hypothetical plan against rules chosen by their application.',
  'Send the contract’s account-currency value per price unit, lot step, trade plan and applicable rules. Include the relevant event schedule yourself. A pass means the supplied plan met those checks; it is not an instruction to execute or an assessment of suitability.',
  [['Does the Pre-Trade API send an order to my broker?', 'No. The documented endpoint evaluates caller-supplied plans and rules. It does not see a broker account or place orders.'],['Does a pass guarantee that a trade is safe?', 'No. It reflects the configured rules and submitted data. Missing events, incorrect contract values, execution gaps and unmodeled risks can change the real outcome.']],['/tools/position-risk-planner','/tools/economic-calendar','/api/risk']]
];
for(const [slug,h1,description,catalogNames,availability,audience,body,faq,related] of apiDetails) add({file:'api/'+slug+'.html',h1,description:description.trim(),catalogNames,availability,audience,category:'Developers',image:'api',sections:[section('Integration scope and interpretation',body)],faq:faq.map(x=>qa(...x)),related,sources:[source('/api/docs','FYNX API request contracts and examples'),source('/api/data-security','FYNX API data and key handling')]});

add({file:'financial-terminal.html',name:'FYNX Terminal',h1:'Multi-Asset Market Research Terminal',description:'Explore market charts, news, research and trading tools in FYNX Terminal. Learn the desk workflow, data limits and available account features.',catalogNames:['FYNX Terminal'],availability:'free',category:'Research',image:'terminal',featureUrl:'/terminal',audience:'People who want charts, market context and research tools in one configurable browser workspace.',sections:[
 section('What the Terminal brings together','FYNX Terminal organizes market research around desks for stocks, forex, bonds, crypto, funds, futures, indices, economy, options and commodities. It combines charts, headlines and specialized research views so that a question can move from a market overview to an instrument or tool. The browser workspace remains the place to interact; this guide explains how to use it before opening a desk.'),
 section('Start with a research question','Open the Terminal, select the market desk that matches your instrument, then choose a symbol. Review its quote timestamp and market context before opening a chart or related news. Move to the relevant analysis view with a specific question, such as whether a portfolio is concentrated or how a historical strategy behaves after costs. Save supported workspace preferences under your account when you want to return to the same setup.'),
 section('A practical example','For a hypothetical stock research session, start with the stock desk and the company symbol, read dated headlines, and inspect financial facts or filings where provided. Record the question in a watchlist or journal note. If you test a strategy, treat the historical result as a separate simulation with its own data period and assumptions; it does not convert the news story into a trade signal.'),
 section('Choose a focused tool when the task is smaller','A single forex sizing question is often easier in Position Size, while a company-filing question fits Research Desk. Terminal is useful when several views need to be consulted together. These destinations share the broader FYNX ecosystem but do not make every feature, usage allowance or account permission identical.'),
 section('Data, access and limits','Quotes and research depend on their displayed providers and timestamps; some results may be delayed, cached or unavailable. Account storage and advanced features can require sign-in and an eligible plan. Historical models and AI-assisted research need their own assumption checks. Terminal does not turn a calculated outcome into a guaranteed execution price, return or broker order.')],faq:[qa('Can I explore the Terminal before subscribing?','The Terminal offers a public/guest entry and account access. Some advanced tools and usage allowances depend on the active plan; check the feature’s access message and current plans.'),qa('Does opening the guide change my saved desk or layout?','No. This public guide is separate from the interactive Terminal. Use Open Terminal to return to the existing workspace and its saved controls.'),qa('Are charts and research all real-time execution data?','Do not assume that. Inspect the source and timestamp for the specific view. Indicative, delayed or historical information serves a different purpose from an executable broker quote.')],related:['/tools/research-desk','/calculator','/pro','/quant-analyst']});
landingByName['FYNX Terminal']='/financial-terminal';

add({file:'tools/saved-research-workspace.html',h1:'Saved Trading Research Workspace',description:'Organize account-linked research notes, watchlists, saved stories and manual portfolios while keeping private records behind sign-in.',catalogNames:['My workspace'],availability:'free-account',category:'Workspace',image:'accounts',featureUrl:'/workspace',audience:'Signed-in FYNX users organizing supported research records across their account.',sections:[
 section('A place to return to your research','My workspace brings supported saved records into one account area: stories, watchlists, research notes, manual portfolios and tool results. Its purpose is continuity. A saved record helps preserve what you entered or read, while the underlying tool remains responsible for its calculation, data source and current availability.'),
 section('How to build a useful record','Sign in to the intended account, open My workspace and choose the record category. Give each record a name that explains the question being researched. Use the originating tool when you need to rerun a calculation; renaming a saved result does not recalculate it. Check the sync status before assuming a change is available on another supported device.'),
 section('Example research routine','A watchlist could contain two company symbols and a note comparing their next earnings releases. Save the relevant source story, record the date and add a follow-up question. After the release, revisit the original note rather than replacing it with an account of what you now know. This creates a more useful history than a list of unexplained tickers.'),
 section('Privacy and storage boundaries','The public page describes the feature; your records stay in the signed-in workspace. Supported record types share account data, while individual tools can also have local browser state or import controls. Keep exported backups where offered and inspect error or read-only messages before assuming a write succeeded. This workspace does not establish broker execution or independently verify a saved result.')],faq:[qa('Are my notes or portfolios public search pages?','No. The account workspace and its saved data remain private and excluded from search indexing. This page contains only a feature explanation.'),qa('Will every local browser tool automatically appear here?','No. Only supported account record types participate. Some tools retain guest data locally or offer an explicit import; check the tool’s storage status and import controls.')],related:['/tools/research-watchlists','/tools/portfolio-tracker','/tools/trading-journal']});

add({file:'tools/trading-account-analytics.html',h1:'Trading Account Analytics and Statement Import',description:'Understand FYNX My Accounts, statement coverage and account analytics. Connections depend on the account service and supported providers.',catalogNames:['My accounts'],availability:'developer-preview',category:'Accounts',image:'accounts',featureUrl:'/profile/accounts/',audience:'Traders reviewing the provenance and completeness of their own account history.',sections:[
 section('What My Accounts is designed to show','My Accounts is the account-specific area for trading history, statement imports and performance views. Its value depends on the records available to the service: the account currency, timezone, starting balance, fees, open positions and history interval all affect interpretation. The public guide does not expose an account balance, credential or trade.'),
 section('Availability comes before connection','Account connections depend on the separate account service and the providers it enables. The catalog currently describes connections as pending. The presence of a provider name, import form or implementation does not prove that a connection is available for your account. Open My Accounts to read its current service message before preparing an import.'),
 section('Prepare a statement carefully','Keep an original copy of the exported statement. Confirm its account currency, timezone, date range and cost convention. When the import workflow is available, review its preview and coverage before confirming records. A partial export should remain labeled partial; it cannot reconstruct trades, equity observations or cash flows that were not supplied.'),
 section('Interpret an account metric with its coverage','A realized-profit total from closed trades differs from equity including open P/L. A declared starting balance differs from a verified historical balance observation. Compare like-for-like intervals and keep the source attached to the analysis. Evaluation-rule results also need the applicable rule version and boundary observations; they do not authorize a payout or establish compliance with an external firm’s full agreement.')],faq:[qa('Are broker connections available now?','The current catalog marks connections as pending. Actual availability is determined by the account service and enabled providers shown inside My Accounts.'),qa('Can an imported statement prove that no loss limit was crossed intraday?','Not by itself. A closed-trade statement may omit intraday equity movements. Any conclusion must remain limited to the supplied observations and rule definitions.')],related:['/tools/trading-journal','/api/prop-firm','/tools/portfolio-tracker']});

add({file:'news/personalized-financial-news.html',h1:'Personalized Financial News and Reading History',description:'Follow market topics, revisit reading history and organize saved financial stories in FYNX Your News without exposing account data.',catalogNames:['Your News'],availability:'free-account',category:'News',image:'news',featureUrl:'/news/your-news',audience:'Readers who want a repeatable research feed around selected financial interests.',sections:[
 section('Follow the subjects behind your research','Your News connects supported topics, regions, companies and reading records to a focused news workflow. Use it to return to an investigation, not to treat a personalized feed as a complete view of the market. Source attribution, publication time and the distinction between reporting and analysis remain important even when a story matches an interest.'),
 section('How to use the reader','Open Your News, choose relevant interests and inspect the returned stories. Read the FYNX brief, follow the original reporting when detail matters, and save a story you want to revisit. Check the account and sync state when expecting saved items or reading history on another supported device.'),
 section('Example: follow an earnings question','A reader researching a company might follow its symbol and the earnings topic, save an announcement and record what changed from the prior period. A later article may add interpretation; retain the publication dates so that the sequence is clear. A saved headline alone does not replace the original filing or release.'),
 section('Coverage and privacy','Personalization can narrow attention and provider coverage can be incomplete. A missing item does not establish that nothing relevant happened. Your reading history and saved account records stay in the private workflow; this public introduction contains no personalized recommendations or user history.')],faq:[qa('Does personalization make a story a trading recommendation?','No. Topic matching helps organize reading. It does not establish suitability, completeness or an expected price reaction.'),qa('Is my reading history visible to search engines?','No. The personalized workspace stays excluded from indexing. The public page explains the feature without publishing account records.')],related:['/news','/tools/symbol-news','/tools/research-watchlists']});

add({file:'partnerships.html',h1:'Financial Tools Advertising and Partnership Inquiries',description:'Contact FYNX about product partnerships, sponsorship and advertising. Share the proposed scope without assuming placement, audience size or approval.',catalogNames:['Advertising & partnerships'],availability:'information',category:'Company',image:'company',featureUrl:'/contact?topic=partnerships',audience:'Organizations with a concrete proposal related to financial tools, research or education.',sections:[
 section('Describe the proposed collaboration','Use the partnership inquiry route for sponsorship, advertising, product integration or an educational collaboration. Explain the organization, the audience you intend to serve and the proposed deliverable. A clear inquiry lets the team evaluate whether the idea belongs alongside the existing tools and research.'),
 section('Information that helps a review','Include a public website, contact details, a concise description of the product, the intended placement or integration, timing and any compensation or affiliate arrangement. Keep technical requirements separate from marketing claims. Do not send account passwords, private API keys or customer financial records through a general contact inquiry.'),
 section('Placement and commercial terms','An inquiry is not an accepted campaign or a guaranteed placement. Audience measurements, pricing, permitted formats, disclosures and responsibilities need to be established for the actual proposal. This page does not claim traffic volumes, conversion rates, sponsorship availability or an endorsement of a prospective partner.'),
 section('Keep product claims reviewable','Explain the service’s real availability and material restrictions. A waitlist should remain a waitlist, an illustrative calculation should not be presented as a guaranteed result, and a paid relationship needs a clear description. Supporting links help the team assess what can accurately be said to readers.')],faq:[qa('Does sending an inquiry reserve advertising space?','No. Scope, availability, terms and approval must be agreed for the specific proposal.'),qa('Where should customer support questions go?','Use the general Contact & support page for product assistance. The partnership route is intended for business proposals.')],related:['/about','/contact','/affiliate-disclosure']});

const hubs = [
 ['index.html','Financial Market Research and Trading Tools','Explore market research, financial news, trading calculators, lessons and account tools from the FYNX Finance World public directory.',['Finance World'],'information','Overview','home','People choosing the right starting point for a financial research task.',
  [['Choose a task before a workspace','Use calculators for a defined numerical question, research tools for source-backed investigation, and learning pages for concepts and practice. The public pages explain inputs and limitations before a private account workflow is needed.'],['From information to a recorded decision','For a hypothetical forex plan, read the relevant lesson, calculate pip value and position size, check the event calendar, and record the plan in a journal. Each step answers a separate question; linking them does not establish that a trade is appropriate.']],
  [['Which tools can I read without an account?','Public calculator pages, product guides, lessons and API documentation are available without opening private account data. Saving and syncing supported records requires sign-in.'],['Are all products currently available?','No. The directory distinguishes free tools, account features, paid products, developer previews, waitlists and paused purchases. Read the status on the specific product page.']],['/calculator','/tools/research-desk','/learn','/financial-terminal']],
 ['about.html','Financial Research, Trading Tools and Education at FYNX','Learn what FYNX Finance World provides, how its tools fit together and where to find product availability and support.',['About FYNX'],'information','Company','company','Readers checking the company and scope behind the tools.',
  [['Find the right product boundary','FYNX brings together tools for calculations, market research, learning and personal trading records. Each product has its own access, source and model boundaries. The public directory identifies the relevant destination so that an active calculator is not confused with a roadmap item or an account service.']],
  [['Where can I check a product’s availability?','Use its dedicated page and the product directory. Status labels distinguish active public tools, account requirements, paid features and products still in preview or on a waitlist.'],['Where should a product question go?','Use Contact & support and include the relevant page, what you expected and what happened. Avoid sending private credentials through a general inquiry.']],['/products','/contact','/founder']],
 ['founder.html','FYNX Founder and Product Background','Read the founder’s background and the product context behind FYNX Finance World.',['Meet the founder'],'information','Company','company','Readers looking for the named founder and the existing company story.',
  [['Connect the story with the product','Use this biography alongside the About page and public product directory to understand the context behind the tools. Current product pages describe the implemented capabilities and limits; the founder story is background rather than evidence of an investment result.']],
  [['Where can I see the current product range?','The product directory groups public tools, research, learning, account workflows and external FYNX products with their availability.'],['How can I contact FYNX?','Use the official Contact & support page for a product question or the partnerships page for a concrete business proposal.']],['/about','/contact','/partnerships']],
 ['contact.html','Financial Tools Support and FYNX Contact','Contact FYNX about a product question, account issue or website problem, and find the separate route for partnership inquiries.',['Contact & support'],'information','Company','company','Users who need help with a specific FYNX page or workflow.',
  [['Make a support request reproducible','Include the page address, device or browser, the step you took and the message you saw. For a calculator discrepancy, provide only non-sensitive sample inputs and the expected arithmetic. Account passwords, API secrets and full financial statements do not belong in a general contact message.']],
  [['What should I include about a broken calculator?','Name the tool and give a small, non-sensitive example of inputs, the result shown and what you expected. This is more useful than a claim that every result is wrong.'],['Where do advertising or integration proposals go?','Use the dedicated partnership inquiry page to describe the organization, scope and proposed relationship.']],['/partnerships','/about','/accessibility']],
 ['pro.html','Advanced Trading Analytics and Research Plans','Compare FYNX Pro workspaces for journal analytics, position risk, scenario review, watchlists, portfolio stress and drawdown simulation.',['FYNX Pro'],'paid','Pro','pro','Users deciding whether a paid workspace matches a specific research or review need.',
  [['Match a plan to a workflow','Start with the product guide for the task you need: journal statistics, a position plan, a checklist, a saved research list or a simulation. Essential includes the six core workspaces, Plus adds portfolio stress testing, and Professional adds drawdown simulation. Consult the current plan controls for price and account eligibility.'],['Interpret the saved result in context','A named workspace retains the inputs and result for review. It is still a model built from entered assumptions or recorded account data. Saving a scenario does not validate a contract specification or turn a historical statistic into a forecast.']],
  [['Can I read product examples before subscribing?','Yes. The public product pages explain the inputs, example output and limitations. The paid account workspace is a separate action.'],['Does a paid plan guarantee better trading results?','No. Access provides tools and allowances, not a return guarantee. Completeness of records, input quality and interpretation remain important.']],['/tools/journal-analytics','/tools/position-risk-planner','/tools/portfolio-stress-test','/tools/drawdown-simulator']],
 ['edge-radar/index.html','Market Regime and Positioning Research','Review cross-market regimes, positioning and strategy-fit context with dated sources and component availability in Edge Radar.',['Edge Radar'],'free','Research','edge','Researchers comparing evidence across markets before forming a hypothesis.',
  [['Read the evidence behind a label','Open a market and inspect the dated components behind its regime or positioning summary. Historical bars, positioning reports, volatility series and calendar context have different update schedules. Missing evidence should remain missing rather than being read as a neutral signal.'],['Use a regime as a question','A trend-like or volatile regime can guide a research question about strategy behavior. Test that question on an appropriate historical sample and keep the regime date with the result. A descriptive label does not establish the next direction or an executable trade.']],
  [['Does a strategy-fit label recommend a trade?','No. It organizes research context from the available components. It does not supply a suitability assessment or guarantee an outcome.'],['Why are component dates different?','Sources publish on different schedules. A positioning report, daily bar and quote timestamp should be interpreted on their own timing.']],['/quant-analyst','/macro-desk','/tools/atr-stop']],
 ['quant-analyst.html','Strategy Backtesting and Quantitative Portfolio Research','Study historical strategy results, portfolio comparisons and Monte Carlo scenarios with explicit inputs and research limits.',['Quant Analyst'],'free-account','Research','quant','Researchers testing a defined historical hypothesis and comparing model assumptions.',
  [['Make the hypothesis testable','Choose a market, period and rule before reviewing the result. Record execution costs, data coverage and the treatment of the final position. When comparing parameter choices, distinguish the data used to select them from any later evaluation period.'],['Read risk alongside the return','Inspect drawdown, exposure and the path of outcomes rather than selecting a result by ending value alone. Monte Carlo scenarios vary outcomes under stated assumptions; they do not repair poor data or establish future probabilities. Account and usage limits can differ by feature and plan.']],
  [['Can I treat a backtest as live trading performance?','No. A historical simulation depends on its data and model assumptions. It is not a verified record of executed trades.'],['Why change costs or the evaluation period?','Those checks show how sensitive the result is to execution assumptions and sample selection. A result that disappears after a small change needs careful interpretation.']],['/tools/strategy-backtester','/tools/drawdown-simulator','/tools/portfolio-stress-test']],
 ['tools/research-desk.html','Stock Research, Financial Statements and Portfolio Tools','Open company financials, a selected-company screener, market heatmap, research briefs, backtesting, portfolios and browser alerts.',['Research Desk'],'free','Research','research','People moving from a market question to source-backed company or portfolio research.',
  [['Choose the panel that answers your question','Use Company financials for reported SEC facts, the screener for a selected company list, and the assistant to organize a sourced brief. Use the heatmap for an initial cross-market comparison. Backtesting, manual portfolios and browser alerts have separate assumptions and storage requirements.'],['A sequence for company research','Find the issuer, verify its reporting period and filing, then compare revenue, earnings and cash flow. Save a selected list or note when needed. A screener passing a company is only a filter result; the underlying filing and business context still matter.']],
  [['Do these tools share a broker connection?','No. The portfolio is manual and the research tools use their documented public sources or your own inputs. They do not execute trades.'],['What can I save as a guest?','The research workspace can retain guest records in the browser. Supported signed-in records use account storage; check the storage-status message and import/export controls.']],['/tools/company-financials','/tools/company-screener','/tools/portfolio-tracker','/tools/price-alerts']],
 ['calculator.html','Free Trading and Finance Calculators','Find forex sizing, margin, pip value, stock risk, crypto profit, options payoff, compound growth and debt payoff calculators.',['All calculators & tools'],'free','Tools','tools','People selecting a calculator for one clearly defined numerical task.',
  [['Choose by the quantity you need','Use Position Size for risk-sized quantity, Pip Value for the cash effect of a forex move and Margin for collateral. Use Risk/Reward for exit distances, Stock for share risk, and Crypto or Options for their own profit models. Growth and debt tools use time-based cash-flow assumptions.'],['Keep input conventions consistent','Before comparing outputs, check price units, contract multipliers, currency conversion, fee basis and the modeled time period. Different tools can produce different numbers correctly because they answer different questions. Read the worked example and limitations on each dedicated page.']],
  [['Are these calculators free to read and use?','The public calculator collection is free. Separate Pro workspaces and account saving features can have their own access requirements.'],['Do calculator examples use live market prices?','Illustrative examples are hypothetical unless the page identifies a current source and timestamp. Manual values should not be mistaken for executable quotes.']],['/tools/position-size','/tools/stock','/tools/compound','/tools/debt-payoff']],
 ['news.html','Latest News: Markets, Business and World Headlines','Latest news today from FYNX: markets, business, economy, technology and world headlines with original sources, live video and news search for any person or company.',['FYNX Newsroom'],'free','News','news','Readers comparing market reporting with primary sources and the relevant time period.',
  [['Read a headline with its provenance','Check the publisher and publication time before drawing a conclusion from a headline. A source-linked brief is a starting point; open the original report or primary release when details, numbers or revisions matter.'],['Move from broad news to a focused question','Browse the market or economic desk, then use Symbol News for an instrument and the Economic Calendar for scheduled releases. Save a story to revisit its evidence rather than treating repetition across headlines as independent confirmation.']],
  [['Does a FYNX brief replace the original source?','No. Follow the source link for the original reporting, context and any updates. The brief helps organize what to read next.'],['Can I personalize the topics I follow?','Your News provides the supported topic and reading-history workflow. Its private account records remain separate from these public news pages.']],['/news/personalized-financial-news','/tools/symbol-news','/intelligence/']],
 ['learn.html','Free Trading Lessons, Quizzes and Glossaries','Study stocks, forex, crypto, futures, funds, bonds, indices, options and the economy with lessons, examples and practice tools.',['Learning center'],'free','Learning','learn','Learners building vocabulary and checking how a concept works with explicit examples.',
  [['Learn a concept, then test it','Choose a market topic, read the lesson and its example, then use the relevant worksheet or calculator. A quiz can reveal a misunderstanding, but a correct answer does not demonstrate readiness to risk money. Return to the source explanation for the questions you missed.'],['Keep concepts and products distinct','A forex pip, futures tick and stock share use different conventions. Work with the units of the lesson before applying a familiar formula to another instrument. The linked glossary helps resolve vocabulary without interrupting the learning sequence.']],
  [['Do the lessons require a subscription?','The public lessons, glossaries and quizzes can be read without a paid subscription. Account-based progress or saved workflows can require sign-in.'],['Are the examples trade recommendations?','No. They illustrate definitions and arithmetic with stated assumptions. They do not establish suitability or predict a market outcome.']],['/risk-management','/trading-psychology','/trading-quizzes','/trading-glossary']],
 ['risk-management.html','Trading Risk Management and Position Planning Guide','Study loss budgets, position sizing, leverage and drawdown with practical distinctions between planned and realized risk.',['Risk management'],'free','Learning','learn','Traders learning to state assumptions and review downside before focusing on target profit.',
  [['Connect the risk budget with the contract','Define the amount being modeled, the stop-distance loss per unit and the tradable increment. Then examine costs, portfolio overlap and gap risk. A formula can discipline the arithmetic without guaranteeing where a real order will execute.']],
  [['Are leverage and risk per trade interchangeable?','No. Leverage describes exposure relative to collateral or equity. A trade’s modeled stop loss depends on position size, price distance and contract value.'],['Can several small trade risks add up to a concentrated exposure?','Yes. Different symbols can share a currency, sector or market driver. Review aggregate exposure and correlated scenarios as well as each individual stop.']],['/tools/position-size','/tools/margin','/tools/portfolio-stress-test']],
 ['trading-psychology.html','Trading Psychology, Discipline and Process Review','Explore decision habits, emotional responses and practical review routines that separate process from trading outcomes.',['Trading psychology'],'free','Learning','learn','Readers reflecting on their own decision process without reducing it to profit alone.',
  [['Use notes that can be reviewed later','Describe the plan, the evidence and any deviation in concrete terms. A note such as “entered before the release despite the event rule” is easier to review than a broad label about discipline. Compare a series of records rather than explaining every outcome after the fact.']],
  [['Does a profitable trade prove that the process was good?','No. A favorable outcome can follow a poorly controlled decision, and a well-defined plan can lose. Review the information and actions available at the time.'],['Can a checklist diagnose a psychological condition?','No. A trading checklist is an organizational aid. It does not diagnose mental health or independently verify the actions marked complete.']],['/tools/trading-process-review','/tools/trading-journal','/risk-management']],
 ['api/index.html','Financial Calculation and Trading Tools API','Explore forex risk, indicators, market hours, portfolio and prop-rule APIs, plus documented preview families and integration examples.',['FYNX API'],'free-account','Developers','api','Developers comparing explicit financial calculation contracts and access requirements.',
  [['Choose the product before creating a request','The five core API families cover Risk, Indicators, Market Hours, Portfolio Analytics and Prop Firm Rules. The public documentation separately labels Finance Tools, Options, Journal Analytics, Strategy Lab and Pre-Trade Check as preview pending capability activation. A documented route is not a promise that every key can call it.'],['Keep test data and production assumptions separate','Begin with an example request whose arithmetic you can verify. Supply the documented units and contract metadata, handle warnings and null values, and check the scope attached to the key. Test and live environments, account limits and billing are separate from the correctness of one calculation.']],
  [['Does the API provide execution or brokerage services?','These products supply calculations, schedule information or submitted-event evaluations. They do not place an order, reconcile an unseen brokerage history or guarantee a market outcome.'],['How do I know which preview endpoints my key can use?','Check the developer workspace’s supported products and the key’s scopes. Preview products are offered only after the service advertises their capability.']],['/api/docs','/api/risk','/api/markets','/api/access']],
 ['api/docs.html','Financial API Documentation and Integration Examples','Read request schemas, authentication, scopes, examples and error handling for FYNX financial calculation and trading tools APIs.',['API documentation'],'information','Developers','api','Developers implementing and validating an integration against a specific product contract.',
  [['Validate a request in a controlled example','Choose the product and environment, check the required scope, then reproduce a small example with known expected arithmetic. Confirm decimal, timestamp and currency conventions before submitting a larger dataset. Treat a warning, missing value or validation error as part of the contract rather than suppressing it.'],['Build around the documented boundary','A risk calculation requires caller-supplied contract metadata; an indicator requires ordered input data; an event ledger requires valid event history. Your integration must preserve those distinctions and should display the relevant limitations to its own users.']],
  [['Can I put a private API key in public browser code?','No. Follow the documented key-handling guidance and keep private credentials out of public source, shared snippets and general support messages.'],['Does a sample response prove an endpoint is active?','No. Samples explain the contract. Product availability and key scopes are separate checks, especially for preview families.']],['/api/access','/api/data-security','/api/risk']]
];
for(const [file,h1,description,catalogNames,availability,category,image,audience,sections,faq,related] of hubs) add({file,h1,description,catalogNames,availability,category,image,audience,sections:sections.map(x=>section(...x)),faq:faq.map(x=>qa(...x)),related});

const extraHubs = [
 ['calendar.html','Market Calendar and Session Planning Tools','Plan a market research schedule with economic releases, exchange holidays, trading hours and reminder tools.','market calendar tools','Calendar','calendar',
  'Choose Economic Calendar for release dates, Market Holidays for exchange exceptions, and Market Hours for sessions in your timezone. Keep the original publisher or exchange as the reference when a date is time-sensitive.',
  [['Which calendar page should I use for a central bank announcement?','Use the Economic Calendar and check the specific release publisher. A stock-exchange holiday schedule answers a different question.'],['Can I combine reminders with exchange hours?','Yes. Plan the reminder relative to the actual release and then check whether the relevant instrument’s venue is in its regular session. Neither implies the other.']],['/tools/economic-calendar','/tools/market-hours','/tools/market-holidays','/tools/calendar-alerts']],
 ['explore.html','Trading Tools, Research and Learning Directory','Find public FYNX calculators, research pages, lessons and developer resources by task or topic.','trading tools and research directory','Directory','tools',
  'Search for the result you need, such as lot size, a company filing or a release time. Category filters narrow the task; every result links to its own public page so the explanation can be read before opening an account workflow.',
  [['Are saved resources public bookmarks?','The resource-saving control belongs to your local or supported account workflow. Saving a link does not publish personal notes or account data as a search page.'],['Where can I browse if search scripts do not load?','Use the lightweight directory for ordinary links to the public resources. The underlying calculator may still need JavaScript to run.']],['/calculator','/learn','/markets/','/api/']],
 ['macro-desk.html','Central Bank, Yield Curve and FX Macro Research','Review policy rates, yield curves, FX research inputs and dated sources in a macroeconomic research workspace.','central bank and yield curve research','Research','macro',
  'Read each observation’s source date before comparing a central bank rate with a government-bond yield or a positioning report. The Smart Bias summary combines defined components and shows coverage; a missing component changes what is represented.',
  [['Is Smart Bias a forecast or trade instruction?','No. It summarizes public inputs such as trend, yield momentum, policy-rate gaps and positioning with stated weights. Review the components and coverage.'],['Why can a yield curve differ from a policy rate?','A policy instrument and a government bond of a particular tenor measure different things. Compare definitions, maturity and observation date before interpreting the gap.']],['/tools/interest-rates','/tools/economic-calendar','/edge-radar/']],
 ['market-analysis.html','Multi-Market Charts and Technical Research Dashboard','Explore provider charts, market snapshots, technical summaries and news context with source and availability checks.','multi market chart dashboard','Research','markets',
  'Use the broad snapshot to choose an instrument, then inspect its chart period and provider before studying technical summaries. External widgets can use different sources and delays; a collection of panels is not a single synchronized execution feed.',
  [['Do the technical widgets issue verified trade instructions?','No. Provider indicators summarize a stated market and interval. Their ratings do not establish suitability or guarantee the next move.'],['Why can a chart fail while the rest of the page loads?','Charts depend on their external provider and JavaScript. Network policy, browser settings or provider availability can affect an embedded view separately.']],['/financial-terminal','/markets/historical-data','/tools/research-heatmap']],
 ['intelligence/index.html','Source-Linked Financial Market Intelligence','Read published market intelligence with dated evidence, reporting sources and methodology context.','financial market intelligence','News','intelligence',
  'Check the publication date, evidence and source links before using an analysis in a research note. Separate confirmed facts from interpretation and revisit the original source when a figure or claim is central to the question.',
  [['Where can I read how intelligence pages are prepared?','The Intelligence Methodology page describes source selection, evidence labels and correction principles. Read it alongside the individual story’s references.'],['Is a published analysis a prediction I should follow?','No. It provides research context. The sources, assumptions and uncertainty remain relevant regardless of how confident a headline sounds.']],['/intelligence/method','/news','/macro-desk']],
 ['trading-quizzes.html','Trading Knowledge Quizzes and Missed-Question Practice','Check trading concepts with topic quizzes, explanations and focused practice on questions you missed.','trading quizzes','Learning','learn',
  'Use a quiz after reading the relevant lesson. Review the explanation for a missed answer and practice the concept with a calculator or worksheet. A score is a learning checkpoint, not a qualification to trade.',
  [['What should I do after a wrong answer?','Read the explanation, open the related lesson and restate the concept in your own words. Focused missed-question practice helps check the correction.'],['Does a high score show that a strategy will work?','No. Recall of a concept and profitability under real market conditions are different questions.']],['/learn','/trading-glossary','/risk-management']],
 ['trading-glossary.html','Trading and Financial Markets Glossary','Look up trading, market and risk terminology, then follow related lessons and calculation tools.','trading glossary','Learning','learn',
  'Use the definition to identify the unit or convention involved, then read it in the context of the instrument. A point, pip, tick, lot and share should not be substituted for one another without the contract definition.',
  [['Can the same term mean different things across markets?','Yes. Contract and venue conventions matter, especially for increments, settlement and leverage. Check the instrument context before applying a definition.'],['How can I turn a definition into practice?','Follow the related lesson or calculator and work through its example with the stated units. That checks more than memorizing the label.']],['/learn','/trading-quizzes','/calculator']]
];
for(const [file,h1,description,primaryKeyword,category,image,body,faq,related] of extraHubs)add({file,h1,description,primaryKeyword,category,image,availability:'information',audience:'Readers finding and interpreting the relevant market research or learning resource.',sections:[section('Use this resource in context',body)],faq:faq.map(x=>qa(...x)),related});

const marketTools = [
 ['index','Market Research Tools and Data Directory','Find historical charts, FX reference data, CFTC positions, crypto liquidity, volatility and technical learning tools.','market research tools','Choose the observation that answers the question: an exchange quote, a reference exchange rate, a weekly position report and an illustrative pattern serve different purposes. Open the dedicated page and check the source date before comparing them.',['Does this directory show live prices?','No. It links to the market tools, which show their own source and availability.'],['How do I compare data from two tools?','Match the instrument, observation interval and source timing. Differences in those definitions can explain apparently conflicting results.'],['/markets/cot','/markets/correlation','/markets/liquidity']],
 ['cot','CFTC Commitments of Traders Positioning Data','Explore weekly reported futures positions, net contracts and open-interest context with source dates and filtering.','commitments of traders data','Select the contract and report date, then compare long-minus-short contracts or net positions as a share of open interest. Keep the CFTC report classification and weekly timing with the interpretation.',['Is COT an intraday positioning feed?','No. It is a periodic report with a dated observation and publication schedule. It should not be presented as a live order-flow signal.'],['Why normalize net positions by open interest?','It puts the net position in the context of the contract’s total open interest. The percentage is useful for comparison but does not remove differences between markets.'],['/edge-radar/','/macro-desk','/markets/volatility']],
 ['correlation','Historical Forex Return Correlation Matrix','Compare six FX pairs using daily ECB reference-rate returns, observation windows and pair-scanning controls.','forex correlation matrix','Choose the observation window and inspect the date coverage. These correlations describe historical daily reference-rate returns, with quote direction affecting the sign and interpretation.',['Is this the same as an intraday forex correlation signal?','No. The matrix uses daily reference observations. It does not describe tick-by-tick relationships or establish future behavior.'],['Can I share a fixed snapshot of the result?','The view link preserves selected controls, not a frozen dataset. Opening it loads refreshed observations for the requested view.'],['/tools/correlation','/markets/currencies','/tools/portfolio-stress-test']],
 ['currencies','Forex Dashboard and Daily Reference Currency Converter','Review forex pairs and convert amounts with dated ECB reference rates, alongside external market quote views.','forex dashboard and currency rates','Use the converter’s reference date and quoted direction when checking an amount. Keep those daily observations separate from an external chart or a broker’s executable bid and ask.',['Are ECB reference rates executable trading quotes?','No. They are daily reference observations. A bank or broker can quote a different rate with its own spread and fees.'],['How does this differ from the manual currency calculator?','This dashboard uses the displayed daily reference source. The manual tool lets you enter the rate you want to check.'],['/tools/currency','/tools/pip','/markets/correlation']],
 ['crypto','Cryptocurrency Charts and Market Overview','Review major crypto assets and provider charts, then open fee, liquidity and risk calculators for focused research.','cryptocurrency market dashboard','Confirm the asset, quote currency, venue and timeframe on a chart before comparing a move. A displayed global symbol can hide differences in liquidity and pricing across venues.',['Are all crypto venues priced identically?','No. Quotes, fees and liquidity differ across venues. Check the source relevant to the actual instrument being researched.'],['Where can I model a hypothetical crypto trade?','Use the Crypto Profit Calculator for spot arithmetic and the separate liquidation tool for its stated leverage assumptions. Neither places a trade.'],['/tools/crypto','/markets/liquidity','/tools/liquidation-guard']],
 ['historical-data','Historical Market Charts by Symbol and Timeframe','Explore provider price history for selected markets and periods, with links that preserve chart controls.','historical market charts','Apply a market and timeframe, then inspect the provider chart and its session conventions. A view link stores the selected market and period; it requests a new chart when opened.',['Does a copied chart link preserve the exact prices I saw?','No. It preserves the applied controls. The recipient receives a newly requested provider chart rather than an archived price snapshot.'],['Can exchange data be delayed?','Yes. Provider coverage and exchange delays vary. Check the displayed source and any notices before using the chart for a time-sensitive comparison.'],['/tools/strategy-backtester','/quant-analyst','/markets/indicators']],
 ['indicators','Technical Indicator Reference and Market Overview','Review RSI, MACD, ATR and trend concepts, then request a provider technical view for the selected market.','technical indicator reference','Distinguish the example readings used to explain terms from the selected provider’s actual panel. Match the interval before comparing a moving average or momentum reading with the price chart.',['Are the reference-table readings live signals?','No. The table contains illustrative readings that explain terms. The embedded provider view is a separate request with its own source and interval.'],['Does a provider rating tell me to buy or sell?','No. It summarizes its indicator rules. It does not evaluate personal circumstances, transaction costs or the completeness of a trade plan.'],['/api/indicators','/markets/historical-data','/tools/atr-stop']],
 ['liquidity','Crypto Bid, Ask, Spread and Displayed Size','Inspect Coinbase BTC/USD or ETH/USD best quotes and compare a hypothetical size with one displayed price level.','crypto bid ask spread','Choose the market, read the snapshot time and compare a buy with the best ask or a sell with the best bid. Displayed size at one price is not total order-book depth and can change before an order reaches the venue.',['Does enough displayed size guarantee a fill?','No. Quotes can change, and the page does not submit an order. It checks one snapshot at the best displayed price.'],['What does the round-trip spread example omit?','It compares a hypothetical buy at the ask and sale at the bid in the same snapshot. Fees, price movement and actual execution are excluded.'],['/tools/crypto','/tools/breakeven','/learn/lessons/crypto/crypto-market-structure-in-24-7-markets']],
 ['patterns','Chart Pattern Reference and Illustrated Comparisons','Study common chart structures, confirmation conditions and illustrative comparisons without an automated scan claim.','chart pattern guide','Use the illustrations to learn how a pattern is described, then inspect the timeframe and confirmation rule on a real chart. Similar visual shapes can occur without producing the same subsequent move.',['Does this page automatically scan markets for patterns?','No. It is an educational reference with illustrations and comparisons, not a live pattern-recognition service.'],['Does recognizing a pattern establish a profitable setup?','No. Definition, confirmation, sample selection, costs and failures all affect any test. A picture alone is not evidence of an edge.'],['/markets/historical-data','/tools/risk-reward','/tools/fibonacci']],
 ['volatility','VIX History and Market Volatility Reference','Review dated VIX closing observations and learn how range, volatility and event risk affect a research plan.','VIX historical data','Check the source date and lookback before reading a volatility change. A volatility index, an instrument’s ATR and a single event-driven price gap measure different aspects of risk.',['Is VIX the same as the ATR of my instrument?','No. VIX is an options-based volatility measure for a particular market framework. ATR describes historical price ranges for the selected instrument and timeframe.'],['Does low recent volatility prevent a large next move?','No. A quiet historical window cannot rule out a gap or regime change. Keep event and liquidity assumptions separate.'],['/tools/atr-stop','/tools/economic-calendar','/edge-radar/']]
];
for(const [slug,h1,description,primaryKeyword,body,a,b,related] of marketTools)add({file:'markets/'+slug+'.html',h1,description,primaryKeyword,category:'Markets',image:'markets',audience:'Researchers examining the source, interval and limitations of a market observation.',sections:[section('Read the market data correctly',body)],faq:[qa(...a),qa(...b)],related});

const apiSupport = [
 ['access','Developer API Access and Key Setup','Understand developer sign-in, test access, key scopes and the steps needed before calling FYNX API products.','financial API key access','Open the developer workspace, review the available products and environment, and create a key with only the scopes needed. Copy and store a newly issued key securely; a public documentation page does not itself issue a credential.',['Does reading this page create an API key?','No. Key creation is an authenticated developer-workspace action.'],['Can a preview product be enabled just by naming its scope?','No. The backend must advertise support before the workspace offers it. A key cannot activate a product that is unavailable.']],
 ['pricing','Financial API Plans, Usage and Pricing','Review the current FYNX API plan terms, environment allowances and usage-cap behavior before activating paid access.','financial API pricing','Check the current plan display, billing period and environment allowance together. An account’s saved usage cap can be lower than its plan limit; changing a plan does not remove an explicit lower limit.',['Are test and live usage identical?','They are separate environments with their own counters and plan behavior. Read the current allowance and selected environment in the workspace.'],['Does a checkout redirect alone grant paid API access?','No. Access is determined by server-verified subscription state, not by a browser redirect or a claimed plan name.']],
 ['status','FYNX API Status and Service Availability','Find service-status context and distinguish platform health from a particular key’s capability, quota or request validity.','financial API service status','When a request fails, distinguish service availability from authentication, scope, validation and quota errors. Retain a request identifier if supplied so that an issue can be investigated without sharing a secret key.',['Does a healthy status mean every endpoint is enabled?','No. Product capabilities, key scopes and account limits are separate from basic service health.'],['What should I provide when reporting an API error?','Provide the product, environment, time, status code and non-sensitive request identifier or example. Do not include a private API key.']],
 ['data-security','Financial API Data, Keys and Account Isolation','Read FYNX API data handling, key scope, environment isolation and retention information before sending application data.','financial API data security','Review which data the chosen endpoint needs and send only that input. Use separate environment keys, restrict scopes and avoid placing private credentials in public code or exported diagnostic logs.',['Can I reuse a public example as a production security setup?','No. Examples explain requests. Your integration must follow the documented credential-handling and environment rules.'],['Should a support message include the Authorization header?','No. Share non-sensitive request context and redact credentials, tokens and unrelated customer data.']]
];
for(const [slug,h1,description,primaryKeyword,body,a,b] of apiSupport)add({file:'api/'+slug+'.html',h1,description,primaryKeyword,availability:'information',category:'Developers',image:'api',audience:'Developers evaluating account access and operational boundaries for an integration.',sections:[section('Before integrating',body)],faq:[qa(...a),qa(...b)],related:['/api/docs','/api/','/contact']});

// These lessons already contain the working calculator and its method. Add only the missing questions;
// preserve their lesson H1 and canonical URL rather than creating a second thin tool page.
const lessonToolQuestions = [
 ['crypto-market-structure-in-24-7-markets','crypto order size and spread calculator',['Does one best quote describe the whole order book?','No. It shows a price and size at one level. Other prices, venues and changes before execution are outside that snapshot.'],['What should I compare when studying a round trip?','Use the same quantity and explicit bid and ask assumptions, then account separately for fees and price movement.']],
 ['bond-prices-and-yields-explained','bond price and yield calculator',['Why does a higher yield lower a fixed-coupon bond’s modeled price?','The future cash flows are discounted at a higher rate, reducing their present value when the other assumptions stay fixed.'],['Is the calculation a quote for a tradable bond?','No. It models the supplied coupon, maturity and yield convention. Actual prices can reflect liquidity, credit and settlement terms.']],
 ['duration-for-traders','bond duration price change calculator',['Does duration give an exact price for a large yield move?','No. It is a sensitivity approximation. Curvature and the size of the yield change can make an exact repricing differ.'],['Why compare two durations with the same yield move?','Holding the yield shock fixed isolates how the stated interest-rate sensitivity changes the modeled price response.']],
 ['spot-vs-perpetual-futures','perpetual futures funding calculator',['Is the funding rate guaranteed to stay fixed?','No. A constant-rate example illustrates arithmetic. Actual funding rates and payment intervals can change by venue.'],['Does funding cost include trading P/L?','No. Funding transfers and the position’s price gain or loss are separate components, with trading fees also needing their own treatment.']],
 ['news-event-risk-control','economic release timezone converter',['Why should I use an event date as well as a time?','Daylight-saving offsets depend on the date and jurisdiction. A fixed hour difference can be wrong during transition weeks.'],['Does a correctly converted time guarantee the release schedule?','No. Confirm the publisher’s date and time, including any rescheduling. Conversion only translates the stated time.']],
 ['correlation-and-basket-exposure','forex basket currency exposure calculator',['Can different pairs share the same currency risk?','Yes. Long EUR/USD and long GBP/USD both include short-US-dollar exposure even though the pair names differ.'],['Does adding currency legs measure all portfolio risk?','No. It helps identify exposures but does not model changing correlations, gaps, financing or nonlinear instruments.']],
 ['contract-specs-every-trader-must-know','futures tick value and stop risk calculator',['Can I infer tick value from a symbol alone?','No. Use the exact contract’s tick size and multiplier. Similar names can refer to different contract sizes.'],['What converts stop distance into cash risk?','Convert the stop distance to ticks, multiply by tick value and contract quantity, and consider costs and execution separately.']],
 ['futures-margin-and-leverage-101','futures margin stress calculator',['Is futures margin the maximum possible loss?','No. It is a collateral requirement. Adverse price changes and margin calls can exceed the initially posted amount.'],['Why compare a shock with account equity?','The same contract move can have a different account impact depending on quantity and equity. The scenario makes that relationship explicit.']],
 ['stop-management-in-fast-markets','stop market versus stop limit gap calculator',['Does a stop-limit order guarantee an exit?','No. Once triggered, its limit can prevent execution at worse prices, so the position may remain open through a gap.'],['Does a stop-market order guarantee its trigger price?','No. It prioritizes execution after triggering, but the actual price can be worse when liquidity changes or a gap occurs.']],
 ['defined-risk-strategies','vertical spread payoff calculator',['What makes a same-expiry vertical’s expiration loss bounded in the model?','The long and short option legs offset beyond their strikes, leaving a piecewise expiration payoff determined by strike width and net premium.'],['Does the expiration diagram include assignment handling?','No. Early exercise, assignment, transaction costs and settlement details require separate attention.']],
 ['volatility-etfs-risks-and-uses','daily leveraged ETF return calculator',['Why can a daily leveraged product differ from the index’s multi-day return times leverage?','Exposure resets each day. The product compounds its daily returns, making the path matter over multiple days.'],['Does the worksheet include every product cost?','No. It illustrates the entered return path and leverage assumptions. Fees, financing and tracking differences can change a real product’s result.']],
 ['building-a-core-satellite-plan','portfolio rebalance and overlap calculator',['Can two funds overlap even if their names differ?','Yes. Shared holdings can produce concentrated underlying exposure. Product labels alone do not establish diversification.'],['Does rebalancing guarantee a better return?','No. It restores the chosen weights under the modeled assumptions. Costs, taxes and the subsequent market path can change its effect.']],
 ['options-contract-basics','option buyer writer expiration payoff',['Why do the buyer and writer have opposite simple payoffs?','They are opposite sides of the same option premium and expiration obligation, before costs and contract-specific effects.'],['Can an option writer’s risk exceed the premium received?','Yes. The premium is not a general cap on the writer’s loss. Risk depends on the contract and any offsetting position.']],
 ['risk-during-high-volatility-regimes','crypto collateral and gap stress test',['Why model a price gap separately from the planned stop?','A gap can bypass the intended stop price. The scenario shows how an assumed worse exit changes loss and collateral.'],['Does this reproduce an exchange liquidation engine?','No. Exchange mark prices, maintenance tiers, cross margin and fees can differ from the entered simplified assumptions.']],
 ['position-sizing-without-guesswork','stock stop distance share size calculator',['Why does a wider stop lead to fewer shares at fixed risk?','Each share has more modeled price loss between entry and stop, so fewer shares fit the same cash loss budget.'],['Can I ignore the capital required to buy the calculated shares?','No. Risk-sized quantity and affordable quantity are separate constraints. Check both and the permitted share increment.']],
 ['etf-basics-for-new-traders','ETF expense and trading cost calculator',['Is a fund’s expense ratio the only ownership cost?','No. Bid-ask spreads, brokerage charges and tracking differences can also affect results, depending on the transaction and product.'],['Why separate recurring expenses from transaction costs?','Recurring expenses accumulate over the holding period, while entry and exit costs depend on when and how the position is traded.']],
 ['reading-the-greeks-in-real-time','option Greeks scenario calculator',['Are Greek-based price changes exact?','No. Greeks are local sensitivities and can change as price, time and implied volatility change. Larger shocks make approximations less reliable.'],['Why state the units of vega and theta?','A volatility point and a unit of volatility are different scales, and theta may be per day or year. Match the units before adding contributions.']],
 ['opening-range-strategy','opening range trade planning calculator',['What defines the opening range?','The chosen market session and observation interval. State both before using its high and low as reference levels.'],['Does a break beyond the range guarantee follow-through?','No. It can reverse or fail. The worksheet describes entry, stop and target assumptions rather than a tested probability of success.']],
 ['opening-drive-vs-balance-day','market session classification worksheet',['Why use one fixed session-label rule?','It makes comparisons reproducible. Changing the rule after seeing the outcome can create a misleading pattern.'],['Is a session label a forecast?','No. It describes observations under the selected rule. It does not determine how the next session will trade.']],
 ['how-markets-react-to-data-surprises','economic data surprise calculator',['Is a rate surprise measured in percent or percentage points?','Subtracting two rates expressed in percent gives a difference in percentage points. A relative percentage change is a separate calculation.'],['Why include revisions to the prior release?','The headline surprise and a revision can point in different directions. Keeping both visible avoids attributing the full information change to one number.']],
 ['earnings-trading-gap-fade-or-continuation','earnings gap reaction worksheet',['Can a gap direction alone explain the earnings report?','No. The report, expectations, timing and subsequent trading can provide different information. A price gap is an observation, not a complete explanation.'],['Why distinguish a fade from continuation at a defined time?','Without a fixed observation window the label can change as the session develops. State the boundary before comparing events.']],
 ['index-trading-fundamentals','index weighting calculator',['Can the same stocks produce different index returns?','Yes. Equal, price and capitalization weights give members different influence, even when the individual price moves are unchanged.'],['Does an index rise mean most constituents rose?','No. A few heavily weighted members can drive the aggregate. Breadth is a separate measure of participation.']],
 ['iv-regimes-and-strategy-selection','options implied event move calculator',['Is implied volatility a forecast of the exact event move?','No. It is a model input consistent with option prices. Translating it into a move range adds assumptions and does not guarantee an outcome.'],['Why compare expiration dates around an event?','They contain different time and event exposure. The comparison must keep the model convention and time basis consistent.']],
 ['portfolio-level-options-risk','portfolio options Greeks stress calculator',['Can zero net delta mean a portfolio is risk-free?','No. Gamma, volatility, time, jumps and changes in the Greeks can still create material exposure.'],['Why inspect a stress grid as well as a single Greek?','A grid compares multiple price and volatility scenarios. It reveals effects that one local sensitivity can hide, subject to the model’s assumptions.']],
 ['yield-curve-signals','yield curve move and bond exposure calculator',['What is the difference between a parallel and a curve-shape move?','A parallel move changes tenors by the same amount. A shape change moves parts of the curve differently, affecting exposures by maturity.'],['Can two bonds react differently to the same curve change?','Yes. Maturity, duration and the yield move at the relevant tenor all affect the modeled response.']],
 ['sector-rotation-playbook','sector relative performance comparison',['Why compare sectors with the same benchmark and window?','It keeps relative performance on a consistent basis. Different windows or benchmarks can reverse an apparent ranking.'],['Does recent sector leadership predict the next leader?','No. It describes the selected historical sample. A rotation hypothesis needs separate evidence and risk assumptions.']],
 ['volatility-regime-playbook','volatility adjusted position size worksheet',['Why compare calm and wider ranges using the same budget?','It isolates how the assumed price-risk distance changes the quantity that fits a fixed loss budget.'],['Does yesterday’s range cap today’s price move?','No. Historical range is an input to the scenario, not a boundary on future movement or a guaranteed stop fill.']],
 ['breadth-confirmation-checklist','market breadth participation worksheet',['Why can the index rise while many members fall?','An index can be dominated by larger weights. Member participation and the aggregate weighted return measure different things.'],['Is weak breadth alone an instruction to short?','No. It is descriptive context. Timing, instrument exposure and a tested decision rule remain separate questions.']],
 ['london-and-new-york-session-playbook','London New York forex session overlap',['Why can session overlap differ between two nearby dates?','US and UK daylight-saving changes occur on different schedules. Use the actual dates and local timezones.'],['Are session labels official trading hours for every broker?','No. They are a planning convention. Broker availability, maintenance and instrument-specific terms can differ.']]
];

const lessonToolPages = [
  {
    "file": "learn/lessons/crypto/crypto-market-structure-in-24-7-markets.html",
    "h1": "Crypto Market Structure in 24/7 Markets",
    "description": "How trend, chop, and weekend liquidity differ from stocks.",
    "toolTitle": "Do both quoted prices cover your size?"
  },
  {
    "file": "learn/lessons/bonds/bond-prices-and-yields-explained.html",
    "h1": "Bond Prices and Yields Explained",
    "description": "The inverse relationship and practical trading implications.",
    "toolTitle": "Bond price at different yields"
  },
  {
    "file": "learn/lessons/bonds/duration-for-traders.html",
    "h1": "Duration for Traders",
    "description": "Estimate sensitivity to rate moves quickly.",
    "toolTitle": "Two durations, same yield move"
  },
  {
    "file": "learn/lessons/crypto/spot-vs-perpetual-futures.html",
    "h1": "Spot vs Perpetual Futures",
    "description": "Funding, liquidation, and leverage trade-offs.",
    "toolTitle": "What funding costs over time"
  },
  {
    "file": "learn/lessons/forex/news-event-risk-control.html",
    "h1": "News-Event Risk Control",
    "description": "How to trade around CPI/NFP without random exposure.",
    "toolTitle": "Check a release time"
  },
  {
    "file": "learn/lessons/forex/correlation-and-basket-exposure.html",
    "h1": "Correlation and Basket Exposure",
    "description": "Avoid hidden risk from correlated USD positions.",
    "toolTitle": "Currency exposure table"
  },
  {
    "file": "learn/lessons/futures/contract-specs-every-trader-must-know.html",
    "h1": "Contract Specs Every Trader Must Know",
    "description": "Tick value, multiplier, and session behavior before first trade.",
    "toolTitle": "Tick value and stop risk from a contract card"
  },
  {
    "file": "learn/lessons/futures/futures-margin-and-leverage-101.html",
    "h1": "Futures Margin and Leverage 101",
    "description": "Why leverage helps and hurts faster than most expect.",
    "toolTitle": "Stress a futures position against your account"
  },
  {
    "file": "learn/lessons/futures/stop-management-in-fast-markets.html",
    "h1": "Stop Management in Fast Markets",
    "description": "Design hard stop and invalidation logic for volatility spikes.",
    "toolTitle": "Stop-market or stop-limit through a gap"
  },
  {
    "file": "learn/lessons/options/defined-risk-strategies.html",
    "h1": "Defined-Risk Strategies",
    "description": "Start with debit and credit spreads before naked exposure.",
    "toolTitle": "Vertical spread payoff at expiration"
  },
  {
    "file": "learn/lessons/funds/volatility-etfs-risks-and-uses.html",
    "h1": "Volatility ETFs: Risks and Uses",
    "description": "When VIX-linked products are useful—and when to avoid them.",
    "toolTitle": "Daily reset: product versus benchmark"
  },
  {
    "file": "learn/lessons/funds/building-a-core-satellite-plan.html",
    "h1": "Building a Core-Satellite Plan",
    "description": "Balance broad exposure with tactical themes.",
    "toolTitle": "Drift, rebalance and overlap check"
  },
  {
    "file": "learn/lessons/options/options-contract-basics.html",
    "h1": "Options Contract Basics",
    "description": "Calls, puts, strike selection, and expiration timing.",
    "toolTitle": "Buyer and writer of one option at expiration"
  },
  {
    "file": "learn/lessons/crypto/risk-during-high-volatility-regimes.html",
    "h1": "Risk During High-Volatility Regimes",
    "description": "How to survive cascading liquidations and correlation shocks.",
    "toolTitle": "Stress test: price, collateral and a gap"
  },
  {
    "file": "learn/lessons/stocks/position-sizing-without-guesswork.html",
    "h1": "Position Sizing Without Guesswork",
    "description": "How to size by stop distance and fixed account risk.",
    "toolTitle": "Share size for two stops, same loss budget"
  },
  {
    "file": "learn/lessons/funds/etf-basics-for-new-traders.html",
    "h1": "ETF Basics for New Traders",
    "description": "Understand NAV, spread, and tracking behavior.",
    "toolTitle": "What owning an ETF really costs"
  },
  {
    "file": "learn/lessons/options/reading-the-greeks-in-real-time.html",
    "h1": "Reading the Greeks in Real Time",
    "description": "Delta, theta, vega and how they impact management.",
    "toolTitle": "What the Greeks say about one scenario"
  },
  {
    "file": "learn/lessons/indices/opening-range-strategy.html",
    "h1": "Opening Range Strategy",
    "description": "Using first 30 minutes to frame risk and direction.",
    "toolTitle": "Plan both sides of an opening range"
  },
  {
    "file": "learn/lessons/futures/opening-drive-vs-balance-day.html",
    "h1": "Opening Drive vs Balance Day",
    "description": "Session classification for better trade selection.",
    "toolTitle": "Label a session with one fixed rule"
  },
  {
    "file": "learn/lessons/economy/how-markets-react-to-data-surprises.html",
    "h1": "How Markets React to Data Surprises",
    "description": "Why consensus deviation matters more than headline values.",
    "toolTitle": "Release surprise worksheet"
  },
  {
    "file": "learn/lessons/stocks/earnings-trading-gap-fade-or-continuation.html",
    "h1": "Earnings Trading: Gap, Fade, or Continuation?",
    "description": "Framework for pre-earnings preparation and post-print execution.",
    "toolTitle": "Gap, fade or continuation: read one reaction"
  },
  {
    "file": "learn/lessons/indices/index-trading-fundamentals.html",
    "h1": "Index Trading Fundamentals",
    "description": "Read broad market behavior before drilling into entries.",
    "toolTitle": "Same members, three weighting rules"
  },
  {
    "file": "learn/lessons/options/iv-regimes-and-strategy-selection.html",
    "h1": "IV Regimes and Strategy Selection",
    "description": "When to buy premium vs sell premium.",
    "toolTitle": "How big a move do two expirations price for an event?"
  },
  {
    "file": "learn/lessons/options/portfolio-level-options-risk.html",
    "h1": "Portfolio-Level Options Risk",
    "description": "Manage net delta, gamma, and event risk across positions.",
    "toolTitle": "Net Greeks and a stress grid for your positions"
  },
  {
    "file": "learn/lessons/bonds/yield-curve-signals.html",
    "h1": "Yield Curve Signals",
    "description": "Steepening, flattening, and recession probabilities.",
    "toolTitle": "Name a curve move and see what it does to two holdings"
  },
  {
    "file": "learn/lessons/stocks/sector-rotation-playbook.html",
    "h1": "Sector Rotation Playbook",
    "description": "Use relative strength to focus on leaders and avoid laggards.",
    "toolTitle": "Compare sectors with one benchmark over two windows"
  },
  {
    "file": "learn/lessons/indices/volatility-regime-playbook.html",
    "h1": "Volatility Regime Playbook",
    "description": "Scale risk based on VIX state and realized range.",
    "toolTitle": "Same loss budget, calm range versus today’s range"
  },
  {
    "file": "learn/lessons/indices/breadth-confirmation-checklist.html",
    "h1": "Breadth Confirmation Checklist",
    "description": "A/D line, sector participation, and internals.",
    "toolTitle": "Did the members join the index move?"
  },
  {
    "file": "learn/lessons/forex/london-and-new-york-session-playbook.html",
    "h1": "London and New York Session Playbook",
    "description": "How volatility shifts by session and overlap.",
    "toolTitle": "London and New York on two dates, in your own time"
  }
];
for(const row of lessonToolPages) {
 const key=row.file.split('/').pop().replace(/\.html$/,''), spec=lessonToolQuestions.find(x=>x[0]===key);
 if(!spec)throw Error('Missing lesson tool: '+key);
 add({file:row.file,h1:row.h1,description:row.description,primaryKeyword:spec[1],secondaryKeywords:[row.toolTitle.toLowerCase()],category:'Learning',image:'learn',audience:'Learners testing the lesson’s concept with explicit hypothetical inputs.',sections:[],faq:[qa(...spec[2]),qa(...spec[3])],related:['/learn/'+row.file.split('/')[2]+'-howto','/calculator','/risk-management']});
}

const learningTopics = [
 ['stocks','Stock Trading Lessons and Share Risk Examples','stock trading lessons','Study share sizing, company earnings, sector comparisons and trading-plan arithmetic with worked lessons and practice tools.','Stock learners connecting share quantities and company information with a defined research question.',['Why distinguish a share quantity from the value of a position?','Quantity determines how many price increments affect P/L, while position value determines capital committed. Both matter when comparing a stop-risk plan.'],['How should I read an earnings reaction?','Keep the report, expectations, publication time and measured price window separate. A gap alone does not explain the whole release.']],
 ['forex','Forex Trading Lessons on Pips, Sessions and Exposure','forex trading lessons','Learn pip value, forex sessions, currency exposure and event timing with explicit units and practice examples.','Forex learners checking contract conventions before applying a formula.',['Is a lot the same number of units for every contract?','No. Confirm the contract size and increment with the provider. A familiar symbol label does not establish those terms.'],['Can multiple currency pairs duplicate the same exposure?','Yes. Several pairs can share a long or short currency leg. Review the basket as well as the individual pairs.']],
 ['crypto','Crypto Market Structure, Funding and Risk Lessons','crypto trading lessons','Study spot and perpetual contracts, displayed liquidity, funding and collateral scenarios without assuming venue rules are interchangeable.','Learners distinguishing crypto spot arithmetic from leveraged derivative mechanics.',['Why separate spot holdings from perpetual futures?','Funding, collateral and liquidation rules create different cash flows and risks. A simple spot profit formula does not include all perpetual mechanics.'],['Does a 24-hour market remove session effects?','No. Liquidity, staffing, announcements and activity can vary through the day and week even when a venue remains open.']],
 ['futures','Futures Contract, Tick Value and Margin Lessons','futures trading lessons','Understand futures contract specifications, tick value, margin and stop behavior through explicit hypothetical examples.','Learners checking the contract card before studying a futures plan.',['Why start with the contract specification?','Tick size, multiplier, settlement and margin determine the meaning of the prices and quantities entered in a model.'],['Is a stop-limit always safer than a stop-market?','They solve different execution problems. A limit constrains price but may remain unfilled; a market stop can fill at a worse price.']],
 ['funds','ETF and Fund Lessons on Costs, Weights and Rebalancing','ETF investing lessons','Study fund costs, daily leverage reset, portfolio weights and overlap using examples and interactive worksheets.','Learners examining the mechanics behind a fund label or portfolio allocation.',['Can a fund’s name establish its underlying diversification?','No. Look at holdings, concentration and overlap. Different funds may own many of the same securities.'],['Why do daily leveraged products depend on the return path?','They reset exposure daily and compound daily outcomes. Multi-day performance need not equal index return multiplied by the leverage factor.']],
 ['bonds','Bond Price, Yield, Duration and Curve Lessons','bond price and yield lessons','Learn discounting, duration and yield-curve changes with bond-price examples and sensitivity worksheets.','Learners separating the yield convention from the bond cash flows being valued.',['Is duration an exact price forecast?','No. It is a local sensitivity measure. Larger yield changes and curvature can make exact repricing differ.'],['Why can a curve twist affect two bonds differently?','Their maturities and rate sensitivities expose them to different parts of the curve. A nonparallel move does not apply one uniform shock.']],
 ['indices','Index Weighting, Breadth and Session Lessons','stock index trading lessons','Study index weights, member participation, opening ranges and volatility scenarios using transparent examples.','Learners distinguishing an index aggregate from the behavior of its members.',['Does an index gain mean that most of its members gained?','No. Heavily weighted members can dominate the aggregate. Breadth asks a separate participation question.'],['Why fix an opening-range window before testing it?','The definition determines which prices form the range. Changing it after seeing the outcome makes comparisons inconsistent.']],
 ['economy','Economic Data, Release Surprises and Macro Lessons','economic data interpretation lessons','Study economic release timing, revisions, policy context and data surprises with sourced definitions and practice.','Readers comparing reported economic figures without mixing units or periods.',['Why keep the release period with the published number?','A monthly change, annual rate and quarterly annualized result are different measures. The label and observation interval are part of the value.'],['Can a revised prior change the meaning of a headline surprise?','Yes. The new release and revision add separate information. Read them together before describing the overall change.']],
 ['options','Options Contract, Payoff, Greeks and Volatility Lessons','options trading lessons','Learn option contract obligations, expiration payoff, Greeks and implied-volatility scenarios with explicit model limits.','Learners distinguishing expiration arithmetic from a contract’s value and obligations before expiry.',['Is expiration payoff the same as today’s option value?','No. Time value, implied volatility and model assumptions affect value before expiry.'],['Can a zero-delta option portfolio still carry risk?','Yes. Gamma, vega, time decay, jumps and changes in sensitivities can remain even when current delta offsets.']]
];
for(const [topic,h1,descriptionKeyword,description,audience,a,b] of learningTopics)add({file:'learn/'+topic+'-howto.html',h1,description,primaryKeyword:descriptionKeyword,category:'Learning',image:'learn',audience,sections:[],faq:[qa(...a),qa(...b)],related:['/learn/'+topic+'-quizzes','/learn/'+topic+'-glossary','/calculator'],sources:[source('/learn','FYNX learning catalog and source-linked lessons')]});

// Concise query phrases describe tasks; page titles retain enough context to identify the exact tool.
const concise = {
 'tools/basic-calculator.html':'basic calculator','tools/crypto.html':'crypto profit calculator','tools/trading-journal.html':'free trading journal','tools/economic-calendar.html':'economic calendar','tools/market-hours.html':'forex market hours','tools/correlation.html':'asset correlation calculator','tools/calendar-alerts.html':'economic event reminders','tools/forex.html':'forex calculator','tools/liquidation-guard.html':'liquidation calculator','tools/market-holidays.html':'stock market holidays','tools/pivot.html':'pivot point calculator','tools/interest-rates.html':'central bank interest rates','tools/economic-indicators-heatmap.html':'economic indicators by country','tools/recent-topics-discussed.html':'macro research topics',
 'tools/company-financials.html':'company financial statements','tools/company-screener.html':'company screener','tools/research-heatmap.html':'stock market heatmap','tools/financial-research-assistant.html':'company research assistant','tools/strategy-backtester.html':'moving average backtester','tools/portfolio-tracker.html':'manual portfolio tracker','tools/price-alerts.html':'browser price alerts',
 'api/finance.html':'finance calculation API','api/options.html':'options pricing API','api/journal.html':'trading journal API','api/strategy-lab.html':'Monte Carlo simulation API','api/pre-trade.html':'pre trade risk API'
};
for(const p of products) {
 const named=p.catalogNames.map(name=>keywords[name]).find(Boolean);
 if(toolDetails[p.file.replace(/^tools\//,'').replace(/\.html$/,'')]&&named)p.primaryKeyword=named.primaryKeyword;
 if(concise[p.file])p.primaryKeyword=concise[p.file];
 if(p.file==='api/portfolio.html')p.secondaryKeywords=['portfolio performance API','drawdown API','portfolio exposure API'];
}
const measurements = require('./seo-keyword-measurements.json');
const measured = new Map(measurements.keywords.map(row=>[row.keyword.toLowerCase(),row]));
function metricsFor(p) {
 if(!p)return metric();
 const primary=measured.get(p.primaryKeyword.toLowerCase());
 const alternatives=(p.secondaryKeywords||[]).map(keyword=>measured.get(keyword.toLowerCase())).filter(row=>row&&Number.isFinite(row.search_volume)).sort((a,b)=>b.search_volume-a.search_volume);
 const selected=primary&&Number.isFinite(primary.search_volume)?primary:alternatives[0]||primary;
 if(!selected)return {...metric(),primaryMonthlyVolume:null,measuredKeyword:null,keywordDifficulty:null};
 return {monthlyVolume:selected.search_volume??null,primaryMonthlyVolume:primary?.search_volume??null,competition:selected.competition??null,keywordDifficulty:selected.keyword_difficulty??null,measuredKeyword:selected.keyword,matchType:selected.keyword.toLowerCase()===p.primaryKeyword.toLowerCase()?'primary':'secondary',source:measurements.provider,asOf:measurements.asOf,market:measurements.market.country,language:measurements.market.language,competitionMeaning:'Paid advertising competition; not organic keyword difficulty'};
}
for(const p of products)p.metrics=metricsFor(p);
module.exports.lessonToolStrategies = products.filter(p=>p.file.startsWith('learn/lessons/')).map(p=>({name:p.name,href:clean('/'+p.file),landingUrl:clean('/'+p.file),eligibility:'existing-public-lesson-tool',reason:'The interactive tool already has a substantive independently crawlable lesson; preserve this canonical route and add only missing FAQ context.',primaryKeyword:p.primaryKeyword,secondaryKeywords:p.secondaryKeywords,intent:p.intent,status:p.availability,metrics:p.metrics}));
