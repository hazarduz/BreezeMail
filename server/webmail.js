// Webmail: browse every folder of an account, read, flag, move, delete and send.
// This is the part of BreezeMail that changes your mailbox the way any mail app
// does. The smart inbox (scan, sort, pick up) only ever reads, marks as read and
// optionally moves picked-up emails (see mail.js).
import { ImapFlow } from 'imapflow';
import nodemailer from 'nodemailer';
import MailComposer from 'nodemailer/lib/mail-composer';
import { simpleParser } from 'mailparser';
import { normaliseBodies, sanitizeEmailHtml } from './links.js';

export const isGmail = (account) => /(^|\.)gmail\.com$|googlemail\.com$/i.test(account.imap_host || '');

// ---------- connections ----------
// One connection per account, reused for a couple of minutes so clicking around is
// quick. Work for the same account runs one job at a time (IMAP selects one folder at once).
const pool = new Map(); // account id → { client, queue, timer, sig }
const IDLE_MS = 120_000;
const sigOf = (a, pw) => `${a.imap_host}:${a.imap_port}:${a.secure}:${a.username}:${pw}`;

function makeClient(account, password) {
  const c = new ImapFlow({
    host: account.imap_host,
    port: account.imap_port,
    secure: !!account.secure && account.imap_port !== 143,
    auth: { user: account.username, pass: password },
    logger: false,
    socketTimeout: 120_000,
    tls: { rejectUnauthorized: process.env.IMAP_ALLOW_SELF_SIGNED !== 'true' },
  });
  c.on('error', () => {}); // a dropped connection is reconnected on next use
  return c;
}

export function forget(accountId) {
  const e = pool.get(accountId);
  if (!e) return;
  clearTimeout(e.timer);
  e.client?.logout().catch(() => e.client?.close());
  pool.delete(accountId);
}

async function withClient(account, password, fn) {
  let e = pool.get(account.id);
  const sig = sigOf(account, password);
  if (e && e.sig !== sig) { forget(account.id); e = null; }
  if (!e) { e = { client: null, queue: Promise.resolve(), timer: null, sig }; pool.set(account.id, e); }
  const run = async () => {
    clearTimeout(e.timer);
    if (!e.client?.usable) {
      e.client?.close();
      e.client = makeClient(account, password);
      await e.client.connect();
    }
    try {
      return await fn(e.client);
    } catch (err) {
      // Connection-level trouble: start afresh next time.
      if (!e.client?.usable || /socket|connection|timeout|ECONN/i.test(`${err.code} ${err.message}`)) { e.client?.close(); e.client = null; }
      throw err;
    } finally {
      e.timer = setTimeout(() => forget(account.id), IDLE_MS);
    }
  };
  const p = e.queue.then(run, run);
  e.queue = p.catch(() => {});
  return p;
}

async function inFolder(c, folder, fn) {
  const lock = await c.getMailboxLock(folder);
  try { return await fn(String(c.mailbox.uidValidity ?? '0'), c.mailbox); } finally { lock.release(); }
}

// ---------- folders ----------
const SPECIAL_ORDER = ['\\Inbox', '\\Flagged', '\\Drafts', '\\Sent', '\\Archive', '\\All', '\\Junk', '\\Trash'];

/** Every folder, with message and unread counts: [{ path, name, depth, specialUse, noselect, total, unseen }]. */
export async function folders(account, password) {
  return withClient(account, password, async (c) => {
    let list;
    try {
      list = await c.list({ statusQuery: { messages: true, unseen: true } });
    } catch {
      list = await c.list();
    }
    return list.map((f) => {
      const flags = f.flags instanceof Set ? f.flags : new Set();
      return {
        path: f.path,
        name: f.path === 'INBOX' ? 'Inbox' : f.name,
        delimiter: f.delimiter || '/',
        depth: f.delimiter ? f.path.split(f.delimiter).length - 1 : 0,
        specialUse: f.path === 'INBOX' ? '\\Inbox' : f.specialUse || '',
        noselect: flags.has('\\Noselect') || flags.has('\\NonExistent'),
        total: f.status?.messages ?? null,
        unseen: f.status?.unseen ?? null,
      };
    }).sort((a, b) => {
      const sa = SPECIAL_ORDER.indexOf(a.specialUse); const sb = SPECIAL_ORDER.indexOf(b.specialUse);
      if (sa !== sb) return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb);
      return a.path.localeCompare(b.path, undefined, { sensitivity: 'base', numeric: true });
    });
  });
}

