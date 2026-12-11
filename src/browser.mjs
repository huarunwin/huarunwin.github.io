import { imageTarget, linkTarget, pagesSite, primary, rewriteSrcset, staticResource } from './routing.mjs';

// Injected into the parser-blocking bundle by the site builder.
const routes = new Set(PUBLIC_PAGE_PATHS);
const images = new Set(PUBLIC_IMAGE_PATHS);
const hasImage = path => images.has(path);
const canonical = document.querySelector('base').href;
const site = location.origin;
const airportPurchases = PUBLIC_AIRPORT_PURCHASES;
if (site === pagesSite && airportPurchases) window.huarunwinAirportPurchases = Object.freeze(airportPurchases);

function fixLink(anchor) {
  const href = anchor.getAttribute('href');
  const target = linkTarget(href, canonical, site, routes, hasImage, airportPurchases);
  if (target === null) anchor.removeAttribute('href');
  else if (target && target !== href) anchor.setAttribute('href', target);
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
  if (!anchor.hasAttribute('href')) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const url = new URL(anchor.href);
  if (url.hash && url.origin === site && url.pathname === location.pathname) return;
  if (url.origin === primary || url.origin === site) event.stopPropagation();
}, true);

function localResource(value) {
  const url = new URL(value, document.baseURI);
  if (url.origin === primary && staticResource(url.pathname)) return site + url.pathname + url.search + url.hash;
  return imageTarget(url, site, hasImage);
}

// Preloads, filtered cards and screenshot lightboxes can assign absolute URLs.
// Resolve both DOM setters before the browser issues a request.
const resourceUrl = value => localResource(value) ?? value;
const srcset = value => rewriteSrcset(String(value), resourceUrl);
for (const [type, properties] of [
  [HTMLLinkElement, { href: resourceUrl, imageSrcset: srcset }],
  [HTMLImageElement, { src: resourceUrl, srcset }],
  [HTMLSourceElement, { src: resourceUrl, srcset }],
  [HTMLVideoElement, { poster: resourceUrl }],
]) {
  const attributes = new Map();
  for (const [name, resolve] of Object.entries(properties)) {
    attributes.set(name.toLowerCase(), resolve);
    const descriptor = Object.getOwnPropertyDescriptor(type.prototype, name);
    if (descriptor?.set) Object.defineProperty(type.prototype, name, {
      ...descriptor, set(value) { descriptor.set.call(this, resolve(value)); },
    });
  }
  const setAttribute = type.prototype.setAttribute;
  type.prototype.setAttribute = function (name, value) {
    const resolve = attributes.get(name.toLowerCase());
    setAttribute.call(this, name, resolve ? resolve(value) : value);
  };
}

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
