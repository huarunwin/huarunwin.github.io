import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build as bundle } from 'esbuild';
import { inventory, readAirportPurchases, restoreLayout, transform } from './build.mjs';
import { parseManifest } from './archive.mjs';
import { readFeedSnapshot, restoreFeed } from './feed-snapshot.mjs';
import { publicImageFile } from './images.mjs';
import { pageRoute, pagesSite, primary, staticResource } from './routing.mjs';

const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const revision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);
const projects = new Set(['apps', 'feed', 'jichang', 'wiki']);
const pathIsSafe = file => typeof file === 'string' && file.length <= 512 && !/[\\%#?\p{Cc}]/u.test(file) &&
  !file.split('/').some(part => !part || part.startsWith('.') || /^(?:admin|master|account|credentials|secrets|api|annual|vps)$/i.test(part));

export function projectTarget(project, file) {
  assert.ok(projects.has(project) && pathIsSafe(file), 'Unsupported project or file');
  if (file === (project === 'apps' ? 'index.html' : project + '.html')) return 'index.html';
  if (!file.startsWith(project + '/') || !pageRoute(file)) throw new Error('Page is outside the project');
  return file.slice(project.length + 1, -5) + '/index.html';
}
export function validateProject(value, project) {
  assert.ok(projects.has(project) && value?.schema === 1 && value.project === project &&
    revision(value.rootSha) && /^[a-f0-9]{64}$/.test(value.content), 'Invalid public project receipt');
  assert.ok(Array.isArray(value.files) && value.files.length > 0 && value.files.length < 40000 &&
    value.files.every(file => pathIsSafe(file) &&
      (pageRoute(file) || publicImageFile(file) || staticResource('/' + file))) &&
    new Set(value.files).size === value.files.length, 'Invalid public path index');
}

export async function buildProject({ project, source, output, snapshotSha, rendererSha, adapterSha }) {
  assert.ok([snapshotSha, rendererSha, adapterSha].every(revision), 'Missing publication identities');
  const root = await realpath(source);
  const index = JSON.parse(await readFile(path.join(root, 'project.json'), 'utf8'));
  validateProject(index, project);
  const { pages, assets, images, layouts } = await inventory(root, true);
  assert.ok(!images.size && (project === 'wiki' || !assets.size));
  const route = project === 'apps' ? '/' : '/' + project;
  assert.ok(pages.has(route) && pages.size > 1);
  const routes = new Set(), knownAssets = new Set();
  const knownImages = new Set(parseManifest(await readFile(new URL('../archive.sha256', import.meta.url))).keys());
  for (const file of index.files) {
    const publicRoute = pageRoute(file);
    if (publicRoute) routes.add(new URL(publicRoute, primary).pathname);
    if (publicImageFile(file)) knownImages.add(file);
    if (staticResource('/' + file)) knownAssets.add(file);
  }
  for (const [url, file] of pages) {
    projectTarget(project, file);
    assert.ok(routes.has(url), 'Missing confirmed public route');
  }
  // The verified root index doubles as the physical /apps/ project index.
  // Only this project owns the alias. The canonical home remains "/".
  if (project === 'apps') routes.add('/apps');
  const records = await readdir(root, { recursive: true, withFileTypes: true });
  const hashes = [];
  for (const item of records) {
    const file = path.relative(root, path.join(item.parentPath, item.name));
    if (file === '.git' || file.startsWith('.git/')) continue;
    assert.ok(!item.isSymbolicLink() && (item.isDirectory() || item.isFile()), 'Non-regular project input');
    if (item.isDirectory() || file === 'project.json') continue;
    assert.ok(pathIsSafe(file) &&
      (pages.has(new URL(pageRoute(file) || '/__missing', primary).pathname) || assets.has(file) ||
       (project === 'jichang' && file === 'airport-purchases.json') ||
       (project === 'feed' && /^_reader\/(?:feed-v1\.json|shell\/[a-f0-9]{64}\.html)$/.test(file))),
      'Unregistered project input ' + file);
    const bytes = await readFile(path.join(root, file));
    const oid = createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');
    hashes.push(file + '\0' + oid);
  }
  assert.equal(sha(JSON.stringify(hashes.sort())), index.content, 'Project tree mismatch');
  await mkdir(output, { recursive: true });
  const out = await realpath(output);
  assert.ok(root !== out && !out.startsWith(root + '/') && !(await readdir(out)).length, 'Use empty output outside the source');
  const feed = await readFeedSnapshot(root, pages);
  const purchases = await readAirportPurchases(root);
  if (project === 'jichang') assert.ok(purchases && Object.keys(purchases).length);
  const prefix = '/' + project + '/_pages/';
  const version = snapshotSha.slice(0, 12) + '-' + rendererSha.slice(0, 12) + '-' + adapterSha.slice(0, 12);
  const runtime = prefix + 'reader.js?v=' + version;
  const detailRuntime = prefix + 'detail.js?v=' + version;
  const write = async (file, data) => {
    assert.ok(pathIsSafe(file) || file === '.nojekyll');
    await mkdir(path.dirname(path.join(out, file)), { recursive: true });
    await writeFile(path.join(out, file), data, { flag: 'wx' });
  };
  const missing = new Set();
  const hasImage = file => knownImages.has(file) || (missing.add(file), false);
  let bytes = 0;
  const targets = new Set();
  for (const [url, file] of pages) {
    const raw = restoreFeed(await readFile(path.join(root, file), 'utf8'), url, feed);
    const html = restoreLayout(raw, url, layouts);
    const result = transform(html, url, routes, knownAssets, pagesSite, runtime, hasImage, purchases, html !== raw, detailRuntime, project);
    const dest = projectTarget(project, file);
    assert.ok(!targets.has(dest) && result.html.includes('</html>'), 'Duplicate or incomplete page');
    targets.add(dest);
    await write(dest, result.html);
    bytes += Buffer.byteLength(result.html);
  }
  assert.equal(missing.size, 0, 'Unconfirmed image references ' + [...missing].slice(0, 3).join(', '));
  for (const file of assets) {
    assert.match(file, /^wiki\/_shell\/[a-f0-9]{64}\.(?:css|js)$/);
    const body = await readFile(path.join(root, file));
    assert.equal(path.basename(file, path.extname(file)), sha(body));
    await write(file.slice('wiki/'.length), body);
    bytes += body.length;
  }
  const browser = await bundle({ entryPoints: [fileURLToPath(new URL('./browser.mjs', import.meta.url))],
    write: false, bundle: true, format: 'iife', platform: 'browser', target: 'es2020', minify: true,
    define: { PUBLIC_PAGE_PATHS: JSON.stringify([...routes].sort()), PUBLIC_IMAGE_PATHS: JSON.stringify([...knownImages].sort()),
      PUBLIC_AIRPORT_PURCHASES: JSON.stringify(purchases) } });
  const detail = await readFile(new URL('./detail.mjs', import.meta.url));
  await write('_pages/reader.js', browser.outputFiles[0].contents);
  await write('_pages/detail.js', detail);
  bytes += browser.outputFiles[0].contents.length + detail.length;
  assert.ok(bytes < 990_000_000);
  const receipt = { schema: 1, source: 'huarunwin/' + project, snapshotSha, rootSha: index.rootSha,
    content: index.content, rendererSha, adapterSha, pages: pages.size, bytes, missingImageReferences: 0 };
  await write('mirror-version.json', JSON.stringify(receipt) + '\n');
  await write('.nojekyll', '');
  await write('404.html', '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>页面未收录 · 华润赢</title><main><a href="/' + project + '/">返回目录</a> <a href="/">首页</a></main></html>');
  return receipt;
}
if (import.meta.url === pathToFileURL(path.resolve(process.argv[1] || '')).href) {
  const [project, source, output, snapshotSha, rendererSha, adapterSha] = process.argv.slice(2);
  console.log(await buildProject({ project, source, output, snapshotSha, rendererSha, adapterSha }));
}
