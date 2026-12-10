# FYNX product discoverability upgrade — 2026-12-10

## Scope and outcome

This review changes URL normalization, public product explanations, metadata, sharing assets, publication identity and automated SEO checks. The Terminal dashboard body is byte-for-byte unchanged from base `c2ce007b83f63ae98145bcb9d7d5a9b69d37ddc1`. Existing calculators, account storage, authentication, subscriptions and provider integrations retain their operating logic. Test fixtures were repaired where they still assumed old URLs or raced asynchronous initialization; no financial engine was changed.

| Inventory | Count / result |
| --- | --- |
| Catalog products and resources audited | 59 across seven groups |
| Catalog destinations hosted in this repository | 52, each with a public discovery strategy |
| Separate external destinations | 7, audited and mapped without creating thin duplicate pages here |
| Public product/learning pages optimized | 131 |
| Embedded lesson tools individually mapped | 29, retained inside their useful existing lessons |
| HTML routes audited | 861 |
| Indexable canonical pages | 806: 203 primary + 603 Intelligence |
| Private, utility and duplicate routes excluded from indexing | 55 |
| Existing Intelligence articles retained | 600; future rolling-feed expiry preserves published URLs |
| New product-specific social cards | 131, each 1200 × 630, using the official FYNX mark and licensed Inter font |
| Non-branded and supporting keyword phrases requested | 356 US-English candidates |
| Returned provider keyword rows | 100; normalized provider rows are not a guaranteed one-to-one match with requests |
| Product pages with a usable measured primary or secondary phrase | 60; remaining measurements are explicitly unavailable |

The complete route/title/description/schema/indexability inventory is [`seo/page-inventory.json`](seo/page-inventory.json). The complete catalog and additional-product keyword map is [`product-search-intent.md`](product-search-intent.md). Source and availability evidence is in [`product-seo-content-sources.md`](product-seo-content-sources.md).

## URLs and product content

Established functional URLs stay in place. Known `.html`, directory-index and slash variants are normalized by the route manifest. The Cloudflare Worker coalesces HTTPS, www and document-path normalization in one permanent 308 while preserving query bytes and private authentication cache protection. Unknown pages retain a real 404. This must still be activated and verified on the production Worker; the audit observed legacy `.html` and HTTP www pages returning 200 before this change.

Five new public guides make private or complex features discoverable without exposing saved work:

| Public guide | Existing feature destination |
| --- | --- |
| `/financial-terminal` | `/terminal` |
| `/tools/saved-research-workspace` | `/workspace` |
| `/tools/trading-account-analytics` | `/profile/accounts/` |
| `/news/personalized-financial-news` | `/news/your-news` |
| `/partnerships` | `/contact?topic=partnerships` |

The existing `/tools/trading-journal` guide serves Journal discovery. Private journals and account screens remain `noindex`. The standalone `/news/news` interface remains functional, with canonical `/news` and `noindex,follow`; its duplicate search-library entry is removed. Existing links to that standalone interface continue to work.

Each configured public page has a curated title, description, audience/access explanation, useful FAQs, related links, canonical and social identity. Existing formulas, examples and controls stay prominent; extra content is appended below the working tool. Research client navigation updates the guide, title, description, canonical, schema and sharing image together. Learning templates preserve the new identity after JavaScript executes and no longer produce `//learn/` canonicals.

## Search strategy and measurement

Keyword measurements come from OpenSEO/DataForSEO, retrieved on 2026-12-10 for the United States in English. The raw, reproducible evidence is [`content/seo-keyword-measurements.json`](../content/seo-keyword-measurements.json). Search volume is an estimate, not FYNX traffic. Organic keyword difficulty and paid advertising competition remain separate; missing data is not converted to zero.

| Candidate phrase | Estimated monthly searches | Provider organic difficulty, 0–100 | Useful destination |
| --- | ---: | ---: | --- |
| crypto profit calculator | 3,600 | 3 | `/tools/crypto` |
| stock market heatmap | 5,400 | 23 | `/tools/research-heatmap` |
| free trading journal | 1,600 | 22 | `/tools/trading-journal` |
| forex market hours | 1,600 | 37 | `/tools/market-hours` |
| economic calendar today | 1,600 | 75 | `/calendar` and the existing explanatory calendar guide |
| financial news today | 8,100 | 100 | `/news` and attributed article discovery |

These are candidate priorities, not ranking promises. The Terminal guide describes its actual workflow and limits; it makes no claim of Bloomberg data, licensed terminal parity, brokerage execution or guaranteed real-time coverage. Paid products, previews, waitlists and paused services keep their actual availability distinctions. No ads, campaigns, artificial traffic or tracking services were activated.

## Publication and maintenance

The news publisher now preserves original publication dates, advances modification dates only when content changes, retains old URLs/source IDs after stories leave the active feed, and creates an archive plus a 48-hour news sitemap. Visible attribution links lead to original reporting. Only verified, source-bound, licensed and unexpired images enter article schema. Brand artwork remains the social fallback. No ratings, reviews, prices or VideoObject facts are invented.

