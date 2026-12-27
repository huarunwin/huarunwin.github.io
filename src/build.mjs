import { copyFile, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse, parseFragment, serialize } from 'parse5';
import { build as bundle } from 'esbuild';
import { imageTarget, linkTarget, pageRoute, pagesSite, primary, rewriteSrcset, staticResource } from './routing.mjs';
import { readFeedSnapshot, restoreFeed } from './feed-snapshot.mjs';
import { verifyArchive, previousImages } from './archive.mjs';
import { imageHistory, publicImageFile, publishImages } from './images.mjs';

const hex = /^[0-9a-f]{40}$/;
const detailRoute = /^\/(?:feed\/(?!(?:history|releases|page)$)[^/]+|vps\/(?!(?:locations|topics|page)\/)[^/]+\/[^/]+)$/;
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
function set(node, name, value) {
  const existing = node.attrs.find(a => a.name === name);
  if (existing) existing.value = value;
  else node.attrs.push({ name, value });
}

export async function inventory(root, separateVps = false) {
  const pages = new Map(), assets = new Set(), images = new Set();
  const layouts = new Map();
  async function walk(parent) {
    for (const item of await readdir(path.join(root, parent), { withFileTypes: true })) {
      if (item.name.startsWith('.') || /[\\%\u0000-\u001f]/u.test(item.name)) continue;
      const file = parent ? parent + '/' + item.name : item.name;
      if (separateVps && ['vps', 'vps.html', 'vps-assets', '_next/static/vps-catalog'].includes(file)) continue;
      if (item.isDirectory()) {
        await walk(file);
        continue;
      }
      if (item.isSymbolicLink()) throw new Error('Unexpected symlink in public snapshot: ' + file);
      if (!item.isFile()) continue;
      if (file.startsWith('_reader/shell/')) {
        const digest = /^_reader\/shell\/([a-f0-9]{64})\.html$/.exec(file)?.[1];
        const source = path.join(root, file);
        if (!digest || layouts.size >= 128 || (await lstat(source)).size > 64 * 1024)
          throw new Error('Invalid mirror layout file');
        const fragment = await readFile(source, 'utf8');
        if (createHash('sha256').update(fragment).digest('hex') !== digest ||
            /<!--hrw-layout-|<(?:script|form|iframe|article|main|h1)\b/i.test(fragment))
          throw new Error('Invalid mirror layout content');
        layouts.set(digest, fragment);
        continue;
      }
      const route = pageRoute(file);
      if (route) {
        const key = new URL(route, primary).pathname;
        if (pages.has(key)) throw new Error('Duplicate public route: ' + route);
        pages.set(key, file);
      } else if (staticResource('/' + file)) assets.add(file);
      else if (publicImageFile(file)) images.add(file);
    }
  }
  await walk('');
  return { pages, assets, images, layouts };
}

// Only expand known layout slots from this exact checkout. No browser fetch
// and no path supplied by the document can reach the filesystem.
export function restoreLayout(raw, route, layouts) {
  if (!raw.includes('<!--hrw-layout-')) return raw;
  if (!detailRoute.test(route))
    throw new Error('Unexpected layout route: ' + route);
  const slots = [];
  const html = raw.replace(/<!--hrw-layout-v1:(nav|footer):([a-f0-9]{64})-->/g, (_, slot, digest) => {
    slots.push(slot);
    const fragment = layouts.get(digest);
    if (!fragment || (slot === 'nav' ? !fragment.startsWith('<header ') || !fragment.endsWith('</nav>')
      : !fragment.startsWith('<footer ') || !fragment.endsWith('</footer>')))
      throw new Error('Missing or mismatched mirror layout: ' + route);
    return fragment;
  });
  if (slots.join(',') !== 'nav,footer' || html.includes('<!--hrw-layout-'))
    throw new Error('Incomplete or unsupported mirror layout: ' + route);
  return html;
}

function imageUrl(value, base, site, hasImage) {
  if (!value || /^(?:data:|blob:|#)/i.test(value)) return value;
  const url = new URL(value, base);
  return imageTarget(url, site, hasImage) ?? url.href;
}

function imageCss(css, base, site, hasImage) {
  return css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)'"]+?))\s*\)/gi, (match, double, single, plain) => {
    const raw = double ?? single ?? plain;
    if (!raw || raw.startsWith('#') || !URL.canParse(raw, base)) return match;
    const target = imageTarget(new URL(raw, base), site, hasImage);
    return target ? 'url("' + target + '")' : match;
  });
}

