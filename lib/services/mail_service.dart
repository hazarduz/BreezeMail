import 'dart:async';

import 'package:enough_mail/enough_mail.dart';

import '../models.dart';
import 'asset_downloader.dart';
import 'classifier.dart';
import 'html_utils.dart';

/// Talks to IMAP servers.
///
/// IMPORTANT CONTRACT: the only change BreezeMail ever makes to a mailbox is
/// setting the \Seen flag (mark as read). Every fetch uses BODY.PEEK so simply
/// reading a message never flips its read state, and nothing is ever moved,
/// deleted, flagged or sent.
class MailService {
  static const _largeMessageBytes = 4 * 1024 * 1024;

  Future<ImapClient> _connect(EmailAccount a, String password) async {
    final client = ImapClient(defaultResponseTimeout: const Duration(seconds: 90));
    final implicitTls = a.isSecure && a.imapPort != 143;
    await client.connectToServer(a.imapHost, a.imapPort, isSecure: implicitTls);
    if (!implicitTls) {
      await client.startTls();
    }
    await client.login(a.username, password);
    return client;
  }

  /// Verifies credentials; throws with a readable message on failure.
  Future<void> testConnection(EmailAccount a, String password) async {
    final c = await _connect(a, password);
    try {
      await c.selectMailboxByPath(a.mailbox);
    } finally {
      await _close(c);
    }
  }

  Future<void> _close(ImapClient c) async {
    try {
      await c.logout();
    } catch (_) {}
    try {
      await c.disconnect();
    } catch (_) {}
  }

  static String _imapDate(DateTime d) {
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return '${d.day}-${months[d.month - 1]}-${d.year}';
  }

  /// Scans one account. Returns newly found messages (not already in [knownKeys]).
  Future<List<MailItem>> scan(
    EmailAccount a,
    String password, {
    required int days,
    required bool unreadOnly,
    required int maxMessages,
    required Set<String> knownKeys,
    void Function(String status)? onProgress,
  }) async {
    final c = await _connect(a, password);
    try {
      final box = await c.selectMailboxByPath(a.mailbox);
      final uidValidity = box.uidValidity ?? 0;
      final since = DateTime.now().subtract(Duration(days: days));
      final criteria = '${unreadOnly ? 'UNSEEN ' : ''}SINCE ${_imapDate(since)}';
      final search = await c.uidSearchMessages(searchCriteria: criteria);
      var uids = search.matchingSequence?.toList() ?? <int>[];
      uids.sort();
      if (uids.length > maxMessages) uids = uids.sublist(uids.length - maxMessages);
      uids = uids.where((u) => !knownKeys.contains('${a.id}:$uidValidity:$u')).toList();
      if (uids.isEmpty) return [];

      onProgress?.call('${a.label}: reading ${uids.length} new message(s)…');
      // Step 1: sizes + headers only.
      final meta = await c.uidFetchMessages(
        MessageSequence.fromIds(uids, isUid: true),
        '(UID FLAGS RFC822.SIZE ENVELOPE BODYSTRUCTURE)',
      );
      final results = <MailItem>[];
      final small = <int>[];
      for (final m in meta.messages) {
        final uid = m.uid;
        if (uid == null) continue;
        if ((m.size ?? 0) <= _largeMessageBytes) {
          small.add(uid);
        } else {
          results.add(_toItem(a, uidValidity, m, partial: true));
        }
      }
      // Step 2: full bodies (PEEK = does not mark read) in batches.
      for (var i = 0; i < small.length; i += 20) {
        final batch = small.sublist(i, (i + 20).clamp(0, small.length));
        onProgress?.call('${a.label}: ${i + batch.length}/${small.length}');
        final full = await c.uidFetchMessages(
          MessageSequence.fromIds(batch, isUid: true),
          '(UID FLAGS BODY.PEEK[])',
        );
        for (final m in full.messages) {
          if (m.uid == null) continue;
          results.add(_toItem(a, uidValidity, m));
        }
      }
      return results;
    } finally {
      await _close(c);
    }
  }

  MailItem _toItem(EmailAccount a, int uidValidity, MimeMessage m, {bool partial = false}) {
    final env = m.envelope;
    final from = (m.from?.isNotEmpty ?? false) ? m.from!.first : env?.from?.firstOrNull;
    final subject = (partial ? env?.subject : m.decodeSubject()) ?? env?.subject ?? '(no subject)';
    final date = (partial ? env?.date : m.decodeDate()) ?? env?.date ?? DateTime.now();
    var html = '';
    var text = '';
    if (!partial) {
      html = m.decodeTextHtmlPart() ?? '';
      text = m.decodeTextPlainPart() ?? '';
      if (text.trim().isEmpty && html.isNotEmpty) text = htmlToText(html);
    } else {
      text = 'This email is large (${((m.size ?? 0) / 1048576).toStringAsFixed(1)} MB). '
          'Its full content and attachments are fetched when you mark it as Interested or Pick it up.';
    }
    final attachments = m
        .findContentInfo(disposition: ContentDisposition.attachment)
        .map((ci) => ci.fileName ?? 'attachment')
        .toList();
    final cls = Classifier.classify(subject: subject, body: text, from: '${from?.personalName ?? ''} ${from?.email ?? ''}');
    final links = extractLinks(html, text);
    final kit = AssetDownloader.pickPressKitLinks(links.links);
    final preview = text.replaceAll(RegExp(r'\s+'), ' ').trim();
    return MailItem(
      accountId: a.id,
      uid: m.uid!,
      uidValidity: uidValidity,
      fromName: from?.personalName ?? '',
      fromEmail: from?.email ?? '',
      subject: subject,
      date: date.toLocal(),
      preview: preview.length > 240 ? '${preview.substring(0, 240)}…' : preview,
      bodyText: text.length > 60000 ? text.substring(0, 60000) : text,
      bodyHtml: html.length > 300000 ? '' : html,
      category: cls.category,
      confidence: cls.confidence,
      isSeenOnServer: m.isSeen,
      attachmentNames: attachments,
      pressKitLinks: kit,
    );
  }

