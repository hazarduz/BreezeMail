import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import { classify } from './classifier.js';
import { extractLinks, htmlToText, pickPressKitLinks } from './links.js';

// IMPORTANT CONTRACT: the only change BreezeMail ever makes to a mailbox is adding
// the \Seen flag (mark as read). imapflow fetches bodies with BODY.PEEK, so scanning
// never changes read state, and nothing is ever moved, deleted, flagged or sent.

const LARGE_BYTES = 4 * 1024 * 1024;

function client(account, password) {
  return new ImapFlow({
    host: account.imap_host,
    port: account.imap_port,
    secure: !!account.secure && account.imap_port !== 143,
    auth: { user: account.username, pass: password },
    logger: false,
    socketTimeout: 120_000,
    // Only for home mail servers with self-signed certificates (opt-in).
    tls: { rejectUnauthorized: process.env.IMAP_ALLOW_SELF_SIGNED !== 'true' },
  });
}

async function withMailbox(account, password, fn) {
  const c = client(account, password);
  await c.connect();
  try {
    const lock = await c.getMailboxLock(account.mailbox || 'INBOX');
    try {
      return await fn(c, String(c.mailbox.uidValidity ?? '0'));
    } finally {
      lock.release();
    }
  } finally {
    await c.logout().catch(() => c.close());
  }
}

export async function testConnection(account, password) {
  await withMailbox(account, password, async () => {});
}

function attachmentsFromStructure(node, out = []) {
  if (!node) return out;
  const name = node.dispositionParameters?.filename || node.parameters?.name;
  if (node.disposition === 'attachment' || (name && !String(node.type || '').startsWith('text/'))) {
    if (name) out.push(name);
  }
  for (const child of node.childNodes || []) attachmentsFromStructure(child, out);
  return out;
}

export function buildMail(account, uidValidity, msg, parsed) {
  const env = msg.envelope || {};
  const fromObj = parsed?.from?.value?.[0] || env.from?.[0] || {};
  const subject = parsed?.subject || env.subject || '(no subject)';
  const date = parsed?.date || env.date || new Date();
  let html = '';
  let text = '';
  if (parsed) {
    html = typeof parsed.html === 'string' ? parsed.html : '';
    text = parsed.text || '';
    if (!text.trim() && html) text = htmlToText(html);
  } else {
    text = `This email is large (${((msg.size || 0) / 1048576).toFixed(1)} MB). Its full content and attachments are fetched when you mark it as Interested or Pick it up.`;
  }
  const attachments = parsed
    ? parsed.attachments.filter((a) => a.filename).map((a) => a.filename)
    : attachmentsFromStructure(msg.bodyStructure);
  const fromName = fromObj.name || '';
  const fromEmail = fromObj.address || '';
  const cls = classify({ subject, body: text, from: `${fromName} ${fromEmail}` });
  const { links } = extractLinks(html, text);
  const preview = text.replace(/\s+/g, ' ').trim();
  return {
    key: `${account.id}:${uidValidity}:${msg.uid}`,
    account_id: account.id,
    uid: msg.uid,
    uid_validity: uidValidity,
    from_name: fromName,
    from_email: fromEmail,
    subject,
    date: new Date(date).toISOString(),
    preview: preview.length > 240 ? preview.slice(0, 240) + '…' : preview,
    body_text: text.slice(0, 60000),
    body_html: html.length > 400000 ? '' : html,
    category: cls.category,
    confidence: cls.confidence,
    seen_on_server: msg.flags?.has('\\Seen') ? 1 : 0,
    attachment_names: JSON.stringify(attachments),
    press_kit_links: JSON.stringify(pickPressKitLinks(links)),
    partial: parsed ? 0 : 1,
  };
}

/** Scans one account; returns rows for messages not in knownKeys. */
export async function scanAccount(account, password, { days, unreadOnly, maxMessages, knownKeys, onProgress }) {
  return withMailbox(account, password, async (c, uidValidity) => {
    const since = new Date(Date.now() - days * 86400_000);
    const query = unreadOnly ? { seen: false, since } : { since };
    let uids = (await c.search(query, { uid: true })) || [];
    uids.sort((a, b) => a - b);
    if (uids.length > maxMessages) uids = uids.slice(-maxMessages);
    uids = uids.filter((u) => !knownKeys.has(`${account.id}:${uidValidity}:${u}`));
    if (!uids.length) return [];

    onProgress?.(`${account.email}: reading ${uids.length} new email(s)…`);
    const meta = [];
    for await (const m of c.fetch(uids, { uid: true, flags: true, size: true, envelope: true, bodyStructure: true }, { uid: true })) {
      meta.push(m);
    }
    const rows = [];
    const small = [];
    for (const m of meta) {
      if ((m.size || 0) <= LARGE_BYTES) small.push(m.uid);
      else rows.push(buildMail(account, uidValidity, m, null));
    }
    for (let i = 0; i < small.length; i += 20) {
      const batch = small.slice(i, i + 20);
      onProgress?.(`${account.email}: ${Math.min(i + 20, small.length)}/${small.length}`);
      for await (const m of c.fetch(batch, { uid: true, flags: true, envelope: true, source: true }, { uid: true })) {
        const parsed = await simpleParser(m.source, { skipImageLinks: true });
        rows.push(buildMail(account, uidValidity, m, parsed));
      }
    }
    return rows;
  });
}

