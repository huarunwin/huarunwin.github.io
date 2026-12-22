import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { access, mkdir, mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../src/build.mjs';
import { linkTarget, pagesSite, primary, pageRoute, rewriteSrcset, staticResource } from '../src/routing.mjs';

test('Pages buys use the exact published destination and legacy snapshots keep their original links', () => {
  const routes = new Set(['/', '/apps/' + encodeURIComponent('示例')]);
  assert.equal(linkTarget('/apps/示例?x=1#linux', primary, pagesSite, routes),
    pagesSite + '/apps/' + encodeURIComponent('示例') + '/?x=1#linux');
  const buy = '/jichang/demo/buy?source=detail_primary';
  assert.equal(linkTarget(buy, primary, pagesSite, routes), primary + buy);
  const path = '/jichang/' + encodeURIComponent('中文 Cloud?') + '/buy';
  const destination = 'https://airport.example/register?aff=site&plan=year#invite';
  const targets = { [path]: destination };
  const url = primary + path + '/?source=mobile_bar&next=https://other.example/#caller';
  assert.equal(linkTarget(url, primary, pagesSite, routes, undefined, targets), destination);
  assert.equal(linkTarget(url, primary, primary, routes, undefined, targets), url);
  assert.equal(linkTarget(buy, primary, pagesSite, routes, undefined, targets), null);
  const unrelated = 'https://example.org' + path;
  assert.equal(linkTarget(unrelated, primary, pagesSite, routes, undefined, targets), unrelated);
  assert.equal(linkTarget('/corrections', primary, pagesSite, routes), primary + '/corrections');
  const external = 'https://www.dmit.io/aff.php?aff=28290&pid=1';
  assert.equal(linkTarget(external, primary, pagesSite, routes), external);
  const image = '/app-icons/' + encodeURIComponent('示例') + '.webp?v=2#full';
  assert.equal(linkTarget(primary + image, primary, pagesSite, routes, file => file === 'app-icons/示例.webp'), pagesSite + image);
  assert.equal(linkTarget(image, primary, pagesSite, routes, () => false), primary + image);
  const data = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
  assert.equal(rewriteSrcset(data + ' 1x, //huarun.win' + image + ' 2x', url =>
    linkTarget(url, primary, pagesSite, routes, () => true)), data + ' 1x, ' + pagesSite + image + ' 2x');
  assert.equal(pageRoute('annual.html'), null);
  assert.equal(pageRoute('annual/2026.html'), null);
  assert.equal(pageRoute('annual/2026/research.html'), null);
  assert.equal(pageRoute('annual/preview.html'), null);
  assert.equal(pageRoute('account.html'), null);
  assert.equal(pageRoute('articles/__telegram/private.html'), null);
  assert.equal(pageRoute('jichang/demo/buy.html'), null);
  assert.equal(staticResource('/_next/static/chunks/master-console.hash.css'), false);
});

test('shared detail layouts are verified and expanded before rewriting; version HTML stays script-free', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'reading-layout-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = path.join(temp, 'snapshot');
  async function put(file, content) {
    const dest = path.join(source, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content);
  }
  const render = name => build({ source, output: path.join(temp, name), mirrorSha: 'a'.repeat(40), rendererSha: 'b'.repeat(40) });
  for (const name of ['index', 'vps', 'jichang', 'wiki', 'feed', 'articles']) await put(name + '.html', '<html><main>目录</main></html>');
  const doc = '<html data-static-releases="1"><head><meta name="robots" content="noindex, nofollow, noarchive"></head>' +
    '<body><main><div data-client-releases="1"><a data-sha256="abc" href="https://example.org/app.apk">包</a></div></main></body></html>';
  const annual = '<html><head><link rel="canonical" href="https://huarun.win/annual/2026"></head><body>2026</body></html>';
  await put('annual.html', annual);
  await put('annual/2026.html', annual);
  await put('annual/2026/assets/logo.svg', '<svg/>');
  await put('apps/demo/releases.html', doc);
  const nav = '<header class="topbar"><a href="/vps">返回目录</a></header><nav class="mobile-site-tabs">菜单</nav>';
  const footer = '<footer class="site-footer"><a href="/privacy">隐私说明</a></footer>';
  const hash = text => createHash('sha256').update(text).digest('hex');
  const file = text => '_reader/shell/' + hash(text) + '.html';
  const content = '<html><body><main><!--hrw-layout-v1:nav:' + hash(nav) + '--><article>正文</article>' +
    '<!--hrw-layout-v1:footer:' + hash(footer) + '--></main></body></html>';
  await put('feed/demo.html', content);
  await put(file(nav), nav);
  await assert.rejects(render('missing'), /Missing or mismatched/);
  await put(file(footer), footer + 'tampered');
  await assert.rejects(render('changed'), /Invalid mirror layout content/);
  await put(file(footer), footer);
  const summary = await render('good');
  assert.equal(summary.pages, 8);
  await assert.rejects(access(path.join(temp,'good/annual')), { code: 'ENOENT' });
  const shortAnnual = await readFile(path.join(temp, 'good/2026/index.html'), 'utf8');
  assert.ok(shortAnnual.includes('content="0;url=/annual/2026/"'));
  assert.ok(shortAnnual.includes('location.replace("/annual/2026/" + location.search + location.hash)'));
  assert.ok(shortAnnual.includes('rel="canonical" href="https://huarun.win/annual/2026"'));
  assert.equal(summary.sharedLayoutPages, 1);
  assert.equal(summary.layoutFragments, 2);
  assert.equal(summary.litePages, 1);
  const detail = await readFile(path.join(temp, 'good/feed/demo/index.html'), 'utf8');
  assert.ok(detail.includes('data-pages-static') && !detail.includes('hrw-layout-'));
  assert.ok(detail.includes(pagesSite + summary.detailRuntime) && !detail.includes(summary.runtime));
  const script = await readFile(path.join(temp, 'good/_pages/detail-v1.js'), 'utf8');
  assert.ok(Buffer.byteLength(script) < 1024 && !script.includes('airport.example'));
  assert.ok(detail.includes('href="' + pagesSite + '/vps/"') && detail.includes('href="' + primary + '/privacy"'));
  const version = await readFile(path.join(temp, 'good/apps/demo/releases/index.html'), 'utf8');
  assert.doesNotMatch(version, /<script/);
  assert.ok(version.includes('data-sha256="abc"') && version.includes('noindex, nofollow, noarchive'));
  await put('feed/demo.html', content.replace('v1:nav', 'v2:nav'));
  await assert.rejects(render('future'), /Incomplete or unsupported/);
  await put('vps.html', content);
  await put('feed/demo.html', content);
  await assert.rejects(render('wrong-route'), /Unexpected layout route/);
});

