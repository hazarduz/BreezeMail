import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { saveZip } from './folders.js';
import { EventEmitter } from 'node:events';
import { db, getSettings, getSetting, setSetting, rowToMail } from './db.js';
import { decrypt, encrypt } from './crypto.js';
import { scanAccount, fetchFull, markRead, buildMail, moveToFolder } from './mail.js';
import * as webmail from './webmail.js';
import { downloadAssets } from './downloader.js';
import { writeArticle, splitTitle, aiProvider } from './writer.js';
import { sendPost, sendDraft, articleHtml, pickFeaturedImage, UPLOADABLE } from './wordpress.js';
import { fetchStyleSamples } from './style.js';
import { looksLikeHtml, normaliseBodies, extractLinks, pickPressKitLinks, sanitizeEmailHtml } from './links.js';

/** Live events for connected browsers (SSE). */
export const bus = new EventEmitter();
bus.setMaxListeners(100);
const changed = (what) => bus.emit('event', { type: 'changed', what });

export const status = { scanning: false, scanStatus: null, errors: [], lastScan: null, busy: {} };
function setBusy(key, what) {
  if (what) status.busy[key] = what;
  else delete status.busy[key];
  changed('status');
}

// ---------- secrets ----------
export const getSecret = (name) => decrypt(getSetting(`secret:${name}`));
export const setSecret = (name, value) => setSetting(`secret:${name}`, value ? encrypt(value) : null);

// ---------- accounts ----------
export const listAccounts = () => db.prepare('SELECT * FROM accounts ORDER BY created_at').all();
export const getAccount = (id) => db.prepare('SELECT * FROM accounts WHERE id = ?').get(id);
export const publicAccount = (a) => ({
  id: a.id, email: a.email, displayName: a.display_name, imapHost: a.imap_host, imapPort: a.imap_port,
  secure: !!a.secure, username: a.username, mailbox: a.mailbox, hasPassword: !!a.password_enc, pickupFolder: a.pickup_folder || '',
  smart: a.smart !== 0, smtpHost: a.smtp_host || '', smtpPort: a.smtp_port || null, smtpDefault: webmail.smtpSettings({ ...a, smtp_host: '' }), isGmail: webmail.isGmail(a),
});
/** Smart features (scan, sort, pick up & write) on or off for one inbox. Off = plain webmail. */
export function setSmart(id, on) {
  db.prepare('UPDATE accounts SET smart = ? WHERE id = ?').run(on ? 1 : 0, id);
  changed('accounts');
  changed('mails');
}
export const passwordFor = (a) => passwordOf(a);
export function setPickupFolder(id, folder) {
  db.prepare('UPDATE accounts SET pickup_folder = ? WHERE id = ?').run(folder || null, id);
  changed('accounts');
}
function passwordOf(a) {
  const pw = decrypt(a.password_enc);
  if (!pw) throw new Error(`No password saved for ${a.email}. Edit the account to add one.`);
  return pw;
}

export function saveAccount(input, password) {
  const id = input.id || randomUUID();
  const existing = getAccount(id);
  const pwEnc = password ? encrypt(password) : existing?.password_enc ?? null;
  db.prepare(`INSERT INTO accounts(id, email, display_name, imap_host, imap_port, secure, username, mailbox, password_enc, smtp_host, smtp_port, smart)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET email=excluded.email, display_name=excluded.display_name,
    imap_host=excluded.imap_host, imap_port=excluded.imap_port, secure=excluded.secure, username=excluded.username,
    mailbox=excluded.mailbox, password_enc=excluded.password_enc, smtp_host=excluded.smtp_host, smtp_port=excluded.smtp_port`).run(
    id, input.email, input.displayName || '', input.imapHost, Number(input.imapPort) || 993, input.secure ? 1 : 0,
    input.username || input.email, input.mailbox || 'INBOX', pwEnc,
    String(input.smtpHost || '').trim() || null, Number(input.smtpPort) || null, input.smart === undefined ? (existing?.smart ?? 1) : input.smart ? 1 : 0,
  );
  webmail.forget(id);
  changed('accounts');
  return getAccount(id);
}
export function deleteAccount(id) {
  webmail.forget(id);
  db.prepare('DELETE FROM pins WHERE account_id = ?').run(id);
  db.prepare('DELETE FROM accounts WHERE id = ?').run(id);
  changed('accounts');
}
export function accountRowFor(input, password) {
  return { id: input.id || 'test', email: input.email, imap_host: input.imapHost, imap_port: Number(input.imapPort) || 993,
    secure: input.secure ? 1 : 0, username: input.username || input.email, mailbox: input.mailbox || 'INBOX', password };
}

