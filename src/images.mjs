import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { imageExtension } from './routing.mjs';

const git = promisify(execFile);
const formats = ['png', 'jpg', 'jpeg', 'webp', 'avif', 'gif', 'svg', 'ico'];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function publicImageFile(file) {
  return !file.startsWith('annual/') && imageExtension.test(file) && !/[\\%?#\u0000-\u001f]/u.test(file) &&
    !file.split('/').some(part => !part || part.startsWith('.') || part.startsWith('__') ||
      /^(?:master|admin)(?:[./-]|$)|^(?:api|auth|account|corrections|secrets|credentials|node_modules)$/i.test(part));
}

// Wiki pages sometimes link to an older release's screenshot. Look up the
// most recent regular blob at that exact path in the pinned snapshot's ancestry.
export async function imageHistory(root, revision) {
  const files = new Map();
  if (!existsSync(path.join(root, '.git'))) return files;
  const { stdout } = await git('git', ['log', '--first-parent', '--format=', '--raw', '--no-abbrev',
    '--no-renames', '--diff-filter=AM', '-z', revision, '--',
    ...formats.map(ext => ':(glob,icase)**/*.' + ext)], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  const fields = stdout.split('\0');
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [, mode, , blob] = fields[i].trim().split(' ');
    const file = fields[i + 1];
    if ((mode === '100644' || mode === '100755') && publicImageFile(file) && !files.has(file))
      files.set(file, blob);
  }
  return files;
}

export async function publishImages(root, out, files) {
  const gitBlobs = new Set([...files.values()].map(source => source.blob).filter(Boolean));
  if (gitBlobs.size) {
    for (const id of gitBlobs) {
      if (!/^[0-9a-f]{40}$/.test(id)) throw new Error('Invalid historical image object ID');
    }
    const { stdout } = await git('git', ['config', '--type=bool', '--default=false', '--get', 'remote.origin.promisor'], { cwd: root });
    if (stdout.trim() === 'true') {
      // Prefetch only the selected blobs, not commits or their ancestry.
      // If the server rejects the batch, cat-file can still read local objects
      // and lazily fetch missing ones from the promisor, by their exact ID.
      try {
        await git('git', ['-c', 'fetch.negotiationAlgorithm=noop', 'fetch', '--quiet', '--no-tags',
          '--no-write-fetch-head', '--recurse-submodules=no', '--no-filter', 'origin', ...gitBlobs], { cwd: root });
      } catch (error) {
        if (!Number.isInteger(error.code) || error.signal) throw error;
        console.warn('Historical image prefetch failed; verifying individual Git blobs.');
      }
    }
  }
  let imageBytes = 0;
  const manifest = [];
  for (const file of [...files.keys()].sort()) {
    const source = files.get(file);
    const bytes = source.recover ? await source.recover() : source.path ? await readFile(source.path) :
      (await git('git', ['cat-file', 'blob', source.blob], { cwd: root, encoding: 'buffer', maxBuffer: 26 * 1024 * 1024 })).stdout;
    if (source.blob && createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex') !== source.blob)
      throw new Error('Historical image checksum mismatch: ' + file);
    const hash = digest(bytes);
    if (source.expected && hash !== source.expected) throw Error('Archived image changed');
    const dest = path.join(out, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
    if (digest(await readFile(dest)) !== hash) throw new Error('Image checksum mismatch: ' + file);
    imageBytes += bytes.length;
    manifest.push(hash + '  ' + file + '\n');
  }
  const imageManifest = '/_pages/images.sha256';
  await writeFile(path.join(out, imageManifest), manifest.join(''));
  return { images: manifest.length, imageBytes, imageManifest, imageManifestSha256: digest(manifest.join('')) };
}
