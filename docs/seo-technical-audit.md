# Technical SEO audit and release verification

Audit date: **2026-12-10**. Production was inspected without signing in, modifying account data, deploying code or changing DNS. The implementation checkout starts from `c2ce007b` on `main`; the preceding clean-URL and metadata PR is already merged.

## Production hosting and URL behavior

Production responses identify **Cloudflare in front of GitHub Pages**: the homepage returned `server: cloudflare`, `x-github-request-id`, `x-github-edge-region` and GitHub/Fastly cache headers. This is not a Firebase Hosting deployment. Firebase authentication and existing backend endpoints retain their existing routing.

The clean document URLs and metadata are deployed, but the reviewed Cloudflare redirect Worker is not evidenced as active. The following responses were observed on the audit date:

| Request | Observed behavior | Required canonical behavior |
| --- | --- | --- |
| `/terminal.html?desk=stocks&sym=AAPL` | HTTP 200 at the legacy address | One permanent redirect to `/terminal`, preserving the query |
| `/index.html?utm_source=seo-audit` | HTTP 200 at the legacy address | One permanent redirect to `/`, preserving the query |
| `/auth/login.html?returnTo=…` | HTTP 200 at the legacy address | Permanent redirect retaining the continuation; `private, no-store` |
| `/tools/position-size.html?pair=EURUSD` | HTTP 200 at the legacy address | One permanent redirect to `/tools/position-size`, preserving the query |
| `/learn/` | HTTP 404 | One permanent redirect to existing `/learn` |
| `http://www.fynxfinanceworld.com/terminal.html?desk=stocks` | HTTP 200; no HTTPS upgrade | One redirect to the HTTPS, www, clean destination |
| `https://fynxfinanceworld.com/terminal.html?desk=stocks` | HTTP 301 to www, then HTTP 200 at `.html` | One redirect combining the hostname and clean path |
| `http://fynxfinanceworld.com/terminal?desk=stocks` | HTTP 301 to **HTTP** www, then HTTP 200 | One redirect to the HTTPS www destination |
| An unpublished document path | HTTP 404 with branded recovery HTML | Preserve a truthful 404 |

The Worker now combines HTTPS, the canonical www hostname and known document aliases in one HTTP 308 response. It preserves query bytes and fragments, prevents canonical redirect loops and keeps authentication/handoff redirects private and uncacheable. The policy is limited to known public documents and the verified future Intelligence article case. API endpoints, assets, Firebase reserved paths, unknown URLs and non-GET/HEAD methods retain their existing behavior. Local preview origins remain local.

Future Intelligence `/slug/index.html` aliases are redirected only after a HEAD request confirms that the canonical directory exists. That request uses the canonical HTTPS origin, strips query state and credentials, and does not forward cookies or authorization headers. A failed or non-200 probe leaves the original request unchanged.

## Crawl and indexing evidence

- The main sitemap contains **199** URLs; the Intelligence sitemap contains **602**. All **801** addresses use clean canonical syntax and returned HTTP 200 during the combined crawl.
- **230 HTML bodies** were inspected: all 199 main-sitemap pages and 31 Intelligence samples. Every sampled sitemap page had one matching self-canonical, a title, a description, valid JSON-LD, and no `noindex` directive. Titles and descriptions were unique within this sample.
- **582 additional HEAD requests** checked the remaining article inventory and uncrawled navigation/download destinations. None returned a broken status.
- The HTML crawl identified **359** distinct same-origin navigation destinations and no literal `.html` navigation targets. All except the Cloudflare email-protection utility were checked or matched a successful response; that utility is not a product document and was excluded from document validation.
- The raw `/news/news` document lacked an H1. The Terminal's raw H1 was the placeholder `PAGE`, with only approximately 137 visible words before JavaScript. These findings informed the separate public-content work; changing the dashboard layout is unnecessary.
- Sampled profile, account settings, authentication, app handoff, developer workspace and query-reader pages already contained `noindex`. Regression tests require these policies and exclude private pages from both sitemaps.

`robots.txt` permits crawling so crawlers can observe `noindex`; authentication remains the boundary for account data. Blocking these pages in robots would hide their indexing directive. The live response also contains a Cloudflare-managed block that expresses content-use preferences and blocks named training crawlers. The repository does not own that injected block.

Lighthouse 12.8.2 reports the managed `Content-Signal: search=yes,ai-train=no,use=reference` line as an **unknown directive**, which accounts for its reported SEO score of 92 on the sampled pages. This tool compatibility warning is not evidence that Googlebot is blocked. Do not remove the site's content-use preferences merely to improve an automated score.

### Final review artifact versus the live baseline

