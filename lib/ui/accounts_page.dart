import 'package:flutter/material.dart';
import 'package:uuid/uuid.dart';

import '../main.dart';
import '../models.dart';
import '../services/mail_service.dart';
import 'widgets.dart';

class AccountsPage extends StatelessWidget {
  const AccountsPage({super.key});

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final t = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Email accounts')),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => showAccountEditor(context),
        icon: const Icon(Icons.add_rounded),
        label: const Text('Add account'),
      ),
      body: state.accounts.isEmpty
          ? const EmptyState(
              icon: Icons.alternate_email_rounded,
              title: 'Add your first inbox',
              message: 'BreezeMail connects over IMAP. It only reads your mail, and the one change it ever makes is marking an email as read when you act on it.',
            )
          : ListView.separated(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 100),
              itemCount: state.accounts.length,
              separatorBuilder: (_, _) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final a = state.accounts[i];
                final count = state.mails.where((m) => m.accountId == a.id).length;
                return Card(
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
                    leading: SenderAvatar(name: a.label, seed: a.email),
                    title: Text(a.label, style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${a.email}\n${a.imapHost}:${a.imapPort} · $count emails cached', style: t.textTheme.bodySmall),
                    isThreeLine: true,
                    trailing: PopupMenuButton<String>(
                      onSelected: (v) async {
                        if (v == 'edit') showAccountEditor(context, existing: a);
                        if (v == 'remove') {
                          final ok = await showDialog<bool>(
                            context: context,
                            builder: (c) => AlertDialog(
                              title: const Text('Remove account?'),
                              content: Text('${a.email} and its cached emails will be removed from BreezeMail. Nothing changes in the real inbox.'),
                              actions: [
                                TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
                                FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Remove')),
                              ],
                            ),
                          );
                          if (ok == true) await state.removeAccount(a);
                        }
                      },
                      itemBuilder: (_) => const [
                        PopupMenuItem(value: 'edit', child: Text('Edit')),
                        PopupMenuItem(value: 'remove', child: Text('Remove')),
                      ],
                    ),
                  ),
                );
              },
            ),
    );
  }
}

Future<void> showAccountEditor(BuildContext context, {EmailAccount? existing}) {
  final wide = MediaQuery.sizeOf(context).width > 700;
  final editor = AccountEditor(existing: existing);
  if (wide) {
    return showDialog(context: context, builder: (_) => Dialog(child: ConstrainedBox(constraints: const BoxConstraints(maxWidth: 520), child: editor)));
  }
  return showModalBottomSheet(context: context, isScrollControlled: true, useSafeArea: true, showDragHandle: true, builder: (_) => editor);
}

class AccountEditor extends StatefulWidget {
  const AccountEditor({super.key, this.existing});
  final EmailAccount? existing;

  @override
  State<AccountEditor> createState() => _AccountEditorState();
}

class _AccountEditorState extends State<AccountEditor> {
  late final _email = TextEditingController(text: widget.existing?.email);
  late final _password = TextEditingController();
  late final _name = TextEditingController(text: widget.existing?.displayName);
  late final _host = TextEditingController(text: widget.existing?.imapHost);
  late final _port = TextEditingController(text: '${widget.existing?.imapPort ?? 993}');
  late final _user = TextEditingController(text: widget.existing?.username);
  late final _mailbox = TextEditingController(text: widget.existing?.mailbox ?? 'INBOX');
  late bool _secure = widget.existing?.isSecure ?? true;
  bool _advanced = false;
  bool _busy = false;
  bool _showPw = false;
  String? _error;
  ImapPreset? _preset;

  @override
  void initState() {
    super.initState();
    _advanced = widget.existing != null;
    _preset = ImapPreset.forEmail(_email.text);
  }

  void _onEmailChanged(String v) {
    final p = ImapPreset.forEmail(v);
    setState(() => _preset = p);
    if (p != null && !_advanced) {
      _host.text = p.host;
      _port.text = '${p.port}';
      _secure = true;
    }
    if (_user.text.isEmpty || _user.text == (widget.existing?.email ?? '') || v.startsWith(_user.text) || _user.text.startsWith(v)) {
      _user.text = p?.name.startsWith('iCloud') == true ? v.split('@').first : v;
    }
  }

