import { createHash } from 'node:crypto';
import { inflateRawSync } from 'node:zlib';
import { lstat, readFile } from 'node:fs/promises';
import path from 'node:path';

const routePattern = /^\/feed(?:\/(?:history|releases))?(?:\/page\/[1-9]\d*)?$/;
const hex = /^[a-f0-9]{64}$/;
const batchEnd = '){((self[Symbol.for("vinext.navigationRuntime")]??={bootstrap:{routeManifest:null},functions:{}}).bootstrap.rsc??={rsc:[]}).rsc.push(chunk)}</script>';
const tag = /<template data-hrw-feed-v1="">([A-Za-z0-9+/]+=*)<\/template>/;

export async function readFeedSnapshot(root, pages) {
  const file = path.join(root, '_reader/feed-v1.json');
  let metadata;
  try { metadata = await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return new Map(); throw error; }
  if (!metadata.isFile() || metadata.size > 1024 * 1024) throw new Error('Invalid Feed snapshot index');
  const { schema, counts, entries } = JSON.parse(await readFile(file, 'utf8'));
  if (schema !== 1 || !Array.isArray(counts) || counts.length !== 3 ||
      !counts.every(n => Number.isSafeInteger(n) && n >= 0 && n <= 9999999) ||
      !entries || typeof entries !== 'object' || Array.isArray(entries)) throw new Error('Invalid Feed snapshot');
  const index = new Map();
  for (const [route, row] of Object.entries(entries)) {
    if (!routePattern.test(route) || !pages.has(route) || !Array.isArray(row) ||
        row.length !== 2 || !row.every(h => typeof h === 'string' && hex.test(h)))
      throw new Error('Invalid Feed archive identity');
    index.set(route, { counts, pageHash: row[0], original: row[1] });
  }
  return index;
}

// Restore only the known vinext data batch. Never execute mirror code in the
// builder. The original main-site file digest binds all fields, markup and RSC.
export function restoreFeed(raw, route, index) {
  const row = index.get(route);
  if (!row && !raw.includes('<template data-hrw-feed-v1=')) return raw;
  const match = tag.exec(raw);
  if (!row || !match || !routePattern.test(route) || match[1].length > 1400000)
    throw new Error('Incomplete Feed archive');
  const [statement, history, release] = row.counts;
  const counts = JSON.stringify(JSON.stringify({ statement, history, release })).slice(1, -1);
  const inflated = inflateRawSync(Buffer.from(match[1], 'base64'), { maxOutputLength: 1_000_000 });
  const data = new TextDecoder('utf-8', { fatal: true }).decode(inflated)
    .replace('__HRW_FEED_COUNTS__', counts).replace('__HRW_FEED_HASH__', row.pageHash);
  const values = JSON.parse(data);
  if (/[<>&\u2028\u2029]/u.test(data) || !Array.isArray(values) || !values.length ||
      !values.every(item => typeof item === 'string' ||
        (Array.isArray(item) && item.length === 2 && item[0] === 3 && typeof item[1] === 'string')))
    throw new Error('Invalid Feed archive data');
  const html = raw.replace('__HRW_FEED_HASH__', row.pageHash)
    .replace(/<!--hrw-feed-v1-([012])-->/g, (_, i) => String(row.counts[i]))
    .replace(tag, () => '<script>for(const chunk of ' + data + batchEnd);
  if (createHash('sha256').update(html).digest('hex') !== row.original)
    throw new Error('Feed archive checksum mismatch');
  return html;
}
