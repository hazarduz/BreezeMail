import 'package:flutter/material.dart';

import '../main.dart';
import '../models.dart';
import 'email_detail_page.dart';
import 'theme.dart';
import 'widgets.dart';

enum InboxView { fresh, interested, pickedUp, dismissed }

class InboxPage extends StatefulWidget {
  const InboxPage({super.key});

  @override
  State<InboxPage> createState() => _InboxPageState();
}

class _InboxPageState extends State<InboxPage> {
  MailCategory? _category;
  InboxView _view = InboxView.fresh;
  String _query = '';
  String? _accountId;
  bool _groupBySender = false;
  String? _selectedKey;

  bool _matchesView(MailItem m) => switch (_view) {
        InboxView.fresh => m.status == MailStatus.fresh,
        InboxView.interested => m.status == MailStatus.interested,
        InboxView.pickedUp => m.status == MailStatus.pickedUp,
        InboxView.dismissed => m.status == MailStatus.dismissed,
      };

  Future<void> _scan() async {
    final state = AppScope.read(context);
    final messenger = ScaffoldMessenger.of(context);
    if (state.accounts.isEmpty) {
      messenger.showSnackBar(const SnackBar(content: Text('Add an email account first (Accounts tab).')));
      return;
    }
    final n = await state.scanAll();
    messenger.showSnackBar(SnackBar(
      content: Text(state.errors.isNotEmpty ? state.errors.join('\n') : n == 0 ? 'No new emails.' : 'Found $n new email${n == 1 ? '' : 's'}.'),
    ));
  }

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final t = Theme.of(context);
    final q = _query.toLowerCase();
    final base = state.mails.where((m) =>
        _matchesView(m) &&
        (_accountId == null || m.accountId == _accountId) &&
        (q.isEmpty ||
            m.subject.toLowerCase().contains(q) ||
            m.fromName.toLowerCase().contains(q) ||
            m.fromEmail.toLowerCase().contains(q) ||
            m.bodyText.toLowerCase().contains(q)));
    final counts = <MailCategory, int>{};
    for (final m in base) {
      counts[m.category] = (counts[m.category] ?? 0) + 1;
    }
    final list = base.where((m) => _category == null || m.category == _category).toList();
    if (_groupBySender) {
      list.sort((a, b) {
        final c = a.sender.toLowerCase().compareTo(b.sender.toLowerCase());
        return c != 0 ? c : b.date.compareTo(a.date);
      });
    }

    final width = MediaQuery.sizeOf(context).width;
    final split = width >= 1100;
    final selected = state.mails.where((m) => m.key == _selectedKey).firstOrNull;

