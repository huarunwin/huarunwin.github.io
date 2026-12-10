import { linkTarget, primary, staticResource } from './routing.mjs';

// Injected into the parser-blocking bundle by the site builder.
const routes = new Set(PUBLIC_PAGE_PATHS);
const canonical = document.querySelector('base').href;
const site = location.origin;

function fixLink(anchor) {
  const href = anchor.getAttribute('href');
  const target = linkTarget(href, canonical, site, routes);
  if (target && target !== href) anchor.setAttribute('href', target);
}

// Hydrated catalog filters insert new cards. Keep their links usable with a
// normal click, the keyboard, or "Open link in new tab".
const observer = new MutationObserver(changes => {
  for (const change of changes) {
    if (change.type === 'attributes') {
      if (change.target.matches('a[href]')) fixLink(change.target);
      continue;
    }
    for (const node of change.addedNodes) {
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      if (node.matches('a[href]')) fixLink(node);
      node.querySelectorAll('a[href]').forEach(fixLink);
    }
  }
});
observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['href'] });

// Only a rendered HTML document is available for a Pages navigation. Keep
// native link behavior instead of asking the primary site's client router for RSC.
window.addEventListener('click', event => {
  const element = event.target instanceof Element ? event.target : null;
  const correction = element?.closest('button.airport-correction-link, button[aria-label^="纠正 "]');
  if (correction) {
    event.preventDefault();
    event.stopPropagation();
    const section = location.pathname.split('/')[1];
    const form = { jichang: 'jichang', apps: 'app', people: 'person' }[section];
    location.assign(primary + '/corrections' + (form ? '/' + form : ''));
    return;
  }
  if (document.documentElement.hasAttribute('data-pages-static') &&
      element?.closest('button[aria-label="主题与配色设置"]')) {
    const dark = document.documentElement.classList.toggle('dark');
    try { localStorage.setItem('theme', dark ? 'dark' : 'light'); } catch {}
    return;
  }
  const anchor = element?.closest('a[href]');
  if (!anchor) return;
  fixLink(anchor);
  const url = new URL(anchor.href);
  if (url.hash && url.origin === site && url.pathname === location.pathname) return;
  if (url.origin === primary || url.origin === site) event.stopPropagation();
}, true);

// The base URL sends images and main-site forms to their original host.
// Catalog JSON, browser resources and local history belong to Pages.
function localResource(value) {
  const url = new URL(value, document.baseURI);
  return url.origin === primary && staticResource(url.pathname)
    ? site + url.pathname + url.search + url.hash : null;
}

// Vite adds stylesheet and module preload links before importing lazy components.
// Resolve those synchronously, before the browser starts a cross-origin request.
const linkHref = Object.getOwnPropertyDescriptor(HTMLLinkElement.prototype, 'href');
Object.defineProperty(HTMLLinkElement.prototype, 'href', {
  ...linkHref,
  set(value) { linkHref.set.call(this, localResource(value) ?? value); },
});
const setLinkAttribute = HTMLLinkElement.prototype.setAttribute;
HTMLLinkElement.prototype.setAttribute = function (name, value) {
  setLinkAttribute.call(this, name, name.toLowerCase() === 'href' ? localResource(value) ?? value : value);
};

const originalFetch = window.fetch.bind(window);
const analyticsPath = '/api/analytics/events';
window.fetch = (input, init) => {
  const url = new URL(input instanceof Request ? input.url : input, document.baseURI);
  if (url.origin === primary || url.origin === site) {
    if (url.pathname === analyticsPath) return Promise.resolve(new Response(null, { status: 204 }));
    const local = localResource(url);
    if (local) return originalFetch(input instanceof Request ? new Request(local, input) : local, init);
  }
  return originalFetch(input, init);
};
if (navigator.sendBeacon) {
  const beacon = navigator.sendBeacon.bind(navigator);
  navigator.sendBeacon = (value, data) => {
    const url = new URL(value, document.baseURI);
    if ((url.origin === primary || url.origin === site) && url.pathname === analyticsPath) return false;
    return beacon(value, data);
  };
}
for (const method of ['pushState', 'replaceState']) {
  const write = history[method].bind(history);
  history[method] = (state, title, value) => {
    if (value == null) return write(state, title, value);
    const url = new URL(value, location.href);
    return write(state, title, url.origin === primary ? site + url.pathname + url.search + url.hash : url.href);
  };
}
