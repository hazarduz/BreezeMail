// Sends articles to a WordPress site through its built-in REST API, signing in
// with an Application Password (Users → Profile → Application Passwords), so
// your real password is never stored and the access can be revoked any time.
import fs from 'node:fs';
import path from 'node:path';
import { renderMarkdown } from '../public/markdown.js';

export class WordPressError extends Error {
  userFacing = true;
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

/** "controllernerds.co.uk" → "https://controllernerds.co.uk" */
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
    return new WordPressError(`WordPress didn't accept the username or application password.${msg ? ` (${msg})` : ''} Use your WordPress username (not your email, unless you sign in with it) and an Application Password from Users → Profile, not your normal password.`, 401);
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

/** Checks the login works and the user can write posts. Returns { name, site }. */
export async function testWordPress(conn) {
  const me = await call(conn, '/users/me?context=edit');
  const caps = me.capabilities || {};
  if (!caps.edit_posts) throw new WordPressError(`${me.name || conn.user} can't write posts on this site. Use an Author, Editor or Administrator account.`);
  return { name: me.name || me.username || conn.user, canPublish: !!caps.publish_posts, site: normaliseSiteUrl(conn.url) };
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

/** The draft's Markdown as WordPress post HTML, with "[Martin: add…]" notes highlighted so they're hard to miss. */
export function articleHtml(body) {
  return renderMarkdown(body || '')
    .replace(/<span class="placeholder-note">([\s\S]*?)<\/span>/g, '<mark>$1</mark>')
    .replace(/ target="_blank" rel="noopener noreferrer"/g, '')
    // The app shows "##" one level smaller (its page title is the h1); on WordPress "##" is a normal h2.
    .replace(/<(\/?)h([34])>/g, (_, slash, n) => `<${slash}h${n - 1}>`);
}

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
