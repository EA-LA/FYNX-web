# Product SEO content and source boundaries

Reviewed 10 December 2026. The content registry is `content/product-seo.cjs`; the implementation and original documentation remain the source for product behavior. It exports 131 public page definitions, 59 company-catalog strategies and 29 strategies for tools embedded in lessons.

## What the registry changes

Each definition contains a distinct page title, description, primary task, audience, availability, related routes and visible questions with answers. Existing calculator formula blocks, Pro worked examples, lessons and application controls remain intact. Additive text fills a missing purpose, usage or interpretation gap. Lesson tools receive specific FAQs while retaining their existing substantial lessons and their canonical URLs.

The private Journal, My workspace, My Accounts and Your News destinations remain private. Public explanations live at `/tools/trading-journal`, `/tools/saved-research-workspace`, `/tools/trading-account-analytics` and `/news/personalized-financial-news`. `/financial-terminal` explains the Terminal and links to its unchanged interactive workspace. The public `/` landing page represents Finance World; `/home` remains the personal overview. Partnership information uses `/partnerships`, with the existing contact action retained.

Seven external products keep the canonical sites that own them. This repository does not create thin copies of their landing pages. The company and contact entries remain information pages, not invented software products or reviews. Existing aliases keep their intended canonical targets.

The standalone `/news/news` route is a presentation alias of `/news`. The original News integration specification (`docs/NEWS-INTELLIGENCE-2026-10-25.md`) intentionally gives both entry points the same generated application fragment, and existing homepage links and saved research return paths still use the standalone route. It therefore remains directly accessible with its existing controls and layout, while its canonical URL points to `/news`, its robots metadata excludes it from indexing, and the public discovery inventory and sitemap omit the duplicate. It does not redirect. Only the standalone fragment's first hero heading becomes an H1; `/news` keeps that hero as an H2 beneath its existing page H1. The shared desktop and mobile heading rules preserve its appearance.

## Primary implementation evidence

| Product area | Owning evidence | Content boundary |
| --- | --- | --- |
| Free calculators | `content/tool-guides.cjs`, dedicated tool HTML and calculator scripts | Preserve actual inputs, unit conventions, formulas, worked examples and omitted costs. |
| Journal and Pro tools | `content/product-guides.cjs`, `assets/js/pro-catalog.js`, `backend/consumer-core.cjs` | Public examples are separate from paid execution/saving; six Essential tools, Plus portfolio stress, Professional drawdown simulation. |
| Research Desk | `assets/js/research/routes.js`, `assets/js/research/personal.js`, `assets/js/research/store.js` | Selected-company screener, reported SEC facts, equal-size heatmap tiles, manual holdings, guest versus account storage, visible-page price alerts. |
| Shared workspace | `assets/js/shared-workspace.js`, `assets/js/account-sync.js` | Only supported account record types; no publication of private records or automatic broker reconciliation. |
| My Accounts | `assets/js/accounts/app.js`, existing catalog status | Connections depend on the separate service and enabled providers. Forms and source code are not proof of activation. |
| API core families | Public `/api/` family pages, `api/workspace.js`, `scripts/test-api-capabilities.cjs` | Risk, Indicators, Markets, Portfolio and Prop Firm Rules offer developer-beta test access; caller-supplied data and defined schedule coverage. |
| API preview families | `/api/finance`, `/api/options`, `/api/journal`, `/api/strategy-lab`, `/api/pre-trade`, capability tests | Preview and activation boundaries remain explicit. A documented endpoint or sample response does not mean that an existing key can call it. |
| Learning tools | `content/lesson-tools.cjs` and existing `/learn/lessons/` pages | Twenty-nine functioning worksheets/calculators keep their rich lesson homes; no duplicate doorway pages. |
| Market data tools | Existing `/markets/` pages and their source disclosures | Distinguish reference rates, weekly CFTC reports, provider charts, daily VIX closes and one-venue best-quote snapshots. |

The research portfolio storage description was reconciled with current source: guest data is local, while supported signed-in holdings and cash use account storage. Older broad wording that all records were browser-only is insufficient.

## Public external evidence

HTTP inspection on 10 December 2026 returned 200 for all seven external catalog destinations. Status is stated conservatively and does not imply a transaction or authenticated service test.

| Destination | Observed public scope |
| --- | --- |
| [FYNX Mobile](https://site.fynxfinanceworld.com/) | iOS download; some features require an in-app subscription; Android is in development. |
| [FYNX Funded](https://www.fynxfunded.com/) | Simulated evaluation; new purchases paused; eligibility does not guarantee payouts. |
| [FYNX Wallet](https://ea-la.github.io/FYNX-Wallet/) | Public response is a JavaScript shell; retain the catalog's waitlist status without claiming active wallet functionality. |
| [Fynx Money](https://ea-la.github.io/fynx-finance-world/) | Early-access waitlist, planned pricing, and connections dependent on approval. |
| [Public roadmap](https://roadmap.fynxfinanceworld.com/) | Product direction and planned work, not evidence that a feature is already available. |
| [FYNX Journal publication](https://blog.fynxfinanceworld.com/) | Public articles and product updates, distinct from the private Trading Journal. |
| [FYNX Docs](https://ea-la.github.io/fynx-docs/) | External product documentation. |

## Search intent and measurement

`content/seo-keyword-measurements.json` stores the actual OpenSEO / DataForSEO response with market, date and requested phrases. It is a US-English national estimate, not FYNX traffic. Missing rows or null values mean unavailable; they are never converted to zero.

A product's `primaryKeyword` is the task it serves. `metrics.primaryMonthlyVolume` describes only an exact primary-keyword match. If the primary has no usable volume and a related secondary has measured volume, the registry records that secondary in `metrics.measuredKeyword` with `matchType: secondary`; the primary volume remains null. `keywordDifficulty` is the provider's organic-difficulty estimate. `competition` is paid advertising competition and is explicitly labeled as such. Neither is a ranking promise.

Representative public searches informed vocabulary, including [TradingHours API documentation](https://docs.tradinghours.com/), [PortfoliosLab asset correlation](https://portfolioslab.com/tools/asset-correlations), and [Investor.gov's compound-interest calculator](https://www.investor.gov/financial-tools-calculators/calculators/compound-interest-calculator). These sources informed task terminology rather than product claims or copied prose. Company-financial research links to [SEC EDGAR API documentation](https://www.sec.gov/search-filings/edgar-application-programming-interfaces) as the underlying public-data reference.

No search result, third-party metric, repository test or illustrative response is presented as proof that Google has indexed a page, that traffic has increased, that a preview service is activated, or that a customer achieved a financial result. No ratings, reviews, customer counts, affiliation claims or paid placements were invented.
