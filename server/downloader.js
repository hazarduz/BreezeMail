import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { parse } from 'node-html-parser';
import { config } from './config.js';
import { directUrl, extractLinks, isFileUrl, isKitHost, isTrackingUrl, pickPressKitLinks, sanitizeName, BLOCKED_TEXT } from './links.js';

const UA = 'Mozilla/5.0 (BreezeMail)';
const MAX_FILE = 4 * 1024 * 1024 * 1024; // 4 GB safety cap

function nameFromUrl(url) {
  try {
    const seg = new URL(url).pathname.split('/').filter(Boolean).pop();
    return seg ? decodeURIComponent(seg) : 'download';
  } catch { return 'download'; }
}

function nameFromResponse(res, url) {
  const cd = res.headers.get('content-disposition');
  if (cd) {
    const star = cd.match(/filename\*=(?:UTF-8'')?([^;]+)/i);
    if (star) return decodeURIComponent(star[1].replace(/"/g, '').trim());
    const m = cd.match(/filename="?([^";]+)"?/i);
    if (m) return m[1].trim();
  }
  let name = nameFromUrl(res.url || url);
  if (!name.includes('.')) {
    const type = res.headers.get('content-type') || '';
    if (type.includes('zip')) name += '.zip';
    else if (type.startsWith('image/')) name += '.' + type.split('/')[1].split(';')[0].replace('jpeg', 'jpg');
    else if (type.includes('pdf')) name += '.pdf';
  }
  return name;
}

/** Downloads attachments, press kits and big images for a mail into DATA_DIR/downloads/<folder>. */
export async function downloadAssets(mail, parsed, { onProgress, maxBytes = 0 } = {}) {
  const d = new Date(mail.date);
  const stamp = d.toISOString().slice(0, 10);
  const folderName = sanitizeName(`${stamp} ${mail.fromName || mail.fromEmail} - ${mail.subject}`, 110);
  const folder = path.join(config.downloadsDir, folderName);
  fs.mkdirSync(folder, { recursive: true });
  const saved = [];
  const manual = [];
  const used = new Set(fs.readdirSync(folder).map((f) => f.toLowerCase()));

  const unique = (name) => {
    const base = sanitizeName(name, 120);
    let candidate = base;
    for (let i = 1; used.has(candidate.toLowerCase()); i++) {
      const dot = base.lastIndexOf('.');
      candidate = dot > 0 ? `${base.slice(0, dot)} (${i})${base.slice(dot)}` : `${base} (${i})`;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  };
  // Everything the helpers below need. maxBytes: skip files bigger than this (0 = no limit).
  const skipped = [];
  const ctx = { folder, unique, maxBytes: maxBytes > 0 ? maxBytes : MAX_FILE, skipped };

  // 1) Attachments and inline images inside the email itself.
  for (const a of parsed?.attachments || []) {
    const isImage = (a.contentType || '').startsWith('image/');
    if (!a.filename && !isImage) continue;
    if (!a.filename && a.size < 15000) continue; // tiny inline logos / signatures
    const size = a.size || a.content?.length || 0;
    if (size > ctx.maxBytes) { skipped.push({ name: a.filename || 'inline image', size }); continue; }
    const ext = isImage ? '.' + a.contentType.split('/')[1].replace('jpeg', 'jpg') : '';
    const name = unique(a.filename || `inline-image-${saved.length + 1}${ext}`);
    onProgress?.(`Saving ${name}`);
    fs.writeFileSync(path.join(folder, name), a.content);
    saved.push(name);
  }

  // 2) Press kit links: the ones that look like kits, plus tracked links that turn out
  //    to lead to Google Drive, Dropbox, WeTransfer, a zip and so on.
  const { links, images } = extractLinks(mail.bodyHtml, mail.bodyText);
  const picked = mail.pressKitLinks?.length ? mail.pressKitLinks : pickPressKitLinks(links);
  onProgress?.('Looking for press kit links…');
  const hidden = await findHiddenKitLinks(links, picked);
  const kitLinks = [...new Set([...picked, ...hidden])];
  const done = new Set(); // final addresses, so two links to the same kit download once
  for (const link of kitLinks) {
    onProgress?.(`Fetching ${safeHost(link)}`);
    const got = await fetchLink(link, ctx, { onProgress, done });
    if (got === null) continue; // same kit as an earlier link
    if (got.length) saved.push(...got);
    else manual.push(link);
  }

  // 3) Large images embedded remotely in the email (hero shots, key art).
  let count = 0;
  for (const src of images) {
    if (count >= 25) break;
    const f = await downloadFile(src, ctx, { minBytes: 25000, imagesOnly: true });
    if (f) { saved.push(f); count++; }
  }

  // 4) Index file so nothing gets lost.
  const index = [
    'BreezeMail download',
    `From: ${mail.fromName} <${mail.fromEmail}>`,
    `Subject: ${mail.subject}`,
    `Date: ${mail.date}`,
    '',
    'Press kit / asset links:',
    ...kitLinks.map((l) => '  ' + l),
    '',
    manual.length ? 'These need opening in a browser (could not auto-download):' : '',
    ...manual.map((l) => '  ' + l),
    '',
    skipped.length ? `Skipped for being over the ${formatSize(ctx.maxBytes)} download limit:` : '',
    ...skipped.map((f) => `  ${f.name} (${f.size ? formatSize(f.size) : 'size unknown'})${f.url ? ` ${f.url}` : ''}`),
    '',
    '---- Email text ----',
    mail.bodyText,
  ].join('\n');
  fs.writeFileSync(path.join(folder, '_email.txt'), index);

  return { folder: folderName, files: saved, manual, skipped };
}

const safeHost = (u) => { try { return new URL(u).hostname; } catch { return u; } };

/** Where a link really goes, following redirects (including "meta refresh" pages). */
async function resolveUrl(url, { timeout = 15_000 } = {}) {
  let current = url;
  for (let hop = 0; hop < 8; hop++) {
    let res;
    try {
      res = await fetch(current, { redirect: 'manual', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });
    } catch { return current; }
    const loc = res.headers.get('location');
    if (res.status >= 300 && res.status < 400 && loc) {
      res.body?.cancel().catch(() => {});
      try { current = new URL(loc, current).toString(); } catch { return current; }
      continue;
    }
    const type = res.headers.get('content-type') || '';
    if (res.ok && type.includes('text/html') && Number(res.headers.get('content-length') || 0) < 200_000) {
      const html = await res.text().catch(() => '');
      // Some trackers bounce you on with a tiny page instead of a redirect.
      const m = html.length < 20_000 && (html.match(/http-equiv=["']?refresh["']?[^>]*content=["'][^"']*url=([^"'>]+)/i) || html.match(/(?:window\.)?location(?:\.href)?\s*=\s*["']([^"']+)["']/i));
      if (m) { try { current = new URL(m[1].replace(/&amp;/g, '&').trim(), current).toString(); continue; } catch { /* stop */ } }
    } else res.body?.cancel().catch(() => {});
    return current;
  }
  return current;
}

/**
 * Tracked links ("ct.sendgrid.net/ls/click?...") hide where they go, so a press kit
 * behind one is easy to miss. Look where the likely ones lead. Never follows links
 * whose wording suggests unsubscribing or changing preferences.
 */
export async function findHiddenKitLinks(links, already = []) {
  const skip = new Set(already);
  const candidates = links.filter((l) => !skip.has(l.url) && isTrackingUrl(l.url) && !BLOCKED_TEXT.test(l.text || '') && !/unsubscribe|optout|opt-out|preferences/i.test(l.url)).slice(0, 25);
  const found = [];
  for (let i = 0; i < candidates.length; i += 5) {
    const batch = await Promise.all(candidates.slice(i, i + 5).map(async (l) => [l.url, await resolveUrl(l.url, { timeout: 10_000 })]));
    for (const [orig, final] of batch) {
      if (final !== orig && (isKitHost(final) || isFileUrl(final)) && !/youtube\.com|youtu\.be|store\.steampowered|twitch\.tv/i.test(final)) found.push(final);
    }
  }
  return found;
}

export const formatSize = (n) => (n >= 1024 ** 3 ? `${(n / 1024 ** 3).toFixed(1)} GB` : n >= 1024 ** 2 ? `${Math.round(n / 1024 ** 2)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/**
 * Saves a download as it arrives, unless it's over the size limit. A file that
 * doesn't say its size up front is stopped as soon as it passes the limit.
 * Returns the saved name, or null (too big, or it failed).
 */
async function saveStream(res, url, ctx, name, { minBytes = 0 } = {}) {
  const len = Number(res.headers.get('content-length') || 0);
  if (len > ctx.maxBytes) {
    res.body?.cancel().catch(() => {});
    ctx.skipped.push({ name, size: len, url });
    return null;
  }
  const file = path.join(ctx.folder, name);
  let seen = 0;
  const limit = new Transform({
    transform(chunk, _enc, cb) {
      seen += chunk.length;
      if (seen > ctx.maxBytes) return cb(Object.assign(new Error('too big'), { tooBig: true }));
      cb(null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(res.body), limit, fs.createWriteStream(file));
  } catch (e) {
    fs.rmSync(file, { force: true });
    if (e.tooBig) ctx.skipped.push({ name, size: 0, url });
    return null;
  }
  if (seen < minBytes) { fs.rmSync(file, { force: true }); return null; } // icons and spacers
  return name;
}

const saveResponse = (res, url, ctx) => saveStream(res, url, ctx, ctx.unique(nameFromResponse(res, url)));

const get = (url, timeout = 60_000) => fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeout) });

// ---------- Google Drive ----------
const driveFolderId = (u) => { try { const x = new URL(u); return x.hostname === 'drive.google.com' && (x.pathname.match(/\/folders\/([\w-]{10,})/)?.[1] || (/folderview|embeddedfolderview/.test(x.pathname) && x.searchParams.get('id'))) || ''; } catch { return ''; } };
const driveFileId = (u) => { try { const x = new URL(u); return /(^|\.)(drive|docs)\.google\.com$|drive\.usercontent\.google\.com/.test(x.hostname) && !driveFolderId(u) && (x.pathname.match(/\/file\/d\/([\w-]{10,})/)?.[1] || x.searchParams.get('id')) || ''; } catch { return ''; } };

/** One Drive file, including big ones Google can't virus-scan (it asks you to confirm first). */
async function driveFile(id, ctx) {
  try {
    let url = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`;
    let res = await get(url, 300_000);
    if (!res.ok) return null;
    if ((res.headers.get('content-type') || '').includes('text/html')) {
      const html = await res.text();
      const doc = parse(html);
      const form = doc.querySelector('form#download-form') || doc.querySelector('form[action*="download"]');
      if (!form) return null; // private file, or Google wants you to sign in
      const q = new URLSearchParams();
      for (const i of form.querySelectorAll('input[name]')) q.set(i.getAttribute('name'), i.getAttribute('value') || '');
      url = `${new URL(form.getAttribute('action'), 'https://drive.usercontent.google.com/')}?${q}`;
      res = await get(url, 300_000);
      if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return null;
    }
    return await saveResponse(res, url, ctx);
  } catch { return null; }
}

/** A shared Drive folder: every file in it (and in folders inside it, a few levels down). */
async function driveFolder(id, ctx, onProgress, depth = 0, seen = new Set()) {
  if (seen.has(id) || depth > 3) return [];
  seen.add(id);
  let html = '';
  try {
    const res = await get(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}`, 30_000);
    if (!res.ok) return [];
    html = await res.text();
  } catch { return []; }
  const doc = parse(html);
  const files = new Map();
  const folders = new Set();
  for (const a of doc.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href');
    const sub = driveFolderId(href);
    if (sub && sub !== id) { folders.add(sub); continue; }
    const f = driveFileId(href);
    if (f && !files.has(f)) files.set(f, a.querySelector('.flip-entry-title')?.text.trim() || '');
  }
  const got = [];
  let n = 0;
  for (const [fid, title] of files) {
    if (got.length >= 300) break;
    onProgress?.(`Downloading from Google Drive (${++n} of ${files.size}${title ? `: ${title}` : ''})`);
    const f = await driveFile(fid, ctx);
    if (f) got.push(f);
  }
  for (const sub of folders) got.push(...await driveFolder(sub, ctx, onProgress, depth + 1, seen));
  return got;
}

// ---------- WeTransfer ----------
async function weTransfer(url, ctx) {
  const m = new URL(url).pathname.match(/\/downloads\/([\w-]+)\/(?:([\w-]+)\/)?([\w-]+)\/?$/);
  if (!m) return [];
  const [, id, recipient, hash] = m;
  try {
    const res = await fetch(`https://wetransfer.com/api/v4/transfers/${id}/download`, {
      method: 'POST',
      headers: { 'User-Agent': UA, 'Content-Type': 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
      body: JSON.stringify({ security_hash: hash, intent: 'entire_transfer', ...(recipient ? { recipient_id: recipient } : {}) }),
      signal: AbortSignal.timeout(30_000),
    });
    const j = await res.json().catch(() => ({}));
    if (!j.direct_link) return [];
    const file = await get(j.direct_link, 600_000);
    if (!file.ok) return [];
    const name = await saveResponse(file, j.direct_link, ctx);
    return name ? [name] : [];
  } catch { return []; }
}

/** Downloads whatever a press kit link leads to. Returns the files saved, or null if it was already fetched. */
async function fetchLink(link, ctx, { onProgress, done = new Set(), depth = 0 } = {}) {
  // Tracked and shortened links: find the real address first, so share links can be turned into downloads.
  const real = isTrackingUrl(link) ? await resolveUrl(link) : link;
  const key = real.replace(/[?#].*$/, '');
  if (done.has(key)) return null;
  done.add(key);
  try {
    const folderId = driveFolderId(real);
    if (folderId) return await driveFolder(folderId, ctx, onProgress);
    const fileId = driveFileId(real);
    if (fileId) { const f = await driveFile(fileId, ctx); return f ? [f] : []; }
    if (/(^|\.)wetransfer\.com$/.test(new URL(real).hostname)) return await weTransfer(real, ctx);
    const url = directUrl(real);
    const res = await get(url);
    if (!res.ok) return [];
    // Redirected somewhere we know how to download from (e.g. a short link to Dropbox).
    const landed = res.url || url;
    if (landed !== url && (driveFolderId(landed) || driveFileId(landed) || directUrl(landed) !== landed || /wetransfer\.com\/downloads\//.test(landed))) {
      res.body?.cancel().catch(() => {});
      return await fetchLink(landed, ctx, { onProgress, done: new Set(), depth });
    }
    if ((res.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
      return await scrapePage(new URL(landed), await res.text(), ctx, { onProgress, done, depth });
    }
    const name = await saveResponse(res, url, ctx);
    return name ? [name] : [];
  } catch {
    return [];
  }
}

// A press kit web page: download the files it links to, and follow links on to
// Google Drive, Dropbox, WeTransfer and so on (one level, so it can't wander off).
async function scrapePage(base, html, ctx, { onProgress, done, depth = 0 } = {}) {
  const doc = parse(html);
  const targets = new Set();
  const shares = new Set();
  for (const a of doc.querySelectorAll('a[href]')) {
    try {
      const href = new URL(a.getAttribute('href').trim(), base).toString();
      if (isFileUrl(href)) targets.add(href);
      else if (depth === 0 && isKitHost(href) && new URL(href).hostname !== base.hostname && !BLOCKED_TEXT.test(a.text)) shares.add(href);
    } catch { /* ignore */ }
  }
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('data-src') || img.getAttribute('src');
    if (!src || src.startsWith('data:')) continue;
    try { targets.add(new URL(src.trim(), base).toString()); } catch { /* ignore */ }
  }
  const got = [];
  for (const t of [...targets].slice(0, 60)) {
    const f = await downloadFile(t, ctx, { minBytes: 20000 });
    if (f) got.push(f);
  }
  for (const share of [...shares].slice(0, 5)) {
    const r = await fetchLink(share, ctx, { onProgress, done, depth: depth + 1 });
    if (r) got.push(...r);
  }
  return got;
}

async function downloadFile(url, ctx, { minBytes = 0, imagesOnly = false } = {}) {
  try {
    const res = await fetch(directUrl(url), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(300_000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/html') || (imagesOnly && !type.startsWith('image/'))) {
      res.body?.cancel().catch(() => {});
      return null;
    }
    let name = nameFromUrl(url);
    if (!name.includes('.') && type.startsWith('image/')) name += '.' + type.split('/')[1].split(';')[0].replace('jpeg', 'jpg');
    return await saveStream(res, url, ctx, ctx.unique(name), { minBytes });
  } catch {
    return null;
  }
}
