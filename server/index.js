import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { ZipArchive } from 'archiver';
import { config } from './config.js';
import { db, getSettings, saveSettings, getSetting, setSetting } from './db.js';
import { hashPassword, verifyPassword, randomToken } from './crypto.js';
import { CATEGORIES } from './classifier.js';
import { PRESETS, presetFor, discover, testConnection, explainImapError, listFolders, createFolder } from './mail.js';
import { IMAGE_EXT, sanitizeName, sanitizeEmailHtml } from './links.js';
import { checkForUpdate, applyUpdate, collectUpdateHelpers } from './updater.js';
import * as core from './core.js';
import * as webmail from './webmail.js';
import { listModels } from './gemini.js';
import { PROVIDERS, providerReady, listProviderModels } from './writer.js';
import { pullOllamaModel } from './openai-compat.js';
import { testWordPress, listCategories, normaliseSiteUrl, discoverSite, checkDraftKey, KEY_PATTERN, APP_ID_PATTERN, WordPressError } from './wordpress.js';
import { browse, makeFolder, checkWritableFolder, diagnoseFolder, whoAmI } from './folders.js';

const app = express();
if (config.trustProxy) app.set('trust proxy', true);
const jsonSmall = express.json({ limit: '2mb' });
const jsonLarge = express.json({ limit: '40mb' }); // sending email with attachments
app.use((req, res, next) => (/^\/api\/webmail\/[^/]+\/send$/.test(req.path) ? jsonLarge : jsonSmall)(req, res, next));
app.use(cookieParser());

// ---------- auth ----------
// A single owner logs in with an email address and password (both are for
// BreezeMail itself, not for any of the inboxes it scans).
const normEmail = (e) => String(e || '').trim().toLowerCase();
const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) && e.length <= 254;
const loginEmail = () => getSetting('authEmail', '');

if (config.resetLogin) {
  // Forgotten login: wipe it so the first-run screen appears again. Mail, articles and keys are kept.
  setSetting('auth', null);
  setSetting('authEmail', null);
  db.prepare('DELETE FROM sessions').run();
  console.warn('[auth] BREEZEMAIL_RESET_LOGIN=true: login cleared. Create a new one in the browser, then remove this variable.');
} else if (config.initialPassword && !getSetting('auth')) {
  setSetting('auth', hashPassword(config.initialPassword));
  if (validEmail(normEmail(config.initialEmail))) setSetting('authEmail', normEmail(config.initialEmail));
}
const SESSION_DAYS = 30;
const loginAttempts = new Map();

function sessionValid(token) {
  if (!token) return false;
  const row = db.prepare('SELECT expires FROM sessions WHERE token = ?').get(token);
  return !!row && row.expires > Date.now();
}
function startSession(req, res) {
  const token = randomToken();
  db.prepare('INSERT INTO sessions(token, expires) VALUES(?, ?)').run(token, Date.now() + SESSION_DAYS * 86400_000);
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
  res.cookie('bm_session', token, { httpOnly: true, sameSite: 'lax', secure: req.secure, maxAge: SESSION_DAYS * 86400_000 });
}

app.get('/api/auth/status', (req, res) => {
  res.json({
    configured: !!getSetting('auth'),
    hasEmail: !!loginEmail(), // false only for installs set up before email logins existed
    loggedIn: sessionValid(req.cookies.bm_session),
    version: config.version,
  });
});
app.post('/api/auth/setup', (req, res) => {
  if (getSetting('auth')) return res.status(409).json({ error: 'Already set up.' });
  const email = normEmail(req.body?.email);
  const pw = String(req.body?.password || '');
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (pw.length < 8) return res.status(400).json({ error: 'Use at least 8 characters for the password.' });
  setSetting('auth', hashPassword(pw));
  setSetting('authEmail', email);
  startSession(req, res);
  res.json({ ok: true });
});
app.post('/api/auth/login', (req, res) => {
  const ip = req.ip;
  const a = loginAttempts.get(ip) || { n: 0, until: 0 };
  if (a.until > Date.now()) return res.status(429).json({ error: 'Too many attempts. Wait a minute.' });
  const email = normEmail(req.body?.email);
  const stored = loginEmail();
  const pwOk = verifyPassword(String(req.body?.password || ''), getSetting('auth'));
  if (!stored && !validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!pwOk || (stored && email !== stored)) {
    a.n++;
    if (a.n >= 5) { a.until = Date.now() + 60_000; a.n = 0; }
    loginAttempts.set(ip, a);
    return res.status(401).json({ error: 'Wrong email or password.' });
  }
  if (!stored) setSetting('authEmail', email); // upgrading from a password-only login
  loginAttempts.delete(ip);
  startSession(req, res);
  res.json({ ok: true });
});
app.post('/api/auth/logout', (req, res) => {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(req.cookies.bm_session || '');
  res.clearCookie('bm_session').json({ ok: true });
});

