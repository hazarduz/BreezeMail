import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parse } from 'node-html-parser';
import { config } from './config.js';
import { directUrl, extractLinks, isFileUrl, pickPressKitLinks, sanitizeName } from './links.js';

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
export async function downloadAssets(mail, parsed, { onProgress } = {}) {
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

  // 1) Attachments and inline images inside the email itself.
  for (const a of parsed?.attachments || []) {
    const isImage = (a.contentType || '').startsWith('image/');
    if (!a.filename && !isImage) continue;
    if (!a.filename && a.size < 15000) continue; // tiny inline logos / signatures
    const ext = isImage ? '.' + a.contentType.split('/')[1].replace('jpeg', 'jpg') : '';
    const name = unique(a.filename || `inline-image-${saved.length + 1}${ext}`);
    onProgress?.(`Saving ${name}`);
    fs.writeFileSync(path.join(folder, name), a.content);
    saved.push(name);
  }

  // 2) Press kit links.
  const { links, images } = extractLinks(mail.bodyHtml, mail.bodyText);
  const kitLinks = mail.pressKitLinks?.length ? mail.pressKitLinks : pickPressKitLinks(links);
  for (const link of kitLinks) {
    onProgress?.(`Fetching ${safeHost(link)}`);
    const got = await fetchLink(link, folder, unique);
    if (got.length) saved.push(...got);
    else manual.push(link);
  }

  // 3) Large images embedded remotely in the email (hero shots, key art).
  let count = 0;
  for (const src of images) {
    if (count >= 25) break;
    const f = await downloadFile(src, folder, unique, { minBytes: 25000, imagesOnly: true });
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
    '---- Email text ----',
    mail.bodyText,
  ].join('\n');
  fs.writeFileSync(path.join(folder, '_email.txt'), index);

  return { folder: folderName, files: saved, manual };
}

const safeHost = (u) => { try { return new URL(u).hostname; } catch { return u; } };

async function fetchLink(link, folder, unique) {
  const url = directUrl(link);
  try {
    const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60_000) });
    if (!res.ok) return [];
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/html')) {
      return await scrapePage(new URL(res.url || url), await res.text(), folder, unique);
    }
    const len = Number(res.headers.get('content-length') || 0);
    if (len > MAX_FILE) return [];
    const name = unique(nameFromResponse(res, url));
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(path.join(folder, name)));
    return [name];
  } catch {
    return [];
  }
}

async function scrapePage(base, html, folder, unique) {
  const doc = parse(html);
  const targets = new Set();
  for (const a of doc.querySelectorAll('a[href]')) {
    try {
      const href = new URL(a.getAttribute('href').trim(), base).toString();
      if (isFileUrl(href)) targets.add(href);
    } catch { /* ignore */ }
  }
  for (const img of doc.querySelectorAll('img')) {
    const src = img.getAttribute('data-src') || img.getAttribute('src');
    if (!src || src.startsWith('data:')) continue;
    try { targets.add(new URL(src.trim(), base).toString()); } catch { /* ignore */ }
  }
  const got = [];
  for (const t of [...targets].slice(0, 60)) {
    const f = await downloadFile(t, folder, unique, { minBytes: 20000 });
    if (f) got.push(f);
  }
  return got;
}

async function downloadFile(url, folder, unique, { minBytes = 0, imagesOnly = false } = {}) {
  try {
    const res = await fetch(directUrl(url), { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(120_000) });
    if (!res.ok) return null;
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/html')) return null;
    if (imagesOnly && !type.startsWith('image/')) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < minBytes) return null;
    let name = nameFromUrl(url);
    if (!name.includes('.') && type.startsWith('image/')) name += '.' + type.split('/')[1].split(';')[0].replace('jpeg', 'jpg');
    name = unique(name);
    fs.writeFileSync(path.join(folder, name), buf);
    return name;
  } catch {
    return null;
  }
}
