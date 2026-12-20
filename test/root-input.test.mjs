import assert from 'node:assert/strict';
import {test} from 'node:test';
import {sameRootInput} from '../src/root-input.mjs';

const file = (path, sha, type = 'blob') => ({path, sha, type});
test('only complete VPS-only diffs can reuse the same verified root', async () => {
  const snapshots = {
    old: [file('index.html','i'), file('_next','a','tree'), file('vps.html','v'), file('vps','v1','tree')],
    new: [file('index.html','i'), file('_next','b','tree'), file('vps.html','u'), file('vps-assets','v2','tree')],
    a: [file('static','a1','tree')], b: [file('static','b1','tree')],
    a1: [file('vps-catalog','old-catalog','tree'), file('css','same','tree')],
    b1: [file('css','same','tree')],
  };
  const tree = async key => ({truncated:false, tree:snapshots[key]});
  assert.ok(await sameRootInput('old','new',tree));
  assert.equal(await sameRootInput('old','new',async key => ({...await tree(key), truncated:key==='b1'})),false);
  snapshots.new.push(file('vps2','other'));
  assert.equal(await sameRootInput('old','new',tree),false);
  snapshots.new.pop();
  snapshots.b1[0].sha = 'new-css';
  assert.equal(await sameRootInput('old','new',tree),false);
});
