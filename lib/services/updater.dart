import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:open_filex/open_filex.dart';
import 'package:package_info_plus/package_info_plus.dart';
import 'package:path_provider/path_provider.dart';

/// Semantic version with tolerant parsing ("v0.2.5", "0.2.5+7", "1.2").
class Version implements Comparable<Version> {
  Version(this.major, this.minor, this.patch);
  final int major, minor, patch;

  static Version? tryParse(String s) {
    final m = RegExp(r'(\d+)\.(\d+)(?:\.(\d+))?').firstMatch(s);
    if (m == null) return null;
    return Version(int.parse(m.group(1)!), int.parse(m.group(2)!), int.parse(m.group(3) ?? '0'));
  }

  @override
  int compareTo(Version o) =>
      major != o.major ? major.compareTo(o.major) : minor != o.minor ? minor.compareTo(o.minor) : patch.compareTo(o.patch);
  bool operator >(Version o) => compareTo(o) > 0;
  bool operator <=(Version o) => compareTo(o) <= 0;
  @override
  String toString() => '$major.$minor.$patch';
}

class ReleaseInfo {
  ReleaseInfo({required this.version, required this.tag, required this.name, required this.notes, required this.publishedAt, required this.assets});
  final Version version;
  final String tag;
  final String name;
  final String notes;
  final DateTime? publishedAt;
  final List<Map<String, dynamic>> assets;
}

class UpdateCheck {
  UpdateCheck({required this.current, required this.latest, required this.changes, required this.asset});
  final Version current;
  final ReleaseInfo latest;

  /// Every release newer than the installed one, newest first.
  final List<ReleaseInfo> changes;
  final Map<String, dynamic>? asset;
}

/// Over-the-air updates from GitHub Releases.
class Updater {
  Updater({required this.repo, this.token});
  final String repo;
  final String? token;

  Map<String, String> get _headers => {
        'Accept': 'application/vnd.github+json',
        'User-Agent': 'BreezeMail-Updater',
        if (token != null && token!.isNotEmpty) 'Authorization': 'Bearer $token',
      };

  static Future<Version> currentVersion() async {
    final info = await PackageInfo.fromPlatform();
    return Version.tryParse(info.version) ?? Version(0, 0, 0);
  }

  /// Returns null when already up to date.
  Future<UpdateCheck?> check() async {
    final current = await currentVersion();
    final releases = <ReleaseInfo>[];
    for (var page = 1; page <= 5; page++) {
      final res = await http
          .get(Uri.parse('https://api.github.com/repos/$repo/releases?per_page=100&page=$page'), headers: _headers)
          .timeout(const Duration(seconds: 20));
      if (res.statusCode == 404) {
        throw HttpException('Release repo "$repo" not found. If it is private, add a GitHub token in Settings → Updates.');
      }
      if (res.statusCode != 200) throw HttpException('GitHub returned ${res.statusCode}');
      final list = (jsonDecode(res.body) as List).cast<Map<String, dynamic>>();
      for (final r in list) {
        if (r['draft'] == true || r['prerelease'] == true) continue;
        final v = Version.tryParse(r['tag_name'] as String? ?? '');
        if (v == null) continue;
        releases.add(ReleaseInfo(
          version: v,
          tag: r['tag_name'] as String,
          name: (r['name'] as String?)?.trim().isNotEmpty == true ? r['name'] as String : r['tag_name'] as String,
          notes: (r['body'] as String? ?? '').trim(),
          publishedAt: DateTime.tryParse(r['published_at'] as String? ?? ''),
          assets: (r['assets'] as List? ?? []).cast<Map<String, dynamic>>(),
        ));
      }
      if (list.length < 100) break;
    }
    if (releases.isEmpty) return null;
    releases.sort((a, b) => b.version.compareTo(a.version));
    final latest = releases.first;
    if (!(latest.version > current)) return null;
    final changes = releases.where((r) => r.version > current && r.version <= latest.version).toList();
    return UpdateCheck(current: current, latest: latest, changes: changes, asset: _pickAsset(latest.assets));
  }

  static Map<String, dynamic>? _pickAsset(List<Map<String, dynamic>> assets) {
    bool match(Map<String, dynamic> a, bool Function(String) f) => f((a['name'] as String? ?? '').toLowerCase());
    if (Platform.isAndroid) {
      return assets.where((a) => match(a, (n) => n.endsWith('.apk'))).firstOrNull;
    }
    if (Platform.isWindows) {
      return assets.where((a) => match(a, (n) => n.endsWith('.exe') && n.contains('setup'))).firstOrNull ??
          assets.where((a) => match(a, (n) => n.endsWith('.exe'))).firstOrNull;
    }
    return null;
  }

  /// Downloads the update; [onProgress] receives 0..1 (or null when unknown).
  Future<File> download(Map<String, dynamic> asset, void Function(double?) onProgress) async {
    final client = http.Client();
    try {
      // Use the API asset URL (works for private repos with a token), and follow
      // the redirect to storage manually so the GitHub token isn't leaked to it.
      var uri = Uri.parse(asset['url'] as String);
      var headers = {..._headers, 'Accept': 'application/octet-stream'};
      http.StreamedResponse res;
      var hops = 0;
      while (true) {
        final req = http.Request('GET', uri)
          ..followRedirects = false
          ..headers.addAll(headers);
        res = await client.send(req);
        if (res.isRedirect || (res.statusCode >= 300 && res.statusCode < 400)) {
          final loc = res.headers['location'];
          await res.stream.drain<void>();
          if (loc == null || ++hops > 5) throw const HttpException('Bad redirect while downloading update');
          uri = uri.resolve(loc);
          headers = {'User-Agent': 'BreezeMail-Updater'};
          continue;
        }
        break;
      }
      if (res.statusCode != 200) throw HttpException('Download failed (${res.statusCode})');
      final total = res.contentLength ?? (asset['size'] as int?);
      final dir = Platform.isAndroid ? (await getExternalCacheDirectories())?.firstOrNull ?? await getTemporaryDirectory() : await getTemporaryDirectory();
      final file = File('${dir.path}${Platform.pathSeparator}${asset['name']}');
      final sink = file.openWrite();
      var received = 0;
      await for (final chunk in res.stream) {
        sink.add(chunk);
        received += chunk.length;
        onProgress(total != null && total > 0 ? received / total : null);
      }
      await sink.close();
      return file;
    } finally {
      client.close();
    }
  }

  /// Hands the downloaded package to the OS installer.
  static Future<void> install(File file) async {
    if (Platform.isAndroid) {
      final r = await OpenFilex.open(file.path, type: 'application/vnd.android.package-archive');
      if (r.type != ResultType.done) {
        throw Exception('Could not open the installer: ${r.message}. Allow BreezeMail to "Install unknown apps" in Android settings.');
      }
    } else if (Platform.isWindows) {
      await Process.start(
        file.path,
        ['/SILENT', '/SP-', '/NOCANCEL', '/CLOSEAPPLICATIONS', '/RESTARTAPPLICATIONS'],
        mode: ProcessStartMode.detached,
      );
      exit(0);
    }
  }
}
