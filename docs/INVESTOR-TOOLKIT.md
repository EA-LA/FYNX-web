# Investor kit: the "7 free tools" checklist

Tracker for the seven open-source tools from the "A Wall Street terminal costs a fortune — these 7 free tools…" post
(msbintel, Dec 2026). For each one: what FYNX already had, and what was added on 2026-12-03 to cover the rest.
FYNX does not install these Python libraries; it delivers the same answers inside the Terminal from public data.

| # | Tool in the post | What it answers | Already in FYNX before | Added 2026-12-03 |
|---|---|---|---|---|
| 1 | JerBouma/FinanceToolkit | 5 years of statements; margins, debt, P/E vs peers | **Yes.** `FA <TICKER>` (SEC financials), `VALUE` page (P/E, P/S, P/FCF, net margin, growth, net debt vs sector peers, DCF) | — nothing needed |
| 2 | dgunning/edgartools | Quarterly revenue/margin from filings; what is new in risk factors | **Partly.** Annual SEC financials, filing index (`DES`), earnings 8-K reader | `RISKS <TICKER>`: latest 10-K Item 1A vs the year before — new / rewritten / dropped paragraphs by topic, links to both filings |
| 3 | plotly/plotly.py | Price vs S&P 500 with quarterly revenue bars, zoomable file | **Partly.** SVG compare charts; Plotly used only on the Quant page | `PRC <TICKER>`: Plotly chart, price and SPY rebased to 100 + quarterly revenue bars (SEC), range slider, **Save as HTML file** (offline, zoomable) |
| 4 | JerBouma/FinanceDatabase | Every US-listed company in an industry, by size; closest rivals | **Partly.** Peers only from a fixed ~100-stock sector list | `RIVALS <TICKER>`: every US-listed SEC filer with the same SIC code, grouped mega/large/mid/small/micro, 10 closest by market cap |
| 5 | kurtmckee/feedparser | Morning news on every stock you own, 5 headlines, no opinion | **Partly.** Headlines for one selected symbol (`snews`, `CNEWS`) | `BRIEF`: headlines for all portfolio holdings, deduped, opinion outlets/pitch headlines removed, top 5 one line each + Copy |
| 6 | mortada/fredapi | US inflation, unemployment, Fed rate for 10 years; what moved | **No.** Macro desk used World Bank annual data and BIS policy rates | `ECON`: FRED CPI y/y, core CPI y/y, unemployment, Fed funds — 10-year chart, latest vs prior, real policy rate, plain-words summary |
| 7 | wealthfolio/wealthfolio | Broker export → Wealthfolio CSV; real return this year after dividends vs S&P 500 | **Partly.** `PORT` page (manual holdings, 1-year vs SPY) | `IMPORT`: reads Fidelity / Schwab / Robinhood / IBKR / Vanguard / E*TRADE / generic CSVs, downloads a Wealthfolio import file, loads holdings into `PORT`, YTD time-weighted return with dividends vs SPY, dividends received |

## Where the code lives

- Terminal pages: `assets/js/terminal/investor-kit.js` (plugin) and `assets/js/terminal/investor-kit-core.js` (pure maths, shared with tests).
- Server: `backend/investor-kit-core.cjs`, wired into `backend/research-data.cjs` as `action=macro | risks | rivals | quarters`
  (served by `fn/research.js` on Vercel and the `webResearchData` Cloud Function).
- `PORT` gained `T.portfolioReplace` so `IMPORT` saves holdings through the same account-sync path as manual edits.
- Help: `HELP` page → "Investor kit" section. Aliases: `FRED`, `RISKFACTORS`, `PEERS`, `INDUSTRY`, `PRICEREV`, `MYBRIEF`, `WEALTHFOLIO`, `REALRETURN`.

## Data sources (all free, no API keys)

- FRED public CSV download (`fred.stlouisfed.org/graph/fredgraph.csv`): CPIAUCSL, CPILFESL, UNRATE, FEDFUNDS.
- SEC EDGAR: submissions JSON, 10-K documents, company facts (quarterly revenue), XBRL frames (shares outstanding,
  revenue), `company_tickers_exchange.json`, and the EDGAR company list by SIC code.
- Yahoo Finance via the FYNX market proxy (adjusted closes, search headlines) and the spark endpoint (last closes for rivals).

## Rules kept

- Risk factors: only counts and FYNX topic labels are returned, never company text (same policy as EARNINGS).
- Broker files are parsed in the browser and stored only in this browser (`fx-term-kit-import`); nothing is uploaded.
- New pages are **not** behind a membership allowance yet. To gate one, call `T.premium(name, 'analysis', label)` in the plugin.

## Not done / follow-ups

- Live verification: the build sandbox could not reach SEC, FRED or Yahoo, so the four new server actions were tested
  on recorded-format fixtures only. Check `ECON`, `RISKS AAPL`, `RIVALS AMD` on the deployed site after release.
- The `rivals` action reads up to 8 EDGAR pages plus two large XBRL frames on a cold cache; it may be slow (20–60 s)
  the first time per industry. If the Vercel function times out, raise `maxDuration` for `fn/research.js`.
- `BRIEF` builds on open; a scheduled daily brief (push/email) is not wired up.
- `IMPORT` does not convert currencies; non-USD holdings are summed as-is (same as `PORT`).
