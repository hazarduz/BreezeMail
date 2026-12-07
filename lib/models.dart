import 'dart:convert';

/// Topic categories BreezeMail sorts incoming mail into.
enum MailCategory {
  reviewCode('Review Code / Key', 'review'),
  gameDemo('Game Demo / Playtest', 'demo'),
  pressRelease('Press Release / News', 'press'),
  eventInvite('Event / Interview Invite', 'event'),
  coverageRequest('Coverage Request', 'request'),
  newsletter('Newsletter', 'newsletter'),
  sale('Sale / Promo', 'sale'),
  other('Other', 'other');

  const MailCategory(this.label, this.id);
  final String label;
  final String id;

  static MailCategory fromId(String? id) =>
      MailCategory.values.firstWhere((c) => c.id == id, orElse: () => MailCategory.other);
}

/// Where a message stands inside BreezeMail. The real inbox only ever sees
/// "mark as read" — everything else lives locally.
enum MailStatus { fresh, interested, pickedUp, dismissed }

class EmailAccount {
  EmailAccount({
    required this.id,
    required this.email,
    required this.imapHost,
    required this.imapPort,
    this.isSecure = true,
    String? username,
    this.displayName,
    this.mailbox = 'INBOX',
  }) : username = username ?? email;

  final String id;
  final String email;
  final String imapHost;
  final int imapPort;
  final bool isSecure;
  final String username;
  final String? displayName;
  final String mailbox;

  String get label => displayName?.isNotEmpty == true ? displayName! : email;

  Map<String, dynamic> toJson() => {
        'id': id,
        'email': email,
        'imapHost': imapHost,
        'imapPort': imapPort,
        'isSecure': isSecure,
        'username': username,
        'displayName': displayName,
        'mailbox': mailbox,
      };

  factory EmailAccount.fromJson(Map<String, dynamic> j) => EmailAccount(
        id: j['id'] as String,
        email: j['email'] as String,
        imapHost: j['imapHost'] as String,
        imapPort: j['imapPort'] as int,
        isSecure: j['isSecure'] as bool? ?? true,
        username: j['username'] as String?,
        displayName: j['displayName'] as String?,
        mailbox: j['mailbox'] as String? ?? 'INBOX',
      );
}

class MailItem {
  MailItem({
    required this.accountId,
    required this.uid,
    required this.uidValidity,
    required this.fromName,
    required this.fromEmail,
    required this.subject,
    required this.date,
    required this.preview,
    required this.bodyText,
    required this.bodyHtml,
    required this.category,
    required this.confidence,
    required this.isSeenOnServer,
    this.status = MailStatus.fresh,
    this.attachmentNames = const [],
    this.pressKitLinks = const [],
    this.downloadFolder,
    this.downloadedFiles = const [],
    this.manualCategory = false,
  });

  final String accountId;
  final int uid;
  final int uidValidity;
  final String fromName;
  final String fromEmail;
  final String subject;
  final DateTime date;
  final String preview;
  final String bodyText;
  final String bodyHtml;
  MailCategory category;
  double confidence;
  bool isSeenOnServer;
  MailStatus status;
  List<String> attachmentNames;
  List<String> pressKitLinks;
  String? downloadFolder;
  List<String> downloadedFiles;
  bool manualCategory;

  String get key => '$accountId:$uidValidity:$uid';
  String get sender => fromName.isNotEmpty ? fromName : fromEmail;
  String get senderDomain => fromEmail.contains('@') ? fromEmail.split('@').last.toLowerCase() : fromEmail;

  Map<String, dynamic> toJson() => {
        'accountId': accountId,
        'uid': uid,
        'uidValidity': uidValidity,
        'fromName': fromName,
        'fromEmail': fromEmail,
        'subject': subject,
        'date': date.toIso8601String(),
        'preview': preview,
        'bodyText': bodyText,
        'bodyHtml': bodyHtml,
        'category': category.id,
        'confidence': confidence,
        'isSeenOnServer': isSeenOnServer,
        'status': status.name,
        'attachmentNames': attachmentNames,
        'pressKitLinks': pressKitLinks,
        'downloadFolder': downloadFolder,
        'downloadedFiles': downloadedFiles,
        'manualCategory': manualCategory,
      };

