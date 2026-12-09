// Sends articles to a WordPress site through its built-in REST API, signing in
// with an Application Password (Users → Profile → Application Passwords), so
// your real password is never stored and the access can be revoked any time.
// Sites with the email drafts plugin can use a "Mail app key" instead (below).
import fs from 'node:fs';
import path from 'node:path';
import { markdownToPostHtml } from '../public/markdown.js';

export class WordPressError extends Error {
  userFacing = true;
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** "yourwpsite.com" → "https://yourwpsite.com" */
export function normaliseSiteUrl(url) {
  let u = String(url || '').trim();
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try {
    const p = new URL(u);
    // People often paste the admin or API address: keep just the site.
    p.pathname = p.pathname.replace(/\/(wp-admin|wp-login\.php|wp-json)(\/.*)?$/, '').replace(/\/+$/, '');
    p.search = '';
    p.hash = '';
    return p.toString().replace(/\/+$/, '');
  } catch {
    throw new WordPressError("That doesn't look like a website address.");
  }
}

const apiBases = new Map(); // site → REST base that worked

function auth({ user, password }) {
  return `Basic ${Buffer.from(`${user}:${String(password).replace(/\s+/g, '')}`).toString('base64')}`;
}

async function wpFetch(base, route, init) {
  // Pretty permalinks give /wp-json/...; "plain" permalinks only answer ?rest_route=...
  const url = base.includes('?rest_route=')
    ? `${base}${route.replace('?', '&')}`
    : `${base}${route}`;
  return fetch(url, { ...init, redirect: 'follow', signal: init?.signal || AbortSignal.timeout(120_000) });
}

async function explain(res, site) {
  let j = null;
  const text = await res.text().catch(() => '');
  try { j = JSON.parse(text); } catch { /* not JSON */ }
  const msg = (j?.message || '').replace(/<[^>]+>/g, '');
  const code = j?.code || '';
  if (res.status === 401 || code === 'rest_not_logged_in' || code === 'incorrect_password' || code === 'invalid_username') {
    return new WordPressError(`WordPress didn't accept that email/username and app password.${msg ? ` (${msg})` : ''} Use the email address of the account you sign in with (e.g. your Google account) and the password WordPress showed after you approved BreezeMail.`, 401);
  }
  if (res.status === 403 || code.startsWith('rest_cannot')) {
    return new WordPressError(`Your WordPress user isn't allowed to do that.${msg ? ` (${msg})` : ''} It needs to be an Author, Editor or Administrator.`, 403);
  }
  if (code === 'rest_upload_file_too_big' || res.status === 413) return new WordPressError("That image is bigger than your WordPress site allows for uploads.", 413);
  if (!j && /<html/i.test(text)) {
    return new WordPressError(`${site} answered with a web page instead of WordPress's API (error ${res.status}). A security plugin or firewall (e.g. Wordfence, Cloudflare) may be blocking the REST API.`, res.status);
  }
  return new WordPressError(`WordPress error ${res.status}${msg ? `: ${msg}` : ''}`, res.status);
}

/** Finds the site's REST API address (it depends on the permalink setting). */
async function apiBase(site) {
  if (apiBases.has(site)) return apiBases.get(site);
  for (const base of [`${site}/wp-json/wp/v2`, `${site}/?rest_route=/wp/v2`]) {
    let res;
    try {
      res = await wpFetch(base, '/types/post', { signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      throw new WordPressError(`Couldn't reach ${site} (${e.cause?.code || e.message}).`);
    }
    if (res.ok && /json/.test(res.headers.get('content-type') || '')) {
      apiBases.set(site, base);
      return base;
    }
  }
  throw new WordPressError(`Couldn't find WordPress's REST API on ${site}. Check the address, and that no plugin turns the REST API off.`);
}

async function call(conn, route, init = {}) {
  const site = normaliseSiteUrl(conn.url);
  if (!site || !conn.user || !conn.password) throw new WordPressError('Set up your WordPress site in Settings → WordPress first.');
  const base = await apiBase(site);
  let res;
  try {
    res = await wpFetch(base, route, { ...init, headers: { Authorization: auth(conn), ...(init.headers || {}) } });
  } catch (e) {
    throw new WordPressError(`Couldn't reach ${site} (${e.cause?.code || e.message}).`);
  }
  if (!res.ok) throw await explain(res, site);
  return res.json();
}

/**
 * Looks a site up and returns WordPress's "Authorize Application" page, where you
 * log in however you normally do (Google sign-in included) and approve BreezeMail.
 * WordPress then creates an application password for it, so you never need to
 * know a username or make a password yourself.
 */
export async function discoverSite(url, { returnUrl = '' } = {}) {
  const site = normaliseSiteUrl(url);
  if (!site) throw new WordPressError('Enter your site address.');
  let index = null;
  for (const u of [`${site}/wp-json/`, `${site}/?rest_route=/`]) {
    try {
      const res = await fetch(u, { redirect: 'follow', signal: AbortSignal.timeout(20_000) });
      if (res.ok && /json/.test(res.headers.get('content-type') || '')) { index = await res.json(); break; }
    } catch (e) {
      if (u.includes('wp-json')) continue;
      throw new WordPressError(`Couldn't reach ${site} (${e.cause?.code || e.message}).`);
    }
  }
  if (!index) throw new WordPressError(`Couldn't find WordPress on ${site}. Check the address, and that no plugin or firewall blocks WordPress's REST API.`);
  const name = decodeEntities(index.name || '') || site;
  const authUrl = index.authentication?.['application-passwords']?.endpoints?.authorization;
  const fallbackAuthUrl = `${normaliseSiteUrl(index.home || index.url || site)}/wp-admin/authorize-application.php`;
  const q = new URLSearchParams({ app_name: 'BreezeMail', app_id: 'f4b0e0a2-7d0c-4c43-9a2e-b2ee3d6c1a55' });
  if (/^https:\/\//.test(returnUrl)) {
    q.set('success_url', returnUrl);
    q.set('reject_url', returnUrl);
  }
  // The email drafts plugin offers Mail app keys, which work even with app connections off.
  const draftKeys = (index.namespaces || []).includes(DRAFT_NAMESPACE);
  if (!authUrl) {
    return { site: normaliseSiteUrl(index.home || index.url || site), name, draftKeys, disabled: true, fixes: whyAppPasswordsOff(index), authUrl: `${fallbackAuthUrl}?${q}`, returnsAutomatically: q.has('success_url') };
  }
  return { site: normaliseSiteUrl(index.home || index.url || site), name: decodeEntities(index.name || ''), draftKeys, authUrl: `${authUrl}?${q}`, returnsAutomatically: q.has('success_url') };
}

/**
 * WordPress hides its app-connection details when Application Passwords are off.
 * Its public API lists the plugins that add API routes, so name the likely culprit
 * and the exact setting to change.
 */
export function whyAppPasswordsOff(index) {
  const ns = (index.namespaces || []).join(' ');
  const fixes = [];
  if (/^http:\/\//.test(index.home || index.url || '')) {
    fixes.push({ title: "WordPress doesn't think your site uses HTTPS", steps: 'In WordPress go to Settings → General and make sure both "WordPress Address" and "Site Address" start with https://. If your site is behind Cloudflare, set SSL/TLS to "Full" rather than "Flexible".' });
  }
  if (/wordfence/i.test(ns)) {
    fixes.push({ title: 'Wordfence', steps: 'In WordPress go to Wordfence → Login Security → Settings, untick "Disable WordPress application passwords" and press Save.' });
  }
  if (/ithemes-security|solid-security/i.test(ns)) {
    fixes.push({ title: 'Solid Security (iThemes)', steps: 'In WordPress go to Security → Settings → Advanced → WordPress Tweaks and allow Application Passwords (or REST API access for logged-in users), then save.' });
  }
  if (/aios|all-in-one-wp-security/i.test(ns)) {
    fixes.push({ title: 'All-In-One Security', steps: 'In WordPress go to WP Security → Miscellaneous (or Firewall) and turn off the option that disables application passwords / restricts the REST API.' });
  }
  if (/sucuri/i.test(ns)) fixes.push({ title: 'Sucuri', steps: 'Check Sucuri Security → Settings → Hardening for an option that disables application passwords.' });
  fixes.push({ title: fixes.length ? 'Still not working?' : 'A plugin or your host has switched them off', steps: 'Look in your security, login or "disable features" plugins for a setting mentioning "application passwords" and turn it off. Some hosts switch them off too; their support can turn them back on. Then press Check again.' });
  return fixes;
}

/** Checks the login works and the user can write posts. Returns { name, site }. */
export async function testWordPress(conn) {
  const me = await call(conn, '/users/me?context=edit');
  const caps = me.capabilities || {};
  if (!caps.edit_posts) throw new WordPressError(`${me.name || conn.user} can't write posts on this site. Use an Author, Editor or Administrator account.`);
  return { name: me.name || me.username || conn.user, username: me.username || '', canPublish: !!caps.publish_posts, site: normaliseSiteUrl(conn.url) };
}

/** Post categories: [{ id, name }] */
export async function listCategories(conn) {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const batch = await call(conn, `/categories?per_page=100&page=${page}&orderby=name&_fields=id,name,parent`);
    out.push(...batch.map((c) => ({ id: c.id, name: decodeEntities(c.name), parent: c.parent })));
    if (batch.length < 100) break;
  }
  return out;
}

const decodeEntities = (s) => String(s).replace(/&amp;/g, '&').replace(/&#0?39;|&#8217;/g, '’').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>');

/** The draft's Markdown as WordPress post HTML, with "[Name: add…]" notes highlighted so they're hard to miss. */
export const articleHtml = (body) => markdownToPostHtml(body || '');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
export const UPLOADABLE = Object.keys(MIME);

/** Guesses the best featured image from a press kit: key art / header / hero first, then the biggest file. */
export function pickFeaturedImage(dir, files) {
  const imgs = files.filter((f) => UPLOADABLE.includes(path.extname(f).toLowerCase()));
  if (!imgs.length) return '';
  const size = (f) => { try { return fs.statSync(path.join(dir, f)).size; } catch { return 0; } };
  const score = (f) => (/key.?art|header|hero|banner|cover|capsule|feature|wallpaper/i.test(f) ? 1e12 : 0)
    - (/logo|icon|avatar/i.test(f) ? 1e12 : 0) + Math.min(size(f), 8e6);
  return [...imgs].sort((a, b) => score(b) - score(a))[0];
}

async function uploadImage(conn, file, alt) {
  const ext = path.extname(file).toLowerCase();
  const data = fs.readFileSync(file);
  const name = path.basename(file).replace(/[^\w.\-]+/g, '-');
  const media = await call(conn, '/media', {
    method: 'POST',
    headers: { 'Content-Type': MIME[ext], 'Content-Disposition': `attachment; filename="${name}"` },
    body: data,
  });
  if (alt) await call(conn, `/media/${media.id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ alt_text: alt }) }).catch(() => {});
  return media.id;
}

/**
 * Creates (or, if it was sent before, updates) the post.
 * Returns { id, link, editLink, status, imageError }.
 */
export async function sendPost(conn, { title, body, status = 'draft', categories = [], imageFile = '', existingId = null }) {
  let featured_media;
  let imageError = '';
  if (imageFile) {
    try {
      featured_media = await uploadImage(conn, imageFile, title);
    } catch (e) {
      imageError = `The post was sent, but the featured image wasn't: ${e.message}`;
    }
  }
  const payload = { title, content: articleHtml(body), status, ...(categories.length ? { categories } : {}), ...(featured_media ? { featured_media } : {}) };
  const json = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) };
  let post;
  if (existingId) {
    try {
      post = await call(conn, `/posts/${existingId}`, json);
    } catch (e) {
      if (e.status !== 404 && e.status !== 410) throw e; // deleted on the site: make a new one
    }
  }
  post ??= await call(conn, '/posts', json);
  const site = normaliseSiteUrl(conn.url);
  return { id: post.id, link: post.link, editLink: `${site}/wp-admin/post.php?post=${post.id}&action=edit`, status: post.status, imageError };
}

