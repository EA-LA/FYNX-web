(() => {
  const menu = document.querySelector('.menu-toggle');
  const nav = document.getElementById('api-navigation');
  const closeMenu = () => { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.setAttribute('aria-label', 'Open navigation'); };
  menu.addEventListener('click', () => {
    const open = menu.getAttribute('aria-expanded') !== 'true';
    nav.classList.toggle('open', open);
    menu.setAttribute('aria-expanded', String(open));
    menu.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && nav.classList.contains('open')) { closeMenu(); menu.focus(); } });
  document.querySelectorAll('[data-lang]').forEach(button => button.addEventListener('click', () => {
    document.querySelectorAll('[data-lang]').forEach(other => other.setAttribute('aria-pressed', String(other === button)));
    document.querySelectorAll('[data-example]').forEach(panel => { panel.hidden = panel.dataset.example !== button.dataset.lang; });
  }));
  document.querySelectorAll('[data-copy]').forEach(button => {
    let attempt = 0, resetTimer;
    button.addEventListener('click', async () => {
      const current = ++attempt;
      clearTimeout(resetTimer);
      button.textContent = 'Copy';
      const code = button.closest('.code')?.querySelector('code');
      const status = document.getElementById('copy-status');
      const announce = message => { if (status) status.textContent = message; };
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code.textContent);
        if (current !== attempt) return;
        button.textContent = 'Copied'; announce('Code copied to clipboard.');
      } catch {
        if (current !== attempt) return;
        try {
          const selection = window.getSelection();
          if (!selection) throw new Error('Selection unavailable');
          const range = document.createRange(); range.selectNodeContents(code);
          selection.removeAllRanges(); selection.addRange(range);
          button.textContent = 'Selected'; announce('Clipboard unavailable. Code selected; use your copy shortcut.');
        } catch {
          announce('Clipboard unavailable. Select and copy the code manually.');
          button.textContent = 'Copy failed';
        }
      }
      resetTimer = setTimeout(() => { if (current === attempt) button.textContent = 'Copy'; }, 2200);
    });
  });
})();