  factory MailItem.fromJson(Map<String, dynamic> j) => MailItem(
        accountId: j['accountId'] as String,
        uid: j['uid'] as int,
        uidValidity: j['uidValidity'] as int? ?? 0,
        fromName: j['fromName'] as String? ?? '',
        fromEmail: j['fromEmail'] as String? ?? '',
        subject: j['subject'] as String? ?? '(no subject)',
        date: DateTime.tryParse(j['date'] as String? ?? '') ?? DateTime.now(),
        preview: j['preview'] as String? ?? '',
        bodyText: j['bodyText'] as String? ?? '',
        bodyHtml: j['bodyHtml'] as String? ?? '',
        category: MailCategory.fromId(j['category'] as String?),
        confidence: (j['confidence'] as num?)?.toDouble() ?? 0,
        isSeenOnServer: j['isSeenOnServer'] as bool? ?? false,
        status: MailStatus.values.firstWhere((s) => s.name == j['status'], orElse: () => MailStatus.fresh),
        attachmentNames: (j['attachmentNames'] as List?)?.cast<String>() ?? const [],
        pressKitLinks: (j['pressKitLinks'] as List?)?.cast<String>() ?? const [],
        downloadFolder: j['downloadFolder'] as String?,
        downloadedFiles: (j['downloadedFiles'] as List?)?.cast<String>() ?? const [],
        manualCategory: j['manualCategory'] as bool? ?? false,
      );
}

enum ArticleState { writing, ready, failed }

class Article {
  Article({
    required this.id,
    required this.mailKey,
    required this.title,
    required this.body,
    required this.createdAt,
    this.state = ArticleState.ready,
    this.error,
  });

  final String id;
  final String mailKey;
  String title;
  String body;
  final DateTime createdAt;
  ArticleState state;
  String? error;

  Map<String, dynamic> toJson() => {
        'id': id,
        'mailKey': mailKey,
        'title': title,
        'body': body,
        'createdAt': createdAt.toIso8601String(),
        'state': state == ArticleState.writing ? ArticleState.failed.name : state.name,
        'error': state == ArticleState.writing ? 'Interrupted — tap regenerate' : error,
      };

  factory Article.fromJson(Map<String, dynamic> j) => Article(
        id: j['id'] as String,
        mailKey: j['mailKey'] as String,
        title: j['title'] as String? ?? '',
        body: j['body'] as String? ?? '',
        createdAt: DateTime.tryParse(j['createdAt'] as String? ?? '') ?? DateTime.now(),
        state: ArticleState.values.firstWhere((s) => s.name == j['state'], orElse: () => ArticleState.ready),
        error: j['error'] as String?,
      );
}

class AppSettings {
  AppSettings({
    this.themeMode = 'system',
    this.daysToScan = 14,
    this.unreadOnly = true,
    this.maxPerAccount = 150,
    this.authorName = 'Martin Hosking',
    this.siteName = 'Controller Nerds',
    this.styleFeedUrl = 'https://www.controllernerds.co.uk/feed/',
    this.styleNotes = '',
    this.styleSamples = const [],
    this.updateRepo = 'hazarduz/BreezeMail',
    this.autoCheckUpdates = true,
    this.skippedVersion,
    this.downloadFolderOverride,
  });

  String themeMode;
  int daysToScan;
  bool unreadOnly;
  int maxPerAccount;
  String authorName;
  String siteName;
  String styleFeedUrl;
  String styleNotes;
  List<String> styleSamples;
  String updateRepo;
  bool autoCheckUpdates;
  String? skippedVersion;
  String? downloadFolderOverride;

  Map<String, dynamic> toJson() => {
        'themeMode': themeMode,
        'daysToScan': daysToScan,
        'unreadOnly': unreadOnly,
        'maxPerAccount': maxPerAccount,
        'authorName': authorName,
        'siteName': siteName,
        'styleFeedUrl': styleFeedUrl,
        'styleNotes': styleNotes,
        'styleSamples': styleSamples,
        'updateRepo': updateRepo,
        'autoCheckUpdates': autoCheckUpdates,
        'skippedVersion': skippedVersion,
        'downloadFolderOverride': downloadFolderOverride,
      };

  factory AppSettings.fromJson(Map<String, dynamic> j) {
    final d = AppSettings();
    return AppSettings(
      themeMode: j['themeMode'] as String? ?? d.themeMode,
      daysToScan: j['daysToScan'] as int? ?? d.daysToScan,
      unreadOnly: j['unreadOnly'] as bool? ?? d.unreadOnly,
      maxPerAccount: j['maxPerAccount'] as int? ?? d.maxPerAccount,
      authorName: j['authorName'] as String? ?? d.authorName,
      siteName: j['siteName'] as String? ?? d.siteName,
      styleFeedUrl: j['styleFeedUrl'] as String? ?? d.styleFeedUrl,
      styleNotes: j['styleNotes'] as String? ?? d.styleNotes,
      styleSamples: (j['styleSamples'] as List?)?.cast<String>() ?? const [],
      updateRepo: j['updateRepo'] as String? ?? d.updateRepo,
      autoCheckUpdates: j['autoCheckUpdates'] as bool? ?? d.autoCheckUpdates,
      skippedVersion: j['skippedVersion'] as String?,
      downloadFolderOverride: j['downloadFolderOverride'] as String?,
    );
  }
}

String prettyJson(Object o) => const JsonEncoder.withIndent('  ').convert(o);
