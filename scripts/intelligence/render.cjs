'use strict';
/* FYNX Intelligence HTML. Pages are static, crawlable and self-describing:
 * unique title, description, canonical URL and NewsArticle structured data. */
const SITE = 'https://www.fynxfinanceworld.com';
const {transformPage} = require('../build-site-metadata.cjs');
const P = require('./publication.cjs');
const Product = require('../product-seo-content.cjs');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const when = iso => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? d.toLocaleString('en-US', {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'UTC'}) + ' UTC' : ''; };
const observationTime = iso => typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(iso) && /(?:Z|[+-]\d{2}:\d{2})$/.test(iso) ? when(iso) : '';
const day = iso => { const d = new Date(String(iso).length === 10 ? iso + 'T12:00:00Z' : iso); return Number.isFinite(d.getTime()) ? d.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'}) : ''; };
const CLASS_LABEL = {stocks: 'Stocks', forex: 'Forex', crypto: 'Crypto', commodities: 'Commodities', indices: 'Indices', rates: 'Interest rates'};

// Follow the site's release asset version (terminal-header.css carries it) so intelligence.css/js changes reach cached phones.
const assetVersion = assets => assets.match(/terminal-header\.css\?v=([\w-]+)/)?.[1] || assets.match(/\?v=([\w-]+)/)?.[1] || '1';
function head({title, description, canonical, robots = 'index,follow', jsonld, assets, image, productGuide = false}) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article"><meta property="og:site_name" content="FYNX Finance World"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(canonical)}">
${image ? `<meta property="og:image" content="${esc(image.url)}"><meta property="og:image:width" content="${image.width}"><meta property="og:image:height" content="${image.height}"><meta property="og:image:alt" content="${esc(image.caption || 'Licensed image accompanying this report')}">` : ''}
<meta name="twitter:card" content="summary"><meta name="theme-color" content="#000000">
<link rel="icon" href="/favicon-32x32.png">
${assets}
<link rel="stylesheet" href="/assets/css/intelligence.css?v=${esc(assetVersion(assets))}">
${productGuide ? '<link rel="stylesheet" href="/assets/css/product-seo.css">' : ''}
<script src="/assets/js/intelligence.js?v=${esc(assetVersion(assets))}" defer></script>
${jsonld ? `<script type="application/ld+json">${JSON.stringify(jsonld).replace(/</g, '\\u003c')}</script>` : ''}
</head>`;
  const route = new URL(canonical).pathname;
  const file = (route.endsWith('/') ? route + 'index.html' : route).slice(1);
  return transformPage(file, html).html;
}
function shell(body, nav = 'news') {
  return `<body data-fynx-layout="standalone" data-fynx-terminal class="fx-intel-page">
<a class="fx-skip" href="#fx-main">Skip to the analysis</a>
<header class="discovery-header"><a class="discovery-brand" href="/" aria-label="FYNX Finance World home">FYNX<span>FINANCE WORLD</span></a><nav aria-label="Account and appearance"><a href="/profile">Account</a></nav></header>
<nav class="terminal-navigation" aria-label="Workspace navigation"><a href="/home">Home</a><a href="/journal">Journal</a><a href="/calculator">Calculator</a><a href="/news"${nav === 'news' ? ' aria-current="page"' : ''}>News</a><a href="/intelligence/"${nav === 'hub' ? ' aria-current="page"' : ''}>Intelligence</a><a href="/calendar">Calendar</a><a href="/learn">Learn</a><a href="/explore">Explore</a><a href="/tools/research-desk">Research</a></nav>
${body}
<footer class="fx-footer"><a href="/">FYNX <span>FINANCE WORLD</span></a><nav aria-label="Footer"><a href="/intelligence/">Intelligence</a><a href="/news">Newsroom</a><a href="/intelligence/method">How Intelligence works</a><a href="/contact">Contact</a><a href="/risk-disclosure">Risk disclosure</a></nav><p>Analysis for education and research. Not investment advice. Publishers are credited and linked; FYNX is not affiliated with or endorsed by them.</p></footer>
</body>
</html>
`;
}

function marketChips(stats) {
  if (!stats.length) return '';
  return `<div class="fx-chips" aria-label="Linked markets">${stats.slice(0, 6).map(s => `<a class="fx-chip" href="/terminal?sym=${encodeURIComponent(s.symbol)}"><span>${esc(s.name)}</span><b>${esc(s.priceText)}</b><i class="${s.day > 0 ? 'up' : s.day < 0 ? 'down' : ''}">${esc(s.dayText)}</i></a>`).join('')}</div>
<p class="fx-fine">Delayed market context, not a measured response to this story. See <a href="#analysis">each market’s observation time</a>.</p>`;
}
function section(id, title, inner, tag) {
  return inner ? `<section class="fx-panel" id="${id}" aria-labelledby="${id}-h"><h2 id="${id}-h">${esc(title)}${tag ? ` <small class="fx-tag fx-tag-${tag === 'Verified data' ? 'data' : tag === 'Interpretation' ? 'view' : 'ai'}">${esc(tag)}</small>` : ''}</h2>${inner}</section>` : '';
}
const para = t => t ? `<p>${esc(t)}</p>` : '';
const list = rows => rows?.length ? `<ul>${rows.map(r => `<li>${esc(r)}</li>`).join('')}</ul>` : '';

// Preserve publisher headlines. Only SEO metadata is disambiguated when separately
// sourced article records share a headline or a summary. Attribution is factual,
// and the stable story ID is a last resort for identical publisher/time pairs.
function baseDescription(rec) {
  return (rec.narrative?.overview || rec.summary).replace(/\s+/g, ' ').slice(0, 155).replace(/\s\S*$/, '') + '…';
}
function seoMetadata(records) {
  const count = (map, key) => map.set(key, (map.get(key) || 0) + 1);
  const titles = new Map(), descriptions = new Map();
  for (const rec of records) {
    count(titles, `${rec.headline} | FYNX Intelligence`);
    count(descriptions, baseDescription(rec));
  }
  const usedTitles = new Set(), usedDescriptions = new Set(), result = new Map();
  const choose = (options, used) => {
    const found = options.find(value => !used.has(value));
    if (!found) throw new Error('Unable to assign unique Intelligence SEO metadata');
    used.add(found);
    return found;
  };
  for (const rec of [...records].sort((a, b) => a.slug.localeCompare(b.slug))) {
    const source = rec.sources[0], publisher = source.publisher || 'Source', time = when(source.publishedAt);
    const title = `${rec.headline} | FYNX Intelligence`;
    const titleChoices = [
      `${rec.headline} — ${publisher} | FYNX Intelligence`,
      `${rec.headline} — ${publisher}, ${time} | FYNX Intelligence`,
      `${rec.headline} — ${publisher}, ${time} · ${rec.id} | FYNX Intelligence`
    ];
    const description = baseDescription(rec), summary = description.slice(0, 105).replace(/\s\S*$/, '').replace(/…$/, '');
    const descriptionChoices = [
      `${summary}… Source: ${publisher}.`,
      `${summary}… Source: ${publisher}, ${time}.`,
      `${summary}… Source: ${publisher}, ${time}; market: ${rec.stats[0]?.symbol || 'markets'}.`,
      `${summary}… Source: ${publisher}, ${time}; story: ${rec.id}.`
    ];
    result.set(rec.slug, {
      title: choose(titles.get(title) > 1 ? titleChoices : [title, ...titleChoices], usedTitles),
      description: choose(descriptions.get(description) > 1 ? descriptionChoices : [description, ...descriptionChoices], usedDescriptions)
    });
  }
  return result;
}

function articlePage(rec, ctx) {
  const n = rec.narrative, ai = rec.method === 'ai';
  const url = `${SITE}/intelligence/${rec.slug}/`, primary = rec.sources[0];
  const image = P.articleImage(rec,ctx.now ?? Date.now());
  const kind = ai ? 'Analysis' : 'Data brief';
  const {title, description} = ctx.metadata?.get(rec.slug) || {title: `${rec.headline} | FYNX Intelligence`, description: baseDescription(rec)};
  const jsonld = {'@context': 'https://schema.org', '@type': 'NewsArticle', headline: rec.headline.slice(0, 110), description, mainEntityOfPage: url, datePublished: rec.publishedAt, dateModified: rec.updatedAt,
    author: {'@type': 'Organization', name: 'FYNX Intelligence', url: SITE + '/intelligence/method#authorship'}, publisher: {'@type': 'Organization', name: 'FYNX Finance World', url:SITE+'/', logo: {'@type': 'ImageObject', url: SITE + '/apple-touch-icon.png',width:180,height:180}},
    articleSection:kind, inLanguage:'en', ...(image ? {image:{'@type':'ImageObject',url:image.url,width:image.width,height:image.height,creditText:image.credit,license:image.licenseURL}} : {}),
    isAccessibleForFree: true, isBasedOn: rec.sources.map(s => s.url), about: [...rec.companies.map(c => ({'@type': 'Corporation', name: c.name, ...(c.ticker ? {tickerSymbol: c.ticker} : {})})), ...rec.themes.map(t => ({'@type': 'Thing', name: t.label}))]};

  const overview = ai ? para(n.overview) : `<p>${esc(rec.summary)}</p>${rec.excerpt ? `<blockquote class="fx-quote"><p>“${esc(rec.excerpt.text)}”</p><cite>— ${esc(rec.excerpt.publisher)}, short excerpt</cite></blockquote>` : ''}`;
  const happened = ai ? list(n.whatHappened) : list(rec.facts);
  const why = ai ? para(n.whyItMatters) : para(rec.whyData);
  const classes = [...new Set(rec.stats.map(s => s.assetClass))];
  const impact = ai && n.marketImpact && Object.keys(n.marketImpact).length
    ? `<dl class="fx-impact">${Object.entries(n.marketImpact).filter(([k, v]) => CLASS_LABEL[k] && v).map(([k, v]) => `<dt>${CLASS_LABEL[k]}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`
    : `<dl class="fx-impact">${classes.map(c => `<dt>${CLASS_LABEL[c] || c}</dt><dd>${rec.stats.filter(s => s.assetClass === c).map(s => `${esc(s.name).replace(/-/g, '\u2011')} ${esc(s.dayText)} (${esc(s.priceText)})`).join('<br>')}</dd>`).join('')}</dl>`;
  const table = rec.stats.length ? `<div class="fx-table-wrap" role="region" aria-label="Scrollable market observations" tabindex="0"><table class="fx-table"><caption>Market context for linked instruments</caption><thead><tr><th scope="col">Market</th><th scope="col">Last</th><th scope="col">Day</th><th scope="col">1 month</th><th scope="col">Year to date</th><th scope="col">From 12-mo high</th></tr></thead><tbody>${rec.stats.map(s => {
    const seen = observationTime(s.asOf);
    const observed = seen ? `<time datetime="${esc(s.asOf)}">${esc(seen)}</time>` : 'Observation time unavailable';
    const source = s.source ? `<small>${esc(s.source)}</small>` : '';
    const f = v => Number.isFinite(v) ? (v >= 0 ? '+' : '') + (s.unit === 'bp' ? v.toFixed(0) + ' bp' : v.toFixed(1) + '%') : '—';
    return `<tr><th scope="row">${esc(s.name)}<small>${esc(s.symbol)}</small><small>${observed}</small>${source}</th><td>${esc(s.priceText)}</td><td>${esc(s.dayText)}</td><td>${f(s.m1)}</td><td>${f(s.ytd)}</td><td>${f(s.fromHigh)}</td></tr>`;
  }).join('')}</tbody></table></div>` : '';
  const analysis = `${ai ? para(n.analysis) : ''}${rec.dataPoints.length ? `<h3>Verified market data</h3>${rec.dataPoints.map(p => para(p.text)).join('')}` : ''}${table}${rec.macro.length ? `<h3>Rates and policy context</h3>${rec.macro.map(m => `<p>${esc(m.text)} <span class="fx-src">${esc(m.source)}</span></p>`).join('')}` : ''}`;
  const scenarios = ai && (n.bull || n.bear) ? `<div class="fx-two"><div class="fx-card fx-bull"><h3>Bullish case</h3>${para(n.bull)}</div><div class="fx-card fx-bear"><h3>Bearish case</h3>${para(n.bear)}</div></div>${n.shortTerm || n.longTerm ? `<div class="fx-two"><div class="fx-card"><h3>Short term</h3>${para(n.shortTerm)}</div><div class="fx-card"><h3>Long term</h3>${para(n.longTerm)}</div></div>` : ''}${n.risks?.length ? `<h3>Risk factors</h3>${list(n.risks)}` : ''}${n.uncertainty ? `<h3>What is not yet known</h3>${para(n.uncertainty)}` : ''}` : '';
  const watch = rec.catalysts.length ? `<ol class="fx-watch">${rec.catalysts.map(c => `<li><time datetime="${esc(c.date)}">${esc(day(c.date))}</time><div><b>${esc(c.title)}</b>${c.detail ? `<span>${esc(c.detail)}</span>` : ''}<small>${esc(c.source)}</small></div></li>`).join('')}</ol>` : '';
  const related = (rec.related || []).map(slug => ctx.bySlug.get(slug)).filter(Boolean).slice(0, 5);
  const relatedHTML = related.length ? `<ul class="fx-related">${related.map(r => `<li><a href="/intelligence/${esc(r.slug)}/"><span>${esc(r.themes[0]?.label || r.companies[0]?.name || 'Markets')}</span><b>${esc(r.headline)}</b><time datetime="${esc(r.sources[0].publishedAt)}">${esc(r.sources[0].publisher)} · ${esc(when(r.sources[0].publishedAt))}</time></a></li>`).join('')}</ul>` : '';
  const sources = `<ul class="fx-sources">${rec.sources.map(s => `<li><b>${esc(s.publisher)}</b>${P.safeSource(s.url) ? `<a href="${esc(P.safeSource(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>` : `<span>${esc(s.title)}</span>`}<time datetime="${esc(s.publishedAt)}">${esc(when(s.publishedAt))}</time><small>Original reporting by ${esc(s.publisher)}</small></li>`).join('')}</ul>`;
  const companies = rec.companies.length ? `<p class="fx-entities">${rec.companies.map(c => `<span>${esc(c.name)}${c.ticker ? ` <b>${esc(c.ticker)}</b>` : ''}${c.sector ? ` · ${esc(c.sector)}` : ''}</span>`).join('')}</p>` : '';
  const method = `<p><b>Verified data</b> — prices, moves, yields, policy rates, futures pricing and event dates are computed by FYNX from the dated public sources named beside them.</p>${ai ? `<p><b>AI-assisted analysis</b> — the overview, interpretation and scenarios were drafted with an AI model (${esc(rec.model)}) from those facts and the publishers' headlines and short excerpts only. An automatic check rejects any draft that adds a number, quotation or source not present in the facts. It has not been reviewed by a human editor.</p>` : `<p><b>No AI narrative</b> — this page shows the reported headlines and FYNX's own computed market data only.</p>`}<p><b>Original reporting</b> belongs to the publishers credited above. FYNX does not reproduce their articles: this page is FYNX’s own summary and market data, so you can follow the story without leaving FYNX.</p><p>Published ${esc(when(rec.publishedAt))} · analysed ${esc(when(rec.analyzedAt))} · updated ${esc(when(rec.updatedAt))}.</p>`;

  const body = `<main id="fx-main" class="fx-main">
<article class="fx-article" data-intel-id="${esc(rec.id)}" data-intel-url="${esc(url)}" data-intel-title="${esc(rec.headline)}">
<nav class="fx-crumbs" aria-label="Breadcrumb"><a href="/intelligence/">FYNX Intelligence</a><span aria-hidden="true">/</span><span>${esc(rec.themes[0]?.label || rec.companies[0]?.sector || 'Markets')}</span></nav>
<header class="fx-head">
<p class="fx-kicker"><span class="fx-dot" aria-hidden="true"></span>FYNX INTELLIGENCE · ${kind.toUpperCase()}${rec.sources.length > 1 ? ` · ${rec.sources.length} SOURCES` : ''}</p>
<h1>${esc(rec.headline)}</h1>
<p class="fx-byline">By <a href="/intelligence/method#authorship">FYNX Intelligence</a><br>Published <time datetime="${esc(rec.publishedAt)}">${esc(when(rec.publishedAt))}</time>${rec.updatedAt !== rec.publishedAt ? ` · Updated <time datetime="${esc(rec.updatedAt)}">${esc(when(rec.updatedAt))}</time>` : ''}<br><span>Original reporting: ${esc(primary.publisher)} · ${esc(when(primary.publishedAt))}${rec.sources.length > 1 ? ` · also ${esc(rec.sources.slice(1, 4).map(s => s.publisher).join(', '))}` : ''}</span></p>
${ctx.archived ? '<p class="fx-fine">Archived brief. The sources, market observations and event dates below describe the publication period and are not current market information.</p>' : ''}
<div class="fx-actions"><button type="button" class="fx-btn" data-intel-bookmark aria-pressed="false">Bookmark</button><button type="button" class="fx-btn" data-intel-share>Share</button><a class="fx-btn fx-btn-primary" href="#sources">Sources (${rec.sources.length})</a></div>
${image ? `<figure class="fx-photo"><img src="${esc(image.url)}" width="${image.width}" height="${image.height}" alt="${esc(image.caption || 'Licensed image accompanying this report')}" decoding="async" referrerpolicy="no-referrer"><figcaption>${image.kind === 'context' ? 'Context image · ' : ''}${esc(image.credit)} · <a href="${esc(image.licenseURL)}" target="_blank" rel="noopener noreferrer">${esc(image.license)}</a> · <a href="${esc(image.sourcePage || image.sourceURL)}" target="_blank" rel="noopener noreferrer">Image source</a></figcaption></figure>` : `<div class="fx-photo" data-story-photo="${esc(primary.url)}" data-story-title="${esc(primary.title)}"></div>`}
${companies}
${marketChips(rec.stats)}
</header>
${section('overview', 'News overview', overview, ai ? 'AI-assisted' : null)}
${section('what-happened', 'What happened', happened, ai ? 'AI-assisted' : 'Reported')}
${section('why', 'Why it matters', why, ai ? 'Interpretation' : 'Verified data')}
${section('impact', ai ? 'Market impact' : 'Market context by asset class', impact, ai ? 'Interpretation' : 'Verified data')}
${section('analysis', 'FYNX Analysis', analysis)}
${section('scenarios', 'Scenarios and risks', scenarios, 'Interpretation')}
${section('watch', 'What to watch next', watch, 'Verified data')}
${section('related', 'Related intelligence', relatedHTML)}
${section('sources', 'Original sources', sources)}
${section('method', 'How this page was made', method)}
<p class="fx-disclaimer">For education and research only — not investment advice. Markets can move against any analysis.</p>
</article>
</main>`;
  return head({title, description, canonical: url, jsonld, assets: ctx.assets,image}) + '\n' + shell(body);
}

function hubPage(records, ctx) {
  const canonical = SITE + '/intelligence/';
  const product = Product.forFile('intelligence/index.html');
  const items = records.map(r => `<li class="fx-item" data-intel-item data-classes="${esc([...new Set(r.stats.map(s => s.assetClass))].join(' '))}" data-search="${esc((r.headline + ' ' + r.sources.map(s => s.publisher).join(' ') + ' ' + r.companies.map(c => c.name + ' ' + (c.ticker || '')).join(' ') + ' ' + r.themes.map(t => t.label).join(' ')).toLowerCase())}"><a href="/intelligence/${esc(r.slug)}/"><span class="fx-item-kicker">${esc(r.themes[0]?.label || r.companies[0]?.sector || 'Markets')}${r.method === 'ai' ? ' · Analysis' : ' · Data brief'}</span><b>${esc(r.headline)}</b><span class="fx-item-meta">${esc(r.sources[0].publisher)}${r.sources.length > 1 ? ` + ${r.sources.length - 1}` : ''} · <time datetime="${esc(r.sources[0].publishedAt)}">${esc(when(r.sources[0].publishedAt))}</time></span>${r.stats[0] ? `<span class="fx-item-move"><span>${esc(r.stats[0].name)}</span> <i class="${r.stats[0].day > 0 ? 'up' : r.stats[0].day < 0 ? 'down' : ''}">${esc(r.stats[0].dayText)}</i></span>` : ''}</a></li>`).join('');
  const body = `<main id="fx-main" class="fx-main fx-hub">
<header class="fx-head"><p class="fx-kicker"><span class="fx-dot" aria-hidden="true"></span>FYNX INTELLIGENCE</p><h1>${esc(product?.h1 || 'Understand the move, not just the headline.')}</h1><p class="fx-deck">Each story links the reported news to the markets it touches, with FYNX's own computed data, dated catalysts and credited original sources.</p></header>
<div class="fx-hub-tools"><label class="fx-search"><span class="fx-sr">Search Intelligence</span><input type="search" placeholder="Search companies, tickers, central banks…" data-intel-search autocomplete="off"></label>
<div class="fx-filters" role="group" aria-label="Filter by market">${['all', 'stocks', 'indices', 'forex', 'rates', 'commodities', 'crypto'].map((c, i) => `<button type="button" class="fx-filter" data-intel-filter="${c}" aria-pressed="${i === 0}">${c === 'all' ? 'All' : CLASS_LABEL[c]}</button>`).join('')}<button type="button" class="fx-filter" data-intel-filter="saved" aria-pressed="false">Saved</button></div></div>
<p class="fx-fine" data-intel-count>${records.length} stories · updated ${esc(when(ctx.generatedAt))}</p>
<ol class="fx-list">${items}</ol>
<p class="fx-empty" data-intel-empty hidden>No stories match. Try another company, ticker or market.</p>
<p class="fx-fine"><a href="/intelligence/method">How FYNX Intelligence is made</a> · <a href="/intelligence/archive/">Browse the publication archive</a> · Headlines and short excerpts are credited to their publishers.</p>
${product ? Product.content(product) : ''}
</main>`;
  const jsonld = {'@context':'https://schema.org','@graph':[
    {'@type':'CollectionPage','@id':canonical+'#webpage',name:'FYNX Intelligence',url:canonical,isPartOf:{'@id':SITE+'/#website'},publisher:{'@id':SITE+'/#organization'}},
    {'@type':'Organization','@id':SITE+'/#organization',name:'FYNX Finance World',url:SITE+'/',logo:SITE+'/apple-touch-icon.png'},
    {'@type':'WebSite','@id':SITE+'/#website',name:'FYNX Finance World',url:SITE+'/',publisher:{'@id':SITE+'/#organization'}},
    {'@type':'BreadcrumbList',itemListElement:[{'@type':'ListItem',position:1,name:'FYNX Finance World',item:SITE+'/'},{'@type':'ListItem',position:2,name:product?.name || 'FYNX Intelligence',item:canonical}]}
  ]};
  return head({title: 'FYNX Intelligence — markets behind the news', description: 'Original FYNX analysis of today’s financial news: the markets each story moves, computed market data, upcoming catalysts and credited original sources.', canonical, assets: ctx.assets, productGuide:Boolean(product), jsonld}) + '\n' + shell(body, 'hub');
}

function methodPage(ctx) {
  const body = `<main id="fx-main" class="fx-main"><article class="fx-article"><header class="fx-head"><p class="fx-kicker"><span class="fx-dot" aria-hidden="true"></span>FYNX INTELLIGENCE · METHOD</p><h1>How FYNX Intelligence is made</h1></header>
${section('m1', 'What we collect', '<p>Headlines, publication times, links and short descriptions from publisher RSS feeds and news services that FYNX already uses, plus short source excerpts only where a publisher\'s site allows automated access. We never bypass paywalls and never store or republish full articles.</p>')}
${section('m2', 'How stories are chosen', '<p>Reports of the same event are grouped together. A story gets an Intelligence page only when it names a market FYNX can measure — a company with a listed share, an index, a currency, a commodity, a crypto asset or US rates — and has either several independent reports or a usable source excerpt. Stories about allegations, accidents or violence are held back for human review.</p>')}
${section('m3', 'Verified data', '<p>Prices and daily history come from FYNX\'s hourly market snapshot (Yahoo Finance, delayed). Treasury yields come from the U.S. Treasury; Fed funds pricing from CBOT futures and the New York Fed; policy rates from the Bank for International Settlements; the economic calendar from FYNX\'s weekly calendar snapshot; earnings dates from Nasdaq. Every figure on a page names its source and time.</p>')}
${section('m4', 'AI-assisted analysis', '<p>When enabled, an AI model drafts the overview, interpretation and scenarios from the collected facts only. An automatic check rejects any draft that contains a number, quotation or cited source that is not in those facts; rejected stories are not published. Pages say plainly whether AI was used. AI drafts are not reviewed by a human editor before publication.</p>')}
${section('authorship', 'Authorship and publication', '<p>FYNX Intelligence is the organizational author of these automated market data briefs and analysis pages. Original reporting belongs to the named publishers, whose source reports are linked on each page. A “Data brief” presents reported headlines and computed market context. “Analysis” identifies AI-assisted interpretation and scenarios. These labels do not claim first-hand reporting, a human reporter or human editorial review.</p><p>The publication is part of <a href="/about">FYNX Finance World</a>. See <a href="/privacy">who operates FYNX</a> and <a href="/contact">contact information</a>.</p>')}
${section('m5', 'Updates and corrections', '<p>Developing stories are re-checked for 36 hours. Publication time records when FYNX first published its brief; original publishers retain their own reporting dates. The modification time changes when the brief’s content changes, not simply because the feed was checked. Recent coverage appears in the rolling feed; previously published pages remain available in the <a href="/intelligence/archive/">publication archive</a> with their dated observations. To report an error, use the <a href="/contact">contact page</a>.</p>')}
${section('m6', 'Publishers', '<p>Original reporting belongs to its publishers. FYNX credits every source by name, summarises in its own words and is not affiliated with or endorsed by them.</p>')}
</article></main>`;
  return head({title: 'How FYNX Intelligence is made | FYNX Finance World', description: 'Sources, story selection, verified data, AI assistance, update and correction policy for FYNX Intelligence analysis pages.', canonical: SITE + '/intelligence/method.html', assets: ctx.assets}) + '\n' + shell(body, 'hub');
}

function archivePage(records, ctx) {
  const canonical = SITE + '/intelligence/archive/';
  const body = `<main id="fx-main" class="fx-main fx-hub"><header class="fx-head"><p class="fx-kicker">FYNX INTELLIGENCE · ARCHIVE</p><h1>Publication archive</h1><p class="fx-deck">Browse published FYNX data briefs and analysis by their original publication date. Historical market observations and events describe their publication period.</p><p><a href="/intelligence/">Return to recent coverage</a> · <a href="/intelligence/method">Sources and publication method</a></p></header><ol class="fx-list">${records.map(r => `<li class="fx-item"><a href="${esc(new URL(r.url).pathname)}"><span class="fx-item-kicker">${esc(r.kind)}${r.archived ? ' · Archived' : ''}</span><b>${esc(r.headline)}</b><span class="fx-item-meta">Published <time datetime="${esc(r.publishedAt)}">${esc(when(r.publishedAt))}</time></span></a></li>`).join('')}</ol>${!records.length ? '<p>No published briefs are available yet.</p>' : ''}</main>`;
  return head({title:'Intelligence Publication Archive | FYNX Finance World',description:'Browse the FYNX Intelligence publication archive: source-linked market data briefs and analysis with original publication dates.',canonical,assets:ctx.assets,jsonld:{'@context':'https://schema.org','@type':'CollectionPage',name:'FYNX Intelligence publication archive',url:canonical}})+'\n'+shell(body,'hub');
}

module.exports = {articlePage, hubPage, archivePage, methodPage, seoMetadata, esc, when, observationTime, SITE};