// An email the smart inbox kept may come from any folder (Pick up in the Mail view).
const inMailFolder = (account, mail) => (mail.folder ? { ...account, mailbox: mail.folder } : account);

// ---------- mails ----------
// Emails saved before 0.9.2 whose "plain text" part was really HTML source: tidy their
// text, preview and press kit links once, so they read properly and the AI gets clean text.
export function repairHtmlBodies() {
  const rows = db.prepare(`SELECT key, body_text, body_html, press_kit_links FROM mails WHERE body_text LIKE '%<%'`).all();
  let fixed = 0;
  const upd = db.prepare('UPDATE mails SET body_text = ?, body_html = ?, preview = ?, press_kit_links = ? WHERE key = ?');
  for (const r of rows) {
    if (!looksLikeHtml(r.body_text)) continue;
    const { html, text } = normaliseBodies(r.body_html, r.body_text);
    const preview = text.replace(/\s+/g, ' ').trim();
    const kit = [...new Set([...JSON.parse(r.press_kit_links || '[]'), ...pickPressKitLinks(extractLinks(html, text).links)])];
    upd.run(text.slice(0, 60000), html.length > 400000 ? '' : html, preview.length > 240 ? `${preview.slice(0, 240)}…` : preview, JSON.stringify(kit), r.key);
    fixed++;
  }
  // Press kit links behind "click here" wording, in emails saved before this was understood.
  const upKit = db.prepare('UPDATE mails SET press_kit_links = ? WHERE key = ?');
  for (const r of db.prepare(`SELECT key, body_text, body_html, press_kit_links FROM mails WHERE body_html != '' AND download_folder IS NULL`).all()) {
    const old = JSON.parse(r.press_kit_links || '[]');
    const kit = [...new Set([...old, ...pickPressKitLinks(extractLinks(r.body_html, r.body_text).links)])];
    if (kit.length !== old.length) { upKit.run(JSON.stringify(kit), r.key); fixed++; }
  }
  return fixed;
}
if (!getSetting('repaired:htmlBodies')) {
  try { repairHtmlBodies(); } catch (e) { console.error('Tidying old HTML emails failed:', e.message); }
  setSetting('repaired:htmlBodies', true);
}

export function listMails() {
  return db.prepare(`SELECT key, account_id, uid, uid_validity, from_name, from_email, subject, date, preview, category, confidence,
    manual_category, seen_on_server, status, attachment_names, press_kit_links, download_folder, downloaded_files, manual_links, partial, moved_to, wp_edit_link, wp_sent_at
    FROM mails WHERE account_id IN (SELECT id FROM accounts WHERE smart != 0) ORDER BY date DESC LIMIT 5000`).all().map((r) => rowToMail(r, { withBody: false }));
}
export const getMail = (key) => rowToMail(db.prepare('SELECT * FROM mails WHERE key = ?').get(key));

function updateMail(key, fields) {
  const cols = Object.keys(fields);
  if (!cols.length) return;
  db.prepare(`UPDATE mails SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE key = ?`).run(...cols.map((c) => fields[c]), key);
  changed('mails');
}
export const setCategory = (key, category) => updateMail(key, { category, manual_category: 1 });
export const setStatus = (key, s) => updateMail(key, { status: s });

