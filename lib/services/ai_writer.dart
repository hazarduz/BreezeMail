import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models.dart';

class AiWriterException implements Exception {
  AiWriterException(this.message);
  final String message;
  @override
  String toString() => message;
}

/// Writes a draft article from an email using the Claude API (raw HTTP —
/// there is no official Anthropic SDK for Dart).
class AiWriter {
  static const model = 'claude-opus-5-5';
  static const _endpoint = 'https://api.anthropic.com/v1/messages';

  static String _systemPrompt(AppSettings s) {
    final samples = s.styleSamples;
    final buf = StringBuffer()
      ..writeln('You are ghost-writing for ${s.authorName}, who writes for ${s.siteName}, a UK video games website.')
      ..writeln('You turn PR emails (press releases, review code notices, demo announcements, event invites) into a draft post '
          'that ${s.authorName} will lightly edit and publish under their own name.')
      ..writeln()
      ..writeln('How the writing should feel:')
      ..writeln('- Like a real person who loves games wrote it, not a press release and not an AI. Warm, a bit cheeky, '
          'opinionated where the facts allow it, conversational.')
      ..writeln('- British English spelling and idiom (colour, favourite, "cracking", "a fair few"), used naturally, not as a parody.')
      ..writeln('- Mix short punchy sentences with longer ones. Use contractions. First person ("I", "we here at ${s.siteName}") '
          'where it fits the samples.')
      ..writeln('- Rewrite the PR language in your own words. Quote the press release only when a quote is genuinely good, and attribute it.')
      ..writeln('- Never invent facts: prices, dates, platforms, features and names must come from the email. If something '
          "important is missing, leave it out rather than guess.")
      ..writeln('- Never claim ${s.authorName} has played or seen something unless the email says so. Where personal hands-on '
          'impressions would naturally go, leave a short bracketed note such as [Martin: add your first impressions here].')
      ..writeln('- Avoid tell-tale AI phrasing: no "in the ever-evolving world of", "delve", "testament to", "tapestry", "embark", '
          '"whether you\'re a seasoned veteran or a newcomer", "buckle up", "game-changer", "in conclusion", "overall,". '
          'Avoid stacks of three adjectives, avoid em dashes (use commas, full stops or brackets instead), and avoid ending on a '
          'rhetorical question unless the samples do it.')
      ..writeln('- No hashtags, no emoji, no bullet-point listicles unless the content truly is a list (e.g. platform list or specs).')
      ..writeln()
      ..writeln('Format: Markdown. First line is the headline as "# Headline" (punchy, not clickbait, title case like the samples). '
          'Then the post body, typically 300 to 650 words. Finish with a short line on platforms/release date/where to find out more '
          'if the email gives them.');
    if (s.styleNotes.trim().isNotEmpty) {
      buf
        ..writeln()
        ..writeln('Extra style notes from ${s.authorName}:')
        ..writeln(s.styleNotes.trim());
    }
    if (samples.isNotEmpty) {
      buf
        ..writeln()
        ..writeln('Here are real posts by ${s.authorName}. Match their voice, rhythm, structure, humour and typical length closely. '
            'Do not copy sentences from them.');
      for (var i = 0; i < samples.length; i++) {
        buf
          ..writeln('<sample_post index="${i + 1}">')
          ..writeln(samples[i])
          ..writeln('</sample_post>');
      }
    }
    return buf.toString();
  }

  static String _angle(MailCategory c) => switch (c) {
        MailCategory.reviewCode =>
          'This email delivers or offers review code. Write a news/preview style post about the game itself (what it is, who '
              'makes it, when and where it launches), mentioning that a full review is on the way. Do not review it.',
        MailCategory.gameDemo =>
          'This email is about a demo or playtest. Write a post letting readers know they can try it, what it contains and '
              'how to get it, with a bracketed placeholder for hands-on impressions.',
        MailCategory.pressRelease => 'This is a press release / announcement. Write it up as a news story.',
        MailCategory.eventInvite =>
          'This is an event or interview invite. Write a short preview piece about what is being shown, not about the invite itself.',
        MailCategory.coverageRequest =>
          'A developer is asking for coverage. Write a friendly "one to watch" spotlight on the game.',
        MailCategory.newsletter => 'This is a newsletter. Pick the single most newsworthy item in it and write that up as a news story.',
        MailCategory.sale => 'This is about a sale or promotion. Write a short deals post.',
        MailCategory.other => 'Write it up as a news story if there is a story here.',
      };