async function specialFolder(c, use) {
  const list = await c.list();
  return list.find((f) => f.specialUse === use)?.path
    || list.find((f) => new RegExp(`^(INBOX[./])?(${{ '\\Trash': 'Trash|Deleted Items|Deleted Messages|Bin', '\\Sent': 'Sent|Sent Items|Sent Messages' }[use]})$`, 'i').test(f.path))?.path
    || '';
}

// ---------- messages ----------
const addr = (a) => (a ? { name: a.name || '', address: a.address || '' } : null);
const hasAttachments = (node) => !!node && ((node.disposition === 'attachment') || (node.childNodes || []).some(hasAttachments));

function summary(m) {
  const env = m.envelope || {};
  return {
    uid: m.uid,
    subject: env.subject || '(no subject)',
    from: addr(env.from?.[0]),
    to: (env.to || []).map(addr),
    date: (env.date || m.internalDate || new Date()).toISOString?.() || String(env.date),
    seen: m.flags?.has('\\Seen') || false,
    flagged: m.flags?.has('\\Flagged') || false,
    answered: m.flags?.has('\\Answered') || false,
    size: m.size || 0,
    attachments: hasAttachments(m.bodyStructure),
  };
}

/**
 * One page of a folder, newest first. With `q`, searches (Gmail's own search syntax
 * works on Gmail); `unread` and `starred` narrow it down. `pins` ([{ uid_validity, uid }])
 * are fetched on the first page as `pinned`; pins whose email has gone come back in `stalePins`.
 * Returns { messages, pinned, stalePins, total, page, pageSize, uidValidity }.
 */
export async function listMessages(account, password, folder, { page = 0, pageSize = 50, q = '', unread = false, starred = false, pins = [] } = {}) {
  return withClient(account, password, (c) => inFolder(c, folder, async (uidValidity, box) => {
    const fields = { uid: true, flags: true, envelope: true, internalDate: true, size: true, bodyStructure: true };
    const out = [];
    const pinned = [];
    const stalePins = [];
    const only = { ...(unread ? { seen: false } : {}), ...(starred ? { flagged: true } : {}) };
    let total = box.exists || 0;
    if (q || unread || starred) {
      let uids;
      if (q && c.capabilities.has('X-GM-EXT-1')) {
        uids = (await c.search({ gmraw: q, ...only }, { uid: true })) || [];
      } else if (q) {
        // Every word must appear somewhere (subject, sender, recipients or text).
        const words = q.split(/\s+/).filter(Boolean).slice(0, 6);
        let hit = null;
        for (const w of words) {
          const found = new Set((await c.search({ or: [{ subject: w }, { from: w }, { to: w }, { body: w }], ...only }, { uid: true })) || []);
          hit = hit ? new Set([...hit].filter((u) => found.has(u))) : found;
          if (!hit.size) break;
        }
        uids = [...(hit || [])];
      } else {
        uids = (await c.search(only, { uid: true })) || [];
      }
      uids.sort((a, b) => b - a);
      total = uids.length;
      const slice = uids.slice(page * pageSize, page * pageSize + pageSize);
      if (slice.length) for await (const m of c.fetch(slice, fields, { uid: true })) out.push(summary(m));
    } else if (total) {
      const end = total - page * pageSize;
      if (end >= 1) {
        const start = Math.max(1, end - pageSize + 1);
        for await (const m of c.fetch(`${start}:${end}`, fields)) out.push(summary(m));
      }
    }
    out.sort((a, b) => b.uid - a.uid);
    const want = page === 0 && !q && !unread && !starred ? pins.filter((p) => p.uid_validity === uidValidity).map((p) => Number(p.uid)) : [];
    if (want.length) {
      const got = new Map();
      for await (const m of c.fetch(want, fields, { uid: true })) got.set(m.uid, summary(m));
      for (const u of want) if (got.has(u)) pinned.push({ ...got.get(u), pinned: true }); else stalePins.push(u);
    }
    // A pin from before the folder was rebuilt (new UIDVALIDITY) points at nothing.
    for (const p of pins) if (p.uid_validity !== uidValidity) stalePins.push(Number(p.uid));
    return { messages: out, pinned, stalePins, total, page, pageSize, uidValidity };
  }));
}

