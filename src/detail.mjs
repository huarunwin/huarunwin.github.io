// Links, images and purchase URLs on these pages are final in the HTML.
// No route index, mutation observer or fetch interception is necessary.
document.addEventListener('click', event => {
  if (!(event.target instanceof Element) ||
      !event.target.closest('button[aria-label="主题与配色设置"]')) return;
  const dark = document.documentElement.classList.toggle('dark');
  try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
});