The final packaged build contains **861 public HTML documents** and **806 unique URLs** across the main and Intelligence sitemaps: **203 main-site URLs plus 603 Intelligence URLs**. These counts describe the review artifact, while the 801-address crawl above describes the live production baseline; the new build has not been deployed by this task. The separate Google News sitemap is a freshness-specific subset and is not added again to the unique URL total.

The standalone `/news/news` document is preserved for existing navigation. Its duplicate search indexing is consolidated with `noindex,follow` and a canonical to `/news`. Its clean URL is not added to the Worker's moved-route list, so visitors retain that page and its query state. A dedicated regression verifies this distinction.

Product browser acceptance passed **262 desktop/mobile checks for 131 registry entries**, including visible guides, runtime metadata, cards, FAQ interaction and research history. The run recorded no uncaught browser errors. It allowed the public Firebase SDK and blocked other external service requests; it does not establish real provider authentication or account writes. The source-reference audit passed **42,291 internal references**. These artifact checks are separate from the live crawl.

## Loading measurements and bounded changes

Lighthouse **12.8.2** ran against production in a fresh, signed-out local Chrome instance. Mobile runs use Lighthouse's simulated mobile throttling; the desktop run uses its desktop preset. These are individual **lab observations**, not field Core Web Vitals, percentile measurements, or an INP assessment. Live feeds, advertisements, network conditions and machine load can affect the results.

| Production page | Profile | Performance score | LCP | Total blocking time | CLS |
| --- | --- | ---: | ---: | ---: | ---: |
| `/products` | Mobile | 91 | 3.02 s | 26 ms | 0 |
| `/tools/position-size` | Mobile | 48 | 4.38 s | 1,354 ms | 0.0015 |
| `/terminal` | Desktop | 55 | 5.89 s | 221 ms | 0.0015 |
| `/terminal` | Mobile | 12* | 18.01 s* | 2,665 ms* | 0.345* |

\* The mobile Terminal run reached the page-load time limit and reported that results may be incomplete. These values flag an investigation area; they are not a stable benchmark or evidence of a regression from this PR.

The position-size run estimated approximately 205 ms of connection savings for Google Fonts CSS and 461 ms for the separate `www.gstatic.com` origin used by authentication. These are Lighthouse opportunities, not measured improvements. The implementation conservatively adds font preconnect hints only when the document already declares a Google Fonts stylesheet; it does not infer providers from dynamically injected navigation or change authentication initialization. It reuses existing hints, supplies the anonymous cross-origin mode for the font host, ignores example markup in comments/scripts, and leaves fonts, providers, CSS loading, script order and page bodies unchanged.

Direct first-party CSS/JavaScript response measurements provide a separate payload baseline:

| Page | Direct files | Compressed transfer |
| --- | ---: | ---: |
| Terminal | 66 | 832 KB |
| Pro | 26 | 148 KB |
| Explore | 26 | 131 KB |
| Position size | 17 | 99 KB |
| Journal analytics | 10 | 39 KB |
| Products | 4 | 14 KB |

These counts exclude imported modules, third-party resources, images and runtime data. They are not total page weights. The live Lighthouse runs identify third-party advertising and authentication modules among unused startup bytes; this work does not remove those features. Public product explanations should remain lightweight and avoid initializing dashboard modules when they do not provide a visible product interaction.

The Worker also reuses its immutable route-manifest index rather than rebuilding hundreds of paths on every request. A five-sample local Node microbenchmark of 10,000 mixed document/asset lookups measured a median approximately **232 ms before** and **14.4 ms after** the index change. This is a routing CPU benchmark, not a page-speed or field-metric claim.

A separate, isolated desktop lab pair served the base Terminal document with and without the font hint, using gzip, the same script/assets and the same Lighthouse configuration. The only HTML difference was the 81-byte preconnect declaration. The full 11,324-byte dashboard body retained SHA-256 `80851dce2a6d4f6d5e2dcfb16e8c7ad39ad5fc382430dcfdb605fe8d7107655c` in both variants. The pair recorded LCP 3.82 s before / 3.40 s after, zero total blocking time in both, and identical CLS 0.00048. These single sequential observations are subject to network/cache variance and do **not** establish a promised production score improvement. Raw reports are `lighthouse-font-hints-before.json`, `lighthouse-font-hints-after.json`, and `font-hints-preview.json`.

### Final packaged mobile lab checks

After verifying that the target HTML files in `dist/` matched the final source files, a separate local server served the packaged artifact with gzip. Lighthouse used the same version, simulated mobile settings, fresh Chrome profile and 30-second load limit as the production mobile observations. Both runs completed without warnings or runtime errors:

| Packaged route | Performance | Accessibility | Best practices | SEO | LCP | Total blocking time | CLS |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `/financial-terminal` | 99 | 100 | 100 | 100 | 0.98 s | 138 ms | 0 |
| `/tools/position-size` | 90 | 94 | 100 | 100 | 2.86 s | 4 ms | 0.0023 |