app.use('/api', (req, res, next) => (sessionValid(req.cookies.bm_session) ? next() : res.status(401).json({ error: 'Not logged in.' })));

const wrap = (fn) => (req, res) => Promise.resolve(fn(req, res)).catch((e) => res.status(400).json({ error: core.friendly(e) }));

// ---------- state ----------
function publicSettings() {
  const s = getSettings();
  return { ...s, hasAnthropicKey: !!core.getSecret('anthropic'), hasGeminiKey: !!core.getSecret('gemini'), aiKeys: Object.fromEntries(Object.keys(PROVIDERS).map((p) => [p, !!core.getSecret(p)])), aiProviders: PROVIDERS, hasGithubToken: !!core.getSecret('github'), hasWpPassword: !!core.getSecret('wordpress'), wpMode: core.wpMode(), loginEmail: loginEmail(), updateMode: config.updateMode, runningAs: whoAmI() };
}
app.get('/api/state', (req, res) => {
  res.json({
    version: config.version,
    categories: CATEGORIES,
    presets: PRESETS.map(({ name, domains, help }) => ({ name, domains, help })),
    accounts: core.listAccounts().map(core.publicAccount),
    settings: publicSettings(),
    status: core.status,
  });
});

app.get('/api/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(': hello\n\n');
  const send = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
  const ping = setInterval(() => res.write(': ping\n\n'), 25000);
  core.bus.on('event', send);
  req.on('close', () => { clearInterval(ping); core.bus.off('event', send); });
});

// ---------- accounts ----------
app.get('/api/accounts/preset', wrap(async (req, res) => {
  const email = String(req.query.email || '');
  const p = presetFor(email);
  if (p) return res.json({ name: p.name, host: p.host, port: p.port, secure: true, help: p.help });
  const d = await discover(email);
  res.json(d || {});
}));
app.post('/api/accounts', wrap(async (req, res) => {
  const input = req.body || {};
  if (!String(input.email || '').includes('@')) throw new Error('Enter a valid email address.');
  if (!input.imapHost) {
    const p = presetFor(input.email) || (await discover(input.email));
    Object.assign(input, { imapHost: p.host, imapPort: p.port, secure: p.secure ?? true });
  }
  const existing = input.id ? core.getAccount(input.id) : null;
  const pw = input.password || (existing ? (await import('./crypto.js')).decrypt(existing.password_enc) : '');
  if (!pw) throw new Error('Enter the password (or app password).');
  try {
    await testConnection(core.accountRowFor(input), pw);
  } catch (e) {
    const err = new Error(await explainImapError(e, { email: input.email, imapHost: input.imapHost, imapPort: input.imapPort || 993 }));
    err.userFacing = true;
    throw err;
  }
  const saved = core.saveAccount(input, input.password || null);
  res.json(core.publicAccount(saved));
  if (core.listAccounts().length) core.scanAll().catch(() => {});
}));
app.delete('/api/accounts/:id', (req, res) => {
  core.deleteAccount(req.params.id);
  res.json({ ok: true });
});

