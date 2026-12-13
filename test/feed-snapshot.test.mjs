import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readFeedSnapshot, restoreFeed } from '../src/feed-snapshot.mjs';

test('Feed archive restores exact vinext data, and every field is bound to the original public HTML', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'pages-feed-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const route = '/feed/page/2', routes = new Map([[route, 'feed/page/2.html']]);
  const empty = await readFeedSnapshot(root, routes);
  assert.equal(restoreFeed('legacy', route, empty), 'legacy');
  const hash = 'b'.repeat(64);
  const counts = [39, 12, 82];
  const encode = value => JSON.stringify(value).replaceAll('&', '\\u0026');
  const pack = value => '<template data-hrw-feed-v1="">' + deflateRawSync(value).toString('base64') + '</template>';
  const input = '__HRW_FEED_HASH__<!--hrw-feed-v1-0--><!--hrw-feed-v1-1--><!--hrw-feed-v1-2-->' +
    pack(encode(['__HRW_FEED_COUNTS__', '__HRW_FEED_HASH__', '$&中文']));
  const raw = hash + '391282<script>for(const chunk of ' +
    encode([JSON.stringify({statement:39,history:12,release:82}),hash,'$&中文']) +
    '){((self[Symbol.for("vinext.navigationRuntime")]??={bootstrap:{routeManifest:null},functions:{}}).bootstrap.rsc??={rsc:[]}).rsc.push(chunk)}</script>';
  const original = createHash('sha256').update(raw).digest('hex');
  await mkdir(path.join(root, '_reader'));
  const write = data => writeFile(path.join(root, '_reader/feed-v1.json'), JSON.stringify(data));
  const record = { schema: 1, counts, entries: { [route]: [hash, original] } };
  await write(record);
  const index = await readFeedSnapshot(root, routes);
  assert.equal(restoreFeed(input, route, index), raw);
  assert.throws(() => restoreFeed(input, route, empty), /Incomplete/);
  assert.throws(() => restoreFeed(input + 'changed', route, index), /checksum/);
  assert.throws(() => restoreFeed(pack('["</script>"]'), route, index), /Invalid/);
  await write({ ...record, counts: [39, 12, '82'] });
  await assert.rejects(readFeedSnapshot(root, routes), /Invalid/);
  await write({ ...record, entries: { '/apps/other': [hash, original] } });
  await assert.rejects(readFeedSnapshot(root, routes), /identity/);
});
