'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { pathToFileURL } = require('node:url');
const { routeManifest } = require('./url-routing.cjs');
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.xml':'application/xml','.txt':'text/plain','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.pdf':'application/pdf','.mp4':'video/mp4'};
function createServer({ root = path.resolve(__dirname, '../dist') } = {}) {
  root = path.resolve(root);
  const routes = routeManifest(root);
  const sources = Object.fromEntries(Object.entries(routes).map(([source, clean]) => [clean, source]));
  const redirects = import(pathToFileURL(path.resolve(__dirname, '../cloudflare/redirects.mjs')).href);
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://' + req.headers.host);
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405, {Allow:'GET, HEAD'});return res.end();}
    const redirect = (await redirects).permanentRedirect(new Request(url, {method:req.method}), routes);
    if (redirect) {res.writeHead(redirect.status, Object.fromEntries(redirect.headers));return res.end();}
    let pathname;
    try {pathname=decodeURIComponent(url.pathname);} catch {res.writeHead(400);return res.end('Bad request');}
    if (pathname.split('/').some(part => part === '..' || (part.startsWith('.') && part !== '.well-known'))) {res.writeHead(404);return res.end('Not found');}
    const source = sources[pathname] || pathname;
    const filename = path.resolve(root, '.' + source);
    if (!filename.startsWith(root + path.sep)) {res.writeHead(404);return res.end('Not found');}
    try {
      const stat = fs.statSync(filename);
      if (!stat.isFile()) throw Error('Not a file');
      res.writeHead(200, {'Content-Type':MIME[path.extname(filename)] || 'application/octet-stream', 'Content-Length':stat.size});
      if (req.method === 'HEAD') return res.end();
      fs.createReadStream(filename).pipe(res);
    } catch {
      const missingPage=path.join(root,'404.html');
      if(fs.existsSync(missingPage)) {res.writeHead(404, {'Content-Type':'text/html; charset=utf-8'});if(req.method==='HEAD')return res.end();fs.createReadStream(missingPage).pipe(res);}
      else {res.writeHead(404, {'Content-Type':'text/plain'});res.end('Not found');}
    }
  });
}
if (require.main === module) {
  const server=createServer({root:process.argv[2] || path.resolve(__dirname, '../dist')});
  server.listen(Number(process.env.PORT || 8787),'127.0.0.1',()=>console.log(`FYNX clean URL preview: http://127.0.0.1:${server.address().port}`));
}
module.exports={createServer};
