#!/usr/bin/env node
// Deterministic, offline social-card build. Official logo and site palette only.
// Font: Inter, SIL OFL 1.1; see social-assets/OFL.txt. npm ci, then run this file.
const fs = require('node:fs');
const path = require('node:path');
const { Resvg } = require('@resvg/resvg-js');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'assets/social');
const fontPath = path.join(__dirname, 'social-assets/Inter.ttf');
const logo = fs.readFileSync(path.join(root, 'apple-touch-icon.png')).toString('base64');
const brand = { ink: '#0b0c0c', panel: '#101212', green: '#c4dbd1', line: '#292d2c', text: '#f2f4f3', muted: '#a0a7a4' };
const cards = [
  ['home', 'Finance World', ['Your market.', 'Your perspective.'], ['Research, tools and knowledge', 'for a more informed process.'], 'FYNX FINANCE WORLD', 'orbit'],
  ['terminal', 'Terminal', ['The market.', 'In perspective.'], ['A focused workspace for research,', 'market context and decision-making.'], 'TERMINAL', 'chart'],
  ['intelligence', 'Market Intelligence', ['Market', 'Intelligence'], ['Connect the headlines.', 'Understand the bigger picture.'], 'INTELLIGENCE', 'network'],
  ['news', 'Market News', ['The stories', 'behind the market.'], ['Explore market news and the themes', 'shaping the financial world.'], 'MARKET NEWS', 'news'],
  ['journal', 'Trading Journal', ['Reflect.', 'Refine. Repeat.'], ['Record your trades. Review your process.', 'Build a clearer picture of your progress.'], 'TRADING JOURNAL', 'journal'],
  ['calendar', 'Economic Calendar', ['Know what', 'comes next.'], ['Keep economic releases and key', 'market events in view.'], 'ECONOMIC CALENDAR', 'calendar'],
  ['research', 'Research', ['Research', 'with perspective.'], ['Explore companies, market themes', 'and the context behind the numbers.'], 'RESEARCH', 'research'],
  ['pro', 'Pro', ['Your next', 'perspective.'], ['Explore FYNX Pro and the tools', 'for a deeper research workflow.'], 'FYNX PRO', 'pro'],
  ['markets', 'Markets', ['A wider view', 'of the markets.'], ['Explore asset classes, market context', 'and the connections between them.'], 'MARKETS', 'orbit'],
  ['tools', 'Trading Tools', ['Know your', 'numbers.'], ['Trading calculators and practical tools', 'for a more considered process.'], 'TRADING TOOLS', 'tools'],
  ['learn', 'Learning', ['Build your', 'understanding.'], ['Explore finance concepts, trading', 'lessons and practical knowledge.'], 'LEARNING', 'learn'],
  ['accounts', 'Accounts', ['Your accounts.', 'A clearer view.'], ['Bring account information into', 'your FYNX research workflow.'], 'ACCOUNTS', 'accounts'],
  ['api', 'Finance API', ['Build with', 'FYNX.'], ['Explore financial calculations,', 'API documentation and developer tools.'], 'FINANCE API', 'api'],
  ['community', 'Community', ['Shared ideas.', 'More perspective.'], ['Explore the conversations and ideas', 'across the FYNX community.'], 'COMMUNITY', 'network'],
  ['company', 'About FYNX', ['Finance.', 'With perspective.'], ['Discover FYNX Finance World', 'and the people behind the platform.'], 'ABOUT FYNX', 'orbit'],
  ['legal', 'Trust & Policies', ['Clarity.', 'Transparency.'], ['Find FYNX policies, disclosures', 'and information about your account.'], 'TRUST & POLICIES', 'legal'],
  ['quant', 'Quant Analyst', ['Explore.', 'Test. Understand.'], ['Quantitative research and analytical', 'tools for a more informed process.'], 'QUANT ANALYST', 'quant'],
  ['macro', 'Macro Intelligence', ['See the', 'bigger picture.'], ['Explore economic context and', 'the forces shaping global markets.'], 'MACRO INTELLIGENCE', 'macro'],
  ['edge', 'Edge Radar', ['Signals.', 'With context.'], ['Explore research signals and the', 'evidence behind market ideas.'], 'EDGE RADAR', 'edge'],
];
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
function icon(kind) {
  const stroke = `fill="none" stroke="${brand.green}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"`;
  const muted = `fill="none" stroke="#476356" stroke-width="2"`;
  let shape = '';
  switch(kind) {
    case 'chart': shape = `<path ${muted} d="M30 60h240M30 110h240M30 160h240M30 210h240"/><path ${stroke} d="M35 205l40-35 37 17 45-69 37 18 55-71"/><path ${stroke} d="M230 65h19v20"/><circle cx="157" cy="118" r="7" fill="${brand.green}"/>`;break;
    case 'network': shape = `<path ${muted} d="m150 145-87-70m87 70 86-70m-86 70-90 73m90-73 90 73m-90-73V40"/><g ${stroke}><circle cx="150" cy="145" r="33"/><circle cx="63" cy="75" r="15"/><circle cx="236" cy="75" r="15"/><circle cx="60" cy="218" r="15"/><circle cx="240" cy="218" r="15"/><circle cx="150" cy="40" r="15"/></g><circle cx="150" cy="145" r="10" fill="${brand.green}"/>`;break;
    case 'news': shape=`<rect ${stroke} x="45" y="36" width="210" height="218" rx="9"/><rect x="67" y="59" width="78" height="62" rx="3" fill="#24372d"/><path ${stroke} d="M166 68h62m-62 22h48M68 150h160M68 174h160M68 199h123M68 223h88"/>`;break;
    case 'journal': shape=`<rect ${stroke} x="55" y="38" width="190" height="214" rx="8"/><path ${muted} d="M92 38v214"/><path ${stroke} d="M117 83h98m-98 31h80m-98 48 11 11 20-23m-31 57 11 11 20-23m18-33h49m-49 45h49"/>`;break;
    case 'calendar': shape=`<rect ${stroke} x="40" y="55" width="220" height="193" rx="12"/><path ${stroke} d="M40 106h220M90 35v40m120-40v40"/><g fill="#476356">${[135,177,219].flatMap(y=>[77,125,173,221].map(x=>`<circle cx="${x}" cy="${y}" r="5"/>`)).join('')}</g><rect x="156" y="159" width="34" height="34" rx="8" fill="${brand.green}"/>`;break;
    case 'research': shape=`<path ${stroke} d="M184 242H55V37h145v69M82 74h92M82 99h58M82 181v32m31-60v60m31-43v43"/><circle ${stroke} cx="205" cy="153" r="48"/><path ${stroke} d="m238 189 31 34"/>`;break;
    case 'pro': shape=`<path ${muted} d="M150 16 277 145 150 274 23 145Z"/><path ${stroke} d="m150 51 94 94-94 95-94-95Z"/><path d="m150 102 42 43-42 43-42-43Z" fill="${brand.green}"/><path ${muted} d="M150 16v35m127 94h-33M150 240v34M23 145h33"/>`;break;
    case 'tools': shape=`<rect ${stroke} x="60" y="27" width="180" height="235" rx="14"/><rect ${muted} x="82" y="48" width="136" height="47" rx="4"/><path ${stroke} d="M88 133h25m-12-12v24m67-12h25M90 182l22 22m0-22-22 22m78-16h25m-25 12h25"/>`;break;
    case 'learn': shape=`<path ${stroke} d="M150 65c-29-24-63-30-110-27v193c47-3 81 3 110 27 29-24 63-30 110-27V38c-47-3-81 3-110 27Zm0 0v193"/><path ${muted} d="M65 79c22 0 43 6 61 16m-61 17c22 0 43 6 61 16m-61 17c22 0 43 6 61 16m48-66c18-10 39-16 61-16m-61 49c18-10 39-16 61-16m-61 49c18-10 39-16 61-16"/>`;break;
    case 'accounts': shape=`<rect ${muted} x="65" y="37" width="190" height="180" rx="10"/><rect x="40" y="65" width="190" height="180" rx="10" fill="#17201b" stroke="${brand.green}" stroke-width="3"/><path ${stroke} d="M67 102h72M67 127h45"/><rect ${stroke} x="159" y="153" width="91" height="52" rx="8"/><circle cx="183" cy="179" r="5" fill="${brand.green}"/>`;break;
    case 'api': shape=`<rect ${muted} x="30" y="40" width="240" height="215" rx="10"/><path ${muted} d="M30 84h240"/><g fill="#476356"><circle cx="53" cy="62" r="4"/><circle cx="68" cy="62" r="4"/><circle cx="83" cy="62" r="4"/></g><path ${stroke} d="m99 130-39 38 39 38m102-76 39 38-39 38m-40-87-23 98"/>`;break;
    case 'legal': shape=`<path ${stroke} d="m150 27 94 39v78c0 56-43 94-94 121-51-27-94-65-94-121V66l94-39Z"/><path ${stroke} d="m110 143 28 28 55-60"/>`;break;
    case 'quant': shape=`<path ${muted} d="M35 242V40m0 202h235M35 191h235M35 140h235M35 89h235"/><path ${stroke} d="M40 215C89 215 85 70 141 70s52 145 120 145"/><path ${stroke} d="M40 153c80-90 118 70 221-50"/>`;break;
    case 'macro': shape=`<circle ${stroke} cx="150" cy="143" r="106"/><ellipse ${muted} cx="150" cy="143" rx="52" ry="106"/><path ${muted} d="M44 143h212M57 91h186M57 195h186M150 37v212"/><path ${stroke} d="m53 221 49-50 38 13 49-72 49-34"/>`;break;
    case 'edge': shape=`<g ${muted}><circle cx="150" cy="143" r="108"/><circle cx="150" cy="143" r="72"/><circle cx="150" cy="143" r="36"/><path d="M42 143h216M150 35v216"/></g><path ${stroke} d="m150 143 73-80"/><circle cx="193" cy="96" r="8" fill="${brand.green}"/><circle cx="91" cy="190" r="6" fill="#799b89"/><circle cx="210" cy="191" r="5" fill="#476356"/>`;break;
    default: shape=`<g ${stroke}><circle cx="150" cy="145" r="50"/><ellipse cx="150" cy="145" rx="126" ry="58" transform="rotate(-35 150 145)"/></g><circle ${muted} cx="150" cy="145" r="104"/><circle cx="230" cy="72" r="11" fill="${brand.green}"/><circle cx="60" cy="219" r="6" fill="#476356"/>`;
  }
  return `<g transform="translate(808 189)">${shape}</g>`;
}
function svg(card) {
  const [id, title, lines, description, label, art] = card;
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
<title>${esc(title)} | FYNX Finance World</title>
<rect width="1200" height="630" fill="${brand.ink}"/>
<rect x="756" y="0" width="444" height="630" fill="${brand.panel}"/>
<path d="M756 0v630M0 550h1200" stroke="${brand.line}"/>
<path d="M786 176h384M786 490h384M786 176v314M1170 176v314" stroke="#1c2420"/>
<path d="M940 176v314M1018 176v314M786 254h384M786 412h384" stroke="#17201b"/>
<clipPath id="fynx-logo-clip"><rect x="61" y="45" width="78" height="78" rx="18"/></clipPath><image x="61" y="45" width="78" height="78" clip-path="url(#fynx-logo-clip)" xlink:href="data:image/png;base64,${logo}"/>
<g font-family="Inter" fill="${brand.text}"><text x="156" y="83" font-size="26" font-weight="600" letter-spacing="-.6">Finance World</text><text x="157" y="106" font-size="12" fill="${brand.muted}" letter-spacing="2.4">FYNX</text>
<text x="64" y="188" font-size="13" font-weight="600" letter-spacing="2.7" fill="${brand.green}">${esc(label)}</text>
${lines.map((l,i)=>`<text x="60" y="${283+i*79}" font-size="68" font-weight="600" letter-spacing="-3.0" fill="${i?brand.green:brand.text}">${esc(l)}</text>`).join('')}
${description.map((l,i)=>`<text x="64" y="${424+i*31}" font-size="22" fill="${brand.muted}" letter-spacing="-.3">${esc(l)}</text>`).join('')}
<text x="64" y="596" font-size="17" fill="${brand.muted}">fynxfinanceworld.com</text>
<text x="1136" y="595" text-anchor="end" font-size="11" letter-spacing="2" fill="${brand.green}">FINANCE. WITH PERSPECTIVE.</text></g>
${icon(art)}
<path d="M784 38h22M795 27v22M1128 511h22M1139 500v22" stroke="#476356" stroke-width="1.5"/>
</svg>`;
}
function build() {
  fs.mkdirSync(out, { recursive: true });
  const manifest = [];
  for (const card of cards) {
    const [id,title,,description] = card;
    const source = svg(card);
    const rendered = new Resvg(source, { font: { fontFiles:[fontPath], loadSystemFonts:false, defaultFontFamily:'Inter' }, fitTo:{ mode:'width', value:1200 } }).render();
    const png = rendered.asPng();
    if(rendered.width !== 1200 || rendered.height !== 630) throw new Error(`Wrong dimensions: ${id}`);
    fs.writeFileSync(path.join(out, `fynx-${id}.svg`), source);
    fs.writeFileSync(path.join(out, `fynx-${id}.png`), png);
    manifest.push({id,title,description:description.join(' '),image:`/assets/social/fynx-${id}.png`,width:1200,height:630,alt:`FYNX Finance World — ${title}. ${description.join(' ')}`});
  }
  fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest,null,2)+'\n');
  console.log(`Generated ${manifest.length} official-brand social cards at 1200 × 630.`);
  return manifest;
}
if(require.main===module) build();
module.exports={build,cards,svg};
