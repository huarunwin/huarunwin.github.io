import { appendFile } from 'node:fs/promises';
import { sameRootInput } from './root-input.mjs';
import { pagesSite } from './routing.mjs';

import { published, source } from './live.mjs';
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'huarunwin-pages' };
if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
const ref = await fetch('https://api.github.com/repos/' + source + '/git/ref/heads/codex/site-snapshot', {
  headers, redirect: 'error', signal: AbortSignal.timeout(20000),
});
if (!ref.ok) throw new Error('Mirror source lookup returned HTTP ' + ref.status);
const mirrorSha = (await ref.json()).object?.sha;
const rendererSha = process.env.GITHUB_SHA;
if (![mirrorSha, rendererSha].every(v => typeof v === 'string' && /^[a-f0-9]{40}$/.test(v)))
  throw new Error('Invalid revision');

// Check what is actually published. A failed build cannot advance this marker.
const marker = new URL('/mirror-version.json', pagesSite);
marker.searchParams.set('check', process.env.GITHUB_RUN_ID + '-' + process.env.GITHUB_RUN_ATTEMPT);
const res = await fetch(marker, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(20000) });
if (!res.ok && res.status !== 404) throw new Error('Published version lookup returned HTTP ' + res.status);
const live = res.ok ? await res.json() : null;
const requested = process.env.REQUESTED_MIRROR;
if (requested && !/^[a-f0-9]{40}$/.test(requested)) throw new Error('Invalid requested revision');
// A queued trigger must never roll the reader back to an earlier snapshot.
if (requested && requested !== mirrorSha) console.log('Coalesced mirror updates, using latest root snapshot');
let changed = !published(live, mirrorSha, rendererSha);
if (changed && published(live, live?.mirrorSha, rendererSha)) {
  try {
    const same = await sameRootInput(live.mirrorSha, mirrorSha, async sha => {
      if (!/^[a-f0-9]{40}$/.test(sha)) throw Error('Invalid tree');
      const response = await fetch('https://api.github.com/repos/' + source + '/git/trees/' + sha,
        { headers, redirect: 'error', signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw Error('Tree lookup failed');
      return response.json();
    });
    if (same) {
      changed = false;
      console.log('Only VPS inputs changed. Retaining the verified root deployment', live.mirrorSha);
    }
  } catch {
    console.warn('Cannot compare complete root inputs. Rebuilding the root site.');
  }
}
// Preserve validated image and legacy-runtime continuity across the source change.
const legacy = live?.source === 'huarunwin/huarunwin-static' && live.separateVps === true;
const previousImages = (legacy || published(live, live?.mirrorSha, live?.rendererSha))
  && /^[a-f0-9]{64}$/.test(live.imageManifestSha256) ? live.imageManifestSha256 : '';
let previous = '';
if (legacy || live?.source === source) {
  if (/^[a-f0-9]{12}-[a-f0-9]{12}$/.test(live.legacyRuntime)) previous = live.legacyRuntime;
  else if (!live.runtime && [live.rendererSha, live.mirrorSha].every(v => /^[a-f0-9]{40}$/.test(v)))
    previous = live.rendererSha.slice(0, 12) + '-' + live.mirrorSha.slice(0, 12);
}
await appendFile(process.env.GITHUB_OUTPUT, 'mirror_sha=' + mirrorSha + '\nchanged=' + changed + '\nprevious_reader=' + previous + '\nprevious_images=' + previousImages + '\n');
console.log(mirrorSha, changed ? 'needs publication' : 'already published');
