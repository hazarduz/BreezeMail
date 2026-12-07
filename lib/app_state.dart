import 'dart:async';

import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';

import 'models.dart';
import 'services/ai_writer.dart';
import 'services/asset_downloader.dart';
import 'services/mail_service.dart';
import 'services/storage.dart';
import 'services/style_samples.dart';

/// Central app state shared through the widget tree.
class AppState extends ChangeNotifier {
  AppState(this.storage);
  final Storage storage;
  final mail = MailService();
  final downloader = AssetDownloader();

  bool scanning = false;
  String? scanStatus;
  final Map<String, String> busy = {}; // mailKey -> what's happening
  final List<String> errors = [];

  List<EmailAccount> get accounts => storage.accounts;
  List<MailItem> get mails => storage.mails;
  List<Article> get articles => storage.articles;
  AppSettings get settings => storage.settings;

  ThemeMode get themeMode => switch (settings.themeMode) {
        'light' => ThemeMode.light,
        'dark' => ThemeMode.dark,
        _ => ThemeMode.system,
      };

  void setThemeMode(String mode) {
    settings.themeMode = mode;
    _persist();
  }

  void updateSettings(void Function(AppSettings s) change) {
    change(settings);
    _persist();
  }

  void _persist() {
    storage.save();
    notifyListeners();
  }

  EmailAccount? accountFor(MailItem m) => accounts.where((a) => a.id == m.accountId).firstOrNull;

  // ---------------- Accounts ----------------
  Future<void> addOrUpdateAccount(EmailAccount a, String? password) async {
    final i = accounts.indexWhere((x) => x.id == a.id);
    if (i >= 0) {
      accounts[i] = a;
    } else {
      accounts.add(a);
    }
    if (password != null && password.isNotEmpty) {
      await storage.writeSecret(Storage.passwordKey(a.id), password);
    }
    _persist();
  }

  Future<void> removeAccount(EmailAccount a) async {
    accounts.removeWhere((x) => x.id == a.id);
    mails.removeWhere((m) => m.accountId == a.id);
    await storage.writeSecret(Storage.passwordKey(a.id), null);
    _persist();
  }

  Future<String> _password(EmailAccount a) async {
    final pw = await storage.readSecret(Storage.passwordKey(a.id));
    if (pw == null) throw StateError('No password saved for ${a.email}. Edit the account to add one.');
    return pw;
  }

  // ---------------- Scanning ----------------
  Future<int> scanAll() async {
    if (scanning) return 0;
    scanning = true;
    errors.clear();
    notifyListeners();
    var found = 0;
    try {
      final known = mails.map((m) => m.key).toSet();
      for (final a in accounts) {
        scanStatus = 'Scanning ${a.label}…';
        notifyListeners();
        try {
          final items = await mail.scan(
            a,
            await _password(a),
            days: settings.daysToScan,
            unreadOnly: settings.unreadOnly,
            maxMessages: settings.maxPerAccount,
            knownKeys: known,
            onProgress: (s) {
              scanStatus = s;
              notifyListeners();
            },
          );
          mails.addAll(items);
          found += items.length;
        } catch (e) {
          errors.add('${a.label}: ${_friendly(e)}');
        }
      }
      mails.sort((a, b) => b.date.compareTo(a.date));
      // Keep the local cache bounded.
      if (mails.length > 3000) {
        mails.removeRange(3000, mails.length);
      }
    } finally {
      scanning = false;
      scanStatus = null;
      _persist();
    }
    return found;
  }

  static String _friendly(Object e) {
    final s = e.toString();
    if (s.contains('AUTHENTICATIONFAILED') || s.toLowerCase().contains('invalid credentials') || s.contains('LOGIN failed')) {
      return 'Login failed. Check the password (most providers need an app password).';
    }
    if (s.contains('SocketException') || s.contains('Failed host lookup')) return 'Could not reach the mail server.';
    return s.replaceFirst('Exception: ', '');
  }

  void setCategory(MailItem m, MailCategory c) {
    m.category = c;
    m.manualCategory = true;
    _persist();
  }

  void dismiss(MailItem m) {
    m.status = MailStatus.dismissed;
    _persist();
  }

