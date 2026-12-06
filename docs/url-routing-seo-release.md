# Clean URLs, page identity and sharing

Finance World is served by GitHub Pages behind Cloudflare. The production response headers and the Pages workflow were checked on 2026-12-06. Firebase serves the existing backend and authentication; it is not the website's static host. This change therefore uses a Cloudflare route Worker for permanent HTTP redirects and retains the current Pages origin.

## URL contract

- File pages use extensionless paths: `/terminal`, `/journal`, `/calendar`, `/tools/research-desk`, `/pro`.
- Directory indexes keep a trailing slash: `/api/`, `/markets/`, `/intelligence/`, `/profile/accounts/`.
- Existing `.html` bookmarks receive HTTP 308 redirects. Queries are retained byte-for-byte. Browsers retain fragments through the redirect; a real Chromium bookmark check covers this behavior.
- The existing heatmap, options-payoff and waitlist aliases redirect directly to their established final destinations, retaining query state.
- Only published document routes are normalized. Unknown URLs remain truthful 404s; assets, API requests and Firebase reserved paths are not rewritten to a catch-all page.
- Newly published Intelligence `/slug/index.html` aliases are checked with an origin HEAD request before redirecting, so the publisher does not require an edge deployment for every new article. The probe strips query state and does not forward credentials.
- Authentication and app-handoff redirects use `private, no-store`. The Worker does not log action codes, tickets or return destinations.

The document manifest is generated in `assets/config/url-routes.json`. Legacy storage identities, per-account draft isolation, saved resources, reading history, return destinations and universal links accept both route forms. Already-delivered notifications also retain their article destinations when their stored links use `.html`.

The migration refreshes 132 browser modules with a shared cache identity, including modules that import changed dependencies. A dependency-graph regression prevents an old cached importer from retaining the previous route behavior. Pro's saved news drafts accept all supported legacy `.html` return paths and generate clean resume links without changing their ownership or expiry checks.

## Build and publishing

`npm run build:site` updates the existing pages' metadata, internal URLs, directory links and browser asset identities. It intentionally preserves the committed product markup. The Pages and Vercel packaging paths use this command. Content generators remain separate and apply the same final identity passes when invoked.

```sh
npm ci
npm run build:site
npm run test:seo
node scripts/package-static.cjs
node scripts/test-site-http.cjs
npm run preview:site
# In another shell, with Chrome available:
npm run test:site-browser
```

The Pages artifact is `dist/`, including CNAME, `.nojekyll`, public assets and the Apple association document. Backend source, build scripts and dependency directories are excluded. The MapTiler configuration is still injected from the existing secret before packaging.

Release sequence after review:

1. Publish the Pages changes, including the JavaScript that accepts both URL forms. Verify `/terminal`, `/auth/login`, `/tools/research-desk` and a nested directory route return the intended pages.
2. Activate the reviewed Worker using the existing Cloudflare zone and origin:

   ```sh
   npx wrangler deploy --config cloudflare/wrangler.jsonc
   ```

3. Verify an old document bookmark returns 308 to its clean destination, a query-bearing auth link retains its state, unknown pages remain 404, and clean URLs do not redirect repeatedly. Do not replace an existing Cloudflare route blindly: integrate this handler if the zone already has a Worker covering the same route.
4. Verify both production sitemaps and representative image URLs. Use the platforms' preview inspectors or actual share composers after publication to refresh their caches.

The PR does not deploy the Worker, change DNS, migrate hosting, modify Firebase configuration, or publish a release.

## Page identity and images

All 855 published HTML documents have a specific `FYNX Finance World | Page` title, description, canonical, official favicon links, complete Open Graph metadata and a large-image X Card. The two sitemaps contain 801 indexable URLs. Private/account screens, query-only readers, error pages and existing canonical aliases remain outside them; the Home workspace retains its previous unlisted policy.

Nineteen distinct branded 1200 × 630 PNG cards use the official FYNX logo and website palette. Their SVG sources, licensed Inter font and deterministic renderer are included. Run `npm run build:social` to regenerate them and `npm run test:social` to verify dimensions, identity and output. PNGs total approximately 1 MB.

Scheduled Intelligence publication uses the same metadata transformation. Existing article photos and article schema dates remain intact. Runtime research, learning, reader and Terminal titles retain the new brand format.

The resource-directory repair adds three existing API destinations that were missing from both directory views, removes entries for expired Intelligence pages, and replaces twelve stale related links with honestly labeled current resources. It does not invent replacement articles or redirect unknown stories to unrelated content.

## Validation and evidence boundaries

Before opening the review PR, validation covers:

- All 855 legacy routes and clean destinations over HTTP, permanent redirect behavior, unknown-page recovery and query preservation.
- 39,997 internal page/asset references, complete metadata, unique indexable titles/descriptions, both sitemaps and social image dimensions.
- Thirty simulated crawler/page fetches for X, LinkedIn, Facebook, WhatsApp and iMessage, including successful PNG downloads without executing JavaScript.
- Major pages at 1440px and 390px, reloads, a legacy bookmarked portfolio, saved holdings, sign-in continuation links and uncaught browser errors.
- Existing authentication, account isolation, saved drafts, journal, tool, API, discovery, Terminal state and reader regression suites.
- An independent preservation audit: 853 page bodies retain their component/class/id/style structure; only the two resource-directory lists change structure. No CSS content changes are included.

Browser acceptance uses a fresh signed-out browser, the public Firebase SDK and blocked third-party service requests. Provider authentication, purchases, actual account writes, email delivery and remote platform share caches are not represented as tested. The existing API comparison table is 577px wide at a 390px viewport, matching its pre-change baseline; redesigning that table is outside this URL/metadata release.

Local browser screenshots and results are written under `output/playwright/site-quality/`. The new PR workflow uploads the browser evidence. Production redirects and platform cache refreshes can only be verified after deployment.

Implementation references: [Cloudflare route behavior](https://developers.cloudflare.com/workers/configuration/routing/routes/), [Cloudflare redirects](https://developers.cloudflare.com/workers/examples/redirect/), and [Vercel clean URL configuration](https://vercel.com/docs/project-configuration).
