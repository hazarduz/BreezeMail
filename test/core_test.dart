import 'package:breezemail/models.dart';
import 'package:breezemail/services/asset_downloader.dart';
import 'package:breezemail/services/classifier.dart';
import 'package:breezemail/services/html_utils.dart';
import 'package:breezemail/services/updater.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('Classifier', () {
    MailCategory c(String subject, String body, [String from = 'pr@studio.com']) =>
        Classifier.classify(subject: subject, body: body, from: from).category;

    test('review code', () {
      expect(c('Your Steam review key for Star Drifters', 'Here is your review code: XXXX-YYYY. Embargo lifts Tuesday.'), MailCategory.reviewCode);
    });
    test('demo', () {
      expect(c('Play the Moonfall demo during Steam Next Fest', 'The free demo is available now on Steam.'), MailCategory.gameDemo);
    });
    test('press release', () {
      expect(c('PRESS RELEASE: Blight Harbour announces release date', 'FOR IMMEDIATE RELEASE. Studio X today announced...'), MailCategory.pressRelease);
    });
    test('event invite', () {
      expect(c('Invitation: Gamescom preview appointment', 'We would love to book a slot with you at Gamescom. RSVP below.'), MailCategory.eventInvite);
    });
    test('fallback other', () {
      expect(c('Lunch?', 'Fancy a sandwich', 'mate@example.com'), MailCategory.other);
    });
  });

  group('Versions', () {
    test('ordering', () {
      expect(Version.tryParse('v0.2.5')! > Version.tryParse('0.1.2')!, isTrue);
      expect(Version.tryParse('1.2.1')! > Version.tryParse('0.9.9+5')!, isTrue);
      expect(Version.tryParse('0.1.4')! <= Version.tryParse('0.1.4')!, isTrue);
      expect(Version.tryParse('garbage'), isNull);
    });
  });

  group('Press kit links', () {
    test('picks kit links and skips junk', () {
      final links = [
        FoundLink('https://www.dropbox.com/sh/abc/xyz?dl=0', 'Download'),
        FoundLink('https://studio.com/presskit', 'Press Kit'),
        FoundLink('https://studio.com/unsubscribe?id=1', 'Unsubscribe'),
        FoundLink('https://twitter.com/studio', 'Twitter'),
        FoundLink('https://cdn.studio.com/keyart.png', ''),
      ];
      final picked = AssetDownloader.pickPressKitLinks(links);
      expect(picked, contains('https://studio.com/presskit'));
      expect(picked, contains('https://www.dropbox.com/sh/abc/xyz?dl=0'));
      expect(picked, contains('https://cdn.studio.com/keyart.png'));
      expect(picked.any((l) => l.contains('unsubscribe') || l.contains('twitter')), isFalse);
    });
    test('direct urls', () {
      expect(AssetDownloader.directUrl('https://www.dropbox.com/s/a/b.zip?dl=0'), contains('dl=1'));
      expect(AssetDownloader.directUrl('https://drive.google.com/file/d/ABC123/view?usp=sharing'), contains('id=ABC123'));
    });
  });

  test('html to text', () {
    expect(htmlToText('<p>Hello <b>there</b></p><p>Second</p>'), 'Hello there\n\nSecond'.replaceAll('\n\n', '\n'));
  });
}
