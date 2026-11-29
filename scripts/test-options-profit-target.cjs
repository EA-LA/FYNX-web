'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const { solve } = require('../assets/js/options-profit-target.js');
const defaultInputs = {type:'call',position:'long',strike:'100',premium:'3',contracts:'1',target:'500'};
const withInputs = inputs => solve({...defaultInputs,...inputs});
const price = (price, atLeast) => ({state:'price',atLeast,price});

test('long call threshold and multiplication by contract count', () => {
  assert.deepEqual(withInputs({}),price('108.00',true));
  assert.deepEqual(withInputs({contracts:'2'}),price('105.50',true));
  assert.deepEqual(withInputs({contracts:'3',target:'1000'}),price('106.34',true));
});

test('long put threshold rounds down, can require exactly zero, and has a maximum', () => {
  assert.deepEqual(withInputs({type:'put',strike:'50',premium:'2.50',contracts:'3',target:'1000'}),price('44.16',false));
  assert.deepEqual(withInputs({type:'put',strike:'10',premium:'5',target:'500'}),price('0.00',false));
  assert.deepEqual(withInputs({type:'put',strike:'10',premium:'5',target:'500.01'}),{state:'unreachable',max:'500.00',cause:'zero'});
  assert.deepEqual(withInputs({type:'put',strike:'2',premium:'3'}),{state:'unreachable',max:'-100.00',cause:'zero'});
});

test('short call target uses stock at or below the threshold, and cannot exceed credit', () => {
  assert.deepEqual(withInputs({position:'short',target:'100'}),price('102.00',false));
  assert.deepEqual(withInputs({position:'short',target:'300'}),price('100.00',false));
  assert.deepEqual(withInputs({position:'short',target:'300.01'}),{state:'unreachable',max:'300.00',cause:'credit'});
  assert.deepEqual(withInputs({position:'short',premium:'0.000055',target:'0.01'}),{state:'unreachable',max:'0.00',cause:'credit'});
});

test('short put target uses stock at or above the threshold, including all-price coverage', () => {
  assert.deepEqual(withInputs({type:'put',position:'short',target:'100'}),price('98.00',true));
  assert.deepEqual(withInputs({type:'put',position:'short',target:'300'}),price('100.00',true));
  assert.deepEqual(withInputs({type:'put',position:'short',strike:'1',premium:'3',target:'100'}),{state:'any'});
});

test('exact cent boundaries stay exact and fractional targets never round the wrong way', () => {
  assert.deepEqual(withInputs({strike:'10.10',premium:'0.20',contracts:'3',target:'3'}),price('10.31',true));
  assert.deepEqual(withInputs({strike:'10.10',premium:'0.20',contracts:'3',target:'3.01'}),price('10.32',true));
  assert.deepEqual(withInputs({type:'put',strike:'10.10',premium:'0.20',contracts:'3',target:'3.01'}),price('9.88',false));
});

test('missing, invalid and oversized inputs never produce a threshold', () => {
  for(const target of ['', '-1', '0', '0.001', 'Infinity', '1000000000001']){
    assert.deepEqual(withInputs({target}),{state:'invalid-target'});
  }
  for(const inputs of [{strike:''},{strike:'1e2'},{premium:'-2'},{premium:'3e0'},{contracts:'0'},{contracts:'1.5'},{contracts:'1e2'},{contracts:'1.0000000000000001'},{contracts:'1000000001'},{type:'unknown'},{position:'unknown'}]){
    assert.deepEqual(withInputs(inputs),{state:'invalid-setup'});
  }
  assert.deepEqual(withInputs({premium:'0',target:'0.01'}),price('100.01',true));
  assert.deepEqual(withInputs({contracts:'2.00'}),price('105.50',true));
});

test('free route wires the local enhancement without changing the scenario link', () => {
  const src = fs.readFileSync(path.join(__dirname,'../tools/options.html'),'utf8');
  assert.match(src,/id="optionProfitTarget"[^>]*aria-describedby="option-target-note"/);
  assert.match(src,/id="optionTargetResult"[^>]*role="status"/);
  assert.match(src,/vendor\/decimal\.js" defer><\/script>\s*<script src="\/assets\/js\/options-profit-target\.js\?v=[^"]+" defer/);
  assert.ok(src.indexOf('/assets/js/options-inputs.js') < src.indexOf('/assets/js/scenario-link.js'));
  assert.doesNotMatch(src.match(/data-scenario-fields="[^"]+"/)[0],/optionProfitTarget/);
});
