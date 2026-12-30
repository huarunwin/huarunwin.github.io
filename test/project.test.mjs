import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile, mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { projectTarget, validateProject, buildProject } from '../src/project.mjs';
import { historyTarget, linkTarget, pagesSite, primary, replaceAppFilter } from '../src/routing.mjs';

const id = 'e'.repeat(40);
const hash = (name, body) => createHash(name).update(body).digest('hex');
const metadata = {
  project: 'jichang', schema: 1, rootSha: id, content: 'd'.repeat(64),
  files: ['index.html', 'feed.html', 'jichang.html', 'jichang/demo.html', 'brand/a.svg'],
};

test('only the mounted app directory keeps the apps prefix through URL normalization', () => {
  const location = pagesSite + '/apps/?q=old';
  for (const url of ['/?q=shadow#top', primary + '/?q=shadow#top', pagesSite + '/?q=shadow#top']) {
    assert.equal(historyTarget(url, location, true), pagesSite + '/apps/?q=shadow#top');
    assert.equal(historyTarget(url, location, false), pagesSite + '/?q=shadow#top');
  }
  assert.equal(historyTarget('?q=abc', location, true), pagesSite + '/apps/?q=abc');
  assert.equal(historyTarget('/platform/ios/', location, true), pagesSite + '/platform/ios/');
  assert.equal(historyTarget('https://example.org/', location, true), 'https://example.org/');
  assert.equal(replaceAppFilter(location, location), true);
  assert.equal(replaceAppFilter(location, pagesSite + '/apps/?q=shadow'), true);
  for (const target of ['?type=server', '?server_core=xray', '?target=ios', '#top', 'demo/'])
    assert.equal(replaceAppFilter(location, pagesSite + '/apps/' + target), false);
  assert.equal(replaceAppFilter(location, 'https://example.org/apps/'), false);
  const routes = new Set(['/', '/apps', '/apps/demo']);
  const back = (value, directory) => linkTarget(value, primary, pagesSite, routes, undefined, undefined, directory);
  assert.equal(back('/', true), pagesSite + '/apps/');
  assert.equal(back('/apps/', true), pagesSite + '/apps/');
  assert.equal(back('/', false), pagesSite + '/');
  assert.equal(back('/apps/demo', true), pagesSite + '/apps/demo/');
  assert.equal(back('https://example.org/', true), 'https://example.org/');
});

test('the apps project emits a usable back link even without scripts and preserves home and canonical links', async () => {
  const temp = await mkdtemp(path.join(tmpdir(),'pages-apps-'));
  const source = path.join(temp,'data'), output = path.join(temp,'out');
  try {
    await mkdir(path.join(source,'apps'),{recursive:true});
    const files = ['index.html','apps/demo.html'];
    const hashes = [];
    for (const name of files) {
      const canonical = primary + (name === 'index.html' ? '/' : '/apps/demo');
      const html = '<html><head><link rel="canonical" href="' + canonical + '"></head><body>' +
        '<a class="brand" href="/">首页</a><a class="navigation topbar-back-btn" href="/">返回</a></body></html>';
      await writeFile(path.join(source,name),html);
      hashes.push(name + '\0' + hash('sha1','blob ' + Buffer.byteLength(html) + '\0' + html));
    }
    await writeFile(path.join(source,'project.json'),JSON.stringify({...metadata, project:'apps', files,
      content:hash('sha256',JSON.stringify(hashes.sort()))}));
    await buildProject({source,output,project:'apps',snapshotSha:id,rendererSha:id,adapterSha:id});
    const index = await readFile(path.join(output,'index.html'),'utf8');
    assert.ok(index.includes('data-pages-apps') && index.includes('rel="canonical" href="' + primary + '/"'));
    const detail = await readFile(path.join(output,'demo/index.html'),'utf8');
    assert.ok(detail.includes('class="navigation topbar-back-btn" href="' + pagesSite + '/apps/"'));
    assert.ok(detail.includes('class="brand" href="' + pagesSite + '/"'));
    assert.ok(detail.includes('rel="canonical" href="' + primary + '/apps/demo"'));
  } finally { await rm(temp,{recursive:true,force:true}); }
});

test('section files omit exactly one public project prefix', () => {
  assert.equal(projectTarget('apps','index.html'),'index.html');
  assert.equal(projectTarget('apps','apps/demo/releases.html'),'demo/releases/index.html');
  assert.equal(projectTarget('jichang','jichang/机场.html'),'机场/index.html');
  assert.equal(projectTarget('feed','feed/history/page/2.html'),'history/page/2/index.html');
  assert.equal(projectTarget('wiki','wiki.html'),'index.html');
  for (const value of ['../wiki.html','/feed.html','wiki/a.html','feed/%2e.html','feed/admin/../test.html','feed/_draft.html','feed/app.js'])
    assert.throws(() => projectTarget('feed', value));
  assert.throws(() => projectTarget('annual','annual.html'));
});

test('the shared index excludes administrative paths, foreign data, drafts and unsafe segments', () => {
  validateProject(metadata,'jichang');
  for (const file of ['master.html','account/test.html','annual/2026.html','jichang/../demo.html',
      'api/token.json','_next/static/chunks/master-console.js','.git/config','vps/catalog.html','jichang.html'])
    assert.throws(() => validateProject({...metadata,files:[...metadata.files,file]},'jichang'));
  assert.throws(() => validateProject(metadata,'apps'));
});

test('a project validates the complete input before emitting canonical links and direct purchases', async () => {
  const temp = await mkdtemp(path.join(tmpdir(),'pages-section-'));
  const source = path.join(temp,'data'), output = path.join(temp,'out');
  try {
    await mkdir(path.join(source,'jichang'),{recursive:true});
    const doc = '<html><head><title>详情</title><link rel="canonical" href="https://huarun.win/jichang/demo"></head>' +
      '<body><a href="/feed">动态</a><a href="/jichang/demo/buy?source=mobile_bar">购买</a><img src="/brand/a.svg"></body></html>';
    const hashes = [];
    for (const [name, body] of Object.entries({
      'jichang.html': doc, 'jichang/demo.html': doc,
      'airport-purchases.json': JSON.stringify({'/jichang/demo/buy':'https://merchant.example/offer'}),
    })) {
      await writeFile(path.join(source,name),body);
      hashes.push(name + '\0' + hash('sha1','blob ' + Buffer.byteLength(body) + '\0' + body));
    }
    await writeFile(path.join(source,'project.json'),JSON.stringify({...metadata,content:hash('sha256',JSON.stringify(hashes.sort()))}));
    const options = {source,output,project:'jichang',snapshotSha:id,rendererSha:id,adapterSha:id};
    const receipt = await buildProject(options);
    assert.equal(receipt.pages,2);
    const html = await readFile(path.join(output,'demo/index.html'),'utf8');
    assert.ok(!html.includes('data-pages-apps'));
    for (const link of ['https://huarunwin.github.io/feed/','https://merchant.example/offer','https://huarun.win/jichang/demo',
      'https://huarunwin.github.io/brand/a.svg','https://huarunwin.github.io/jichang/_pages/reader.js'])
      assert.ok(html.includes(link),link);
    await writeFile(path.join(source,'jichang.html'),doc+' ');
    await assert.rejects(buildProject({...options,output:path.join(temp,'next')}),/tree mismatch/);
  } finally { await rm(temp,{recursive:true,force:true}); }
});
