'use strict';
// Publication metadata is separate from retrieval time and the rolling feed.
const {createHash} = require('node:crypto');
const Reader = require('../../backend/news-reader.cjs');
const SITE = 'https://www.fynxfinanceworld.com';
const DAY = 86400000;
const validSlug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && !['data', 'archive'].includes(value);
const validTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:\d{2})$/.test(value) && Number.isFinite(Date.parse(value));
const safeSource = value => Reader.safeURL(value);
const articleURL = slug => validSlug(slug) ? `${SITE}/intelligence/${slug}/` : null;
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
const stable = value => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])) : value;

function contentFingerprint(record) {
  // Related navigation, retrieval timestamps and expiry bookkeeping aren't a
  // new edition. Actual text, sources, observed market data and images are.
  const fields = ['headline','summary','whyData','facts','stats','companies','themes','macro','catalysts','dataPoints','method','narrative','model'];
  const content = Object.fromEntries(fields.map(key => [key, record[key] ?? null]));
  content.sources = (record.sources || []).map(({publisher,title,url,publishedAt}) => ({publisher,title,url,publishedAt}));
  const excerpt = record.excerpt;
  content.excerpt = excerpt ? {text:excerpt.text,publisher:excerpt.publisher,sourceURL:excerpt.sourceURL,image:excerpt.image ? {url:excerpt.image.url,credit:excerpt.image.credit,licenseURL:excerpt.image.licenseURL} : null} : null;
  return createHash('sha256').update(JSON.stringify(stable(content))).digest('hex');
}
function publicationDates(record, previous, now = Date.now()) {
  const stamp = new Date(now).toISOString();
  const publishedAt = previous?.publishedAt || record.publishedAt || stamp;
  return {...record, publishedAt, updatedAt: previous && contentFingerprint(record) === contentFingerprint(previous) ? previous.updatedAt || publishedAt : stamp};
}
function articleImage(record, now = Date.now()) {
  const primary = record.sources?.[0], candidate = record.excerpt?.image;
  if (!primary || !candidate) return null;
  // Publisher OG metadata alone is not proof of a reusable image license.
  const image = Reader.approvedImage(candidate, {link:primary.url,pubDate:primary.publishedAt,source:primary.publisher}, {now,expiresAt:Date.parse(candidate.expiresAt)});
  return image && image.url.startsWith('https://') && image.width && image.height ? image : null;
}
function recordMetadata(record, archived = false) {
  if (!articleURL(record.slug) || !validTime(record.publishedAt) || !validTime(record.updatedAt) || !record.headline) return null;
  return {slug:record.slug,url:articleURL(record.slug),headline:record.headline,description:record.summary || '',publishedAt:record.publishedAt,updatedAt:record.updatedAt,kind:record.method === 'ai' ? 'Analysis' : 'Data brief',archived};
}
function newsSitemap(records, now = Date.now()) {
  const rows = records.filter(r => r && articleURL(r.slug) === r.url && validTime(r.publishedAt) && Date.parse(r.publishedAt) <= now && Date.parse(r.publishedAt) > now - 2 * DAY);
  if (rows.length > 1000) throw new Error('News sitemap exceeds 1,000 articles; split it before publication.');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">\n${rows.map(r => `  <url><loc>${esc(r.url)}</loc><news:news><news:publication><news:name>FYNX Finance World</news:name><news:language>en</news:language></news:publication><news:publication_date>${esc(r.publishedAt)}</news:publication_date><news:title>${esc(r.headline)}</news:title></news:news></url>`).join('\n')}\n</urlset>\n`;
}
function archiveSitemap(records) {
  const hubs = ['/intelligence/','/intelligence/method','/intelligence/archive/'];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${hubs.map(p => `  <url><loc>${SITE+p}</loc></url>`).concat(records.map(r => `  <url><loc>${esc(r.url)}</loc>${validTime(r.updatedAt) ? `<lastmod>${esc(r.updatedAt)}</lastmod>` : ''}</url>`)).join('\n')}\n</urlset>\n`;
}
module.exports = {SITE,DAY,validSlug,validTime,safeSource,articleURL,contentFingerprint,publicationDates,articleImage,recordMetadata,newsSitemap,archiveSitemap};
