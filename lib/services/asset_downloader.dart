import 'dart:io';

import 'package:enough_mail/enough_mail.dart';
import 'package:http/http.dart' as http;
import 'package:html/parser.dart' as html_parser;
import 'package:path_provider/path_provider.dart';

import '../models.dart';
import 'html_utils.dart';

/// Downloads press kits, attachments and images for emails you're interested in.
class AssetDownloader {
  static const _fileExt = [
    '.zip', '.rar', '.7z', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.mp4', '.mov', '.webm', '.psd', '.tif', '.tiff', '.bmp',
  ];
  static const _imageExt = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff'];
  static const _kitWords = [
    'press kit', 'presskit', 'press-kit', 'press_kit', 'media kit', 'mediakit', 'media-kit', 'press assets', 'press materials',
    'media assets', 'assets', 'screenshots', 'screens', 'key art', 'keyart', 'logos', 'b-roll', 'broll', 'dopresskit',
    'impress.games', 'download images', 'hi-res', 'high res', 'high-res', 'gallery', 'artwork', 'trailer download',
  ];
  static const _hostHints = [
    'dropbox.com', 'drive.google.com', 'wetransfer.com', 'we.tl', 'box.com', 'mega.nz', '1drv.ms', 'onedrive.live.com',
    'sharepoint.com', 'presskit', 'impress.games', 'frontify', 'brandfolder', 'imgur.com', 'flickr.com',
  ];
  static const _blocked = [
    'unsubscribe', 'privacy', 'mailto:', 'manage-preferences', 'list-manage.com/profile', 'optout', 'opt-out', 'youtube.com/channel',
  ];
  static const _socialHosts = [
    'twitter.com', 'x.com', 'facebook.com', 'instagram.com', 'tiktok.com', 'linkedin.com', 'discord.gg', 'discord.com', 'threads.net', 'bsky.app',
  ];

  static bool _isSocial(String url) {
    final host = Uri.tryParse(url)?.host.toLowerCase() ?? '';
    return _socialHosts.any((h) => host == h || host.endsWith('.$h'));
  }

  static bool _isFileUrl(String u) {
    final path = Uri.tryParse(u)?.path.toLowerCase() ?? '';
    return _fileExt.any(path.endsWith);
  }

  /// Picks the links in an email that most likely lead to press kits / assets.
  static List<String> pickPressKitLinks(List<FoundLink> links) {
    final scored = <(String, int)>[];
    for (final l in links) {
      final u = l.url.toLowerCase();
      final t = l.text.toLowerCase();
      if (_blocked.any(u.contains) || _isSocial(u)) continue;
      var s = 0;
      if (_kitWords.any(t.contains)) s += 5;
      if (_kitWords.any((w) => u.contains(w.replaceAll(' ', '')))) s += 4;
      if (_hostHints.any(u.contains)) s += 3;
      if (_isFileUrl(u)) s += 3;
      if (s >= 3) scored.add((l.url, s));
    }
    scored.sort((a, b) => b.$2.compareTo(a.$2));
    return scored.map((e) => e.$1).take(15).toList();
  }

  static String sanitize(String s, {int max = 80}) {
    var r = s.replaceAll(RegExp(r'[<>:"/\\|?*\x00-\x1F]'), '_').replaceAll(RegExp(r'\s+'), ' ').trim();
    r = r.replaceAll(RegExp(r'[. ]+$'), '');
    if (r.isEmpty) r = 'file';
    return r.length > max ? r.substring(0, max).trim() : r;
  }

  static Future<Directory> rootFolder(String? override) async {
    if (override != null && override.isNotEmpty) {
      final d = Directory(override);
      await d.create(recursive: true);
      return d;
    }
    if (Platform.isAndroid) {
      // Public Downloads so you can find kits in any file manager / gallery.
      final pub = Directory('/storage/emulated/0/Download/BreezeMail');
      try {
        await pub.create(recursive: true);
        final probe = File('${pub.path}/.probe');
        await probe.writeAsString('ok');
        await probe.delete();
        return pub;
      } catch (_) {
        final ext = await getExternalStorageDirectory();
        final d = Directory('${(ext ?? await getApplicationDocumentsDirectory()).path}/BreezeMail');
        await d.create(recursive: true);
        return d;
      }
    }
    final dl = await getDownloadsDirectory() ?? await getApplicationDocumentsDirectory();
    final d = Directory('${dl.path}${Platform.pathSeparator}BreezeMail');
    await d.create(recursive: true);
    return d;
  }

  final _client = http.Client();