  void restore(MailItem m) {
    m.status = MailStatus.fresh;
    _persist();
  }

  // ---------------- Actions ----------------
  void _setBusy(MailItem m, String? what) {
    if (what == null) {
      busy.remove(m.key);
    } else {
      busy[m.key] = what;
    }
    notifyListeners();
  }

  /// "I'm interested": mark read on the server + download press kit/images.
  Future<String?> markInterested(MailItem m) async {
    final a = accountFor(m);
    if (a == null) return 'Account no longer exists.';
    try {
      final pw = await _password(a);
      _setBusy(m, 'Marking as read…');
      await mail.markRead(a, pw, m);
      m.isSeenOnServer = true;
      m.status = MailStatus.interested;
      _persist();

      _setBusy(m, 'Fetching email…');
      final full = await mail.fetchFull(a, pw, m);
      var item = m;
      if (full != null && m.bodyHtml.isEmpty && m.bodyText.startsWith('This email is large')) {
        item = mail.hydrate(a, m, full);
        final i = mails.indexWhere((x) => x.key == m.key);
        if (i >= 0) mails[i] = item;
      }
      _setBusy(item, 'Downloading press kit…');
      final r = await downloader.download(item, full,
          rootOverride: settings.downloadFolderOverride, onProgress: (s) => _setBusy(item, s));
      item.downloadFolder = r.folder;
      item.downloadedFiles = r.files;
      _persist();
      return null;
    } catch (e) {
      return _friendly(e);
    } finally {
      _setBusy(m, null);
    }
  }

  /// "Pick up": mark as read, grab assets, and have Claude write a draft post.
  Future<String?> pickUp(MailItem m) async {
    final apiKey = await storage.readSecret(Storage.anthropicKey);
    if (apiKey == null || apiKey.isEmpty) return 'Add your Anthropic API key in Settings → AI writer first.';
    if (m.status != MailStatus.interested || m.downloadFolder == null) {
      final err = await markInterested(m);
      if (err != null) return err;
    }
    final current = mails.firstWhere((x) => x.key == m.key, orElse: () => m);
    current.status = MailStatus.pickedUp;
    _persist();
    unawaited(writeArticle(current, apiKey: apiKey));
    return null;
  }

  Article? articleFor(MailItem m) => articles.where((a) => a.mailKey == m.key).firstOrNull;

  Future<void> writeArticle(MailItem m, {String? apiKey}) async {
    apiKey ??= await storage.readSecret(Storage.anthropicKey);
    if (apiKey == null) return;
    var art = articleFor(m);
    if (art == null) {
      art = Article(id: const Uuid().v4(), mailKey: m.key, title: m.subject, body: '', createdAt: DateTime.now());
      articles.insert(0, art);
    }
    art
      ..state = ArticleState.writing
      ..error = null
      ..body = '';
    notifyListeners();

    if (settings.styleSamples.isEmpty) {
      await refreshStyleSamples(silent: true);
    }
    try {
      var lastPaint = DateTime.now();
      await for (final text in AiWriter.write(apiKey: apiKey, settings: settings, mail: m)) {
        final parts = AiWriter.splitTitle(text);
        art.title = parts.title.isNotEmpty ? parts.title : m.subject;
        art.body = parts.body;
        if (DateTime.now().difference(lastPaint).inMilliseconds > 120) {
          lastPaint = DateTime.now();
          notifyListeners();
        }
      }
      art.state = ArticleState.ready;
    } catch (e) {
      art
        ..state = ArticleState.failed
        ..error = e.toString();
    }
    _persist();
  }

  void updateArticle(Article a, {String? title, String? body}) {
    if (title != null) a.title = title;
    if (body != null) a.body = body;
    _persist();
  }

  void deleteArticle(Article a) {
    articles.remove(a);
    _persist();
  }

  Future<int> refreshStyleSamples({bool silent = false}) async {
    final s = await StyleSampler.fetch(feedUrl: settings.styleFeedUrl, author: settings.authorName);
    if (s.isNotEmpty) {
      settings.styleSamples = s;
      _persist();
    }
    return s.length;
  }
}