test('build emits real clean URLs, keeps complete client pages and renders compact details without starting React', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'reading-site-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const src = path.join(temp, 'snapshot'), out = path.join(temp, 'out');
  const module = '<script type="module" src="/_next/static/a.js"></script>';
  const photo = 'https://huarun.win/app-icons/demo.webp';
  const content = '<img src="/app-icons/demo.webp"><picture><source srcset="' + photo + ' 1x, /brand/logo.svg 2x"></picture>' +
    '<a href="' + photo + '?full=1">原图</a><img src="https://example.org/external.jpg">' +
    '<div style="background:url(/brand/logo.svg)"></div><a href="/vps">VPS</a>' +
    '<a href="/jichang/demo/buy?source=mobile_bar" rel="noopener noreferrer sponsored">购买</a>' +
    '<a href="/jichang/unlisted/buy?next=https://other.example/">旧链接</a>';
  async function put(file, value) {
    const dest = path.join(src, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, value);
  }
  for (const file of ['index', 'vps', 'jichang', 'feed', 'articles', 'wiki', 'apps/demo', 'vps/dmit/demo', 'account', 'articles/__telegram/private']) {
    const bootstrap = file === 'apps/demo' ? '<script>self.__VINEXT_RSC_CHUNKS__.push("public")</script>' : '';
    await put(file + '.html', '<!doctype html><html><head><link rel="canonical" href="/"><link rel="icon" href="/brand/logo.svg">' +
      '<meta property="og:image" content="' + photo + '"><meta name="twitter:image" content="' + photo + '">' +
      '<script type="application/ld+json">{"image":"' + photo + '","url":"https://huarun.win/"}</script>' +
      module + bootstrap + '</head><body>' + content + '</body></html>');
  }
  await put('_next/static/a.js', 'export {};');
  await put('_next/static/a.css', '.brand{background:url(/brand/logo.svg)}');
  await put('_next/static/chunks/master-console.hash.css', 'body{}');
  await put('app-icons/demo.webp', 'image');
  await put('brand/logo.svg', '<svg/>');
  const destination = 'https://airport.example/register?aff=owner&plan=original#invite';
  await put('airport-purchases.json', JSON.stringify({ '/jichang/demo/buy': destination }));
  await put('articles/__telegram/private.png', 'excluded');
  const versions = { mirrorSha: 'a'.repeat(40), rendererSha: 'b'.repeat(40) };
  const receipt = await build({ source: src, output: out, ...versions });
  assert.equal(receipt.pages, 8);
  assert.equal(receipt.airportPurchaseTargets, 1);
  assert.equal(receipt.images, 2);
  assert.equal(receipt.missingImageReferences, 0);
  assert.deepEqual(await readFile(path.join(out, 'app-icons/demo.webp')), Buffer.from('image'));
  const hash = createHash('sha256').update('image').digest('hex');
  assert.ok((await readFile(path.join(out, receipt.imageManifest), 'utf8')).includes(hash + '  app-icons/demo.webp\n'));
  assert.deepEqual(JSON.parse(await readFile(path.join(out, 'mirror-version.json'))), receipt);
  const detail = await readFile(path.join(out, 'vps/dmit/demo/index.html'), 'utf8');
  assert.ok(detail.includes(pagesSite + receipt.detailRuntime) && !detail.includes(receipt.runtime));
  assert.doesNotMatch(detail, /src="[^"]*\/a\.js"/);
  assert.doesNotMatch(detail, /https:\/\/huarun\.win\/(?:app-icons|brand)\//);
  assert.ok(detail.includes('src="' + pagesSite + '/app-icons/demo.webp"'));
  assert.ok(detail.includes('srcset="' + pagesSite + '/app-icons/demo.webp 1x, ' + pagesSite + '/brand/logo.svg 2x"'));
  assert.ok(detail.includes('href="' + pagesSite + '/app-icons/demo.webp?full=1"'));
  assert.ok(detail.includes('rel="canonical" href="' + primary + '/"'));
  assert.ok(detail.includes('"image":"' + pagesSite + '/app-icons/demo.webp"'));
  assert.ok(detail.includes('src="https://example.org/external.jpg"'));
  assert.match(detail, /href="https:\/\/huarunwin\.github\.io\/vps\/"/);
  assert.ok(detail.includes('href="' + destination.replace('&', '&amp;') + '" rel="noopener noreferrer sponsored"'));
  assert.ok(detail.includes('<a>旧链接</a>'));
  const app = await readFile(path.join(out, 'apps/demo/index.html'), 'utf8');
  const adapter = '<script src="' + pagesSite + receipt.runtime + '"></script>';
  assert.ok(app.includes(adapter) && app.indexOf(adapter) < app.indexOf('<script type="module"'));
  assert.match(app, /src="https:\/\/huarunwin\.github\.io\/_next\/static\/a\.js"/);
  assert.ok((await readFile(path.join(out, '_next/static/a.css'), 'utf8')).includes(pagesSite + '/brand/logo.svg'));
  for (const file of ['account/index.html', 'articles/__telegram/private/index.html', 'articles/__telegram/private.png', '_next/static/chunks/master-console.hash.css'])
    await assert.rejects(access(path.join(out, file)));
  await unlink(path.join(src, '_next/static/a.js'));
  await assert.rejects(build({ source: src, output: path.join(temp, 'incomplete'), ...versions }), /Missing public asset/);
  await put('airport-purchases.json', JSON.stringify({ '/jichang/demo/buy': 'https://user:password@airport.example/' }));
  await assert.rejects(build({ source: src, output: path.join(temp, 'invalid-target'), ...versions }), /Invalid published airport purchase link/);
});

