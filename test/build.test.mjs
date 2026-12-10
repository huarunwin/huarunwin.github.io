import assert from 'node:assert/strict';
import { test } from 'node:test';
import { access, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from '../src/build.mjs';
import { linkTarget, pagesSite, primary, pageRoute, staticResource } from '../src/routing.mjs';

test('selected pages retain navigation, and purchase and correction keep their main-site targets', () => {
  const routes = new Set(['/', '/apps/' + encodeURIComponent('示例')]);
  assert.equal(linkTarget('/apps/示例?x=1#linux', primary, pagesSite, routes),
    pagesSite + '/apps/' + encodeURIComponent('示例') + '/?x=1#linux');
  const buy = '/jichang/demo/buy?source=detail_primary';
  assert.equal(linkTarget(buy, primary, pagesSite, routes), primary + buy);
  assert.equal(linkTarget('/corrections', primary, pagesSite, routes), primary + '/corrections');
  const external = 'https://www.dmit.io/aff.php?aff=28290&pid=1';
  assert.equal(linkTarget(external, primary, pagesSite, routes), external);
  assert.equal(pageRoute('account.html'), null);
  assert.equal(pageRoute('articles/__telegram/private.html'), null);
  assert.equal(pageRoute('jichang/demo/buy.html'), null);
  assert.equal(staticResource('/_next/static/chunks/master-console.hash.css'), false);
});

test('build emits real clean URLs, keeps complete client pages and renders compact details without starting React', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'reading-site-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const src = path.join(temp, 'snapshot'), out = path.join(temp, 'out');
  const module = '<script type="module" src="/_next/static/a.js"></script>';
  const content = '<img src="/app-icons/demo.webp"><a href="/vps">VPS</a><a href="/jichang/demo/buy?source=mobile_bar" rel="noopener noreferrer sponsored">购买</a>';
  async function put(file, value) {
    const dest = path.join(src, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, value);
  }
  for (const file of ['index', 'vps', 'jichang', 'feed', 'articles', 'wiki', 'apps/demo', 'vps/dmit/demo', 'account', 'articles/__telegram/private']) {
    const bootstrap = file === 'apps/demo' ? '<script>self.__VINEXT_RSC_CHUNKS__.push("public")</script>' : '';
    await put(file + '.html', '<!doctype html><html><head>' + module + bootstrap + '</head><body>' + content + '</body></html>');
  }
  await put('_next/static/a.js', 'export {};');
  await put('_next/static/a.css', '.brand{background:url(/brand/logo.svg)}');
  await put('_next/static/chunks/master-console.hash.css', 'body{}');
  await put('app-icons/demo.webp', 'image');
  const versions = { mirrorSha: 'a'.repeat(40), rendererSha: 'b'.repeat(40) };
  const receipt = await build({ source: src, output: out, ...versions });
  assert.equal(receipt.pages, 8);
  assert.deepEqual(JSON.parse(await readFile(path.join(out, 'mirror-version.json'))), receipt);
  const detail = await readFile(path.join(out, 'vps/dmit/demo/index.html'), 'utf8');
  assert.doesNotMatch(detail, /src="[^"]*\/a\.js"/);
  assert.match(detail, /https:\/\/huarun\.win\/app-icons\/demo\.webp/);
  assert.match(detail, /href="https:\/\/huarunwin\.github\.io\/vps\/"/);
  assert.match(detail, /href="https:\/\/huarun\.win\/jichang\/demo\/buy\?source=mobile_bar" rel="noopener noreferrer sponsored"/);
  const app = await readFile(path.join(out, 'apps/demo/index.html'), 'utf8');
  const adapter = '<script src="' + pagesSite + '/_pages/reader-v1.js"></script>';
  assert.ok(app.includes(adapter) && app.indexOf(adapter) < app.indexOf('<script type="module"'));
  assert.match(app, /src="https:\/\/huarunwin\.github\.io\/_next\/static\/a\.js"/);
  assert.match(await readFile(path.join(out, '_next/static/a.css'), 'utf8'), /https:\/\/huarun\.win\/brand\/logo\.svg/);
  for (const file of ['account/index.html', 'articles/__telegram/private/index.html', '_next/static/chunks/master-console.hash.css', 'app-icons/demo.webp'])
    await assert.rejects(access(path.join(out, file)));
  await unlink(path.join(src, '_next/static/a.js'));
  await assert.rejects(build({ source: src, output: path.join(temp, 'incomplete'), ...versions }), /Missing public asset/);
});
