'use strict';
// Start the existing font connections earlier without delaying CSS, changing
// fonts, loading a new provider, or changing the dashboard's script order.
function attributes(tag) {
  const values = {};
  for (const match of tag.matchAll(/\b([a-z][\w-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/gi)) {
    values[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? '';
  }
  return values;
}
function origin(value) {
  try { return new URL(value, 'https://www.fynxfinanceworld.com').origin; } catch { return null; }
}
function withFontResourceHints(html) {
  const head = /(<head\b[^>]*>)([\s\S]*?)(<\/head>)/i.exec(html);
  if (!head) return html;
  // Ignore examples in comments and inline scripts/styles; only real head links
  // may trigger a connection to a third party.
  const tokens = head[2].match(/<!--[\s\S]*?-->|<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>|<link\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi) || [];
  const links = tokens.filter(tag => /^<link\b/i.test(tag)).map(tag => ({tag, attributes:attributes(tag)}));
  const hasGoogleFonts = links.some(({attributes:a}) => a.rel?.toLowerCase().split(/\s+/).includes('stylesheet') && origin(a.href) === 'https://fonts.googleapis.com');
  if (!hasGoogleFonts) return html;
  let contents = head[2];
  const additions = [];
  for (const host of ['https://fonts.googleapis.com', 'https://fonts.gstatic.com']) {
    const existing = links.find(({attributes:a}) => a.rel?.toLowerCase().split(/\s+/).includes('preconnect') && origin(a.href) === host);
    if (!existing) additions.push(`<link rel="preconnect" href="${host}"${host.endsWith('gstatic.com') ? ' crossorigin="anonymous"' : ''}>`);
    else if (host.endsWith('gstatic.com') && !Object.hasOwn(existing.attributes, 'crossorigin')) {
      contents = contents.replace(existing.tag, existing.tag.replace(/\s*\/?\s*>$/, ' crossorigin="anonymous">'));
    }
  }
  if (additions.length) contents = '\n' + additions.join('\n') + contents;
  return html.slice(0, head.index) + head[1] + contents + head[3] + html.slice(head.index + head[0].length);
}
module.exports = { withFontResourceHints };
