// Compare complete trees, not a paginated or truncated changed-file list.
// Descend only into shared directories that contain a VPS subtree.
export async function sameRootInput(previous, next, tree) {
  const ignored = new Set(['vps', 'vps.html', 'vps-assets', '_next/static/vps-catalog']);
  async function compare(left, right, prefix) {
    if (left === right) return true;
    const [a, b] = await Promise.all([tree(left), tree(right)]);
    if (a.truncated !== false || b.truncated !== false || !Array.isArray(a.tree) || !Array.isArray(b.tree)) return false;
    const index = entries => new Map(entries.map(e => [prefix + e.path, e]));
    const before = index(a.tree), after = index(b.tree);
    for (const path of new Set([...before.keys(), ...after.keys()])) {
      if (ignored.has(path)) continue;
      const old = before.get(path), current = after.get(path);
      if (!old || !current || old.type !== current.type || old.mode !== current.mode) return false;
      if (old.sha === current.sha) continue;
      if (old.type !== 'tree' || !['_next', '_next/static'].includes(path)) return false;
      if (!await compare(old.sha, current.sha, path + '/')) return false;
    }
    return true;
  }
  return compare(previous, next, '');
}