test('only linked historical images are restored, with the exact bytes from the pinned revision or archive', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'reading-site-history-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = path.join(temp, 'mirror'), output = path.join(temp, 'out'), archive = path.join(temp, 'archive');
  const screenshots = path.join(source, 'app-screenshots');
  await mkdir(screenshots, { recursive: true });
  await mkdir(path.join(archive, 'app-screenshots'), { recursive: true });
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.org',
    '-c', 'commit.gpgsign=false', ...args], { cwd: source, encoding: 'utf8' }).trim();
  git('init', '-q', '-b', 'main');
  await writeFile(path.join(screenshots, '旧版.webp'), 'historic');
  await writeFile(path.join(screenshots, 'unused.webp'), 'unused');
  git('add', '.');
  git('commit', '-qm', 'Original screenshot release');
  git('rm', '-qr', 'app-screenshots');
  await writeFile(path.join(archive, 'app-screenshots/earlier.webp'), 'older original');
  for (const name of ['index', 'vps', 'jichang', 'feed', 'articles', 'wiki']) {
    await writeFile(path.join(source, name + '.html'), '<a href="/app-screenshots/旧版.webp?v=1">原图</a>' +
      '<img src="/app-screenshots/earlier.webp"><a href="/app-screenshots/unavailable.webp">引用</a>');
  }
  git('add', '.');
  git('commit', '-qm', 'Public pages with versioned image links');
  const mirrorSha = git('rev-parse', 'HEAD');
  const receipt = await build({ source, output, archive, mirrorSha, rendererSha: 'a'.repeat(40) });
  assert.equal(receipt.images, 2);
  assert.equal(receipt.restoredImages, 2);
  assert.equal(receipt.missingImageReferences, 1);
  assert.equal(await readFile(path.join(output, 'app-screenshots/旧版.webp'), 'utf8'), 'historic');
  assert.equal(await readFile(path.join(output, 'app-screenshots/earlier.webp'), 'utf8'), 'older original');
  const html = await readFile(path.join(output, 'wiki/index.html'), 'utf8');
  assert.ok(html.includes(pagesSite + '/app-screenshots/' + encodeURIComponent('旧版') + '.webp?v=1'));
  assert.ok(html.includes(primary + '/app-screenshots/unavailable.webp'));
  await assert.rejects(access(path.join(output, 'app-screenshots/unused.webp')));

  // Match Actions' partial clone. A missing historical image still blocks
  // publication if both the batch and the individual read fail.
  git('config', 'uploadpack.allowFilter', 'true');
  git('config', 'uploadpack.allowAnySHA1InWant', 'true');
  const partial = path.join(temp, 'partial');
  git('clone', '-q', '--filter=blob:none', pathToFileURL(source).href, partial);
  const wanted = git('rev-parse', 'HEAD^:app-screenshots/旧版.webp');
  const unused = git('rev-parse', 'HEAD^:app-screenshots/unused.webp');
  const present = () => git('-C', partial, 'cat-file', '--batch-all-objects', '--batch-check=%(objectname)').split('\n');
  assert.ok(!present().includes(wanted));
  const rebuild = name => build({ source: partial, output: path.join(temp, name), archive, mirrorSha, rendererSha: 'a'.repeat(40) });
  git('-C', partial, 'config', 'remote.origin.uploadpack', 'false');
  await assert.rejects(rebuild('offline'), /git cat-file blob/);

  // Reject only the prefetch. Git can retrieve the selected blob on demand.
  const server = path.join(temp, 'upload-pack');
  await writeFile(server, '#!/bin/sh\nif test ! -f "$0.failed"; then touch "$0.failed"; exit 1; fi\nexec git upload-pack "$@"\n', { mode: 0o700 });
  git('-C', partial, 'config', 'remote.origin.uploadpack', server);
  assert.deepEqual(await rebuild('retry'), receipt);
  await access(server + '.failed');
  assert.ok(present().includes(wanted) && !present().includes(unused));
  assert.equal(await readFile(path.join(temp, 'retry/app-screenshots/旧版.webp'), 'utf8'), 'historic');
  // A valid Git object at a different identity must not become the image.
  git('-C', partial, 'replace', wanted, git('rev-parse', 'HEAD:index.html'));
  await assert.rejects(rebuild('wrong-blob'), /Historical image checksum mismatch/);
});

