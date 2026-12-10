'use strict';
const fs=require('node:fs'),path=require('node:path'),{parse}=require('parse5');
const {publicSiteFiles}=require('./public-site-files.cjs'),{inspect,metadataFor}=require('./build-site-metadata.cjs');
const {products,catalogStrategies}=require('../content/product-seo.cjs');
function build(root=path.resolve(__dirname,'..')){
 const pages=publicSiteFiles(root).map(file=>{
  const html=fs.readFileSync(path.join(root,file),'utf8'),m=inspect(html),policy=metadataFor(file,html),headings=[];
  function text(n){return n.value||n.childNodes?.map(text).join('')||'';}
  function walk(n){if(n.tagName==='h1')headings.push(text(n).replace(/\s+/g,' ').trim());for(const c of n.childNodes||[])walk(c);}walk(parse(html));
  return {file,url:m.canonical,indexable:!policy.noindex,title:m.title,description:m.meta.description,h1:headings,schemaTypes:[...new Set(m.schemas.flatMap(s=>s['@graph']||[s]).map(s=>s['@type']))],productId:products.find(p=>p.file===file)?.id||null};
 });
 const result={catalogEntries:catalogStrategies.length,publicProductsOptimized:products.length,publicHtmlFiles:pages.length,indexablePages:pages.filter(p=>p.indexable).length,nonindexablePages:pages.filter(p=>!p.indexable).length,catalogStrategies,pages};
 const target=path.join(root,'docs/seo/page-inventory.json');fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,JSON.stringify(result,null,2)+'\n');console.log(`SEO inventory: ${result.catalogEntries} catalog entries, ${result.publicProductsOptimized} optimized product pages, ${result.publicHtmlFiles} HTML files.`);return result;
}
module.exports={build};if(require.main===module)build();
