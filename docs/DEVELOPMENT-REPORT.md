# FYNX development report: proprietary intelligence and human performance

Last updated 2026-12-11. This report covers the two programme briefs ("Proprietary Infrastructure and Competitive Advantage", "Global Information & Human Performance Intelligence"). It separates what is **verified** (built and tested, with the test named), what **exists already** (found in the audit, not changed), and what is **planned** (not built). Nothing planned is presented as available on the site.

## 1. Audit: what already exists

| Area (brief section) | Status | Where |
|---|---|---|
| Daily market history, 17 markets, 10 years, provenance per file (A3) | Exists, now refreshing again | `research-data` branch, `scripts/refresh-public-research.cjs` (hourly). Was frozen 23 Nov–10 Dec because Dukascopy denied GitHub runners; Yahoo fallback (PR #1060) verified in run 48682882222, bars now to 2026-12-10. |
| Tick/M1 history store, importer, nightly job (A3) | Exists, not deployed | `backend/quant/*`, `docs/quant-data.md`. Needs a persistent host and operator credentials. |
| Economic calendar, CFTC positioning, VIX, DOL claims release days (A3) | Exists | same job; `factors.json`, `calendar.json` |
| Event studies (A4) | Partial | Quant Analyst `/api/quant/eventstudy` (private API, not deployed); Edge Radar claims moves; Terminal earnings preview. No public, growing event memory until this work. |
| Knowledge graph (A5) | Missing as a graph | Geographic layers exist (Terminal WORLD satellite map, world-intel). Company ↔ person links now come from Wikidata in News search (PR #1068). |
| Quant models (A6) | Exists, several | Edge Radar (regime, factors, COT), Quant Analyst, Strength, Factor loop, ML lab, Probability engine (Trader). |
| Indices (A7) | Partial | FYNX Mood Index (home; built from the community vote and published data). No documented benchmark index family yet. |
| Research publishing (A8) | Exists | FYNX Intelligence: source-linked stories with evidence checks (`backend/published-intelligence.cjs`, `scripts/build-intelligence.cjs`), archive, method page. |
| Professional network (A9) | Partial | Accounts, profiles, shared profile, community vote. No verified-credential network. |
| Broker/account integrations (A10) | Partial | MT4/MT5/cTrader/IBKR/Binance/Bybit/file connectors under `profile/accounts/connect/*` (read-only analytics). No execution, by design. |
| AI layer (A11) | Exists, model-independent | `fn/assistant.js` (Groq, Gemini fallback, FYNX data in context, no advice); Intelligence narratives can use Anthropic with draft rejection. |
| Commercial API (A12) | Exists (beta) | `backend/developer-*` (keys, plans, metering, billing events, security tests), `api/*`, OpenAPI, `docs/API-BETA.md`. |
| Security (A13) | Exists | Firestore rules + emulator tests, owner access, server-side algorithms in functions, account sync contract. |
| Newsroom (B2) | Exists, broad | Editions, desks, FYNX briefs with "Why it matters", source attribution, timestamps, Your News personalization, notifications, news search for any person/company (PR #1068), site-wide translation (PR #1068), FYNX TV. **Missing:** read aloud, adjustable text size, "How this affects you", beginner/advanced reading mode. |
| Trading psychology education (B7) | Exists | `trading-psychology.html` (biases, pre-trade checklist, after win/loss). |
| Journal coach, discipline, protection rules (B8, B11) | Partial | `assets/js/journal-coach.js` (journal-only insights with sample sizes), Terminal TRADER: Daily Plan (max risk, max daily loss, max trades), Discipline, Analytics (PR #1060). Alerts are informational; FYNX does not enforce at a broker. |
| Health centre, readiness check, Human Performance hub (B3–B6, B10) | Missing | — |

## 2. Completed in this round

### FYNX Market Memory (A4), branch `fynx/intelligence-foundation-1210`
- **Event history collector** `backend/market-memory/events.cjs`, run by the hourly research job, published as `events.json` next to the bars:
  - Federal Reserve decisions read from the statement links on federalreserve.gov meeting calendars (2016 onward). Hike/cut/hold from the FRED target-range series DFEDTARU; "unknown" when that series has not updated. Committee statements without minutes and without a rate change (e.g. 2019-10-11 bill purchases, 2020-03-23 facilities) are marked `other` and excluded from decision statistics. A parse with fewer than 8 statements in any complete year is rejected and the previous file kept.
  - US jobless claims release days (Department of Labor), reused from the Edge job.
  - A permanent archive of high/medium-importance releases with actual, forecast and previous values. It only grows (FYNX-owned surprise history from 2026-12-11 onward; not back-filled).
  - **Verified on GitHub** (branch check run, publishing disabled): 94 statements parsed, outcomes matched the published history (e.g. Dec 2016 hike; 2019 cuts; 2020-03-03 −50 bp unscheduled, 2020-03-15 −100 bp; 2022 hikes of up to 75 bp; 2024–25 cuts), 199 claims days, 27 archived releases.
- **Statistics engine** `assets/js/market-memory-core.js` (browser and Node): close-before-event base (no look-ahead), event-day / 7-day / 30-day windows, ordinary-day baseline from the same history, Wilson 95% interval, Welch t-test, size ratio, ATR-normalised moves, average path ±1.96 SE, surprise vs forecast. Minute and hour windows (1m–4h) are reported as needing intraday prices, never estimated from daily bars.
- **Views:** public page `/market-memory` and Terminal page `MEMORY` (also on the TRADER bar), same engine and data.
- **Workflow safety:** runs of the research job on any branch other than `main` no longer publish; they upload what they built.
- **Tests:** `scripts/test-market-memory.cjs` (14 tests) in `npm test`; page checked in a browser on desktop and phone with the real decision list.

### FYNX Human Performance Intelligence (B3–B11), branch `fynx/human-performance-1210`
- Terminal product (command `HPI`, button "Performance" on the TRADER bar, shortcut in Account settings): Overview, Readiness, Health, Nutrition, Psychology, Loss Intelligence, Protection, Coach.
- **Readiness check** (`assets/js/hpi-core.js`): 12 questions plus an optional substances question → GREEN / YELLOW / RED with every reason and next step; incomplete answers give no status. Educational, not clinical.
- **Health Centre** (22 topics) and **Nutrition** (9 cards): each covers what it is, body, concentration, trading, warning signs, alternatives, when to seek help, and sources (NIH NHLBI/NIAAA/NIMH/NCCIH, CDC, WHO, FDA, AAO, NCPG, SAMHSA, 988). Marked as awaiting review by a qualified health professional.
- **Psychology Centre**: 17 behaviours with example, signs, exercise, strategies; links to the existing `/trading-psychology` guide (not duplicated).
- **Loss Intelligence**: patterns from the trader's own journal (over-trade days, trades after two losses, missing stops, planned R below the plan minimum, markets outside the approved list, notes mentioning emotions, readiness days, weakest session and weekday). Shown only with ≥5 trades per group; "early" under 15; worded as associations. Daily–yearly reports. States what the journal does not record (lot size, time, mood tag).
- **Protection rules**: daily loss, trade count, losing trades, session length, break reminders, cooldown, rest days. Alerts only; FYNX never blocks orders.
- **Coach**: `fn/assistant.js` gains a `mode: 'coach'` prompt (no profit guarantees, no trading to recover losses, no diagnosis or substances, crisis and gambling resources). Statistics are shared only when the trader ticks the box for that question. If AI is off or fails, a built-in coach answers from the Psychology Centre and the journal. Crisis language shows 988 / emergency contacts first, before any AI call.
- **Privacy:** readiness answers are stored only on the device, only after consent, under a key the account sync never reads; "Delete my readiness data" removes them. Not used for advertising.
- **Tests:** `scripts/test-hpi-core.cjs` (11 tests, in `npm test`); Terminal e2e 136/136; browser checks of every section on desktop and phone with a seeded journal.

### Earlier in this programme (merged)
- PR #1060 account sync, workspace, profile, multi-market vote, Terminal TRADER system, Edge Radar fallback, regime map.
- PR #1068 site-wide translation, news search, newsroom SEO.
- PR #1070 (open) new FYNX logo.

## 3. Planned next (not built)

1. **Human Performance v2:** journal fields for lot size, entry time and a mood tag so size-after-loss and time-of-day patterns can be measured; optional encrypted account sync of readiness history; professional review of the health content.
2. **Newsroom reading tools (B2):** read aloud (browser speech), text size, beginner/advanced reading, "How this affects you" on briefs (only where the brief's own facts support it).
3. **Market Memory v2:** ECB and Bank of England decisions; CPI and payrolls with consensus surprise once the archive has enough rows; intraday windows when an intraday archive with a release-time feed is available.
4. **Indices (A7):** only with a written methodology, back-history computed from archived inputs, and validation, starting with a Market Stress index from VIX, cross-asset volatility and COT extremes already archived.
5. **Knowledge graph (A5):** start from Wikidata relations already used by News search (person ↔ company ↔ ticker ↔ country), stored with source IDs.

## 4. Data licensing and dependencies

- Federal Reserve and DOL material: US government works (public domain). FRED series used under FRED terms with attribution.
- Dukascopy and Yahoo Finance prices: displayed with attribution; redistribution as a commercial dataset (A12) needs licences before sale.
- Forex Factory calendar: already published on the site; the archived actual/forecast values must not be sold through the commercial API without a licence.
- Wikipedia/Wikidata (news search): CC BY-SA / CC0, attribution shown.

## 5. Costs and blockers

- No new paid service was added. The hourly job runs on the existing GitHub Actions allowance.
- Intraday reaction windows need a paid or licensed intraday feed and a persistent store (Quant service host).
- `backend/rules/firestore.rules` changes from PR #1060 still need a manual deploy (community votes for markets other than the S&P 500).

## 6. Security notes

- Market Memory is computed in the browser from public files; no private algorithm or credential is shipped.
- The research job's publish step is now limited to `main`, so a branch cannot overwrite production data.
