'use strict';

// The main News page already has an H1 above this shared fragment. Its
// standalone companion needs the fragment's hero to be the page heading.
function fragmentForRoute(fragment, route) {
  if (route !== 'news/news.html') return fragment;
  return fragment.replace(/<header\b[^>]*\bclass=["'][^"']*\bfn-heading\b[^"']*["'][^>]*>[\s\S]*?<\/header>/i,
    header => /<h1(?:\s|>)/i.test(header) ? header : header.replace(/<h2(\s[^>]*)?>([\s\S]*?)<\/h2>/i, '<h1$1>$2</h1>'));
}

// This presentation-only pass never regenerates the news application. The
// markers bound the change, leaving scripts, controls and the shell untouched.
function withNewsHeading(html, route) {
  if (route !== 'news/news.html') return html;
  return html.replace(/(<!-- news-intelligence:start -->)([\s\S]*?)(<!-- news-intelligence:end -->)/,
    (_, start, fragment, end) => start + fragmentForRoute(fragment, route) + end);
}

module.exports = {fragmentForRoute, withNewsHeading};
