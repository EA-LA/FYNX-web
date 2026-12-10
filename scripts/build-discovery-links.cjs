'use strict';
// Reconcile newly catalogued resources without rerunning page/design generators.
// Existing cards, search keywords, personal-workflow links and layout are retained.
const fs = require('node:fs');
const path = require('node:path');
const {JSDOM} = require('jsdom');
const {canonicalPath} = require('./url-routing.cjs');
const escape = value => String(value || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const clean = value => canonicalPath(new URL(value, 'https://www.fynxfinanceworld.com').pathname);
function patch(source, edits) {
  for (const edit of edits.sort((a,b)=>b.start-a.start)) source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
  return source;
}
function card(entry) {
  const title=escape(entry.title),url=escape(clean(entry.url)),category=escape(entry.category);
  const search=escape([entry.title,entry.description,entry.keywords,entry.topic].filter(Boolean).join(' ').toLowerCase());
  return `<article class="discovery-card" data-resource-url="${url}" data-category="${category}" data-search="${search}"><div class="discovery-card-top"><span>${category}</span><button type="button" data-save-resource="${url}" aria-label="Save ${title}" aria-pressed="false">＋</button></div><h2><a href="${url}">${title}<span aria-hidden="true">↗︎</span></a></h2><p>${escape(entry.description)}</p></article>`;
}
function build(root=path.resolve(__dirname,'..')) {
  const indexFile=path.join(root,'assets/resource-index.json');
  const originalEntries=JSON.parse(fs.readFileSync(indexFile,'utf8'));
  const expired=value=>{const route=clean(value);return route==='/news/news'||(/^\/intelligence\/[^/]+\/$/.test(route)&&!fs.existsSync(path.join(root,route,'index.html')));};
  // Preserve published archives, but stop advertising genuinely missing pages
  // and the standalone News wrapper whose canonical destination is /news.
  const entries=originalEntries.filter(entry=>!expired(entry.url));
  if(entries.length!==originalEntries.length)fs.writeFileSync(indexFile,JSON.stringify(entries,null,2)+'\n');
  let added=0,retiredCards=0,replaced=0;
  for(const file of ['explore.html','directory.html']) {
    const target=path.join(root,file),source=fs.readFileSync(target,'utf8');
    const dom=new JSDOM(source,{includeNodeLocations:true,url:'https://www.fynxfinanceworld.com/'+file});
    const doc=dom.window.document,edits=[];
    if(file==='explore.html') {
      const allCards=[...doc.querySelectorAll('.discovery-card')];
      const cards=allCards.filter(node=>!expired(node.dataset.resourceUrl));
      for(const node of allCards.filter(node=>expired(node.dataset.resourceUrl))){const loc=dom.nodeLocation(node);edits.push({start:loc.startOffset,end:loc.endOffset,text:''});retiredCards++;}
      const known=new Set(cards.map(node=>clean(node.dataset.resourceUrl)));
      const missing=entries.filter(entry=>!known.has(clean(entry.url)));
      const grid=doc.querySelector('.discovery-grid');
      if(!grid) throw new Error('Explore library grid is missing');
      for(const category of new Set(missing.map(entry=>entry.category))) {
        const last=cards.filter(node=>node.dataset.category===category).at(-1);
        const offset=last?dom.nodeLocation(last).endOffset:dom.nodeLocation(grid).endTag.startOffset;
        edits.push({start:offset,end:offset,text:'\n'+missing.filter(entry=>entry.category===category).map(card).join('\n')});
      }
      const counter=doc.querySelector('#discovery-count');
      if(!counter) throw new Error('Explore library count is missing');
      const countLocation=dom.nodeLocation(counter);
      edits.push({start:countLocation.startTag.endOffset,end:countLocation.endTag.startOffset,text:`${cards.length+missing.length} resources`});
      added+=missing.length;
    } else {
      for(const link of doc.querySelectorAll('main li > a[href]'))if(expired(link.getAttribute('href'))){const loc=dom.nodeLocation(link.parentElement);edits.push({start:loc.startOffset,end:loc.endOffset,text:''});}
      const known=new Set([...doc.querySelectorAll('main a[href]')].map(node=>clean(node.getAttribute('href'))));
      // The independent article publisher keeps the hub fresh; the light directory
      // must never pin rolling article snapshots.
      const missing=entries.filter(entry=>!/^\/intelligence\/[^/]+\/$/.test(clean(entry.url))&&!known.has(clean(entry.url)));
      for(const category of new Set(missing.map(entry=>entry.category))) {
        const section=[...doc.querySelectorAll('main section')].find(node=>node.querySelector('h2')?.textContent===category);
        const list=section?.querySelector('ul');
        if(!list) throw new Error(`Directory category missing: ${category}`);
        const offset=dom.nodeLocation(list).endTag.startOffset;
        edits.push({start:offset,end:offset,text:missing.filter(entry=>entry.category===category).map(entry=>`<li><a href="${escape(clean(entry.url))}">${escape(entry.title)}</a></li>`).join('')});
      }
      added+=missing.length;
    }
    const updated=patch(source,edits);
    if(updated!==source) fs.writeFileSync(target,updated);
    dom.window.close();
  }
  const evergreen=[
    ['/intelligence/','Market Intelligence','Browse the current published stories and their market context.'],
    ['/intelligence/method','How FYNX Intelligence works','Understand the sources, evidence and methodology behind FYNX research.'],
    ['/news','Market news','Explore the latest market news across asset classes.']
  ];
  for(const file of ['terminal.html','macro-desk.html','partners.html','pro.html']) {
    const target=path.join(root,file);if(!fs.existsSync(target))continue;
    const source=fs.readFileSync(target,'utf8'),dom=new JSDOM(source,{includeNodeLocations:true}),edits=[];
    const stale=[...dom.window.document.querySelectorAll('.resource-related a[href]')].filter(node=>expired(node.getAttribute('href')));
    stale.forEach((node,i)=>{const [url,title,description]=evergreen[i%evergreen.length],loc=dom.nodeLocation(node);edits.push({start:loc.startOffset,end:loc.endOffset,text:`<a href="${url}"><strong>${escape(title)}</strong><span>${escape(description)}</span></a>`});});
    if(edits.length)fs.writeFileSync(target,patch(source,edits));replaced+=edits.length;dom.window.close();
  }
  console.log(`Discovery links reconciled: ${added} missing links added; ${originalEntries.length-entries.length} expired index entries and ${retiredCards} expired cards removed; ${replaced} stale related links replaced with labeled current resources.`);
  return {added,retiredEntries:originalEntries.length-entries.length,retiredCards,replaced};
}
if(require.main===module)build();
module.exports={build};
