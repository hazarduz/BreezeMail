import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';

export const db = new DatabaseSync(path.join(config.dataDir, 'breezemail.db'));
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER);
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, email TEXT NOT NULL, display_name TEXT, imap_host TEXT NOT NULL, imap_port INTEGER NOT NULL,
  secure INTEGER NOT NULL DEFAULT 1, username TEXT NOT NULL, mailbox TEXT NOT NULL DEFAULT 'INBOX', password_enc TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS mails (
  key TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  uid INTEGER NOT NULL, uid_validity TEXT NOT NULL,
  from_name TEXT, from_email TEXT, subject TEXT, date TEXT, preview TEXT, body_text TEXT, body_html TEXT,
  category TEXT, confidence REAL, manual_category INTEGER DEFAULT 0, seen_on_server INTEGER DEFAULT 0,
  status TEXT DEFAULT 'fresh', attachment_names TEXT DEFAULT '[]', press_kit_links TEXT DEFAULT '[]',
  download_folder TEXT, downloaded_files TEXT DEFAULT '[]', manual_links TEXT DEFAULT '[]', partial INTEGER DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mails_date ON mails(date DESC);
CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY, mail_key TEXT NOT NULL REFERENCES mails(key) ON DELETE CASCADE,
  title TEXT, body TEXT, state TEXT, error TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
-- Emails pinned to the top of their folder in Mail (pins live here; IMAP has no such flag).
CREATE TABLE IF NOT EXISTS pins (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, folder TEXT NOT NULL,
  uid_validity TEXT NOT NULL, uid INTEGER NOT NULL, pinned_at TEXT DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (account_id, folder, uid_validity, uid)
);
`);
// Columns added in later versions.
for (const [table, col, type] of [['articles', 'wp_id', 'INTEGER'], ['articles', 'wp_link', 'TEXT'], ['articles', 'wp_edit_link', 'TEXT'], ['articles', 'wp_status', 'TEXT'], ['articles', 'wp_sent_at', 'TEXT'], ['accounts', 'pickup_folder', 'TEXT'], ['mails', 'moved_to', 'TEXT'], ['mails', 'wp_edit_link', 'TEXT'], ['mails', 'wp_sent_at', 'TEXT'], ['accounts', 'smart', 'INTEGER NOT NULL DEFAULT 1'], ['accounts', 'smtp_host', 'TEXT'], ['accounts', 'smtp_port', 'INTEGER'], ['mails', 'folder', 'TEXT']]) {
  const has = db.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === col);
  if (!has) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`);
}
// Anything left "writing" from a previous run was interrupted.
db.prepare(`UPDATE articles SET state='failed', error='Interrupted by a restart. Tap regenerate.' WHERE state='writing'`).run();

const getStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setStmt = db.prepare('INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

export function getSetting(key, fallback = null) {
  const row = getStmt.get(key);
  return row ? JSON.parse(row.value) : fallback;
}
export function setSetting(key, value) {
  setStmt.run(key, JSON.stringify(value));
}

export const DEFAULT_SETTINGS = {
  themeMode: 'system',
  daysToScan: 14,
  unreadOnly: true,
  maxPerAccount: 150,
  scanIntervalMinutes: 15,
  authorName: '', // your name, as it appears on your posts
  siteName: '', // your website's name
  styleFeedUrl: '', // e.g. https://www.yourwpsite.com/feed/
  styleNotes: '',
  styleSamples: [],
  aiProvider: 'gemini', // see PROVIDERS in writer.js
  aiBackup: '', // used automatically when the main writer is busy or out of free quota ('' = none)
  aiModels: {}, // provider -> chosen model ('' or missing = pick automatically)
  aiBaseUrls: {}, // ollama / custom -> base URL
  geminiModel: '', // older installs: chosen Gemini model (aiModels.gemini wins)
  updateRepo: config.defaultRepo,
  autoCheckUpdates: true,
  autoZipToDevice: true,
  wpUrl: '', // WordPress site, e.g. https://www.yourwpsite.com
  wpUser: '', // WordPress username (the Application Password is a secret)
  wpMethod: '', // 'key' = Mail app key (email drafts plugin); otherwise an Application Password
  wpAppId: 'breezemail', // the App ID typed in WordPress when making the Mail app key
  wpStatus: 'draft', // what "Send to WordPress" creates: draft, pending (review) or publish
  wpCategory: 0, // default category id (0 = WordPress's default)
  wpFeaturedImage: true, // upload a press kit image as the featured image
  aiSpeed: 'quick', // Claude: quick (medium effort), careful (high effort), fast (fast mode, costs more)
  maxDownloadMb: 10, // skip press kit files and attachments bigger than this (0 = no limit)
  serverZipFolder: '', // '' = off; otherwise a folder on the server to save press kit zips into
};

// Installs from before 0.8.3 had these filled in by default; keep them for anyone who never changed them.
{
  const saved = getSetting('app', null);
  const old = { authorName: 'Martin Hosking', siteName: 'Controller Nerds', styleFeedUrl: 'https://www.controllernerds.co.uk/feed/' };
  if (saved && Object.keys(old).some((k) => !(k in saved))) setSetting('app', { ...old, ...saved });
}

export function getSettings() {
  return { ...DEFAULT_SETTINGS, ...getSetting('app', {}) };
}
export function saveSettings(patch) {
  const next = { ...getSettings(), ...patch };
  setSetting('app', next);
  return next;
}

const JSON_COLS = ['attachment_names', 'press_kit_links', 'downloaded_files', 'manual_links'];
export function rowToMail(r, { withBody = true } = {}) {
  if (!r) return null;
  const m = {
    key: r.key, accountId: r.account_id, uid: r.uid, uidValidity: r.uid_validity,
    fromName: r.from_name || '', fromEmail: r.from_email || '', subject: r.subject || '(no subject)', date: r.date,
    preview: r.preview || '', category: r.category, confidence: r.confidence, manualCategory: !!r.manual_category,
    seenOnServer: !!r.seen_on_server, status: r.status, downloadFolder: r.download_folder, partial: !!r.partial, movedTo: r.moved_to || '', folder: r.folder || '', wpEditLink: r.wp_edit_link || '', wpSentAt: r.wp_sent_at || '',
  };
  for (const c of JSON_COLS) m[c.replace(/_([a-z])/g, (_, x) => x.toUpperCase())] = JSON.parse(r[c] || '[]');
  if (withBody) {
    m.bodyText = r.body_text || '';
    m.bodyHtml = r.body_html || '';
    m.hasHtml = !!r.body_html;
  }
  return m;
}
