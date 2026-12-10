/* Run after page generators so shared release assets and their module importers
 * use one cache identity. Only references to this explicit asset set are changed. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { publicSiteFiles } = require('./public-site-files.cjs');
const VERSION = '20261206-clean-urls-1';
// Every first-party browser module can contain navigation URLs. Refresh all of
// them once for this migration, including auth modules outside the older list.
const ROUTING_ASSETS = require('./routing-assets.json');
const RESEARCH_VERSION = '20261113-shared-account-2';
const TOPIC_TRANSFER_VERSION = '20261123-news-restore-1';
const SHARED_NEWS_VERSION = VERSION;
const SHARED_NEWS_ASSETS = ['assets/js/market-intelligence-data.js','assets/js/news-intelligence.js','assets/js/newsroom-media.js','assets/js/newsroom-page.js','assets/js/terminal-landing-live.js','assets/js/news-reader.js','assets/js/news-reader-links.js','assets/js/terminal-market-data.js','assets/js/terminal-home.js'];
// Scope merge-batch cache refreshes to Terminal without bumping all routing modules.
const TERMINAL_QUEUE_VERSION = '20261208-terminal-queue-1';
const TERMINAL_QUEUE_ASSETS = [
  'assets/js/terminal/kronos.js',
  'assets/js/terminal/heatmaps.js',
  'assets/js/terminal/quantlab-strategy.js',
  'assets/js/terminal/portfolio.js',
  'assets/js/terminal/alerts.js',
  'assets/js/terminal/builder.js'
];
const ASSET_VERSIONS = Object.freeze({'assets/js/cb-monitor.js':'20261128-cb-exact-year-1','assets/js/site-theme-init.js':'20261127-visuals-1','assets/css/company-products.css':'20261127-visuals-1','assets/js/saved-settings.js':'20261127-sync-1','assets/js/saved-settings-core.js':'20261127-sync-1','assets/js/account-system.js':'20261127-terminal-alerts-1','api/workspace.js':'20261126-owner-1','assets/js/terminal/scanner.js':'20261127-audit-1','assets/js/terminal/portfolio.js':'20261203-kit-1','assets/js/newsroom-page.js':'20261119-news-map-1','assets/js/terminal-home.js':'20261119-news-map-1','assets/js/terminal-landing-live.js':'20261119-news-map-1','assets/js/newsroom-media.js':'20261120-news-in-site-1','assets/js/terminal/world.js':'20261127-audit-1','assets/js/session-manager.js':'20261119-signout-1','assets/js/session-bootstrap.js':'20261119-guest-1','assets/js/edge/app.js':'20261205-public-fit-context','assets/js/edge/render.js':'20261205-public-fit-context','assets/js/terminal-header.js':'20261119-signout-1','assets/js/research/app.js':'20261203-heat-search-1','assets/js/research/markets.js':'20261203-heat-search-1','assets/js/terminal/app.js':'20261203-finder-keyboard-1','assets/js/terminal/phone.js':'20261204-menu-stable-1','assets/js/terminal/alerts.js':'20261205-bell-focus-1','assets/css/terminal-phone.css':'20261204-site-qa-131','assets/css/terminal-satellite.css':'20261127-world-search-1','assets/js/terminal/world-intel.js':'20261127-world-search-1','assets/js/terminal/satellite-map.js':'20261127-world-search-1','assets/js/terminal/tour.js':'20261127-phone-1','assets/js/fynx-plan.js':'20261127-audit-1','assets/js/terminal/heatmaps.js':'20261127-focus-1','assets/js/terminal/notify-bridge.js':'20261127-alerts-1','assets/js/terminal/pages.js':'20261203-kit-1','assets/js/account-sync-core.js':'20261115-intelligence-1','assets/js/account-sync.js':'20261115-intelligence-1','assets/js/news-reader-links.js':'20261115-intelligence-1','assets/js/news-reader.js':'20261120-news-in-site-1','assets/css/news-reader.css':'20261120-news-in-site-1','assets/js/shared-workspace.js':'20261115-intelligence-1','assets/js/fynx-calendar.js':'20261201-calendar-event-identity-1','assets/js/home-journal.js':'20261203-home-desk-1','assets/js/live-pulse.js':'20261120-audit-1','auth/auth-form.js':'20261203-security-1','assets/css/fynx-calendar.css':'20261120-site-qa-108','assets/css/terminal-header.css':'20261120-site-qa-110','assets/js/macro-desk/model.js':'20261116-macro-copy-1','assets/js/macro-desk/app.js':'20261116-macro-copy-1','assets/css/macro-desk.css':'20261116-macro-copy-1','fynx-nav.js':'20261119-signout-1','assets/js/news-preferences.js':TOPIC_TRANSFER_VERSION,'assets/js/your-news.js':TOPIC_TRANSFER_VERSION,'assets/css/your-news.css':TOPIC_TRANSFER_VERSION,'assets/css/news-intelligence.css':'20261120-news-in-site-1','assets/css/terminal-all.css':'20261204-site-qa-131','assets/js/news-intelligence.js':'20261120-news-in-site-1','assets/js/quant/app.js':'20261128-quant-calendar-1','assets/js/quant/public-history.js':'20261128-quant-calendar-1',...Object.fromEntries(SHARED_NEWS_ASSETS.map(asset=>[asset,SHARED_NEWS_VERSION])),...Object.fromEntries(ROUTING_ASSETS.map(asset=>[asset,VERSION])),...Object.fromEntries(TERMINAL_QUEUE_ASSETS.map(asset=>[asset,TERMINAL_QUEUE_VERSION])),'assets/js/discovery.js':'20261208-discovery-index-1',
  // 2026-12-10 account sync quota fix, My workspace, Profile/Settings, multi-market vote and Terminal TRADER phase 1.
  'assets/js/account-sync-core.js':'20261210-sync-quota-1','assets/js/account-sync.js':'20261210-sync-quota-1','assets/js/shared-workspace.js':'20261210-workspace-2','assets/css/shared-workspace.css':'20261210-workspace-2','assets/js/edge/profile.js':'20261210-settings-1','assets/js/home-poll.js':'20261210-vote-markets-1','assets/js/profile-sync.js':'20261210-profile-2','assets/js/terminal/journal.js':'20261210-trader-1'});
const RESEARCH_ASSETS = new Set(['assets/js/research-service.js','assets/js/edge/app.js','assets/js/edge/render.js','assets/js/edge/profile.js','assets/js/edge/public-research.js','assets/js/quant/app.js','assets/js/quant/profile.js','assets/js/quant/engine.js','assets/js/quant/worker.js','assets/js/quant/public-history.js','assets/js/company-products-data.js']);
const ASSETS = Object.freeze([
  ...ROUTING_ASSETS,
  'assets/js/site-theme-init.js', 'assets/js/saved-settings.js', 'assets/js/saved-settings-core.js',
  ...RESEARCH_ASSETS,
  'assets/js/account-sync.js','assets/js/account-sync-core.js','assets/js/account-sync-mapping.js','assets/js/shared-workspace.js','assets/css/shared-workspace.css',
  'assets/js/account-system.js','assets/js/intelligence-workspace.js','assets/js/intelligence-app-check.js','assets/js/intelligence.js','assets/js/research/store.js',
  'assets/css/company-products.css', 'assets/js/company-products.js', 'assets/js/company-products-data.js',
  'fynx-nav.js', 'demo-mode.js', 'auth/auth-form.js',
  'assets/js/macro-desk/model.js', 'assets/js/macro-desk/app.js', 'assets/css/macro-desk.css',
  'assets/js/edge/insights.js', 'assets/css/edge-insights.css',
  'assets/js/terminal/app.js', 'assets/js/terminal/phone.js', 'assets/js/terminal/alerts.js', 'assets/js/terminal/pages.js', 'assets/js/terminal/geo.js', 'assets/js/terminal/world.js', 'assets/js/terminal/portfolio.js', 'assets/js/terminal/scanner.js', 'assets/js/terminal/heatmaps.js', 'assets/css/terminal-all.css',
  'assets/js/home-movers.js', 'assets/js/live-pulse.js', 'assets/js/cb-monitor.js',
  'assets/js/home-journal.js', 'assets/js/profile-sync.js', 'assets/js/session-manager.js',
  'assets/js/news-reader-links.js', 'assets/js/news-reader.js', 'assets/css/news-reader.css',
  'assets/js/news-preferences.js', 'assets/js/your-news.js', 'assets/css/your-news.css',
  'assets/js/landing-workspace.js', 'assets/landing-workspace.css',
  'api/workspace.js', 'assets/js/research/personal.js', 'assets/js/research/focus.js', 'assets/js/research/markets.js',
  'assets/css/news-intelligence.css', 'assets/js/holiday-calendar-export.js',
  'assets/js/market-intelligence-data.js', 'assets/js/news-intelligence.js',
  'assets/js/terminal-header.js', 'assets/js/terminal-home.js', 'assets/js/fynx-calendar.js', 'assets/css/fynx-calendar.css',
  'assets/js/terminal-market-data.js', 'assets/js/terminal-market-ui.js',
  'assets/js/terminal-landing-live.js', 'assets/js/newsroom-editions.js',
  'assets/js/newsroom-media.js', 'assets/js/newsroom-page.js',
  'assets/css/terminal-header.css', 'assets/css/terminal-home.css',
  'assets/css/terminal-news.css', 'assets/css/newsroom.css',
  'assets/css/terminal-landing.css', 'styles.css', 'assets/site-design.css'
]);
const ORIGIN = 'https://release-assets.invalid';
function filesIn(root) {
  return publicSiteFiles(root, {extensions:['.html', '.js'], exclude:['assets/vendor']});
}
function rewriteReferences(source, file, assets) {
  return source.replace(/(["'])([^"'\\\s<>]+)\1/g, (original, quote, value, offset) => {
    // CommonJS paths are filesystem module identities, not browser URLs.
    if (/\brequire\s*\(\s*$/.test(source.slice(Math.max(0, offset - 40), offset))) return original;
    if (!/\.(?:js|css)$/.test(value.split(/[?#]/, 1)[0]) || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)) return original;
    let url;
    try { url = new URL(value.replace(/&amp;/g, '&'), ORIGIN + '/' + file); } catch { return original; }
    if (url.origin !== ORIGIN || !assets.has(url.pathname.slice(1))) return original;
    const asset = url.pathname.slice(1);
    const version = ASSET_VERSIONS[asset] || (RESEARCH_ASSETS.has(asset) ? RESEARCH_VERSION : VERSION);
    const existing = url.searchParams.getAll('v');
    if (existing.length === 1 && existing[0] === version) return original;
    url.searchParams.set('v', version);
    const pathname = value.split(/[?#]/, 1)[0];
    const query = value.includes('&amp;') ? url.search.replace(/&/g, '&amp;') : url.search;
    return quote + pathname + query + url.hash + quote;
  });
}
function build(root = path.resolve(__dirname, '..'), options = {}) {
  const files = filesIn(root).filter(file=>!options.files || options.files.includes(file)), sources = new Map(files.map(file => [file, fs.readFileSync(path.join(root, file), 'utf8')]));
  const assets = new Set(options.assets || ASSETS);
  if([...assets].some(asset=>!ASSETS.includes(asset)))throw new Error('Unknown release asset');
  // Changing an import URL changes its containing module. Version that module's
  // callers too, even when it was already rewritten by an earlier build.
  let added;
  do {
    added = false;
    for (const [file, source] of sources) {
      if (!file.endsWith('.js') || assets.has(file)) continue;
      let referencesReleaseAsset = false;
      source.replace(/(["'])([^"'\\\s<>]+)\1/g, (original, quote, value) => {
        if (!/\.(?:js|css)$/.test(value.split(/[?#]/, 1)[0]) || /^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value)) return original;
        try { if (assets.has(new URL(value.replace(/&amp;/g, '&'), ORIGIN + '/' + file).pathname.slice(1))) referencesReleaseAsset = true; } catch {}
        return original;
      });
      if (referencesReleaseAsset) { assets.add(file); added = true; }
    }
  } while (added);
  const changed = [];
  for (const [file, source] of sources) {
    const next = rewriteReferences(source, file, assets);
    if (next !== source) { fs.writeFileSync(path.join(root, file), next); changed.push(file); }
  }
  console.log(`Release asset versions verified: ${VERSION}; ${changed.length} files updated.`);
  return {version:VERSION, assets:[...assets], changed};
}
module.exports = {build, rewriteReferences, VERSION, TOPIC_TRANSFER_VERSION, SHARED_NEWS_VERSION, SHARED_NEWS_ASSETS, ASSETS, ASSET_VERSIONS};
if (require.main === module) build();
