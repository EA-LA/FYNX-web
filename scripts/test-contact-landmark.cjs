'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {inject} = require('./build-company-products.cjs');

const html = fs.readFileSync(path.resolve(__dirname, '../contact.html'), 'utf8');
const occurrences = regex => [...html.matchAll(regex)].length;
const skip = '<a class="fynx-skip-link contact-skip" href="#contact-main">Skip to main content</a>';
assert.equal(occurrences(/<main\b/g), 1, 'Contact page should have one main landmark');
assert.equal(occurrences(/<\/main>/g), 1, 'Main landmark should close exactly once');
assert.equal(occurrences(/class="fynx-skip-link contact-skip"/g), 1, 'Keep one keyboard bypass');
assert.ok(html.includes(skip), 'Skip link should target the contact page main landmark');
assert.ok(html.includes('<main class="contact-page" id="contact-main" tabindex="-1">'), 'Main must be keyboard focusable after bypass');
assert.ok(html.indexOf(skip) > html.indexOf('<body '), 'Skip link belongs in body');
assert.ok(html.indexOf(skip) < html.indexOf('<!-- company-products:launch:start -->'), 'Skip link must precede generated Products navigation');
assert.ok(html.indexOf(skip) < html.indexOf('<header>'), 'Skip link must precede header links');
assert.match(html, /\.contact-skip:focus-visible,\s*\.contact-skip:focus\s*\{/);
assert.match(html, /\.contact-skip\{[^}]*transform:translateY\(/, 'Skip link stays out of view until focused');
assert.match(html, /\.contact-skip:focus-visible,\s*\.contact-skip:focus\{[^}]*transform:none;/, 'Keyboard focus reveals the skip link');
assert.match(html, /mailto:fynxteam5@gmail\.com/, 'Existing support contact is preserved');

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-contact-landmark-'));
try {
  fs.writeFileSync(path.join(temp, 'contact.html'), html);
  for (let pass = 0; pass < 2; pass++) {
    inject(temp);
    const built = fs.readFileSync(path.join(temp, 'contact.html'), 'utf8');
    assert.ok(built.indexOf(skip) < built.indexOf('<!-- company-products:launch:start -->'), 'Generated product navigation must not overtake the bypass');
    assert.equal([...built.matchAll(/class="fynx-skip-link contact-skip"/g)].length, 1, 'Build must not duplicate skip link');
  }
} finally {
  fs.rmSync(temp, {recursive:true,force:true});
}
console.log('Contact accessibility: keyboard skip, main landmark, support links and repeated build verified');

const legalSkip = '<a class="fynx-skip-link legal-skip" href="#legal-main">Skip to main content</a>';
const legalMain = '<main class="legal-page" id="legal-main" tabindex="-1">';
function checkLegalLandmark(page, source) {
  assert.equal([...source.matchAll(/<main\b/g)].length, 1, page + ': one main landmark');
  assert.equal([...source.matchAll(/<\/main>/g)].length, 1, page + ': one closing main');
  assert.equal([...source.matchAll(/class="fynx-skip-link legal-skip"/g)].length, 1, page + ': one keyboard bypass');
  assert.ok(source.includes(legalSkip), page + ': skip link targets main');
  assert.ok(source.includes(legalMain), page + ': main accepts native fragment focus');
  assert.equal([...source.matchAll(/\bid="legal-main"/g)].length, 1, page + ': unique target ID');
  assert.ok(source.indexOf(legalSkip) > source.indexOf('<body '), page + ': skip is in body');
  assert.ok(source.indexOf(legalSkip) < source.indexOf('<!-- company-products:launch:start -->'), page + ': bypass precedes Products');
  assert.ok(source.indexOf(legalSkip) < source.indexOf('<header>'), page + ': bypass precedes header');
  assert.match(source, /\.legal-skip\{[^}]*transform:translateY\(/, page + ': hidden before focus');
  assert.match(source, /\.legal-skip:focus-visible,\.legal-skip:focus\{[^}]*transform:none;/, page + ': revealed on focus');
}

const legalTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-legal-landmarks-'));
const legalPages = ['privacy.html', 'terms.html', 'cookie-policy.html', 'risk-disclosure.html', 'affiliate-disclosure.html'];
try {
  for (const page of legalPages) {
    const source = fs.readFileSync(path.resolve(__dirname, '..', page), 'utf8');
    checkLegalLandmark(page, source);
    fs.writeFileSync(path.join(legalTemp, page), source);
  }
  for (let pass = 0; pass < 2; pass++) {
    inject(legalTemp);
    for (const page of legalPages) {
      checkLegalLandmark(page, fs.readFileSync(path.join(legalTemp, page), 'utf8'));
    }
  }
} finally {
  fs.rmSync(legalTemp, {recursive:true,force:true});
}
console.log('Public legal accessibility: Privacy, Terms, Cookie Policy, Risk and Affiliate Disclosure bypasses and repeated build verified');

const memorySkip = '<a class="fynx-skip-link newsroom-skip" href="#market-memory-main">Skip to Market Memory</a>';
function checkMemoryLandmark(source) {
  assert.equal([...source.matchAll(/<main\b/g)].length, 1, 'Market Memory: one main landmark');
  assert.equal([...source.matchAll(/\bid="market-memory-main"/g)].length, 1, 'Market Memory: unique target');
  assert.equal([...source.matchAll(/class="fynx-skip-link newsroom-skip"/g)].length, 1, 'Market Memory: one skip link');
  assert.ok(source.includes(memorySkip), 'Market Memory: skip link targets main');
  assert.ok(source.includes('<main id="market-memory-main" class="newsroom-main" tabindex="-1">'), 'Market Memory: main accepts native fragment focus');
  assert.match(source, /<body\b[^>]*>\s*<a class="fynx-skip-link newsroom-skip"/, 'Market Memory: bypass is first body element');
  assert.ok(source.includes(memorySkip) && source.indexOf(memorySkip) < source.indexOf('<!-- company-products:launch:start -->'), 'Market Memory: bypass precedes Products navigation');
  assert.ok(source.includes(memorySkip) && source.indexOf(memorySkip) < source.indexOf('<header '), 'Market Memory: bypass precedes header');
}
const memoryTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-market-memory-landmark-'));
try {
  const source = fs.readFileSync(path.resolve(__dirname, '../market-memory.html'), 'utf8');
  checkMemoryLandmark(source);
  fs.writeFileSync(path.join(memoryTemp, 'market-memory.html'), source);
  for (let pass = 0; pass < 2; pass++) {
    inject(memoryTemp);
    checkMemoryLandmark(fs.readFileSync(path.join(memoryTemp, 'market-memory.html'), 'utf8'));
  }
} finally {
  fs.rmSync(memoryTemp, {recursive:true,force:true});
}
console.log('Market Memory: keyboard bypass, unique focus target and repeated build verified');