// ---------- Mail app keys (the "email drafts" plugin) ----------
// Some sites sign in with Google only and switch Application Passwords off. The
// email drafts plugin gives each writer a "Mail app key" instead: it can only make
// drafts in that writer's name, never sign in, open the admin or publish.
export const DRAFT_NAMESPACE = 'cn/v1';
export const KEY_PATTERN = /^cnk_[A-Za-z0-9]{64}$/;
export const APP_ID_PATTERN = /^[A-Za-z0-9._-]{3,64}$/;
const draftBases = new Map(); // site → base that worked

async function keyFetch(conn, base, route, body) {
  const key = String(conn.key || '').trim();
  return fetch(`${base}${route}`, {
    method: 'POST',
    redirect: 'follow',
    signal: AbortSignal.timeout(60_000),
    headers: {
      // Some servers drop Authorization before WordPress sees it; the plugin also reads X-CN-Key.
      Authorization: `Bearer ${key}`,
      'X-CN-Key': key,
      'X-CN-App': String(conn.appId || '').trim(),
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function keyCall(conn, route, body) {
  const site = normaliseSiteUrl(conn.url);
  if (!site || !conn.key || !conn.appId) throw new WordPressError('Set up your WordPress site in Settings → WordPress first.');
  const bases = draftBases.has(site) ? [draftBases.get(site)] : [`${site}/wp-json/${DRAFT_NAMESPACE}`, `${site}/?rest_route=/${DRAFT_NAMESPACE}`];
  let last = null;
  for (const base of bases) {
    let res;
    try {
      res = await keyFetch(conn, base, route, body);
    } catch (e) {
      throw new WordPressError(`Couldn't reach ${site} (${e.cause?.code || e.message}).`);
    }
    const text = await res.text().catch(() => '');
    let j = null;
    try { j = JSON.parse(text); } catch { /* not JSON */ }
    if (res.ok && j) {
      draftBases.set(site, base);
      return j;
    }
    // Plain permalinks: /wp-json/ isn't there, so try ?rest_route= before giving up.
    if (res.status === 404 && (!j || j.code === 'rest_no_route') && base.includes('/wp-json/')) { last = { res, j, text }; continue; }
    last = { res, j, text };
    break;
  }
  const { res, j, text } = last;
  if (j?.code === 'rest_no_route' || (res.status === 404 && !j?.code?.startsWith('cn_ed_'))) {
    throw new WordPressError(`${site} doesn't have the email drafts plugin (or it's switched off), so Mail app keys won't work there.`, 404);
  }
  if (j?.message && String(j.code || '').startsWith('cn_ed_')) {
    // The plugin's messages are written for people. Add what to do next where it helps.
    const extra = {
      cn_ed_no_key: ' Paste your Mail app key in Settings → WordPress.',
      cn_ed_bad_key: ' Make a new key in WordPress (Users → Profile → Mail app key) and paste it into Settings → WordPress.',
      cn_ed_wrong_app: ' The App ID in Settings → WordPress must match the one you typed when you made the key.',
    }[j.code] || '';
    throw new WordPressError(`${j.message.replace(/<[^>]+>/g, '')}${extra}`, res.status);
  }
  if (!j && /<html/i.test(text)) {
    throw new WordPressError(`${site} answered with a web page instead of WordPress's API (error ${res.status}). A security plugin or firewall (e.g. Wordfence, Cloudflare) may be blocking it.`, res.status);
  }
  throw new WordPressError(`WordPress error ${res.status}${j?.message ? `: ${j.message}` : ''}`, res.status);
}

/** Checks a Mail app key. Returns { name, site }. Never retried: wrong keys count towards a lock-out. */
export async function checkDraftKey(conn) {
  const r = await keyCall(conn, '/check');
  return { name: r.user || '', siteName: r.site || '', site: normaliseSiteUrl(conn.url), draftsOnly: true };
}

/**
 * Makes a draft from HTML or plain text. The site keeps text, links and simple
 * formatting only (images, tables and styles are removed there).
 * Returns { id, link, editLink, status }.
 */
export async function sendDraft(conn, { title, content, source }) {
  const clean = (v, n) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);
  const body = { title: clean(title, 200) || 'Untitled', content: String(content || '') };
  if (Buffer.byteLength(body.content) > 500_000) throw new WordPressError('That is too long to send (the limit is 500 KB). Select part of it and try again.', 413);
  if (source) {
    const src = Object.fromEntries(Object.entries({ from: source.from, subject: source.subject, date: source.date }).filter(([, v]) => v).map(([k, v]) => [k, clean(v, 500)]));
    if (Object.keys(src).length) body.source = src;
  }
  const r = await keyCall(conn, '/draft', body);
  return { id: r.id, link: '', editLink: r.edit_url || `${normaliseSiteUrl(conn.url)}/wp-admin/post.php?post=${r.id}&action=edit`, status: r.status || 'draft', imageError: '' };
}
