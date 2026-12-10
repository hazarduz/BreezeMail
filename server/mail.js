import { ImapFlow } from 'imapflow';
import dns from 'node:dns/promises';
import net from 'node:net';
import { simpleParser } from 'mailparser';
import { classify } from './classifier.js';
import { extractLinks, pickPressKitLinks, normaliseBodies } from './links.js';

// IMPORTANT CONTRACT: the Smart inbox (scanning, I'm interested, Pick up) changes a mailbox in only two ways: adding the \Seen
// flag (mark as read) when you act on an email, and, only if you choose a folder for
// an account, moving an email you pick up into that folder. imapflow fetches bodies
// with BODY.PEEK, so scanning never changes read state, and nothing is ever deleted,
// flagged or sent here. Deleting, moving, flagging and sending live in webmail.js and only
// happen when the user asks for them in Mail.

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
    ({ html, text } = normaliseBodies(typeof parsed.html === 'string' ? parsed.html : '', parsed.text || ''));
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
    folder: null, // null = the account's scanned folder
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

/** The account's folders: [{ path, name, depth, specialUse }], in server order. */
export async function listFolders(account, password) {
  const c = client(account, password);
  await c.connect();
  try {
    const list = await c.list();
    return list
      .filter((f) => !(f.flags instanceof Set ? f.flags.has('\\Noselect') || f.flags.has('\\NonExistent') : false))
      .map((f) => ({ path: f.path, name: f.name, depth: f.delimiter ? f.path.split(f.delimiter).length - 1 : 0, specialUse: f.specialUse || '', delimiter: f.delimiter || '/' }))
      .sort((a, b) => (a.path === 'INBOX' ? -1 : b.path === 'INBOX' ? 1 : a.path.localeCompare(b.path, undefined, { sensitivity: 'base', numeric: true })));
  } finally {
    await c.logout().catch(() => c.close());
  }
}

/** Creates a folder (e.g. "Press/Covered"). Returns its path. */
export async function createFolder(account, password, path) {
  const c = client(account, password);
  await c.connect();
  try {
    const r = await c.mailboxCreate(path);
    return r?.path || path;
  } finally {
    await c.logout().catch(() => c.close());
  }
}

