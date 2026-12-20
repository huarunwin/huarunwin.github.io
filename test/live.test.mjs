import assert from 'node:assert/strict';
import test from 'node:test';
import { published, source, verifyLive } from '../src/live.mjs';
const mirror = 'a'.repeat(40), renderer = 'b'.repeat(40);
const receipt = { separateVps: true, source, snapshotSha: mirror, mirrorSha: mirror, rendererSha: renderer, pages: 20, images: 2, missingImageReferences: 0 };
test('Both source revisions and a complete asset receipt are required to skip a build', () => {
  assert.ok(published(receipt, mirror, renderer));
  for (const diff of [{separateVps:false}, {snapshotSha:renderer}, {snapshotSha:undefined}, {source:'other'}, {rendererSha:mirror}, {mirrorSha:renderer},
    {pages:0}, {images:null}, {missingImageReferences:1}]) {
    assert.equal(published({...receipt,...diff}, mirror, renderer), false);
  }
  assert.equal(published(null, mirror, renderer), false);
});
test('Live acceptance waits for the expected pair without retrying any write', async () => {
  let calls = 0;
  const actual = await verifyLive(mirror, renderer, {
    read: async (url, options) => {
      assert.equal(url.origin, 'https://huarunwin.github.io');
      assert.equal(options.redirect, 'error');
      if (!calls++) throw new Error('temporary failure');
      return Response.json(calls === 2 ? {...receipt, mirrorSha:renderer} : receipt);
    }, wait: async () => {},
  });
  assert.deepEqual(actual, receipt);
  assert.equal(calls, 3);
  await assert.rejects(verifyLive(mirror, renderer, {
    read: async () => Response.json({ ...receipt, images: 0 }), wait: async () => {},
  }), /did not match/);
});
