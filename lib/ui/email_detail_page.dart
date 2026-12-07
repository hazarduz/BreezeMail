import 'dart:io';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:open_filex/open_filex.dart';
import 'package:url_launcher/url_launcher.dart';

import '../main.dart';
import '../models.dart';
import '../services/asset_downloader.dart';
import 'article_view.dart';
import 'theme.dart';
import 'widgets.dart';

class EmailDetailPage extends StatelessWidget {
  const EmailDetailPage({super.key, required this.mailKey});
  final String mailKey;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(),
        body: EmailDetailView(mailKey: mailKey),
      );
}

class EmailDetailView extends StatelessWidget {
  const EmailDetailView({super.key, required this.mailKey, this.embedded = false});
  final String mailKey;
  final bool embedded;

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final t = Theme.of(context);
    final m = state.mails.where((x) => x.key == mailKey).firstOrNull;
    if (m == null) return const EmptyState(icon: Icons.mail_outline, title: 'Email not found', message: 'It may have been removed.');
    final busy = state.busy[m.key];
    final article = state.articleFor(m);
    final account = state.accountFor(m);

    Future<void> run(Future<String?> Function() action, String success) async {
      final messenger = ScaffoldMessenger.of(context);
      final err = await action();
      messenger.showSnackBar(SnackBar(content: Text(err ?? success)));
    }

