import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simpleParser } from 'mailparser';
import { looksLikeHtml, normaliseBodies, sanitizeEmailHtml } from '../server/links.js';
import { buildMail } from '../server/mail.js';

const pressEngineBody = `<img style='display:block;max-width:100% !important;' src='https://u1.ct.sendgrid.net/ls/click?upn=abc' width='600'>

<h2 style="text-align: center;"><strong>Patrol the Streets of Averno City on Nintendo Switch 2</strong></h2>
<p style="margin-bottom: 15px;">&nbsp;</p>
<p style="margin-bottom: 15px;"><strong>Leamington Spa, UK - December 08, 2026:</strong> UK games publisher Kwalee is bringing The Precinct to Nintendo Switch 2.</p>
<p style="text-align: center;">Download the press kit <a href="https://u1.ct.sendgrid.net/ls/click?upn=kit123"><strong><em>here</em></strong></a></p>`;

test('spots HTML hiding in a plain-text part, but not ordinary text', () => {
  assert.equal(looksLikeHtml(pressEngineBody), true);
  assert.equal(looksLikeHtml('Hi Martin,\n\nUse <code> tags? 3 < 4 and 5 > 2.\nThanks'), false);
});

test('an email whose plain-text part is HTML reads properly and its press kit is found', async () => {
  const raw = [
    'From: Kwalee at PressEngine <press@pressengine.example>',
    'To: contact@example.com',
    'Subject: The Precinct is coming to Switch 2 next week',
    'Date: Tue, 08 Dec 2026 15:59:00 +0000',
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    '',
    pressEngineBody,
  ].join('\r\n');
  const parsed = await simpleParser(raw);
  const row = buildMail({ id: 'a1' }, '1', { uid: 7, flags: new Set() }, parsed);
  assert.doesNotMatch(row.body_text, /<p|<strong|style=/);
  assert.match(row.body_text, /Kwalee is bringing The Precinct to Nintendo Switch 2/);
  assert.match(row.preview, /^Patrol the Streets/i);
  assert.match(row.body_html, /<h2/);
  assert.deepEqual(JSON.parse(row.press_kit_links), ['https://u1.ct.sendgrid.net/ls/click?upn=kit123']);
});

test('a normal HTML email keeps its own plain text', () => {
  const { html, text } = normaliseBodies('<p>Hello <b>there</b></p>', 'Hello there');
  assert.equal(text, 'Hello there');
  assert.equal(html, '<p>Hello <b>there</b></p>');
});

test('email HTML is made safe to show', () => {
  const out = sanitizeEmailHtml(`<html><head><meta http-equiv="refresh" content="0;url=https://evil.example"><script>alert(1)</script><style>p{color:red}</style></head>
    <body onload="alert(2)"><p onclick="x()">Hi</p><a href="javascript:alert(3)">bad</a><a href="https://ok.example">ok</a>
    <iframe src="https://x.example"></iframe><form action="https://x.example"><input></form><img src="https://img.example/a.png" onerror="y()"></body></html>`);
  assert.doesNotMatch(out, /script|onload|onclick|onerror|javascript:|<iframe|<form|http-equiv/i);
  assert.match(out, /<style>p\{color:red\}<\/style>/);
  assert.match(out, /<a href="https:\/\/ok.example" target="_blank" rel="noopener noreferrer">ok<\/a>/);
  assert.match(out, /<img src="https:\/\/img.example\/a.png"/);
});