The reusable registry is [`content/product-seo.cjs`](../content/product-seo.cjs). `npm run build:site` applies product content, generates cards, refreshes truthful catalog copy, finalizes metadata/links/cache versions, and rebuilds sitemaps and the audit inventory. The full source build invokes the same final pass in a fresh process to avoid retaining the preceding generators' large DOM heap. Scheduled Intelligence publishing uses the dependency-free shared product renderer so it cannot erase the hub's guide or FAQs.

CI checks missing/duplicate metadata, accidental public `noindex`, canonicals, sitemaps, schema structure, social image existence/dimensions, broken links, legacy links, routing, private exclusions, news publication retention and default-off campaign attribution. The campaign helper is not loaded by production HTML and makes no network calls or persistent identifiers.

## Validation

| Check | Result |
| --- | --- |
| `npm ci --no-audit --no-fund` | Passed |
| Production presentation build | Passed; a repeated build changed zero output files |
| Full source-generator build in an isolated copy | Passed after isolating the final SEO pass from the retained generator heap |
| `npm run test:seo` | 88 focused tests passed; 42,291 local references checked across 861 pages |
| Full-build SEO gate | 87 tests passed; 42,976 generated references checked |
| `npm test` | Passed, including auth/reset/MFA, drafts, advertising disabled, membership and Terminal suites |
| `npm run test:tools` | Passed, including 537 Node test cases plus the standalone calculator/tool suites |
| `npm run test:api` | Passed: 17 API pages, 45 OpenAPI paths, seven capability tests |
| `npm run test:discovery` | Passed |
| Saved-state, routing history, reader links and storage-clear checks | 75 tests passed |
| Packaged HTTP acceptance | 861 legacy/direct route pairs, crawler metadata/image fetches and truthful 404 passed |
| Existing site browser acceptance | 28 desktop/mobile page checks, reload, old bookmark query/fragment, auth return links and saved portfolio passed |
| Product browser acceptance | 262 desktop/mobile page checks, visible/usable FAQs, runtime canonical/card identity and research navigation/back passed |
| Image layout review | 1,105 text lines across all 131 cards measured without horizontal clipping; representative PNGs visually inspected |
| Existing-page preservation audit | No removed controls, forms, handlers or element IDs across 126 existing configured product pages |
| News integration and heading tests | 34 passed on both Node 22.24.0 and Node 24.13.0 |
| Catalog search and featured-card consistency | Nine passed on both Node 22 and 24; assertions cover current searchable copy and exclude preview-only labels |
| Calculator/API proof | Passed: 16 parity cases, invalid-input rejection, six-route access restriction, 16 adapters plus unsupported-gold rejection and controller gates |
| Historical Funded comparison | Nine synthetic cases ran against committed reference `dc83d0b3b30a40790b84e18f7fda52ac0495f62c`; four equivalent and five already-documented policy differences. This is not current customer-history or production parity. The user's modified Funded checkout was untouched. |
| Google Rich Results Test | Article and calculator code submitted; Google returned “Log in and try again.” No eligibility result claimed. |

The standalone News integration suite initially exposed three failures that also reproduced on unchanged base `c2ce007b`. Two expected wording superseded by commit `a2a626f656`; one timer fixture invoked only the TV refresh interval rather than all due minute intervals after `fc7cd35406`. Those test contracts were corrected, with stronger cached/unavailable-state and unchanged-date checks. All 34 now pass on Node 22 and 24; provider logic and the original expiration thresholds were unchanged.

The production crawl found all 801 pre-change sitemap URLs responding successfully and no broken checked internal document targets. Lab loading measurements and their limitations are in [`seo-technical-audit.md`](seo-technical-audit.md). The final gzip artifact measured Lighthouse mobile performance 99 for the new Terminal guide (LCP 0.98 s, CLS 0) and 90 for Position Size (LCP 2.86 s, CLS 0.0023), with SEO 100 for both. These are single lab observations on a local artifact, not comparable proof of a production gain. Field Core Web Vitals are unavailable without the connected property; lab observations do not establish a field pass.

## Remaining release and owner actions

- Review and deploy the website and Cloudflare redirect Worker, then verify HTTP/HTTPS, apex/www, old bookmarks, authentication return paths and existing saved workspaces on the production origin.
- Connect the owner's existing Search Console property to the prepared OpenSEO project. Domain verification, sitemap submission, live URL inspection and actual indexing/performance reports remain unverified without that access.
- Complete signed-in Google Rich Results Test and live URL inspection. Descriptive SoftwareApplication/WebApplication markup without genuine reviews and offer data is not claimed eligible for Google's software rich result.
- After release, refresh LinkedIn/Facebook preview caches and inspect draft X, WhatsApp and iMessage previews. No social post or message was sent.
- Check a live owner test account's sign-in, subscription and saved-workspace flow after deployment. Local tests do not prove external identity, billing or data providers are currently healthy.

Exact instructions are in [`seo-search-console-and-release.md`](seo-search-console-and-release.md). News eligibility and advertising/privacy boundaries are in [`seo-news-and-campaign-readiness.md`](seo-news-and-campaign-readiness.md). Search engines decide indexing and ranking; neither acceptance nor customer acquisition is guaranteed by this pull request.