    return ListView(
      padding: EdgeInsets.fromLTRB(20, embedded ? 24 : 4, 20, 40),
      children: [
        Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 860),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                PopupMenuButton<MailCategory>(
                  tooltip: 'Change topic',
                  onSelected: (c) => state.setCategory(m, c),
                  itemBuilder: (_) => [
                    for (final c in MailCategory.values)
                      PopupMenuItem(value: c, child: Row(children: [Icon(BreezeTheme.categoryIcon(c), color: BreezeTheme.categoryColor(c), size: 18), const SizedBox(width: 10), Text(c.label)])),
                  ],
                  child: Row(mainAxisSize: MainAxisSize.min, children: [CategoryChip(m.category), const Icon(Icons.arrow_drop_down_rounded)]),
                ),
                const Spacer(),
                if (m.isSeenOnServer)
                  Chip(
                    avatar: const Icon(Icons.mark_email_read_outlined, size: 16),
                    label: const Text('Read'),
                    visualDensity: VisualDensity.compact,
                    side: BorderSide.none,
                    backgroundColor: t.colorScheme.surfaceContainerHighest,
                  ),
              ]),
              const SizedBox(height: 14),
              SelectableText(m.subject, style: t.textTheme.headlineSmall?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.3)),
              const SizedBox(height: 16),
              Row(children: [
                SenderAvatar(name: m.sender, seed: m.senderDomain, size: 46),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(m.sender, style: t.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                    SelectableText(m.fromEmail, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                  ]),
                ),
                Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                  Text(DateFormat('d MMM yyyy, HH:mm').format(m.date), style: t.textTheme.labelMedium),
                  if (account != null) Text(account.label, style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ]),
              ]),
              const SizedBox(height: 20),
              _actions(context, m, busy, article != null, run),
              if (busy != null) ...[
                const SizedBox(height: 14),
                LinearProgressIndicator(borderRadius: BorderRadius.circular(8)),
                const SizedBox(height: 6),
                Text(busy, style: t.textTheme.bodySmall),
              ],
              if (article != null) ...[
                const SizedBox(height: 20),
                _articleTeaser(context, article),
              ],
              if (m.downloadFolder != null) ...[
                const SizedBox(height: 20),
                _downloads(context, m),
              ],
              if (m.pressKitLinks.isNotEmpty || m.attachmentNames.isNotEmpty) ...[
                const SizedBox(height: 20),
                SectionCard(
                  title: 'Assets found in this email',
                  icon: Icons.folder_zip_outlined,
                  children: [
                    for (final a in m.attachmentNames)
                      ListTile(contentPadding: EdgeInsets.zero, dense: true, leading: const Icon(Icons.attach_file_rounded), title: Text(a)),
                    for (final l in m.pressKitLinks)
                      ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        leading: const Icon(Icons.link_rounded),
                        title: Text(Uri.tryParse(l)?.host ?? l, maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text(l, maxLines: 1, overflow: TextOverflow.ellipsis),
                        trailing: const Icon(Icons.open_in_new_rounded, size: 18),
                        onTap: () => launchUrl(Uri.parse(l), mode: LaunchMode.externalApplication),
                      ),
                  ],
                ),
              ],
              const SizedBox(height: 20),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(20),
                  child: SelectableText(m.bodyText, style: t.textTheme.bodyMedium?.copyWith(height: 1.55)),
                ),
              ),
            ]),
          ),
        ),
      ],
    );
  }

  Widget _actions(BuildContext context, MailItem m, String? busy, bool hasArticle,
      Future<void> Function(Future<String?> Function(), String) run) {
    final state = AppScope.of(context);
    final isBusy = busy != null;
    return Wrap(spacing: 10, runSpacing: 10, children: [
      FilledButton.icon(
        onPressed: isBusy
            ? null
            : () => run(() => state.pickUp(m), 'Picked up! Claude is writing your draft (see Articles).'),
        icon: const Icon(Icons.auto_awesome),
        label: Text(hasArticle ? 'Rewrite article' : 'Pick up & write'),
      ),
      FilledButton.tonalIcon(
        onPressed: isBusy ? null : () => run(() => state.markInterested(m), 'Marked as read and press kit downloaded.'),
        icon: const Icon(Icons.download_rounded),
        label: Text(m.downloadFolder == null ? "I'm interested" : 'Download again'),
      ),
      if (m.status != MailStatus.dismissed)
        OutlinedButton.icon(
          onPressed: isBusy ? null : () => state.dismiss(m),
          icon: const Icon(Icons.archive_outlined),
          label: const Text('Dismiss'),
        )
      else
        OutlinedButton.icon(onPressed: () => state.restore(m), icon: const Icon(Icons.unarchive_outlined), label: const Text('Restore')),
    ]);
  }

  Widget _articleTeaser(BuildContext context, Article a) {
    final t = Theme.of(context);
    return Container(
      decoration: BoxDecoration(borderRadius: BorderRadius.circular(20), gradient: BreezeTheme.brandGradient),
      padding: const EdgeInsets.all(1.5),
      child: Material(
        color: t.cardTheme.color,
        borderRadius: BorderRadius.circular(19),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ArticlePage(articleId: a.id))),
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Row(children: [
              const Icon(Icons.auto_awesome, color: Color(0xFF7B61FF)),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(
                      switch (a.state) {
                        ArticleState.writing => 'Writing your article…',
                        ArticleState.failed => 'Article failed',
                        ArticleState.ready => 'Your draft article',
                      },
                      style: t.textTheme.labelLarge?.copyWith(color: t.colorScheme.primary)),
                  const SizedBox(height: 2),
                  Text(a.title, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700)),
                ]),
              ),
              if (a.state == ArticleState.writing)
                const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
              else
                const Icon(Icons.chevron_right_rounded),
            ]),
          ),
        ),
      ),
    );
  }

  Widget _downloads(BuildContext context, MailItem m) {
    final images = m.downloadedFiles.where(AssetDownloader.isImagePath).toList();
    final others = m.downloadedFiles.where((f) => !AssetDownloader.isImagePath(f)).toList();
    return SectionCard(
      title: 'Saved to your device',
      icon: Icons.download_done_rounded,
      trailing: TextButton.icon(
        onPressed: () => OpenFilex.open(m.downloadFolder!),
        icon: const Icon(Icons.folder_open_rounded, size: 18),
        label: const Text('Open folder'),
      ),
      children: [
        SelectableText(m.downloadFolder!, style: Theme.of(context).textTheme.bodySmall),
        if (m.downloadedFiles.isEmpty)
          const Padding(
            padding: EdgeInsets.only(top: 8),
            child: Text('No downloadable files were found. Links that need a browser are listed in _email.txt in that folder.'),
          ),
        if (images.isNotEmpty) ...[
          const SizedBox(height: 12),
          GridView.builder(
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            itemCount: images.length,
            gridDelegate: const SliverGridDelegateWithMaxCrossAxisExtent(maxCrossAxisExtent: 180, mainAxisSpacing: 8, crossAxisSpacing: 8, childAspectRatio: 16 / 10),
            itemBuilder: (_, i) => ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: InkWell(
                onTap: () => OpenFilex.open(images[i]),
                child: Image.file(File(images[i]), fit: BoxFit.cover, cacheWidth: 400, errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined)),
              ),
            ),
          ),
        ],
        for (final f in others)
          ListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            leading: Icon(f.toLowerCase().endsWith('.zip') ? Icons.folder_zip_rounded : Icons.insert_drive_file_outlined),
            title: Text(f.split(Platform.pathSeparator).last),
            onTap: () => OpenFilex.open(f),
          ),
      ],
    );
  }
}