test('independent VPS scripts, styles and verified indexes stay on Pages', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'reading-vps-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = path.join(temp, 'snapshot');
  async function put(file, content) {
    const dest = path.join(source, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, content);
  }
  const render = name => build({ source, output: path.join(temp, name), mirrorSha: 'a'.repeat(40), rendererSha: 'b'.repeat(40) });
  for (const name of ['index','jichang','wiki','feed','articles']) await put(name + '.html', '<html><main>目录</main></html>');
  const css = 'vps-assets/_next/static/css/index.abcdefgh.css';
  const js = 'vps-assets/_next/static/chunks/index-a0b1_c2-.js';
  const index = 'vps-assets/catalog/catalog-' + createHash('sha256').update('[]').digest('hex') + '.json';
  for (const file of [js,css,index]) assert.equal(staticResource('/' + file), true);
  for (const file of ['private.json', 'catalog/other.json', '_next/static/chunks/master-console.abcdefgh.js',
    '_next/static/chunks/../../private.abcdefgh.js']) assert.equal(staticResource('/vps-assets/' + file), false);
  const head = '<head><link rel="stylesheet" href="/' + css + '"><link rel="modulepreload" href="/' + js + '"></head>';
  const module = '<script type="module" src="/' + js + '"></script>';
  await put('vps.html', '<html>' + head + '<body><main data-index="/' + index + '"></main>' + module + '<script>window.rsc.push(1)</script></body></html>');
  await put('vps/demo/plan.html', '<html>' + head + '<body><main>正文</main>' + module + '</body></html>');
  await put(css, '.demo{}');
  await put(js, 'export {};');
  await assert.rejects(render('missing'), /Missing VPS index/);
  await put(index, '{}');
  await assert.rejects(render('corrupt'), /Invalid VPS index digest/);
  await put(index, '[]');
  await render('good');
  const page = await readFile(path.join(temp, 'good/vps/index.html'), 'utf8');
  assert.ok(page.includes(pagesSite + '/' + js) && page.includes(pagesSite + '/' + css));
  const detail = await readFile(path.join(temp, 'good/vps/demo/plan/index.html'), 'utf8');
  assert.ok(detail.includes('data-pages-static') && !detail.includes(js));
  assert.equal(await readFile(path.join(temp, 'good', index), 'utf8'), '[]');
});

