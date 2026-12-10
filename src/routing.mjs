export const primary = 'https://huarun.win';
export const pagesSite = 'https://huarunwin.github.io';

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
  return (path.startsWith('/_next/static/') || path.startsWith('/wiki/_shell/')) &&
    !/\/(?:master|admin)(?:[./-]|$)/i.test(path) &&
    /\.(?:m?js|css|json|woff2?|ttf|otf|eot|wasm)$/i.test(path);
}

// Route keys use the URL encoding returned by URL.pathname, including for CJK paths.
export function linkTarget(value, canonical, site, routes) {
  if (!value || /^(?:mailto:|tel:|data:)/i.test(value)) return value;
  let url;
  try { url = new URL(value, canonical); } catch { return value; }
  if (url.origin !== primary && url.origin !== site) return value;
  const key = url.pathname.replace(/\/$/, '') || '/';
  if (routes.has(key)) return site + (key === '/' ? '/' : key + '/') + url.search + url.hash;
  return primary + url.pathname + url.search + url.hash;
}
