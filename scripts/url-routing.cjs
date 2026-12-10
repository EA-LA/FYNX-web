'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { publicSiteFiles } = require('./public-site-files.cjs');
const ORIGIN = 'https://www.fynxfinanceworld.com';
const PUBLIC_DIRECTORIES = ['api', 'assets', 'auth', 'edge-radar', 'home', 'intelligence', 'learn', 'markets', 'news', 'profile', 'resources', 'tools', '.well-known'];
function canonicalPath(sourcePath) {
  const pathname = '/' + String(sourcePath).replace(/^\/+/, '');
  return pathname.replace(/\/index\.html$/i, '/').replace(/\.html$/i, '');
}
function publicFiles(root) {
  const out = [];
  function visit(directory) {
    for (const entry of fs.readdirSync(path.join(root, directory), { withFileTypes: true })) {
      const file = path.posix.join(directory, entry.name);
      if (entry.isDirectory() && !['node_modules', 'output', 'dist', 'backend', 'docs', 'ops', 'scripts', 'functions', 'tests', '__tests__', 'fixtures', 'coverage', 'src', 'lib', 'content'].includes(entry.name) && !entry.name.startsWith('.')) visit(file);
      else if (entry.isFile()) out.push(file);
    }
  }
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isFile()) out.push(entry.name);
    else if (entry.isDirectory() && PUBLIC_DIRECTORIES.includes(entry.name)) visit(entry.name);
  }
  return out.sort();
}
function routeManifest(root) {
  const pages = publicSiteFiles(root);
  return Object.fromEntries(pages.map(file => ['/' + file, canonicalPath(file)]));
}
const cleanPathSets = new WeakMap();
function canonicalAlias(pathname, routes) {
  if (routes[pathname]) return routes[pathname];
  let paths = cleanPathSets.get(routes);
  if (!paths) { paths = new Set(Object.values(routes)); cleanPathSets.set(routes, paths); }
  if (pathname.endsWith('/') && paths.has(pathname.slice(0, -1))) return pathname.slice(0, -1);
  if (!pathname.endsWith('/') && !paths.has(pathname) && paths.has(pathname + '/')) return pathname + '/';
  return null;
}
// Transform navigation URLs only when they identify a published page. External links,
// auth query strings and fragments remain byte-for-byte intact.
function cleanReference(value, sourceFile, routes, normalizeSlashes = true) {
  const suffixAt = value.search(/[?#]/);
  const pathname = suffixAt < 0 ? value : value.slice(0, suffixAt);
  const suffix = suffixAt < 0 ? '' : value.slice(suffixAt);
  const absolute = /^(?:https?:)?\/\//i.test(pathname);
  if (absolute) {
    try {
      const url = new URL(pathname, ORIGIN);
      if (!['www.fynxfinanceworld.com', 'fynxfinanceworld.com'].includes(url.hostname) || url.username || url.password || url.port) return value;
      const canonical = routes[url.pathname] || (normalizeSlashes && (canonicalAlias(url.pathname, routes) || (Object.values(routes).includes(url.pathname) ? url.pathname : null)));
      return canonical ? ORIGIN + canonical + suffix : value;
    } catch { return value; }
  }
  if (!/\.html$/i.test(pathname)) {
    if (!normalizeSlashes || !pathname || /^[a-z][a-z0-9+.-]*:/i.test(pathname)) return value;
    let destination = path.posix.resolve('/', path.posix.dirname(sourceFile), pathname);
    if (pathname.endsWith('/') && destination !== '/') destination += '/';
    const canonical = canonicalAlias(destination, routes);
    return canonical ? canonical + suffix : value;
  }
  let resolved = path.posix.resolve('/', path.posix.dirname(sourceFile), pathname);
  let rootRelative = false;
  if (!routes[resolved] && !pathname.startsWith('.') && !pathname.startsWith('/')) { resolved = '/' + pathname; rootRelative = true; }
  if (!routes[resolved]) return value;
  const clean = routes[resolved];
  if (pathname.startsWith('/') || (rootRelative && pathname.includes('/')) || (!pathname.includes('/') && clean.endsWith('/'))) return clean + suffix;
  // Keep single filename identifiers relative: route dictionaries and selectors use them too.
  if (!pathname.includes('/') && !clean.endsWith('/')) return path.posix.basename(clean) + suffix;
  let relative = path.posix.relative(path.posix.dirname('/' + sourceFile), clean);
  if (clean.endsWith('/') && relative) relative += '/';
  if (!relative) relative = './';
  if (pathname.startsWith('./') && !relative.startsWith('.')) relative = './' + relative;
  return relative + suffix;
}
function cleanText(text, sourceFile, routes) {
  // Normalize slash aliases in actual markup destinations. Do not normalize arbitrary
  // JS string constants such as a router's '/profile/accounts' path prefix.
  if (sourceFile.endsWith('.html')) text = text.replace(/(\b(?:href|src|action)\s*=\s*["'])([^"']*)(["'])/gi,
    (_, before, value, after) => before + cleanReference(value, sourceFile, routes) + after);
  // The learning topic template constructs these two browser destinations at runtime.
  // Keep HTML downloads elsewhere intact; only these known navigation expressions change.
  if (sourceFile.startsWith('learn/') && sourceFile.endsWith('.html')) {
    text = text.replace("encodeURIComponent(sec) + '.html'", "encodeURIComponent(sec)")
      .replace(/(function lessonLink\(item\)\{[^\n]+) \+ '\.html'; \}/g, '$1; }');
  }
  // Consume complete URL tokens, including already-clean URLs and their query strings.
  // Otherwise a second build could accidentally rewrite an embedded returnTo value.
  return text.replace(/(?:https?:)?\/\/[^\s"'<>`\\]+|[A-Za-z0-9_.\/-]+(?:[?#][^\s"'<>`\\]*)?/g, value => cleanReference(value, sourceFile, routes, false));
}
module.exports = { ORIGIN, PUBLIC_DIRECTORIES, canonicalPath, publicFiles, routeManifest, cleanReference, cleanText };