/** Moves an email into `folder` (only when you've chosen one for the account). */
export async function moveToFolder(account, password, mail, folder) {
  return withMailbox(account, password, async (c, uidValidity) => {
    if (mail.uidValidity !== uidValidity) throw new Error('Mailbox changed on the server; rescan and try again.');
    const r = await c.messageMove(String(mail.uid), folder, { uid: true });
    if (!r) throw new Error(`Your mail server couldn't move it to ${folder}. Check the folder still exists.`);
    return r;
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

// Hosted mail services, recognised from a domain's MX (mail exchanger) records.
// Custom domains like you@yoursite.co.uk usually have their mail handled by one of these.
const MX_PROVIDERS = [
  { mx: ['google.com', 'googlemail.com'], name: 'Google Workspace', host: 'imap.gmail.com',
    help: 'Use a Google App Password (Google Account → Security → 2-Step Verification → App passwords), not your normal password. IMAP must be on in Gmail settings.' },
  { mx: ['outlook.com'], name: 'Microsoft 365', host: 'outlook.office365.com',
    help: 'Microsoft 365 business mailboxes usually block password sign-in for IMAP. If login fails, forward this mailbox to an IMAP account (e.g. Gmail) and add that instead.' },
  { mx: ['zoho.eu'], name: 'Zoho Mail (EU)', host: 'imap.zoho.eu', help: 'Use an app password if you have 2FA on, and make sure IMAP access is enabled in Zoho Mail settings.' },
  { mx: ['zoho.com'], name: 'Zoho Mail', host: 'imap.zoho.com', help: 'Use an app password if you have 2FA on, and make sure IMAP access is enabled in Zoho Mail settings.' },
  { mx: ['zoho.in'], name: 'Zoho Mail (India)', host: 'imap.zoho.in', help: 'Use an app password if you have 2FA on.' },
  { mx: ['messagingengine.com'], name: 'Fastmail', host: 'imap.fastmail.com', help: 'Create an app password in Settings → Privacy & Security.' },
  { mx: ['icloud.com'], name: 'iCloud Mail (custom domain)', host: 'imap.mail.me.com', help: 'Use an app-specific password from appleid.apple.com.' },
  { mx: ['yahoodns.net'], name: 'Yahoo Mail', host: 'imap.mail.yahoo.com', help: 'Generate an app password in Yahoo Account Security.' },
  { mx: ['privateemail.com'], name: 'Namecheap Private Email', host: 'mail.privateemail.com', help: 'Use your mailbox password.' },
  { mx: ['titan.email'], name: 'Titan Email', host: 'imap.titan.email', help: 'Use your mailbox password.' },
  { mx: ['hostinger.com'], name: 'Hostinger Email', host: 'imap.hostinger.com', help: 'Use your mailbox password.' },
  { mx: ['secureserver.net'], name: 'GoDaddy Email', host: 'imap.secureserver.net', help: 'Use your mailbox password.' },
  { mx: ['ionos.co.uk'], name: 'IONOS', host: 'imap.ionos.co.uk', help: 'Use your mailbox password.' },
  { mx: ['ionos.com'], name: 'IONOS', host: 'imap.ionos.com', help: 'Use your mailbox password.' },
  { mx: ['mailbox.org'], name: 'mailbox.org', host: 'imap.mailbox.org', help: 'Use your mailbox password.' },
];

const endsWithDomain = (host, d) => host === d || host.endsWith(`.${d}`);

/** The domain's mail servers, best first ([] if there are none or DNS fails). */
export async function mxHosts(domain) {
  try {
    const records = await dns.resolveMx(domain);
    return records.sort((a, b) => a.priority - b.priority).map((r) => r.exchange.toLowerCase().replace(/\.$/, '')).filter(Boolean);
  } catch {
    return [];
  }
}

/** Recognises a hosted mail service from the domain's MX records. */
export async function mxProvider(domain) {
  const hosts = await mxHosts(domain);
  for (const h of hosts) {
    const p = MX_PROVIDERS.find((x) => x.mx.some((d) => endsWithDomain(h, d)));
    if (p) return { name: p.name, host: p.host, port: p.port || 993, secure: p.secure ?? true, help: p.help, mx: h };
  }
  return hosts.length ? { mx: hosts[0] } : null;
}

async function canConnect(host, port, ms = 4000) {
  return new Promise((resolve) => {
    const sock = net.connect({ host, port, timeout: ms });
    const done = (ok) => { sock.destroy(); resolve(ok); };
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
  });
}

/** Explains a failed IMAP login/connection, with the server's own words and a better server if we know one. */
export async function explainImapError(err, { email, imapHost, imapPort }) {
  const text = String(err?.responseText || err?.message || err || '').replace(/\s+/g, ' ').trim();
  const code = err?.code || err?.cause?.code || '';
  const domain = String(email || '').split('@')[1]?.toLowerCase().trim() || '';
  const authFailed = err?.authenticationFailed || /AUTHENTICATIONFAILED|invalid credentials|LOGIN failed|Authentication failed|AUTHENTICATE failed/i.test(text);
  let msg;
  let quote = true; // include the server's own reply
  if (authFailed) msg = `${imapHost} rejected the login.`;
  else if (/ENOTFOUND|EAI_AGAIN/.test(code + text)) { msg = `Couldn't find a server called ${imapHost}.`; quote = false; }
  else if (/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|ECONNRESET/.test(code + text)) { msg = `Couldn't connect to ${imapHost} on port ${imapPort}.`; quote = false; }
  else if (/certificate|self[- ]signed|altname|CERT_/i.test(code + text)) { msg = `${imapHost}'s security certificate isn't valid for that name. Your provider may use a different server name.`; quote = false; }
  else msg = `Couldn't sign in to ${imapHost}.`;
  if (quote && text && !/^Command failed$/i.test(text)) msg += ` The server said: “${text.slice(0, 200)}”.`;

  if (domain && !presetFor(email)) {
    const mx = await mxProvider(domain);
    const host = String(imapHost || '').toLowerCase();
    if (mx?.host && mx.host !== host) {
      return `${msg} Your domain's email is handled by ${mx.name}, so the IMAP server should be ${mx.host}. ${mx.help}`;
    }
    if (!mx?.host && mx?.mx && mx.mx !== host) {
      return `${msg} Your domain's mail server is ${mx.mx}. Try that as the IMAP server, or check your email provider's IMAP settings.`;
    }
  }
  if (authFailed) msg += ' Check the username and password. Most providers need an app password rather than your normal one.';
  return msg;
}

/**
 * Works out the IMAP server for a custom domain. Order: the domain's own
 * autoconfig file, its MX records (recognised hosted services), Mozilla's
 * ISPDB, the MX server itself (typical for cPanel-style hosting), then a guess.
 */
export async function discover(email) {
  const domain = String(email).split('@')[1]?.toLowerCase().trim();
  if (!domain) return null;
  const fromXml = (xml) => {
    const block = xml.match(/<incomingServer type="imap">([\s\S]*?)<\/incomingServer>/)?.[1];
    if (!block) return null;
    const host = block.match(/<hostname>([^<]+)<\/hostname>/)?.[1];
    const port = Number(block.match(/<port>(\d+)<\/port>/)?.[1] || 993);
    const socket = block.match(/<socketType>([^<]+)<\/socketType>/)?.[1] || 'SSL';
    return host ? { host: host.replace('%EMAILDOMAIN%', domain), port, secure: socket === 'SSL' } : null;
  };
  const tryXml = async (url) => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      return res.ok ? fromXml(await res.text()) : null;
    } catch {
      return null;
    }
  };

  for (const url of [
    `https://autoconfig.${domain}/mail/config-v1.1.xml?emailaddress=${encodeURIComponent(email)}`,
    `https://${domain}/.well-known/autoconfig/mail/config-v1.1.xml`,
  ]) {
    const r = await tryXml(url);
    if (r) return { ...r, name: null, help: null, source: 'autoconfig' };
  }

  const mx = await mxProvider(domain);
  if (mx?.host) return { host: mx.host, port: mx.port, secure: mx.secure, name: mx.name, help: mx.help, source: 'mx' };

  const ispdb = await tryXml(`https://autoconfig.thunderbird.net/v1.1/${domain}`);
  if (ispdb) return { ...ispdb, name: null, help: null, source: 'ispdb' };

  // cPanel/Plesk-style hosting: the MX server normally serves IMAP too, and its TLS certificate matches.
  if (mx?.mx && (await canConnect(mx.mx, 993))) {
    return { host: mx.mx, port: 993, secure: true, name: null, help: `Found your mail server from your domain's records (${mx.mx}).`, source: 'mx-host' };
  }
  return { host: `imap.${domain}`, port: 993, secure: true, name: null, help: null, source: 'guess' };
}