const insertMail = db.prepare(`INSERT OR IGNORE INTO mails(key, account_id, uid, uid_validity, from_name, from_email, subject, date, preview,
  body_text, body_html, category, confidence, seen_on_server, attachment_names, press_kit_links, partial, folder)
  VALUES(:key, :account_id, :uid, :uid_validity, :from_name, :from_email, :subject, :date, :preview, :body_text, :body_html,
  :category, :confidence, :seen_on_server, :attachment_names, :press_kit_links, :partial, :folder)`);

export async function scanAll() {
  if (status.scanning) return { found: 0, errors: ['A scan is already running.'] };
  const settings = getSettings();
  status.scanning = true;
  status.errors = [];
  changed('status');
  let found = 0;
  try {
    const known = new Set(db.prepare('SELECT key FROM mails').all().map((r) => r.key));
    for (const a of listAccounts().filter((x) => x.smart !== 0)) {
      status.scanStatus = `Scanning ${a.display_name || a.email}…`;
      changed('status');
      try {
        const rows = await scanAccount(a, passwordOf(a), {
          days: settings.daysToScan,
          unreadOnly: settings.unreadOnly,
          maxMessages: settings.maxPerAccount,
          knownKeys: known,
          onProgress: (s) => { status.scanStatus = s; changed('status'); },
        });
        for (const r of rows) found += insertMail.run(r).changes;
      } catch (e) {
        status.errors.push(`${a.display_name || a.email}: ${friendly(e)}`);
      }
    }
  } finally {
    status.scanning = false;
    status.scanStatus = null;
    status.lastScan = new Date().toISOString();
    changed('mails');
  }
  return { found, errors: status.errors };
}

export function friendly(e) {
  if (e?.userFacing) return e.message;
  const s = String(e?.responseText || e?.message || e);
  if (e?.authenticationFailed || /AUTHENTICATIONFAILED|invalid credentials|LOGIN failed|Authentication failed/i.test(s)) {
    return 'Login failed. Check the password (most providers need an app password).';
  }
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH/.test(s)) return 'Could not reach the mail server.';
  return s;
}

// ---------- actions ----------
/** "I'm interested": mark read on the server + download press kit/images. */
export async function markInterested(key) {
  let mail = getMail(key);
  if (!mail) throw new Error('Email not found.');
  const account = getAccount(mail.accountId);
  if (!account) throw new Error('That account no longer exists.');
  const pw = passwordOf(account);
  if (mail.movedTo) throw Object.assign(new Error(`This email was moved to ${mail.movedTo} on your mail server, so BreezeMail can't fetch it again.`), { userFacing: true });
  try {
    setBusy(key, 'Marking as read…');
    await markRead(inMailFolder(account, mail), pw, mail);
    updateMail(key, { seen_on_server: 1, status: mail.status === 'pickedUp' ? 'pickedUp' : 'interested' });

    setBusy(key, 'Fetching full email…');
    const { msg, parsed } = await fetchFull(inMailFolder(account, mail), pw, mail);
    if (mail.partial) {
      const fresh = buildMail(account, mail.uidValidity, msg, parsed);
      updateMail(key, {
        preview: fresh.preview, body_text: fresh.body_text, body_html: fresh.body_html, attachment_names: fresh.attachment_names,
        press_kit_links: fresh.press_kit_links, partial: 0, ...(mail.manualCategory ? {} : { category: fresh.category }),
      });
      mail = getMail(key);
    }
    setBusy(key, 'Downloading press kit…');
    const limitMb = Number(getSettings().maxDownloadMb);
    const r = await downloadAssets(mail, parsed, { onProgress: (s) => setBusy(key, s), maxBytes: limitMb > 0 ? limitMb * 1024 * 1024 : 0 });
    updateMail(key, { download_folder: r.folder, downloaded_files: JSON.stringify(r.files), manual_links: JSON.stringify(r.manual) });
    const result = getMail(key);
    result.skipped = r.skipped; // files over the size limit
    if (getSettings().serverZipFolder && r.files.length) {
      setBusy(key, 'Saving zip to your folder…');
      try {
        result.savedZip = await saveZipToServer(key);
      } catch (e) {
        result.savedZipError = e.message; // the downloads still worked, so don't fail the whole action
      }
    }
    return result;
  } finally {
    setBusy(key, null);
  }
}

