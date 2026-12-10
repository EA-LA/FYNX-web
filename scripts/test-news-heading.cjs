'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM}=require('jsdom');
const {fragmentForRoute,withNewsHeading}=require('./news-heading.cjs');
const root=path.resolve(__dirname,'..'),fragment=fs.readFileSync(path.join(root,'content/news-intelligence.fragment'),'utf8');

test('the standalone news hero is an H1 while the shared main-page fragment keeps its H2',()=>{
  assert.equal(fragmentForRoute(fragment,'news.html'),fragment);
  const standalone=fragmentForRoute(fragment,'news/news.html'),a=new JSDOM(fragment),b=new JSDOM(standalone);
  assert.equal(b.window.document.querySelectorAll('h1').length,1);
  assert.equal(b.window.document.querySelector('.fn-heading h1').innerHTML,a.window.document.querySelector('.fn-heading h2').innerHTML);
  // Reverting just the heading tags must recover every original control, link,
  // data attribute and provider mount without a rewritten application body.
  assert.equal(standalone.replace('<h1>','<h2>').replace('</h1>','</h2>'),fragment);
  assert.equal(fragmentForRoute(standalone,'news/news.html'),standalone);
  a.window.close();b.window.close();
});

test('the final presentation helper changes only the marked standalone heading',()=>{
  const outside='<header class="fn-heading"><h2>Outside the application</h2></header><script>const heading="<h2>Runtime template</h2>";</script>';
  const page=outside+'<!-- news-intelligence:start -->'+fragment+'<!-- news-intelligence:end -->'+outside;
  const expected=outside+'<!-- news-intelligence:start -->'+fragmentForRoute(fragment,'news/news.html')+'<!-- news-intelligence:end -->'+outside;
  assert.equal(withNewsHeading(page,'news/news.html'),expected);
  assert.equal(withNewsHeading(expected,'news/news.html'),expected);
  assert.equal(withNewsHeading(page,'news.html'),page);
  assert.equal(withNewsHeading(outside,'news/news.html'),outside);
});

test('promoted standalone and existing main-page heroes share the same scoped appearance',()=>{
  const css=fs.readFileSync(path.join(root,'assets/css/news-intelligence.css'),'utf8');
  assert.match(css,/\.fn-app \.fn-heading h1,\.fn-app \.fn-heading h2\{/);
});
