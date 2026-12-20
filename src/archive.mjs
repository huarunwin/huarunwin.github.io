import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { publicImageFile } from './images.mjs';
import { pagesSite } from './routing.mjs';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function parseManifest(bytes) {
  const images = new Map();
  for (const line of bytes.toString().trimEnd().split('\n')) {
    const name = line.slice(66);
    if (!/^[0-9a-f]{64}  /.test(line) || !publicImageFile(name) || images.has(name))
      throw Error('Invalid image manifest');
    images.set(name, line.slice(0,64));
  }
  return images;
}

export async function verifyArchive(directory, files, manifest) {
  const expected = parseManifest(await readFile(manifest));
  if (expected.size !== files.size) throw Error('Incomplete screenshot archive');
  for (const file of files) {
    if (!file.startsWith('app-screenshots/') || digest(await readFile(join(directory,file))) !== expected.get(file))
      throw Error('Unverified screenshot: ' + file);
  }
  return expected;
}

// A newly retired image may still be referenced before the next archive update.
// Only accept a byte-identical public file from the last verified root site.
async function checked(path, hash, limit, read) {
  const response = await read(pagesSite + '/' + path.split('/').map(encodeURIComponent).join('/') + '?sha=' + hash,
    { redirect:'error', signal:AbortSignal.timeout(15000) });
  if (!response.ok || Number(response.headers.get('content-length')) > limit)
    throw Error('Cannot recover previous image file');
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > limit || digest(bytes) !== hash) throw Error('Previous image digest mismatch');
  return bytes;
}
export async function previousImages(hash, read = fetch) {
  if (!hash) return new Map();
  if (!/^[a-f0-9]{64}$/.test(hash)) throw Error('Invalid image manifest digest');
  const images = parseManifest(await checked('_pages/images.sha256',hash,4*1024*1024,read));
  return new Map([...images].map(([file, expected]) =>
    [file, () => checked(file,expected,25*1024*1024,read)]));
}