  /// Streams the article text as it is written. Yields the accumulated text.
  static Stream<String> write({
    required String apiKey,
    required AppSettings settings,
    required MailItem mail,
  }) async* {
    final email = mail.bodyText.length > 40000 ? mail.bodyText.substring(0, 40000) : mail.bodyText;
    final body = {
      'model': model,
      'max_tokens': 16000,
      'stream': true,
      'thinking': {'type': 'adaptive'},
      'output_config': {'effort': 'high'},
      'fallbacks': 'default',
      'system': [
        {
          'type': 'text',
          'text': _systemPrompt(settings),
          'cache_control': {'type': 'ephemeral'},
        }
      ],
      'messages': [
        {
          'role': 'user',
          'content': '${_angle(mail.category)}\n\n'
              '<email>\nFrom: ${mail.fromName} <${mail.fromEmail}>\nSubject: ${mail.subject}\nDate: ${mail.date.toIso8601String()}\n\n'
              '$email\n</email>\n\n'
              'Write the post now. Output only the Markdown post.',
        }
      ],
    };

    final client = http.Client();
    try {
      final req = http.Request('POST', Uri.parse(_endpoint))
        ..headers.addAll({
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2026-10-21',
          'anthropic-beta': 'server-side-fallback-2026-07-01',
        })
        ..body = jsonEncode(body);
      final res = await client.send(req).timeout(const Duration(seconds: 60));
      if (res.statusCode != 200) {
        final text = await res.stream.bytesToString();
        String msg = text;
        try {
          msg = (jsonDecode(text)['error']?['message'] as String?) ?? text;
        } catch (_) {}
        throw AiWriterException(switch (res.statusCode) {
          401 => 'Your Anthropic API key was rejected. Check it in Settings.',
          429 => 'Rate limited by the Claude API. Try again in a minute.',
          529 => 'Claude is overloaded right now. Try again shortly.',
          _ => 'Claude API error ${res.statusCode}: $msg',
        });
      }

      final out = StringBuffer();
      String? stopReason;
      await for (final line in res.stream.transform(utf8.decoder).transform(const LineSplitter())) {
        if (!line.startsWith('data:')) continue;
        final data = line.substring(5).trim();
        if (data.isEmpty) continue;
        final evt = jsonDecode(data) as Map<String, dynamic>;
        switch (evt['type']) {
          case 'content_block_delta':
            final delta = evt['delta'] as Map<String, dynamic>;
            if (delta['type'] == 'text_delta') {
              out.write(delta['text'] as String);
              yield out.toString();
            }
          case 'message_delta':
            stopReason = (evt['delta'] as Map<String, dynamic>)['stop_reason'] as String? ?? stopReason;
          case 'error':
            throw AiWriterException('Claude API error: ${evt['error']?['message'] ?? data}');
        }
      }
      if (stopReason == 'refusal') {
        throw AiWriterException('Claude declined to write this one. Try editing the email text or category and regenerate.');
      }
      if (out.isEmpty) throw AiWriterException('Claude returned an empty response.');
    } on TimeoutException {
      throw AiWriterException('Timed out talking to the Claude API.');
    } finally {
      client.close();
    }
  }

  /// Splits "# Headline\n\nbody" into parts.
  static ({String title, String body}) splitTitle(String md) {
    final lines = md.trimLeft().split('\n');
    if (lines.isNotEmpty && lines.first.startsWith('#')) {
      return (title: lines.first.replaceFirst(RegExp(r'^#+\s*'), '').trim(), body: lines.skip(1).join('\n').trim());
    }
    return (title: '', body: md.trim());
  }
}
