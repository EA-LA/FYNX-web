/* Progressive enhancement: all stories, links, and roadmap disclosures work without JS. */
(() => {
  const menu = document.querySelector('.company-menu');
  const nav = document.querySelector('#company-navigation');
  if (menu && nav) {
    menu.hidden = false;
    const close = () => menu.setAttribute('aria-expanded', 'false');
    menu.addEventListener('click', () => menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true')));
    nav.addEventListener('click', event => { if (event.target.closest('a')) close(); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { close(); menu.focus(); }
    });
  }
  const links = [...document.querySelectorAll('.profile-sidebar nav a')];
  if (links.length && 'IntersectionObserver' in window) {
    // Observer callbacks contain changes, not every currently visible section.
    const intersecting = new Set();
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) intersecting.add(entry.target);
        else intersecting.delete(entry.target);
      }
      const visible = [...intersecting].sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top);
      if (!visible.length) return;
      links.forEach(link => {
        if (link.hash === '#' + visible[0].id) link.setAttribute('aria-current', 'location');
        else link.removeAttribute('aria-current');
      });
    }, { rootMargin: '-8% 0px -55% 0px', threshold: 0 });
    links.forEach(link => { const section = document.querySelector(link.hash); if (section) observer.observe(section); });
  }
})();
