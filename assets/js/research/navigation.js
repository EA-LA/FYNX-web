import {routes} from './routes.js?v=20261210-product-seo-1';

const cleanPath=path=>path.replace(/\/index\.html$/i,'/').replace(/\.html$/i,'');
const brandedTitle=route=>route.title;
export const currentRoute=()=>routes.find(route=>cleanPath(route.url)===cleanPath(location.pathname))||routes[0];
let shownURL=null;
export function updatePageIdentity(route) {
  if(shownURL===route.url)return;
  shownURL=route.url;
  const url='https://www.fynxfinanceworld.com'+cleanPath(route.url), title=brandedTitle(route);
  document.title=title;
  document.body.dataset.researchPanel=route.panel;
  document.querySelector('.desk-heading h1').textContent=route.heading;
  document.querySelector('.desk-lead').textContent=route.lead;
  // Curated static guidance follows client-side tool navigation too.
  const previousGuide=document.querySelector('[data-product-seo]');
  if(route.seoGuide){
    const template=document.createElement('template');template.innerHTML=route.seoGuide;
    const nextGuide=template.content.querySelector('[data-product-seo]');
    if(previousGuide)previousGuide.replaceWith(nextGuide);else document.querySelector('main').append(nextGuide);
  }else previousGuide?.remove();
  document.querySelector('link[rel=canonical]').href=url;
  for(const [selector,value] of [['meta[name=description]',route.description],['meta[property="og:title"]',title],['meta[property="og:description"]',route.description],['meta[property="og:url"]',url],['meta[name="twitter:title"]',title],['meta[name="twitter:description"]',route.description],['meta[name="twitter:url"]',url],['meta[property="og:image:alt"]',title.replace(' | ',' — ')],['meta[name="twitter:image:alt"]',title.replace(' | ',' — ')]])document.querySelector(selector)?.setAttribute('content',value);
  if(route.seoImage)for(const selector of ['meta[property="og:image"]','meta[property="og:image:secure_url"]','meta[name="twitter:image"]'])document.querySelector(selector)?.setAttribute('content',route.seoImage);
  let guide=document.getElementById('research-tool-guide');
  if(!route.instructions)guide?.remove();
  else {
    if(!guide){guide=document.createElement('section');guide.id='research-tool-guide';guide.className='desk-sources tool-explainer';const heading=document.createElement('h2');heading.textContent='How to use this tool';guide.append(heading,document.createElement('p'));document.getElementById('sources').before(guide);}
    guide.querySelector('p').textContent=route.instructions;
  }
  // Keep the browser history entry, visible content and search identity aligned.
  for(const script of document.querySelectorAll('script[type="application/ld+json"]')){
    const data=JSON.parse(script.textContent);
    if(data['@type']==='BreadcrumbList'){const last=data.itemListElement.at(-1);last.name=route.heading;last.item=url;}
    for(const entity of data['@graph']||[]){
      if(entity['@type']==='WebPage')Object.assign(entity,{'@id':url+'#webpage',url,name:title,description:route.description,mainEntity:{'@id':url+'#tool'}});
      if(['WebApplication','SoftwareApplication'].includes(entity['@type']))Object.assign(entity,{'@id':url+'#tool',url,name:route.heading,description:route.description,...(route.seoAvailability?{isAccessibleForFree:['free','free-account'].includes(route.seoAvailability)}:{})});
    }
    script.textContent=JSON.stringify(data);
  }
}
export function enableRouteNavigation(navigate) {
  addEventListener('popstate',navigate);
  document.getElementById('desk-nav').addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(!link||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||link.target==='_blank')return;
    const destination=new URL(link.href);
    if(destination.origin!==location.origin||!routes.some(route=>cleanPath(route.url)===cleanPath(destination.pathname)))return;
    event.preventDefault();
    if(location.pathname!==destination.pathname||location.hash)history.pushState(null,'',cleanPath(destination.pathname));
    navigate();
    const panel=document.getElementById('research-panel');panel.focus({preventScroll:true});
    if(panel.getBoundingClientRect().top<0)panel.scrollIntoView({block:'start'});
  });
}
