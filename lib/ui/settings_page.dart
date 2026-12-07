import 'package:flutter/material.dart';
import 'package:package_info_plus/package_info_plus.dart';

import '../main.dart';
import '../services/asset_downloader.dart';
import '../services/storage.dart';
import 'home_shell.dart';
import 'widgets.dart';

class SettingsPage extends StatefulWidget {
  const SettingsPage({super.key});

  @override
  State<SettingsPage> createState() => _SettingsPageState();
}

class _SettingsPageState extends State<SettingsPage> {
  final _apiKey = TextEditingController();
  final _ghToken = TextEditingController();
  bool _hasApiKey = false;
  bool _hasGhToken = false;
  bool _fetchingSamples = false;
  String _version = '';
  String _downloadRoot = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) async {
      final s = AppScope.read(context);
      final k = await s.storage.readSecret(Storage.anthropicKey);
      final g = await s.storage.readSecret(Storage.githubTokenKey);
      final info = await PackageInfo.fromPlatform();
      final root = await AssetDownloader.rootFolder(s.settings.downloadFolderOverride);
      if (!mounted) return;
      setState(() {
        _hasApiKey = k?.isNotEmpty == true;
        _hasGhToken = g?.isNotEmpty == true;
        _version = info.version;
        _downloadRoot = root.path;
      });
    });
  }

  @override
  void dispose() {
    _apiKey.dispose();
    _ghToken.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final s = state.settings;
    final t = Theme.of(context);
    final gap = const SizedBox(height: 16);

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 8, 16, 40),
        children: [
          Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: Column(children: [
                SectionCard(title: 'Appearance', icon: Icons.palette_outlined, children: [
                  SegmentedButton<String>(
                    segments: const [
                      ButtonSegment(value: 'system', label: Text('System'), icon: Icon(Icons.brightness_auto_rounded)),
                      ButtonSegment(value: 'light', label: Text('Light'), icon: Icon(Icons.light_mode_rounded)),
                      ButtonSegment(value: 'dark', label: Text('Dark'), icon: Icon(Icons.dark_mode_rounded)),
                    ],
                    selected: {s.themeMode},
                    onSelectionChanged: (v) => state.setThemeMode(v.first),
                  ),
                ]),
                gap,
                SectionCard(title: 'Scanning', icon: Icons.radar_rounded, children: [
                  Text('Look back ${s.daysToScan} days', style: t.textTheme.bodyMedium),
                  Slider(
                    value: s.daysToScan.toDouble(),
                    min: 1,
                    max: 90,
                    divisions: 89,
                    label: '${s.daysToScan} days',
                    onChanged: (v) => state.updateSettings((x) => x.daysToScan = v.round()),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Only unread emails'),
                    subtitle: const Text('Skip anything already read in your inbox'),
                    value: s.unreadOnly,
                    onChanged: (v) => state.updateSettings((x) => x.unreadOnly = v),
                  ),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Max emails per account per scan'),
                    trailing: DropdownButton<int>(
                      value: s.maxPerAccount,
                      items: const [50, 100, 150, 300, 500].map((n) => DropdownMenuItem(value: n, child: Text('$n'))).toList(),
                      onChanged: (v) => state.updateSettings((x) => x.maxPerAccount = v ?? 150),
                    ),
                  ),
                  Text('BreezeMail only ever marks emails as read in your real inbox. Nothing is moved, deleted or sent.',
                      style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant)),
                ]),
                gap,
                SectionCard(title: 'Downloads', icon: Icons.folder_outlined, children: [
                  Text('Press kits and images are saved to:', style: t.textTheme.bodyMedium),
                  const SizedBox(height: 4),
                  SelectableText(_downloadRoot, style: t.textTheme.bodySmall?.copyWith(fontWeight: FontWeight.w600)),
                  const SizedBox(height: 12),
                  TextFormField(
                    initialValue: s.downloadFolderOverride ?? '',
                    decoration: const InputDecoration(labelText: 'Custom folder (optional)', hintText: r'e.g. D:\Press Kits'),
                    onFieldSubmitted: (v) => state.updateSettings((x) => x.downloadFolderOverride = v.trim().isEmpty ? null : v.trim()),
                  ),
                ]),
                gap,
                SectionCard(title: 'AI writer', icon: Icons.auto_awesome, children: [
                  Text(
                    'When you pick up an email, Claude drafts a post in your voice. You need an Anthropic API key '
                    '(console.anthropic.com → API keys). It is stored in your device keystore.',
                    style: t.textTheme.bodySmall?.copyWith(color: t.colorScheme.onSurfaceVariant),
                  ),
                  const SizedBox(height: 12),
                  Row(children: [
                    Expanded(
                      child: TextField(
                        controller: _apiKey,
                        obscureText: true,
                        decoration: InputDecoration(
                          labelText: _hasApiKey ? 'API key saved (enter to replace)' : 'Anthropic API key',
                          prefixIcon: Icon(_hasApiKey ? Icons.verified_rounded : Icons.key_rounded),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton.tonal(
                      onPressed: () async {
                        await state.storage.writeSecret(Storage.anthropicKey, _apiKey.text.trim());
                        setState(() {
                          _hasApiKey = _apiKey.text.trim().isNotEmpty;
                          _apiKey.clear();
                        });
                      },
                      child: const Text('Save'),
                    ),
                  ]),
                  const SizedBox(height: 12),
                  Row(children: [
                    Expanded(
                      child: TextFormField(
                        initialValue: s.authorName,
                        decoration: const InputDecoration(labelText: 'Your name'),
                        onChanged: (v) => state.updateSettings((x) => x.authorName = v),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextFormField(
                        initialValue: s.siteName,
                        decoration: const InputDecoration(labelText: 'Site'),
                        onChanged: (v) => state.updateSettings((x) => x.siteName = v),
                      ),
                    ),
                  ]),
                  const SizedBox(height: 12),
                  TextFormField(
                    initialValue: s.styleFeedUrl,
                    decoration: const InputDecoration(labelText: 'Your site feed (to learn your writing style)'),
                    onChanged: (v) => state.updateSettings((x) => x.styleFeedUrl = v.trim()),
                  ),
                  const SizedBox(height: 10),
                  Row(children: [
                    Expanded(
                      child: Text(
                        s.styleSamples.isEmpty ? 'No style samples yet.' : '${s.styleSamples.length} of your posts loaded as style samples.',
                        style: t.textTheme.bodySmall,
                      ),
                    ),
                    TextButton.icon(
                      onPressed: _fetchingSamples
                          ? null
                          : () async {
                              final messenger = ScaffoldMessenger.of(context);
                              setState(() => _fetchingSamples = true);
                              final n = await state.refreshStyleSamples();
                              setState(() => _fetchingSamples = false);
                              messenger.showSnackBar(SnackBar(
                                  content: Text(n == 0 ? "Couldn't find posts by ${s.authorName} in that feed." : 'Loaded $n posts.')));
                            },
                      icon: _fetchingSamples
                          ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.download_rounded, size: 18),
                      label: const Text('Fetch my posts'),
                    ),
                    if (s.styleSamples.isNotEmpty)
                      TextButton(onPressed: () => _showSamples(context, s.styleSamples), child: const Text('View')),
                  ]),
                  const SizedBox(height: 8),
                  TextFormField(
                    initialValue: s.styleNotes,
                    minLines: 3,
                    maxLines: 8,
                    decoration: const InputDecoration(
                      labelText: 'Extra style notes (optional)',
                      hintText: 'e.g. I always open with a one-line hook, sign off with "Stay nerdy!"',
                      alignLabelWithHint: true,
                    ),
                    onChanged: (v) => state.updateSettings((x) => x.styleNotes = v),
                  ),
                ]),
                gap,
                SectionCard(title: 'Updates', icon: Icons.system_update_rounded, children: [
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text('BreezeMail v$_version'),
                    subtitle: Text('Updates come from github.com/${s.updateRepo}/releases'),
                    trailing: FilledButton.tonal(onPressed: () => checkForUpdates(context), child: const Text('Check now')),
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Check for updates on launch'),
                    value: s.autoCheckUpdates,
                    onChanged: (v) => state.updateSettings((x) => x.autoCheckUpdates = v),
                  ),
                  const SizedBox(height: 8),
                  TextFormField(
                    initialValue: s.updateRepo,
                    decoration: const InputDecoration(labelText: 'GitHub repo (owner/name)'),
                    onChanged: (v) => state.updateSettings((x) => x.updateRepo = v.trim()),
                  ),
                  const SizedBox(height: 12),
                  Row(children: [
                    Expanded(
                      child: TextField(
                        controller: _ghToken,
                        obscureText: true,
                        decoration: InputDecoration(
                          labelText: _hasGhToken ? 'GitHub token saved (enter to replace)' : 'GitHub token (only for private repos)',
                          helperText: 'Fine-grained token with read-only "Contents" access to the repo',
                          prefixIcon: Icon(_hasGhToken ? Icons.verified_rounded : Icons.lock_outline_rounded),
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    FilledButton.tonal(
                      onPressed: () async {
                        await state.storage.writeSecret(Storage.githubTokenKey, _ghToken.text.trim());
                        setState(() {
                          _hasGhToken = _ghToken.text.trim().isNotEmpty;
                          _ghToken.clear();
                        });
                      },
                      child: const Text('Save'),
                    ),
                  ]),
                ]),
              ]),
            ),
          ),
        ],
      ),
    );
  }

  void _showSamples(BuildContext context, List<String> samples) {
    showDialog<void>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Style samples'),
        content: SizedBox(
          width: 600,
          child: ListView.separated(
            shrinkWrap: true,
            itemCount: samples.length,
            separatorBuilder: (_, _) => const Divider(height: 24),
            itemBuilder: (_, i) => Text(samples[i], maxLines: 12, overflow: TextOverflow.ellipsis),
          ),
        ),
        actions: [TextButton(onPressed: () => Navigator.pop(c), child: const Text('Close'))],
      ),
    );
  }
}
