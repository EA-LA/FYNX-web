'use strict';

// Guard the keyboard bypass and landmark on FYNX's primary public landing page.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const count = (pattern) => [...html.matchAll(pattern)].length;
const at = (text) => html.indexOf(text);

assert.equal(count(/<main\b/g), 1, 'Homepage must expose one main landmark');
assert.equal(count(/<\/main>/g), 1, 'Main landmark must close exactly once');
assert.equal(count(/class="fynx-skip-link"/g), 1, 'Keep exactly one skip link');
assert.ok(html.includes('<a class="fynx-skip-link" href="#fynx-main">Skip to main content</a>'));
assert.ok(html.includes('<main id="fynx-main" tabindex="-1">'));
assert.ok(at('class="fynx-skip-link"') > at('<body '), 'Skip link belongs in body');
assert.ok(at('class="fynx-skip-link"') < at('<!-- company-products:launch:start -->'), 'Skip link must be first among interactive page content');
assert.ok(at('class="fynx-skip-link"') < at('<header id="header">'), 'Skip link must precede navigation');
assert.ok(at('<main id="fynx-main"') < at('<!-- Hero Section -->'), 'Main must contain the hero');
assert.ok(at('<h1>') > at('<main id="fynx-main"'), 'Main must contain the page heading');
assert.ok(at('</main>') < at('<!-- Footer -->'), 'Footer must remain outside main');
assert.match(html, /\.fynx-skip-link:focus-visible\s*\{/);
assert.match(html, /\.fynx-skip-link:focus,\s*\.fynx-skip-link:focus-visible/);

// Keep the landing footer destinations and responsive keyboard navigation intact.
const footer = html.match(/<footer>[\s\S]*?<\/footer>/);
assert.ok(footer, 'Landing footer must exist');
assert.equal([...footer[0].matchAll(/<a href="/g)].length, 36);
assert.match(footer[0], /data-fynx-legal/, 'Landing footer carries the risk warning and legal links');
assert.equal([...footer[0].matchAll(/class="footer-section"/g)].length, 4);
assert.match(html, /footer \.footer-section a\s*\{[^}]*font-size: \.875rem;[^}]*overflow-wrap: anywhere;/);
assert.match(html, /footer \.footer-section a:focus-visible\s*\{[^}]*outline: 2px solid #fff;[^}]*text-decoration: underline;/);
assert.match(html, /@media \(max-width: 48rem\)\s*\{\s*html body\[data-fynx-layout="landing"\] > footer \.footer-section a\s*\{[^}]*justify-content: flex-start;[^}]*min-height: 44px;/);
assert.match(html, /@media \(max-width: 24rem\)\s*\{\s*html body\[data-fynx-layout="landing"\] > footer \.footer-container\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\);/);

// The guest Home workspace adds navigator/toolbars inside and outside its main.
const home = fs.readFileSync(path.join(__dirname, '..', 'home.html'), 'utf8');
assert.equal([...home.matchAll(/<main\b/g)].length, 1);
assert.match(home, /<body[^>]*>\s*<a class="fynx-skip-link" href="#fynx-home-content">Skip to main content<\/a>/);
assert.match(home, /<main\b[\s\S]*?<div class="content-area newsroom-content" id="fynx-home-content" tabindex="-1" role="region" aria-labelledby="fynx-home-briefing">\s*<h1[^>]*id="fynx-home-briefing">FYNX market briefing<\/h1>/);
assert.ok(home.indexOf('<div class="top-bar">') < home.indexOf('id="fynx-home-content"'), 'Bypass the Home toolbar, too');
assert.match(home, /\.fynx-skip-link:focus\s*\{\s*transform: none/);

// Trading-session shortcuts expose existing free planning tools without replacing Hours.
const sessions = home.match(/<section class="nr-sessions">[\s\S]*?<\/section>/);
assert.ok(sessions, 'Home trading sessions must exist');
assert.deepEqual([...sessions[0].matchAll(/href="([^"]+)"/g)].map(m => m[1]),
  ['/tools/market-hours', '/tools/market-hours#fx-overlap', '/tools/market-holidays']);
assert.match(sessions[0], /Indicative weekday FX sessions\. Local holidays may vary\./);
assert.match(sessions[0], />Plan a session overlap<\/a>/);
assert.match(sessions[0], />Check market holidays<\/a>/);
const hours = fs.readFileSync(path.join(__dirname, '..', 'tools', 'market-hours.html'), 'utf8');
const holidays = fs.readFileSync(path.join(__dirname, '..', 'tools', 'market-holidays.html'), 'utf8');
assert.match(hours, /<section\b[^>]*\bid="fx-overlap"/);
assert.match(holidays, /<h2 id="holiday-date-title">Check a specific date<\/h2>/);
assert.match(home, /\.nr-session-planning\s*\{[^}]*flex-wrap: wrap/);
assert.match(home, /\.nr-session-planning a\s*\{[^}]*min-height: 44px[^}]*overflow-wrap: anywhere/);
assert.match(home, /\.nr-session-planning a:focus-visible\s*\{[^}]*outline: 2px solid currentColor/);

// The free learning cards must retain their destinations and adapt to the
// actual width of the Home dashboard (including when navigation takes space).
const learning = home.match(/<section class="nr-learning">[\s\S]*?<\/section>/);
assert.ok(learning, 'Home learning section must exist');
assert.deepEqual([...learning[0].matchAll(/href="(\/learn\/[^"]+-howto)"/g)].map(m => m[1]),
  ['forex', 'stocks', 'crypto', 'funds', 'futures', 'indices'].map(topic => '/learn/' + topic + '-howto'));
assert.match(home, /#fynx-home-content \.nr-learning\s*\{\s*container:\s*home-learning\s*\/\s*inline-size/);
for (const [width, columns] of [[18, 2], [28, 3], [56, 6]]) {
  assert.ok(home.includes('@container home-learning (min-width: ' + width + 'rem) {\n        #fynx-home-content .nr-learning-grid { grid-template-columns: repeat(' + columns + ', minmax(0, 1fr)); }'));
}
assert.match(home, /#fynx-home-content \.nr-learning-grid > a:focus-visible\s*\{\s*outline: 2px solid currentColor; outline-offset: -3px;/);
assert.match(home, /#fynx-home-content \.nr-learning-grid > a\s*\{[^}]*overflow-wrap: anywhere;/);

// Exercise the real build step: generated navigation must not overtake the bypass.
const os = require('node:os');
const { inject } = require('./build-company-products.cjs');
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'fynx-landmark-'));
try {
  const connection = fs.readFileSync(path.join(__dirname, '..', 'accessibility.html'), 'utf8');
  assert.match(connection, /<body[^>]*>\s*<a class="fynx-skip-link discovery-skip" href="#main">Skip to content<\/a>/);
  assert.match(connection, /<main id="main" tabindex="-1">/);
  const sources = { 'index.html': html, 'home.html': home, 'accessibility.html': connection };
  for (const [file, source] of Object.entries(sources)) fs.writeFileSync(path.join(fixture, file), source);
  for (let pass = 0; pass < 2; pass++) {
    inject(fixture);
    for (const file of Object.keys(sources)) {
      const built = fs.readFileSync(path.join(fixture, file), 'utf8');
      const skips = [...built.matchAll(/class="fynx-skip-link(?: discovery-skip)?"/g)];
      assert.equal(skips.length, 1, file + ': build must not duplicate the bypass');
      assert.ok(skips[0].index < built.indexOf('<!-- company-products:launch:start -->'), file + ': build must preserve the skip link before generated navigation');
      if (file === 'accessibility.html') {
        assert.match(built, /<main id="main" tabindex="-1">/);
      }
    }
  }
} finally {
  fs.rmSync(fixture, { recursive: true, force: true });
}

console.log('Homepage accessibility: skip link, main landmark, and keyboard focus checks passed.');

// The public FAQ must expose its controlled panels and keep open answers in
// normal layout flow, including when font sizes change after initialization.
{
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(html, { runScripts: 'outside-only' });
  try {
    const { window } = dom;
    const faq = window.document.querySelector('.fynx-faq');
    const buttons = [...faq.querySelectorAll('.fynx-faq__q')];
    assert.equal(buttons.length, 6);
    const panels = buttons.map(button => {
      const id = button.getAttribute('aria-controls');
      assert.ok(id, 'FAQ button must identify its answer');
      const panel = window.document.getElementById(id);
      assert.ok(panel && panel.classList.contains('fynx-faq__a'));
      assert.equal(panel.parentElement, button.parentElement);
      return panel;
    });
    assert.equal(new Set(panels).size, buttons.length);
    const script = [...window.document.scripts].find(s =>
      s.textContent.includes("const root = document.querySelector('.fynx-faq');"));
    assert.ok(script, 'FAQ behavior must exist');
    window.eval(script.textContent);
    assert.ok(panels.every(panel => panel.hidden));
    buttons[0].click();
    assert.equal(buttons[0].getAttribute('aria-expanded'), 'true');
    assert.equal(panels[0].hidden, false);
    assert.equal(panels[0].style.maxHeight, '', 'Open answer must reflow without a fixed height');
    buttons[1].click();
    assert.equal(buttons[0].getAttribute('aria-expanded'), 'false');
    assert.equal(panels[0].hidden, true);
    assert.equal(panels[1].hidden, false);
    buttons[1].click();
    assert.ok(panels.every(panel => panel.hidden));
    assert.ok(buttons.every(button => button.getAttribute('aria-expanded') === 'false'));
    assert.match(html, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.fynx-faq__icon\{\s*transition: none;/);
  } finally {
    dom.window.close();
  }
}
