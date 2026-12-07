import 'dart:convert';

import 'package:http/http.dart' as http;

import 'html_utils.dart';

/// Pulls a handful of real posts by the author from their site so the AI
/// writer can match their voice. Tries the WordPress REST API first, then RSS.
class StyleSampler {
  static Future<List<String>> fetch({required String feedUrl, required String author, int max = 4}) async {
    final base = Uri.parse(feedUrl);
    final origin = '${base.scheme}://${base.host}';
    final out = <String>[];
    try {
      final users = await http
          .get(Uri.parse('$origin/wp-json/wp/v2/users?search=${Uri.encodeQueryComponent(author.split(' ').first)}'))
          .timeout(const Duration(seconds: 20));
      if (users.statusCode == 200) {
        final list = jsonDecode(users.body) as List;
        final match = list.cast<Map<String, dynamic>>().firstWhere(
              (u) => (u['name'] as String? ?? '').toLowerCase().contains(author.toLowerCase().split(' ').last),
              orElse: () => list.isNotEmpty ? list.first as Map<String, dynamic> : <String, dynamic>{},
            );
        final id = match['id'];
        if (id != null) {
          final posts = await http
              .get(Uri.parse('$origin/wp-json/wp/v2/posts?author=$id&per_page=${max + 2}&_fields=title,content'))
              .timeout(const Duration(seconds: 30));
          if (posts.statusCode == 200) {
            for (final p in (jsonDecode(posts.body) as List).cast<Map<String, dynamic>>()) {
              final title = htmlToText(p['title']?['rendered'] as String? ?? '');
              final body = htmlToText(p['content']?['rendered'] as String? ?? '');
              if (body.length > 400) out.add(_trim('$title\n\n$body'));
              if (out.length >= max) return out;
            }
          }
        }
      }
    } catch (_) {}

    try {
      final res = await http.get(base).timeout(const Duration(seconds: 30));
      if (res.statusCode == 200) {
        final items = RegExp(r'<item>([\s\S]*?)</item>').allMatches(res.body);
        for (final m in items) {
          final item = m.group(1)!;
          final creator = _tag(item, 'dc:creator');
          if (author.isNotEmpty && !creator.toLowerCase().contains(author.toLowerCase().split(' ').last)) continue;
          final title = htmlToText(_tag(item, 'title'));
          final content = _tag(item, 'content:encoded');
          final body = htmlToText(content.isNotEmpty ? content : _tag(item, 'description'));
          if (body.length > 400) out.add(_trim('$title\n\n$body'));
          if (out.length >= max) break;
        }
      }
    } catch (_) {}
    return out;
  }

  static String _tag(String xml, String tag) {
    final m = RegExp('<$tag[^>]*>([\\s\\S]*?)</$tag>').firstMatch(xml);
    var v = m?.group(1) ?? '';
    v = v.replaceAll('<![CDATA[', '').replaceAll(']]>', '');
    return v.trim();
  }

  static String _trim(String s) => s.length > 7000 ? '${s.substring(0, 7000)}…' : s;
}