  /// Downloads everything useful for [item]. [full] is the complete MIME message.
  Future<({String folder, List<String> files, List<String> manualLinks})> download(
    MailItem item,
    MimeMessage? full, {
    String? rootOverride,
    void Function(String)? onProgress,
  }) async {
    final root = await rootFolder(rootOverride);
    final d = item.date;
    final stamp = '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
    final folder = Directory('${root.path}${Platform.pathSeparator}${sanitize('$stamp ${item.sender} - ${item.subject}', max: 110)}');
    await folder.create(recursive: true);
    final saved = <String>[];
    final manual = <String>[];
    final used = <String>{};

    Future<String> uniquePath(String name) async {
      var base = sanitize(name, max: 120);
      var candidate = base;
      var i = 1;
      while (used.contains(candidate.toLowerCase()) || await File('${folder.path}${Platform.pathSeparator}$candidate').exists()) {
        final dot = base.lastIndexOf('.');
        candidate = dot > 0 ? '${base.substring(0, dot)} ($i)${base.substring(dot)}' : '$base ($i)';
        i++;
      }
      used.add(candidate.toLowerCase());
      return '${folder.path}${Platform.pathSeparator}$candidate';
    }

    // 1) Attachments + inline images inside the email itself.
    if (full != null) {
      for (final part in full.allPartsFlat) {
        final mt = part.mediaType;
        final name = part.decodeFileName();
        final isImage = mt.isImage;
        final isText = mt.text.startsWith('text/') || mt.text.startsWith('multipart/');
        if (name == null && !isImage) continue;
        if (name == null && isText) continue;
        final bytes = part.decodeContentBinary();
        if (bytes == null || bytes.isEmpty) continue;
        if (name == null && bytes.length < 15000) continue; // tiny inline logos/signatures
        final ext = isImage ? '.${mt.text.split('/').last.split(';').first.replaceAll('jpeg', 'jpg')}' : '';
        final fname = name ?? 'inline-image-${saved.length + 1}${ext.length > 1 ? ext : '.img'}';
        onProgress?.call('Saving $fname');
        final p = await uniquePath(fname);
        await File(p).writeAsBytes(bytes);
        saved.add(p);
      }
    }

    // 2) Press kit links.
    final html = item.bodyHtml;
    final extracted = extractLinks(html, item.bodyText);
    final kitLinks = item.pressKitLinks.isNotEmpty ? item.pressKitLinks : pickPressKitLinks(extracted.links);
    for (final link in kitLinks) {
      onProgress?.call('Fetching ${Uri.tryParse(link)?.host ?? link}');
      final ok = await _fetchLink(link, uniquePath, saved);
      if (!ok) manual.add(link);
    }

    // 3) Large images embedded remotely in the email body (hero shots, key art).
    var imgCount = 0;
    for (final src in extracted.images) {
      if (imgCount >= 25) break;
      final p = await _downloadFile(src, uniquePath, minBytes: 25000, imagesOnly: true);
      if (p != null) {
        saved.add(p);
        imgCount++;
      }
    }

    // 4) A small index file so nothing gets lost.
    final index = StringBuffer()
      ..writeln('BreezeMail download')
      ..writeln('From: ${item.fromName} <${item.fromEmail}>')
      ..writeln('Subject: ${item.subject}')
      ..writeln('Date: ${item.date}')
      ..writeln('Category: ${item.category.label}')
      ..writeln()
      ..writeln('Press kit / asset links:')
      ..writeAll(kitLinks.map((l) => '  $l\n'))
      ..writeln()
      ..writeln(manual.isEmpty ? '' : 'These links need opening in a browser (could not auto-download):')
      ..writeAll(manual.map((l) => '  $l\n'))
      ..writeln()
      ..writeln('---- Email text ----')
      ..writeln(item.bodyText);
    final idx = File('${folder.path}${Platform.pathSeparator}_email.txt');
    await idx.writeAsString(index.toString());

    return (folder: folder.path, files: saved, manualLinks: manual);
  }

  /// Rewrites well-known share links into direct-download links.
  static String directUrl(String url) {
    final u = Uri.tryParse(url);
    if (u == null) return url;
    final host = u.host.toLowerCase();
    if (host.contains('dropbox.com')) {
      final q = Map<String, String>.from(u.queryParameters)..['dl'] = '1';
      return u.replace(queryParameters: q).toString();
    }
    if (host == 'drive.google.com') {
      final m = RegExp(r'/file/d/([^/]+)').firstMatch(u.path);
      final id = m?.group(1) ?? u.queryParameters['id'];
      if (id != null && !u.path.contains('/folders/')) {
        return 'https://drive.usercontent.google.com/download?id=$id&export=download&confirm=t';
      }
    }
    if (host.contains('1drv.ms') || host.contains('onedrive.live.com')) {
      final q = Map<String, String>.from(u.queryParameters)..['download'] = '1';
      return u.replace(queryParameters: q).toString();
    }
    return url;
  }

