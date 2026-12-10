'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const P = require('../../scripts/intelligence/publication.cjs');
const R = require('../../scripts/intelligence/render.cjs');
const {build,metadataFromHTML} = require('../../scripts/build-news-seo.cjs');
const now = Date.parse('2026-12-10T12:00:00Z');
function record(slug, publishedAt='2026-12-10T08:00:00Z') {
  return {id:slug,slug,articleIds:['source-'+slug],headline:'Markets & rates: a sourced data brief',summary:'An attributed market data brief with dated observations.',whyData:'Context only.',sources:[{publisher:'Example News',title:'A source report',url:'https://example.org/'+slug,publishedAt}],stats:[],companies:[],themes:[],facts:[],dataPoints:[],macro:[],catalysts:[],related:[],excerpt:null,narrative:null,method:'data',publishedAt,updatedAt:publishedAt,analyzedAt:publishedAt};
}
const context = {assets:'',bySlug:new Map(),now};
test('byline dates, author and safe source links agree with article structured data', () => {
  const r=record('source-test'),html=R.articlePage(r,context);
  assert.match(html,/By <a href="\/intelligence\/method#authorship">FYNX Intelligence<\/a>/);
  assert.ok(html.includes('Published <time datetime="'+r.publishedAt+'"'));
  assert.ok(html.includes('"datePublished":"'+r.publishedAt+'"'));
  assert.ok(html.includes('href="https://example.org/source-test" target="_blank" rel="noopener noreferrer"'));
  assert.ok(html.includes('"articleSection":"Data brief"'));
  const bad={...r,sources:[{...r.sources[0],url:'javascript:alert(1)'}]};
  assert.doesNotMatch(R.articlePage(bad,context),/href="javascript:/);
});
test('only source-bound unexpired licensed images enter schema and static content', () => {
  const r=record('image-test');
  const image={url:'https://images.example.org/story.jpg',sourceURL:r.sources[0].url,licenseURL:'https://creativecommons.org/licenses/by/4.0/',credit:'Example photographer',width:1200,height:800,expiresAt:'2026-12-12T00:00:00Z'};
  r.excerpt={text:'This is a complete attributed sentence about the story.',expiresAt:image.expiresAt,image};
  const html=R.articlePage(r,context);
  assert.ok(html.includes('"image":{"@type":"ImageObject","url":"'+image.url+'"'));
  assert.ok(html.includes('<img src="'+image.url+'" width="1200" height="800"'));
  assert.ok(html.includes('Example photographer'));
  for(const invalid of [{...image,licenseURL:null},{...image,sourceURL:'https://example.org/different-story'},{...image,expiresAt:'2026-12-09T00:00:00Z'},{...image,width:null},{...image,url:'http://images.example.org/story.jpg'}]){
    const page=R.articlePage({...r,excerpt:{...r.excerpt,image:invalid}},context);
    assert.ok(!page.includes('"image":{"@type":"ImageObject","url":"'+image.url+'"'));
    assert.ok(page.includes('/assets/social/fynx-intelligence.png'),'owned brand social fallback');
  }
});
test('no-op refreshes preserve first publication and modification dates', () => {
  const previous=record('stable');
  const checked={...previous,updatedAt:new Date(now).toISOString(),related:['different-story'],articleIds:['new-bookkeeping-id']};
  const result=P.publicationDates(checked,previous,now);
  assert.equal(result.publishedAt,previous.publishedAt);assert.equal(result.updatedAt,previous.updatedAt);
  assert.equal(P.publicationDates({...checked,summary:'A corrected factual summary.'},previous,now).updatedAt,new Date(now).toISOString());
  const reordered={...checked,sources:[Object.fromEntries(Object.entries(previous.sources[0]).reverse())]};
  assert.equal(P.publicationDates(reordered,previous,now).updatedAt,previous.updatedAt);
});
test('news sitemap includes only original publication dates in the last two days', () => {
  const dates=['2026-12-10T08:00:00Z','2026-12-08T12:00:00Z','2026-12-08T12:00:01Z','2026-12-11T00:00:00Z'];
  const rows=dates.map((d,i)=>P.recordMetadata({...record('brief-'+i,d),updatedAt:'2026-12-10T11:00:00Z'}));
  const xml=P.newsSitemap(rows,now);
  assert.equal((xml.match(/<news:news>/g)||[]).length,2);
  assert.ok(xml.includes('/brief-0/'));assert.ok(xml.includes('/brief-2/'));
  assert.ok(!xml.includes('/brief-1/'));assert.ok(!xml.includes('/brief-3/'));
  assert.match(xml,/Markets &amp; rates/);
  assert.ok(!xml.includes('<news:publication_date>2026-12-10T11:00:00Z'));
  assert.equal((P.newsSitemap([],now).match(/<url>/g)||[]).length,0);
  assert.throws(()=>P.newsSitemap(Array.from({length:1001},(_,i)=>P.recordMetadata(record('item-'+i))),now),/1,000/);
});
test('offline presentation retains archived and orphaned published URLs and is idempotent', t => {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'fynx-news-archive-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const active=record('recent'),old=record('saved-bookmark','2026-11-01T12:00:00Z'),orphan=record('historic-only-html','2026-10-01T12:00:00Z');
  const write=(f,text)=>{fs.mkdirSync(path.dirname(path.join(root,f)),{recursive:true});fs.writeFileSync(path.join(root,f),text);};
  write('news/article.html','<html><head></head><body></body></html>');
  write('intelligence/data/articles.json',JSON.stringify({generatedAt:active.publishedAt,articles:[active]}));
  write('intelligence/data/archive.json',JSON.stringify({articles:[old]}));
  const original=R.articlePage(orphan,context);write('intelligence/'+orphan.slug+'/index.html',original);
  assert.deepEqual(build(root,{now}),{articles:3,archives:2,recent:1});
  const saved=fs.readFileSync(path.join(root,'intelligence/saved-bookmark/index.html'),'utf8');
  assert.match(saved,/Archived brief/);assert.ok(saved.includes(old.publishedAt));
  assert.equal(fs.readFileSync(path.join(root,'intelligence/historic-only-html/index.html'),'utf8'),original,'existing article content is never fabricated or removed');
  const archive=fs.readFileSync(path.join(root,'intelligence/archive/index.html'),'utf8');
  for(const slug of [active.slug,old.slug,orphan.slug])assert.ok(archive.includes('/intelligence/'+slug+'/'));
  const sitemap=fs.readFileSync(path.join(root,'intelligence/sitemap.xml'),'utf8');assert.ok(sitemap.includes(old.updatedAt));
  const indexBefore=fs.readFileSync(path.join(root,'intelligence/data/archive-index.json'),'utf8');
  build(root,{now});assert.equal(fs.readFileSync(path.join(root,'intelligence/data/archive-index.json'),'utf8'),indexBefore);
  assert.equal(fs.readFileSync(path.join(root,'robots.txt'),'utf8').match(/news-sitemap.xml/g).length,1);
});
test('noindex, foreign-canonical and invalid-date HTML is excluded from archive indexing', () => {
  const r=record('old-page'),html=R.articlePage(r,context);
  assert.ok(metadataFromHTML(r.slug,html));
  assert.equal(metadataFromHTML(r.slug,html.replace('index,follow,max-image-preview:large','noindex,follow')),null);
  assert.equal(metadataFromHTML('different-page',html),null);
  assert.equal(metadataFromHTML(r.slug,html.replace('"datePublished":"'+r.publishedAt+'"','"datePublished":"not-a-date"')),null);
});