/** Saves the mail's downloaded files as a zip in the folder chosen in Settings → Downloads. */
export async function saveZipToServer(key) {
  const mail = getMail(key);
  const folder = getSettings().serverZipFolder;
  if (!folder) throw new Error('Choose a folder in Settings → Downloads first.');
  if (!mail?.downloadFolder) throw new Error('Nothing has been downloaded for this email yet.');
  const source = path.join(config.downloadsDir, mail.downloadFolder);
  if (!source.startsWith(config.downloadsDir + path.sep) || !fs.existsSync(source)) throw new Error("This email's downloads are missing.");
  return saveZip(source, folder, mail.downloadFolder);
}

export function requireWriter() {
  const ai = aiProvider(getSettings(), getSecret);
  if (ai.missing) throw Object.assign(new Error(ai.missing), { userFacing: true });
  return ai;
}

async function moveIfChosen(mail) {
  const account = getAccount(mail.accountId);
  const folder = account?.pickup_folder;
  if (!folder || mail.movedTo) return {};
  if (folder === (mail.folder || account.mailbox || 'INBOX')) return {};
  try {
    setBusy(mail.key, `Moving to ${folder}…`);
    await moveToFolder(inMailFolder(account, mail), passwordOf(account), mail, folder);
    updateMail(mail.key, { moved_to: folder, seen_on_server: 1 });
    return { movedTo: folder };
  } catch (e) {
    return { moveError: `Picked up, but couldn't move it to ${folder}: ${e.message}` };
  } finally {
    setBusy(mail.key, null);
  }
}

/** "Pick up": mark read, grab assets, and have the AI write a draft post. */
export async function pickUp(key) {
  requireWriter();
  let mail = getMail(key);
  if (!mail) throw new Error('Email not found.');
  // Very long emails are only half-read by the scan: get the whole text first, so the AI sees all of it.
  if (mail.partial && !mail.movedTo) mail = await fullBody(key);
  updateMail(key, { status: 'pickedUp' });
  // Start writing straight away. The press kit (which can take a while) downloads at the same time.
  const art = startArticle(key);
  const retry = mail.downloadFolder && !mail.downloadedFiles.length && mail.manualLinks.length && !mail.movedTo;
  const needKit = !mail.downloadFolder || retry;
  (async () => {
    const done = { type: 'pickup-done', key, articleId: art };
    if (needKit) {
      try {
        const r = await markInterested(key);
        Object.assign(done, { files: r.downloadedFiles.length, manual: r.manualLinks.length, skipped: r.skipped, savedZipError: r.savedZipError });
      } catch (e) {
        done.error = `The draft is being written, but the press kit couldn't be downloaded: ${e.message}`;
      }
    }
    // Tidy the real inbox, if you chose a folder for this account. BreezeMail keeps
    // its own copy, so the article, email and press kit all still work afterwards.
    Object.assign(done, await moveIfChosen(getMail(key)));
    changed('mails');
    bus.emit('event', done);
  })();
  return { mail: getMail(key), articleId: art, kitPending: needKit };
}

/** Reads the whole of an email the scan only partly read, and stores it. */
async function fullBody(key) {
  const mail = getMail(key);
  const account = getAccount(mail.accountId);
  try {
    setBusy(key, 'Fetching full email…');
    const { msg, parsed } = await fetchFull(inMailFolder(account, mail), passwordOf(account), mail);
    const fresh = buildMail(account, mail.uidValidity, msg, parsed);
    updateMail(key, {
      preview: fresh.preview, body_text: fresh.body_text, body_html: fresh.body_html, attachment_names: fresh.attachment_names,
      press_kit_links: fresh.press_kit_links, partial: 0, ...(mail.manualCategory ? {} : { category: fresh.category }),
    });
  } catch { /* write from what we have */ } finally {
    setBusy(key, null);
  }
  return getMail(key);
}