// ---------- mails ----------
app.get('/api/mails', (req, res) => res.json(core.listMails()));
app.get('/api/mails/:key', (req, res) => {
  const m = core.getMail(req.params.key);
  if (!m) return res.status(404).json({ error: 'Not found' });
  const art = db.prepare('SELECT id, title, state FROM articles WHERE mail_key = ?').get(m.key);
  const { bodyHtml, ...rest } = m; // the HTML is shown via /view, not sent with the details
  res.json({ ...rest, article: art || null });
});
// The email as its sender designed it, for a sandboxed frame in the app. Scripts are
// stripped and blocked; images and styles load from the sender's servers.
function sendEmailHtml(res, cleanHtml) {
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><base target="_blank">
<style>html{background:#fff;color-scheme:light}body{margin:0;padding:16px;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1a1a1a;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}</style>`;
  let html = cleanHtml;
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (h) => `${h}${head}`) : `<!doctype html><html><head>${head}</head><body>${html}</body></html>`;
  res.set({
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; img-src * data: cid:; style-src * 'unsafe-inline'; font-src * data:; media-src *; base-uri 'self'; form-action 'none'; frame-ancestors 'self'",
    'Cache-Control': 'private, max-age=300',
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  res.send(html);
}
app.get('/api/mails/:key/view', (req, res) => {
  const m = core.getMail(req.params.key);
  if (!m?.bodyHtml) return res.status(404).end();
  sendEmailHtml(res, sanitizeEmailHtml(m.bodyHtml));
});
// ---------- "after pick up, move to…" folders ----------
function accountOr404(id) {
  const a = core.getAccount(id);
  if (!a) throw Object.assign(new Error('That account no longer exists.'), { userFacing: true });
  return a;
}
const imapFail = (a) => async (e) => { throw Object.assign(new Error(e.userFacing ? e.message : await explainImapError(e, { email: a.email, imapHost: a.imap_host, imapPort: a.imap_port })), { userFacing: true }); };
app.get('/api/accounts/:id/folders', wrap(async (req, res) => {
  const a = accountOr404(req.params.id);
  res.json({ folders: await listFolders(a, core.passwordFor(a)).catch(imapFail(a)), scanned: a.mailbox || 'INBOX' });
}));
app.post('/api/accounts/:id/folders', wrap(async (req, res) => {
  const a = accountOr404(req.params.id);
  const name = String(req.body?.name || '').trim();
  if (!name || /[\r\n*%]/.test(name)) throw new Error('Enter a folder name.');
  // "Press/Covered" means a sub-folder, whatever separator this server uses (often "." or "/").
  const existing = await listFolders(a, core.passwordFor(a)).catch(imapFail(a));
  const sep = existing.find((f) => f.path === 'INBOX')?.delimiter || existing[0]?.delimiter || '/';
  const wanted = name.split(/[\/\\]/).map((x) => x.trim()).filter(Boolean).join(sep);
  if (existing.some((f) => f.path.toLowerCase() === wanted.toLowerCase())) return res.json({ path: existing.find((f) => f.path.toLowerCase() === wanted.toLowerCase()).path, folders: existing });
  const path = await createFolder(a, core.passwordFor(a), wanted).catch(imapFail(a));
  res.json({ path, folders: await listFolders(a, core.passwordFor(a)).catch(imapFail(a)) });
}));
// ---------- Mail view (webmail) ----------
// Every route works on one account's folder; uids are the server's message numbers.
const mailRoute = (fn) => wrap(async (req, res) => {
  const { account, password } = core.mailAccount(req.params.id);
  try {
    await fn(req, res, account, password);
  } catch (e) {
    if (e.userFacing || res.headersSent) throw e;
    await imapFail(account)(e);
  }
});
const folderOf = (req) => String(req.query.folder || req.body?.folder || 'INBOX');
app.put('/api/accounts/:id/smart', wrap(async (req, res) => {
  accountOr404(req.params.id);
  core.setSmart(req.params.id, !!req.body?.smart);
  res.json({ ok: true });
  if (req.body?.smart) core.scanAll().catch(() => {});
}));
app.get('/api/webmail/:id/folders', mailRoute(async (req, res, a, pw) => res.json({ folders: await webmail.folders(a, pw) })));
app.get('/api/webmail/:id/messages', mailRoute(async (req, res, a, pw) => {
  const folder = folderOf(req);
  const r = await webmail.listMessages(a, pw, folder, {
    page: Math.max(0, Number(req.query.page) || 0), pageSize: Math.min(500, Math.max(10, Number(req.query.size) || 50)),
    q: String(req.query.q || '').trim(), unread: req.query.unread === '1', starred: req.query.starred === '1', pins: core.pinsIn(a.id, folder),
  });
  for (const p of core.pinsIn(a.id, folder)) if (p.uid_validity !== r.uidValidity || r.stalePins.includes(Number(p.uid))) core.setPinned(a.id, folder, p.uid_validity, [p.uid], false);
  delete r.stalePins;
  res.json(r);
}));
app.get('/api/webmail/:id/message', mailRoute(async (req, res, a, pw) => {
  const m = await webmail.readMessage(a, pw, folderOf(req), Number(req.query.uid));
  core.syncStored(a, m.folder, m.uidValidity, [m.uid], { seen: true });
  res.json(m);
}));
app.get('/api/webmail/:id/view', async (req, res) => {
  try {
    const { account, password } = core.mailAccount(req.params.id);
    const folder = folderOf(req);
    const uid = Number(req.query.uid);
    const html = await webmail.messageHtml(account, password, folder, uid, (i) => `/api/webmail/${encodeURIComponent(account.id)}/attachment?folder=${encodeURIComponent(folder)}&uid=${uid}&i=${i}`);
    if (!html) return res.status(404).end();
    sendEmailHtml(res, html);
  } catch {
    res.status(404).end();
  }
});
app.get('/api/webmail/:id/attachment', async (req, res) => {
  try {
    const { account, password } = core.mailAccount(req.params.id);
    const f = await webmail.attachment(account, password, folderOf(req), Number(req.query.uid), Number(req.query.i));
    const inlineOk = /^image\/(png|jpe?g|gif|webp)$|^application\/pdf$/i.test(f.contentType) && req.query.download !== '1';
    res.set({
      'Content-Type': inlineOk ? f.contentType : 'application/octet-stream',
      'Content-Disposition': `${inlineOk ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.filename)}`,
      'Content-Security-Policy': "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    });
    res.send(f.content);
  } catch (e) {
    res.status(e.status || 404).send(e.userFacing ? e.message : 'Not found');
  }
});
app.post('/api/webmail/:id/flags', mailRoute(async (req, res, a, pw) => {
  const { uids, seen, flagged } = req.body || {};
  const r = await webmail.setFlags(a, pw, folderOf(req), uids, { seen, flagged });
  if (seen !== undefined) core.syncStored(a, folderOf(req), r.uidValidity, [].concat(uids), { seen });
  res.json({ ok: true });
}));
app.post('/api/webmail/:id/pin', mailRoute(async (req, res, a, pw) => {
  const { uids, pinned } = req.body || {};
  const { uidValidity } = await webmail.folderStatus(a, pw, folderOf(req));
  core.setPinned(a.id, folderOf(req), uidValidity, uids, !!pinned);
  res.json({ ok: true });
}));
app.post('/api/webmail/:id/move', mailRoute(async (req, res, a, pw) => {
  const { uids, dest } = req.body || {};
  const r = await webmail.moveMessages(a, pw, folderOf(req), uids, String(dest || ''));
  core.syncStored(a, folderOf(req), r.uidValidity, [].concat(uids), { movedTo: r.dest });
  core.movePins(a.id, folderOf(req), r.uidValidity, uids, { dest: r.dest, uidMap: r.uidMap, uidValidity: r.destUidValidity });
  res.json({ ok: true, dest: r.dest });
}));
app.post('/api/webmail/:id/delete', mailRoute(async (req, res, a, pw) => {
  const r = await webmail.deleteMessages(a, pw, folderOf(req), req.body?.uids);
  core.syncStored(a, folderOf(req), r.uidValidity, [].concat(req.body?.uids || []), { movedTo: r.trash || 'deleted', deleted: true });
  core.setPinned(a.id, folderOf(req), r.uidValidity, [].concat(req.body?.uids || []), false);
  res.json(r);
}));
app.post('/api/webmail/:id/send', mailRoute(async (req, res, a, pw) => res.json(await webmail.sendMessage(a, pw, req.body || {}))));
// Smart actions on any email in the Mail view: bring it into the smart inbox first.
app.post('/api/webmail/:id/import', mailRoute(async (req, res, a) => res.json({ key: await core.importFromMailView(a.id, folderOf(req), Number(req.body?.uid)) })));
app.post('/api/webmail/:id/pickup', mailRoute(async (req, res, a) => {
  const key = await core.importFromMailView(a.id, folderOf(req), Number(req.body?.uid));
  res.json({ key, ...(await core.pickUp(key)) });
}));
app.post('/api/webmail/:id/interested', mailRoute(async (req, res, a) => {
  const key = await core.importFromMailView(a.id, folderOf(req), Number(req.body?.uid));
  res.json({ key, mail: await core.markInterested(key) });
}));
app.put('/api/accounts/:id/pickup-folder', wrap(async (req, res) => {
  const a = accountOr404(req.params.id);
  const folder = String(req.body?.folder || '').trim();
  if (folder && folder === (a.mailbox || 'INBOX')) throw new Error("That's the folder BreezeMail scans. Choose a different one.");
  if (folder) {
    const folders = await listFolders(a, core.passwordFor(a)).catch(imapFail(a));
    if (!folders.some((f) => f.path === folder)) throw new Error(`${folder} doesn't exist in ${a.email} any more.`);
  }
  core.setPickupFolder(a.id, folder);
  res.json(core.publicAccount(core.getAccount(a.id)));
}));
app.post('/api/scan', wrap(async (req, res) => res.json(await core.scanAll())));
app.post('/api/mails/:key/interested', wrap(async (req, res) => res.json(await core.markInterested(req.params.key))));
app.post('/api/mails/:key/pickup', wrap(async (req, res) => res.json(await core.pickUp(req.params.key))));
app.post('/api/mails/:key/status', wrap(async (req, res) => {
  const s = req.body?.status;
  if (!['fresh', 'interested', 'pickedUp', 'dismissed'].includes(s)) throw new Error('Bad status');
  core.setStatus(req.params.key, s);
  res.json({ ok: true });
}));
app.post('/api/mails/:key/category', wrap(async (req, res) => {
  if (!CATEGORIES.some((c) => c.id === req.body?.category)) throw new Error('Bad category');
  core.setCategory(req.params.key, req.body.category);
  res.json({ ok: true });
}));

function mailFolder(key) {
  const m = core.getMail(key);
  if (!m?.downloadFolder) return null;
  const dir = path.join(config.downloadsDir, m.downloadFolder);
  return dir.startsWith(config.downloadsDir + path.sep) && fs.existsSync(dir) ? { m, dir } : null;
}
app.get('/api/mails/:key/files/:name', (req, res) => {
  const f = mailFolder(req.params.key);
  if (!f) return res.status(404).end();
  const file = path.join(f.dir, path.basename(req.params.name));
  if (!fs.existsSync(file)) return res.status(404).end();
  const inline = IMAGE_EXT.some((e) => file.toLowerCase().endsWith(e)) && req.query.download !== '1';
  res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
  inline ? res.sendFile(file) : res.download(file);
});
app.get('/api/mails/:key/zip', (req, res) => {
  const f = mailFolder(req.params.key);
  if (!f) return res.status(404).end();
  res.attachment(`${sanitizeName(f.m.downloadFolder, 120)}.zip`);
  const zip = new ZipArchive({ zlib: { level: 1 } });
  zip.on('error', () => res.destroy());
  zip.pipe(res);
  zip.directory(f.dir, false);
  zip.finalize();
});

app.post('/api/mails/:key/save-zip', wrap(async (req, res) => res.json({ file: await core.saveZipToServer(req.params.key) })));

// ---------- server folders (picker) ----------
app.get('/api/fs/browse', wrap(async (req, res) => res.json(browse(req.query.path, { extraShortcuts: [config.downloadsDir] }))));
app.get('/api/fs/diagnose', wrap(async (req, res) => res.json(diagnoseFolder(req.query.path))));
app.post('/api/fs/mkdir', wrap(async (req, res) => res.json(browse(makeFolder(req.body?.parent, req.body?.name)))));

// ---------- articles ----------
app.get('/api/articles', (req, res) => res.json(core.listArticles()));
app.get('/api/articles/:id', (req, res) => {
  const a = core.getArticle(req.params.id);
  a ? res.json(a) : res.status(404).json({ error: 'Not found' });
});
app.put('/api/articles/:id', (req, res) => {
  core.updateArticle(req.params.id, req.body || {});
  res.json(core.getArticle(req.params.id));
});
app.delete('/api/articles/:id', (req, res) => {
  core.deleteArticle(req.params.id);
  res.json({ ok: true });
});
app.post('/api/articles/:id/regenerate', wrap(async (req, res) => {
  const a = core.getArticle(req.params.id);
  if (!a) throw new Error('Not found');
  core.requireWriter();
  res.json({ id: core.startArticle(a.mail_key) });
}));

// ---------- settings ----------
const EDITABLE = ['themeMode', 'maxDownloadMb', 'daysToScan', 'unreadOnly', 'maxPerAccount', 'scanIntervalMinutes', 'authorName', 'siteName',
  'styleFeedUrl', 'styleNotes', 'updateRepo', 'autoCheckUpdates', 'autoZipToDevice', 'styleSamples', 'aiProvider', 'aiBackup', 'aiSpeed', 'aiModels', 'aiBaseUrls', 'geminiModel', 'serverZipFolder', 'wpStatus', 'wpCategory', 'wpFeaturedImage'];
app.put('/api/settings', wrap(async (req, res) => {
  const patch = Object.fromEntries(Object.entries(req.body || {}).filter(([k]) => EDITABLE.includes(k)));
  if (patch.serverZipFolder) patch.serverZipFolder = checkWritableFolder(patch.serverZipFolder);
  for (const k of ['aiProvider', 'aiBackup']) {
    if (k in patch && !(patch[k] === '' && k === 'aiBackup') && !PROVIDERS[patch[k]]) throw new Error('Unknown AI writer.');
  }
  if ('aiSpeed' in patch && !['quick', 'careful', 'fast'].includes(patch.aiSpeed)) throw new Error('Unknown writing speed.');
  // Maps are merged, so the page can change one provider's model or URL at a time.
  for (const k of ['aiModels', 'aiBaseUrls']) {
    if (!(k in patch)) continue;
    const merged = { ...(getSettings()[k] || {}) };
    for (const [p, val] of Object.entries(patch[k] || {})) if (PROVIDERS[p]) merged[p] = String(val || '').trim();
    patch[k] = merged;
  }
  saveSettings(patch);
  if ('scanIntervalMinutes' in patch) core.scheduleScans();
  core.bus.emit('event', { type: 'changed', what: 'settings' });
  res.json(publicSettings());
}));
app.put('/api/secrets', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.geminiKey) await listModels(String(b.geminiKey).trim()); // reject a bad key before saving it
  if ('anthropicKey' in b) core.setSecret('anthropic', String(b.anthropicKey || '').trim());
  if ('githubToken' in b) core.setSecret('github', String(b.githubToken || '').trim());
  if ('geminiKey' in b) core.setSecret('gemini', String(b.geminiKey || '').trim());
  // Keys for the other AI services: { aiKey: { provider, key } }. Checked by listing models first.
  if (b.aiKey && PROVIDERS[b.aiKey.provider]) {
    const { provider } = b.aiKey;
    const key = String(b.aiKey.key || '').trim();
    if (key && provider !== 'anthropic') await listProviderModels(provider, { key, baseUrl: getSettings().aiBaseUrls?.[provider] });
    core.setSecret(provider, key);
  }
  res.json(publicSettings());
}));
app.post('/api/login-email', (req, res) => {
  const email = normEmail(req.body?.email);
  if (!verifyPassword(String(req.body?.current || ''), getSetting('auth'))) return res.status(401).json({ error: 'Current password is wrong.' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Enter a valid email address.' });
  setSetting('authEmail', email);
  res.json(publicSettings());
});
app.post('/api/password', (req, res) => {
  const { current, next } = req.body || {};
  if (!verifyPassword(String(current || ''), getSetting('auth'))) return res.status(401).json({ error: 'Current password is wrong.' });
  if (String(next || '').length < 8) return res.status(400).json({ error: 'Use at least 8 characters.' });
  setSetting('auth', hashPassword(next));
  db.prepare('DELETE FROM sessions WHERE token != ?').run(req.cookies.bm_session);
  res.json({ ok: true });
});
app.get('/api/ai/gemini-models', wrap(async (req, res) => {
  const key = core.getSecret('gemini');
  if (!key) return res.json({ models: [] });
  res.json({ models: await listModels(key) });
}));
app.get('/api/ai/models', wrap(async (req, res) => {
  const provider = String(req.query.provider || '');
  if (!PROVIDERS[provider]) throw new Error('Unknown AI writer.');
  const s = getSettings();
  if (!providerReady(provider, s, core.getSecret)) return res.json({ models: [] });
  res.json({ models: await listProviderModels(provider, { key: core.getSecret(provider), baseUrl: s.aiBaseUrls?.[provider] }) });
}));
// Ollama: download a model onto the server. Progress arrives as 'ollama-pull' events.
let pulling = null;
app.post('/api/ai/ollama/pull', wrap(async (req, res) => {
  const name = String(req.body?.model || '').trim();
  if (!/^[\w.\-/:]+$/.test(name)) throw new Error('Enter a model name such as llama3.2:3b.');
  if (pulling) throw new Error(`Already downloading ${pulling}.`);
  pulling = name;
  const emit = (status, extra = {}) => core.bus.emit('event', { type: 'ollama-pull', model: name, status, ...extra });
  pullOllamaModel(getSettings().aiBaseUrls?.ollama, name, (status) => emit(status))
    .then(() => emit('Downloaded', { done: true }))
    .catch((e) => emit(e.message, { done: true, error: true }))
    .finally(() => { pulling = null; });
  res.json({ ok: true });
}));
// ---------- WordPress ----------
let wpPending = ''; // site being connected, between "Connect" and "Approve"
// Saves the site, username and application password together, after checking they work.
app.put('/api/wordpress', wrap(async (req, res) => {
  const b = req.body || {};
  if (b.disconnect) {
    saveSettings({ wpUrl: '', wpUser: '', wpCategory: 0, wpMethod: '' });
    core.setSecret('wordpress', '');
    core.setSecret('wordpress-key', '');
    core.bus.emit('event', { type: 'changed', what: 'settings' });
    return res.json({ settings: publicSettings() });
  }
  const url = normaliseSiteUrl(b.url);
  if (b.mode === 'key') {
    // A Mail app key from the email drafts plugin (Users → Profile → Mail app key).
    const appId = String(b.appId || '').trim();
    const key = String(b.key || '').trim() || (normaliseSiteUrl(getSettings().wpUrl) === url ? core.getSecret('wordpress-key') : '');
    if (!url) throw new WordPressError('Enter your site address.');
    if (!APP_ID_PATTERN.test(appId)) throw new WordPressError('The App ID is 3 to 64 letters, numbers, dots, dashes or underscores, exactly as you typed it in WordPress.');
    if (!KEY_PATTERN.test(key)) throw new WordPressError('That doesn\'t look like a Mail app key. It starts with cnk_ followed by 64 letters and numbers: copy the whole thing.');
    const who = await checkDraftKey({ url, key, appId });
    saveSettings({ wpUrl: url, wpUser: who.name, wpMethod: 'key', wpAppId: appId });
    core.setSecret('wordpress-key', key);
    wpPending = '';
    core.bus.emit('event', { type: 'changed', what: 'settings' });
    return res.json({ settings: publicSettings(), ...who });
  }
  const user = String(b.user || '').trim();
  const password = String(b.password || '').trim() || core.getSecret('wordpress');
  if (!url || !user || !password) throw new Error('Enter your site address, WordPress username and an application password.');
  const who = await testWordPress({ url, user, password });
  saveSettings({ wpUrl: url, wpUser: user, wpMethod: '' });
  wpPending = '';
  core.setSecret('wordpress', password);
  core.bus.emit('event', { type: 'changed', what: 'settings' });
  res.json({ settings: publicSettings(), ...who });
}));
// Step 1 of connecting: find the site's "approve this app" page.
app.post('/api/wordpress/discover', wrap(async (req, res) => {
  const origin = String(req.body?.origin || '');
  const returnUrl = /^https:\/\/[^/]+$/.test(origin) ? `${origin}/api/wordpress/callback` : '';
  const d = await discoverSite(req.body?.url, { returnUrl });
  wpPending = d.site;
  res.json(d);
}));
// Where WordPress sends you back after "Approve" (only when BreezeMail is on https).
app.get('/api/wordpress/callback', async (req, res) => {
  const back = (q) => res.redirect(`/?${new URLSearchParams(q)}#/settings`);
  const { site_url: siteUrl, user_login: user, password } = req.query;
  if (!password) return back({ wpError: "BreezeMail wasn't approved, so it isn't connected." });
  try {
    const url = normaliseSiteUrl(siteUrl || wpPending);
    if (!wpPending || normaliseSiteUrl(wpPending) !== url) throw new Error('That approval was for a different site. Start again from Settings → WordPress.');
    const who = await testWordPress({ url, user, password });
    saveSettings({ wpUrl: url, wpUser: String(user), wpMethod: '' });
    core.setSecret('wordpress', String(password));
    wpPending = '';
    core.bus.emit('event', { type: 'changed', what: 'settings' });
    back({ wpOk: who.name });
  } catch (e) {
    back({ wpError: core.friendly(e) });
  }
});
app.get('/api/wordpress/test', wrap(async (req, res) => {
  const conn = core.wpConn();
  res.json(conn.mode === 'key' ? await checkDraftKey(conn) : await testWordPress(conn));
}));
app.get('/api/wordpress/categories', wrap(async (req, res) => res.json({ categories: await listCategories(core.wpConn()) })));
app.get('/api/articles/:id/wordpress-images', (req, res) => res.json(core.articleImages(req.params.id)));
app.post('/api/mails/:key/wordpress', wrap(async (req, res) => res.json(await core.sendMailToWordPress(req.params.key, req.body || {}))));
app.post('/api/articles/:id/wordpress', wrap(async (req, res) => res.json(await core.sendToWordPress(req.params.id, req.body || {}))));
app.post('/api/style/fetch', wrap(async (req, res) => res.json({ count: await core.refreshStyleSamples() })));

// ---------- updates ----------
app.get('/api/update/check', wrap(async (req, res) => {
  res.json(await checkForUpdate({ repo: getSettings().updateRepo, token: core.getSecret('github') }));
}));
app.get('/api/update/status', wrap(async (req, res) => res.json({ mode: config.updateMode, version: config.version, ...(await collectUpdateHelpers()) })));
app.post('/api/update/apply', wrap(async (req, res) => res.json(await applyUpdate(String(req.body?.version || '')))));

// ---------- static UI ----------
// The page and service worker carry the version, so after an update browsers
// (and the installed app) always load the new scripts and styles, never a mix.
const publicDir = path.join(config.root, 'public');
const v = encodeURIComponent(config.version);
const indexHtml = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8')
  .replace('href="/styles.css"', `href="/styles.css?v=${v}"`)
  .replace('src="/app.js"', `src="/app.js?v=${v}"`);
const swJs = fs.readFileSync(path.join(publicDir, 'sw.js'), 'utf8').replaceAll('__VERSION__', config.version);
const sendIndex = (req, res) => res.set('Cache-Control', 'no-cache').type('html').send(indexHtml);
app.get(['/', '/index.html'], sendIndex);
app.get('/sw.js', (req, res) => res.set('Cache-Control', 'no-cache').type('js').send(swJs));
const appJs = fs.readFileSync(path.join(publicDir, 'app.js'), 'utf8').replace("from './markdown.js'", `from './markdown.js?v=${v}'`);
app.get('/app.js', (req, res) => res.set('Cache-Control', 'no-cache').type('js').send(appJs));
app.use(express.static(publicDir, { index: false, maxAge: 0 }));
app.get(/^\/(?!api\/).*/, sendIndex);

// Left behind by the updater container that older versions used.
fs.rmSync(path.join(config.dataDir, 'updater.token'), { force: true });

app.listen(config.port, () => {
  console.log(`BreezeMail v${config.version} on http://0.0.0.0:${config.port} (data: ${config.dataDir}, updates: ${config.updateMode})`);
  core.scheduleScans();
  // Tidy up after one-click updates (the helper finishes after this container has started).
  const tidy = () => collectUpdateHelpers().catch(() => {});
  setTimeout(tidy, 5000);
  setInterval(tidy, 60_000).unref();
  if (core.listAccounts().length) setTimeout(() => core.scanAll().catch(() => {}), 3000);
});
