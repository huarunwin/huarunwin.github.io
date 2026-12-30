export const primary = 'https://huarun.win';
export const pagesSite = 'https://huarunwin.github.io';
export const imageExtension = /\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i;

// Keep this list explicit. Login, account, download and correction flows belong to the main site.
const sections = new Set([
  'apps', 'articles', 'core', 'cores', 'devices', 'feed', 'history', 'jichang',
  'people', 'platform', 'protocols', 'rules', 'servers', 'subscription-tools', 'vps', 'wiki',
]);
const directories = new Set(['routers', 'free', 'open-source', 'closed-source', 'incomplete-source']);

export function pageRoute(file) {
  if (file === 'index.html') return '/';
  if (!file.endsWith('.html')) return null;
  const route = file.slice(0, -5);
  const parts = route.split('/');
  if (!sections.has(parts[0]) && !directories.has(route)) return null;
  if (parts.some(p => !p || p.startsWith('.') || p.startsWith('_') ||
    /^(?:account|auth|login|logout|master|api|corrections|buy)$/i.test(p))) return null;
  return '/' + route;
}

export function staticResource(path) {
  if (path.startsWith('/vps-assets/')) {
    if (/\/(?:master|admin)(?:[./-]|$)/i.test(path)) return false;
    return /^\/vps-assets\/catalog\/catalog-[a-f0-9]{64}\.json$/.test(path) ||
      /^\/vps-assets\/_next\/static\/(?:(?:chunks|css)\/[\w-][\w.-]*[-.][\w-]{8}\.(?:js|css)|(?:[a-f0-9]{64}|[a-f0-9-]{36})\/_(?:build|ssg)Manifest\.js)$/.test(path);
  }
  return (path.startsWith('/_next/static/') || path.startsWith('/wiki/_shell/')) &&
    !/\/(?:master|admin)(?:[./-]|$)/i.test(path) &&
    /\.(?:m?js|css|json|woff2?|ttf|otf|eot|wasm)$/i.test(path);
}

// Use only paths for which this release has exact image bytes.
export function imageTarget(url, site, hasImage) {
  if ((url.origin !== primary && url.origin !== site) || !imageExtension.test(url.pathname)) return null;
  let file;
  try { file = decodeURIComponent(url.pathname.slice(1)); } catch { return null; }
  if (!hasImage?.(file)) return primary + url.pathname + url.search + url.hash;
  return site + url.pathname + url.search + url.hash;
}

// A candidate URL can contain commas, including the comma inside a data URL.
export function rewriteSrcset(value, resolve) {
  return value.replace(/(^|,)(\s*)([^\s,]+(?:,[^\s,]+)*)/g,
    (_, separator, space, url) => separator + space + resolve(url));
}

// Route keys use the URL encoding returned by URL.pathname, including for CJK paths.
export function linkTarget(value, canonical, site, routes, hasImage, airportPurchases, appBack = false) {
  if (!value || /^(?:mailto:|tel:|data:)/i.test(value)) return value;
  let url;
  try { url = new URL(value, canonical); } catch { return value; }
  // Old HTML and cards inserted after hydration use this same check.
  const host = url.hostname.replace(/\.+$/, '');
  if (/(^|\.)(clashplus\.io|novexura\.com|vextralis\.com)$/.test(host)) return null;
  if (host === 'apps.apple.com' || host === 'itunes.apple.com') {
    let pathname;
    try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
    if (/\/id(?:6774378761|6809623222)(?:\/|$)/i.test(pathname) ||
        url.searchParams.getAll('id').some(id => id === '6774378761' || id === '6809623222')) return null;
  }
  if (url.origin !== primary && url.origin !== site) return value;
  const image = imageTarget(url, site, hasImage);
  if (image) return image;
  const key = url.pathname.replace(/\/$/, '') || '/';
  if (appBack && key === '/' && routes.has('/apps')) return site + '/apps/' + url.search + url.hash;
  if (site === pagesSite && airportPurchases && /^\/jichang\/[^/]+\/buy$/.test(key))
    return Object.hasOwn(airportPurchases, key) ? airportPurchases[key] : null;
  // The VPS project owns this prefix even when its documents are absent here.
  if (site === pagesSite && /^\/vps(?:\/|$)/.test(key))
    return site + key + '/' + url.search + url.hash;
  if (routes.has(key)) return site + (key === '/' ? '/' : key + '/') + url.search + url.hash;
  return primary + url.pathname + url.search + url.hash;
}

// The hydrated catalog writes its canonical path ("/") on load and on every
// filter change. Keep the mounted directory in history, including its query.
export function historyTarget(value, current, appDirectory) {
  const url = new URL(value, current);
  const site = new URL(current).origin;
  if (url.origin !== site && url.origin !== primary) return url.href;
  if (appDirectory && url.pathname === '/') url.pathname = '/apps/';
  return site + url.pathname + url.search + url.hash;
}

// The catalog compares its logical "/" with location.pathname. On /apps/ this
// would turn every search keystroke into a new history entry. Keep actual
// category changes in the back stack, as on the canonical directory.
export function replaceAppFilter(current, target) {
  const from = new URL(current), to = new URL(target);
  return from.origin === to.origin && from.pathname === '/apps/' && to.pathname === '/apps/' &&
    from.hash === to.hash && ['type', 'server_core', 'target'].every(key =>
      from.searchParams.get(key) === to.searchParams.get(key));
}
