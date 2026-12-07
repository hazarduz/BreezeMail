import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:markdown_widget/markdown_widget.dart';

import '../main.dart';
import '../models.dart';
import 'email_detail_page.dart';
import 'widgets.dart';

class ArticlePage extends StatefulWidget {
  const ArticlePage({super.key, required this.articleId});
  final String articleId;

  @override
  State<ArticlePage> createState() => _ArticlePageState();
}

class _ArticlePageState extends State<ArticlePage> {
  bool _editing = false;
  final _title = TextEditingController();
  final _body = TextEditingController();

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final t = Theme.of(context);
    final a = state.articles.where((x) => x.id == widget.articleId).firstOrNull;
    if (a == null) return const Scaffold(body: EmptyState(icon: Icons.article_outlined, title: 'Article deleted', message: ''));
    final mail = state.mails.where((m) => m.key == a.mailKey).firstOrNull;
    final writing = a.state == ArticleState.writing;
    final dark = t.brightness == Brightness.dark;

    return Scaffold(
      appBar: AppBar(
        title: Text(writing ? 'Writing…' : 'Draft article'),
        actions: [
          if (!writing && !_editing)
            IconButton(
              tooltip: 'Edit',
              icon: const Icon(Icons.edit_outlined),
              onPressed: () => setState(() {
                _title.text = a.title;
                _body.text = a.body;
                _editing = true;
              }),
            ),
          if (_editing)
            IconButton(
              tooltip: 'Save',
              icon: const Icon(Icons.check_rounded),
              onPressed: () {
                state.updateArticle(a, title: _title.text, body: _body.text);
                setState(() => _editing = false);
              },
            ),
          PopupMenuButton<String>(
            onSelected: (v) async {
              final messenger = ScaffoldMessenger.of(context);
              final nav = Navigator.of(context);
              switch (v) {
                case 'copy_md':
                  await Clipboard.setData(ClipboardData(text: '# ${a.title}\n\n${a.body}'));
                  messenger.showSnackBar(const SnackBar(content: Text('Copied as Markdown')));
                case 'copy_txt':
                  final plain = a.body.replaceAll(RegExp(r'\*\*|__|^#+\s*', multiLine: true), '').replaceAll(RegExp(r'^\s*[-*]\s', multiLine: true), '• ');
                  await Clipboard.setData(ClipboardData(text: '${a.title}\n\n$plain'));
                  messenger.showSnackBar(const SnackBar(content: Text('Copied as plain text')));
                case 'regen':
                  if (mail != null) state.writeArticle(mail);
                case 'email':
                  if (mail != null) nav.push(MaterialPageRoute(builder: (_) => EmailDetailPage(mailKey: mail.key)));
                case 'delete':
                  state.deleteArticle(a);
                  nav.pop();
              }
            },
            itemBuilder: (_) => [
              const PopupMenuItem(value: 'copy_md', child: ListTile(leading: Icon(Icons.copy_rounded), title: Text('Copy as Markdown'))),
              const PopupMenuItem(value: 'copy_txt', child: ListTile(leading: Icon(Icons.notes_rounded), title: Text('Copy as plain text'))),
              if (mail != null && !writing)
                const PopupMenuItem(value: 'regen', child: ListTile(leading: Icon(Icons.refresh_rounded), title: Text('Regenerate'))),
              if (mail != null) const PopupMenuItem(value: 'email', child: ListTile(leading: Icon(Icons.mail_outline), title: Text('View source email'))),
              const PopupMenuItem(value: 'delete', child: ListTile(leading: Icon(Icons.delete_outline), title: Text('Delete'))),
            ],
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(20, 8, 20, 48),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                if (writing) ...[LinearProgressIndicator(borderRadius: BorderRadius.circular(8)), const SizedBox(height: 16)],
                if (a.state == ArticleState.failed)
                  Card(
                    color: t.colorScheme.errorContainer,
                    child: ListTile(
                      leading: Icon(Icons.error_outline, color: t.colorScheme.onErrorContainer),
                      title: Text(a.error ?? 'Something went wrong', style: TextStyle(color: t.colorScheme.onErrorContainer)),
                      trailing: mail == null ? null : TextButton(onPressed: () => state.writeArticle(mail), child: const Text('Retry')),
                    ),
                  ),
                const SizedBox(height: 8),
                if (_editing) ...[
                  TextField(controller: _title, style: t.textTheme.headlineSmall, decoration: const InputDecoration(labelText: 'Headline')),
                  const SizedBox(height: 12),
                  TextField(controller: _body, maxLines: null, minLines: 20, decoration: const InputDecoration(labelText: 'Body (Markdown)')),
                ] else ...[
                  SelectableText(a.title, style: t.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.5)),
                  const SizedBox(height: 6),
                  Text('By ${state.settings.authorName} · draft', style: t.textTheme.labelLarge?.copyWith(color: t.colorScheme.primary)),
                  const SizedBox(height: 18),
                  MarkdownBlock(
                    data: a.body.isEmpty && writing ? '_Thinking about the angle…_' : a.body,
                    selectable: true,
                    config: dark ? MarkdownConfig.darkConfig : MarkdownConfig.defaultConfig,
                  ),
                ],
              ]),
            ),
          ),
        ],
      ),
    );
  }
}
