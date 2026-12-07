import 'dart:convert';
import 'dart:io';

import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:path_provider/path_provider.dart';

import '../models.dart';

/// Local persistence. Non-secret data goes to a JSON file in the app support
/// folder; passwords and API keys go to the OS keystore (Android Keystore /
/// Windows Credential Manager) via flutter_secure_storage.
class Storage {
  static const _secure = FlutterSecureStorage();
  late final File _file;

  List<EmailAccount> accounts = [];
  List<MailItem> mails = [];
  List<Article> articles = [];
  AppSettings settings = AppSettings();

  Future<void> load() async {
    final dir = await getApplicationSupportDirectory();
    await dir.create(recursive: true);
    _file = File('${dir.path}${Platform.pathSeparator}breezemail.json');
    if (!await _file.exists()) return;
    try {
      final j = jsonDecode(await _file.readAsString()) as Map<String, dynamic>;
      accounts = (j['accounts'] as List? ?? []).map((e) => EmailAccount.fromJson(e as Map<String, dynamic>)).toList();
      mails = (j['mails'] as List? ?? []).map((e) => MailItem.fromJson(e as Map<String, dynamic>)).toList();
      articles = (j['articles'] as List? ?? []).map((e) => Article.fromJson(e as Map<String, dynamic>)).toList();
      settings = AppSettings.fromJson(j['settings'] as Map<String, dynamic>? ?? {});
    } catch (_) {
      // Corrupt file: keep a copy and start fresh rather than crash.
      await _file.copy('${_file.path}.bak');
    }
  }

  Future<void>? _pending;
  bool _dirty = false;

  /// Debounced save so rapid changes don't thrash the disk.
  Future<void> save() {
    _dirty = true;
    return _pending ??= Future.delayed(const Duration(milliseconds: 300), () async {
      while (_dirty) {
        _dirty = false;
        final data = {
          'version': 1,
          'accounts': accounts.map((a) => a.toJson()).toList(),
          'mails': mails.map((m) => m.toJson()).toList(),
          'articles': articles.map((a) => a.toJson()).toList(),
          'settings': settings.toJson(),
        };
        final tmp = File('${_file.path}.tmp');
        await tmp.writeAsString(jsonEncode(data), flush: true);
        await tmp.rename(_file.path);
      }
      _pending = null;
    });
  }

  Future<String?> readSecret(String key) => _secure.read(key: key);
  Future<void> writeSecret(String key, String? value) =>
      value == null || value.isEmpty ? _secure.delete(key: key) : _secure.write(key: key, value: value);

  static String passwordKey(String accountId) => 'pw_$accountId';
  static const anthropicKey = 'anthropic_api_key';
  static const githubTokenKey = 'github_token';
}