// ---------- Mail view (webmail) ----------
/** Account + password for the Mail view, or a friendly error. */
export function mailAccount(id) {
  const a = getAccount(id);
  if (!a) throw Object.assign(new Error('That account no longer exists.'), { userFacing: true, status: 404 });
  return { account: a, password: passwordOf(a) };
}

// ---------- pinned emails (Mail view) ----------
/** Pins in a folder: [{ uid_validity, uid }], most recently pinned first. */
export function pinsIn(accountId, folder) {
  return db.prepare('SELECT uid_validity, uid FROM pins WHERE account_id = ? AND folder = ? ORDER BY pinned_at DESC, rowid DESC').all(accountId, folder);
}
export function setPinned(accountId, folder, uidValidity, uids, on) {
  for (const uid of [].concat(uids).map(Number).filter((u) => u > 0)) {
    if (on) db.prepare('INSERT OR IGNORE INTO pins (account_id, folder, uid_validity, uid) VALUES (?, ?, ?, ?)').run(accountId, folder, String(uidValidity), uid);
    else db.prepare('DELETE FROM pins WHERE account_id = ? AND folder = ? AND uid_validity = ? AND uid = ?').run(accountId, folder, String(uidValidity), uid);
  }
}
/** A pinned email that moved keeps its pin in the new folder (when the server says where it went). */
export function movePins(accountId, folder, uidValidity, uids, moved) {
  for (const uid of [].concat(uids).map(Number)) {
    const to = moved?.uidMap?.[uid];
    if (to && moved.uidValidity) db.prepare('UPDATE OR REPLACE pins SET folder = ?, uid_validity = ?, uid = ? WHERE account_id = ? AND folder = ? AND uid_validity = ? AND uid = ?').run(moved.dest, String(moved.uidValidity), to, accountId, folder, String(uidValidity), uid);
    else setPinned(accountId, folder, uidValidity, [uid], false);
  }
}

// Emails the smart inbox kept a copy of, matched by account, folder and UID.
function storedRows(account, folder, uidValidity, uids) {
  if (!uids.length) return [];
  const scanned = account.mailbox || 'INBOX';
  return db.prepare(`SELECT key, folder, uid FROM mails WHERE account_id = ? AND uid_validity = ? AND uid IN (${uids.map(() => '?').join(',')})`)
    .all(account.id, String(uidValidity), ...uids.map(Number))
    .filter((r) => (r.folder || scanned) === folder);
}

/** Keeps the smart inbox in step after something changes in the Mail view. */
export function syncStored(account, folder, uidValidity, uids, change) {
  const rows = storedRows(account, folder, uidValidity, [].concat(uids));
  for (const r of rows) {
    if (change.seen !== undefined) updateMail(r.key, { seen_on_server: change.seen ? 1 : 0 });
    if (change.movedTo) {
      const hasArticle = db.prepare('SELECT 1 FROM articles WHERE mail_key = ?').get(r.key);
      // Deleted and never written up: drop it from the smart inbox too.
      if (change.deleted && !hasArticle) { db.prepare('DELETE FROM mails WHERE key = ?').run(r.key); changed('mails'); } else updateMail(r.key, { moved_to: change.movedTo });
    }
  }
  return rows.length;
}

/** Brings an email from any folder into the smart inbox, so Pick up and I'm interested work on it. Returns its key. */
export async function importFromMailView(accountId, folder, uid) {
  const { account, password } = mailAccount(accountId);
  if (account.smart === 0) throw Object.assign(new Error(`Smart features are off for ${account.email}. Turn them on in Accounts to pick up its emails.`), { userFacing: true });
  const { msg, parsed, uidValidity } = await webmail.rawMessage(account, password, folder, uid);
  const existing = storedRows(account, folder, uidValidity, [Number(uid)])[0];
  if (existing) return existing.key;
  const row = buildMail(account, uidValidity, msg, parsed);
  if (folder !== (account.mailbox || 'INBOX')) {
    row.key = `${account.id}:${folder}:${uidValidity}:${msg.uid}`;
    row.folder = folder;
  }
  insertMail.run(row);
  changed('mails');
  return row.key;
}

