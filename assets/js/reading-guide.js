/* A guide to the story on screen: estimated time, article position and section jumps. */
(function () {
  'use strict';
  if (window.FynxReadingGuide) return;
  const doc = document;
  const SKIP = '[hidden], [aria-hidden="true"], [data-rt-skip], .rt-bar, .rt-listen, .rg-guide, nav, button, select, figure, script, style, .fx-tag, .reader-rail, .reader-original, .reader-related, .reader-method-details';
  const words = text => {
    try {
      const segmenter = new Intl.Segmenter(doc.documentElement.lang || undefined, {granularity:'word'});
      return Array.from(segmenter.segment(text)).filter(part => part.isWordLike).length;
    } catch { return (text.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) || []).length; }
  };
  const guideText = {
    en: {guide:'Article reading guide', estimate:'Approximate reading time for the article sections currently shown.', position:'Article position', jump:'Jump to an article section', section:'Article section', go:'Go', goLabel:'Go to selected section', back:'Back to start', backLabel:'Back to article start', progress:n => Number(n) === 100 ? 'End of the article' : n + '% through the article', time:n => 'About ' + n + ' min read'},
    es: {guide:'Guía de lectura', estimate:'Tiempo de lectura aproximado de las secciones visibles.', position:'Progreso de lectura', jump:'Ir a una sección del artículo', section:'Sección del artículo', go:'Ir', goLabel:'Ir a la sección seleccionada', back:'Volver al inicio', backLabel:'Volver al inicio del artículo', progress:n => Number(n) === 100 ? 'Fin del artículo' : n + '% del artículo leído', time:n => 'Aprox. ' + n + ' min de lectura'},
  };
  function shown(el) {
    if (!el || el.closest('[hidden], [aria-hidden="true"]')) return false;
    for (let parent = el; parent; parent = parent.parentElement) {
      if (parent.tagName === 'DETAILS' && !parent.open && !parent.querySelector('summary')?.contains(el)) return false;
      const style = window.getComputedStyle(parent);
      if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return false;
    }
    return true;
  }
  function visibleText(section) {
    const walker = doc.createTreeWalker(section, NodeFilter.SHOW_TEXT);
    const chunks = [];
    let node;
    while ((node = walker.nextNode())) {
      if (node.textContent.trim() && !node.parentElement.closest(SKIP) && shown(node.parentElement)) chunks.push(node.textContent.trim());
    }
    return chunks.join(' ');
  }
  function element(tag, className, text) {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function mount(article) {
    if (article.querySelector('.rg-guide')) return;
    const reader = article.matches('[data-reader-content]');
    const main = reader ? article.closest('[data-news-reader]') : article;
    const guide = element('section', 'rg-guide');
    guide.dataset.rtSkip = '';
    guide.setAttribute('aria-label', 'Article reading guide');
    guide.hidden = true;
    const summary = element('div', 'rg-summary');
    const time = element('span', 'rg-time');
    time.title = 'Approximate reading time for the article sections currently shown.';
    const position = element('span', 'rg-position', 'Article position · 0%');
    summary.append(time, position);
    const track = element('div', 'rg-track');
    track.setAttribute('role', 'progressbar');
    track.setAttribute('aria-label', 'Article position');
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const fill = element('span', 'rg-fill');
    track.append(fill);
    const controls = element('div', 'rg-controls');
    const form = element('form', 'rg-jump');
    form.setAttribute('aria-label', 'Jump to an article section');
    const label = element('label', 'rg-sr', 'Article section');
    const select = element('select', 'rg-select');
    select.id = 'fynx-reading-section';
    label.htmlFor = select.id;
    const go = element('button', 'rg-button', 'Go');
    go.type = 'submit';
    go.setAttribute('aria-label', 'Go to selected section');
    form.append(label, select, go);
    const start = element('button', 'rg-button rg-start', 'Back to start');
    start.type = 'button';
    start.setAttribute('aria-label', 'Back to article start');
    controls.append(form, start);
    guide.append(summary, track, controls);
    let sections = [], readable = [], signature = '', totalWords = -1, raf = null, refreshRaf = null;
    let lastPercent = -1, activeId = '', stopped = false, strings;
    function updateLanguage() {
      const language = doc.documentElement.lang.toLowerCase().split('-')[0];
      const next = Object.hasOwn(guideText, language) ? guideText[language] : guideText.en;
      if (strings === next) return;
      strings = next;
      guide.setAttribute('aria-label', next.guide);
      time.title = next.estimate;
      track.setAttribute('aria-label', next.position);
      position.textContent = next.position + ' · ' + (track.getAttribute('aria-valuenow') || '0') + '%';
      track.setAttribute('aria-valuetext', next.progress(track.getAttribute('aria-valuenow') || '0'));
      form.setAttribute('aria-label', next.jump);
      label.textContent = next.section;
      go.textContent = next.go;
      go.setAttribute('aria-label', next.goLabel);
      start.textContent = next.back;
      start.setAttribute('aria-label', next.backLabel);
      totalWords = lastPercent = -1;
    }

    function place() {
      const anchor = article.querySelector(':scope > .rt-bar') || article.querySelector(':scope > header') || article.querySelector('h1');
      if (anchor) { if (anchor.nextElementSibling !== guide) anchor.after(guide); }
      else if (!guide.isConnected) article.prepend(guide);
    }
    function offset() {
      const sticky = reader && doc.body.classList.contains('reader-focus-view') ? main.querySelector('.reader-reading-controls') : null;
      const value = sticky && shown(sticky) ? Math.ceil(sticky.getBoundingClientRect().height) + 8 : 0;
      const css = value + 'px';
      if (guide.style.getPropertyValue('--rg-sticky-top') !== css) guide.style.setProperty('--rg-sticky-top', css);
      return value;
    }
    function moveTo(target) {
      if (!target || !shown(target)) return;
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({preventScroll:true});
      // Both page shells scroll the document. Reserve the measured toolbars,
      // including wrapped controls and enlarged text, instead of a fixed margin.
      const clearance = offset() + (window.getComputedStyle(guide).position === 'sticky' ? guide.getBoundingClientRect().height : 0) + 16;
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - clearance);
      window.scrollTo({top, behavior:'instant'});
      schedulePosition();
    }
    form.addEventListener('submit', event => {
      event.preventDefault();
      moveTo(sections.find(item => item.id === select.value)?.heading);
    });
    start.addEventListener('click', () => moveTo(article.querySelector('h1')));

    function updatePosition() {
      raf = null;
      if (stopped || guide.hidden || !readable.length) return;
      const top = offset() + (window.getComputedStyle(guide).position === 'sticky' ? guide.getBoundingClientRect().height : 0) + 16;
      const first = readable[0].getBoundingClientRect();
      const last = readable[readable.length - 1].getBoundingClientRect();
      const span = last.bottom - first.top - Math.max(1, window.innerHeight - top);
      const percent = Math.round(Math.max(0, Math.min(100, span > 0 ? (top - first.top) / span * 100 : last.bottom <= window.innerHeight ? 100 : 0)));
      if (lastPercent !== percent) {
        lastPercent = percent;
        position.textContent = strings.position + ' · ' + percent + '%';
        track.setAttribute('aria-valuenow', String(percent));
        track.setAttribute('aria-valuetext', strings.progress(percent));
        fill.style.transform = 'scaleX(' + percent / 100 + ')';
      }
      let current = '';
      for (const item of sections) if (item.heading.getBoundingClientRect().top <= top + 24) current = item.id;
      if (current !== activeId) {
        activeId = current;
        // Preserve a user's pending selection while they operate the jump form.
        if (!form.contains(doc.activeElement)) select.value = current || sections[0]?.id || '';
      }
    }
    function schedulePosition() {
      if (!stopped && raf === null) raf = window.requestAnimationFrame(updatePosition);
    }
    function refresh() {
      refreshRaf = null;
      if (stopped) return;
      place();
      updateLanguage();
      const loaded = reader ? article.querySelector('[data-reader-loaded]') : article;
      const ready = article.getAttribute('aria-busy') !== 'true' && shown(article) && loaded && shown(loaded);
      if (!ready) { guide.hidden = true; return; }
      const candidates = reader
        ? Array.from(article.querySelectorAll('.reader-body > section'))
        : Array.from(article.querySelectorAll(':scope > section'));
      readable = candidates.filter(section => shown(section) && !section.matches(SKIP) && visibleText(section));
      // Sources remain reachable from the section picker, but do not inflate
      // the estimated story reading time or extend progress into related links.
      sections = candidates.filter(section => shown(section) && !section.matches('.reader-related') && !section.querySelector('#related-h')).map((section, index) => {
        const heading = section.querySelector('h2');
        if (!heading) return null;
        if (!heading.id) heading.id = 'fynx-article-section-' + index;
        const copy = heading.cloneNode(true);
        copy.querySelectorAll('.fx-tag, [aria-hidden="true"]').forEach(node => node.remove());
        return {id:heading.id, heading, label:copy.textContent.replace(/\s+/g, ' ').trim()};
      }).filter(item => item?.label);
      guide.hidden = !readable.length;
      if (guide.hidden) return;
      const count = words(readable.map(visibleText).join(' '));
      if (count !== totalWords) {
        totalWords = count;
        time.textContent = strings.time(Math.max(1, Math.ceil(count / 220)));
        time.dataset.wordCount = String(count);
      }
      const nextSignature = JSON.stringify(sections.map(item => [item.id, item.label]));
      if (signature !== nextSignature) {
        const previous = select.value;
        signature = nextSignature;
        select.replaceChildren(...sections.map(item => {
          const option = element('option', '', item.label);
          option.value = item.id;
          return option;
        }));
        if (sections.some(item => item.id === previous)) select.value = previous;
      }
      form.hidden = sections.length < 2;
      schedulePosition();
    }
    function scheduleRefresh() {
      if (!stopped && refreshRaf === null) refreshRaf = window.requestAnimationFrame(refresh);
    }
    const observer = new MutationObserver(records => {
      if (records.some(record => {
        const target = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        return !target?.closest('.rg-guide, .rt-listen');
      })) scheduleRefresh();
    });
    observer.observe(article, {subtree:true, childList:true, characterData:true, attributes:true, attributeFilter:['aria-busy', 'hidden', 'open', 'data-rt-full', 'data-rt-skip']});
    const appearance = new MutationObserver(scheduleRefresh);
    appearance.observe(doc.documentElement, {attributes:true, attributeFilter:['data-reading-mode', 'data-reading-size', 'lang']});
    appearance.observe(doc.body, {attributes:true, attributeFilter:['class']});
    if (reader) appearance.observe(main, {attributes:true, attributeFilter:['data-reader-size']});
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedulePosition) : null;
    resize?.observe(article);
    if (reader && main.querySelector('.reader-reading-controls')) resize?.observe(main.querySelector('.reader-reading-controls'));
    doc.addEventListener('scroll', schedulePosition, {passive:true});
    window.addEventListener('resize', schedulePosition, {passive:true});
    article.addEventListener('load', schedulePosition, true);
    window.addEventListener('pagehide', () => {
      stopped = true;
      if (raf !== null) window.cancelAnimationFrame(raf);
      if (refreshRaf !== null) window.cancelAnimationFrame(refreshRaf);
      raf = refreshRaf = null;
    });
    window.addEventListener('pageshow', () => { stopped = false; scheduleRefresh(); });
    refresh();
  }
  function boot() {
    const article = doc.querySelector('article.fx-article[data-intel-id], [data-news-reader] [data-reader-content]');
    if (!article) return;
    if (!doc.getElementById('fynx-reading-guide-css')) {
      const link = element('link'); link.id = 'fynx-reading-guide-css'; link.rel = 'stylesheet';
      link.href = '/assets/css/reading-guide.css?v=20261211-reading-guide-1'; doc.head.append(link);
    }
    mount(article);
  }
  window.FynxReadingGuide = {mount};
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot, {once:true}); else boot();
})();
