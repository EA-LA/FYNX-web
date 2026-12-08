const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../assets/js/company.js'), 'utf8');

function harness() {
  const sections = ['the-start', 'the-approach', 'the-work'].map((id, i) => ({
    id, top: i * 100, getBoundingClientRect() { return { top: this.top }; }
  }));
  const links = sections.map((section, i) => ({
    hash: '#' + section.id, current: i === 0 ? 'location' : null,
    setAttribute(name, value) { if (name === 'aria-current') this.current = value; },
    removeAttribute(name) { if (name === 'aria-current') this.current = null; }
  }));
  let notify;
  class IntersectionObserver {
    constructor(callback) { notify = callback; }
    observe() {}
  }
  const document = {
    querySelector(selector) { return sections.find(section => '#' + section.id === selector) || null; },
    querySelectorAll() { return links; }
  };
  vm.runInNewContext(source, { document, window: { IntersectionObserver }, IntersectionObserver });
  return {
    sections,
    emit(...changes) { notify(changes.map(([i, isIntersecting]) => ({ target: sections[i], isIntersecting, boundingClientRect: sections[i].getBoundingClientRect() }))); },
    current() { return links.filter(link => link.current === 'location').map(link => link.hash); }
  };
}

test('a newly intersecting lower section does not displace the upper visible section', () => {
  const page = harness();
  page.emit([0, true]);
  page.emit([1, true]);
  assert.deepEqual(page.current(), ['#the-start']);
});

test('when the upper section exits, select the section still intersecting', () => {
  const page = harness();
  page.emit([0, true], [1, true]);
  page.emit([0, false]);
  assert.deepEqual(page.current(), ['#the-approach']);
});

test('scrolling back uses current positions and leaves exactly one current link', () => {
  const page = harness();
  page.emit([2, true]);
  page.sections[1].top = -10;
  page.sections[2].top = 120;
  page.emit([1, true]);
  assert.deepEqual(page.current(), ['#the-approach']);
  page.emit([1, false]);
  assert.deepEqual(page.current(), ['#the-work']);
  page.emit([2, false]);
  assert.deepEqual(page.current(), ['#the-work']);
});
