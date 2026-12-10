# News discovery and campaign readiness

This implementation improves the published website and prepares a disabled attribution interface. It does not establish Google News inclusion, search indexing, AdSense approval, ad account eligibility, measured conversions or field Core Web Vitals. No campaigns, spending, account writes or tracking providers are enabled.

## Observed publishing gaps and changes

The source audit found 600 static Intelligence articles with `NewsArticle` markup but no static source anchors or article images. Original source URLs existed only in JSON-LD. The publisher removed pages after 21 days or when the 600-record feed limit displaced them. This destroyed old bookmarks and potential search results. Publication metadata also advanced `updatedAt` on each eligible refresh.

The publication code now:

- Links each safe original source URL with its actual publisher and report title. It preserves escaping and blocks unsafe protocols.
- Identifies the organizational author as **FYNX Intelligence**, links its authorship/method explanation, and displays the same first-publication and modification timestamps as structured data. It does not invent a reporter, editor, credential or human review.
- Labels computed source-based pages **Data brief** and AI-assisted interpretation **Analysis**. It preserves the existing disclosure that AI narratives receive automated checks and no human editorial review. It does not relabel third-party reporting as original FYNX reporting or invent opinion labels.
- Preserves `publishedAt` and updates `updatedAt` only when content changes. Refresh bookkeeping, related links and source-ID bookkeeping do not freshen a story. Changes to dated market observations, sources or explanatory copy do qualify.
- Keeps the recent feed bounded at 600 records and 21 days, while retaining displaced records in `intelligence/data/archive.json`, preserving source-ID mappings and retaining published HTML. `/intelligence/archive/` provides static links to retained articles. Existing HTML without a retained record stays intact; only its actual canonical and publication metadata are indexed.
- Writes a complete `intelligence/sitemap.xml` for retained articles and a separate `intelligence/news-sitemap.xml` containing articles first published in the preceding 48 hours, never future dates. Older articles remain in the general sitemap. The news file may validly be empty and fails safely above 1,000 entries rather than publishing an invalid file. The sitemap includes the publication name, language, original publication date and escaped headline.