// Recently opened messages, so the frame, attachments and replies don't refetch them.
const cache = new Map();
const cacheKey = (account, folder, uid) => `${account.id}\u0000${folder}\u0000${uid}`;
function remember(k, v) {
  cache.delete(k);
  cache.set(k, v);
  while (cache.size > 25) cache.delete(cache.keys().next().value);
}

async function parsedMessage(account, password, folder, uid, { markSeen = false } = {}) {
  const k = cacheKey(account, folder, uid);
  const hit = cache.get(k);
  if (hit && !markSeen) return hit;
  return withClient(account, password, (c) => inFolder(c, folder, async (uidValidity) => {
    let entry = hit;
    if (!entry) {
      const m = await c.fetchOne(String(uid), { uid: true, flags: true, envelope: true, source: true, internalDate: true }, { uid: true });
      if (!m?.source) throw Object.assign(new Error('That email no longer exists. It may have been moved or deleted.'), { userFacing: true, status: 404 });
      entry = { msg: m, parsed: await simpleParser(m.source), uidValidity, source: m.source };
      remember(k, entry);
    }
    if (markSeen && !entry.msg.flags?.has('\\Seen')) {
      await c.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true });
      entry.msg.flags?.add('\\Seen');
    }
    return entry;
  }));
}

/** A message ready to show: headers, plain text, whether it has HTML, and its attachments. Marks it as read. */
export async function readMessage(account, password, folder, uid) {
  const { msg, parsed, uidValidity } = await parsedMessage(account, password, folder, uid, { markSeen: true });
  const { html, text } = normaliseBodies(typeof parsed.html === 'string' ? parsed.html : '', parsed.text || '');
  const list = (v) => (v?.value || []).map(addr);
  return {
    uid: msg.uid,
    folder,
    uidValidity,
    subject: parsed.subject || msg.envelope?.subject || '(no subject)',
    from: list(parsed.from)[0] || addr(msg.envelope?.from?.[0]),
    to: list(parsed.to),
    cc: list(parsed.cc),
    replyTo: list(parsed.replyTo),
    date: (parsed.date || msg.internalDate || new Date()).toISOString(),
    messageId: parsed.messageId || '',
    references: [].concat(parsed.references || []),
    text,
    hasHtml: !!html,
    seen: true,
    flagged: msg.flags?.has('\\Flagged') || false,
    attachments: parsed.attachments.map((a, i) => ({ index: i, filename: a.filename || `attachment-${i + 1}`, size: a.size, contentType: a.contentType, inline: !!a.cid && a.contentDisposition === 'inline' })).filter((a) => !a.inline),
  };
}

