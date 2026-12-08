// Sharing clients require actual raster images at the advertised dimensions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { Resvg } = require('@resvg/resvg-js');
const root = path.resolve(__dirname, '..');
const manifest = require('../assets/social/manifest.json');
const logo = fs.readFileSync(path.join(root, 'apple-touch-icon.png')).toString('base64');
const fontPath = path.join(__dirname, 'social-assets/Inter.ttf');

test('every major sharing card has a unique image and accessible description', () => {
  for (const id of ['home','terminal','intelligence','news','journal','calendar','research','pro','markets','tools','learn','accounts','api','quant','macro','edge']) {
    assert.ok(manifest.some(card=>card.id===id), `Missing ${id} card`);
  }
  for(const field of ['id','image','alt']) assert.equal(new Set(manifest.map(card=>card[field])).size,manifest.length,`Duplicate ${field}`);
});

for(const card of manifest) test(`${card.id}: publishable, branded 1200 × 630 PNG matches its source`, () => {
  assert.match(card.image, /^\/assets\/social\/fynx-[a-z]+\.png$/);
  assert.match(card.alt, /^FYNX Finance World — /);
  const png = fs.readFileSync(path.join(root, card.image));
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a','Must be an actual PNG');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.equal(card.width,1200); assert.equal(card.height,630);
  assert.ok(png.length < 200_000, 'Sharing image must stay below 200 KB');
  const svg = fs.readFileSync(path.join(root,card.image.replace(/\.png$/,'.svg')),'utf8');
  assert.ok(svg.includes(`data:image/png;base64,${logo}`),'Use the unmodified official logo');
  const regenerated = new Resvg(svg, {font:{fontFiles:[fontPath],loadSystemFonts:false,defaultFontFamily:'Inter'},fitTo:{mode:'width',value:1200}}).render().asPng();
  assert.deepEqual(png,regenerated,'Committed PNG must match the reviewable SVG source');
});