test('root release skips the independent VPS project, retaining exact navigation', async t => {
  const temp = await mkdtemp(path.join(tmpdir(), 'reading-root-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = path.join(temp, 'snapshot'), output = path.join(temp, 'out');
  for (const file of ['index.html', 'feed.html', 'jichang.html', 'articles.html', 'wiki.html',
    'vps.html', 'vps/dmit.html', 'vps-assets/catalog/catalog-' + 'a'.repeat(64) + '.json',
    '_next/static/vps-catalog/old.json']) {
    const dest = path.join(source, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, '<a href="/vps/dmit?sort=price#list">VPS</a>');
  }
  const receipt = await build({ source, output, mirrorSha: 'a'.repeat(40),
    rendererSha: 'b'.repeat(40), separateVps: true });
  assert.equal(receipt.pages, 5);
  assert.equal(receipt.assets, 0);
  assert.equal(receipt.separateVps, true);
  await assert.rejects(access(path.join(output, 'vps')), {code:'ENOENT'});
  assert.ok((await readFile(path.join(output, 'index.html'), 'utf8')).includes(pagesSite + '/vps/dmit/?sort=price#list'));
  for (const key of ['/vps', '/vps/']) assert.equal(linkTarget(key, primary, pagesSite, new Set()), pagesSite + '/vps/');
  for (const key of ['/vps2','/vps-assets/a.js']) assert.equal(linkTarget(key, primary, pagesSite, new Set()), primary + key);
});
