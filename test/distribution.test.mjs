import assert from 'node:assert/strict';
import test from 'node:test';
import {linkTarget, pagesSite, primary} from '../src/routing.mjs';

test('old snapshots and hydrated cards do not link to suspended products', () => {
  const link = value => linkTarget(value, primary, pagesSite, new Set(['/apps/clash-meta']));
  for (const value of ['https://apps.apple.com/us/app/clash-plus/id6774378761?platform=iphone',
    'https://apps.apple.com/app/id6809623222', 'https://itunes.apple.com/lookup?id=6809623222',
    'https://cdn.clashplus.io./app.apk', 'https://novexura.com/support.html']) assert.equal(link(value), null);
  assert.equal(link('/apps/clash-meta'), pagesSite + '/apps/clash-meta/');
  for (const url of ['https://apps.apple.com/app/id932747118','https://github.com/MetaCubeX/ClashMetaForAndroid',
    'https://clashplus.io.example.org/']) assert.equal(link(url), url);
});