  Future<void> _save() async {
    final state = AppScope.read(context);
    final nav = Navigator.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final email = _email.text.trim();
      if (!email.contains('@')) throw 'Enter a valid email address.';
      if (_host.text.trim().isEmpty) {
        final found = await ImapPreset.discover(email);
        if (found == null) throw 'Could not detect the IMAP server. Open "Server settings" and enter it manually.';
        _host.text = found.host;
        _port.text = '${found.port}';
        _secure = found.secure;
      }
      final account = EmailAccount(
        id: widget.existing?.id ?? const Uuid().v4(),
        email: email,
        imapHost: _host.text.trim(),
        imapPort: int.tryParse(_port.text.trim()) ?? 993,
        isSecure: _secure,
        username: _user.text.trim().isEmpty ? email : _user.text.trim(),
        displayName: _name.text.trim(),
        mailbox: _mailbox.text.trim().isEmpty ? 'INBOX' : _mailbox.text.trim(),
      );
      var pw = _password.text;
      if (pw.isEmpty && widget.existing != null) {
        pw = await state.storage.readSecret('pw_${widget.existing!.id}') ?? '';
      }
      if (pw.isEmpty) throw 'Enter the password (or app password).';
      await state.mail.testConnection(account, pw);
      await state.addOrUpdateAccount(account, _password.text.isEmpty ? null : _password.text);
      nav.pop();
    } catch (e) {
      setState(() => _error = e.toString().contains('AUTHENTICATIONFAILED') || e.toString().toLowerCase().contains('invalid credentials')
          ? 'Login failed. Most providers need an app password rather than your normal password.'
          : e.toString());
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.fromLTRB(24, 16, 24, 24),
        child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(widget.existing == null ? 'Add email account' : 'Edit account', style: t.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w800)),
          const SizedBox(height: 18),
          TextField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            autofillHints: const [AutofillHints.email],
            onChanged: _onEmailChanged,
            decoration: const InputDecoration(labelText: 'Email address', prefixIcon: Icon(Icons.alternate_email_rounded)),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _password,
            obscureText: !_showPw,
            decoration: InputDecoration(
              labelText: widget.existing == null ? 'Password / app password' : 'New password (leave blank to keep)',
              prefixIcon: const Icon(Icons.key_rounded),
              suffixIcon: IconButton(icon: Icon(_showPw ? Icons.visibility_off : Icons.visibility), onPressed: () => setState(() => _showPw = !_showPw)),
            ),
          ),
          if (_preset != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(color: t.colorScheme.primaryContainer.withValues(alpha: 0.5), borderRadius: BorderRadius.circular(14)),
              child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Icon(Icons.info_outline_rounded, size: 18, color: t.colorScheme.primary),
                const SizedBox(width: 10),
                Expanded(child: Text('${_preset!.name}: ${_preset!.help}', style: t.textTheme.bodySmall)),
              ]),
            ),
          ],
          const SizedBox(height: 12),
          TextField(controller: _name, decoration: const InputDecoration(labelText: 'Nickname (optional)', prefixIcon: Icon(Icons.label_outline_rounded))),
          const SizedBox(height: 6),
          ExpansionTile(
            initiallyExpanded: _advanced,
            onExpansionChanged: (v) => _advanced = v,
            tilePadding: EdgeInsets.zero,
            title: const Text('Server settings'),
            subtitle: Text(_host.text.isEmpty ? 'Auto-detect' : '${_host.text}:${_port.text}'),
            children: [
              TextField(controller: _host, decoration: const InputDecoration(labelText: 'IMAP server')),
              const SizedBox(height: 10),
              Row(children: [
                Expanded(child: TextField(controller: _port, keyboardType: TextInputType.number, decoration: const InputDecoration(labelText: 'Port'))),
                const SizedBox(width: 10),
                Expanded(
                  child: SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('SSL/TLS'),
                    value: _secure,
                    onChanged: (v) => setState(() => _secure = v),
                  ),
                ),
              ]),
              const SizedBox(height: 10),
              TextField(controller: _user, decoration: const InputDecoration(labelText: 'Username')),
              const SizedBox(height: 10),
              TextField(controller: _mailbox, decoration: const InputDecoration(labelText: 'Folder to scan', helperText: 'Usually INBOX')),
              const SizedBox(height: 8),
            ],
          ),
          if (_error != null) ...[
            const SizedBox(height: 8),
            Text(_error!, style: TextStyle(color: t.colorScheme.error)),
          ],
          const SizedBox(height: 16),
          FilledButton.icon(
            onPressed: _busy ? null : _save,
            icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.check_rounded),
            label: Text(_busy ? 'Testing connection…' : 'Test & save'),
          ),
        ]),
      ),
    );
  }
}
