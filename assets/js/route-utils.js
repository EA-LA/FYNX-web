/* Same-origin return destinations keep sign-in attached to the user's task. */
export function safeReturnTo(value, origin = window.location.origin) {
 const fallback='/home';
 if(!value)return fallback;
 try{const url=new URL(value,origin);if(url.origin!==origin||!url.pathname.startsWith('/')||url.pathname.startsWith('//')||!['http:','https:'].includes(url.protocol)||/^\/(?:auth(?:\/|$)|(?:app-return|open-app|waitlist)(?:\.html)?\/?$)/i.test(url.pathname))return fallback;return url.pathname+url.search+url.hash;}catch{return fallback;}
}
