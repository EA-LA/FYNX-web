'use strict';
// Reproducible cards use the official FYNX mark and the licensed Inter font.
const fs=require('node:fs'),path=require('node:path'),{Resvg}=require('@resvg/resvg-js');
const {products}=require('../content/product-seo.cjs');
const esc=v=>String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function wrap(text,limit){const lines=[''];for(const word of text.split(/\s+/)){let i=lines.length-1;if(lines[i]&&(lines[i]+' '+word).length>limit){lines.push(word);}else lines[i]+=(lines[i]?' ':'')+word;}return lines;}
function build(root=path.resolve(__dirname,'..')){
 const out=path.join(root,'assets/social/products');fs.mkdirSync(out,{recursive:true});
 const logo=fs.readFileSync(path.join(root,'apple-touch-icon.png')).toString('base64'),manifest=[];
 for(const p of products){
  const title=wrap(p.h1,39),desc=wrap(p.description,80);if(title.length>3||desc.length>3)throw Error('Social card copy needs editing: '+p.id);
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630"><defs><linearGradient id="bg" x2="1" y2="1"><stop stop-color="#0b0e0d"/><stop offset="1" stop-color="#192720"/></linearGradient></defs><rect width="1200" height="630" fill="url(#bg)"/><g fill="none" stroke="#283e32"><path d="M0 550h1200M880 0v550M1040 0v550M720 0v550"/><circle cx="1110" cy="155" r="220"/><circle cx="1110" cy="155" r="155"/><circle cx="1110" cy="155" r="90"/></g><clipPath id="fynx-logo-clip"><rect x="60" y="42" width="68" height="68" rx="15"/></clipPath><image x="60" y="42" width="68" height="68" clip-path="url(#fynx-logo-clip)" xlink:href="data:image/png;base64,${logo}"/><g font-family="Inter" fill="#f1f5f3"><text x="148" y="72" font-size="25" font-weight="600">FYNX Finance World</text><text x="149" y="99" font-size="12" letter-spacing="2.4" fill="#a9bdb2">RESEARCH · TOOLS · KNOWLEDGE</text><text x="64" y="174" font-size="13" font-weight="600" letter-spacing="2.3" fill="#bddbcb">${esc(p.category.toUpperCase())}</text>${title.map((s,i)=>`<text x="60" y="${248+i*64}" font-size="49" font-weight="600" letter-spacing="-1.7">${esc(s)}</text>`).join('')}${desc.map((s,i)=>`<text x="64" y="${437+i*29}" font-size="22" fill="#b0bdb6">${esc(s)}</text>`).join('')}<text x="64" y="596" font-size="17" fill="#a9bdb2">fynxfinanceworld.com</text><text x="1136" y="595" text-anchor="end" font-size="11" letter-spacing="2" fill="#bddbcb">FINANCE. WITH PERSPECTIVE.</text></g></svg>`;
  const png=new Resvg(svg,{font:{fontFiles:[path.join(__dirname,'social-assets/Inter.ttf')],loadSystemFonts:false,defaultFontFamily:'Inter'}}).render().asPng();
  for(const [ext,data]of [['svg',svg],['png',png]]){const target=path.join(out,p.id+'.'+ext);if(!fs.existsSync(target)||!fs.readFileSync(target).equals(Buffer.from(data)))fs.writeFileSync(target,data);}
  manifest.push({id:p.id,page:p.file,image:'/assets/social/products/'+p.id+'.png',width:1200,height:630,alt:'FYNX Finance World — '+p.h1});
 }
 fs.writeFileSync(path.join(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');console.log(`Generated ${manifest.length} product-specific 1200 × 630 social cards.`);
 return manifest;
}
module.exports={build,wrap};if(require.main===module)build();
