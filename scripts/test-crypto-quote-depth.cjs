'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {compare} = require('../assets/js/crypto-quote-depth.js');
const base = ['10.00','10.15','40','30','20','2.00'];
const withInput = (i, value) => base.map((v, k) => i === k ? value : v);
test('subtracts total fees from the exact synthetic quote difference', () => {
  assert.deepEqual(compare(base), {capacity:30,buyShort:0,sellShort:0,net:100});
  assert.equal(compare(withInput(5,'4')).net,-100);
  assert.equal(compare(withInput(5,'3.00')).net,0);
  assert.equal(compare(['9.99','10.00','2','2','2','0.02']).net, 0);
});
test('sizes must fit both displayed quotes before a net is modeled', () => {
  assert.equal(compare(withInput(4,'30')).net,250);
  assert.deepEqual(compare(withInput(3,'10')), {capacity:10,buyShort:0,sellShort:10,net:null});
  assert.deepEqual(compare(withInput(2,'0')), {capacity:0,buyShort:20,sellShort:0,net:null});
  assert.deepEqual(compare(withInput(4,'50')), {capacity:30,buyShort:10,sellShort:20,net:null});
});
test('rejects empty, ambiguous and unsupported formats instead of guessing', () => {
  for (const value of ['', '0', '-3', '1,20', '0.001', '1e2', 'Infinity', '1000000']) assert.equal(compare(withInput(0,value)).id,'qdAsk');
  for (const value of ['', '0', '1.5', '+1', '-1']) assert.equal(compare(withInput(4,value)).id,'qdSize');
  assert.equal(compare(withInput(5,'')).id,'qdFees');
  assert.equal(compare(withInput(5,'0')).net,300);
  assert.equal(compare(withInput(1,'9.95')).net,-300);
});
test('generator and checked-in lesson agree, including the script and fallback', () => {
  const fs = require('node:fs'), path = require('node:path');
  const route = '/learn/lessons/crypto/crypto-market-structure-in-24-7-markets.html';
  const tool = require('../content/lesson-tools.cjs')[route];
  const html = fs.readFileSync(path.join(__dirname, '..', route.slice(1)), 'utf8');
  assert.ok(html.includes(tool.head));
  assert.ok(html.includes(tool.html));
  assert.ok(html.includes('<a href="#' + tool.toc[0] + '">' + tool.toc[1] + '</a>'));
  assert.equal((html.match(/id="qdForm"/g) || []).length, 1);
  assert.match(tool.html, /<noscript>.*20 ×/);
});