// ---------- WordPress ----------
/** How BreezeMail is connected to WordPress: 'key' (Mail app key), 'password' (Application Password) or ''. */
export function wpMode() {
  const s = getSettings();
  if (!s.wpUrl) return '';
  if (s.wpMethod === 'key') return getSecret('wordpress-key') ? 'key' : '';
  return s.wpUser && getSecret('wordpress') ? 'password' : '';
}
export const wpConn = () => {
  const s = getSettings();
  return { mode: wpMode(), url: s.wpUrl, user: s.wpUser, password: getSecret('wordpress'), key: getSecret('wordpress-key'), appId: s.wpAppId };
};
/** Who sent the email, for the "From email" box beside a draft. */
const mailSource = (mail) => mail && {
  from: mail.fromName && mail.fromEmail ? `${mail.fromName} <${mail.fromEmail}>` : mail.fromEmail || mail.fromName,
  subject: mail.subject,
  date: mail.date,
};
const notConnected = () => Object.assign(new Error('Connect your WordPress site in Settings → WordPress first.'), { userFacing: true });

/** Images from the email's press kit that could be the featured image, best guess first. */
export function articleImages(articleId) {
  const a = getArticle(articleId);
  const mail = a && getMail(a.mail_key);
  if (!mail?.downloadFolder) return { images: [], suggested: '' };
  const dir = path.join(config.downloadsDir, mail.downloadFolder);
  const images = mail.downloadedFiles.filter((f) => UPLOADABLE.includes(path.extname(f).toLowerCase()));
  return { images, suggested: pickFeaturedImage(dir, images) };
}

/** Sends (or re-sends) an article to WordPress. */
export async function sendToWordPress(articleId, { status, category, image } = {}) {
  const a = getArticle(articleId);
  if (!a) throw new Error('Article not found.');
  if (a.state !== 'ready') throw Object.assign(new Error('Wait for the article to finish writing first.'), { userFacing: true });
  const s = getSettings();
  const mail = getMail(a.mail_key);
  let imageFile = '';
  if (image && mail?.downloadFolder) {
    const dir = path.join(config.downloadsDir, mail.downloadFolder);
    const f = path.join(dir, path.basename(String(image)));
    if (f.startsWith(config.downloadsDir + path.sep) && fs.existsSync(f)) imageFile = f;
  }
  const conn = wpConn();
  if (!conn.mode) throw notConnected();
  const st = ['draft', 'pending', 'publish'].includes(status) ? status : s.wpStatus || 'draft';
  const cat = Number(category ?? s.wpCategory) || 0;
  const r = conn.mode === 'key'
    // Mail app keys only make new drafts (no updates, images or categories).
    ? await sendDraft(conn, { title: a.title, content: articleHtml(a.body), source: mailSource(mail) })
    : await sendPost(conn, { title: a.title, body: a.body, status: st, categories: cat ? [cat] : [], imageFile, existingId: a.wp_id });
  db.prepare('UPDATE articles SET wp_id=?, wp_link=?, wp_edit_link=?, wp_status=?, wp_sent_at=? WHERE id=?')
    .run(r.id, r.link, r.editLink, r.status, new Date().toISOString(), a.id);
  changed('articles');
  return r;
}

/**
 * Sends the email itself (or the part you selected) to WordPress as a draft.
 * Only with a Mail app key: that's what the email drafts plugin is for.
 */
export async function sendMailToWordPress(key, { title, content } = {}) {
  const mail = getMail(key);
  if (!mail) throw Object.assign(new Error('Email not found.'), { userFacing: true });
  const conn = wpConn();
  if (conn.mode !== 'key') throw notConnected();
  let body = String(content || '').trim();
  if (!body) {
    body = mail.bodyHtml ? sanitizeEmailHtml(mail.bodyHtml) : mail.bodyText;
    if (Buffer.byteLength(body) > 500_000) body = mail.bodyText; // the site's limit; the text alone is far smaller
  }
  if (!body.trim()) throw Object.assign(new Error('This email has no text to send.'), { userFacing: true });
  const r = await sendDraft(conn, { title: String(title || '').trim() || mail.subject, content: body, source: mailSource(mail) });
  updateMail(key, { wp_edit_link: r.editLink, wp_sent_at: new Date().toISOString() });
  return r;
}