/** Full message (attachments included), parsed. Does not mark as read. */
export async function fetchFull(account, password, mail) {
  return withMailbox(account, password, async (c, uidValidity) => {
    if (mail.uidValidity !== uidValidity) throw new Error('Mailbox changed on the server; rescan and try again.');
    const m = await c.fetchOne(String(mail.uid), { uid: true, flags: true, envelope: true, source: true }, { uid: true });
    if (!m?.source) throw new Error('Email no longer exists on the server.');
    return { msg: m, parsed: await simpleParser(m.source) };
  });
}

/** The one and only write BreezeMail performs: add the \Seen flag. */
export async function markRead(account, password, mail) {
  await withMailbox(account, password, async (c, uidValidity) => {
    if (mail.uidValidity !== uidValidity) throw new Error('Mailbox changed on the server; rescan and try again.');
    await c.messageFlagsAdd(String(mail.uid), ['\\Seen'], { uid: true });
  });
}

export const PRESETS = [
  { name: 'Gmail / Google Workspace', host: 'imap.gmail.com', port: 993, domains: ['gmail.com', 'googlemail.com'],
    help: 'Use a Google App Password (Google Account → Security → 2-Step Verification → App passwords). IMAP must be on in Gmail settings.' },
  { name: 'Outlook / Hotmail / Microsoft 365', host: 'outlook.office365.com', port: 993,
    domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com', 'hotmail.co.uk', 'outlook.co.uk', 'live.co.uk'],
    help: 'Microsoft is retiring password sign-in for IMAP. If login fails, forward this mailbox to an IMAP account (e.g. Gmail) and add that instead.' },
  { name: 'Yahoo Mail', host: 'imap.mail.yahoo.com', port: 993, domains: ['yahoo.com', 'yahoo.co.uk', 'ymail.com'], help: 'Generate an app password in Yahoo Account Security.' },
  { name: 'iCloud Mail', host: 'imap.mail.me.com', port: 993, domains: ['icloud.com', 'me.com', 'mac.com'], help: 'Use an app-specific password from appleid.apple.com. Username is the part before @.' },
  { name: 'Zoho Mail', host: 'imap.zoho.eu', port: 993, domains: ['zoho.com', 'zohomail.eu', 'zohomail.com'], help: 'Use imap.zoho.com if your account is US-hosted. App password needed with 2FA.' },
  { name: 'Fastmail', host: 'imap.fastmail.com', port: 993, domains: ['fastmail.com', 'fastmail.fm'], help: 'Create an app password in Settings → Privacy & Security.' },
  { name: 'GMX', host: 'imap.gmx.com', port: 993, domains: ['gmx.com', 'gmx.co.uk', 'gmx.net'], help: 'Enable IMAP access in GMX settings first.' },
];

export function presetFor(email) {
  const d = String(email).split('@')[1]?.toLowerCase().trim();
  return PRESETS.find((p) => p.domains.includes(d)) || null;
}

/** Autodetect IMAP for custom domains via Mozilla's ISPDB / autoconfig. */
export async function discover(email) {
  const domain = String(email).split('@')[1]?.toLowerCase().trim();
  if (!domain) return null;
  const urls = [
    `https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`,
    `https://autoconfig.thunderbird.net/v1.1/${domain}`,
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) continue;
      const xml = await res.text();
      const block = xml.match(/<incomingServer type="imap">([\s\S]*?)<\/incomingServer>/)?.[1];
      if (!block) continue;
      const host = block.match(/<hostname>([^<]+)<\/hostname>/)?.[1];
      const port = Number(block.match(/<port>(\d+)<\/port>/)?.[1] || 993);
      const socket = block.match(/<socketType>([^<]+)<\/socketType>/)?.[1] || 'SSL';
      if (host) return { host: host.replace('%EMAILDOMAIN%', domain), port, secure: socket === 'SSL' };
    } catch { /* try next */ }
  }
  return { host: `imap.${domain}`, port: 993, secure: true };
}
