import { test } from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../server/classifier.js';
import { pickPressKitLinks, directUrl, extractLinks, sanitizeName } from '../server/links.js';
import { parseVersion, cmpVersion } from '../server/updater.js';
import { splitTitle, systemPrompt, userPrompt } from '../server/writer.js';
import { renderMarkdown } from '../public/markdown.js';

const cat = (subject, body, from = 'pr@studio.com') => classify({ subject, body, from }).category;

test('classifier sorts games PR mail by topic', () => {
  assert.equal(cat('Your Steam review key for Star Drifters', 'Here is your review code: XXXX. Embargo lifts Tuesday.'), 'review');
  assert.equal(cat('Play the Moonfall demo during Steam Next Fest', 'The free demo is available now.'), 'demo');
  assert.equal(cat('PRESS RELEASE: Blight Harbour announces release date', 'FOR IMMEDIATE RELEASE. Studio X today announced...'), 'press');
  assert.equal(cat('Invitation: Gamescom preview appointment', 'Book a slot with us at Gamescom. RSVP below.'), 'event');
  assert.equal(cat('This week in indie', 'Our weekly newsletter. Unsubscribe.', 'newsletter@digest.com'), 'newsletter');
  assert.equal(cat('Lunch?', 'Fancy a sandwich', 'mate@example.com'), 'other');
});

test('press kit links: keeps kits, drops social and unsubscribe', () => {
  const picked = pickPressKitLinks([
    { url: 'https://www.dropbox.com/sh/abc/xyz?dl=0', text: 'Download' },
    { url: 'https://studio.com/presskit', text: 'Press Kit' },
    { url: 'https://studio.com/unsubscribe?id=1', text: 'Unsubscribe' },
    { url: 'https://twitter.com/studio', text: 'Twitter' },
    { url: 'https://x.com/studio', text: 'X' },
    { url: 'https://cdn.studio.com/keyart.png', text: '' },
  ]);
  assert.ok(picked.includes('https://studio.com/presskit'));
  assert.ok(picked.includes('https://www.dropbox.com/sh/abc/xyz?dl=0'));
  assert.ok(picked.includes('https://cdn.studio.com/keyart.png'));
  assert.ok(!picked.some((l) => /unsubscribe|twitter|\/\/x\.com/.test(l)));
});

test('share links become direct downloads', () => {
  assert.match(directUrl('https://www.dropbox.com/s/a/b.zip?dl=0'), /dl=1/);
  assert.match(directUrl('https://drive.google.com/file/d/ABC123/view?usp=sharing'), /id=ABC123/);
  assert.equal(directUrl('https://drive.google.com/drive/folders/XYZ'), 'https://drive.google.com/drive/folders/XYZ');
});

test('link extraction skips tracking pixels', () => {
  const { links, images } = extractLinks('<a href="https://a.com/kit">Kit</a><img src="https://a.com/p.gif" width="1" height="1"><img src="https://a.com/hero.jpg">', 'see https://b.com/x.');
  assert.deepEqual(links.map((l) => l.url), ['https://a.com/kit', 'https://b.com/x']);
  assert.deepEqual(images, ['https://a.com/hero.jpg']);
});

test('filenames are sanitised', () => {
  assert.equal(sanitizeName('a/b:c*?.zip'), 'a_b_c__.zip');
  assert.equal(sanitizeName('   '), 'file');
});

test('version comparison for OTA', () => {
  assert.ok(cmpVersion(parseVersion('v0.2.5'), parseVersion('0.1.2')) > 0);
  assert.ok(cmpVersion(parseVersion('1.2.1'), parseVersion('0.9.9')) > 0);
  assert.equal(cmpVersion(parseVersion('0.1.4'), parseVersion('v0.1.4')), 0);
  assert.equal(parseVersion('nope'), null);
});

test('article helpers', () => {
  assert.deepEqual(splitTitle('# Big News\n\nBody here'), { title: 'Big News', body: 'Body here' });
  const p = systemPrompt({ authorName: 'Martin Hosking', siteName: 'Controller Nerds', styleNotes: 'Sign off cheerfully', styleSamples: ['Sample one'] });
  assert.match(p, /Martin Hosking/);
  assert.match(p, /<sample_post index="1">/);
  assert.match(p, /Never invent facts/);
});

test('markdown renderer escapes HTML', () => {
  const html = renderMarkdown('# Hi\n\n<script>alert(1)</script> **bold** [Martin: add impressions]');
  assert.ok(!html.includes('<script>'));
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /placeholder-note/);
});

test('explainImapError gives plain-English reasons', async () => {
  const { explainImapError } = await import('../server/mail.js');
  const at = { email: 'me@gmail.com', imapHost: 'imap.gmail.com', imapPort: 993 };
  const auth = await explainImapError(Object.assign(new Error('Command failed'), { authenticationFailed: true, responseText: '[AUTHENTICATIONFAILED] Invalid credentials (Failure)' }), at);
  assert.match(auth, /imap\.gmail\.com rejected the login\. The server said: “\[AUTHENTICATIONFAILED\] Invalid credentials \(Failure\)”\. Check the username and password/);
  const nf = await explainImapError(Object.assign(new Error('getaddrinfo ENOTFOUND imap.nope.test'), { code: 'ENOTFOUND' }), { ...at, imapHost: 'imap.nope.test' });
  assert.equal(nf, "Couldn't find a server called imap.nope.test.");
});

test('the writer prompt still reads well before a name and site are entered', () => {
  const p = systemPrompt({ authorName: '', siteName: '', styleNotes: '', styleSamples: [] });
  assert.match(p, /ghost-writing for a games writer, who writes for their website/);
  assert.match(p, /\[Author: add your first impressions here\]/);
  assert.doesNotMatch(p, /undefined/);
});

test('the writer has no fixed sentence-length limit: it mixes short and long sentences', () => {
  const p = systemPrompt({ authorName: 'Alex Smith', siteName: 'Site', styleNotes: '', styleSamples: ['A sample post.'] });
  assert.match(p, /Mix short punchy sentences with longer ones/);
  assert.match(p, /Match their voice, rhythm, structure/);
  assert.doesNotMatch(p, /\d+ words or fewer|word sentence limit/);
  assert.doesNotMatch(userPrompt({ category: 'press', fromName: 'PR', fromEmail: 'pr@x', subject: 'S', date: 'D', bodyText: 'Hi' }), /sentence/);
});
