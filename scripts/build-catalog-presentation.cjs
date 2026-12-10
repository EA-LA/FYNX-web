'use strict';
// Refresh factual catalog copy while retaining the directory's released layout.
const fs=require('node:fs'),path=require('node:path'),{JSDOM}=require('jsdom');
const groups=require('../content/company-products.cjs'),{esc}=require('./product-seo-content.cjs');
function build(root=path.resolve(__dirname,'..')){
 fs.writeFileSync(path.join(root,'assets/js/company-products-data.js'),'/* Generated from content/company-products.cjs. */\nwindow.FynxCompanyProducts = '+JSON.stringify(groups).replace(/</g,'\\u003c')+';\n');
 const file=path.join(root,'products.html');let html=fs.readFileSync(file,'utf8');const dom=new JSDOM(html,{includeNodeLocations:true}),edits=[];
 for(const item of groups.flatMap(g=>g.items)){
  const li=[...dom.window.document.querySelectorAll('[data-product-item]')].find(li=>li.querySelector('.fp-item-title')?.firstChild?.textContent.trim()===item.name);
  if(!li)throw Error('Missing catalog product: '+item.name);
  const description=li.querySelector('.fp-description'),d=dom.nodeLocation(description);edits.push({start:d.startTag.endOffset,end:d.endTag.startOffset,text:esc(item.description)});
  const status=li.querySelector('.fp-status');if(status){const s=dom.nodeLocation(status);edits.push({start:s.startOffset,end:s.endOffset,text:item.status?`<span class="fp-status">${esc(item.status)}</span>`:''});}
  else if(item.status)edits.push({start:d.startOffset,end:d.startOffset,text:`<span class="fp-status">${esc(item.status)}</span>`});
 }
 for(const e of edits.sort((a,b)=>b.start-a.start))html=html.slice(0,e.start)+e.text+html.slice(e.end);
 fs.writeFileSync(file,html);dom.window.close();console.log('Catalog descriptions and availability refreshed for 59 entries.');
}
module.exports={build};if(require.main===module)build();
