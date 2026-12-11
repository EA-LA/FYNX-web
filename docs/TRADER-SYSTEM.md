# FYNX Terminal · TRADER system

Added 2026-12-10 as an expansion of the existing Terminal. Nothing was removed or replaced.

## Phase 1 (this change)

A collapsible **TRADER** bar sits directly below the desk bar and *Find any market*, above the existing panels. Its collapsed state is remembered. It opens Terminal pages (routes have no dash because the page router accepts `#[a-z]+`):

| Bar label | Route | What it does |
|---|---|---|
| Overview | `#trader` | Daily, weekly and monthly P/L, win rate with 95% Wilson range, profit factor, expectancy, average win and loss, average planned R:R, max and current drawdown, best and weakest market, discipline score, recorded costs |
| Daily Plan | `#tplan` | Limits (risk per trade, daily loss, max trades, minimum R:R), approved strategies, markets to avoid, watchlist, checklist, templates, no-trade day, upcoming high-impact events, review generated from today's journal |
| Validator | `#tvalid` | Pre-trade check against the plan: verdict is Rules Satisfied, Caution, Rules Not Satisfied or Insufficient Data. A failed required rule always decides the result. Advisory only. |
| Risk | `#trisk` | Position size for forex, stocks, crypto and futures (FYNX contract specs), money at risk, notional and leverage, R:R and break-even win rate, daily, weekly and monthly loss limits measured from the journal |
| Probability | `#tprob` | Win and loss probability, expected value, payoff, break-even win rate, chance of losing streaks (exact), risk of ruin under stated assumptions (exact dynamic programming, not a random simulation) |
| Analytics | `#tstats` | P/L and win rate by market, session, weekday, direction and planned R:R |
| Discipline | `#tdisc` | Documented checks: days over the trade limit, trades with no stop, planned R:R under the minimum, busier-than-usual days after a losing day |
| Scanner / Backtest | `#scan`, `#btest` | Links to the existing pages (not duplicated) |

### Data and honesty rules
* Source: the signed-in user's journal (`users/{uid}/trades`, read-only through `assets/js/terminal/journal.js`). It now also passes `entry`, `sl`, `tp`, `fees`, `swap` and `currency`.
* No sample, random or simulated numbers. Fewer than 10 trades shows **Insufficient data**. Strategy-level statistics show Insufficient data until the journal records a strategy.
* Realized P/L is used as recorded. Fees and swap are shown separately and never subtracted a second time.
* An economic calendar whose window has ended is treated as unavailable, never as "no events".

### Code
* `assets/js/terminal/trader-math.js`: deterministic engine (UMD), tested by `scripts/test-trader-math.cjs` (in `npm test`).
* `assets/js/terminal/trader-desk.js`: Terminal plugin (`FynxTerminalPlugins`), pages and the TRADER bar.
* `assets/css/terminal-trader.css`: styles.
* Settings are stored under `fx-term-tr-*` localStorage keys, which `saved-settings.js` already syncs to the account across devices.

## Later phases (not built yet, and no placeholder pages)
Strategy Builder with versioning, provider-backed Backtesting Lab extensions (walk-forward, Monte Carlo on price history), Paper Trading and Market Replay, an AI Trading Coach grounded on these statistics, the Trader Development Program and the Trading Performance Score. Paper trading and strategy versions need new synced domains in `backend/account-sync-*`, which means a backend deploy.

## Community vote (home)
The S&P 500 keeps `communityVotes/{day}/votes/{uid}` (it feeds the Mood Index). Other markets use `communityVotes/{day}/markets/{market}/votes/{uid}`. **Deploy `backend/rules/firestore.rules`** for those votes to save. Until then the box shows "Voting on this market is being switched on" for markets other than the S&P 500.
