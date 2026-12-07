import 'package:html/parser.dart' as html_parser;

/// Converts HTML email bodies to readable plain text.
String htmlToText(String html) {
  final doc = html_parser.parse(html);
  doc.querySelectorAll('script,style,head').forEach((e) => e.remove());
  for (final br in doc.querySelectorAll('br')) {
    br.replaceWith(html_parser.parseFragment('\n'));
  }
  for (final el in doc.querySelectorAll('p,div,tr,li,h1,h2,h3,h4,h5,h6')) {
    el.append(html_parser.parseFragment('\n'));
  }
  final text = doc.body?.text ?? doc.documentElement?.text ?? '';
  return text
      .replaceAll(' ', ' ')
      .replaceAll(RegExp(r'[ \t]+'), ' ')
      .replaceAll(RegExp(r'\n\s*\n\s*\n+'), '\n\n')
      .trim();
}

class FoundLink {
  FoundLink(this.url, this.text);
  final String url;
  final String text;
}

/// Pulls every <a href> (with its visible text) and every <img src> from HTML,
/// plus bare URLs from plain text.
({List<FoundLink> links, List<String> images}) extractLinks(String html, String plain) {
  final links = <FoundLink>[];
  final images = <String>[];
  final seen = <String>{};
  if (html.isNotEmpty) {
    final doc = html_parser.parse(html);
    for (final a in doc.querySelectorAll('a[href]')) {
      final href = a.attributes['href']!.trim();
      if (!href.startsWith('http')) continue;
      if (seen.add(href)) links.add(FoundLink(href, a.text.trim()));
    }
    for (final img in doc.querySelectorAll('img[src]')) {
      final src = img.attributes['src']!.trim();
      if (!src.startsWith('http')) continue;
      final w = int.tryParse(img.attributes['width'] ?? '');
      final h = int.tryParse(img.attributes['height'] ?? '');
      if ((w != null && w < 80) || (h != null && h < 80)) continue; // icons, tracking pixels
      if (!images.contains(src)) images.add(src);
    }
  }
  for (final m in RegExp(r'https?://[^\s<>"\)\]]+').allMatches(plain)) {
    final u = m.group(0)!.replaceAll(RegExp(r'[.,;:!?]+$'), '');
    if (seen.add(u)) links.add(FoundLink(u, ''));
  }
  return (links: links, images: images);
}
