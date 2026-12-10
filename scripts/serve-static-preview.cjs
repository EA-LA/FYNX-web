'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { gzipSync } = require('node:zlib');
const { pathToFileURL } = require('node:url');
const { routeManifest } = require('./url-routing.cjs');
const MIME = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.xml':'application/xml','.txt':'text/plain','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.woff':'font/woff','.woff2':'font/woff2','.pdf':'application/pdf','.mp4':'video/mp4'};
function createServer({ root = path.resolve(__dirname, '../dist'), compress = false } = {}) {
  root = path.resolve(root);
  const routes = routeManifest(root);
  const sources = Object.fromEntries(Object.entries(routes).map(([source, clean]) => [clean, source]));
  const redirects = import(pathToFileURL(path.resolve(__dirname, '../cloudflare/redirects.mjs')).href);
  const compressed = new Map();
  function sendFile(req, res, filename, stat, status = 200) {
    const type = MIME[path.extname(filename)] || 'application/octet-stream';
    const text = /^(?:text\/|application\/(?:json|manifest\+json|xml)$|image\/svg\+xml$)/.test(type);
    const gzip = String(req.headers['accept-encoding'] || '').split(',').some(value => {
      const [name, ...parameters] = value.trim().split(';');
      const quality = parameters.map(p => p.trim().match(/^q\s*=\s*([\d.]+)$/i)).find(Boolean);
      return name.toLowerCase() === 'gzip' && (!quality || Number(quality[1]) > 0);
    });
    const headers = {'Content-Type':type, 'Content-Length':stat.size};
    if (compress && text) headers.Vary = 'Accept-Encoding';
    if (compress && text && gzip) {
      let cached = compressed.get(filename);
      const stamp = stat.mtimeMs + ':' + stat.size;
      if (cached?.stamp !== stamp) {
        cached = {stamp, body:gzipSync(fs.readFileSync(filename))};
        if (compressed.size >= 256) compressed.delete(compressed.keys().next().value);
        compressed.set(filename, cached);
      }
      headers['Content-Encoding'] = 'gzip';
      headers['Content-Length'] = cached.body.length;
      res.writeHead(status, headers);
      return res.end(req.method === 'HEAD' ? undefined : cached.body);
    }
    res.writeHead(status, headers);
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(filename).pipe(res);
  }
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
      sendFile(req, res, filename, stat);
    } catch {
      const missingPage=path.join(root,'404.html');
      if(fs.existsSync(missingPage)) sendFile(req, res, missingPage, fs.statSync(missingPage), 404);
      else {res.writeHead(404, {'Content-Type':'text/plain'});res.end('Not found');}
    }
  });
}
if (require.main === module) {
  const server=createServer({root:process.argv[2] || path.resolve(__dirname, '../dist'), compress:process.env.PREVIEW_COMPRESSION === '1'});
  server.listen(Number(process.env.PORT || 8787),'127.0.0.1',()=>console.log(`FYNX clean URL preview: http://127.0.0.1:${server.address().port}`));
}
module.exports={createServer};