export async function readAirportPurchases(root) {
  let raw;
  try { raw = await readFile(path.join(root, 'airport-purchases.json'), 'utf8'); }
  catch (error) {
    if (error.code === 'ENOENT') return null; // Snapshots from before direct purchase links.
    throw error;
  }
  const targets = JSON.parse(raw);
  if (!targets || typeof targets !== 'object' || Array.isArray(targets)) throw new Error('Invalid airport purchase map');
  for (const [key, value] of Object.entries(targets)) {
    const url = typeof value === 'string' && URL.canParse(value) ? new URL(value) : null;
    if (!/^\/jichang\/[^/?#]+\/buy$/.test(key) || !url || !['https:', 'http:'].includes(url.protocol) || url.username || url.password)
      throw new Error('Invalid published airport purchase link');
  }
  return targets;
}

export function transform(html, route, routes, assets, site, runtime, hasImage, airportPurchases, sharedLayout, detailRuntime, project) {
  // These self-contained editions carry their own navigation, styles and canonical URL.
  const canonical = primary + route;
  const resolveImage = value => imageUrl(value, canonical, site, hasImage);
  const moduleUrl = value => value?.startsWith('/_next/static/') || value?.startsWith('/vps-assets/_next/static/');
  if (route === '/vps' || route.startsWith('/vps/')) {
    for (const [file] of html.matchAll(/vps-assets\/catalog\/catalog-[a-f0-9]{64}\.json/g))
      if (!assets.has(file)) throw new Error('Missing VPS index');
  }
  const compact = sharedLayout || !html.includes('.rsc.push(') && !html.includes('__VINEXT_RSC_CHUNKS__.push(')
    && /<script\b[^>]*\bsrc="\/(?:vps-assets\/)?_next\/static\/[^"]+"[^>]*\btype="module"|<script\b[^>]*\btype="module"[^>]*\bsrc="\/(?:vps-assets\/)?_next\/static\//i.test(html);
  const doc = parse(html);
  const lite = compact && detailRoute.test(route);
  const release = /^\/apps\/[^/]+\/releases$/.test(route) &&
    attr(doc.childNodes.find(node => node.tagName === 'html'), 'data-static-releases') === '1';
  let head;
  function visit(parent) {
    if (!parent.childNodes) return;
    parent.childNodes = parent.childNodes.filter(node => {
      const tag = node.tagName;
      if (tag === 'base') return false;
      if (tag === 'html' && compact) set(node, 'data-pages-static', '');
      if (tag === 'html' && project === 'apps') set(node, 'data-pages-apps', '');
      if (tag === 'head') head = node;
      const rel = tag === 'link' ? (attr(node, 'rel') || '').toLowerCase().split(/\s+/) : [];
      if (compact && ((tag === 'script' && attr(node, 'type') === 'module' && moduleUrl(attr(node, 'src'))) ||
        (rel.includes('modulepreload') && moduleUrl(attr(node, 'href'))))) return false;
      if ((tag === 'a' || tag === 'area') && attr(node, 'href')) {
        const back = project === 'apps' && attr(node, 'class')?.split(/\s+/).includes('topbar-back-btn');
        const target = linkTarget(attr(node, 'href'), canonical, site, routes, hasImage, airportPurchases, back);
        if (target === null) node.attrs = node.attrs.filter(a => a.name !== 'href');
        else set(node, 'href', target);
      } else if (tag === 'script' || tag === 'link') {
        const key = tag === 'script' ? 'src' : 'href';
        const raw = attr(node, key);
        if (raw) {
          const url = new URL(raw, canonical);
          if (url.origin === primary && staticResource(url.pathname)) {
            if (!assets.has(decodeURIComponent(url.pathname.slice(1)))) throw new Error('Missing public asset: ' + url.pathname);
            set(node, key, site + url.pathname + url.search + url.hash);
          } else set(node, key, imageTarget(url, site, hasImage) ?? url.href);
        }
      }
      if (tag === 'img' || tag === 'source' || tag === 'video' || (tag === 'input' && attr(node, 'type') === 'image')) {
        for (const key of ['src', 'poster']) {
          if (attr(node, key)) set(node, key, resolveImage(attr(node, key)));
        }
      }
      for (const key of ['srcset', 'imagesrcset']) {
        if (attr(node, key)) set(node, key, rewriteSrcset(attr(node, key), resolveImage));
      }
      if (tag === 'image' && attr(node, 'href')) set(node, 'href', resolveImage(attr(node, 'href')));
      if (tag === 'meta' && /^(?:og:image(?::(?:url|secure_url))?|twitter:image(?::src)?|image)$/i.test(
        attr(node, 'property') || attr(node, 'name') || attr(node, 'itemprop')) && attr(node, 'content'))
        set(node, 'content', resolveImage(attr(node, 'content')));
      if (attr(node, 'style')) set(node, 'style', imageCss(attr(node, 'style'), canonical, site, hasImage));
      if (tag === 'style') {
        for (const text of node.childNodes) if (text.nodeName === '#text') text.value = imageCss(text.value, canonical, site, hasImage);
      }
      if (tag === 'script' && attr(node, 'type') === 'application/ld+json') {
        for (const text of node.childNodes) {
          if (text.nodeName !== '#text') continue;
          const data = JSON.parse(text.value, (_, value) => {
            if (typeof value !== 'string' || !(value.startsWith(primary + '/') || value.startsWith('/'))) return value;
            return imageTarget(new URL(value, canonical), site, hasImage) ?? value;
          });
          text.value = JSON.stringify(data).replace(/</g, '\\u003c');
        }
      }
      if (tag === 'form' && attr(node, 'action')) set(node, 'action', new URL(attr(node, 'action'), canonical).href);
      visit(node);
      return true;
    });
  }
  visit(doc);
  if (!head) throw new Error('Missing document head: ' + route);
  const elements = parseFragment('<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="connect-src \'self\'; form-action https://huarun.win; object-src \'none\'">' +
    '<base href="' + new URL(route, site).href + '">' +
    (release ? '' : lite ? '<script defer src="' + site + detailRuntime + '"></script>'
      : '<script src="' + site + runtime + '"></script>')).childNodes;
  head.childNodes = head.childNodes.filter(node => !(node.tagName === 'meta' && attr(node, 'charset')));
  elements.forEach(node => { node.parentNode = head; });
  head.childNodes.unshift(...elements);
  return { html: serialize(doc), compact, lite };
}

export async function build({ source, output, mirrorSha, rendererSha, separateVps = false, site = pagesSite, legacyRuntime = '',
  archiveManifest, previousManifest, archive = fileURLToPath(new URL('../archive/', import.meta.url)) }) {
  if (!hex.test(mirrorSha) || !hex.test(rendererSha)) throw new Error('Both revision IDs must be full commit SHAs');
  const root = await realpath(source);
  await mkdir(output, { recursive: true });
  const out = await realpath(output);
  if (out === root || out.startsWith(root + path.sep) || (await readdir(out)).length)
    throw new Error('Use an empty output directory outside the mirror');
  const { pages, assets, images, layouts } = await inventory(root, separateVps);
  const feedSnapshot = await readFeedSnapshot(root, pages);
  const airportPurchases = await readAirportPurchases(root);
  for (const required of ['/', ...(separateVps ? [] : ['/vps']), '/jichang', '/feed', '/articles', '/wiki']) {
    if (!pages.has(required)) throw new Error('Missing catalog: ' + required);
  }
  const files = new Map([...images].map(file => [file, { path: path.join(root, file) }]));
  const originals = (await inventory(archive)).images;
  const verified = archiveManifest ? await verifyArchive(archive, originals, archiveManifest) : null;
  const history = verified ? new Map() : await imageHistory(root, mirrorSha);
  const previous = await previousImages(previousManifest);
  let recovered = 0;
  const missing = new Set();
  function hasImage(file) {
    if (files.has(file)) return true;
    if (history.has(file)) files.set(file, { blob: history.get(file) });
    else if (originals.has(file)) files.set(file, { path: path.join(archive, file), expected: verified?.get(file) });
    else if (previous.has(file)) { files.set(file,{ recover: previous.get(file) }); recovered++; }
    else { missing.add(file); return false; }
    return true;
  }
  const paths = JSON.stringify([...pages.keys()].sort());
  const runtime = '/_pages/reader-v1.js';
  const runtimeUrl = runtime + '?v=' + rendererSha.slice(0, 12) + '-' + mirrorSha.slice(0, 12);
  const detailScript = await readFile(new URL('./detail.mjs', import.meta.url));
  const detailRuntime = '/_pages/detail-v1.js';
  const detailRuntimeUrl = detailRuntime + '?v=' + createHash('sha256').update(detailScript).digest('hex').slice(0, 16);
  // Let an already cached document from the initial module-based deployment finish loading.
  if (legacyRuntime) {
    if (!/^[a-f0-9]{12}-[a-f0-9]{12}$/.test(legacyRuntime)) throw new Error('Invalid previous reader version');
    const dir = path.join(out, '_pages', legacyRuntime);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'browser.mjs'), "import '../reader-v1.js';\n");
    await copyFile(new URL('./routing.mjs', import.meta.url), path.join(dir, 'routing.mjs'));
    await writeFile(path.join(dir, 'routes.mjs'), 'export const paths = ' + paths + ';\n');
  }

  let staticDetails = 0, sharedLayoutPages = 0, litePages = 0, bytes = 0;
  for (const [route, file] of pages) {
    const raw = restoreFeed(await readFile(path.join(root, file), 'utf8'), route, feedSnapshot);
    const html = restoreLayout(raw, route, layouts);
    const result = transform(html, route, pages, assets, site, runtimeUrl, hasImage, airportPurchases, html !== raw, detailRuntimeUrl);
    if (html !== raw) sharedLayoutPages++;
    if (result.lite) litePages++;
    const dest = path.join(out, file === 'index.html' ? '' : file.slice(0, -5), 'index.html');
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, result.html);
    bytes += Buffer.byteLength(result.html);
    if (result.compact) staticDetails++;
  }
  for (const file of assets) {
    const src = path.join(root, file), dest = path.join(out, file);
    await mkdir(path.dirname(dest), { recursive: true });
    if (file.startsWith('vps-assets/catalog/')) {
      const data = await readFile(src);
      if (file !== 'vps-assets/catalog/catalog-' + createHash('sha256').update(data).digest('hex') + '.json')
        throw new Error('Invalid VPS index digest');
      await writeFile(dest, data);
    } else if (file.endsWith('.css')) await writeFile(dest, imageCss(await readFile(src, 'utf8'), primary + '/' + file, site, hasImage));
    else await copyFile(src, dest);
    bytes += (await lstat(dest)).size;
  }
  await bundle({ entryPoints: [fileURLToPath(new URL('./browser.mjs', import.meta.url))],
    outfile: path.join(out, runtime), bundle: true, format: 'iife', platform: 'browser', target: 'es2020',
    minify: true, define: { PUBLIC_PAGE_PATHS: paths, PUBLIC_IMAGE_PATHS: JSON.stringify([...files.keys()].sort()),
      PUBLIC_AIRPORT_PURCHASES: JSON.stringify(airportPurchases) } });
  if (verified && missing.size) throw Error('Unresolved image references: ' + [...missing].slice(0,5).join(', '));
  const imageReport = await publishImages(root, out, files);
  await writeFile(path.join(out, detailRuntime), detailScript);
  bytes += detailScript.length;
  bytes += imageReport.imageBytes + (await lstat(path.join(out, imageReport.imageManifest))).size + (await lstat(path.join(out, runtime))).size;
  if (bytes >= 1_000_000_000) throw new Error('Pages output exceeds the published site size limit');
  const receipt = { separateVps, source: 'huarunwin/huarunwin.github.io', snapshotSha: mirrorSha, mirrorSha, rendererSha, runtime: runtimeUrl, legacyRuntime, pages: pages.size,
    assets: assets.size + imageReport.images, ...imageReport, archivedImages: verified?.size ?? 0, recoveredImages: recovered, restoredImages: files.size - images.size,
    missingImageReferences: missing.size, airportPurchaseTargets: Object.keys(airportPurchases ?? {}).length,
    feedArchivePages: feedSnapshot.size, staticDetails, sharedLayoutPages, layoutFragments: layouts.size, litePages, detailRuntime: detailRuntimeUrl, bytes };
  await writeFile(path.join(out, 'mirror-version.json'), JSON.stringify(receipt) + '\n');
  const annual2026 = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
    '<meta name="robots" content="noindex"><link rel="canonical" href="https://huarun.win/annual/2026">' +
    '<meta http-equiv="refresh" content="0;url=/annual/2026/"><title>2026 翻墙年度报告 · 华润赢</title>' +
    '<script>location.replace("/annual/2026/" + location.search + location.hash);</script>' +
    '<main><p>正在跳转到 <a href="/annual/2026/">2026 翻墙年度报告</a>…</p></main></html>';
  await mkdir(path.join(out, '2026'), { recursive: true });
  await writeFile(path.join(out, '2026', 'index.html'), annual2026);
  await writeFile(path.join(out, '404.html'), '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>页面未收录 · 华润赢</title><main><h1>此页面未收录</h1><p><a href="/">返回首页</a> · <a href="https://huarun.win/">访问主站</a></p></main></html>');
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [source, output, mirrorSha, rendererSha] = process.argv.slice(2);
  console.log(await build({ source, output, mirrorSha, rendererSha, separateVps: true, archiveManifest: new URL('../archive.sha256',import.meta.url),
    previousManifest: process.env.PREVIOUS_IMAGES, legacyRuntime: process.env.PREVIOUS_READER }));
}
