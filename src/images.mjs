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
  return imageExtension.test(file) && !/[\\%?#\u0000-\u001f]/u.test(file) &&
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
    const { stdout } = await git('git', ['config', '--type=bool', '--default=false', '--get', 'remote.origin.promisor'], { cwd: root });
    if (stdout.trim() === 'true') {
      // A partial clone can obtain every selected old blob in one request.
      await git('git', ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--recurse-submodules=no',
        '--filter=blob:none', 'origin', ...gitBlobs], { cwd: root });
    }
  }
  let imageBytes = 0;
  const manifest = [];
  for (const file of [...files.keys()].sort()) {
    const source = files.get(file);
    const bytes = source.path ? await readFile(source.path) :
      (await git('git', ['cat-file', 'blob', source.blob], { cwd: root, encoding: 'buffer', maxBuffer: 26 * 1024 * 1024 })).stdout;
    const hash = digest(bytes);
    const dest = path.join(out, file);
    await mkdir(path.dirname(dest), { recursive: true });
    await writeFile(dest, bytes);
    if (digest(await readFile(dest)) !== hash) throw new Error('Image checksum mismatch: ' + file);
    imageBytes += bytes.length;
    manifest.push(hash + '  ' + file + '\n');
  }
  const imageManifest = '/_pages/images.sha256';
  await writeFile(path.join(out, imageManifest), manifest.join(''));
  return { images: manifest.length, imageBytes, imageManifest };
}
