(() => {
  const root = document.documentElement;
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  let preference;
  try { preference = localStorage.getItem('novel-portal-theme'); } catch {}
  function apply() { root.dataset.theme = preference || (dark.matches ? 'dark' : 'light'); }
  apply();
  dark.addEventListener('change', apply);
  document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('.theme').addEventListener('click', () => {
      preference = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem('novel-portal-theme', preference); } catch {}
      apply();
    });
    const menu = document.querySelector('.mobile-menu');
    const nav = document.querySelector('#site-nav');
    const setMenu = open => { menu.setAttribute('aria-expanded', String(open)); nav.classList.toggle('open', open); };
    menu.addEventListener('click', () => setMenu(menu.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', event => { if (event.target.closest('a')) setMenu(false); });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') { setMenu(false); menu.focus(); }
    });
    const dialog = document.querySelector('#media-dialog');
    if (!dialog) return;
    for (const button of document.querySelectorAll('.zoom')) {
      button.addEventListener('click', () => {
        const source = button.querySelector('img');
        const image = dialog.querySelector('img');
        image.src = source.currentSrc; image.alt = source.alt;
        dialog.showModal();
      });
    }
    dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close(); });
  });
})();