  Future<bool> _fetchLink(String link, Future<String> Function(String) uniquePath, List<String> saved) async {
    final url = directUrl(link);
    try {
      final req = http.Request('GET', Uri.parse(url))
        ..followRedirects = true
        ..maxRedirects = 10
        ..headers['User-Agent'] = 'Mozilla/5.0 (BreezeMail)';
      final res = await _client.send(req).timeout(const Duration(seconds: 60));
      if (res.statusCode >= 400) {
        await res.stream.drain<void>();
        return false;
      }
      final type = res.headers['content-type']?.toLowerCase() ?? '';
      if (type.contains('text/html')) {
        // A press kit web page: scrape it for images and archives.
        final body = await res.stream.bytesToString();
        return await _scrapePage(res.request?.url ?? Uri.parse(url), body, uniquePath, saved);
      }
      final name = _fileNameFrom(res, url);
      final p = await uniquePath(name);
      final sink = File(p).openWrite();
      await res.stream.pipe(sink);
      saved.add(p);
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> _scrapePage(Uri base, String body, Future<String> Function(String) uniquePath, List<String> saved) async {
    final doc = html_parser.parse(body);
    final targets = <String>{};
    for (final a in doc.querySelectorAll('a[href]')) {
      final href = base.resolve(a.attributes['href']!.trim()).toString();
      if (_isFileUrl(href)) targets.add(href);
    }
    for (final img in doc.querySelectorAll('img')) {
      final src = img.attributes['data-src'] ?? img.attributes['src'];
      if (src == null || src.startsWith('data:')) continue;
      targets.add(base.resolve(src.trim()).toString());
    }
    var got = 0;
    for (final t in targets.take(60)) {
      final p = await _downloadFile(t, uniquePath, minBytes: 20000, imagesOnly: false);
      if (p != null) {
        saved.add(p);
        got++;
      }
    }
    return got > 0;
  }

  Future<String?> _downloadFile(String url, Future<String> Function(String) uniquePath,
      {int minBytes = 0, bool imagesOnly = false}) async {
    try {
      final res = await _client.get(Uri.parse(directUrl(url)), headers: {'User-Agent': 'Mozilla/5.0 (BreezeMail)'}).timeout(const Duration(seconds: 90));
      if (res.statusCode >= 400) return null;
      final type = res.headers['content-type']?.toLowerCase() ?? '';
      if (type.contains('text/html')) return null;
      if (imagesOnly && !type.startsWith('image/')) return null;
      if (res.bodyBytes.length < minBytes) return null;
      var name = _nameFromUrl(url);
      if (!name.contains('.') && type.startsWith('image/')) name = '$name.${type.split('/').last.split(';').first.replaceAll('jpeg', 'jpg')}';
      final p = await uniquePath(name);
      await File(p).writeAsBytes(res.bodyBytes);
      return p;
    } catch (_) {
      return null;
    }
  }

  static String _nameFromUrl(String url) {
    final u = Uri.tryParse(url);
    final seg = u?.pathSegments.where((s) => s.isNotEmpty).lastOrNull ?? 'download';
    return Uri.decodeComponent(seg);
  }

  static String _fileNameFrom(http.StreamedResponse res, String url) {
    final cd = res.headers['content-disposition'];
    if (cd != null) {
      final star = RegExp(r"filename\*=(?:UTF-8'')?([^;]+)", caseSensitive: false).firstMatch(cd);
      if (star != null) return Uri.decodeComponent(star.group(1)!.replaceAll('"', '').trim());
      final m = RegExp(r'filename="?([^";]+)"?', caseSensitive: false).firstMatch(cd);
      if (m != null) return m.group(1)!.trim();
    }
    var name = _nameFromUrl(res.request?.url.toString() ?? url);
    if (!name.contains('.')) {
      final type = res.headers['content-type'] ?? '';
      if (type.contains('zip')) name = '$name.zip';
      if (type.startsWith('image/')) name = '$name.${type.split('/').last.split(';').first}';
      if (type.contains('pdf')) name = '$name.pdf';
    }
    return name;
  }

  static bool isImagePath(String p) => _imageExt.any(p.toLowerCase().endsWith);
}
