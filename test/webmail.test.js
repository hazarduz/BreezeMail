import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import * as wm from '../server/webmail.js';
import { createFolder } from '../server/mail.js';

test('outgoing server defaults', () => {
  assert.deepEqual(wm.smtpSettings({ imap_host: 'imap.gmail.com' }), { host: 'smtp.gmail.com', port: 465 });
  assert.deepEqual(wm.smtpSettings({ imap_host: 'imap.fastmail.com' }), { host: 'smtp.fastmail.com', port: 465 });
  assert.deepEqual(wm.smtpSettings({ imap_host: 'mail.yoursite.co.uk' }), { host: 'smtp.yoursite.co.uk', port: 465 });
  assert.deepEqual(wm.smtpSettings({ imap_host: 'outlook.office365.com' }), { host: 'smtp.office365.com', port: 465 });
  assert.deepEqual(wm.smtpSettings({ imap_host: '192.168.1.20' }), { host: '192.168.1.20', port: 465 });
  assert.deepEqual(wm.smtpSettings({ imap_host: 'imap.gmail.com', smtp_host: 'smtp.example.com', smtp_port: 587 }), { host: 'smtp.example.com', port: 587 });
  assert.equal(wm.isGmail({ imap_host: 'imap.gmail.com' }), true);
  assert.equal(wm.isGmail({ imap_host: 'imap.fastmail.com' }), false);
});

// Full round trip against a GreenMail server (docker run -p 3143:3143 -p 3025:3025 greenmail/standalone
// with users press and friend, password "secret"). Skipped when it isn't running.
const up = await new Promise((resolve) => {
  const s = net.connect({ host: '127.0.0.1', port: 3143, timeout: 500 });
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
  s.once('timeout', () => { s.destroy(); resolve(false); });
});
const acct = (u) => ({ id: `t-${u}`, imap_host: '127.0.0.1', imap_port: 3143, secure: 0, username: u, email: `${u}@localhost`, smtp_host: '127.0.0.1', smtp_port: 3025, display_name: u });

test('read, flag, reply, forward, move and delete on a real IMAP/SMTP server', { skip: !up && 'GreenMail is not running' }, async () => {
  const press = acct('press');
  const friend = acct('friend');
  const tag = `T${Date.now()}`;
  for (const f of ['Sent', 'Trash', `Work${tag}`]) await createFolder(press, 'secret', f).catch(() => {});
  await wm.sendMessage(friend, 'secret', { to: 'press@localhost', subject: `${tag} first`, body: 'One' });
  await wm.sendMessage(friend, 'secret', { to: 'press@localhost', subject: `${tag} second`, body: 'Two\nlines', attachments: [{ name: 'note.txt', type: 'text/plain', data: Buffer.from('hi there').toString('base64') }] });
  await new Promise((r) => setTimeout(r, 500));

  const found = await wm.listMessages(press, 'secret', 'INBOX', { q: `${tag} second` });
  assert.equal(found.messages.length, 1);
  const two = found.messages[0];
  assert.equal(two.attachments, true);
  assert.equal(two.seen, false);
  const m = await wm.readMessage(press, 'secret', 'INBOX', two.uid);
  assert.equal(m.from.address, 'friend@localhost');
  assert.equal(m.attachments[0].filename, 'note.txt');
  assert.equal((await wm.attachment(press, 'secret', 'INBOX', two.uid, 0)).content.toString(), 'hi there');
  assert.equal((await wm.listMessages(press, 'secret', 'INBOX', { q: `${tag} second` })).messages[0].seen, true, 'opening marks it read');

  await wm.setFlags(press, 'secret', 'INBOX', [two.uid], { seen: false, flagged: true });
  const flagged = (await wm.listMessages(press, 'secret', 'INBOX', { q: `${tag} second` })).messages[0];
  assert.deepEqual([flagged.seen, flagged.flagged], [false, true]);

  const starredOnly = await wm.listMessages(press, 'secret', 'INBOX', { starred: true });
  assert.ok(starredOnly.messages.some((x) => x.uid === two.uid) && starredOnly.messages.every((x) => x.flagged), 'starred filter');
  const withPins = await wm.listMessages(press, 'secret', 'INBOX', { pageSize: 1, pins: [{ uid_validity: found.uidValidity, uid: two.uid }, { uid_validity: found.uidValidity, uid: 999999 }, { uid_validity: 'old', uid: 1 }] });
  assert.deepEqual(withPins.pinned.map((x) => [x.uid, x.pinned]), [[two.uid, true]], 'pinned emails come back on page one');
  assert.deepEqual(withPins.stalePins.sort(), [1, 999999], 'pins to missing emails are reported');
  assert.equal(withPins.messages.length, 1, 'page size respected');

  const reply = await wm.sendMessage(press, 'secret', { to: 'friend@localhost', subject: `Re: ${tag} second`, body: 'Thanks!', reply: { folder: 'INBOX', uid: two.uid } });
  assert.equal(reply.sentFolder, 'Sent');
  await wm.sendMessage(press, 'secret', { to: 'friend@localhost', subject: `Fwd: ${tag} second`, body: 'FYI', forward: { folder: 'INBOX', uid: two.uid } });
  assert.equal((await wm.listMessages(press, 'secret', 'INBOX', { q: `${tag} second` })).messages[0].answered, true);
  const sent = await wm.listMessages(press, 'secret', 'Sent', { q: tag });
  assert.equal(sent.messages.length, 2, 'copies kept in Sent');
  await new Promise((r) => setTimeout(r, 500));
  const got = await wm.listMessages(friend, 'secret', 'INBOX', { q: tag });
  const fwd = await wm.readMessage(friend, 'secret', 'INBOX', got.messages.find((x) => x.subject.startsWith('Fwd')).uid);
  assert.match(fwd.text, /Forwarded message/);
  assert.deepEqual(fwd.attachments.map((a) => a.filename), ['note.txt'], 'forward carries the attachment');
  const re = await wm.readMessage(friend, 'secret', 'INBOX', got.messages.find((x) => x.subject.startsWith('Re')).uid);
  assert.match(re.text, /> Two/);

  const one = (await wm.listMessages(press, 'secret', 'INBOX', { q: `${tag} first` })).messages[0];
  const moved = await wm.moveMessages(press, 'secret', 'INBOX', [one.uid], `Work${tag}`);
  const inWork = (await wm.listMessages(press, 'secret', `Work${tag}`)).messages[0];
  assert.equal(moved.uidMap?.[one.uid], inWork.uid, 'move reports where the email went');
  assert.equal((await wm.listMessages(press, 'secret', `Work${tag}`)).total, 1);
  const del = await wm.deleteMessages(press, 'secret', 'INBOX', [two.uid]);
  assert.deepEqual([del.trash, del.permanent], ['Trash', false]);
  const binned = (await wm.listMessages(press, 'secret', 'Trash', { q: tag })).messages;
  assert.equal(binned.length, 1);
  const gone = await wm.deleteMessages(press, 'secret', 'Trash', binned.map((x) => x.uid));
  assert.equal(gone.permanent, true);
  assert.equal((await wm.listMessages(press, 'secret', 'Trash', { q: tag })).total, 0);
  const folders = await wm.folders(press, 'secret');
  assert.equal(folders[0].path, 'INBOX');
  assert.ok(folders.some((f) => f.specialUse === '\\Trash'));
  wm.forget(press.id);
  wm.forget(friend.id);
});