// ---------- articles ----------
export const listArticles = () => db.prepare(`SELECT a.*, m.subject AS mail_subject, m.from_name, m.from_email, m.category,
    m.download_folder AS kit_folder, m.downloaded_files AS kit_files
  FROM articles a LEFT JOIN mails m ON m.key = a.mail_key ORDER BY a.created_at DESC`).all()
  .map(({ kit_files: files, ...a }) => {
    let n = 0;
    try { n = JSON.parse(files || '[]').length; } catch { /* ignore */ }
    return { ...a, kit_files: n };
  });
export const getArticle = (id) => db.prepare('SELECT * FROM articles WHERE id = ?').get(id);
export function updateArticle(id, { title, body }) {
  db.prepare('UPDATE articles SET title = COALESCE(?, title), body = COALESCE(?, body) WHERE id = ?').run(title ?? null, body ?? null, id);
  changed('articles');
}
export function deleteArticle(id) {
  db.prepare('DELETE FROM articles WHERE id = ?').run(id);
  changed('articles');
}

/** Starts (or restarts) writing the article for a mail in the background. Returns the article id. */
export function startArticle(mailKey) {
  const mail = getMail(mailKey);
  let art = db.prepare('SELECT * FROM articles WHERE mail_key = ?').get(mailKey);
  if (!art) {
    const id = randomUUID();
    db.prepare(`INSERT INTO articles(id, mail_key, title, body, state, created_at) VALUES(?,?,?,?, 'writing', ?)`).run(id, mailKey, mail.subject, '', new Date().toISOString());
    art = getArticle(id);
  } else {
    db.prepare(`UPDATE articles SET state='writing', error=NULL, body='' WHERE id = ?`).run(art.id);
  }
  changed('articles');
  const id = art.id;
  (async () => {
    let settings = getSettings();
    if (!settings.styleSamples.length) {
      await refreshStyleSamples().catch(() => {});
      settings = getSettings();
    }
    let last = 0;
    try {
      requireWriter();
      const { text } = await writeArticle({
        settings,
        getSecret,
        mail,
        onNote: (note) => bus.emit('event', { type: 'article-note', id, note }),
        onText: (t) => {
          const now = Date.now();
          if (t && now - last < 150) return;
          last = now;
          const { title, body } = splitTitle(t);
          bus.emit('event', { type: 'article', id, title: title || mail.subject, body });
        },
      });
      const { title, body } = splitTitle(text);
      db.prepare(`UPDATE articles SET title=?, body=?, state='ready', error=NULL WHERE id=?`).run(title || mail.subject, body, id);
    } catch (e) {
      db.prepare(`UPDATE articles SET state='failed', error=? WHERE id=?`).run(String(e.message || e), id);
    }
    changed('articles');
  })();
  return id;
}

export async function refreshStyleSamples() {
  const s = getSettings();
  if (!s.styleFeedUrl?.trim()) throw Object.assign(new Error("Enter your site's feed address first (e.g. https://www.yourwpsite.com/feed/)."), { userFacing: true });
  if (!s.authorName?.trim()) throw Object.assign(new Error('Enter your name first, so BreezeMail can find your posts.'), { userFacing: true });
  const samples = await fetchStyleSamples({ feedUrl: s.styleFeedUrl, author: s.authorName });
  if (samples.length) {
    setSetting('app', { ...getSettings(), styleSamples: samples });
    changed('settings');
  }
  return samples.length;
}

// ---------- background scanning ----------
let timer = null;
export function scheduleScans() {
  clearInterval(timer);
  const mins = Number(getSettings().scanIntervalMinutes) || 0;
  if (mins > 0) timer = setInterval(() => { if (listAccounts().length) scanAll().catch(() => {}); }, mins * 60_000);
}