/** The message's HTML, cleaned up for the sandboxed frame. Pictures sent inside the email (cid:) point at the attachment URL. */
export async function messageHtml(account, password, folder, uid, attachmentUrl) {
  const { parsed } = await parsedMessage(account, password, folder, uid);
  const { html } = normaliseBodies(typeof parsed.html === 'string' ? parsed.html : '', parsed.text || '');
  if (!html) return '';
  const byCid = new Map(parsed.attachments.map((a, i) => [String(a.cid || '').replace(/[<>]/g, ''), i]));
  const withCid = html.replace(/(["'(])cid:([^"')\s>]+)/gi, (m, q, cid) => (byCid.has(cid) ? `${q}${attachmentUrl(byCid.get(cid))}` : m));
  return sanitizeEmailHtml(withCid);
}

export async function attachment(account, password, folder, uid, index) {
  const { parsed } = await parsedMessage(account, password, folder, uid);
  const a = parsed.attachments[Number(index)];
  if (!a) throw Object.assign(new Error('Attachment not found.'), { userFacing: true, status: 404 });
  return { filename: a.filename || `attachment-${Number(index) + 1}`, contentType: a.contentType || 'application/octet-stream', content: a.content };
}

/** The full parsed message, for importing into the smart inbox. */
export async function rawMessage(account, password, folder, uid) {
  const { msg, parsed, uidValidity } = await parsedMessage(account, password, folder, uid);
  return { msg, parsed, uidValidity };
}

const uidList = (uids) => [].concat(uids).map(Number).filter((n) => Number.isInteger(n) && n > 0);
function dropCached(account, folder, uids) { for (const u of uids) cache.delete(cacheKey(account, folder, u)); }

/** Read/unread and starred. */
export async function setFlags(account, password, folder, uids, { seen, flagged } = {}) {
  const list = uidList(uids);
  if (!list.length) return { ok: true };
  return withClient(account, password, (c) => inFolder(c, folder, async (uidValidity) => {
    const set = list.join(',');
    if (seen === true) await c.messageFlagsAdd(set, ['\\Seen'], { uid: true });
    if (seen === false) await c.messageFlagsRemove(set, ['\\Seen'], { uid: true });
    if (flagged === true) await c.messageFlagsAdd(set, ['\\Flagged'], { uid: true });
    if (flagged === false) await c.messageFlagsRemove(set, ['\\Flagged'], { uid: true });
    dropCached(account, folder, list);
    return { ok: true, uidValidity };
  }));
}

/** The folder's UIDVALIDITY (pins are stored against it). */
export async function folderStatus(account, password, folder) {
  return withClient(account, password, (c) => inFolder(c, folder, async (uidValidity, box) => ({ uidValidity, exists: box.exists || 0 })));
}

/** Moves messages to another folder. */
export async function moveMessages(account, password, folder, uids, dest) {
  const list = uidList(uids);
  if (!list.length) return { ok: true, uidValidity: '' };
  if (!dest || dest === folder) throw Object.assign(new Error('Choose a different folder.'), { userFacing: true });
  return withClient(account, password, (c) => inFolder(c, folder, async (uidValidity) => {
    const r = await c.messageMove(list.join(','), dest, { uid: true });
    if (!r) throw Object.assign(new Error(`Your mail server couldn't move that to ${dest}.`), { userFacing: true });
    dropCached(account, folder, list);
    // Where each email landed, when the server says (UIDPLUS), so pins can follow them.
    const uidMap = r.uidMap instanceof Map ? Object.fromEntries(r.uidMap) : null;
    return { ok: true, uidValidity, dest, uidMap, destUidValidity: r.uidValidity != null ? String(r.uidValidity) : null };
  }));
}

/** Deletes messages: into the Bin, or for good if they're already there (or there's no Bin). */
export async function deleteMessages(account, password, folder, uids) {
  const list = uidList(uids);
  if (!list.length) return { ok: true, uidValidity: '' };
  return withClient(account, password, async (c) => {
    const trash = await specialFolder(c, '\\Trash');
    return inFolder(c, folder, async (uidValidity) => {
      const set = list.join(',');
      let permanent = false;
      if (trash && trash !== folder) {
        const r = await c.messageMove(set, trash, { uid: true });
        if (!r) throw Object.assign(new Error(`Your mail server couldn't move that to ${trash}.`), { userFacing: true });
      } else {
        await c.messageDelete(set, { uid: true });
        permanent = true;
      }
      dropCached(account, folder, list);
      return { ok: true, uidValidity, trash, permanent };
    });
  });
}

// ---------- sending ----------
/** Outgoing (SMTP) server: the one you set, else Gmail's, else smtp. + the IMAP server's domain. */
export function smtpSettings(account) {
  if (account.smtp_host) return { host: account.smtp_host, port: Number(account.smtp_port) || 465 };
  if (isGmail(account)) return { host: 'smtp.gmail.com', port: 465 };
  // An IP address or single-word host (a home server): same machine, SMTP port.
  if (/^[\d.]+$|^[^.]+$|:/.test(account.imap_host || '')) return { host: account.imap_host, port: 465 };
  const host = String(account.imap_host || '').replace(/^(imap|mail|imap4)\./i, '');
  const known = { 'outlook.office365.com': 'smtp.office365.com', 'mail.me.com': 'smtp.mail.me.com', 'mail.yahoo.com': 'smtp.mail.yahoo.com' };
  return { host: known[host] || known[account.imap_host] || `smtp.${host}`, port: 465 };
}

const escHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const textToHtml = (t) => `<div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.5">${escHtml(t).replace(/\r?\n/g, '<br>')}</div>`;
const fmtAddr = (a) => (a?.name ? `${a.name} <${a.address}>` : a?.address || '');

/**
 * Sends an email. `reply` / `forward` ({ folder, uid }) quote the original, keep the
 * conversation threaded and (for forwards) carry its attachments. A copy goes in your
 * Sent folder (Gmail does that by itself).
 */
export async function sendMessage(account, password, input) {
  const to = String(input.to || '').trim();
  if (!to && !String(input.cc || '').trim() && !String(input.bcc || '').trim()) throw Object.assign(new Error('Add at least one recipient.'), { userFacing: true });
  const from = { name: account.display_name || '', address: account.email };
  const mail = {
    from,
    to: to || undefined,
    cc: String(input.cc || '').trim() || undefined,
    bcc: String(input.bcc || '').trim() || undefined,
    subject: String(input.subject || '').trim() || '(no subject)',
    text: String(input.body || ''),
    html: textToHtml(String(input.body || '')),
    attachments: (input.attachments || []).map((a) => ({ filename: String(a.name || 'attachment'), contentType: a.type || undefined, content: Buffer.from(String(a.data || ''), 'base64') })),
  };
  const original = input.reply || input.forward;
  let orig = null;
  if (original?.folder && original?.uid) {
    orig = await parsedMessage(account, password, original.folder, original.uid);
    const p = orig.parsed;
    const when = (p.date || new Date()).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    const who = fmtAddr(p.from?.value?.[0]);
    const quoted = p.html
      ? sanitizeEmailHtml(typeof p.html === 'string' ? p.html : '')
      : textToHtml(p.text || '');
    if (input.reply) {
      if (p.messageId) {
        mail.inReplyTo = p.messageId;
        mail.references = [...[].concat(p.references || []), p.messageId].join(' ');
      }
      mail.html = `${textToHtml(mail.text)}<br><div>On ${escHtml(when)}, ${escHtml(who)} wrote:</div><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${quoted}</blockquote>`;
      mail.text = `${mail.text}\n\nOn ${when}, ${who} wrote:\n${(p.text || '').split('\n').map((l) => `> ${l}`).join('\n')}`;
    } else {
      const head = `---------- Forwarded message ----------\nFrom: ${who}\nDate: ${when}\nSubject: ${p.subject || ''}\nTo: ${(p.to?.value || []).map(fmtAddr).join(', ')}`;
      mail.html = `${textToHtml(mail.text)}<br><div>${escHtml(head).replace(/\n/g, '<br>')}</div><br>${quoted}`;
      mail.text = `${mail.text}\n\n${head}\n\n${p.text || ''}`;
      if (input.forward.attachments !== false) {
        mail.attachments.push(...p.attachments.map((a) => ({ filename: a.filename, contentType: a.contentType, content: a.content, cid: a.cid || undefined })));
      }
    }
  }

  const raw = await new MailComposer(mail).compile().build();
  const smtp = smtpSettings(account);
  const transport = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.port === 465,
    auth: { user: account.username, pass: password },
    connectionTimeout: 20_000,
    tls: { rejectUnauthorized: process.env.IMAP_ALLOW_SELF_SIGNED !== 'true' },
  });
  const recipients = [mail.to, mail.cc, mail.bcc].filter(Boolean).join(',');
  try {
    await transport.sendMail({ envelope: { from: account.email, to: recipients }, raw });
  } catch (e) {
    const why = e.responseCode === 535 || /auth/i.test(e.code || '') ? 'it rejected the login (check the password or app password)' : e.code === 'ECONNECTION' || e.code === 'ETIMEDOUT' || e.code === 'EDNS' ? `couldn't connect on port ${smtp.port}` : (e.response || e.message);
    throw Object.assign(new Error(`Couldn't send through ${smtp.host}: ${why}. Check the outgoing server in Accounts → edit this account.`), { userFacing: true });
  } finally {
    transport.close();
  }

  // Keep a copy in Sent, and mark the original as answered.
  let sentFolder = '';
  let warning = '';
  await withClient(account, password, async (c) => {
    if (!isGmail(account)) {
      sentFolder = await specialFolder(c, '\\Sent');
      if (sentFolder) await c.append(sentFolder, raw, ['\\Seen']).catch(() => { warning = `It was sent, but a copy couldn't be saved in ${sentFolder}.`; });
    }
    if (input.reply && original) {
      await inFolder(c, original.folder, () => c.messageFlagsAdd(String(original.uid), ['\\Answered'], { uid: true })).catch(() => {});
      cache.delete(cacheKey(account, original.folder, original.uid));
    }
  }).catch(() => {});
  return { ok: true, sentFolder, warning };
}
