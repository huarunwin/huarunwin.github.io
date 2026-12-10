import { appendFile } from 'node:fs/promises';
import { pagesSite } from './routing.mjs';

const source = 'huarunwin/huarunwin-static';
const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'huarunwin-pages' };
if (process.env.GH_TOKEN) headers.Authorization = 'Bearer ' + process.env.GH_TOKEN;
const ref = await fetch('https://api.github.com/repos/' + source + '/git/ref/heads/main', {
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
const changed = live?.source !== source || live.mirrorSha !== mirrorSha || live.rendererSha !== rendererSha;
let previous = '';
if (live?.source === source) {
  if (/^[a-f0-9]{12}-[a-f0-9]{12}$/.test(live.legacyRuntime)) previous = live.legacyRuntime;
  else if (!live.runtime && [live.rendererSha, live.mirrorSha].every(v => /^[a-f0-9]{40}$/.test(v)))
    previous = live.rendererSha.slice(0, 12) + '-' + live.mirrorSha.slice(0, 12);
}
await appendFile(process.env.GITHUB_OUTPUT, 'mirror_sha=' + mirrorSha + '\nchanged=' + changed + '\nprevious_reader=' + previous + '\n');
console.log(mirrorSha, changed ? 'needs publication' : 'already published');