These are **local packaged-artifact observations**. Local origin latency, cache behavior, third-party responses and the absence of Cloudflare's injected robots block differ from production, so subtracting these values from the live baseline would not measure the PR's production improvement. The position-size accessibility score matches its live baseline; no dashboard recoloring or redesign was introduced to change that score. Field Core Web Vitals remain unmeasured.

Additional HTTP checks against this gzip server confirmed that `/news/news?category=stocks` remains HTTP 200 with its intended noindex/canonical metadata, its `.html` alias redirects to that same standalone page with the query preserved, authentication redirects retain `private, no-store`, the new public product landing responds HTTP 200, and an unknown product URL returns the branded HTTP 404. Evidence: `packaged-lighthouse-summary.json`, the two `lighthouse-packaged-*-mobile.json` reports, and `final-http-checks.json`. The temporary benchmark server was stopped afterward; the root review server was not changed.

## Automated technical checks

Run:

```sh
node --test scripts/test-product-seo-technical.cjs scripts/test-clean-urls.cjs
```

The combined suite passed **19 tests** against the final source inventory. It derives document coverage from the current public inventory, so new product pages automatically enter the route checks. It verifies:

- A single permanent HTTPS/www/clean-path redirect across the full published manifest, including directory aliases and existing moved destinations.
- Original authentication continuation bytes, private redirect cache policy, and unchanged non-document and mutation requests.
- Credential-free future-article probes and failure-safe origin behavior.
- Canonical absolute first-party links without rewriting external publishers or query contents.
- Private page `noindex`, exclusion from both sitemaps, and crawlability of the indexing directive.
- Unique, self-canonical HTTPS sitemap documents with no private or duplicate alias entries.
- The standalone `/news/news` remains accessible; its duplicate indexing is consolidated with `noindex` and a canonical to `/news`, without redirecting its existing clean URL.
- Conditional, idempotent font hints without changing dashboard markup or script order.
- Optional preview compression with identical decoded HTML/JavaScript, correct MIME and HEAD responses, unchanged redirects and branded 404 responses.
- Existing draft ownership, legacy bookmark/universal-link support and authentication gate regressions.

Raw evidence is stored in the audit workspace at `fynx-product-seo-20261210/audit/technical/`: response bodies and headers, `production-probes.json`, `domain-redirects.json`, `production-crawl.json`, `document-link-status.json`, `production-assets.json`, Lighthouse JSON reports, `route-index-benchmark.json` and test logs. No authentication codes or real account records were used in the probes.

For packaged lab measurements, `PREVIEW_COMPRESSION=1 npm run preview:site` enables gzip for text resources. Ordinary preview behavior remains unchanged unless opted in. Local and production runs still differ in network/origin behavior; a local score must not be presented as a measured production improvement.

## Release activation and verification

No deployment, Cloudflare configuration change or account operation was performed for this audit. Merging the repository changes alone does not prove the HTTP redirects are active.

1. Publish the reviewed Pages artifact using the existing workflow and confirm that the clean product URLs and public metadata return the intended documents.
2. Review existing Cloudflare routes in the `fynxfinanceworld.com` zone. Both `www.fynxfinanceworld.com/*` and `fynxfinanceworld.com/*` are declared in `cloudflare/wrangler.jsonc`. If another Worker owns either route, integrate this handler rather than replacing that Worker blindly.
3. After release authorization, activate the reviewed handler with the existing account and zone:

   ```sh
   npx wrangler deploy --config cloudflare/wrangler.jsonc
   ```

4. Verify the actual edge with HEAD/GET requests, without real action codes:

   ```sh
   curl -I 'http://fynxfinanceworld.com/terminal.html?desk=stocks&sym=AAPL'
   curl -I 'https://www.fynxfinanceworld.com/auth/login.html?returnTo=%2Fworkspace'
   curl -I 'https://www.fynxfinanceworld.com/learn/'
   curl -I 'https://www.fynxfinanceworld.com/terminal'
   curl -I 'https://www.fynxfinanceworld.com/fynx-release-check-not-a-page'
   ```

   Expect one 308 to the final HTTPS www clean document for legacy aliases, `private, no-store` for authentication redirects, no redirect from the canonical document, and a genuine 404 for the unpublished path. Follow the Location once and confirm HTTP 200 rather than another redirect. Verify a legacy bookmark with a fragment in a real browser, since fragments are not transmitted to the HTTP server.

5. Repeat the sitemap/private-page checks and the packaged browser suite. Confirm authentication continuation, existing workspaces and platform preview fetches. Actual provider login, account writes, field Core Web Vitals and remote social-preview cache refreshes require their own evidence; they are not implied by the lab checks.
