// Compare the installed parser with a candidate that already passed the full,
// unmodified catalog check. Do not change the snapshot to fit a client limit.
import 'dart:io';

import 'package:huarunwin/data/html_parser.dart' as candidate;
import 'package:huarunwin/released/html_parser.dart' as released;

void main(List<String> args) {
  String read(String file) =>
      File('${args.single}/$file.html').readAsStringSync();
  final old = released.SiteHtmlParser();
  final current = candidate.SiteHtmlParser();
  final source = read('index');
  final before = old.catalog(source);
  final after = current.catalog(source);
  if (before.length != after.length) throw StateError('Card count mismatch');
  var missing = 0;
  for (final (i, app) in before.indexed) {
    final next = after[i];
    if (app.key != next.key ||
        app.url != next.url ||
        app.name != next.name ||
        app.catalogUpdatedAt != next.catalogUpdatedAt) {
      throw StateError('Card mismatch at $i');
    }
    final path = '${app.type.route}/${app.id}';
    final detail = old.detail(read(path), app).app;
    if (detail.key != app.key ||
        detail.name != app.name ||
        (app.icon != null && detail.icon == null)) {
      throw StateError('Detail mismatch: ${app.key}');
    }
    if (!app.type.hasAppPage || app.withdrawn) continue;
    final html = read('$path/releases');
    final full = current.releases(html, next);
    final parsed = old.releases(html, app);
    if (parsed.length != full.length) {
      if (parsed.length != 10 || full.length <= 10) {
        throw StateError('Unexpected release count: ${app.key}');
      }
      missing += full.length - parsed.length;
      stdout.writeln(
        '::warning::v0.9.1 only reads 10 of ${full.length} releases for ${app.key}',
      );
    }
    for (final (j, release) in parsed.indexed) {
      final row = full[j];
      if (release.page != row.page ||
          release.tag != row.tag ||
          release.assets.length != row.assets.length) {
        throw StateError('Release mismatch: ${app.key}');
      }
      for (final (k, asset) in release.assets.indexed) {
        final other = row.assets[k];
        if (asset.url != other.url ||
            asset.sha256 != other.sha256 ||
            asset.label != other.label) {
          throw StateError('Asset mismatch: ${app.key}');
        }
      }
    }
  }
  File(Platform.environment['GITHUB_STEP_SUMMARY']!).writeAsStringSync(
    'v0.9.1 checked ${before.length} entries. Missing releases due to its 10-row limit: $missing.\n',
    mode: FileMode.append,
  );
}
