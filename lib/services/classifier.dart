import '../models.dart';

/// Lightweight, offline topic classifier tuned for games-media inboxes.
/// Each category has weighted phrases; subject hits count double.
class Classifier {
  static final Map<MailCategory, Map<String, double>> _rules = {
    MailCategory.reviewCode: {
      'review code': 5, 'review key': 5, 'review copy': 5, 'review build': 4,
      'steam key': 4, 'key for review': 5, 'code for review': 5, 'press key': 4,
      'press code': 4, 'redeem': 2, 'redemption code': 3, 'your key': 3,
      'your code': 3, 'embargo': 2.5, 'review embargo': 4, 'keymailer': 3,
      'playstation code': 3, 'xbox code': 3, 'nintendo code': 3, 'eshop code': 3,
      'psn code': 3, 'review': 1, 'early access key': 3, 'here is your': 1.5,
    },
    MailCategory.gameDemo: {
      'demo': 4, 'playtest': 4, 'play test': 3, 'closed beta': 3.5, 'open beta': 3.5,
      'beta access': 3.5, 'preview build': 3.5, 'hands-on': 2.5, 'hands on': 2,
      'steam next fest': 4, 'next fest': 3.5, 'try it now': 2, 'free to try': 2,
      'prologue': 2, 'alpha': 1.5,
    },
    MailCategory.pressRelease: {
      'press release': 5, 'for immediate release': 5, 'announces': 3, 'announced': 2.5,
      'announcement': 3, 'reveal': 2, 'revealed': 2, 'trailer': 2.5, 'out now': 3,
      'release date': 3, 'launches': 3, 'launching': 2.5, 'available now': 3,
      'coming to': 2, 'press kit': 2, 'presskit': 2, 'news': 1.5, 'update': 1,
      'dlc': 2, 'patch': 1.5, 'season': 1, 'wishlist': 1.5, 'pre-order': 2,
      'preorder': 2, 'about ': 0.5, 'media contact': 2,
    },
    MailCategory.eventInvite: {
      'invite': 3, 'invitation': 3.5, 'rsvp': 4, 'event': 2, 'interview': 3.5,
      'appointment': 3, 'meeting': 2, 'gamescom': 3, 'summer game fest': 3,
      'egx': 3, 'pax': 2.5, 'showcase': 2, 'preview event': 4, 'livestream': 1.5,
      'schedule a': 2.5, 'book a slot': 3.5, 'calendly': 3, 'q&a': 2,
    },
    MailCategory.coverageRequest: {
      'would you be interested': 4, 'interested in covering': 5, 'coverage': 3,
      'feature our': 3, 'write about': 3, 'cover our': 4, 'check out our game': 3,
      'indie developer': 2.5, 'solo developer': 3, 'small team': 2,
      'would love for you': 3, 'love to hear your thoughts': 3, 'request': 1.5,
      'collaboration': 2.5, 'sponsored': 2, 'partnership': 2.5,
    },
    MailCategory.newsletter: {
      'newsletter': 5, 'unsubscribe': 1.5, 'weekly': 2, 'monthly': 2, 'digest': 3.5,
      'roundup': 2.5, 'round-up': 2.5, 'this week in': 3, 'view in browser': 2,
      'view this email in your browser': 2.5, 'manage preferences': 1.5,
    },
    MailCategory.sale: {
      '% off': 4, 'sale': 2.5, 'discount': 3, 'deal': 2, 'deals': 2, 'save up to': 4,
      'limited time': 2.5, 'coupon': 3, 'promo code': 3, 'black friday': 4,
      'cyber monday': 4, 'free weekend': 3, 'bundle': 1.5,
    },
  };

  static ({MailCategory category, double confidence}) classify({
    required String subject,
    required String body,
    required String from,
  }) {
    final s = subject.toLowerCase();
    final b = body.length > 20000 ? body.substring(0, 20000).toLowerCase() : body.toLowerCase();
    final f = from.toLowerCase();
    final scores = <MailCategory, double>{};

    _rules.forEach((cat, phrases) {
      var score = 0.0;
      phrases.forEach((p, w) {
        if (s.contains(p)) score += w * 2;
        final hits = _count(b, p);
        if (hits > 0) score += w * (1 + (hits - 1).clamp(0, 3) * 0.25);
      });
      scores[cat] = score;
    });

    // Sender hints.
    if (f.contains('newsletter') || f.contains('news@') || f.contains('noreply') || f.contains('no-reply')) {
      scores[MailCategory.newsletter] = (scores[MailCategory.newsletter] ?? 0) + 2;
    }
    if (f.contains('pr@') || f.contains('press@') || f.contains('media@') || f.contains('pr.')) {
      scores[MailCategory.pressRelease] = (scores[MailCategory.pressRelease] ?? 0) + 2;
    }
    if (f.contains('keymailer') || f.contains('woovit') || f.contains('lurkit') || f.contains('terminals.io')) {
      scores[MailCategory.reviewCode] = (scores[MailCategory.reviewCode] ?? 0) + 4;
    }

    final sorted = scores.entries.toList()..sort((a, b) => b.value.compareTo(a.value));
    final best = sorted.first;
    if (best.value < 3) return (category: MailCategory.other, confidence: 0.2);
    final second = sorted.length > 1 ? sorted[1].value : 0;
    final conf = (best.value / (best.value + second + 2)).clamp(0.3, 0.98);
    return (category: best.key, confidence: conf.toDouble());
  }

  static int _count(String haystack, String needle) {
    var count = 0, i = 0;
    while ((i = haystack.indexOf(needle, i)) != -1) {
      count++;
      i += needle.length;
    }
    return count;
  }
}
