// Publish browser assets only. The Firebase backend is deployed separately.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
const directories = ['.well-known', 'api', 'assets', 'edge-radar', 'profile', 'auth', 'home', 'learn', 'markets', 'news', 'resources', 'tools', 'intelligence'];
for (const dir of directories) if (fs.existsSync(path.join(root, dir))) fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true });
for (const file of fs.readdirSync(root, { withFileTypes: true })) {
  if (file.isFile() && (/\.(html|css|js|png|ico|svg|xml)$/.test(file.name) || ['robots.txt', 'ads.txt', 'CNAME', '.nojekyll'].includes(file.name))) {
    fs.copyFileSync(path.join(root, file.name), path.join(out, file.name));
  }
}
// Pages must publish these files verbatim, including the universal-link file.
fs.writeFileSync(path.join(out, '.nojekyll'), '');
for (const file of ['index.html', 'api/index.html', 'api/api.js', 'api/api.css', 'api/workspace.js', 'api/examples/quickstart.mjs', 'api/openapi.json', 'api/sdk/fynx.mjs', 'api/sdk/fynx.py']) {
  if (!fs.existsSync(path.join(out, file))) throw new Error(`Missing published asset: ${file}`);
}
for (const privatePath of ['backend', 'docs', 'ops', 'scripts', 'node_modules', '.git']) {
  if (fs.existsSync(path.join(out, privatePath))) throw new Error(`Non-public directory in output: ${privatePath}`);
}
console.log('Packaged static website in dist; Firebase server source is excluded.');
