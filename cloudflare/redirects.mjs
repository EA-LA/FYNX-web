// Shared by the Cloudflare Worker and the local acceptance server.
// Only inventory-backed document aliases redirect; Firebase reserved routes,
// API endpoints, assets and unknown paths pass through without a catch-all rewrite.
// These addresses already forwarded in HTML; the edge preserves their original suffix.
export const MOVED_ROUTES = Object.freeze({'/tools/options-payoff':'/tools/debt-payoff','/tools/heatmap':'/tools/research-heatmap','/waitlist':'/home'});
const CANONICAL_HOST = 'www.fynxfinanceworld.com';
const PUBLIC_HOSTS = new Set([CANONICAL_HOST, 'fynxfinanceworld.com']);
// The published manifest is immutable for an edge release. Reuse its index for
// document and asset requests instead of rebuilding hundreds of routes each time.
const routeIndexes = new WeakMap();
function cleanPathsFor(routes) {
  let paths = routeIndexes.get(routes);
  if (!paths) { paths = new Set(Object.values(routes)); routeIndexes.set(routes, paths); }
  return paths;
}
function canonicalDocumentURL(url) {
  if (PUBLIC_HOSTS.has(url.hostname) && !url.port && !url.username && !url.password) {
    url.protocol = 'https:';
    url.hostname = CANONICAL_HOST;
  }
  return url;
}
export function redirectLocation(requestURL, routes) {
  const url = new URL(requestURL);
  const cleanPaths = cleanPathsFor(routes);
  let target = routes[url.pathname] || (cleanPaths.has(url.pathname) ? url.pathname : null);
  if (!target && url.pathname.endsWith('/') && cleanPaths.has(url.pathname.slice(0, -1))) target = url.pathname.slice(0, -1);
  if (!target && !url.pathname.endsWith('/') && !cleanPaths.has(url.pathname) && cleanPaths.has(url.pathname + '/')) target = url.pathname + '/';
  target = MOVED_ROUTES[target || url.pathname] || target;
  if (!target) return null;
  // Coalesce host, HTTPS and document aliases in one hop. Local previews,
  // unknown URLs, assets and API endpoints retain their existing behavior.
  canonicalDocumentURL(url);
  url.pathname = target;
  return url.href === new URL(requestURL).href ? null : url.href;
}
export function permanentRedirect(request, routes) {
  if (!['GET', 'HEAD'].includes(request.method)) return null;
  const location = redirectLocation(request.url, routes);
  const sensitive = /^\/(?:auth(?:\/|$)|(?:app-return|open-app)(?:\.html)?\/?$)/.test(new URL(request.url).pathname);
  return location ? new Response(null, { status: 308, headers: { Location: location, 'Cache-Control': sensitive ? 'private, no-store' : 'public, max-age=86400' } }) : null;
}

// The publisher can add article pages between edge releases. Verify this one
// narrowly defined future route at the origin before redirecting it; never
// convert arbitrary unknown .html paths or Firebase reserved paths.
export async function routeRequest(request, routes, originFetch = fetch) {
  const known = permanentRedirect(request, routes);
  if (known) return known;
  const url = new URL(request.url);
  if (['GET', 'HEAD'].includes(request.method) && /^\/intelligence\/[a-z0-9]+(?:-[a-z0-9]+)*\/index\.html$/.test(url.pathname)) {
    const clean = canonicalDocumentURL(new URL(url)); clean.pathname = clean.pathname.replace(/index\.html$/, '');
    const probe = new URL(clean); probe.search = ''; probe.hash = '';
    try {
      const response = await originFetch(new Request(probe, {method:'HEAD', redirect:'manual', credentials:'omit'}));
      if (response.status === 200) return new Response(null, {status:308, headers:{Location:clean.href,'Cache-Control':'public, max-age=86400'}});
    } catch { /* An unavailable probe leaves the original origin response authoritative. */ }
  }
  return originFetch(request);
}