    final listPane = CustomScrollView(slivers: [
      SliverToBoxAdapter(child: _header(context, state.scanning, state.scanStatus)),
      SliverToBoxAdapter(child: _filters(context, counts, base.length)),
      if (list.isEmpty)
        SliverFillRemaining(
          hasScrollBody: false,
          child: state.accounts.isEmpty
              ? const EmptyState(
                  icon: Icons.alternate_email_rounded,
                  title: 'Welcome to BreezeMail',
                  message: 'Add your email accounts in the Accounts tab and BreezeMail will sort your PR inbox by topic.')
              : EmptyState(
                  icon: Icons.inbox_rounded,
                  title: _view == InboxView.fresh ? 'All caught up' : 'Nothing here yet',
                  message: _view == InboxView.fresh
                      ? 'Pull to refresh or tap scan to look for new emails.'
                      : 'Emails you act on will show up here.',
                ),
        )
      else
        SliverPadding(
          padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
          sliver: SliverList.separated(
            itemCount: list.length,
            separatorBuilder: (_, i) => _groupBySender && i + 1 < list.length && list[i + 1].sender != list[i].sender
                ? Padding(
                    padding: const EdgeInsets.fromLTRB(6, 18, 0, 8),
                    child: Text(list[i + 1].sender, style: t.textTheme.labelLarge?.copyWith(color: t.colorScheme.primary)),
                  )
                : const SizedBox(height: 10),
            itemBuilder: (context, i) {
              final m = list[i];
              final card = MailCard(
                mail: m,
                selected: split && m.key == _selectedKey,
                busy: state.busy[m.key],
                onTap: () {
                  if (split) {
                    setState(() => _selectedKey = m.key);
                  } else {
                    Navigator.of(context).push(MaterialPageRoute(builder: (_) => EmailDetailPage(mailKey: m.key)));
                  }
                },
              );
              if (i == 0 && _groupBySender) {
                return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Padding(
                    padding: const EdgeInsets.fromLTRB(6, 4, 0, 8),
                    child: Text(m.sender, style: t.textTheme.labelLarge?.copyWith(color: t.colorScheme.primary)),
                  ),
                  card,
                ]);
              }
              return card;
            },
          ),
        ),
    ]);

    final listWithRefresh = RefreshIndicator(onRefresh: _scan, child: listPane);

    return Scaffold(
      body: SafeArea(
        child: split
            ? Row(children: [
                SizedBox(width: 460, child: listWithRefresh),
                const VerticalDivider(width: 1),
                Expanded(
                  child: selected == null
                      ? const EmptyState(icon: Icons.mark_email_unread_outlined, title: 'Pick an email', message: 'Select an email to read it, grab the press kit or write it up.')
                      : EmailDetailView(key: ValueKey(selected.key), mailKey: selected.key, embedded: true),
                ),
              ])
            : listWithRefresh,
      ),
    );
  }

  Widget _header(BuildContext context, bool scanning, String? status) {
    final t = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 18, 16, 8),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(
            child: ShaderMask(
              shaderCallback: (r) => BreezeTheme.brandGradient.createShader(r),
              child: Text('BreezeMail', style: t.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, color: Colors.white, letterSpacing: -0.8)),
            ),
          ),
          IconButton(
            tooltip: _groupBySender ? 'Sort by date' : 'Group by sender',
            onPressed: () => setState(() => _groupBySender = !_groupBySender),
            icon: Icon(_groupBySender ? Icons.people_alt_rounded : Icons.people_alt_outlined),
          ),
          const SizedBox(width: 4),
          FilledButton.icon(
            onPressed: scanning ? null : _scan,
            icon: scanning
                ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                : const Icon(Icons.radar_rounded, size: 20),
            label: Text(scanning ? 'Scanning' : 'Scan'),
          ),
        ]),
        AnimatedSize(
          duration: const Duration(milliseconds: 200),
          child: status == null
              ? const SizedBox(width: double.infinity)
              : Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(status, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ),
        ),
        const SizedBox(height: 12),
        TextField(
          onChanged: (v) => setState(() => _query = v),
          decoration: const InputDecoration(prefixIcon: Icon(Icons.search_rounded), hintText: 'Search sender, subject or content'),
        ),
      ]),
    );
  }

  Widget _filters(BuildContext context, Map<MailCategory, int> counts, int total) {
    final state = AppScope.of(context);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        child: SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SegmentedButton<InboxView>(
            showSelectedIcon: false,
            segments: const [
              ButtonSegment(value: InboxView.fresh, label: Text('New'), icon: Icon(Icons.fiber_new_rounded)),
              ButtonSegment(value: InboxView.interested, label: Text('Interested'), icon: Icon(Icons.download_done_rounded)),
              ButtonSegment(value: InboxView.pickedUp, label: Text('Picked up'), icon: Icon(Icons.auto_awesome)),
              ButtonSegment(value: InboxView.dismissed, label: Text('Dismissed'), icon: Icon(Icons.archive_outlined)),
            ],
            selected: {_view},
            onSelectionChanged: (s) => setState(() => _view = s.first),
          ),
        ),
      ),
      SizedBox(
        height: 48,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          children: [
            if (state.accounts.length > 1)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: PopupMenuButton<String?>(
                  initialValue: _accountId,
                  onSelected: (v) => setState(() => _accountId = v == '' ? null : v),
                  itemBuilder: (_) => [
                    const PopupMenuItem(value: '', child: Text('All accounts')),
                    for (final a in state.accounts) PopupMenuItem(value: a.id, child: Text(a.label)),
                  ],
                  child: Chip(
                    avatar: const Icon(Icons.alternate_email_rounded, size: 16),
                    label: Text(_accountId == null ? 'All accounts' : state.accounts.firstWhere((a) => a.id == _accountId).label),
                  ),
                ),
              ),
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: FilterChip(
                label: Text('All  $total'),
                selected: _category == null,
                onSelected: (_) => setState(() => _category = null),
              ),
            ),
            for (final c in MailCategory.values)
              if ((counts[c] ?? 0) > 0)
                Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: FilterChip(
                    avatar: Icon(BreezeTheme.categoryIcon(c), size: 16, color: BreezeTheme.categoryColor(c)),
                    label: Text('${c.label}  ${counts[c]}'),
                    selected: _category == c,
                    showCheckmark: false,
                    onSelected: (sel) => setState(() => _category = sel ? c : null),
                  ),
                ),
          ],
        ),
      ),
    ]);
  }
}

class MailCard extends StatelessWidget {
  const MailCard({super.key, required this.mail, required this.onTap, this.selected = false, this.busy});
  final MailItem mail;
  final VoidCallback onTap;
  final bool selected;
  final String? busy;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final m = mail;
    return Card(
      color: selected ? t.colorScheme.primaryContainer.withValues(alpha: 0.5) : null,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SenderAvatar(name: m.sender, seed: m.senderDomain),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Expanded(
                    child: Text(m.sender,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: t.textTheme.titleSmall?.copyWith(fontWeight: m.isSeenOnServer ? FontWeight.w500 : FontWeight.w800)),
                  ),
                  Text(friendlyDate(m.date), style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ]),
                const SizedBox(height: 2),
                Text(m.subject, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600)),
                const SizedBox(height: 4),
                Text(m.preview, maxLines: 2, overflow: TextOverflow.ellipsis, style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                const SizedBox(height: 10),
                Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                  CategoryChip(m.category, dense: true),
                  if (m.pressKitLinks.isNotEmpty) _mini(context, Icons.folder_zip_outlined, 'Press kit'),
                  if (m.attachmentNames.isNotEmpty) _mini(context, Icons.attach_file_rounded, '${m.attachmentNames.length}'),
                  if (m.downloadedFiles.isNotEmpty) _mini(context, Icons.download_done_rounded, '${m.downloadedFiles.length} saved'),
                  if (busy != null)
                    Row(mainAxisSize: MainAxisSize.min, children: [
                      const SizedBox(width: 12, height: 12, child: CircularProgressIndicator(strokeWidth: 1.6)),
                      const SizedBox(width: 6),
                      Text(busy!, style: t.textTheme.labelSmall),
                    ]),
                ]),
              ]),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _mini(BuildContext context, IconData icon, String label) {
    final t = Theme.of(context);
    return Row(mainAxisSize: MainAxisSize.min, children: [
      Icon(icon, size: 14, color: t.colorScheme.onSurfaceVariant),
      const SizedBox(width: 3),
      Text(label, style: t.textTheme.labelSmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
    ]);
  }
}
