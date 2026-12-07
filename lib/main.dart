import 'package:flutter/material.dart';

import 'app_state.dart';
import 'services/storage.dart';
import 'ui/home_shell.dart';
import 'ui/theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = Storage();
  await storage.load();
  runApp(BreezeMailApp(state: AppState(storage)));
}

class BreezeMailApp extends StatelessWidget {
  const BreezeMailApp({super.key, required this.state});
  final AppState state;

  @override
  Widget build(BuildContext context) {
    return AppScope(
      state: state,
      child: ListenableBuilder(
        listenable: state,
        builder: (context, _) => MaterialApp(
          title: 'BreezeMail',
          debugShowCheckedModeBanner: false,
          theme: BreezeTheme.build(Brightness.light),
          darkTheme: BreezeTheme.build(Brightness.dark),
          themeMode: state.themeMode,
          home: const HomeShell(),
        ),
      ),
    );
  }
}

/// Makes [AppState] reachable from anywhere below and rebuilds dependents on change.
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;
  static AppState read(BuildContext context) => context.getInheritedWidgetOfExactType<AppScope>()!.notifier!;
}
