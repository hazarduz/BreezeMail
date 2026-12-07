import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:markdown_widget/markdown_widget.dart';

import '../services/updater.dart';
import 'theme.dart';

/// "Update Now / Update Later" with every change since the installed version.
class UpdateDialog extends StatefulWidget {
  const UpdateDialog({super.key, required this.check, required this.repo, this.token});
  final UpdateCheck check;
  final String repo;
  final String? token;

  @override
  State<UpdateDialog> createState() => _UpdateDialogState();
}

class _UpdateDialogState extends State<UpdateDialog> {
  bool _downloading = false;
  double? _progress;
  String? _error;

  Future<void> _updateNow() async {
    final asset = widget.check.asset;
    if (asset == null) {
      setState(() => _error = 'This release has no installer for your platform yet.');
      return;
    }
    setState(() {
      _downloading = true;
      _error = null;
    });
    try {
      final file = await Updater(repo: widget.repo, token: widget.token).download(asset, (p) {
        if (mounted) setState(() => _progress = p);
      });
      await Updater.install(file);
      if (mounted) Navigator.of(context).pop();
    } catch (e) {
      if (mounted) {
        setState(() {
          _downloading = false;
          _error = e.toString();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    final c = widget.check;
    final dark = t.brightness == Brightness.dark;
    return Dialog(
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 560, maxHeight: 680),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Container(
            padding: const EdgeInsets.fromLTRB(24, 24, 24, 20),
            decoration: const BoxDecoration(gradient: BreezeTheme.brandGradient),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Icon(Icons.rocket_launch_rounded, color: Colors.white, size: 30),
              const SizedBox(height: 10),
              Text('A new BreezeMail is here', style: t.textTheme.titleLarge?.copyWith(color: Colors.white, fontWeight: FontWeight.w800)),
              const SizedBox(height: 4),
              Text('v${c.current}  →  v${c.latest.version}   ·   ${c.changes.length} release${c.changes.length == 1 ? '' : 's'} since yours',
                  style: t.textTheme.bodyMedium?.copyWith(color: Colors.white.withValues(alpha: 0.9))),
            ]),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 16, 24, 4),
            child: Text("What's changed since v${c.current}", style: t.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
          ),
          Flexible(
            child: ListView.builder(
              shrinkWrap: true,
              padding: const EdgeInsets.fromLTRB(24, 4, 24, 8),
              itemCount: c.changes.length,
              itemBuilder: (_, i) {
                final r = c.changes[i];
                return Padding(
                  padding: const EdgeInsets.only(bottom: 14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Container(
                        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                        decoration: BoxDecoration(color: t.colorScheme.primaryContainer, borderRadius: BorderRadius.circular(8)),
                        child: Text('v${r.version}', style: t.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700)),
                      ),
                      const SizedBox(width: 8),
                      if (r.publishedAt != null)
                        Text(DateFormat('d MMM yyyy').format(r.publishedAt!.toLocal()), style: t.textTheme.labelSmall),
                    ]),
                    const SizedBox(height: 6),
                    MarkdownBlock(
                      data: r.notes.isEmpty ? '_No notes for this release._' : r.notes,
                      config: dark ? MarkdownConfig.darkConfig : MarkdownConfig.defaultConfig,
                    ),
                  ]),
                );
              },
            ),
          ),
          if (_downloading)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: Column(children: [
                LinearProgressIndicator(value: _progress, borderRadius: BorderRadius.circular(8)),
                const SizedBox(height: 6),
                Text(_progress == null ? 'Downloading…' : 'Downloading ${(_progress! * 100).toStringAsFixed(0)}%', style: t.textTheme.bodySmall),
              ]),
            ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: Text(_error!, style: TextStyle(color: t.colorScheme.error)),
            ),
          Padding(
            padding: const EdgeInsets.fromLTRB(24, 12, 24, 20),
            child: Row(mainAxisAlignment: MainAxisAlignment.end, children: [
              TextButton(onPressed: _downloading ? null : () => Navigator.of(context).pop(), child: const Text('Update Later')),
              const SizedBox(width: 8),
              FilledButton.icon(
                onPressed: _downloading ? null : _updateNow,
                icon: const Icon(Icons.download_rounded),
                label: const Text('Update Now'),
              ),
            ]),
          ),
        ]),
      ),
    );
  }
}
