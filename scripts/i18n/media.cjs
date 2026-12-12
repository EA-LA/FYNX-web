'use strict';
const fs = require('node:fs');
const path = require('node:path');
const clips = require('../../i18n/media.json');
const strings = [...new Set(clips.flatMap(clip=>[clip.title,...clip.cues.map(c=>c[2])]))];
const escape = text => text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function writeMedia(dist, C, dictionaries) {
  const media = path.join(dist, 'assets/video');
  if (!clips.every(clip=>fs.existsSync(path.join(media,clip.file+'.mp4')))) return;
  const base = '/assets/video/accessible', root = path.join(media,'accessible');
  const editions = [C.CONFIG.sourceLanguage,...C.CONFIG.languages.filter(l=>strings.every(s=>dictionaries.get(l.code)?.[C.key(s)]))];
  const pages = editions.map(l=>({l, slug:l.path||'en', text:s=>l.code==='en'?s:dictionaries.get(l.code)[C.key(s)].t}));
  const links = pages.map(({l,slug})=>`<a lang="${l.hreflang}" href="${base}/${slug}/">${escape(l.name)}</a>`).join(' · ');
  for (const {l,slug,text} of pages) {
    const dir = path.join(root,slug);
    fs.mkdirSync(dir,{recursive:true});
    const figures = clips.map(clip=>{
      const title=escape(text(clip.title));
      const cues=clip.cues.map(([start,end,en])=>`${start} --> ${end}\n${escape(text(en))}`);
      fs.writeFileSync(path.join(dir,clip.file+'.vtt'),'WEBVTT\n\n'+cues.join('\n\n')+'\n');
      const tracks=pages.map(p=>`<track kind="descriptions" srclang="${p.l.hreflang}" label="${escape(p.l.name)}" src="${base}/${p.slug}/${clip.file}.vtt"${p.slug===slug?' default':''}>`).join('');
      const lines=clip.cues.map(([start,,en])=>`<p><time>${start.slice(3,8)}</time> ${escape(text(en))}</p>`).join('');
      return `<section id="${clip.file}"><h2>${title}</h2><video controls playsinline preload="metadata" width="688" height="464" aria-label="${title}" src="/assets/video/${clip.file}.mp4">${tracks}</video>${lines}</section>`;
    }).join('');
    const html=`<!doctype html><html lang="${l.hreflang}" dir="${l.dir}"><meta charset="utf-8"><meta name="robots" content="noindex,follow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(text(clips[0].title))} · ${escape(text(clips[1].title))}</title><style>body{max-width:48rem;margin:auto;padding:1rem;font:1rem/1.5 system-ui,sans-serif;color:#151c18}video{width:100%;height:auto;background:#111}a{color:#215e44}time{font-variant-numeric:tabular-nums}section{margin-block:2rem}</style><main><h1>FYNX</h1><nav aria-label="Language">${links}</nav>${figures}</main></html>`;
    fs.writeFileSync(path.join(dir,'index.html'),html);
  }
}
module.exports = {strings,writeMedia};
