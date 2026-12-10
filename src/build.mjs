import { copyFile, lstat, mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parse, parseFragment, serialize } from 'parse5';
import { build as bundle } from 'esbuild';
import { linkTarget, pageRoute, pagesSite, primary, staticResource } from './routing.mjs';

const isImage = /\.(?:png|jpe?g|webp|avif|gif|svg|ico)$/i;
const hex = /^[0-9a-f]{40}$/;
const attr = (node, name) => node.attrs?.find(a => a.name === name)?.value;
function set(node, name, value) {
  const existing = node.attrs.find(a => a.name === name);
  if (existing) existing.value = value;
  else node.attrs.push({ name, value });
}

async function inventory(root) {
  const pages = new Map(), assets = new Set();
  async function walk(parent) {
    for (const item of await readdir(path.join(root, parent), { withFileTypes: true })) {
      if (item.name.startsWith('.') || /[\\%\u0000-\u001f]/u.test(item.name)) continue;
      const file = parent ? parent + '/' + item.name : item.name;
      if (item.isDirectory()) {
        if (pageRoute(file.split('/')[0] + '.html') || file === '_next' || file.startsWith('_next/static')) await walk(file);
        continue;
      }
      if (item.isSymbolicLink()) throw new Error('Unexpected symlink in public snapshot: ' + file);
      if (!item.isFile()) continue;
      const route = pageRoute(file);
      if (route) {
        const key = new URL(route, primary).pathname;
        if (pages.has(key)) throw new Error('Duplicate public route: ' + route);
        pages.set(key, file);
      } else if (staticResource('/' + file)) assets.add(file);
    }
  }
  await walk('');
  for (const required of ['/', '/vps', '/jichang', '/feed', '/articles', '/wiki']) {
    if (!pages.has(required)) throw new Error('Missing catalog: ' + required);
  }
  return { pages, assets };
}

function absoluteImage(value, canonical) {
  if (!value || /^(?:data:|blob:)/i.test(value)) return value;
  return new URL(value, canonical).href;
}