  /// Fetches the complete raw message (attachments included) without marking it read.
  Future<MimeMessage?> fetchFull(EmailAccount a, String password, MailItem item) async {
    final c = await _connect(a, password);
    try {
      final box = await c.selectMailboxByPath(a.mailbox);
      if (item.uidValidity != 0 && box.uidValidity != item.uidValidity) return null;
      final r = await c.uidFetchMessages(MessageSequence.fromIds([item.uid], isUid: true), '(UID FLAGS BODY.PEEK[])');
      return r.messages.firstOrNull;
    } finally {
      await _close(c);
    }
  }

  /// The one and only write BreezeMail performs: add the \Seen flag.
  Future<void> markRead(EmailAccount a, String password, MailItem item) async {
    final c = await _connect(a, password);
    try {
      final box = await c.selectMailboxByPath(a.mailbox);
      if (item.uidValidity != 0 && box.uidValidity != item.uidValidity) {
        throw StateError('Mailbox changed on the server; rescan and try again.');
      }
      await c.uidMarkSeen(MessageSequence.fromIds([item.uid], isUid: true), silent: true);
    } finally {
      await _close(c);
    }
  }

  /// Re-builds a MailItem's body from a freshly fetched full message
  /// (used for large mails that were only partially loaded during scanning).
  MailItem hydrate(EmailAccount a, MailItem item, MimeMessage full) {
    final fresh = _toItem(a, item.uidValidity, full);
    return MailItem(
      accountId: item.accountId,
      uid: item.uid,
      uidValidity: item.uidValidity,
      fromName: fresh.fromName.isNotEmpty ? fresh.fromName : item.fromName,
      fromEmail: fresh.fromEmail.isNotEmpty ? fresh.fromEmail : item.fromEmail,
      subject: item.subject,
      date: item.date,
      preview: fresh.preview,
      bodyText: fresh.bodyText,
      bodyHtml: fresh.bodyHtml,
      category: item.manualCategory ? item.category : fresh.category,
      confidence: fresh.confidence,
      isSeenOnServer: item.isSeenOnServer,
      status: item.status,
      attachmentNames: fresh.attachmentNames,
      pressKitLinks: fresh.pressKitLinks,
      downloadFolder: item.downloadFolder,
      downloadedFiles: item.downloadedFiles,
      manualCategory: item.manualCategory,
    );
  }
}

/// Well-known IMAP settings so most people only need email + app password.
class ImapPreset {
  const ImapPreset(this.name, this.host, this.port, this.domains, this.help);
  final String name;
  final String host;
  final int port;
  final List<String> domains;
  final String help;

  static const all = [
    ImapPreset('Gmail / Google Workspace', 'imap.gmail.com', 993, ['gmail.com', 'googlemail.com'],
        'Use a Google App Password (Google Account → Security → 2-Step Verification → App passwords). IMAP must be enabled in Gmail settings.'),
    ImapPreset('Outlook / Hotmail / Microsoft 365', 'outlook.office365.com', 993, ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'hotmail.co.uk', 'outlook.co.uk', 'live.co.uk'],
        'Microsoft has been switching off password sign-in for IMAP. If login fails, forward this mailbox to an IMAP-capable account or use an app password if your tenant allows it.'),
    ImapPreset('Yahoo Mail', 'imap.mail.yahoo.com', 993, ['yahoo.com', 'yahoo.co.uk', 'ymail.com'],
        'Generate an app password in Yahoo Account Security.'),
    ImapPreset('iCloud Mail', 'imap.mail.me.com', 993, ['icloud.com', 'me.com', 'mac.com'],
        'Generate an app-specific password at appleid.apple.com. Username is the part before @.'),
    ImapPreset('Zoho Mail', 'imap.zoho.eu', 993, ['zoho.com', 'zohomail.eu', 'zohomail.com'],
        'Use imap.zoho.com if your account is US-hosted. App passwords are needed with 2FA.'),
    ImapPreset('Fastmail', 'imap.fastmail.com', 993, ['fastmail.com', 'fastmail.fm'], 'Create an app password in Settings → Privacy & Security.'),
    ImapPreset('GMX', 'imap.gmx.com', 993, ['gmx.com', 'gmx.co.uk', 'gmx.net'], 'Enable IMAP access in GMX settings first.'),
  ];

  static ImapPreset? forEmail(String email) {
    final domain = email.contains('@') ? email.split('@').last.toLowerCase().trim() : '';
    for (final p in all) {
      if (p.domains.contains(domain)) return p;
    }
    return null;
  }

  /// Falls back to Mozilla ISPDB / autoconfig discovery for custom domains.
  static Future<({String host, int port, bool secure})?> discover(String email) async {
    try {
      final cfg = await Discover.discover(email, forceSslConnection: true);
      final s = cfg?.preferredIncomingImapServer;
      if (s == null || s.hostname.isEmpty) return null;
      return (host: s.hostname, port: s.port, secure: s.isSecureSocket || s.port == 993);
    } catch (_) {
      return null;
    }
  }
}
