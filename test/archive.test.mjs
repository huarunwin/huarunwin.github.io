import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, mkdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {parseManifest, previousImages, verifyArchive} from '../src/archive.mjs';
const hash = data => createHash('sha256').update(data).digest('hex');
const name = 'app-screenshots/版本 1.webp';
const manifest = hash('webp')+'  '+name+'\n';
test('reject incomplete archives, drift, unsafe names and duplicate paths', async t => {
  const root = await mkdtemp(join(tmpdir(),'archive-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(join(root,'app-screenshots'));
  const index = join(root,'index');
  await writeFile(index,manifest);
  await writeFile(join(root,name),'webp');
  assert.equal((await verifyArchive(root,new Set([name]),index)).size,1);
  await assert.rejects(verifyArchive(root,new Set(),index));
  await writeFile(join(root,name),'changed');
  await assert.rejects(verifyArchive(root,new Set([name]),index));
  assert.throws(()=>parseManifest(manifest+manifest));
  for (const path of ['../a.svg','/a.png','/admin/a.jpg','a.html','%2e%2e/test.jpg'])
    assert.throws(()=>parseManifest(manifest.replace(name,path)));
});
test('only fetch referenced previous images by verified digest', async () => {
  let reads=0;
  const fetchImage = async (url,options)=>{
    assert.equal(options.redirect,'error');
    assert.equal(new URL(url).origin,'https://huarunwin.github.io');
    reads++;
    if (url.includes('/_pages/')) return new Response(manifest);
    assert.equal(decodeURIComponent(new URL(url).pathname),'/'+name);
    return new Response(reads===2?'webp':'wrong');
  };
  const previous=await previousImages(hash(manifest),fetchImage);
  assert.equal(reads,1);
  assert.equal((await previous.get(name)()).toString(),'webp');
  await assert.rejects(previous.get(name)(),/digest/);
  await assert.rejects(previousImages(hash('wrong'),fetchImage),/digest/);
});
