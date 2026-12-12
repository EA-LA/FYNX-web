'use strict';

// Powers of ten are bound to their number before comparison. East Asian and
// South Asian counting units do not line up with English millions and billions.
const scales = {
  en: {3:'thousands?',6:'millions?',9:'billions?'},
  es: {3:'mil',6:'mill[oó]n(?:es)?',9:'mil millones'},
  fr: {3:'mille',6:'millions?',9:'milliards?'},
  de: {3:'Tausend',6:'Million(?:en)?',9:'Milliarde(?:n)?'},
  it: {3:'mil[al]e?|migliaia',6:'milion[ei]',9:'miliard[oi]'},
  pt: {3:'mil',6:'milh(?:ão|ões)',9:'bilh(?:ão|ões)|mil milhões'},
  tr: {3:'bin',6:'milyon',9:'milyar'},
  ru: {3:'тыс(?:яч[аиу]?)?\\.?',6:'млн|миллион[а-я]*',9:'млрд|миллиард[а-я]*'},
  ar: {3:'ألف|آلاف',6:'مليون|ملايين',9:'مليار|مليارات'},
  fa: {3:'هزار',6:'میلیون',9:'میلیارد'},
  hi: {3:'हज़ार|हजार',5:'लाख',6:'मिलियन',7:'करोड़',9:'अरब|बिलियन'},
  'zh-CN': {3:'千',4:'万',6:'百万',8:'亿',9:'十亿'},
  'zh-TW': {3:'千',4:'萬',6:'百萬',8:'億',9:'十億'},
  ja: {3:'千',4:'万',6:'百万',8:'億',9:'十億'},
  ko: {3:'천',4:'만',6:'백만',8:'억',9:'십억'}
};
const patterns = new Map();
function exponentAfter(suffix,locale){
  if (!patterns.has(locale)) {
    const attached=/^(ja|zh-|ko)/.test(locale);
    const boundary=attached?'':'(?![\\p{L}\\p{M}])';
    patterns.set(locale,Object.entries(scales[locale]||{}).reverse().map(([power,words])=>[
      Number(power),new RegExp('^\\s*(?:'+words+')'+boundary,'iu')
    ]));
  }
  return patterns.get(locale).find(([,pattern])=>pattern.test(suffix))?.[0]||0;
}
function scale(value,exponent){
  if (value===null || !exponent) return value;
  const [integer,fraction='']=value.split('.');
  const digits=integer+fraction.padEnd(exponent,'0');
  const split=integer.length+exponent;
  return (digits.slice(0,split)+(digits.length>split?'.'+digits.slice(split):'')).replace(/^0+(?=\d)/,'');
}
module.exports={exponentAfter,scale};