// URLs inside a stylesheet are relative to the stylesheet itself, independently
// of the document's base. Keep fonts local and images on Cloudflare Static Assets.
function imageCss(css, base) {
  return css.replace(/url\(\s*(["']?)([^)\s"']+)\1\s*\)/gi, (match, quote, raw) => {
    if (!isImage.test(raw.split(/[?#]/)[0]) || /^(?:data:|blob:)/i.test(raw)) return match;
    return 'url("' + new URL(raw, base).href + '")';
  });
}

function transform(html, route, routes, assets, site, runtime) {
  const canonical = primary + route;
  const compact = !html.includes('.rsc.push(') && !html.includes('__VINEXT_RSC_CHUNKS__.push(')
    && /<script\b[^>]*\bsrc="\/_next\/static\/[^"]+"[^>]*\btype="module"|<script\b[^>]*\btype="module"[^>]*\bsrc="\/_next\/static\//i.test(html);
  const doc = parse(html);
  let head;
  function visit(parent) {
    if (!parent.childNodes) return;
    parent.childNodes = parent.childNodes.filter(node => {
      const tag = node.tagName;
      if (tag === 'base') return false;
      if (tag === 'html' && compact) set(node, 'data-pages-static', '');
      if (tag === 'head') head = node;
      const rel = tag === 'link' ? (attr(node, 'rel') || '').toLowerCase().split(/\s+/) : [];
      if (compact && ((tag === 'script' && attr(node, 'type') === 'module' && attr(node, 'src')?.startsWith('/_next/static/')) ||
        (rel.includes('modulepreload') && attr(node, 'href')?.startsWith('/_next/static/')))) return false;
      if ((tag === 'a' || tag === 'area') && attr(node, 'href')) {
        set(node, 'href', linkTarget(attr(node, 'href'), canonical, site, routes));
      } else if (tag === 'script' || tag === 'link') {
        const key = tag === 'script' ? 'src' : 'href';
        const raw = attr(node, key);
        if (raw) {
          const url = new URL(raw, canonical);
          if (url.origin === primary && staticResource(url.pathname)) {
            if (!assets.has(decodeURIComponent(url.pathname.slice(1)))) throw new Error('Missing public asset: ' + url.pathname);
            set(node, key, site + url.pathname + url.search + url.hash);
          } else if (rel.some(x => x.includes('icon')) || isImage.test(url.pathname))
            set(node, key, url.href);
        }
      }
      if (tag === 'img' || tag === 'source' || tag === 'video' || tag === 'link') {
        for (const key of ['src', 'poster']) {
          if (attr(node, key)) set(node, key, absoluteImage(attr(node, key), canonical));
        }
        for (const key of ['srcset', 'imagesrcset']) {
          const srcset = attr(node, key);
          if (srcset) set(node, key, srcset.replace(/(^|,\s*)(\/(?!\/)[^,\s]+)/g,
            (_, separator, url) => separator + absoluteImage(url, canonical)));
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
    '<base href="' + new URL(canonical).href + '"><script src="' + site + runtime + '"></script>').childNodes;
  head.childNodes = head.childNodes.filter(node => !(node.tagName === 'meta' && attr(node, 'charset')));
  elements.forEach(node => { node.parentNode = head; });
  head.childNodes.unshift(...elements);
  return { html: serialize(doc), compact };
}

export async function build({ source, output, mirrorSha, rendererSha, site = pagesSite, legacyRuntime = '' }) {
  if (!hex.test(mirrorSha) || !hex.test(rendererSha)) throw new Error('Both revision IDs must be full commit SHAs');
  const root = await realpath(source);
  await mkdir(output, { recursive: true });
  const out = await realpath(output);
  if (out === root || out.startsWith(root + path.sep) || (await readdir(out)).length)
    throw new Error('Use an empty output directory outside the mirror');
  const { pages, assets } = await inventory(root);
  const paths = JSON.stringify([...pages.keys()].sort());
  const runtime = '/_pages/reader-v1.js';
  await bundle({ entryPoints: [fileURLToPath(new URL('./browser.mjs', import.meta.url))],
    outfile: path.join(out, runtime), bundle: true, format: 'iife', platform: 'browser', target: 'es2020',
    minify: true, define: { PUBLIC_PAGE_PATHS: paths } });
  // Let an already cached document from the initial module-based deployment finish loading.
  if (legacyRuntime) {
    if (!/^[a-f0-9]{12}-[a-f0-9]{12}$/.test(legacyRuntime)) throw new Error('Invalid previous reader version');
    const dir = path.join(out, '_pages', legacyRuntime);
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, 'browser.mjs'), "import '../reader-v1.js';\n");
    await copyFile(new URL('./routing.mjs', import.meta.url), path.join(dir, 'routing.mjs'));
    await writeFile(path.join(dir, 'routes.mjs'), 'export const paths = ' + paths + ';\n');
  }

  let staticDetails = 0, bytes = 0;
  for (const [route, file] of pages) {
    const raw = await readFile(path.join(root, file), 'utf8');
    const result = transform(raw, route, pages, assets, site, runtime);
    const dest = path.join(out, file === 'index.html' ? '' : file.slice(0, -5), 'index.html');
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, result.html);
    bytes += Buffer.byteLength(result.html);
    if (result.compact) staticDetails++;
  }
  for (const file of assets) {
    const src = path.join(root, file), dest = path.join(out, file);
    await mkdir(path.dirname(dest), { recursive: true });
    if (file.endsWith('.css')) await writeFile(dest, imageCss(await readFile(src, 'utf8'), primary + '/' + file));
    else await copyFile(src, dest);
    bytes += (await lstat(dest)).size;
  }
  if (bytes >= 1_000_000_000) throw new Error('Pages output exceeds the published site size limit');
  const receipt = { source: 'huarunwin/huarunwin-static', mirrorSha, rendererSha, runtime, legacyRuntime, pages: pages.size, assets: assets.size, staticDetails, bytes };
  await writeFile(path.join(out, 'mirror-version.json'), JSON.stringify(receipt) + '\n');
  await writeFile(path.join(out, '404.html'), '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>页面未收录 · 华润赢</title><main><h1>此页面未收录</h1><p><a href="/">返回首页</a> · <a href="https://huarun.win/">访问主站</a></p></main></html>');
  return receipt;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [source, output, mirrorSha, rendererSha] = process.argv.slice(2);
  console.log(await build({ source, output, mirrorSha, rendererSha, legacyRuntime: process.env.PREVIOUS_READER }));
}
