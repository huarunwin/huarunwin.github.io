import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { pagesSite } from './routing.mjs';

export const source = 'huarunwin/huarunwin.github.io';
export function published(receipt, mirrorSha, rendererSha) {
  return [mirrorSha, rendererSha].every(value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)) &&
    receipt?.source === source && receipt.separateVps === true && receipt.snapshotSha === mirrorSha && receipt.mirrorSha === mirrorSha && receipt.rendererSha === rendererSha &&
    Number.isSafeInteger(receipt.pages) && receipt.pages > 0 &&
    Number.isSafeInteger(receipt.images) && receipt.images > 0 &&
    receipt.missingImageReferences === 0;
}

export async function verifyLive(mirrorSha, rendererSha, { read = fetch, wait = delay } = {}) {
  for (let attempt = 1; attempt <= 12; attempt++) {
    const url = new URL('/mirror-version.json', pagesSite);
    url.searchParams.set('verify', mirrorSha + '-' + Date.now() + '-' + attempt);
    try {
      const response = await read(url, { redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(8000) });
      if (response.ok) {
        const receipt = await response.json();
        if (published(receipt, mirrorSha, rendererSha)) return receipt;
      }
    } catch { /* The public edge may still be updating. Retry only this read. */ }
    if (attempt < 12) await wait(6000);
  }
  throw new Error('Live Pages mirror, renderer or asset counts did not match the deployment');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const receipt = await verifyLive(process.env.MIRROR_SHA, process.env.GITHUB_SHA);
  console.log('Verified live', receipt.mirrorSha, receipt.rendererSha, receipt.pages, 'pages,', receipt.images, 'images');
}
