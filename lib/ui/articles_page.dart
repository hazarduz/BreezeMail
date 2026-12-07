import 'package:flutter/material.dart';

import '../main.dart';
import '../models.dart';
import 'article_view.dart';
import 'widgets.dart';

class ArticlesPage extends StatelessWidget {
  const ArticlesPage({super.key});

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final t = Theme.of(context);
    final list = state.articles;
    return Scaffold(
      appBar: AppBar(title: const Text('Articles')),
      body: list.isEmpty
          ? const EmptyState(
              icon: Icons.auto_awesome,
              title: 'No articles yet',
              message: 'Open an email and tap "Pick up & write". BreezeMail marks it read and Claude drafts a post in your voice.',
            )
          : ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              itemCount: list.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final a = list[i];
                final mail = state.mails.where((m) => m.key == a.mailKey).firstOrNull;
                return Card(
                  clipBehavior: Clip.antiAlias,
                  child: InkWell(
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ArticlePage(articleId: a.id))),
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Row(children: [
                        Expanded(
                          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            if (mail != null) ...[CategoryChip(mail.category, dense: true), const SizedBox(height: 8)],
                            Text(a.title, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                            const SizedBox(height: 4),
                            Text(
                              a.state == ArticleState.failed ? (a.error ?? 'Failed') : a.body.replaceAll(RegExp(r'[#*_>`]'), '').replaceAll('\n', ' '),
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: t.textTheme.bodySmall?.copyWith(
                                  color: a.state == ArticleState.failed ? t.colorScheme.error : t.colorScheme.onSurfaceVariant),
                            ),
                            const SizedBox(height: 6),
                            Text('${mail?.sender ?? ''} · ${friendlyDate(a.createdAt)}', style: t.textTheme.labelSmall),
                          ]),
                        ),
                        const SizedBox(width: 12),
                        if (a.state == ArticleState.writing)
                          const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2))
                        else
                          const Icon(Icons.chevron_right_rounded),
                      ]),
                    ),
                  ),
                );
              },
            ),
    );
  }
}