Google recommends accurate visible dates and warns against artificial freshness. Its news sitemap specification uses the last two days of original publication, with at most 1,000 news entries per file. [Article page practices](https://support.google.com/news/publisher-center/answer/9607104?hl=en), [News sitemap specification](https://developers.google.com/search/docs/crawling-indexing/sitemaps/news-sitemap).

## Images and source rights

An article image enters static content, Open Graph and `NewsArticle.image` only when the existing source-bound image contract verifies its source URL, supported license, credit, dimensions and unexpired rights. The renderer shows the credit, license and source. Existing story-photo presentation is retained when there is no approved static image; an image fetched from a publisher's Open Graph metadata is not promoted to licensed structured data.

The owned FYNX image remains the Open Graph/X fallback. A generic brand card is not inserted into `NewsArticle.image`. Google recommends images that represent the article rather than logos, crawlable image URLs, at least 50,000 pixels and useful 16:9, 4:3 and 1:1 variants. These are recommendations, not required Article fields. [Article structured data](https://developers.google.com/search/docs/appearance/structured-data/article).

Discover recommends relevant large images at least 1,200 pixels wide and large-image preview permission; the common metadata already enables `max-image-preview:large`. A fallback logo or an unrelated image is not a substitute. Image-license metadata describes existing rights and does not grant reuse rights. [Discover guidance](https://developers.google.com/search/docs/appearance/google-discover), [Image-license metadata](https://developers.google.com/search/docs/appearance/structured-data/image-license-metadata).

## Google News eligibility

Google News publication pages became automatically generated in March 2025. Manual Publisher Center publication setup, feed submission, custom sections and logo setup are not an application path for inclusion. Google uses site names and favicons. Eligible public content is considered automatically; appearance and ranking are not guaranteed. [Publication-page transition](https://support.google.com/news/publisher-center/answer/15898024?hl=en), [Web-crawled content discovery](https://support.google.com/news/publisher-center/answer/9606634?hl=en).

Visible authorship, dates, publisher/operator information, contact details and clear sponsorship disclosures matter. Keep AI and source attribution disclosures truthful. Do not imply independent editorial reporting for sponsored material or hide affiliate interests. The method page links the actual operator/privacy and contact pages; it does not invent a newsroom. [Google News content and transparency policies](https://transparency.google/our-policies/product-terms/embed/publisher-center/).

## Search Console and Bing: owner actions after deployment

1. In Google Search Console, use an existing verified property if available. Otherwise add the domain property for `fynxfinanceworld.com`, obtain the exact DNS verification record from that account, add it at the authoritative DNS provider, and verify. Keep existing owners' verification tokens and retain the successful record. No token should be invented or copied from another property. [Ownership verification](https://support.google.com/webmasters/answer/9008080?hl=en).
2. Submit `/sitemap.xml`, `/intelligence/sitemap.xml` and `/intelligence/news-sitemap.xml` in the Sitemaps report after confirming live successful responses and canonical URLs. Inspect the landing page, a product page, a recent article and an archived article. Compare rendered HTML, selected canonical, crawl access and index status. Request indexing for representative changed pages; use sitemaps for bulk discovery. Submission is not proof of indexing. [Sitemaps report](https://support.google.com/webmasters/answer/7451001), [URL Inspection](https://support.google.com/webmasters/answer/9012289/).
3. Review Page Indexing, Search results performance, News performance if available, enhancements, manual actions and field Core Web Vitals. Record the observation date and property. No account access was assumed or obtained by this code.
4. In Bing Webmaster Tools, import the verified Search Console property only with the owner's authorized Google permission, or use Bing's provided XML file, meta tag or DNS verification method. Submit the same canonical sitemaps and inspect representative URLs. [Add and verify a site](https://www.bing.com/webmasters/help/add-and-verify-site-12184f8b), [Bing URL Inspection](https://www.bing.com/webmasters/help/url-inspection-55a30305).

Bing supports IndexNow notifications for new, changed and removed URLs, but no key or submission is activated here. Google's Indexing API is restricted to `JobPosting` and livestream `BroadcastEvent` in `VideoObject`; it is not a generic news-indexing API. [Bing URL submission](https://www.bing.com/webmasters/help/url-submission-62f2860b), [Google Indexing API scope](https://developers.google.com/search/apis/indexing-api/v3/using-api).

## Advertising and privacy state

`config/advertising.json` stays disabled, with approval and consent readiness false. The pre-existing AdSense verification loader remains unchanged. It pauses ad requests but still loads a Google script; it must not be described as zero third-party network activity or as a consent manager. Existing privacy/cookie disclosures explicitly say the site does not use Google Analytics or similar analytics trackers. This release does not change that behavior or enable ad placements.

The optional `assets/js/campaign-attribution.js` is **not loaded by public HTML**. Its configuration defaults off with no registered campaigns. It has no network transport, cookies, local/session storage, timers, persistent IDs or automatic listeners. Future integration must supply an explicit analytics consent choice. GPC/Do Not Track suppress capture; revocation clears in-memory context. Only configured public paths and exact, pre-registered `utm_source`, `utm_medium`, `utm_campaign` and optional `utm_content` values are accepted. Arbitrary values, search terms and duplicate parameters are rejected. Private routes are excluded even if incorrectly added to the path list. Events are restricted to `landing_view`, `product_open` and `signup_start`; they contain no query strings, hashes, customer IDs, account balances, trades or journal text.

There is no existing general analytics consent interface to reuse. The helper does not pretend to obtain consent, implement a certified CMP or record a verified conversion. Any future transport/provider integration needs matching disclosures and a real consent interface before activation. Google distinguishes basic consent mode, which blocks tags until consent, from advanced mode, which can send measurements without cookies under denied consent. [Consent-mode behavior](https://developers.google.com/tag-platform/security/concepts/consent-mode).

Campaign labels must remain non-personal. Google explicitly prohibits PII in Analytics URLs, titles and campaign parameters; a query allowlist alone cannot make arbitrary user values safe. AdSense has separate certified CMP requirements for relevant advertising in the EEA, UK and Switzerland. [Analytics PII guidance](https://support.google.com/analytics/answer/6366371?hl=en), [Publisher consent requirements](https://support.google.com/adsense/answer/13554116?hl=en).

## Landing-page and measurement checks before any campaign

Keep paid landing pages functional on common devices, accessible to AdsBot, consistent with their final display URL, and specific about product availability, free limits, paid billing and delayed data. Do not advertise unavailable products, invented results, unsupported investment returns or a financial-service authorization that FYNX does not have. Google financial-services restrictions depend on the actual promoted offering and target location; technical readiness does not establish account eligibility. [Destination requirements](https://support.google.com/adspolicy/answer/6368661?hl=en), [Misrepresentation policy](https://support.google.com/adspolicy/answer/6020955?hl=en), [Financial-products policy](https://support.google.com/adspolicy/answer/2464998?hl=en).

Measure representative mobile and desktop pages, reserve media/ad space to prevent layout shifts, and avoid adding unneeded third-party loaders. Google's good-experience targets are LCP within 2.5 seconds, INP below 200 ms and CLS below 0.1. Local automated runs are laboratory evidence; field Core Web Vitals require real-user evidence and are not established by this patch. [Core Web Vitals](https://developers.google.com/search/docs/appearance/core-web-vitals).

## Build and regression checks

`require('./scripts/build-news-seo.cjs').build(root, {now})` is the offline presentation export. Run it before the common metadata, route and asset passes. The main publisher also calls it after persisting active and archived records. Use an injected clock for deterministic tests. Production uses the current clock for the 48-hour news window.

Run `node --test tests/intelligence/*.test.cjs scripts/test-campaign-attribution.cjs`. Coverage includes source attribution escaping, licensed-image rejection, preserved first-publication dates, no-op refreshes, news-window boundaries and future dates, archive/saved-link survival, orphaned HTML preservation, idempotence, private-route exclusions, consent revocation, GPC and zero network/storage side effects.

## External structured-data validation evidence

Google Rich Results Test was opened in an isolated headless Chrome browser. The newly rendered Intelligence article and the emitted position-size page were each submitted through the visible **Code** input using the smartphone inspection option. Both attempts returned **“Something went wrong” / “Log in and try again”**. No Google rich-result result was returned. No sign-in, CAPTCHA workaround or indexing submission was performed. Screenshots and visible error text are saved under `output/playwright/rich-results/`; input HTML, hashes and the result record are in the task's `audit/news-advertising/` evidence directory. The earlier native-browser attempt was separately blocked by the locked Mac.

Local JSON-LD parsing and truthful vocabulary do not establish Google rich-result eligibility. The emitted position-size `WebApplication` has no `offers.price` and no `aggregateRating` or `review`. Google's software-app rich result requires a price (zero for a genuinely free app) and a real rating or review; it also supports the `WebApplication` subtype. None of these values should be invented to obtain a passing test. Its current descriptive application entity must not be advertised as a validated software-app rich result. [Google software-app requirements](https://developers.google.com/search/docs/appearance/structured-data/software-app).
