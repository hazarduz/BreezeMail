import 'dart:async';

import 'package:flutter/material.dart';

import '../main.dart';
import '../services/storage.dart';
import '../services/updater.dart';
import 'accounts_page.dart';
import 'articles_page.dart';
import 'inbox_page.dart';
import 'settings_page.dart';
import 'update_dialog.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!_started) {
      _started = true;
      WidgetsBinding.instance.addPostFrameCallback((_) => _onLaunch());
    }
  }

  Future<void> _onLaunch() async {
    final state = AppScope.read(context);
    if (state.settings.autoCheckUpdates) {
      unawaited(checkForUpdates(context, silent: true));
    }
    if (state.accounts.isNotEmpty) {
      unawaited(state.scanAll());
    } else {
      setState(() => _index = 2);
    }
  }

  static const _dests = [
    (Icons.inbox_outlined, Icons.inbox_rounded, 'Inbox'),
    (Icons.auto_awesome_outlined, Icons.auto_awesome, 'Articles'),
    (Icons.alternate_email_outlined, Icons.alternate_email_rounded, 'Accounts'),
    (Icons.tune_outlined, Icons.tune_rounded, 'Settings'),
  ];

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 840;
    final pages = [
      const InboxPage(),
      const ArticlesPage(),
      const AccountsPage(),
      const SettingsPage(),
    ];
    final body = IndexedStack(index: _index, children: pages);
    if (wide) {
      return Scaffold(
        body: Row(children: [
          NavigationRail(
            selectedIndex: _index,
            onDestinationSelected: (i) => setState(() => _index = i),
            labelType: NavigationRailLabelType.all,
            leading: const Padding(padding: EdgeInsets.only(top: 12, bottom: 20), child: BreezeLogo(size: 44)),
            destinations: [
              for (final d in _dests) NavigationRailDestination(icon: Icon(d.$1), selectedIcon: Icon(d.$2), label: Text(d.$3)),
            ],
          ),
          const VerticalDivider(width: 1),
          Expanded(child: body),
        ]),
      );
    }
    return Scaffold(
      body: body,
      bottomNavigationBar: NavigationBar(
        selectedIndex: _index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [for (final d in _dests) NavigationDestination(icon: Icon(d.$1), selectedIcon: Icon(d.$2), label: d.$3)],
      ),
    );
  }
}

/// Checks GitHub for a newer release and shows the Update Now / Later dialog.
Future<void> checkForUpdates(BuildContext context, {bool silent = false}) async {
  final state = AppScope.read(context);
  final messenger = ScaffoldMessenger.of(context);
  try {
    final token = await state.storage.readSecret(Storage.githubTokenKey);
    final result = await Updater(repo: state.settings.updateRepo, token: token).check();
    if (!context.mounted) return;
    if (result == null) {
      if (!silent) messenger.showSnackBar(const SnackBar(content: Text("You're on the latest version of BreezeMail.")));
      return;
    }
    await showDialog<void>(context: context, barrierDismissible: false, builder: (_) => UpdateDialog(check: result, token: token, repo: state.settings.updateRepo));
  } catch (e) {
    if (!silent) messenger.showSnackBar(SnackBar(content: Text('Update check failed: $e')));
  }
}

class BreezeLogo extends StatelessWidget {
  const BreezeLogo({super.key, this.size = 40});
  final double size;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(size * 0.3),
        gradient: const LinearGradient(colors: [Color(0xFF2E9BFF), Color(0xFF7B61FF)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        boxShadow: [BoxShadow(color: const Color(0xFF2E9BFF).withValues(alpha: 0.35), blurRadius: 16, offset: const Offset(0, 6))],
      ),
      child: Icon(Icons.air_rounded, color: Colors.white, size: size * 0.6),
    );
  }
}
