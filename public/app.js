import { renderMarkdown, markdownToPlain, markdownToPostHtml, embargoNotice } from './markdown.js';

// ---------------------------------------------------------------- helpers
const $ = (sel, el = document) => el.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const enc = encodeURIComponent;

const ICONS = {
  reply: 'M10 9V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
  replyAll: 'M7 8V5l-7 7 7 7v-3l-4-4 4-4zm6 1V5l-7 7 7 7v-4.1c5 0 8.5 1.6 11 5.1-1-5-4-10-11-11z',
  forward: 'M14 9V5l7 7-7 7v-4.1c-5 0-8.5 1.6-11 5.1 1-5 4-10 11-11z',
  star: 'M12 17.3l6.2 3.7-1.6-7 5.4-4.7-7.1-.6L12 2 9.1 8.7 2 9.3l5.4 4.7-1.6 7z',
  starOutline: 'M22 9.2l-7.2-.6L12 2 9.2 8.6 2 9.2l5.5 4.7L5.8 21 12 17.3l6.2 3.7-1.6-7.1zM12 15.4l-3.8 2.3 1-4.3-3.3-2.9 4.4-.4L12 6.1l1.7 4 4.4.4-3.3 2.9 1 4.3z',
  pin: 'M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z',
  pinOutline: 'M14 4v5c0 1.12.37 2.16 1 3H9c.65-.86 1-1.9 1-3V4h4m3-2H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3V4h1c.55 0 1-.45 1-1s-.45-1-1-1z',
  close: 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  dock: 'M22 3.41 16.71 8.7 20 12h-8V4l3.29 3.29L20.59 2 22 3.41zM3.41 22l5.29-5.29L12 20v-8H4l3.29 3.29L2 20.59 3.41 22z',
  chevD: 'M7.41 8.59 12 13.17l4.59-4.58L18 10l-6 6-6-6z',
  chevL: 'M15.4 7.4 14 6l-6 6 6 6 1.4-1.4-4.6-4.6z',
  chevR: 'M8.6 16.6 10 18l6-6-6-6-1.4 1.4 4.6 4.6z',
  send: 'M2 21l21-9L2 3v7l15 2-15 2z',
  inbox: 'M4 4h16v10h-4.5a3.5 3.5 0 0 1-7 0H4zm0 12h3.3a5.5 5.5 0 0 0 9.4 0H20v4H4z',
  spark: 'M12 2l2.2 6.3L20.5 10l-6.3 2.2L12 18.5l-2.2-6.3L3.5 10l6.3-1.7zM19 15l1 2.6 2.6 1-2.6 1L19 22l-1-2.4-2.6-1 2.6-1z',
  at: 'M12 2a10 10 0 1 0 5 18.7l-1-1.7A8 8 0 1 1 20 12v1.5a1.5 1.5 0 0 1-3 0V12a5 5 0 1 0-1.5 3.5A3.5 3.5 0 0 0 22 13.5V12A10 10 0 0 0 12 2zm0 13a3 3 0 1 1 0-6 3 3 0 0 1 0 6z',
  tune: 'M3 17v2h6v-2zm0-12v2h10V5zm10 16v-2h8v-2h-8v-2h-2v6zM7 9v2H3v2h4v2h2V9zm14 4v-2H11v2zm-6-4h2V7h4V5h-4V3h-2z',
  radar: 'M12 2a10 10 0 1 0 10 10h-2a8 8 0 1 1-8-8zm0 4a6 6 0 1 0 6 6h-2a4 4 0 1 1-4-4zm0 4a2 2 0 1 0 2 2l6.4-6.4-1.4-1.4L12.6 10.1A2 2 0 0 0 12 10z',
  search: 'M10 2a8 8 0 1 0 4.9 14.3l5.4 5.4 1.4-1.4-5.4-5.4A8 8 0 0 0 10 2zm0 2a6 6 0 1 1 0 12 6 6 0 0 1 0-12z',
  people: 'M16 11a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm-8 0a3 3 0 1 0-3-3 3 3 0 0 0 3 3zm0 2c-2.3 0-7 1.2-7 3.5V19h14v-2.5C15 14.2 10.3 13 8 13zm8 0c-.3 0-.6 0-1 .1a4.2 4.2 0 0 1 2 3.4V19h6v-2.5c0-2.3-4.7-3.5-7-3.5z',
  download: 'M5 20h14v-2H5zm7-18v11.2l-4.6-4.6L6 10l6 6 6-6-1.4-1.4L13 13.2V2z',
  done: 'M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z',
  archive: 'M20.5 5.2 19.1 3.5A1.5 1.5 0 0 0 18 3H6a1.5 1.5 0 0 0-1.2.5L3.5 5.2A2 2 0 0 0 3 6.5V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.5a2 2 0 0 0-.5-1.3zM12 17.5 6.5 12H10v-2h4v2h3.5zM5.1 5l.8-1h12l.9 1z',
  unarchive: 'M20.5 5.2 19.1 3.5A1.5 1.5 0 0 0 18 3H6a1.5 1.5 0 0 0-1.2.5L3.5 5.2A2 2 0 0 0 3 6.5V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6.5a2 2 0 0 0-.5-1.3zM14 15v2h-4v-2H6.5L12 9.5l5.5 5.5zM5.1 5l.8-1h12l.9 1z',
  clip: 'M16.5 6v11.5a4 4 0 0 1-8 0V5a2.5 2.5 0 0 1 5 0v10.5a1 1 0 0 1-2 0V6H10v9.5a2.5 2.5 0 0 0 5 0V5a4 4 0 0 0-8 0v12.5a5.5 5.5 0 0 0 11 0V6z',
  zip: 'M20 6h-8l-2-2H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2zm-2 6h-2v2h2v2h-2v2h-2v-2h2v-2h-2v-2h2v-2h-2V8h2v2h2z',
  link: 'M3.9 12a3.1 3.1 0 0 1 3.1-3.1h4V7H7a5 5 0 0 0 0 10h4v-1.9H7A3.1 3.1 0 0 1 3.9 12zM8 13h8v-2H8zm9-6h-4v1.9h4a3.1 3.1 0 0 1 0 6.2h-4V17h4a5 5 0 0 0 0-10z',
  open: 'M19 19H5V5h7V3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7h-2zM14 3v2h3.6l-9.8 9.8 1.4 1.4L19 6.4V10h2V3z',
  back: 'M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z',
  edit: 'M3 17.2V21h3.8l11-11-3.8-3.8zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8z',
  copy: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11z',
  refresh: 'M17.6 6.4A8 8 0 1 0 19.7 14h-2.1A6 6 0 1 1 12 6a5.9 5.9 0 0 1 4.2 1.8L13 11h7V4z',
  trash: 'M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z',
  plus: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6z',
  palette: 'M12 3a9 9 0 0 0 0 18 1.5 1.5 0 0 0 1.1-2.5 1.5 1.5 0 0 1 1.1-2.5H16a5 5 0 0 0 5-5c0-4.4-4-8-9-8zm-5.5 9a1.5 1.5 0 1 1 1.5-1.5A1.5 1.5 0 0 1 6.5 12zm3-4A1.5 1.5 0 1 1 11 6.5 1.5 1.5 0 0 1 9.5 8zm5 0A1.5 1.5 0 1 1 16 6.5 1.5 1.5 0 0 1 14.5 8zm3 4a1.5 1.5 0 1 1 1.5-1.5 1.5 1.5 0 0 1-1.5 1.5z',
  folder: 'M10 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-8z',
  rocket: 'M12 2.5s5 2 5 9.5l2.5 3.5-2.5 3.5h-2l-1-2h-4l-1 2H7l-2.5-3.5L7 12c0-7.5 5-9.5 5-9.5zM12 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm-2 13h4l-2 2z',
  lock: 'M18 8h-1V6A5 5 0 0 0 7 6v2H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V10a2 2 0 0 0-2-2zm-6 9a2 2 0 1 1 2-2 2 2 0 0 1-2 2zm3.1-9H8.9V6a3.1 3.1 0 0 1 6.2 0z',
  more: 'M12 8a2 2 0 1 0-2-2 2 2 0 0 0 2 2zm0 2a2 2 0 1 0 2 2 2 2 0 0 0-2-2zm0 6a2 2 0 1 0 2 2 2 2 0 0 0-2-2z',
  info: 'M11 7h2v2h-2zm0 4h2v6h-2zm1-9a10 10 0 1 0 10 10A10 10 0 0 0 12 2z',
  key: 'M12.6 10A6 6 0 1 0 12.6 14H17v4h4v-4h2v-4zM7 14a2 2 0 1 1 2-2 2 2 0 0 1-2 2z',
  game: 'M21.6 16.6 20.2 9A4 4 0 0 0 16.3 6H7.7a4 4 0 0 0-3.9 3l-1.4 7.6A2.6 2.6 0 0 0 5 19.6a2.6 2.6 0 0 0 1.9-.8L9.5 16h5l2.6 2.8a2.6 2.6 0 0 0 4.5-2.2zM11 11H9v2H8v-2H6v-1h2V8h1v2h2zm4-1a1 1 0 1 1 1-1 1 1 0 0 1-1 1zm2 3a1 1 0 1 1 1-1 1 1 0 0 1-1 1z',
  campaign: 'M18 11v2h4v-2zm-2 6.6 3.2 2.4 1.2-1.6-3.2-2.4zM20.4 5.6 19.2 4 16 6.4l1.2 1.6zM4 9a2 2 0 0 0-2 2v2a2 2 0 0 0 2 2h1v4h2v-4h1l5 3V6L8 9zm11.5 3A4.5 4.5 0 0 0 14 8.6v6.8a4.5 4.5 0 0 0 1.5-3.4z',
  event: 'M17 12h-5v5h5zM16 1v2H8V1H6v2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2h-1V1zm3 18H5V8h14z',
  voice: 'M9 13a4 4 0 1 0-4-4 4 4 0 0 0 4 4zm0 2c-2.7 0-8 1.3-8 4v2h16v-2c0-2.7-5.3-4-8-4zm7.8-9.6-1.7 1.7a3.2 3.2 0 0 1 0 3.8l1.7 1.7a5.3 5.3 0 0 0 0-7.2zM20.2 2l-1.6 1.6a8.6 8.6 0 0 1 0 11.6l1.6 1.6a10.7 10.7 0 0 0 0-14.8z',
  news: 'M20 3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zM10 17H5v-6h5zm9 0h-7v-2h7zm0-4h-7v-2h7zm0-4H5V7h14z',
  tag: 'M21.4 11.6l-9-9A2 2 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 .6 1.4l9 9a2 2 0 0 0 2.8 0l7-7a2 2 0 0 0 0-2.8zM5.5 7A1.5 1.5 0 1 1 7 5.5 1.5 1.5 0 0 1 5.5 7z',
  mail: 'M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4-8 5-8-5V6l8 5 8-5z',
  read: 'M21.99 8a2 2 0 0 0-.95-1.7L12 1 2.96 6.3A2 2 0 0 0 2 8v10a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2zM12 13 3.74 7.84 12 3l8.26 4.84z',
  logout: 'M17 7l-1.4 1.4 2.6 2.6H8v2h10.2l-2.6 2.6L17 17l5-5zM4 5h8V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8v-2H4z',
  install: 'M19 9h-4V3H9v6H5l7 7zM5 18v2h14v-2z',
};
const icon = (name, size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="${ICONS[name] || ICONS.mail}"/></svg>`;

const CAT_STYLE = {
  review: ['#FF8A3D', 'key'], demo: ['#00B894', 'game'], press: ['#2E9BFF', 'campaign'], event: ['#B45CFF', 'event'],
  request: ['#FF5C8A', 'voice'], newsletter: ['#8D99AE', 'news'], sale: ['#E0A800', 'tag'], other: ['#6C7A89', 'mail'],
};
const catLabel = (id) => S.state?.categories.find((c) => c.id === id)?.label || 'Other';
const catChip = (id) => {
  const [color, ic] = CAT_STYLE[id] || CAT_STYLE.other;
  return `<span class="cat" style="color:${color};background:${color}22">${icon(ic, 14)}${esc(catLabel(id))}</span>`;
};

const GRADS = [['#2E9BFF', '#7B61FF'], ['#FF8A3D', '#FF5C8A'], ['#00B894', '#00C2B8'], ['#B45CFF', '#2E9BFF'], ['#F2B705', '#FF8A3D']];
function hash(s) { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }
const avatar = (name, seed, lg = false) => {
  const [a, b] = GRADS[hash(seed) % GRADS.length];
  const letter = (String(name).trim()[0] || '?').toUpperCase();
  return `<div class="avatar ${lg ? 'lg' : ''}" style="background:linear-gradient(135deg,${a},${b})">${esc(letter)}</div>`;
};

function friendlyDate(iso) {
  const d = new Date(iso);
  const now = new Date();
  const sameDay = d.toDateString() === now.toDateString();
  if (sameDay) return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (now - d < 6 * 86400000) return d.toLocaleDateString('en-GB', { weekday: 'short' }) + ' ' + d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
const longDate = (iso) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const sender = (m) => m.fromName || m.fromEmail || 'Unknown';
const domainOf = (e) => (e || '').split('@')[1] || e || '';
const isImage = (f) => /\.(png|jpe?g|gif|webp|bmp|tiff?)$/i.test(f);

// Pick up starts the draft at once; the press kit downloads alongside it and reports back here.
const pickupWaiting = new Map(); // mail key → run after its kit is in (e.g. refresh a Mail folder)
function pickupStarted(res, after) {
  toast(`${providerName(S.state.settings.aiProvider)} is writing your draft${res.kitPending ? ', and the press kit is downloading alongside it' : ''}.`);
  if (after) pickupWaiting.set(res.mail?.key, after);
}
function pickupDone(ev) {
  if (ev.error) toast(ev.error, true);
  if (ev.files) toast(`Press kit: ${ev.files} file${ev.files === 1 ? '' : 's'} downloaded.`);
  if (ev.manual) toast(`${ev.manual} press kit link${ev.manual === 1 ? '' : 's'} couldn't be fully downloaded (too big, or e.g. a private Google Drive folder). ${ev.manual === 1 ? "It's" : "They're"} listed on the email to open in a browser.`, !ev.skipped?.length);
  skippedToast(ev.skipped);
  if (ev.savedZipError) toast(ev.savedZipError, true);
  if (ev.moveError) toast(ev.moveError, true);
  else if (ev.movedTo) toast(`Moved to ${ev.movedTo} in your mailbox.`);
  pickupWaiting.get(ev.key)?.();
  pickupWaiting.delete(ev.key);
  if (ev.movedTo) safeRender();
}
// "2 files over 10 MB were skipped: Trailer.mp4, B-roll.zip"
function skippedToast(skipped) {
  if (!skipped?.length) return;
  const limit = Number(S.state.settings.maxDownloadMb) || 10;
  const names = skipped.slice(0, 3).map((f) => f.name).join(', ') + (skipped.length > 3 ? ` and ${skipped.length - 3} more` : '');
  toast(`${skipped.length} file${skipped.length === 1 ? '' : 's'} over ${limit} MB ${skipped.length === 1 ? 'was' : 'were'} skipped: ${names}. Change the limit in Settings → Downloads.`);
}
function toast(msg, error = false) {
  const el = document.createElement('div');
  el.className = 'toast' + (error ? ' error' : '');
  el.textContent = msg;
  $('#toasts').append(el);
  setTimeout(() => el.remove(), error ? 7000 : 4000);
}

async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(path, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });
  if (res.status === 401 && !path.startsWith('/api/auth')) {
    S.auth.loggedIn = false;
    render();
    throw new Error('Please log in again.');
  }
  const data = res.headers.get('content-type')?.includes('json') ? await res.json() : await res.text();
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

// ---------------------------------------------------------------- state
const S = {
  auth: { configured: true, loggedIn: false },
  state: null,
  mails: [],
  articles: [],
  mailCache: {},
  live: {}, // articleId -> { title, body } while streaming
  ui: { view: 'fresh', category: null, account: '', q: '', group: false, editing: false },
  installPrompt: null,
  notes: {}, // article id -> latest "switching writer" note
};

function applyTheme(mode) {
  document.documentElement.dataset.theme = mode || 'system';
  try { localStorage.setItem('bm-theme', mode || 'system'); } catch { /* ignore */ }
}

async function loadAll() {
  const [state, mails, articles] = await Promise.all([api('/api/state'), api('/api/mails'), api('/api/articles')]);
  S.state = state;
  S.mails = mails;
  S.articles = articles;
  applyTheme(state.settings.themeMode);
}

// ---------------------------------------------------------------- live events
let es = null;
let refreshTimer = null;
const pendingWhat = new Set();
function connectEvents() {
  es?.close();
  es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const ev = JSON.parse(e.data);
    if (ev.type === 'article-note') {
      S.notes[ev.id] = ev.note;
      const n = document.querySelector(`[data-live-note="${ev.id}"]`);
      if (n) { n.textContent = ev.note; n.classList.remove('hidden'); }
      return;
    }
    if (ev.type === 'ollama-pull') {
      S.ollamaPull = ev;
      const el = document.querySelector('[data-ollama-status]');
      if (el && !ev.done) { el.textContent = `${ev.model}: ${ev.status}`; return; }
      if (ev.done) {
        if (S.aiModels) delete S.aiModels.ollama;
        toast(ev.error ? ev.status : `${ev.model} is ready to write with.`, !!ev.error);
      }
      safeRender();
      return;
    }
    if (ev.type === 'pickup-done') { pickupDone(ev); return; }
    if (ev.type === 'article') {
      S.live[ev.id] = ev;
      const prose = document.querySelector(`[data-live-article="${ev.id}"]`);
      if (prose) {
        prose.innerHTML = renderMarkdown(ev.body || '_Thinking about the angle…_');
        const t = document.querySelector(`[data-live-title="${ev.id}"]`);
        if (t) t.textContent = ev.title;
      }
      return;
    }
    // Several changes often arrive together: remember them all, then refresh once.
    pendingWhat.add(ev.what);
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      const whats = [...pendingWhat];
      pendingWhat.clear();
      refresh(whats);
    }, 120);
  };
}
async function refresh(whats) {
  const list = Array.isArray(whats) ? whats : [whats];
  try {
    for (const what of list) await refreshOne(what);
    safeRender();
  } catch { /* ignore */ }
}
async function refreshOne(what) {
    if (what === 'status' || what === 'settings' || what === 'accounts') S.state = await api('/api/state');
    if (what === 'mails' || what === 'accounts') {
      S.mails = await api('/api/mails');
      const r = route();
      if (r.name === 'mail' || S.ui.selected) {
        const key = r.name === 'mail' ? r.arg : S.ui.selected;
        if (key) S.mailCache[key] = await api(`/api/mails/${enc(key)}`).catch(() => null);
      }
    }
    if (what === 'articles') {
      S.articles = await api('/api/articles');
      for (const a of S.articles) if (a.state !== 'writing') { delete S.live[a.id]; delete S.notes[a.id]; }
      const key = route().name === 'mail' ? route().arg : S.ui.selected;
      if (key) S.mailCache[key] = await api(`/api/mails/${enc(key)}`).catch(() => S.mailCache[key]);
    }
}

// Don't redraw underneath someone who is typing; catch up when they leave the field.
let pendingRender = false;
function safeRender() {
  const a = document.activeElement;
  const typing = a && a.closest?.('.main') && a.matches('input:not([type=checkbox]):not([type=range]), textarea') && a.id !== 'q';
  if (typing || (S.ui.editing && route().name === 'article')) { pendingRender = true; return; }
  pendingRender = false;
  render();
}
document.addEventListener('focusout', () => { if (pendingRender) setTimeout(safeRender, 0); });

// ---------------------------------------------------------------- routing
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, ...rest] = h.split('/');
  return { name: name || 'inbox', arg: rest.length ? decodeURIComponent(rest.join('/')) : null };
}
const go = (hash) => { location.hash = hash; };
window.addEventListener('hashchange', () => render());

// ---------------------------------------------------------------- rendering
function render() {
  const app = $('#app');
  if (!S.auth.configured) { app.innerHTML = authScreen(true); return; }
  if (!S.auth.loggedIn) { app.innerHTML = authScreen(false); return; }
  if (!S.state) { app.innerHTML = '<div class="boot"><div class="logo big"></div></div>'; return; }

  // Keep scroll positions and focus across re-renders.
  const scrolls = {};
  document.querySelectorAll('[data-scroll]').forEach((el) => { scrolls[el.dataset.scroll] = el.scrollTop; });
  const active = document.activeElement;
  const focusId = active?.id;
  const sel = focusId && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;

  const r = route();
  const anySmart = !S.state.accounts.length || S.state.accounts.some((a) => a.smart);
  // With every inbox set to plain email, the smart inbox has nothing to show: open Mail instead.
  if (!anySmart && (r.name === 'inbox' || r.name === 'mail')) { history.replaceState(null, '', '#/webmail'); r.name = 'webmail'; }
  const tab = r.name === 'mail' ? 'inbox' : r.name === 'article' ? 'articles' : r.name;
  const navs = [...(anySmart ? [['inbox', 'radar', 'Smart']] : []), ['webmail', 'mail', 'Mail'], ['articles', 'spark', 'Articles'], ['accounts', 'at', 'Accounts'], ['settings', 'tune', 'Settings']];
  const nav = (cls) => navs.map(([id, ic, label]) => `<button class="nav-item ${tab === id ? 'active' : ''}" data-go="#/${id}"><span class="ico">${icon(ic, 22)}</span>${label}</button>`).join('');

  let page;
  switch (r.name) {
    case 'mail': page = `<div class="page" data-scroll="mail">${mailDetail(r.arg, true)}</div>`; break;
    case 'webmail': page = wmPage(); break;
    case 'articles': page = articlesPage(); break;
    case 'article': page = articlePage(r.arg); break;
    case 'accounts': page = accountsPage(); break;
    case 'settings': page = settingsPage(); break;
    default: page = inboxPage();
  }
  app.innerHTML = `<div class="shell">
    <nav class="rail"><div class="logo" title="BreezeMail v${esc(S.state.version)}"></div>${nav()}</nav>
    <main class="main">${page}</main>
    <nav class="bottom-nav">${nav()}</nav>
  </div>`;

  watchFrames();
  document.querySelectorAll('[data-scroll]').forEach((el) => { if (scrolls[el.dataset.scroll] != null) el.scrollTop = scrolls[el.dataset.scroll]; });
  if (focusId) {
    const el = document.getElementById(focusId);
    if (el) { el.focus(); if (sel) try { el.setSelectionRange(...sel); } catch { /* ignore */ } }
  }
}

function emptyState(ic, title, msg, action = '') {
  return `<div class="empty"><div class="bubble">${icon(ic, 38)}</div><h2>${esc(title)}</h2><p>${esc(msg)}</p>${action}</div>`;
}

// ---------- auth
function authScreen(setup) {
  const upgrading = !setup && S.auth.hasEmail === false;
  const sub = setup ? 'Welcome! Create the login that protects your server.'
    : upgrading ? 'BreezeMail now logs in with an email address. Enter your password and the email you\'d like to use from now on.'
    : 'Welcome back.';
  return `<div class="auth"><form class="card stack" data-form="${setup ? 'setup' : 'login'}">
    <div class="row"><div class="logo"></div><div><div class="brand-title" style="font-size:26px">BreezeMail</div><div class="muted small">${sub}</div></div></div>
    <label class="field">Email address<input class="input" type="email" name="email" autocomplete="username" inputmode="email" autocapitalize="off" spellcheck="false" required autofocus></label>
    <label class="field">Password<input class="input" type="password" name="password" autocomplete="${setup ? 'new-password' : 'current-password'}" required minlength="${setup ? 8 : 1}"></label>
    ${setup ? `<label class="field">Confirm password<input class="input" type="password" name="confirm" autocomplete="new-password" required minlength="8"></label>
    <p class="muted small" style="margin:0">This is your BreezeMail login, not the password of an email account you'll scan. Use at least 8 characters.</p>` : ''}
    <button class="btn btn-primary" type="submit">${setup ? 'Create login' : 'Log in'}</button>
  </form></div>`;
}

// ---------- inbox
function filteredMails() {
  const { view, category, account, q } = S.ui;
  const ql = q.trim().toLowerCase();
  const base = S.mails.filter((m) => m.status === view && (!account || m.accountId === account) &&
    (!ql || `${m.subject} ${m.fromName} ${m.fromEmail} ${m.preview}`.toLowerCase().includes(ql)));
  const counts = {};
  for (const m of base) counts[m.category] = (counts[m.category] || 0) + 1;
  let list = base.filter((m) => !category || m.category === category);
  if (S.ui.group) list = [...list].sort((a, b) => sender(a).localeCompare(sender(b)) || new Date(b.date) - new Date(a.date));
  return { list, counts, total: base.length };
}

function inboxPage() {
  const st = S.state.status;
  const { list, counts, total } = filteredMails();
  const views = [['fresh', 'New'], ['interested', 'Interested'], ['pickedUp', 'Picked up'], ['dismissed', 'Dismissed']];
  const viewCount = (v) => S.mails.filter((m) => m.status === v).length;
  const accounts = S.state.accounts.filter((x) => x.smart);
  let lastSender = null;
  const cards = list.map((m) => {
    let label = '';
    if (S.ui.group && sender(m) !== lastSender) { lastSender = sender(m); label = `<div class="group-label">${esc(lastSender)}</div>`; }
    return label + mailCard(m);
  }).join('');

  const listPane = `<div class="list-pane" data-scroll="list">
    <div class="list-head">
      <div class="row" style="margin-bottom:14px">
        <div class="brand-title grow">BreezeMail</div>
        <button class="icon-btn ${S.ui.group ? 'on' : ''}" data-action="toggle-group" title="${S.ui.group ? 'Sort by date' : 'Group by sender'}">${icon('people')}</button>
        <button class="btn btn-primary" data-action="scan" ${st.scanning ? 'disabled' : ''}>${st.scanning ? '<span class="spinner"></span> Scanning' : icon('radar', 18) + ' Scan'}</button>
      </div>
      ${st.scanStatus ? `<div class="muted small" style="margin:-6px 0 10px">${esc(st.scanStatus)}</div>` : ''}
      ${st.errors?.length && !st.scanning ? `<div class="small" style="color:var(--danger);margin:-6px 0 10px">${st.errors.map(esc).join('<br>')}</div>` : ''}
      <div class="search">${icon('search', 18)}<input id="q" class="input" placeholder="Search sender, subject or content" value="${esc(S.ui.q)}" data-input="q"></div>
      <div style="margin-top:12px" class="segmented">${views.map(([v, l]) => `<button class="${S.ui.view === v ? 'active' : ''}" data-view="${v}">${l} <span class="muted">${viewCount(v) || ''}</span></button>`).join('')}</div>
      <div class="chips">
        ${accounts.length > 1 ? `<select class="chip" data-change="account"><option value="">All accounts</option>${accounts.map((a) => `<option value="${esc(a.id)}" ${S.ui.account === a.id ? 'selected' : ''}>${esc(a.displayName || a.email)}</option>`).join('')}</select>` : ''}
        <button class="chip ${!S.ui.category ? 'active' : ''}" data-cat="">All <span class="count">${total}</span></button>
        ${S.state.categories.filter((c) => counts[c.id]).map((c) => `<button class="chip ${S.ui.category === c.id ? 'active' : ''}" data-cat="${c.id}"><span class="dot" style="background:${CAT_STYLE[c.id][0]}"></span>${esc(c.label)} <span class="count">${counts[c.id]}</span></button>`).join('')}
      </div>
    </div>
    ${list.length ? `<div class="mail-list">${cards}</div>` : accounts.length
      ? emptyState('inbox', S.ui.view === 'fresh' ? 'All caught up' : 'Nothing here yet', S.ui.view === 'fresh' ? 'Tap Scan to look for new emails. BreezeMail also scans in the background.' : 'Emails you act on will show up here.')
      : emptyState('at', 'Welcome to BreezeMail', 'Add your email accounts and BreezeMail will sort your PR inbox by topic.', '<button class="btn btn-primary" data-go="#/accounts">Add an account</button>')}
  </div>`;

  const selected = S.ui.selected && S.mails.find((m) => m.key === S.ui.selected) ? S.ui.selected : null;
  return `<div class="split" style="--list-w:${listWidth()}px">${listPane}<div class="splitter" role="separator" aria-orientation="vertical" aria-label="Resize the email list (double-click to reset)" tabindex="0" data-splitter></div><div class="detail-pane" data-scroll="detail">${selected ? mailDetail(selected, false) : emptyState('mail', 'Pick an email', 'Select an email to read it, grab the press kit or write it up.')}</div></div>`;
}

function mailCard(m) {
  const busy = S.state.status.busy?.[m.key];
  return `<button class="card mail-card ${m.seenOnServer ? '' : 'unread'} ${S.ui.selected === m.key ? 'selected' : ''}" data-open="${esc(m.key)}">
    ${avatar(sender(m), domainOf(m.fromEmail))}
    <div class="grow">
      <div class="row"><span class="sender grow ellipsis">${esc(sender(m))}</span><span class="muted tiny">${friendlyDate(m.date)}</span></div>
      <div class="subject clamp2">${esc(m.subject)}</div>
      <div class="muted small clamp2" style="margin-top:3px">${esc(m.preview)}</div>
      <div class="meta">${catChip(m.category)}
        ${m.pressKitLinks.length ? `<span class="mini">${icon('zip', 14)} Press kit</span>` : ''}
        ${m.attachmentNames.length ? `<span class="mini">${icon('clip', 14)} ${m.attachmentNames.length}</span>` : ''}
        ${m.downloadedFiles.length ? `<span class="mini">${icon('done', 14)} ${m.downloadedFiles.length} saved</span>` : ''}
        ${busy ? `<span class="mini"><span class="spinner"></span> ${esc(busy)}</span>` : ''}
      </div>
    </div>
  </button>`;
}

function ensureMail(key) {
  if (S.mailCache[key]) return S.mailCache[key];
  api(`/api/mails/${enc(key)}`).then((m) => { S.mailCache[key] = m; render(); }).catch((e) => toast(e.message, true));
  return null;
}

// A soft red warning when an email says it's under embargo (but not for "No embargo").
function embargoBanner(subject, text, where = 'email') {
  const e = embargoNotice(subject, text);
  if (!e) return '';
  return `<div class="embargo-banner" role="alert">${icon('lock', 20)}<div><b>${where === 'article' ? 'The email this is from is under embargo' : 'Under embargo'}</b>
    <span>Check when it lifts before you publish anything.</span>
    <q>${esc(e.snippet)}</q></div></div>`;
}

function mailDetail(key, standalone) {
  const m = ensureMail(key);
  if (!m) return '<div class="detail"><div class="progress"><div></div></div></div>';
  const listItem = S.mails.find((x) => x.key === key) || m;
  const busy = S.state.status.busy?.[key];
  const art = S.articles.find((a) => a.mail_key === key);
  const account = S.state.accounts.find((a) => a.id === m.accountId);
  const images = (listItem.downloadedFiles || []).filter(isImage);
  const others = (listItem.downloadedFiles || []).filter((f) => !isImage(f));
  const fileUrl = (f, dl) => `/api/mails/${enc(key)}/files/${enc(f)}${dl ? '?download=1' : ''}`;

  return `<div class="detail">
    ${standalone ? `<button class="btn btn-text" data-go="#/inbox" style="margin-left:-10px">${icon('back', 18)} Inbox</button>` : ''}
    <div class="row">
      <select class="cat cat-select" title="Change topic" style="color:${(CAT_STYLE[listItem.category] || CAT_STYLE.other)[0]};background-color:${(CAT_STYLE[listItem.category] || CAT_STYLE.other)[0]}22" data-change="category" data-key="${esc(key)}">
          ${S.state.categories.map((c) => `<option value="${c.id}" ${c.id === listItem.category ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}
        </select>
      <span class="grow"></span>
      ${listItem.movedTo ? `<span class="mini">${icon('folder', 14)} Moved to ${esc(listItem.movedTo)}</span>` : listItem.seenOnServer ? `<span class="mini">${icon('read', 14)} Read in inbox</span>` : `<span class="mini">${icon('mail', 14)} Unread in inbox</span>`}
    </div>
    <h1>${esc(m.subject)}</h1>
    <div class="row">
      ${avatar(sender(m), domainOf(m.fromEmail), true)}
      <div class="grow"><div style="font-weight:700">${esc(sender(m))}</div><div class="muted small ellipsis">${esc(m.fromEmail)}</div></div>
      <div style="text-align:right"><div class="small">${longDate(m.date)}</div><div class="muted tiny">${esc(account?.displayName || account?.email || '')}</div></div>
    </div>

    <div class="actions">
      <button class="btn btn-primary" data-action="pickup" data-key="${esc(key)}" ${busy ? 'disabled' : ''}>${icon('spark', 18)} ${art ? 'Rewrite article' : 'Pick up &amp; write'}</button>
      <button class="btn btn-tonal" data-action="interested" data-key="${esc(key)}" ${busy ? 'disabled' : ''}>${icon('download', 18)} ${listItem.downloadFolder ? 'Download again' : "I'm interested"}</button>
      ${listItem.status === 'dismissed'
        ? `<button class="btn btn-ghost" data-action="status" data-status="fresh" data-key="${esc(key)}">${icon('unarchive', 18)} Restore</button>`
        : `<button class="btn btn-ghost" data-action="status" data-status="dismissed" data-key="${esc(key)}" ${busy ? 'disabled' : ''}>${icon('archive', 18)} Dismiss</button>`}
      ${S.state.settings.wpMode === 'key' ? `<button class="btn btn-ghost" data-action="mail-wp" data-key="${esc(key)}" title="Make a WordPress draft from this email. Select part of the email first to send just that part.">${icon('send', 18)} Send to WordPress</button>` : ''}
    </div>
    ${listItem.wpEditLink ? `<div class="small muted wp-mail-sent">${icon('done', 14)} Sent to WordPress as a draft${listItem.wpSentAt ? ` · ${esc(new Date(listItem.wpSentAt).toLocaleString())}` : ''} · <a href="${esc(listItem.wpEditLink)}" target="_blank" rel="noopener">Open draft</a></div>` : ''}
    ${busy ? `<div class="progress"><div></div></div><div class="muted small" style="margin-top:6px">${esc(busy)}</div>` : ''}

    ${art ? `<a class="article-teaser" href="#/article/${enc(art.id)}"><div>${icon('spark', 24)}<div class="grow">
        <div class="small" style="color:var(--brand);font-weight:700">${art.state === 'writing' ? 'Writing your article…' : art.state === 'failed' ? 'Article failed' : 'Your draft article'}</div>
        <div style="font-weight:750" class="clamp2">${esc(S.live[art.id]?.title || art.title)}</div></div>
        ${art.state === 'writing' ? '<span class="spinner"></span>' : '›'}</div></a>` : ''}

    ${listItem.downloadFolder ? `<div class="card pad" style="margin:14px 0">
      <div class="section-title">${icon('done')}<span class="grow">Saved on your server</span></div>
      <div class="row wrap" style="margin-bottom:10px"><a class="btn btn-tonal" href="/api/mails/${enc(key)}/zip" download>${icon('download', 18)} Download all (.zip)</a>
        ${S.state.settings.serverZipFolder && listItem.downloadedFiles.length ? `<button class="btn btn-ghost" data-action="save-zip" data-key="${esc(key)}" title="Save a zip to ${esc(S.state.settings.serverZipFolder)}">${icon('folder', 18)} Save .zip to folder</button>` : ''}</div>
      <div class="muted tiny" style="word-break:break-all">downloads/${esc(listItem.downloadFolder)}</div>
      ${!listItem.downloadedFiles.length ? '<p class="small">No downloadable files were found. Links that need a browser are listed below and in <b>_email.txt</b>.</p>' : ''}
      ${images.length ? `<div class="gallery">${images.map((f) => `<a href="${fileUrl(f)}" target="_blank" title="${esc(f)}"><img loading="lazy" src="${fileUrl(f)}" alt="${esc(f)}"></a>`).join('')}</div>` : ''}
      ${others.length ? `<div style="margin-top:10px">${others.map((f) => `<div class="file-row">${icon(/\.zip$/i.test(f) ? 'zip' : 'clip', 18)}<span class="grow ellipsis">${esc(f)}</span><a class="btn btn-text" href="${fileUrl(f, true)}">${icon('download', 18)}</a></div>`).join('')}</div>` : ''}
      ${listItem.manualLinks?.length ? `<div style="margin-top:12px"><div class="small" style="font-weight:700">Open these in a browser:</div>${listItem.manualLinks.map((l) => `<div class="file-row">${icon('link', 18)}<a class="grow ellipsis small" href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a></div>`).join('')}</div>` : ''}
    </div>` : ''}

    ${(m.pressKitLinks.length || m.attachmentNames.length) && !listItem.downloadFolder ? `<div class="card pad" style="margin:14px 0">
      <div class="section-title">${icon('zip')}Assets found in this email</div>
      ${m.attachmentNames.map((a) => `<div class="file-row">${icon('clip', 18)}<span class="grow ellipsis">${esc(a)}</span></div>`).join('')}
      ${m.pressKitLinks.map((l) => `<div class="file-row">${icon('link', 18)}<a class="grow ellipsis small" href="${esc(l)}" target="_blank" rel="noopener noreferrer">${esc(l)}</a></div>`).join('')}
    </div>` : ''}

    ${embargoBanner(m.subject, m.bodyText)}
    ${emailBody(m)}
  </div>`;
}

// "Send to WordPress" on an email sends just the selected part, if any. Grab the
// selection as the button is pressed, before the click can clear it.
let mailSelection = '';
function selectedEmailHtml() {
  const frame = $('.email-frame');
  const sels = [];
  try { if (frame?.contentWindow) sels.push([frame.contentWindow.getSelection(), frame.contentDocument]); } catch { /* not readable */ }
  sels.push([window.getSelection(), document]);
  for (const [sel, doc] of sels) {
    if (!sel || sel.isCollapsed || !sel.rangeCount || !sel.toString().trim()) continue;
    const range = sel.getRangeAt(0);
    if (doc === document && !range.commonAncestorContainer.parentElement?.closest('.body-text') && !range.commonAncestorContainer.closest?.('.body-text')) continue;
    const box = doc.createElement('div');
    box.append(range.cloneContents());
    // Plain-text view: keep its line breaks as paragraphs.
    return doc === document ? box.textContent : box.innerHTML;
  }
  return '';
}
document.addEventListener('pointerdown', (e) => {
  if (e.target.closest?.('[data-action="mail-wp"]')) mailSelection = selectedEmailHtml();
}, true);

// The email as its sender designed it (sandboxed: no scripts), or its plain text.
function emailBody(m) {
  const plain = !m.hasHtml || S.ui.plainText;
  const toggle = m.hasHtml ? `<div class="segmented body-toggle">${[['', 'Formatted'], ['1', 'Plain text']].map(([v, l]) => `<button class="${(v === '1') === !!S.ui.plainText ? 'active' : ''}" data-action="body-view" data-plain="${v}">${l}</button>`).join('')}</div>` : '';
  if (plain) return `${toggle}<div class="card pad"><div class="body-text">${esc(m.bodyText)}</div></div>`;
  return `${toggle}<div class="email-frame-wrap"><iframe class="email-frame" title="Email" src="/api/mails/${enc(m.key)}/view"${frameStyle(`/api/mails/${enc(m.key)}/view`)} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer" loading="lazy"></iframe></div>`;
}
// Size each email frame to its content, and keep it sized as images load. The
// frame's own load event waits for every image, which can take a while for press
// emails with big header art, so start as soon as the email's text is there.
const frameHeights = new Map(); // src → last measured height, so a redraw doesn't jump back to 400px
const frameStyle = (src) => (frameHeights.has(src) ? ` style="height:${frameHeights.get(src)}px"` : '');
function fitFrame(f) {
  let doc;
  try { doc = f.contentDocument; } catch { return true; }
  if (!doc?.body || doc.readyState === 'loading' || doc.location.href === 'about:blank') return false;
  if (f._fit === doc) return true;
  f._fit = doc;
  const src = f.getAttribute('src');
  let settled = doc.readyState === 'complete';
  // Measure the content, not the page (a page is never shorter than its frame).
  const fit = () => {
    const b = doc.body;
    if (!b || !f.isConnected) return;
    // Where the content actually ends (in "quirks mode", used by emails without a
    // doctype, the body always fills the frame, so its own height is no help).
    const range = doc.createRange();
    range.selectNodeContents(b);
    const cs = doc.defaultView.getComputedStyle(b);
    const bottom = range.getBoundingClientRect().bottom + doc.defaultView.scrollY;
    let h = Math.max(80, Math.ceil(bottom + parseFloat(cs.paddingBottom || 0) + parseFloat(cs.marginBottom || 0)));
    // Until its images are in, don't shrink below the height this email had last time.
    if (!settled) h = Math.max(h, frameHeights.get(src) || 0);
    f.style.height = `${h}px`;
    frameHeights.set(src, h);
  };
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(doc.documentElement);
  ro.observe(doc.body);
  for (const img of doc.images) { ro.observe(img); if (!img.complete) img.addEventListener('load', fit, { once: true }); }
  doc.defaultView.addEventListener('load', () => { settled = true; fit(); }, { once: true });
  return true;
}
// Check new frames every few frames until their document is ready.
function watchFrames() {
  for (const f of document.querySelectorAll('iframe.email-frame')) {
    if (f._watching) continue;
    f._watching = true;
    const started = Date.now();
    const tick = () => { if (f.isConnected && !fitFrame(f) && Date.now() - started < 15000) setTimeout(tick, 40); };
    tick();
  }
}
document.addEventListener('load', (e) => { if (e.target.classList?.contains('email-frame')) { e.target._fit = null; fitFrame(e.target); } }, true);

// ---------- articles
// Opens the connected WordPress site's admin on its list of draft posts.
function wpDraftsButton() {
  const { wpUrl, wpMode } = S.state.settings;
  if (!wpUrl || !wpMode) return '';
  const site = wpUrl.replace(/\/+$/, '');
  return `<a class="btn btn-ghost" href="${esc(site)}/wp-admin/edit.php?post_status=draft&amp;post_type=post" target="_blank" rel="noopener" title="Open the draft posts on ${esc(site.replace(/^https?:\/\//, ''))}">${icon('open', 18)} WordPress drafts</a>`;
}

function articlesPage() {
  const list = S.articles;
  return `<div class="page" data-scroll="articles"><div class="page-inner">
    <div class="row wrap articles-head"><div class="page-title grow">Articles</div>${wpDraftsButton()}</div>
    ${!list.length ? emptyState('spark', 'No articles yet', 'Open an email and tap "Pick up & write". BreezeMail marks it read and the AI drafts a post in your voice.')
      : `<div class="stack">${list.map((a) => {
        const live = S.live[a.id];
        const preview = a.state === 'failed' ? a.error : markdownToPlain(live?.body || a.body).replace(/\s+/g, ' ');
        return `<a class="card pad" href="#/article/${enc(a.id)}" style="color:inherit;display:flex;gap:14px;align-items:center">
          <div class="grow">${a.category ? catChip(a.category) : ''}
            <div style="font-weight:780;font-size:17px;margin-top:8px">${esc(live?.title || a.title)}</div>
            <div class="small clamp2" style="margin-top:4px;color:${a.state === 'failed' ? 'var(--danger)' : 'var(--muted)'}">${esc(preview || '')}</div>
            <div class="tiny muted" style="margin-top:6px">${esc(a.from_name || a.from_email || '')} · ${friendlyDate(a.created_at)}</div></div>
          ${a.state === 'writing' ? '<span class="spinner"></span>' : '›'}</a>`;
      }).join('')}</div>`}
  </div></div>`;
}

// The press kit of the email an article was written from: download it, grab it if it wasn't fetched yet, or save it to the server folder.
function pressKitButtons(a) {
  const id = esc(a.id);
  if (!a.kit_folder) return `<button class="btn btn-tonal kit-btn" data-action="kit-get" data-id="${id}" title="Find and download this email's press kit and images">${icon('download', 18)} Get press kit</button>`;
  if (!a.kit_files) return `<button class="btn btn-tonal kit-btn" data-go="#/mail/${enc(a.mail_key)}" title="No press kit or images were found in this email. Open it to add a press kit link by hand.">${icon('download', 18)} No press kit found</button>`;
  return `<a class="btn btn-tonal kit-btn" href="/api/mails/${enc(a.mail_key)}/zip" download title="Download every file and image from this email's press kit as a .zip">${icon('zip', 18)} Press kit <span class="muted">(${a.kit_files} file${a.kit_files === 1 ? '' : 's'})</span></a>
    ${S.state.settings.serverZipFolder ? `<button class="icon-btn" title="Save the press kit .zip to ${esc(S.state.settings.serverZipFolder)}" data-action="save-zip" data-key="${esc(a.mail_key)}">${icon('folder')}</button>` : ''}`;
}

const articleReloads = new Set();
function articlePage(id) {
  const a = S.articles.find((x) => x.id === id);
  if (!a) {
    // The article may be brand new and not loaded yet: fetch the list once before giving up.
    if (!articleReloads.has(id)) {
      articleReloads.add(id);
      api('/api/articles').then((list) => { S.articles = list; safeRender(); }).catch(() => {});
      return `<div class="page">${emptyState('spark', 'Loading article…', 'Just a moment.')}</div>`;
    }
    return `<div class="page">${emptyState('spark', 'Article not found', 'It may have been deleted.')}</div>`;
  }
  articleReloads.delete(id);
  const src = S.mailCache[a.mail_key];
  if (src === undefined) {
    S.mailCache[a.mail_key] = null;
    api(`/api/mails/${enc(a.mail_key)}`).then((m) => { S.mailCache[a.mail_key] = m; safeRender(); }).catch(() => {});
  }
  const live = S.live[a.id];
  const title = live?.title || a.title;
  const body = live?.body ?? a.body;
  const writing = a.state === 'writing';
  return `<div class="page" data-scroll="article"><div class="page-inner" style="max-width:760px">
    <div class="row article-bar" style="margin-bottom:14px">
      <button class="btn btn-text" data-go="#/articles" style="margin-left:-10px">${icon('back', 18)} Articles</button><span class="grow"></span>
      ${!writing && !S.ui.editing ? `<button class="icon-btn" title="Edit" data-action="edit-article">${icon('edit')}</button>` : ''}
      <button class="icon-btn" title="Copy as Markdown" data-action="copy-md" data-id="${esc(a.id)}">${icon('copy')}</button>
      <button class="icon-btn" title="Copy as plain text" data-action="copy-txt" data-id="${esc(a.id)}">${icon('news')}</button>
      ${a.state === 'ready' ? `<button class="icon-btn" title="Copy for WordPress (keeps formatting)" data-action="copy-wp" data-id="${esc(a.id)}">${icon('send')}</button>` : ''}
      ${!writing ? `<button class="icon-btn" title="Regenerate" data-action="regen" data-id="${esc(a.id)}">${icon('refresh')}</button>` : ''}
      ${pressKitButtons(a)}
      ${a.state === 'ready' && S.state.settings.wpMode && !S.ui.editing ? `<button class="btn btn-primary wp-btn" data-action="wp-send" data-id="${esc(a.id)}">${icon('send', 18)} ${!a.wp_id ? 'Send to WordPress' : S.state.settings.wpMode === 'key' ? 'Send again' : 'Update on WordPress'}</button>` : ''}
      <button class="icon-btn" title="View source email" data-go="#/mail/${enc(a.mail_key)}">${icon('mail')}</button>
      <button class="icon-btn" title="Delete" data-action="delete-article" data-id="${esc(a.id)}">${icon('trash')}</button>
    </div>
    ${a.wp_id ? `<div class="card pad row wrap wp-sent" style="margin-bottom:16px">${icon('done', 18)}<span class="grow small">Sent to WordPress as <b>${esc({ draft: 'a draft', pending: 'pending review', publish: 'a published post', future: 'a scheduled post', private: 'a private post' }[a.wp_status] || a.wp_status || 'a draft')}</b>${a.wp_sent_at ? ` · ${esc(new Date(a.wp_sent_at).toLocaleString())}` : ''}</span>
      <a class="btn btn-tonal" href="${esc(a.wp_edit_link)}" target="_blank" rel="noopener">${icon('edit', 18)} Edit in WordPress</a>${a.wp_status === 'publish' && a.wp_link ? `<a class="btn btn-ghost" href="${esc(a.wp_link)}" target="_blank" rel="noopener">${icon('open', 18)} View</a>` : ''}</div>` : ''}
    ${src ? embargoBanner(src.subject, src.bodyText, 'article') : ''}
    ${writing ? `<div class="progress" style="margin-bottom:10px"><div></div></div><div class="small muted ${S.notes[a.id] ? '' : 'hidden'}" data-live-note="${esc(a.id)}" style="margin-bottom:14px">${esc(S.notes[a.id] || '')}</div>` : ''}
    ${a.state === 'failed' ? `<div class="card pad" style="border-color:var(--danger);margin-bottom:16px"><div class="row"><span class="grow" style="color:var(--danger)">${esc(a.error || 'Something went wrong')}</span><button class="btn btn-tonal" data-action="regen" data-id="${esc(a.id)}">Retry</button></div></div>` : ''}
    ${S.ui.editing ? `<form class="stack" data-form="article" data-id="${esc(a.id)}">
        <label class="field">Headline<input class="input" name="title" value="${esc(title)}"></label>
        <label class="field">Body (Markdown)<textarea class="input" name="body" rows="24">${esc(body)}</textarea></label>
        <div class="row"><button class="btn btn-primary" type="submit">Save</button><button class="btn btn-ghost" type="button" data-action="cancel-edit">Cancel</button></div>
      </form>`
      : `<h1 class="article-head" data-live-title="${esc(a.id)}">${esc(title)}</h1>
         <div class="small" style="color:var(--brand);font-weight:700;margin:10px 0 22px">${S.state.settings.authorName ? `By ${esc(S.state.settings.authorName)} · draft` : 'Draft'}</div>
         <div class="prose" data-live-article="${esc(a.id)}">${renderMarkdown(body || (writing ? '_Thinking about the angle…_' : ''))}</div>`}
  </div></div>`;
}

// ---------- accounts
function accountsPage() {
  const accs = S.state.accounts;
  return `<div class="page"><div class="page-inner">
    <div class="row" style="margin-bottom:18px"><div class="page-title grow" style="margin:0">Email accounts</div>
      <button class="btn btn-tonal" data-action="add-gmail">${icon('mail', 18)} Add Gmail</button>
      <button class="btn btn-primary" data-action="add-account">${icon('plus', 18)} Add account</button></div>
    ${!accs.length ? emptyState('at', 'Add your first inbox', 'BreezeMail connects to any email account over IMAP, Gmail included. Read, send and organise your email in Mail, and switch on smart features for the inboxes that get press releases.')
      : `<div class="stack">${accs.map((a) => {
        const n = S.mails.filter((m) => m.accountId === a.id).length;
        const meta = a.smart ? `${n} emails in Smart` : 'Mail only';
        return `<div class="card pad row account-card">${avatar(a.displayName || a.email, a.email)}
          <div class="grow"><div style="font-weight:750">${esc(a.displayName || a.email)}</div>
          <div class="muted small ellipsis">${esc(a.email)} · ${esc(a.imapHost)}:${a.imapPort} · ${meta}</div></div>
          <button class="icon-btn" title="Edit" data-action="edit-account" data-id="${esc(a.id)}">${icon('edit')}</button>
          <button class="icon-btn" title="Remove" data-action="remove-account" data-id="${esc(a.id)}">${icon('trash')}</button>
          <label class="account-smart small"><span class="switch"><input type="checkbox" data-account-smart="${esc(a.id)}" ${a.smart ? 'checked' : ''}><span></span></span>
            <span class="grow"><b>Smart features</b> <span class="muted">${a.smart ? 'Scanned and sorted by topic, with Pick up &amp; write and I\'m interested.' : 'Off: plain email in Mail. Never scanned, written up or sent to your website.'}</span></span></label>
          ${a.smart ? `<div class="account-pickup small"><span class="muted">After pick up:</span>
            <button class="chip" data-action="pickup-folder" data-id="${esc(a.id)}">${icon('folder', 16)} ${a.pickupFolder ? `Move to <b>${esc(a.pickupFolder)}</b>` : `Leave in ${esc(a.mailbox || 'INBOX')}`}</button></div>` : ''}</div>`;
      }).join('')}</div>`}
  </div></div>`;
}

function accountModal(a, { gmail = false } = {}) {
  const gmailSteps = gmail ? `<div class="small card pad stack" style="background:var(--primary-soft);border:0;box-shadow:none;gap:6px">
      <div><b>Gmail needs an app password</b>, a separate password just for BreezeMail. Your normal Google password won't work here.</div>
      <div>1. Make sure <b>2-Step Verification</b> is on for your Google account.</div>
      <div>2. Open <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">Google app passwords</a>, type <b>BreezeMail</b> as the name and press <b>Create</b>.</div>
      <div>3. Paste the 16-letter password below. You can remove it from that page any time.</div></div>` : '';
  modal(`<form data-form="account" class="modal-form"><div class="modal-body stack">
    <h2 style="font-size:21px">${a ? 'Edit account' : gmail ? 'Add a Gmail account' : 'Add email account'}</h2>
    <input type="hidden" name="id" value="${esc(a?.id || '')}">
    ${gmailSteps}
    <label class="field">${gmail ? 'Gmail address' : 'Email address'}<input class="input" name="email" type="email" required value="${esc(a?.email || '')}" ${gmail ? 'placeholder="you@gmail.com"' : 'data-preset'}></label>
    <label class="field">${a ? 'New password (leave blank to keep)' : gmail ? 'App password' : 'Password / app password'}<input class="input" name="password" type="password" ${a ? '' : 'required'} autocomplete="off" ${gmail ? 'placeholder="abcd efgh ijkl mnop"' : ''}></label>
    <div id="preset-help" class="small card pad hidden" style="background:var(--primary-soft);border:0;box-shadow:none"></div>
    <label class="field">Nickname (optional)<input class="input" name="displayName" value="${esc(a?.displayName || '')}"></label>
    ${a ? '' : `<label class="row small" style="gap:10px;align-items:flex-start"><span class="switch" style="margin-top:2px"><input type="checkbox" name="smart" ${gmail ? '' : 'checked'}><span></span></span><span><b>Smart features</b><br><span class="muted">Scan and sort this inbox, with Pick up &amp; write. Leave off for personal email: you can still read and send it in Mail.</span></span></label>`}
    ${gmail ? `<input type="hidden" name="imapHost" value="imap.gmail.com"><input type="hidden" name="imapPort" value="993"><input type="hidden" name="secure" value="on">` : ''}
    <details ${a ? 'open' : ''} ${gmail ? 'hidden' : ''}><summary class="small" style="cursor:pointer;font-weight:700">Server settings <span class="muted" id="server-summary">${a ? esc(`${a.imapHost}:${a.imapPort}`) : 'auto-detect'}</span></summary>
      <div class="stack" style="margin-top:12px">
        <label class="field">IMAP server<input class="input" name="imapHost" value="${esc(a?.imapHost || '')}"></label>
        <div class="row"><label class="field grow">Port<input class="input" name="imapPort" type="number" value="${a?.imapPort || 993}"></label>
          <label class="row small" style="margin-top:20px"><span class="switch"><input type="checkbox" name="secure" ${a?.secure ?? true ? 'checked' : ''}><span></span></span>SSL/TLS</label></div>
        <label class="field">Username<input class="input" name="username" value="${esc(a?.username || '')}" placeholder="Usually your email address"></label>
        <label class="field">Folder to scan (smart features)<input class="input" name="mailbox" value="${esc(a?.mailbox || 'INBOX')}"></label>
        <div class="row"><label class="field grow">Outgoing (SMTP) server<input class="input" name="smtpHost" value="${esc(a?.smtpHost || '')}" placeholder="${esc(a?.smtpDefault?.host || 'Worked out automatically')}"></label>
          <label class="field" style="width:110px">Port<input class="input" name="smtpPort" type="number" value="${esc(a?.smtpPort || '')}" placeholder="${esc(a?.smtpDefault?.port || 465)}"></label></div>
        <div class="muted tiny">Used to send email from Mail, with the same username and password. Leave blank to use ${a?.smtpDefault?.host ? esc(a.smtpDefault.host) : 'the usual server for your provider'}.</div>
      </div></details>
    </div>
    <div class="modal-foot account-foot"><div id="account-error" class="small" role="alert"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" class="btn btn-primary">Test &amp; save</button></div></div>
  </form>`);
}

// ---------- settings
const toggle = (name, checked) => `<span class="switch"><input type="checkbox" data-setting="${name}" ${checked ? 'checked' : ''}><span></span></span>`;
function settingsPage() {
  const s = S.state.settings;
  return `<div class="page" data-scroll="settings"><div class="page-inner stack">
    <div class="page-title" style="margin:0">Settings</div>

    <div class="card pad"><div class="section-title">${icon('palette')}Appearance</div>
      <div class="segmented">${[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([v, l]) => `<button class="${s.themeMode === v ? 'active' : ''}" data-theme-mode="${v}">${l}</button>`).join('')}</div>
      ${S.installPrompt ? `<div style="margin-top:14px"><button class="btn btn-tonal" data-action="install">${icon('install', 18)} Install BreezeMail as an app</button></div>` : '<p class="muted small" style="margin:14px 0 0">Tip: use your browser\'s “Install app” / “Add to Home screen” to get BreezeMail in its own window on Windows and Android.</p>'}
    </div>

    <div class="card pad stack"><div class="section-title" style="margin:0">${icon('radar')}Scanning</div>
      <label class="field">Look back <b id="days-label">${s.daysToScan} days</b><input type="range" min="1" max="90" value="${s.daysToScan}" data-setting="daysToScan" data-range-label="days-label"></label>
      <div class="row"><div class="grow"><div style="font-weight:650">Only unread emails</div><div class="muted small">Skip anything already read in your inbox</div></div>${toggle('unreadOnly', s.unreadOnly)}</div>
      <div class="row"><div class="grow" style="font-weight:650">Max emails per account per scan</div>
        <select class="input" style="width:auto" data-setting="maxPerAccount">${[50, 100, 150, 300, 500].map((n) => `<option ${n === s.maxPerAccount ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
      <div class="row"><div class="grow" style="font-weight:650">Scan automatically</div>
        <select class="input" style="width:auto" data-setting="scanIntervalMinutes">${[[0, 'Off'], [5, 'Every 5 min'], [15, 'Every 15 min'], [30, 'Every 30 min'], [60, 'Hourly']].map(([v, l]) => `<option value="${v}" ${v === s.scanIntervalMinutes ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <p class="muted small" style="margin:0">BreezeMail only marks emails as read in your real inbox, and moves picked-up emails if you choose a folder for that account. Nothing is deleted or sent.</p>
    </div>

    <div class="card pad stack"><div class="section-title" style="margin:0">${icon('folder')}Downloads</div>
      <div class="row"><div class="grow"><div style="font-weight:650">Largest file to download</div><div class="muted small">Press kit files and attachments bigger than this are skipped (videos, mostly). They're listed in the press kit's _email.txt.</div></div>
        <select class="input" style="width:auto" data-setting="maxDownloadMb">${[[5, '5 MB'], [10, '10 MB'], [25, '25 MB'], [50, '50 MB'], [100, '100 MB'], [500, '500 MB'], [0, 'No limit']].map(([v, l]) => `<option value="${v}" ${v === Number(s.maxDownloadMb ?? 10) ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="row"><div class="grow"><div style="font-weight:650">Also download a .zip to this device</div><div class="muted small">After “I'm interested”, your browser saves the press kit as a zip. Files are always kept on the server too.</div></div>${toggle('autoZipToDevice', s.autoZipToDevice)}</div>
      <div><div style="font-weight:650">Save a .zip to a folder on the server</div><div class="muted small">After “I'm interested”, a zip of the press kit is also saved here, e.g. a NAS or drive mounted at /mnt. BreezeMail writes as ${s.runningAs?.root ? 'root' : `user ${esc(s.runningAs?.uid ?? 1000)}, group ${esc(s.runningAs?.gid ?? 1000)}`} (set with PUID/PGID).</div></div>
      <div class="row"><button class="input grow folder-field" data-action="pick-folder" title="Choose a folder">${icon('folder', 18)}<span class="ellipsis">${s.serverZipFolder ? esc(s.serverZipFolder) : '<span class="muted">Off. Choose a folder…</span>'}</span></button>
        ${s.serverZipFolder ? '<button class="btn btn-ghost" data-action="clear-folder">Turn off</button>' : '<button class="btn btn-tonal" data-action="pick-folder">Browse</button>'}</div>
    </div>

    <div class="card pad stack"><div class="section-title" style="margin:0">${icon('spark')}AI writer</div>
${aiWriterSettings(s)}
      <div class="row wrap"><label class="field grow">Your name<input class="input" value="${esc(s.authorName)}" data-setting="authorName" placeholder="e.g. Alex Smith"></label>
        <label class="field grow">Site<input class="input" value="${esc(s.siteName)}" data-setting="siteName" placeholder="e.g. Your Games Site"></label></div>
      <label class="field">Your site feed (to learn your writing style)<input class="input" value="${esc(s.styleFeedUrl)}" data-setting="styleFeedUrl" placeholder="https://www.yourwpsite.com/feed/" autocapitalize="off" spellcheck="false"></label>
      <div class="row wrap"><span class="grow small">${s.styleSamples.length ? `<b>${s.styleSamples.length}</b> of your posts loaded as style samples.` : 'No style samples yet.'}</span>
        <button class="btn btn-tonal" data-action="fetch-style">${icon('download', 18)} Fetch my posts</button>
        ${s.styleSamples.length ? '<button class="btn btn-text" data-action="view-style">View</button>' : ''}</div>
      <label class="field">Extra style notes (optional)<textarea class="input" data-setting="styleNotes" placeholder="e.g. I always open with a one-line hook and sign off with “Stay nerdy!”">${esc(s.styleNotes)}</textarea></label>
    </div>

    ${wordpressSettings(s)}

    <div class="card pad stack"><div class="section-title" style="margin:0">${icon('rocket')}Updates</div>
      <div class="row"><div class="grow"><div style="font-weight:650">BreezeMail v${esc(S.state.version)}</div><div class="muted small">Releases from github.com/${esc(s.updateRepo)} · ${s.updateMode === 'docker' ? 'one-click updates on' : s.updateMode === 'git' ? 'updates from git' : 'update by redeploying (add the Docker socket volume for one-click updates)'}</div></div>
        <button class="btn btn-tonal" data-action="check-update">Check now</button></div>
      <div class="row"><div class="grow" style="font-weight:650">Check for updates when I open BreezeMail</div>${toggle('autoCheckUpdates', s.autoCheckUpdates)}</div>
      <label class="field">GitHub repo (owner/name)<input class="input" value="${esc(s.updateRepo)}" data-setting="updateRepo"></label>
      <form class="row" data-form="secret" data-secret="githubToken"><input class="input grow" type="password" name="value" autocomplete="off" placeholder="${s.hasGithubToken ? 'GitHub token saved. Enter a new one to replace it' : 'GitHub token (only needed for a private repo)'}"><button class="btn btn-tonal">Save</button></form>
      <p class="muted small" style="margin:0">Use a fine-grained token with read-only “Contents” access to just this repository.</p>
    </div>

    <div class="card pad stack"><div class="section-title" style="margin:0">${icon('lock')}Security</div>
      <div><div style="font-weight:650">Login email</div><div class="muted small">${esc(s.loginEmail || 'Not set')}</div></div>
      <form class="row wrap" data-form="login-email"><input class="input grow" type="email" name="email" placeholder="New login email" autocomplete="username" autocapitalize="off" required>
        <input class="input grow" type="password" name="current" placeholder="Current password" autocomplete="current-password" required><button class="btn btn-tonal">Change</button></form>
      <div style="font-weight:650">Password</div>
      <form class="row wrap" data-form="password"><input class="input grow" type="password" name="current" placeholder="Current password" autocomplete="current-password" required>
        <input class="input grow" type="password" name="next" placeholder="New password (8+ characters)" autocomplete="new-password" minlength="8" required><button class="btn btn-tonal">Change</button></form>
      <div><button class="btn btn-ghost" data-action="logout">${icon('logout', 18)} Log out</button></div>
    </div>
  </div></div>`;
}

const providerName = (p) => S.state.settings.aiProviders?.[p]?.name || p;
const providerReady = (s, p) => {
  const info = s.aiProviders?.[p];
  if (!info) return false;
  if (info.noKey) return true;
  if (info.optionalKey) return !!s.aiBaseUrls?.[p];
  return !!s.aiKeys?.[p];
};

function aiWriterSettings(s) {
  const P = s.aiProviders || {};
  const ids = Object.keys(P);
  const opt = (id, sel, extra = '') => `<option value="${id}" ${sel ? 'selected' : ''}>${esc(P[id].name)} · ${esc(P[id].tag)}${extra}</option>`;
  const notReady = (id) => (providerReady(s, id) ? '' : ' (set up below)');
  const open = S.ui.aiOpen ?? s.aiProvider;
  return `<p class="muted small" style="margin:0">When you pick up an email, the AI drafts a post in your voice. If your main writer is busy or out of free quota, BreezeMail tries its other models, then your backup writer. Keys are stored encrypted on your server.</p>
    <div class="row wrap">
      <label class="field grow">Main writer<select class="input" data-ai-pick="aiProvider">${ids.map((id) => opt(id, id === s.aiProvider, notReady(id))).join('')}</select></label>
      <label class="field grow">Backup writer<select class="input" data-ai-pick="aiBackup"><option value="">None</option>${ids.filter((id) => id !== s.aiProvider).map((id) => opt(id, id === s.aiBackup, notReady(id))).join('')}</select></label>
    </div>
    ${s.aiBackup && !providerReady(s, s.aiBackup) ? `<p class="small" style="margin:0;color:var(--danger)">Your backup writer isn't set up yet, so it won't be used. Open ${esc(providerName(s.aiBackup))} below.</p>` : ''}
    <div class="ai-list">${ids.map((id) => aiProviderCard(s, id, id === open)).join('')}</div>`;
}

function aiProviderCard(s, id, isOpen) {
  const p = s.aiProviders[id];
  const ready = providerReady(s, id);
  const role = id === s.aiProvider ? 'Main' : id === s.aiBackup ? 'Backup' : '';
  const keyForm = p.noKey ? '' : `<form class="row" data-form="ai-key" data-provider="${id}"><input class="input grow" type="password" name="value" autocomplete="off" placeholder="${s.aiKeys?.[id] ? 'API key saved. Enter a new one to replace it' : `${esc(p.name)} API key${p.optionalKey ? ' (if it needs one)' : ''}`}"><button class="btn btn-tonal">Save</button>${s.aiKeys?.[id] ? `<button class="btn btn-ghost" type="button" data-action="ai-key-remove" data-provider="${id}">Remove</button>` : ''}</form>`;
  const urlField = p.editableUrl ? `<label class="field">Server URL<input class="input" data-ai-url="${id}" value="${esc(s.aiBaseUrls?.[id] || '')}" placeholder="${esc(p.baseUrl || 'http://192.168.1.10:1234/v1')}" autocomplete="off" autocapitalize="off" spellcheck="false"></label>` : '';
  const pull = id === 'ollama' ? ollamaPull() : '';
  return `<details class="ai-item" data-ai-item="${id}" ${isOpen ? 'open' : ''}>
    <summary><span class="grow"><b>${esc(p.name)}</b> <span class="chip-mini">${esc(p.tag)}</span>${role ? ` <span class="chip-mini brand">${role}</span>` : ''}</span>
      <span class="small ${ready && !p.noKey ? 'ok' : 'muted'}">${p.noKey ? 'No key needed' : ready ? (p.optionalKey ? 'Set up' : 'Key saved') : 'Not set up'}</span></summary>
    <div class="stack" style="padding:4px 2px 12px">
      <p class="muted small" style="margin:0">${esc(p.about)}${p.keyUrl ? ` Get a key at <a href="${esc(p.keyUrl)}" target="_blank" rel="noopener">${esc(p.keyUrl.replace(/^https:\/\//, ''))}</a>.` : ''}</p>
      ${urlField}${keyForm}
      ${ready && id !== 'anthropic' ? modelPicker(s, id) : ''}
      ${id === 'anthropic' ? `<label class="field">Writing speed<select class="input" data-ai-pick="aiSpeed">
        ${[['quick', 'Quick (recommended)'], ['careful', 'Careful: thinks for longer before writing, slower'], ['fast', 'Fast mode: like Quick, but writes up to 2.5× faster at twice the price']].map(([v, l]) => `<option value="${v}" ${(s.aiSpeed || 'quick') === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select></label>` : ''}
      ${pull}
    </div></details>`;
}

function modelPicker(s, id) {
  S.aiModels ??= {};
  if (!S.aiModels[id]) {
    S.aiModels[id] = 'loading';
    api(`/api/ai/models?provider=${enc(id)}`)
      .then((r) => { S.aiModels[id] = { models: r.models }; })
      .catch((e) => { S.aiModels[id] = { models: [], error: e.message }; })
      .finally(() => { if (route().name === 'settings') safeRender(); });
  }
  const st = S.aiModels[id];
  if (st === 'loading') return '<div class="muted small"><span class="spinner"></span> Loading models…</div>';
  const models = st.models || [];
  const chosen = s.aiModels?.[id] || (id === 'gemini' ? s.geminiModel : '') || '';
  const auto = models[0] ? `Automatic (currently ${esc(models[0].name)})` : 'Automatic';
  const err = st.error ? `<p class="small" style="margin:0;color:var(--danger)">${esc(st.error)} <button class="btn btn-text" data-action="ai-models-reload" data-provider="${id}">Try again</button></p>` : '';
  const none = !st.error && !models.length ? `<p class="muted small" style="margin:0">${id === 'ollama' ? 'No models on your Ollama server yet. Download one below.' : 'No models found.'}</p>` : '';
  return `${err}${none}${models.length || chosen ? `<label class="field">Model<select class="input" data-ai-model="${id}"><option value="">${auto}</option>
    ${models.map((m) => `<option value="${esc(m.id)}" ${m.id === chosen ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
    ${chosen && !models.some((m) => m.id === chosen) ? `<option value="${esc(chosen)}" selected>${esc(chosen)}</option>` : ''}</select></label>` : ''}`;
}

function ollamaPull() {
  const pl = S.ollamaPull;
  const busy = pl && !pl.done;
  return `<form class="row wrap" data-form="ollama-pull"><input class="input grow" name="model" value="${esc(pl?.model || 'llama3.2:3b')}" placeholder="Model name, e.g. llama3.2:3b" autocomplete="off" autocapitalize="off" spellcheck="false" ${busy ? 'disabled' : ''}>
      <button class="btn btn-tonal" ${busy ? 'disabled' : ''}>${busy ? '<span class="spinner"></span>' : icon('download', 18)} Download model</button></form>
    ${pl ? `<div class="small ${pl.error ? '' : 'muted'}" data-ollama-status style="${pl.error ? 'color:var(--danger)' : ''}">${esc(pl.model)}: ${esc(pl.status)}</div>` : ''}
    <p class="muted small" style="margin:0">Suggestions: <b>llama3.2:3b</b> (2 GB, fine on most servers), <b>gemma3:4b</b> (3 GB) or <b>qwen3:8b</b> (5 GB, writes better, needs 8 GB+ RAM). Browse more at ollama.com/library.</p>`;
}

// ---------------------------------------------------------------- WordPress
let wpCatsLoad = null;
function loadWpCategories(force) {
  if (S.wpCats && S.wpCats !== 'loading' && !force) return Promise.resolve();
  if (S.wpCats === 'loading' && wpCatsLoad) return wpCatsLoad;
  S.wpCats = 'loading';
  return (wpCatsLoad = api('/api/wordpress/categories')
    .then((r) => { S.wpCats = r.categories; })
    .catch((e) => { S.wpCats = { error: e.message }; })
    .finally(() => safeRender()));
}
function wpCategoryOptions(selected) {
  const cats = Array.isArray(S.wpCats) ? S.wpCats : [];
  const byParent = (pid, depth) => cats.filter((c) => (c.parent || 0) === pid).flatMap((c) => [
    `<option value="${c.id}" ${Number(selected) === c.id ? 'selected' : ''}>${'— '.repeat(depth)}${esc(c.name)}</option>`, ...byParent(c.id, depth + 1)]);
  const known = new Set(cats.map((c) => c.id));
  const orphans = cats.filter((c) => c.parent && !known.has(c.parent)).map((c) => `<option value="${c.id}" ${Number(selected) === c.id ? 'selected' : ''}>${esc(c.name)}</option>`);
  return `<option value="0">Site default</option>${byParent(0, 0).join('')}${orphans.join('')}`;
}
const WP_STATUSES = [['draft', 'Draft (you publish it yourself)'], ['pending', 'Pending review'], ['publish', 'Published straight away']];

function wordpressSettings(s) {
  const connected = !!s.wpMode;
  if (!connected) {
    const pend = S.wpPending;
    const head = `<div class="card pad stack"><div class="section-title" style="margin:0">${icon('send')}WordPress</div>`;
    if (!pend) {
      return `${head}
      <p class="muted small" style="margin:0">Connect your site and finished articles get a <b>Send to WordPress</b> button, which creates the post (as a draft by default) with a press kit image as its featured image.</p>
      <form class="row wrap" data-form="wp-discover"><input class="input grow" name="url" value="${esc(s.wpUrl || '')}" placeholder="https://www.yourwpsite.com" autocomplete="off" autocapitalize="off" spellcheck="false" required aria-label="Site address"><button class="btn btn-primary">Connect</button></form>
      <p class="muted small" style="margin:0">You'll be asked to log in to WordPress the way you normally do (Google sign-in is fine) and approve BreezeMail. No password to make up.</p>
      <div class="row wrap" style="gap:0"><button class="btn btn-text" data-action="wp-manual" style="margin-left:-10px">I already have an application password</button>
        <button class="btn btn-text" data-action="wp-key-manual">I have a Mail app key</button></div>
    </div>`;
    }
    if (pend.mode === 'key') return `${head}${wpKeySteps(pend, s)}</div>`;
    if (pend.disabled && pend.draftKeys) {
      // App connections are off, but the site's email drafts plugin offers Mail app keys instead.
      return `${head}${wpKeySteps(pend, s)}
      <details class="small"><summary class="muted">Prefer the full connection (featured images, categories, publishing)?</summary>
        <div class="stack" style="gap:10px;margin-top:10px"><div class="muted">That needs WordPress's app connections (“Application Passwords”), which are switched off on ${esc(pend.name || 'your site')}:</div>
        ${pend.fixes.map((f) => `<div><div style="font-weight:650">${esc(f.title)}</div><div class="muted">${esc(f.steps)}</div></div>`).join('')}
        <div><button class="btn btn-ghost" data-action="wp-recheck">${icon('refresh', 18)} Check again</button></div></div>
      </details>
    </div>`;
    }
    if (pend.disabled) {
      return `${head}
      <div class="small">Connecting to <b>${esc(pend.name || pend.site.replace(/^https?:\/\//, ''))}</b> <button class="btn btn-text" data-action="wp-cancel">Change</button></div>
      <div class="wp-blocked stack" style="gap:10px">
        <div><b>${esc(pend.name || 'Your site')} has app connections switched off.</b> <span class="muted">WordPress calls them “Application Passwords”. BreezeMail needs them to post for you, so one setting needs changing on your site:</span></div>
        ${pend.fixes.map((f) => `<div><div style="font-weight:650">${esc(f.title)}</div><div class="small muted">${esc(f.steps)}</div></div>`).join('')}
        <div class="row wrap"><button class="btn btn-primary" data-action="wp-recheck">${icon('refresh', 18)} Check again</button>
          <a class="btn btn-ghost" href="${esc(pend.authUrl)}" target="_blank" rel="noopener">Try opening WordPress anyway</a></div>
      </div>
      <p class="muted small" style="margin:0">Meanwhile, <b>Copy for WordPress</b> on any article copies it with its formatting, ready to paste into a new post.</p>
    </div>`;
    }
    return `${head}
      <div class="small">Connecting to <b>${esc(pend.name || pend.site.replace(/^https?:\/\//, ''))}</b> <button class="btn btn-text" data-action="wp-cancel">Change</button></div>
      ${pend.authUrl ? `<div class="wp-step"><span class="wp-num">1</span><div class="grow stack" style="gap:8px">
        <div><b>Approve BreezeMail on your site.</b> Log in as usual (e.g. with Google), then press <b>Yes, I approve of this connection</b>.</div>
        <div><a class="btn btn-primary" href="${esc(pend.authUrl)}" target="_blank" rel="noopener">${icon('open', 18)} Open WordPress</a></div></div></div>` : ''}
      <div class="wp-step"><span class="wp-num">${pend.authUrl ? 2 : 1}</span><div class="grow stack" style="gap:8px">
        <div>${pend.returnsAutomatically ? "You'll be brought back here automatically. If you aren't, paste the password WordPress shows you:" : pend.authUrl ? '<b>Paste the password WordPress shows you</b> after approving (it looks like <code>abcd EFGH 1234 ijkl MNOP 6789</code>).' : '<b>Enter your application password.</b>'}</div>
        <form class="stack" data-form="wordpress" style="gap:8px">
          <input type="hidden" name="url" value="${esc(pend.site)}">
          <label class="field">Email you sign in with (or WordPress username)<input class="input" name="user" value="${esc(s.wpUser || pend.user || '')}" placeholder="you@gmail.com" autocomplete="off" autocapitalize="off" spellcheck="false" required></label>
          <label class="field">Password from WordPress<input class="input" name="password" type="password" autocomplete="off" placeholder="xxxx xxxx xxxx xxxx xxxx xxxx" required></label>
          <div><button class="btn btn-primary">Finish connecting</button></div>
        </form></div></div>
      ${pend.draftKeys ? `<p class="muted small" style="margin:0">Your site also offers Mail app keys (drafts only). <button class="btn btn-text" data-action="wp-use-key">Use a Mail app key instead</button></p>` : ''}
    </div>`;
  }
  if (s.wpMode === 'key') {
    return `<div class="card pad stack"><div class="section-title" style="margin:0">${icon('send')}WordPress</div>
    <div class="row"><div class="grow"><div style="font-weight:650">Connected to ${esc(s.wpUrl.replace(/^https?:\/\//, ''))}</div><div class="muted small">${s.wpUser ? `as ${esc(s.wpUser)}, ` : ''}with a Mail app key (app ID ${esc(s.wpAppId)})</div></div>
      <button class="btn btn-ghost" data-action="wp-test">Test</button><button class="btn btn-ghost" data-action="wp-disconnect">Disconnect</button></div>
    <p class="muted small" style="margin:0">Finished articles and emails get a <b>Send to WordPress</b> button that makes a <b>draft</b> in your name. Your site keeps the text, links and simple formatting; add images and categories in WordPress before you publish.</p>
  </div>`;
  }
  loadWpCategories();
  const catErr = S.wpCats?.error;
  return `<div class="card pad stack"><div class="section-title" style="margin:0">${icon('send')}WordPress</div>
    <div class="row"><div class="grow"><div style="font-weight:650">Connected to ${esc(s.wpUrl.replace(/^https?:\/\//, ''))}</div><div class="muted small">as ${esc(s.wpUser)}</div></div>
      <button class="btn btn-ghost" data-action="wp-test">Test</button><button class="btn btn-ghost" data-action="wp-disconnect">Disconnect</button></div>
    <div class="row wrap">
      <label class="field grow">Send articles as<select class="input" data-setting="wpStatus">${WP_STATUSES.map(([v, l]) => `<option value="${v}" ${s.wpStatus === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field grow">Category<select class="input" data-setting="wpCategory" ${S.wpCats === 'loading' ? 'disabled' : ''}>${wpCategoryOptions(s.wpCategory)}</select></label>
    </div>
    ${catErr ? `<p class="small" style="margin:0;color:var(--danger)">${esc(catErr)} <button class="btn btn-text" data-action="wp-cats-reload">Try again</button></p>` : ''}
    <div class="row"><div class="grow"><div style="font-weight:650">Use a press kit image as the featured image</div><div class="muted small">You can pick a different one, or none, each time you send.</div></div>${toggle('wpFeaturedImage', s.wpFeaturedImage)}</div>
  </div>`;
}

function wpKeySteps(pend, s) {
  const site = pend.site.replace(/\/+$/, '');
  return `<div class="small">Connecting to <b>${esc(pend.name || site.replace(/^https?:\/\//, ''))}</b> <button class="btn btn-text" data-action="wp-cancel">Change</button></div>
    <p class="muted small" style="margin:0">${pend.draftKeys ? 'Your site has the email drafts plugin, so' : 'If your site has the email drafts plugin,'} BreezeMail can make drafts in your name with a <b>Mail app key</b>. It can't sign in, open the admin or publish anything.</p>
    <div class="wp-step"><span class="wp-num">1</span><div class="grow stack" style="gap:8px">
      <div><b>Make a key on your site.</b> Sign in to WordPress as usual (Google is fine), open <b>Users → Profile</b> and find <b>Mail app key</b>. Type <code>${esc(s.wpAppId || 'breezemail')}</code> as the app ID, then press <b>Make a key</b>.</div>
      <div><a class="btn btn-primary" href="${esc(site)}/wp-admin/profile.php" target="_blank" rel="noopener">${icon('open', 18)} Open your profile</a></div></div></div>
    <div class="wp-step"><span class="wp-num">2</span><div class="grow stack" style="gap:8px">
      <div><b>Paste the key.</b> WordPress shows it only once. It starts with <code>cnk_</code>.</div>
      <form class="stack" data-form="wp-key" style="gap:8px">
        <input type="hidden" name="url" value="${esc(site)}">
        <label class="field">App ID (exactly as you typed it in WordPress)<input class="input" name="appId" value="${esc(s.wpAppId || 'breezemail')}" autocomplete="off" autocapitalize="off" spellcheck="false" required pattern="[A-Za-z0-9._\-]{3,64}"></label>
        <label class="field">Mail app key<input class="input" name="key" type="password" autocomplete="off" placeholder="cnk_…" required></label>
        <div><button class="btn btn-primary">Connect</button></div>
      </form></div></div>`;
}

async function openSendToWordPress(id) {
  const a = S.articles.find((x) => x.id === id);
  if (!a) return;
  const s = S.state.settings;
  if (s.wpMode === 'key') { S.wpSend = { id, key: true }; renderSendModal(); return; }
  const cats = loadWpCategories();
  S.wpSend = { id, loading: true, status: a.wp_id ? (a.wp_status === 'publish' ? 'publish' : a.wp_status || s.wpStatus) : s.wpStatus, category: s.wpCategory, image: '' };
  renderSendModal();
  try {
    const [r] = await Promise.all([api(`/api/articles/${enc(id)}/wordpress-images`), cats]);
    Object.assign(S.wpSend, { images: r.images, image: s.wpFeaturedImage ? r.suggested : '', loading: false });
  } catch (e) {
    Object.assign(S.wpSend, { images: [], loading: false });
  }
  renderSendModal();
}
function renderSendModal() {
  const w = S.wpSend;
  if (!w) return;
  const a = S.articles.find((x) => x.id === w.id);
  const imgUrl = (f) => `/api/mails/${enc(a.mail_key)}/files/${enc(f)}`;
  const resend = !!a.wp_id;
  if (w.key) {
    modal(`<form class="modal-form" data-form="wp-send"><div class="modal-body stack">
    <h2 style="font-size:21px">${resend ? 'Send to WordPress again' : 'Send to WordPress'}</h2>
    <div class="muted small">Makes a <b>draft</b> on ${esc(S.state.settings.wpUrl.replace(/^https?:\/\//, ''))} in your name, with the email's sender beside it. Your site keeps the text, links and simple formatting; add the featured image and category in WordPress.</div>
    ${resend ? '<div class="small">This makes <b>another</b> draft: Mail app keys can\'t change the one you sent before. Delete the old one in WordPress if you don\'t need it.</div>' : ''}
    </div>
    <div class="modal-foot account-foot"><div id="wp-error" class="small" role="alert"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" class="btn btn-primary">${icon('send', 18)} ${resend ? 'Send another draft' : 'Send as draft'}</button></div></div>
  </form>`);
    return;
  }
  modal(`<form class="modal-form" data-form="wp-send"><div class="modal-body stack">
    <h2 style="font-size:21px">${resend ? 'Update on WordPress' : 'Send to WordPress'}</h2>
    <div class="muted small">${resend ? `Replaces the post you sent before (${esc(a.wp_status || 'draft')}) with this version of the article.` : `Creates a new post on ${esc(S.state.settings.wpUrl.replace(/^https?:\/\//, ''))}.`}</div>
    <div class="row wrap">
      <label class="field grow">Status<select class="input" name="status">${WP_STATUSES.map(([v, l]) => `<option value="${v}" ${w.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label class="field grow">Category<select class="input" name="category">${wpCategoryOptions(w.category)}</select></label>
    </div>
    <div class="field">Featured image${resend ? ' <span class="muted small">(choose “None” to keep the current one)</span>' : ''}</div>
    ${S.wpCats?.error ? `<div class="small" style="color:var(--danger)">${esc(S.wpCats.error)}</div>` : ''}
    ${w.loading ? '<div class="muted small"><span class="spinner"></span> Loading press kit images…</div>' : `
    <div class="wp-images">
      <label class="wp-image none"><input type="radio" name="image" value="" ${!w.image ? 'checked' : ''}><span>None</span></label>
      ${w.images.map((f) => `<label class="wp-image" title="${esc(f)}"><input type="radio" name="image" value="${esc(f)}" ${w.image === f ? 'checked' : ''}><img src="${imgUrl(f)}" alt="" loading="lazy"></label>`).join('')}
    </div>
    ${!w.images.length ? '<div class="muted small">No images were downloaded for this email. Use “I\'m interested” on the email to grab its press kit.</div>' : ''}`}
    </div>
    <div class="modal-foot account-foot"><div id="wp-error" class="small" role="alert"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Cancel</button>
      <button type="submit" class="btn btn-primary">${icon('send', 18)} ${resend ? 'Update post' : 'Send'}</button></div></div>
  </form>`);
}

// ---------------------------------------------------------------- Mail (webmail)
// Every folder of every account, read live from the mail server. Accounts with
// smart features on also get Pick up & write and I'm interested here.
const WM_SIZES = [50, 100, 250, 500];
const stored = (k, fallback) => { try { return JSON.parse(localStorage.getItem(k)) ?? fallback; } catch { return fallback; } };
S.wm = { folders: {}, lists: {}, msgs: {}, checked: new Set(), q: '', unread: false, starred: false, page: 0,
  collapsed: new Set(stored('bm-wm-collapsed', [])), size: WM_SIZES.includes(stored('bm-wm-size', 50)) ? stored('bm-wm-size', 50) : 50 };
const saveCollapsed = () => localStorage.setItem('bm-wm-collapsed', JSON.stringify([...S.wm.collapsed]));
// Pinned emails sit above the rest of page one; every helper below looks at both.
const wmRows = (l) => [...(l?.pinned || []), ...(l?.messages || [])];
const dec = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
function wmRoute() {
  const parts = location.hash.replace(/^#\/?/, '').split('/');
  if (parts[0] !== 'webmail') return null;
  const accounts = S.state?.accounts || [];
  const acct = accounts.find((a) => a.id === dec(parts[1] || '')) ? dec(parts[1]) : accounts[0]?.id || '';
  return { acct, folder: parts[2] ? dec(parts[2]) : 'INBOX', uid: Number(parts[3]) || null };
}
const wmHash = (acct, folder, uid) => `#/webmail/${encodeURIComponent(acct)}/${encodeURIComponent(folder)}${uid ? `/${uid}` : ''}`;
const wmAccount = (id) => S.state.accounts.find((a) => a.id === id);
const listKeyOf = (r) => `${r.acct}\u0000${r.folder}\u0000${S.wm.q}\u0000${S.wm.unread ? 1 : 0}${S.wm.starred ? 1 : 0}\u0000${S.wm.size}\u0000${S.wm.page}`;
const msgKeyOf = (acct, folder, uid) => `${acct}\u0000${folder}\u0000${uid}`;
const qs = (o) => new URLSearchParams(o).toString();
const FOLDER_ICONS = { '\\Inbox': 'inbox', '\\Sent': 'send', '\\Drafts': 'edit', '\\Trash': 'trash', '\\Junk': 'info', '\\Archive': 'archive', '\\All': 'archive', '\\Flagged': 'star' };
const folderLabel = (f) => ({ '\\Inbox': 'Inbox', '\\Sent': 'Sent', '\\Drafts': 'Drafts', '\\Trash': 'Bin', '\\Junk': 'Spam', '\\Flagged': 'Starred' }[f.specialUse] || f.name);

function wmLoadFolders(acct, force) {
  const cur = S.wm.folders[acct];
  if (cur && !force && (cur === 'loading' || !cur.error)) return;
  if (!cur || cur.error) S.wm.folders[acct] = 'loading';
  api(`/api/webmail/${enc(acct)}/folders`)
    .then((r) => { S.wm.folders[acct] = r.folders; })
    .catch((e) => { if (!Array.isArray(S.wm.folders[acct])) S.wm.folders[acct] = { error: e.message }; })
    .finally(() => safeRender());
}
function wmLoadList(r, force) {
  const k = listKeyOf(r);
  const cur = S.wm.lists[k];
  if (cur && !force && (cur.loading || !cur.error)) return cur;
  S.wm.lists[k] = { ...(cur && !cur.error ? cur : { messages: [] }), loading: true, error: '' };
  api(`/api/webmail/${enc(r.acct)}/messages?${qs({ folder: r.folder, page: S.wm.page, size: S.wm.size, q: S.wm.q, unread: S.wm.unread ? 1 : 0, starred: S.wm.starred ? 1 : 0 })}`)
    .then((res) => { S.wm.lists[k] = { ...res, loading: false, at: Date.now() }; })
    .catch((e) => { S.wm.lists[k] = { messages: cur?.messages || [], loading: false, error: e.message }; })
    .finally(() => safeRender());
  return S.wm.lists[k];
}
function wmLoadMsg(acct, folder, uid) {
  const k = msgKeyOf(acct, folder, uid);
  if (S.wm.msgs[k]) return S.wm.msgs[k];
  S.wm.msgs[k] = { loading: true };
  api(`/api/webmail/${enc(acct)}/message?${qs({ folder, uid })}`)
    .then((m) => {
      S.wm.msgs[k] = m;
      // Opening it marks it read: show that in the list and folder counts straight away.
      let counted = false;
      for (const [lk, l] of Object.entries(S.wm.lists)) {
        if (!lk.startsWith(`${acct}\u0000${folder}\u0000`)) continue;
        for (const x of wmRows(l)) if (x.uid === uid && !x.seen) { x.seen = true; if (!counted) { bumpUnseen(acct, folder, -1); counted = true; } }
      }
    })
    .catch((e) => { S.wm.msgs[k] = { error: e.message }; })
    .finally(() => safeRender());
  return S.wm.msgs[k];
}
function bumpUnseen(acct, folder, by) {
  const f = Array.isArray(S.wm.folders[acct]) && S.wm.folders[acct].find((x) => x.path === folder);
  if (f && f.unseen != null) f.unseen = Math.max(0, f.unseen + by);
}
// Forget cached lists for a folder (after a change), so they reload.
// Emails in the order they're shown (pinned first), for shift-click ranges.
function wmOrder(r) {
  const l = S.wm.lists[listKeyOf(r)];
  const pinned = (l?.pinned || []).map((m) => m.uid);
  return [...pinned, ...(l?.messages || []).map((m) => m.uid).filter((u) => !pinned.includes(u))];
}
// mode: 'one' sets one email, 'toggle' flips it, 'range' sets everything from the anchor to it.
function wmSelect(r, uid, mode, on) {
  const order = wmOrder(r);
  const a = order.indexOf(S.wm.anchor);
  const b = order.indexOf(uid);
  if (mode === 'range' && a >= 0 && b >= 0) {
    for (const u of order.slice(Math.min(a, b), Math.max(a, b) + 1)) if (on) S.wm.checked.add(u); else S.wm.checked.delete(u);
    return; // the anchor stays put, so another shift-click resizes the range
  }
  if (mode === 'toggle' ? S.wm.checked.has(uid) : !on) S.wm.checked.delete(uid); else S.wm.checked.add(uid);
  S.wm.anchor = uid;
}
// Other cached views of this folder (other pages, filters) are now out of date.
function wmDirtyOthers(r) {
  const k = listKeyOf(r);
  for (const key of Object.keys(S.wm.lists)) if (key !== k && key.startsWith(`${r.acct}\u0000${r.folder}\u0000`)) delete S.wm.lists[key];
}
function wmDirty(acct, folder) {
  for (const k of Object.keys(S.wm.lists)) if (k.startsWith(`${acct}\u0000${folder ?? ''}`)) delete S.wm.lists[k];
}

function wmFolderTree(acct, r) {
  const fs = S.wm.folders[acct];
  if (fs === 'loading' || !fs) return '<div class="wm-folder muted small"><span class="spinner"></span> Loading folders…</div>';
  if (fs.error) return `<div class="small wm-folder-error">${esc(fs.error)} <button class="btn btn-text" data-wm="folders-retry" data-acct="${esc(acct)}">Try again</button></div>`;
  const special = fs.filter((f) => f.specialUse && !f.noselect);
  const rest = fs.filter((f) => !f.specialUse && !f.noselect);
  const item = (f, depth = 0) => `<button class="wm-folder ${r.acct === acct && r.folder === f.path ? 'active' : ''}" style="--depth:${depth}" data-wm="folder" data-acct="${esc(acct)}" data-folder="${esc(f.path)}" title="${esc(f.path)}">
      ${icon(FOLDER_ICONS[f.specialUse] || 'folder', 18)}<span class="grow ellipsis">${esc(folderLabel(f))}</span>${f.unseen ? `<span class="wm-count">${f.unseen}</span>` : ''}</button>`;
  // Gmail keeps its system folders under "[Gmail]/": those count as special, so labels sit at the top level.
  const minDepth = Math.min(...rest.map((f) => f.depth), 9);
  return special.map((f) => item(f)).join('') + (rest.length ? `<div class="wm-folder-sep"></div>${rest.map((f) => item(f, f.depth - minDepth)).join('')}` : '');
}

function wmPage() {
  const accounts = S.state.accounts;
  if (!accounts.length) return `<div class="page">${emptyState('mail', 'No email accounts yet', 'Add an account (Gmail included) to read, send and organise your email here.', '<button class="btn btn-primary" data-go="#/accounts">Add an account</button>')}</div>`;
  const r = wmRoute();
  if (location.hash.split('/').length < 3) { history.replaceState(null, '', wmHash(r.acct, r.folder)); }
  for (const a of accounts) if (a.id === r.acct || !S.wm.collapsed.has(a.id)) wmLoadFolders(a.id);
  const acct = wmAccount(r.acct);

  const folderPane = `<aside class="wm-folders" data-scroll="wmf">
    <button class="btn btn-primary wm-compose-btn" data-wm="compose">${icon('edit', 18)} Compose</button>
    ${accounts.map((a) => {
      const open = !S.wm.collapsed.has(a.id);
      const unseen = Array.isArray(S.wm.folders[a.id]) ? S.wm.folders[a.id].find((f) => f.specialUse === '\\Inbox' || f.path === 'INBOX')?.unseen : 0;
      return `<div class="wm-account ${open ? 'open' : ''} ${a.id === r.acct ? 'current' : ''}">
        <div class="wm-account-head">
          <button class="wm-account-main" data-wm="acct" data-acct="${esc(a.id)}" title="${esc(a.email)}">${avatar(a.displayName || a.email, a.email)}<span class="grow ellipsis"><b>${esc(a.displayName || a.email)}</b>${a.displayName ? `<span class="muted tiny ellipsis" style="display:block">${esc(a.email)}</span>` : ''}</span>${!open && unseen ? `<span class="wm-count">${unseen}</span>` : ''}${a.smart ? `<span class="wm-smart" title="Smart features on">${icon('spark', 14)}</span>` : ''}</button>
          <button class="wm-collapse" data-wm="acct-collapse" data-acct="${esc(a.id)}" aria-expanded="${open}" title="${open ? 'Collapse' : 'Expand'} ${esc(a.email)}">${icon('chevD', 20)}</button>
        </div>
        ${open ? `<div class="wm-folder-list">${wmFolderTree(a.id, r)}</div>` : ''}
      </div>`;
    }).join('')}
  </aside>`;

  const list = wmLoadList(r);
  const fs = Array.isArray(S.wm.folders[r.acct]) ? S.wm.folders[r.acct] : [];
  const folder = fs.find((f) => f.path === r.folder);
  const checked = [...S.wm.checked];
  const mobileFolder = `<select class="input wm-folder-select" data-wm-change="folder" aria-label="Folder">${accounts.map((a) => {
    const afs = Array.isArray(S.wm.folders[a.id]) ? S.wm.folders[a.id].filter((f) => !f.noselect) : [];
    const opts = afs.length ? afs : [{ path: a.id === r.acct ? r.folder : 'INBOX', name: 'Inbox', specialUse: '\\Inbox' }];
    return `<optgroup label="${esc(a.displayName || a.email)}">${opts.map((f) => `<option value="${esc(`${enc(a.id)}|${enc(f.path)}`)}" ${a.id === r.acct && f.path === r.folder ? 'selected' : ''}>${esc(f.specialUse ? folderLabel(f) : f.path.split(f.delimiter || '/').join(' / '))}${f.unseen ? ` (${f.unseen})` : ''}</option>`).join('')}</optgroup>`;
  }).join('')}</select>`;
  const pages = Math.max(1, Math.ceil((list.total || 0) / (list.pageSize || S.wm.size)));
  const pinnedUids = new Set((list.pinned || []).map((m) => m.uid));
  const row = (m) => {
    const who = r.folder && /sent|drafts/i.test(folder?.specialUse || '') ? (m.to?.[0] ? `To: ${m.to[0].name || m.to[0].address}` : 'To: (nobody)') : (m.from?.name || m.from?.address || 'Unknown');
    return `<div class="wm-row ${m.seen ? '' : 'unread'} ${r.uid === m.uid ? 'selected' : ''} ${S.wm.checked.has(m.uid) ? 'checked' : ''}" data-wm="open" data-uid="${m.uid}" role="button" tabindex="0">
      <input type="checkbox" class="wm-check" data-wm="check" data-uid="${m.uid}" ${S.wm.checked.has(m.uid) ? 'checked' : ''} aria-label="Select" title="Select (Shift-click to select a range)">
      <button class="wm-star ${m.flagged ? 'on' : ''}" data-wm="star" data-uid="${m.uid}" title="${m.flagged ? 'Unstar' : 'Star'}">${icon(m.flagged ? 'star' : 'starOutline', 18)}</button>
      <div class="grow" style="min-width:0">
        <div class="row" style="gap:8px"><span class="wm-from grow ellipsis">${esc(who)}</span>${m.pinned ? `<span class="wm-pin-mark" title="Pinned">${icon('pin', 14)}</span>` : ''}${m.attachments ? icon('clip', 14) : ''}${m.answered ? `<span title="Replied">${icon('reply', 14)}</span>` : ''}<span class="muted tiny">${friendlyDate(m.date)}</span></div>
        <div class="wm-subject ellipsis">${esc(m.subject)}</div>
      </div></div>`;
  };
  const rest = (list.messages || []).filter((m) => !pinnedUids.has(m.uid)).map(row).join('');
  const rows = pinnedUids.size
    ? `<div class="wm-group">${icon('pin', 14)} Pinned</div>${list.pinned.map(row).join('')}${rest ? `<div class="wm-group">Everything else</div>${rest}` : ''}`
    : rest;
  const shown = wmRows(list).length;

  const listPane = `<div class="list-pane wm-list" data-scroll="wml">
    <div class="list-head">
      <div class="row" style="margin-bottom:12px">
        <div class="grow" style="min-width:0"><div class="brand-title ellipsis" style="font-size:22px">${esc(folder ? folderLabel(folder) : r.folder === 'INBOX' ? 'Inbox' : r.folder)}</div>
          <div class="muted tiny ellipsis">${esc(acct?.email || '')}${list.total != null ? ` · ${list.total} email${list.total === 1 ? '' : 's'}` : ''}</div></div>
        <button class="icon-btn" data-wm="refresh" title="Refresh">${list.loading ? '<span class="spinner"></span>' : icon('refresh')}</button>
        <button class="btn btn-primary wm-compose-mobile" data-wm="compose" title="Compose">${icon('edit', 18)}</button>
      </div>
      ${mobileFolder}
      <form class="search" data-wm-form="search">${icon('search', 18)}<input id="wm-q" class="input" name="q" placeholder="${acct?.isGmail ? 'Search mail (Gmail search works)' : 'Search mail'}" value="${esc(S.wm.q)}" enterkeyhint="search"></form>
      <div class="row wm-toolbar">
        <input type="checkbox" class="wm-check" data-wm="check-all" ${checked.length && checked.length === shown ? 'checked' : ''} aria-label="Select all on this page">
        ${checked.length ? `<span class="small"><b>${checked.length}</b> selected</span>
          <button class="icon-btn" data-wm="bulk-read" title="Mark as read">${icon('read', 19)}</button>
          <button class="icon-btn" data-wm="bulk-unread" title="Mark as unread">${icon('mail', 19)}</button>
          <button class="icon-btn" data-wm="bulk-star" title="Star">${icon('starOutline', 19)}</button>
          <button class="icon-btn" data-wm="bulk-pin" title="Pin to the top">${icon('pinOutline', 19)}</button>
          <button class="icon-btn" data-wm="move" title="Move to…">${icon('folder', 19)}</button>
          <button class="icon-btn" data-wm="delete" title="Delete">${icon('trash', 19)}</button>`
        : `<button class="chip ${S.wm.unread ? 'active' : ''}" data-wm="unread">Unread</button><button class="chip ${S.wm.starred ? 'active' : ''}" data-wm="starred">${icon('star', 15)} Starred</button>${S.wm.q ? `<button class="chip active" data-wm="clear-search">“${esc(S.wm.q)}” ✕</button>` : ''}`}
        <span class="grow"></span>
        ${checked.length ? '' : `<select class="wm-size" data-wm-change="size" aria-label="Emails per page" title="Emails per page">${WM_SIZES.map((n) => `<option value="${n}" ${n === S.wm.size ? 'selected' : ''}>${n} per page</option>`).join('')}</select>`}
        ${pages > 1 ? `<span class="wm-pager"><span class="muted tiny">${S.wm.page + 1} / ${pages}</span><button class="icon-btn" data-wm="page" data-dir="-1" ${S.wm.page ? '' : 'disabled'} title="Newer">${icon('chevL', 18)}</button><button class="icon-btn" data-wm="page" data-dir="1" ${S.wm.page + 1 < pages ? '' : 'disabled'} title="Older">${icon('chevR', 18)}</button></span>` : ''}
      </div>
    </div>
    ${list.error ? `<div class="small wm-folder-error" style="margin:12px">${esc(list.error)} <button class="btn btn-text" data-wm="refresh">Try again</button></div>` : ''}
    ${rows ? `<div class="wm-rows">${rows}</div>` : list.loading ? '<div class="progress" style="margin:16px"><div></div></div>' : list.error ? '' : emptyState('inbox', S.wm.q ? 'No matches' : 'Nothing here', S.wm.q ? 'Try different words.' : S.wm.starred ? 'No starred emails in this folder.' : S.wm.unread ? 'No unread emails in this folder.' : 'This folder is empty.')}
  </div>`;

  // A double-clicked email opens in its own window over everything; the reading pane waits behind it.
  const popped = S.wm.popout && r.uid && S.wm.popout === `${r.acct}\u0000${r.folder}\u0000${r.uid}`;
  if (S.wm.popout && !popped) S.wm.popout = null;
  const reader = popped ? emptyState('open', 'Open in its own window', 'Close the window to read it here again.')
    : r.uid ? wmReader(r) : emptyState('mail', 'Pick an email', 'Select an email to read it.');
  const m = popped ? S.wm.msgs[msgKeyOf(r.acct, r.folder, r.uid)] : null;
  const win = popped ? `<div class="wm-window-backdrop ${S.wm.popAnim ? 'enter' : ''}" data-wm="popout-close" data-backdrop-wm>
    <section class="wm-window" role="dialog" aria-modal="true" aria-label="${esc(m?.subject || 'Email')}">
      <header class="wm-window-bar">
        <span class="wm-window-title ellipsis">${esc(m?.subject || 'Loading…')}</span>
        <button class="icon-btn" data-wm="popout-dock" title="Back to the reading pane">${icon('dock', 18)}</button>
        <button class="icon-btn wm-window-close" data-wm="popout-close" title="Close (Esc)">${icon('close', 20)}</button>
      </header>
      <div class="wm-window-body" data-scroll="wmp">${wmReader(r)}</div>
    </section></div>` : '';
  S.wm.popAnim = false;
  return `${win}<div class="wm ${r.uid ? 'has-msg' : ''}">${folderPane}<div class="split wm-split" style="--list-w:${listWidth()}px">${listPane}<div class="splitter" role="separator" aria-orientation="vertical" aria-label="Resize the email list (double-click to reset)" tabindex="0" data-splitter></div><div class="detail-pane" data-scroll="wmr">${reader}</div></div></div>`;
}

const addrText = (a) => (a ? (a.name ? `${a.name} <${a.address}>` : a.address) : '');
function wmReader(r) {
  const m = wmLoadMsg(r.acct, r.folder, r.uid);
  const back = `<button class="btn btn-text wm-back" data-go="${esc(wmHash(r.acct, r.folder))}" style="margin-left:-10px">${icon('back', 18)} ${esc(r.folder === 'INBOX' ? 'Inbox' : r.folder.split(/[/.]/).pop())}</button>`;
  if (m.loading) return `<div class="detail">${back}<div class="progress"><div></div></div></div>`;
  if (m.error) return `<div class="detail">${back}${emptyState('mail', "Couldn't open that email", m.error)}</div>`;
  const acct = wmAccount(r.acct);
  const busy = S.wm.busy;
  const att = (m.attachments || []).map((a) => {
    const url = `/api/webmail/${enc(r.acct)}/attachment?${qs({ folder: r.folder, uid: r.uid, i: a.index })}`;
    return `<a class="wm-attachment" href="${url}&download=1" title="Download ${esc(a.filename)}">${icon(isImage(a.filename) ? 'download' : 'clip', 18)}<span class="ellipsis">${esc(a.filename)}</span><span class="muted tiny">${fmtBytes(a.size)}</span></a>`;
  }).join('');
  const others = (list) => (list || []).map(addrText).join(', ');
  return `<div class="detail wm-reader">
    ${back}
    <div class="row wrap wm-actions">
      <button class="btn btn-tonal" data-wm="reply">${icon('reply', 18)} Reply</button>
      ${(m.to?.length || 0) + (m.cc?.length || 0) > 1 ? `<button class="btn btn-ghost" data-wm="reply-all">${icon('replyAll', 18)} Reply all</button>` : ''}
      <button class="btn btn-ghost" data-wm="forward">${icon('forward', 18)} Forward</button>
      <span class="wm-icons">
      <button class="icon-btn" data-wm="star" data-uid="${m.uid}" title="${m.flagged ? 'Unstar' : 'Star'}">${m.flagged ? `<span class="on">${icon('star')}</span>` : icon('starOutline')}</button>
      ${(() => { const p = wmRows(S.wm.lists[listKeyOf(r)]).find((x) => x.uid === m.uid)?.pinned; return `<button class="icon-btn" data-wm="pin" data-uid="${m.uid}" title="${p ? 'Unpin' : 'Pin to the top of the folder'}">${p ? `<span class="on-pin">${icon('pin')}</span>` : icon('pinOutline')}</button>`; })()}
      <button class="icon-btn" data-wm="mark-unread" title="Mark as unread">${icon('mail')}</button>
      <button class="icon-btn" data-wm="move" title="Move to…">${icon('folder')}</button>
      <button class="icon-btn" data-wm="delete" title="Delete">${icon('trash')}</button></span>
    </div>
    ${acct?.smart ? `<div class="row wrap wm-smart-actions">
      <button class="btn btn-primary" data-wm="pickup" ${busy ? 'disabled' : ''}>${busy === 'pickup' ? '<span class="spinner"></span>' : icon('spark', 18)} Pick up &amp; write</button>
      <button class="btn btn-tonal" data-wm="interested" ${busy ? 'disabled' : ''}>${busy === 'interested' ? '<span class="spinner"></span>' : icon('download', 18)} I'm interested</button>
      ${S.state.settings.wpMode === 'key' ? `<button class="btn btn-ghost" data-wm="to-wp" ${busy ? 'disabled' : ''}>${icon('send', 18)} Send to WordPress</button>` : ''}
    </div>` : ''}
    <h1>${esc(m.subject)}</h1>
    <div class="row">
      ${avatar(m.from?.name || m.from?.address || '?', domainOf(m.from?.address), true)}
      <div class="grow" style="min-width:0"><div style="font-weight:700" class="ellipsis">${esc(m.from?.name || m.from?.address || 'Unknown')}</div>
        <div class="muted small ellipsis">${esc(m.from?.address || '')}</div>
        <div class="muted tiny ellipsis" title="${esc(others(m.to))}">To: ${esc(others(m.to) || '(nobody)')}${m.cc?.length ? ` · Cc: ${esc(others(m.cc))}` : ''}</div></div>
      <div class="small" style="text-align:right;flex:none">${longDate(m.date)}</div>
    </div>
    ${att ? `<div class="wm-attachments">${att}</div>` : ''}
    ${embargoBanner(m.subject, m.text)}
    ${wmBody(r, m)}
  </div>`;
}
const fmtBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round((n || 0) / 1024))} KB`);
function wmBody(r, m) {
  const plain = !m.hasHtml || S.ui.plainText;
  const toggle = m.hasHtml ? `<div class="segmented body-toggle">${[['', 'Formatted'], ['1', 'Plain text']].map(([v, l]) => `<button class="${(v === '1') === !!S.ui.plainText ? 'active' : ''}" data-action="body-view" data-plain="${v}">${l}</button>`).join('')}</div>` : '';
  if (plain) return `${toggle}<div class="card pad"><div class="body-text">${esc(m.text || '')}</div></div>`;
  const src = `/api/webmail/${enc(r.acct)}/view?${qs({ folder: r.folder, uid: r.uid })}`;
  return `${toggle}<div class="email-frame-wrap"><iframe class="email-frame" title="Email" src="${esc(src)}"${frameStyle(src)} sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox" referrerpolicy="no-referrer"></iframe></div>`;
}

// ---------- compose
function wmCompose({ mode = 'new', acct, m = null, r = null } = {}) {
  const a = wmAccount(acct) || S.state.accounts[0];
  const me = a.email.toLowerCase();
  let to = ''; let cc = ''; let subject = '';
  if (m && (mode === 'reply' || mode === 'reply-all')) {
    to = addrText((m.replyTo?.length ? m.replyTo : [m.from])[0]);
    if (mode === 'reply-all') cc = [...(m.to || []), ...(m.cc || [])].filter((x) => x?.address && x.address.toLowerCase() !== me && x.address !== m.from?.address).map(addrText).join(', ');
    subject = /^re:/i.test(m.subject) ? m.subject : `Re: ${m.subject}`;
  } else if (m && mode === 'forward') {
    subject = /^fwd?:/i.test(m.subject) ? m.subject : `Fwd: ${m.subject}`;
  }
  S.wm.compose = { mode, acct: a.id, ref: m && r ? { folder: r.folder, uid: r.uid } : null, files: [], showCc: !!cc };
  const note = mode === 'forward' ? `The original email${m.attachments?.length ? ` and its ${m.attachments.length} attachment${m.attachments.length === 1 ? '' : 's'}` : ''} will be included below your message.`
    : mode !== 'new' ? 'The original email will be quoted below your reply.' : '';
  modal(`<form class="modal-form wm-compose" data-wm-form="compose"><div class="modal-body stack" style="gap:10px">
    <h2 style="font-size:21px">${{ new: 'New email', reply: 'Reply', 'reply-all': 'Reply all', forward: 'Forward' }[mode]}</h2>
    ${S.state.accounts.length > 1 && mode === 'new' ? `<label class="field">From<select class="input" name="acct">${S.state.accounts.map((x) => `<option value="${esc(x.id)}" ${x.id === a.id ? 'selected' : ''}>${esc(x.displayName ? `${x.displayName} <${x.email}>` : x.email)}</option>`).join('')}</select></label>` : `<div class="muted small">From ${esc(a.displayName ? `${a.displayName} <${a.email}>` : a.email)}</div><input type="hidden" name="acct" value="${esc(a.id)}">`}
    <label class="field">To<input class="input" name="to" value="${esc(to)}" autocomplete="email" multiple placeholder="name@example.com, …" ${mode === 'forward' || mode === 'new' ? 'autofocus' : ''}></label>
    <div id="wm-cc" class="stack ${cc ? '' : 'hidden'}" style="gap:10px">
      <label class="field">Cc<input class="input" name="cc" value="${esc(cc)}"></label>
      <label class="field">Bcc<input class="input" name="bcc"></label>
    </div>
    ${cc ? '' : '<div><button type="button" class="btn btn-text" data-wm="show-cc" style="margin-left:-10px">Add Cc / Bcc</button></div>'}
    <label class="field">Subject<input class="input" name="subject" value="${esc(subject)}"></label>
    <label class="field">Message<textarea class="input" name="body" rows="12" ${mode.startsWith('reply') ? 'autofocus' : ''}></textarea></label>
    ${note ? `<div class="muted small">${esc(note)}</div>` : ''}
    <div class="row wrap" style="gap:8px"><label class="btn btn-ghost">${icon('clip', 18)} Attach files<input type="file" multiple hidden data-wm-change="attach"></label><div id="wm-files" class="row wrap" style="gap:6px"></div></div>
    </div>
    <div class="modal-foot account-foot"><div id="wm-error" class="small" role="alert"></div>
      <div class="row" style="justify-content:flex-end"><button type="button" class="btn btn-ghost" data-action="close-modal">Discard</button>
      <button type="submit" class="btn btn-primary">${icon('send', 18)} Send</button></div></div>
  </form>`);
}
function renderComposeFiles() {
  const box = $('#wm-files');
  if (!box) return;
  box.innerHTML = S.wm.compose.files.map((f, i) => `<span class="chip">${icon('clip', 14)} ${esc(f.name)} <span class="muted">${fmtBytes(f.size)}</span><button type="button" class="wm-file-x" data-wm="unattach" data-i="${i}" title="Remove">✕</button></span>`).join('');
}
const readAsBase64 = (file) => new Promise((resolve, reject) => {
  const fr = new FileReader();
  fr.onload = () => resolve(String(fr.result).split(',')[1] || '');
  fr.onerror = () => reject(new Error(`Couldn't read ${file.name}`));
  fr.readAsDataURL(file);
});

function wmMoveModal(acct, folder, uids) {
  const fs = (Array.isArray(S.wm.folders[acct]) ? S.wm.folders[acct] : []).filter((f) => !f.noselect && f.path !== folder);
  S.wm.moving = { acct, folder, uids };
  modal(`<div class="modal-body stack"><h2 style="font-size:21px">Move ${uids.length === 1 ? 'email' : `${uids.length} emails`} to…</h2>
    <div class="wm-move-list">${fs.map((f) => `<button class="wm-folder" data-wm="move-to" data-folder="${esc(f.path)}">${icon(FOLDER_ICONS[f.specialUse] || 'folder', 18)}<span class="grow ellipsis">${esc(f.specialUse ? folderLabel(f) : f.path)}</span></button>`).join('') || '<div class="muted small">No other folders yet.</div>'}</div>
    <form class="row" data-wm-form="new-folder"><input class="input grow" name="path" placeholder="New folder, e.g. Press/2026" autocomplete="off"><button class="btn btn-tonal">Create &amp; move</button></form>
  </div><div class="modal-foot"><div class="row" style="justify-content:flex-end"><button class="btn btn-ghost" data-action="close-modal">Cancel</button></div></div>`);
}

// After a delete or move: drop the emails from the list, and open the next one if one was open.
function wmRemoved(r, uids) {
  S.wm.popout = null;
  const k = listKeyOf(r);
  const l = S.wm.lists[k];
  let next = null;
  if (l?.messages) {
    const idx = l.messages.findIndex((x) => x.uid === r.uid);
    for (const u of uids) { const x = l.messages.find((y) => y.uid === u); if (x && !x.seen) bumpUnseen(r.acct, r.folder, -1); }
    l.messages = l.messages.filter((x) => !uids.includes(x.uid));
    if (l.pinned) l.pinned = l.pinned.filter((x) => !uids.includes(x.uid));
    l.total = Math.max(0, (l.total || 0) - uids.length);
    if (r.uid && uids.includes(r.uid)) next = l.messages[Math.min(Math.max(idx, 0), l.messages.length - 1)]?.uid || null;
  }
  for (const key of Object.keys(S.wm.lists)) if (key !== k && key.startsWith(`${r.acct}\u0000${r.folder}\u0000`)) delete S.wm.lists[key];
  S.wm.checked.clear();
  wmLoadFolders(r.acct, true);
  if (r.uid && uids.includes(r.uid)) {
    const wide = !window.matchMedia('(max-width: 1100px)').matches;
    go(wmHash(r.acct, r.folder, wide ? next : null));
  } else render();
}

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-wm]');
  if (!t) return;
  const r = wmRoute() || {};
  const act = t.dataset.wm;
  const uid = Number(t.dataset.uid) || r.uid;
  const selected = () => (S.wm.checked.size ? [...S.wm.checked] : r.uid ? [r.uid] : []);
  if (act === 'check' || act === 'star') e.stopPropagation();
  try {
    switch (act) {
      case 'folder': S.wm.page = 0; S.wm.checked.clear(); go(wmHash(t.dataset.acct, t.dataset.folder)); break;
      case 'acct': {
        // Clicking an account opens its inbox (and its folders, if they were collapsed).
        const id = t.dataset.acct;
        if (S.wm.collapsed.delete(id)) saveCollapsed();
        S.wm.page = 0; S.wm.checked.clear();
        go(wmHash(id, 'INBOX'));
        break;
      }
      case 'acct-collapse': {
        const id = t.dataset.acct;
        if (!S.wm.collapsed.delete(id)) S.wm.collapsed.add(id);
        saveCollapsed();
        render();
        break;
      }
      case 'folders-retry': wmLoadFolders(t.dataset.acct, true); render(); break;
      case 'open': {
        if (e.target.closest('.wm-check,.wm-star')) break;
        // Shift-click selects everything from the last email you ticked; Ctrl/Cmd-click ticks one more.
        if (e.shiftKey || e.ctrlKey || e.metaKey) { wmSelect(r, uid, e.shiftKey ? 'range' : 'toggle', true); render(); break; }
        go(wmHash(r.acct, r.folder, uid));
        break;
      }
      case 'popout-close':
      case 'popout-dock': {
        // A click inside the window only closes it from the ✕ / dock buttons, not from the backdrop handler.
        if (t.matches('[data-backdrop-wm]') && e.target !== t) break;
        S.wm.popout = null;
        render();
        break;
      }
      case 'check': {
        wmSelect(r, uid, e.shiftKey ? 'range' : 'one', t.checked);
        render();
        break;
      }
      case 'check-all': {
        const l = S.wm.lists[listKeyOf(r)];
        if (t.checked) for (const m of wmRows(l)) S.wm.checked.add(m.uid); else S.wm.checked.clear();
        render();
        break;
      }
      case 'refresh': wmLoadList(r, true); wmLoadFolders(r.acct, true); render(); break;
      case 'unread': S.wm.unread = !S.wm.unread; S.wm.page = 0; render(); break;
      case 'starred': S.wm.starred = !S.wm.starred; S.wm.page = 0; render(); break;
      case 'clear-search': S.wm.q = ''; S.wm.page = 0; render(); break;
      case 'page': S.wm.page = Math.max(0, S.wm.page + Number(t.dataset.dir)); S.wm.checked.clear(); render(); $('[data-scroll="wml"]')?.scrollTo(0, 0); break;
      case 'star': {
        const l = S.wm.lists[listKeyOf(r)];
        const rows = wmRows(l).filter((x) => x.uid === uid);
        const msg = S.wm.msgs[msgKeyOf(r.acct, r.folder, uid)];
        const flagged = !(rows[0]?.flagged ?? msg?.flagged);
        for (const x of rows) x.flagged = flagged;
        if (msg && !msg.loading) msg.flagged = flagged;
        render();
        try {
          await api(`/api/webmail/${enc(r.acct)}/flags`, { method: 'POST', body: { folder: r.folder, uids: [uid], flagged } });
        } catch (err) {
          for (const x of rows) x.flagged = !flagged;
          if (msg && !msg.loading) msg.flagged = !flagged;
          render();
          throw err;
        }
        wmDirtyOthers(r);
        break;
      }
      case 'bulk-star': {
        const uids = selected();
        // Star them all, unless they're all starred already: then unstar.
        const l = S.wm.lists[listKeyOf(r)];
        const rows = wmRows(l).filter((x) => uids.includes(x.uid));
        const flagged = !rows.every((x) => x.flagged);
        await api(`/api/webmail/${enc(r.acct)}/flags`, { method: 'POST', body: { folder: r.folder, uids, flagged } });
        for (const x of rows) x.flagged = flagged;
        for (const u of uids) delete S.wm.msgs[msgKeyOf(r.acct, r.folder, u)];
        S.wm.checked.clear();
        wmDirtyOthers(r);
        toast(`${flagged ? 'Starred' : 'Unstarred'} ${uids.length === 1 ? 'it' : `${uids.length} emails`}.`);
        render();
        break;
      }
      case 'pin':
      case 'bulk-pin': {
        const uids = act === 'pin' ? [uid] : selected();
        const l = S.wm.lists[listKeyOf(r)];
        const pinned = !uids.every((u) => (l?.pinned || []).some((x) => x.uid === u));
        await api(`/api/webmail/${enc(r.acct)}/pin`, { method: 'POST', body: { folder: r.folder, uids, pinned } });
        S.wm.checked.clear();
        toast(pinned ? `Pinned ${uids.length === 1 ? 'to the top of the folder' : `${uids.length} emails to the top`}.` : `Unpinned ${uids.length === 1 ? '' : `${uids.length} emails`}.`.replace(' .', '.'));
        // Reload this folder's first page, keeping the page on screen until it arrives.
        if (S.wm.page !== 0 && pinned) S.wm.page = 0;
        wmDirtyOthers(r);
        wmLoadList({ ...r }, true);
        render();
        break;
      }
      case 'bulk-read':
      case 'bulk-unread':
      case 'mark-unread': {
        const uids = act === 'mark-unread' ? [r.uid] : selected();
        const seen = act === 'bulk-read';
        await api(`/api/webmail/${enc(r.acct)}/flags`, { method: 'POST', body: { folder: r.folder, uids, seen } });
        const l = S.wm.lists[listKeyOf(r)];
        const counted = new Set();
        for (const x of wmRows(l)) if (uids.includes(x.uid) && x.seen !== seen) { x.seen = seen; if (!counted.has(x.uid)) { counted.add(x.uid); bumpUnseen(r.acct, r.folder, seen ? -1 : 1); } }
        for (const u of uids) delete S.wm.msgs[msgKeyOf(r.acct, r.folder, u)];
        S.wm.checked.clear();
        if (act === 'mark-unread') { toast('Marked as unread.'); go(wmHash(r.acct, r.folder)); } else render();
        break;
      }
      case 'delete': {
        const uids = selected();
        if (!uids.length) break;
        // No Bin to move it to (or it's already in the Bin): this deletes for good, so ask first.
        const fs = Array.isArray(S.wm.folders[r.acct]) ? S.wm.folders[r.acct] : null;
        const bin = fs?.find((f) => f.specialUse === '\\Trash');
        if (fs && (!bin || bin.path === r.folder) && !confirm(`${uids.length === 1 ? 'This email' : `These ${uids.length} emails`} will be deleted for good${bin ? '' : " (this account has no Bin folder)"}. Delete?`)) break;
        const res = await api(`/api/webmail/${enc(r.acct)}/delete`, { method: 'POST', body: { folder: r.folder, uids } });
        toast(res.permanent ? `Deleted ${uids.length === 1 ? 'for good' : `${uids.length} emails for good`}.` : `Moved ${uids.length === 1 ? '' : `${uids.length} emails `}to the Bin.`);
        wmDirty(r.acct, res.trash);
        wmRemoved(r, uids);
        break;
      }
      case 'move': {
        const uids = selected();
        if (uids.length) wmMoveModal(r.acct, r.folder, uids);
        break;
      }
      case 'move-to': {
        const mv = S.wm.moving;
        const res = await api(`/api/webmail/${enc(mv.acct)}/move`, { method: 'POST', body: { folder: mv.folder, uids: mv.uids, dest: t.dataset.folder } });
        closeModal();
        toast(`Moved to ${res.dest}.`);
        wmDirty(mv.acct, res.dest);
        wmRemoved({ ...r, acct: mv.acct, folder: mv.folder }, mv.uids);
        break;
      }
      case 'compose': wmCompose({ mode: 'new', acct: r.acct }); break;
      case 'reply':
      case 'reply-all':
      case 'forward': wmCompose({ mode: act, acct: r.acct, m: S.wm.msgs[msgKeyOf(r.acct, r.folder, r.uid)], r }); break;
      case 'show-cc': $('#wm-cc')?.classList.remove('hidden'); t.remove(); break;
      case 'unattach': S.wm.compose.files.splice(Number(t.dataset.i), 1); renderComposeFiles(); break;
      case 'pickup':
      case 'interested':
      case 'to-wp': {
        S.wm.busy = act;
        render();
        try {
          if (act === 'to-wp') {
            const part = selectedEmailHtml();
            const { key } = await api(`/api/webmail/${enc(r.acct)}/import`, { method: 'POST', body: { folder: r.folder, uid: r.uid } });
            await api(`/api/mails/${enc(key)}/wordpress`, { method: 'POST', body: { content: part } });
            toast('Draft made on WordPress from this email.');
          } else if (act === 'pickup') {
            const res = await api(`/api/webmail/${enc(r.acct)}/pickup`, { method: 'POST', body: { folder: r.folder, uid: r.uid } });
            pickupStarted(res, () => wmDirty(r.acct, r.folder));
            S.articles = await api('/api/articles').catch(() => S.articles);
            go(`#/article/${enc(res.articleId)}`);
          } else {
            const res = await api(`/api/webmail/${enc(r.acct)}/interested`, { method: 'POST', body: { folder: r.folder, uid: r.uid } });
            const n = res.mail?.downloadedFiles?.length || 0;
            toast(`${n} file${n === 1 ? '' : 's'} saved${res.mail?.savedZip ? ` · zip saved to ${res.mail.savedZip}` : ''}. Find it under Smart → Interested.`);
            skippedToast(res.mail?.skipped);
            if (n && S.state.settings.autoZipToDevice) triggerDownload(`/api/mails/${enc(res.key)}/zip`);
          }
        } catch (err) { toast(err.message, true); }
        S.wm.busy = null;
        render();
        break;
      }
      default: break;
    }
  } catch (err) { toast(err.message, true); }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.wmChange === 'size') {
    S.wm.size = Number(t.value) || 50;
    localStorage.setItem('bm-wm-size', JSON.stringify(S.wm.size));
    S.wm.page = 0;
    S.wm.checked.clear();
    render();
    $('[data-scroll="wml"]')?.scrollTo(0, 0);
  }
  if (t.dataset.wmChange === 'folder') {
    const [acct, folder] = t.value.split('|').map(dec);
    S.wm.page = 0;
    S.wm.checked.clear();
    go(wmHash(acct, folder));
  }
  if (t.dataset.wmChange === 'attach') {
    const total = () => S.wm.compose.files.reduce((n, f) => n + f.size, 0);
    for (const file of t.files) {
      if (total() + file.size > 25 * 1024 * 1024) { toast(`${file.name} would take the email over 25 MB, the most most mail servers accept.`, true); continue; }
      S.wm.compose.files.push({ name: file.name, type: file.type, size: file.size, data: await readAsBase64(file) });
    }
    t.value = '';
    renderComposeFiles();
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  const kind = f.dataset.wmForm;
  if (!kind) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f));
  const r = wmRoute() || {};
  const btn = f.querySelector('[type=submit],button:not([type])');
  if (kind === 'search') {
    S.wm.q = String(data.q || '').trim();
    S.wm.page = 0;
    S.wm.checked.clear();
    if (r.uid) go(wmHash(r.acct, r.folder)); else render();
    return;
  }
  if (kind === 'new-folder') {
    const mv = S.wm.moving;
    const path = String(data.path || '').trim();
    if (!path) return;
    try {
      if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>'; }
      const made = await api(`/api/accounts/${enc(mv.acct)}/folders`, { method: 'POST', body: { name: path } });
      const dest = made.path || made.folder || path;
      const res = await api(`/api/webmail/${enc(mv.acct)}/move`, { method: 'POST', body: { folder: mv.folder, uids: mv.uids, dest } });
      closeModal();
      toast(`Moved to ${res.dest}.`);
      wmRemoved({ ...r, acct: mv.acct, folder: mv.folder }, mv.uids);
    } catch (err) {
      toast(err.message, true);
      if (btn) { btn.disabled = false; btn.textContent = 'Create & move'; }
    }
    return;
  }
  if (kind === 'compose') {
    const c = S.wm.compose;
    $('#wm-error').textContent = '';
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Sending…'; }
    try {
      const body = { to: data.to, cc: data.cc, bcc: data.bcc, subject: data.subject, body: data.body, attachments: c.files.map(({ name, type, data: d }) => ({ name, type, data: d })) };
      if (c.mode === 'reply' || c.mode === 'reply-all') body.reply = c.ref;
      if (c.mode === 'forward') body.forward = c.ref;
      const res = await api(`/api/webmail/${enc(data.acct || c.acct)}/send`, { method: 'POST', body });
      closeModal();
      S.wm.compose = null;
      toast('Sent.');
      if (res.warning) toast(res.warning, true);
      if (c.ref) { delete S.wm.msgs[msgKeyOf(c.acct, c.ref.folder, c.ref.uid)]; wmDirty(c.acct, c.ref.folder); }
      if (res.sentFolder) wmDirty(data.acct || c.acct, res.sentFolder);
      render();
    } catch (err) {
      $('#wm-error').textContent = err.message;
      if (btn) { btn.disabled = false; btn.innerHTML = `${icon('send', 18)} Try again`; }
    }
  }
});

// New mail: refresh the open folder every minute while the Mail view is on screen.
setInterval(() => {
  const r = wmRoute();
  if (!r || document.hidden || !S.state || $('#modal-root')?.children.length) return;
  wmLoadList(r, true);
  wmLoadFolders(r.acct, true);
}, 60_000);

// ---------------------------------------------------------------- folder picker (server-side folders)
async function openFolderPicker(start) {
  S.picker = { loading: true };
  await pickerGo(start || S.state.settings.serverZipFolder || '/mnt');
}

async function pickerGo(path) {
  try {
    S.picker = { ...(await api(`/api/fs/browse?path=${enc(path)}`)), error: '', diag: null };
  } catch (e) {
    if (!S.picker?.path) { // couldn't even open the starting folder: fall back to /
      if (path !== '/') return pickerGo('/');
      toast(e.message, true);
      return;
    }
    S.picker.error = e.message;
    S.picker.diagFor = path;
  }
  renderFolderPicker();
  // Can't use it (or it's suspiciously empty)? Work out why.
  const p = S.picker;
  const target = p.error ? p.diagFor : p.path;
  if (p.error || !p.writable || (!p.dirs.length && p.path.split('/').filter(Boolean).length >= 2)) {
    try {
      const d = await api(`/api/fs/diagnose?path=${enc(target)}`);
      if (S.picker === p && d.fixes.length) { p.diag = d; renderFolderPicker(); }
    } catch { /* keep the plain message */ }
  }
}

function folderDiagnosis(d) {
  const me = d.me || {};
  const facts = [
    `BreezeMail runs as user ${me.uid ?? '?'}, group ${me.gid ?? '?'}${me.groups?.length ? ` (also in groups ${me.groups.join(', ')})` : ''}`,
    d.owner ? `this folder belongs to user ${d.owner.uid}, group ${d.owner.gid}, permissions ${d.mode}` : '',
    d.mount ? `it's on ${d.mount.fsType === 'cifs' ? 'an SMB/CIFS share' : /^nfs/.test(d.mount.fsType) ? 'an NFS share' : `a ${d.mount.fsType} mount`}${d.mount.source && d.mount.source !== 'none' ? ` (${d.mount.source})` : ''}` : '',
    d.writeError ? `writing failed: ${d.writeError}` : d.readError ? `opening it failed: ${d.readError}` : '',
  ].filter(Boolean);
  const envs = d.fixes.filter((f) => f.env);
  return `<div class="diag stack" style="gap:8px">
    <div style="font-weight:700">${d.writeError || d.readError ? "Why BreezeMail can't use this folder" : 'Expecting files here?'}</div>
    <ul class="small">${d.fixes.map((f) => `<li>${esc(f.text)}</li>`).join('')}</ul>
    ${envs.length ? `<div class="small muted">Add to the <code>environment:</code> section of BreezeMail's stack, then redeploy:</div>
      <pre class="env-snippet">${esc(Object.entries(envs[0].env).map(([k, v]) => `${k}: "${v}"`).join('\n'))}</pre>` : ''}
    <details class="small muted"><summary style="cursor:pointer">Details</summary><div style="margin-top:6px">${facts.map(esc).join(';<br>')}.</div></details>
  </div>`;
}

function renderFolderPicker() {
  const p = S.picker;
  const crumbs = p.path.split('/').filter(Boolean);
  modal(`<div class="modal-body folder-picker">
    <h2 style="margin:0 0 4px;font-size:20px">Choose a folder</h2>
    <div class="muted small" style="margin-bottom:12px">Folders BreezeMail can see on your server. Don't see your drive? Add it as a volume in your stack first.</div>
    <form class="row" data-form="picker-path"><input class="input grow" name="path" value="${esc(p.path)}" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Folder path"><button class="btn btn-tonal">Go</button></form>
    <div class="crumbs">${[['/', '/'], ...crumbs.map((c, i) => [c, `/${crumbs.slice(0, i + 1).join('/')}`])].map(([label, to]) => `<button class="chip" data-action="picker-open" data-path="${esc(to)}">${esc(label)}</button>`).join('<span class="muted">›</span>')}</div>
    ${p.shortcuts?.length ? `<div class="row wrap" style="gap:6px;margin:4px 0 8px"><span class="muted tiny">Quick:</span>${p.shortcuts.map((sc) => `<button class="chip" data-action="picker-open" data-path="${esc(sc)}">${esc(sc)}</button>`).join('')}</div>` : ''}
    ${p.error ? `<div class="small" style="color:var(--danger);margin:6px 0">${esc(p.error)}</div>` : ''}
    ${p.diag ? folderDiagnosis(p.diag) : ''}
    <div class="folder-list">
      ${p.parent ? `<button class="folder-row" data-action="picker-open" data-path="${esc(p.parent)}">${icon('back', 18)}<span class="grow">..</span></button>` : ''}
      ${p.dirs.map((d) => `<button class="folder-row" data-action="picker-open" data-path="${esc(d.path)}">${icon('folder', 18)}<span class="grow ellipsis">${esc(d.name)}</span><span class="muted">›</span></button>`).join('')}
      ${!p.dirs.length ? '<div class="muted small" style="padding:14px">No folders in here.</div>' : ''}
    </div>
    <div class="row" style="margin-top:8px;align-items:flex-start"><div class="small grow" style="padding-top:8px;${p.writable ? '' : 'color:var(--danger)'}">${p.writable ? `${icon('done', 16)} BreezeMail can save to this folder.` : `BreezeMail can't write to this folder.${p.diag ? ' See above for how to fix it.' : ''}`}</div>
      ${p.writable ? `<button class="btn btn-text" data-action="picker-new">${icon('plus', 18)} New folder</button>` : ''}</div>
  </div>
  <div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">Cancel</button>
    <button class="btn btn-primary" data-action="picker-select" ${p.writable ? '' : 'disabled'}>Select this folder</button></div>`);
}

// ---------------------------------------------------------------- "after pick up, move to…" (mail server folders)
async function openPickupFolders(id) {
  const a = S.state.accounts.find((x) => x.id === id);
  S.mailFolders = { id, loading: true, choice: a.pickupFolder || '' };
  renderPickupFolders();
  try {
    const r = await api(`/api/accounts/${enc(id)}/folders`);
    Object.assign(S.mailFolders, { loading: false, folders: r.folders, scanned: r.scanned });
  } catch (e) {
    Object.assign(S.mailFolders, { loading: false, folders: [], error: e.message });
  }
  renderPickupFolders();
}
function renderPickupFolders() {
  const st = S.mailFolders;
  if (!st) return;
  const a = S.state.accounts.find((x) => x.id === st.id);
  const scanned = st.scanned || a.mailbox || 'INBOX';
  const row = (value, label, { depth = 0, disabled = false, note = '' } = {}) => `<label class="folder-row ${disabled ? 'disabled' : ''}" style="padding-left:${12 + depth * 18}px">
      <input type="radio" name="pickupFolder" value="${esc(value)}" ${st.choice === value ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
      ${icon(value ? 'folder' : 'inbox', 18)}<span class="grow ellipsis">${label}</span>${note ? `<span class="muted tiny">${note}</span>` : ''}</label>`;
  modal(`<div class="modal-body folder-picker">
    <h2 style="margin:0 0 4px;font-size:20px">After you pick up an email</h2>
    <div class="muted small" style="margin-bottom:12px">Choose where it goes in <b>${esc(a.email)}</b>. BreezeMail keeps its own copy, so the article, email and press kit still work after it's moved.</div>
    ${st.error ? `<div class="small" style="color:var(--danger);margin:6px 0">${esc(st.error)}</div>` : ''}
    ${st.loading ? '<div class="muted small" style="padding:14px"><span class="spinner"></span> Loading your folders…</div>' : `
    <form data-form="pickup-folder"><div class="folder-list">
      ${row('', `Leave it in ${esc(scanned)} <span class="muted">(just marked as read)</span>`)}
      ${(st.folders || []).filter((f) => f.path !== scanned).map((f) => row(f.path, esc(f.name), { depth: f.depth, note: f.specialUse === '\\Trash' ? 'trash' : f.specialUse === '\\Junk' ? 'junk' : f.specialUse === '\\Sent' ? 'sent' : '' })).join('')}
    </div></form>
    <form class="row" data-form="mail-folder-new" style="margin-top:10px"><input class="input grow" name="name" placeholder="New folder, e.g. Press/Covered" autocomplete="off" aria-label="New folder name"><button class="btn btn-tonal">${icon('plus', 18)} Create</button></form>`}
  </div>
  <div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">Cancel</button>
    <button class="btn btn-primary" data-action="pickup-folder-save" ${st.loading || st.error ? 'disabled' : ''}>Save</button></div>`);
}

// ---------------------------------------------------------------- modals
function modal(html) {
  $('#modal-root').innerHTML = `<div class="modal-backdrop" data-backdrop><div class="modal">${html}</div></div>`;
}
const closeModal = () => { $('#modal-root').innerHTML = ''; };

async function checkUpdates(silent) {
  try {
    const r = await api('/api/update/check');
    if (!r.latest) { if (!silent) toast("You're on the latest version of BreezeMail."); return; }
    modal(`<div class="modal-hero">${icon('rocket', 30)}
        <h2 style="margin-top:10px;font-size:22px">A new BreezeMail is here</h2>
        <div style="opacity:.92;margin-top:4px">v${esc(r.current)} → v${esc(r.latest.version)} · ${r.changes.length} release${r.changes.length === 1 ? '' : 's'} since yours</div></div>
      <div class="modal-body"><div style="font-weight:750;margin-bottom:10px">What's changed since v${esc(r.current)}</div>
        ${r.changes.map((c) => `<div style="margin-bottom:16px"><div class="row"><span class="version-tag">v${esc(c.version)}</span><span class="muted tiny">${c.publishedAt ? new Date(c.publishedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}</span></div>
          <div class="notes">${renderMarkdown(c.notes || '_No notes for this release._')}</div></div>`).join('')}
        <div id="update-progress"></div></div>
      <div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">Update Later</button>
        <button class="btn btn-primary" data-action="apply-update" data-version="${esc(r.latest.version)}" data-mode="${esc(r.mode)}">${icon('download', 18)} Update Now</button></div>`);
  } catch (e) {
    if (!silent) toast(`Update check failed: ${e.message}`, true);
  }
}

// Reloads the page once the server reports the new version (i.e. it has been redeployed).
function waitForVersion(version, box, minutes) {
  const started = Date.now();
  const poll = async () => {
    try {
      const st = await fetch('/api/auth/status').then((x) => x.json());
      if (st.version === version) { location.reload(); return; }
    } catch { /* server restarting */ }
    if (!document.body.contains(box)) return; // window closed
    if (Date.now() - started < minutes * 60_000) setTimeout(poll, 3000);
  };
  setTimeout(poll, 3000);
}

function showRedeploySteps(version) {
  const box = $('#update-progress');
  box.innerHTML = `<div class="card pad stack" style="margin-top:8px">
    <div style="font-weight:750">Update to v${esc(version)} in Portainer</div>
    <ol class="small" style="margin:0;padding-left:20px;line-height:1.7">
      <li>Open <b>Stacks</b> and click your BreezeMail stack.</li>
      <li>Click <b>Editor</b>, then <b>Update the stack</b>.</li>
      <li>Turn on <b>Re-pull image and redeploy</b> and confirm.</li>
    </ol>
    <div class="muted small">Using the command line instead? In the folder with docker-compose.yml run <code>docker compose pull &amp;&amp; docker compose up -d</code></div>
    <div class="muted small"><b>Want one-click updates?</b> Add <code>- /var/run/docker.sock:/var/run/docker.sock</code> under <code>volumes:</code> in your stack, then “Update Now” installs updates for you.</div>
    <div class="muted small"><span class="spinner"></span> Leave this open: BreezeMail reloads by itself once the new version is running. Your accounts, emails and articles are kept.</div>
  </div>`;
  document.querySelector('[data-action="apply-update"]')?.remove();
  waitForVersion(version, box, 30);
}

// Watches a one-click Docker update: reloads when the new version answers, or shows why it failed.
function watchDockerUpdate(version, box) {
  const started = Date.now();
  const fail = (msg) => {
    box.innerHTML = `<div class="small" style="color:var(--danger);margin-top:8px">${esc(msg)}</div>`;
    document.querySelectorAll('.modal-foot button').forEach((b) => { b.disabled = false; });
  };
  const poll = async () => {
    if (!document.body.contains(box)) return;
    try {
      const st = await fetch('/api/update/status', { credentials: 'same-origin' }).then((x) => (x.ok ? x.json() : null));
      if (st?.version === version) { location.reload(); return; }
      const last = st?.last;
      if (last && last.ok === false && last.finishedAt && Date.parse(last.finishedAt) > started) { fail(last.message); return; }
      if (last?.ok === true && st.version !== version && !st.running && Date.parse(last.finishedAt) > started) {
        fail(`The update finished but BreezeMail is still on v${st.version}. ${last.message}`);
        return;
      }
    } catch { /* restarting */ }
    if (Date.now() - started < 15 * 60_000) setTimeout(poll, 3000);
    else fail('The update is taking longer than expected. Check the BreezeMail container in Portainer.');
  };
  setTimeout(poll, 4000);
}

async function applyUpdate(version, mode) {
  if (mode === 'manual') { showRedeploySteps(version); return; }
  const box = $('#update-progress');
  box.innerHTML = '<div class="progress" style="margin-top:8px"><div></div></div><div class="muted small" style="margin-top:6px">Downloading and restarting…</div>';
  document.querySelectorAll('.modal-foot button').forEach((b) => { b.disabled = true; });
  try {
    const r = await api('/api/update/apply', { method: 'POST', body: { version } });
    box.querySelector('.small').textContent = r.message;
    if (mode === 'docker') watchDockerUpdate(version, box);
    else waitForVersion(version, box, 5);
  } catch (e) {
    box.innerHTML = `<div class="small" style="color:var(--danger);margin-top:8px">${esc(e.message)}</div>`;
    document.querySelectorAll('.modal-foot button').forEach((b) => { b.disabled = false; });
  }
}

// ---------------------------------------------------------------- events
const saveSetting = async (patch) => {
  try { S.state.settings = await api('/api/settings', { method: 'PUT', body: patch }); } catch (e) { toast(e.message, true); }
};

function triggerDownload(url) {
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.append(a);
  a.click();
  a.remove();
}

// ---------------------------------------------------------------- resizable inbox
const LIST_W_DEFAULT = 420;
const clampListWidth = (w, total = window.innerWidth) => Math.round(Math.max(300, Math.min(w, Math.max(300, total - 420))));
function listWidth() {
  const saved = Number(localStorage.getItem('bm.listWidth'));
  return clampListWidth(saved || LIST_W_DEFAULT);
}
function setListWidth(split, w, save = true) {
  const total = split.getBoundingClientRect().width;
  const v = clampListWidth(w, total);
  split.style.setProperty('--list-w', `${v}px`);
  if (save) localStorage.setItem('bm.listWidth', String(v));
}
document.addEventListener('pointerdown', (e) => {
  const bar = e.target.closest?.('[data-splitter]');
  if (!bar || e.button !== 0) return;
  e.preventDefault();
  const split = bar.parentElement;
  const left = split.getBoundingClientRect().left;
  split.classList.add('resizing');
  bar.setPointerCapture(e.pointerId);
  const move = (ev) => setListWidth(split, ev.clientX - left - 4, false);
  const up = (ev) => {
    setListWidth(split, ev.clientX - left - 4);
    split.classList.remove('resizing');
    bar.removeEventListener('pointermove', move);
    bar.removeEventListener('pointerup', up);
    bar.removeEventListener('pointercancel', up);
  };
  bar.addEventListener('pointermove', move);
  bar.addEventListener('pointerup', up);
  bar.addEventListener('pointercancel', up);
});
document.addEventListener('dblclick', (e) => {
  const bar = e.target.closest?.('[data-splitter]');
  if (bar) setListWidth(bar.parentElement, LIST_W_DEFAULT);
});
// Double-click an email to open it in its own big window, like a desktop mail app.
document.addEventListener('dblclick', (e) => {
  const row = e.target.closest?.('.wm-row');
  if (!row || e.target.closest('.wm-check,.wm-star') || e.shiftKey || e.ctrlKey || e.metaKey) return;
  const r = wmRoute();
  if (!r) return;
  const uid = Number(row.dataset.uid);
  getSelection()?.removeAllRanges();
  S.wm.popout = `${r.acct}\u0000${r.folder}\u0000${uid}`;
  S.wm.popAnim = true;
  if (r.uid === uid) render(); else go(wmHash(r.acct, r.folder, uid));
});
// Shift-clicking rows shouldn't highlight their text.
document.addEventListener('mousedown', (e) => {
  if (e.shiftKey && e.target.closest?.('.wm-row')) e.preventDefault();
});
// In Mail: Delete removes the ticked emails, Escape unticks them.
document.addEventListener('keydown', (e) => {
  if (route().name !== 'webmail' || $('.modal-backdrop, .modal')) return;
  if (e.target.closest?.('input:not([type=checkbox]), textarea, select, [contenteditable]')) return;
  if (e.key === 'Escape' && S.wm.popout) { S.wm.popout = null; render(); return; }
  if (e.key === 'Escape' && S.wm.checked.size) { S.wm.checked.clear(); render(); }
  if (e.key === 'Delete' && S.wm.checked.size) { e.preventDefault(); $('.wm-toolbar [data-wm="delete"]')?.click(); }
});
document.addEventListener('keydown', (e) => {
  const bar = e.target.closest?.('[data-splitter]');
  if (!bar || !['ArrowLeft', 'ArrowRight', 'Home'].includes(e.key)) return;
  e.preventDefault();
  const cur = bar.previousElementSibling.getBoundingClientRect().width;
  setListWidth(bar.parentElement, e.key === 'Home' ? LIST_W_DEFAULT : cur + (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 80 : 24));
});
// Remember which AI service is open in Settings across redraws.
document.addEventListener('toggle', (e) => {
  const item = e.target.closest?.('[data-ai-item]');
  if (!item) return;
  if (item.open) S.ui.aiOpen = item.dataset.aiItem;
  else if (S.ui.aiOpen === item.dataset.aiItem) S.ui.aiOpen = '';
}, true);

document.addEventListener('click', async (e) => {
  const t = e.target.closest('[data-go],[data-open],[data-view],[data-cat],[data-action],[data-theme-mode],[data-ai-provider],[data-backdrop]');
  if (!t) return;
  if (t.matches('[data-backdrop]') && e.target !== t) return;
  if (t.dataset.backdrop !== undefined) { closeModal(); return; }
  if (t.dataset.go) { S.ui.editing = false; go(t.dataset.go); return; }
  if (t.dataset.open) {
    const key = t.dataset.open;
    if (window.matchMedia('(max-width: 1100px)').matches) go(`#/mail/${enc(key)}`);
    else { S.ui.selected = key; render(); }
    return;
  }
  if (t.dataset.view) { S.ui.view = t.dataset.view; S.ui.category = null; render(); return; }
  if (t.dataset.cat !== undefined) { S.ui.category = t.dataset.cat || null; render(); return; }
  if (t.dataset.themeMode) { applyTheme(t.dataset.themeMode); await saveSetting({ themeMode: t.dataset.themeMode }); render(); return; }

  const { key, id } = t.dataset;
  switch (t.dataset.action) {
    case 'scan': {
      try {
        const r = await api('/api/scan', { method: 'POST' });
        if (r.errors?.length) toast(r.errors.join('\n'), true);
        else toast(r.found ? `Found ${r.found} new email${r.found === 1 ? '' : 's'}.` : 'No new emails.');
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'toggle-group': S.ui.group = !S.ui.group; render(); break;
    case 'pickup-folder': openPickupFolders(id); break;
    case 'pickup-folder-save': {
      const st = S.mailFolders;
      const folder = document.querySelector('input[name=pickupFolder]:checked')?.value ?? st.choice;
      t.disabled = true;
      try {
        await api(`/api/accounts/${enc(st.id)}/pickup-folder`, { method: 'PUT', body: { folder } });
        closeModal();
        S.mailFolders = null;
        toast(folder ? `Emails you pick up will be moved to ${folder}.` : 'Emails you pick up will stay where they are.');
        S.state = await api('/api/state');
        render();
      } catch (err) { toast(err.message, true); t.disabled = false; }
      break;
    }
    case 'body-view': S.ui.plainText = t.dataset.plain === '1'; render(); break;
    case 'ai-key-remove': {
      const provider = t.dataset.provider;
      if (!confirm(`Remove your ${providerName(provider)} key?`)) break;
      S.state.settings = await api('/api/secrets', { method: 'PUT', body: { aiKey: { provider, key: '' } } }).catch((err) => { toast(err.message, true); return S.state.settings; });
      if (S.aiModels) delete S.aiModels[provider];
      render();
      break;
    }
    case 'wp-send': openSendToWordPress(id); break;
    case 'mail-wp': {
      const part = mailSelection;
      mailSelection = '';
      const label = t.innerHTML;
      t.disabled = true;
      t.innerHTML = '<span class="spinner"></span> Sending…';
      try {
        await api(`/api/mails/${enc(key)}/wordpress`, { method: 'POST', body: { content: part } });
        toast(part ? 'Draft made on WordPress from the part you selected.' : 'Draft made on WordPress from this email.');
      } catch (err) { toast(err.message, true); }
      t.disabled = false;
      t.innerHTML = label;
      break;
    }
    case 'kit-get': {
      const a = S.articles.find((x) => x.id === id);
      t.disabled = true;
      t.innerHTML = '<span class="spinner"></span> Getting press kit…';
      try {
        const m = await api(`/api/mails/${enc(a.mail_key)}/interested`, { method: 'POST' });
        if (m.savedZipError) toast(m.savedZipError, true);
        S.articles = await api('/api/articles');
        if (m.downloadedFiles.length) {
          toast(`${m.downloadedFiles.length} file${m.downloadedFiles.length === 1 ? '' : 's'} found. Downloading the press kit…`);
          triggerDownload(`/api/mails/${enc(a.mail_key)}/zip`);
        } else toast('No press kit or images were found in this email.', true);
      } catch (err) { toast(err.message, true); }
      render();
      break;
    }
    case 'wp-cats-reload': loadWpCategories(true); break;
    case 'wp-cancel': S.wpPending = null; render(); break;
    case 'wp-recheck': {
      t.disabled = true;
      t.innerHTML = '<span class="spinner"></span> Checking…';
      try {
        const d = await api('/api/wordpress/discover', { method: 'POST', body: { url: S.wpPending.entered || S.wpPending.site, origin: location.origin } });
        S.wpPending = { ...d, entered: S.wpPending.entered, user: S.wpPending.user };
        if (d.disabled) toast("Still switched off. Check the setting was saved (and clear any caching plugin's cache).", true);
        else { toast('App connections are on now. Approve BreezeMail in the tab that opened.'); window.open(d.authUrl, '_blank', 'noopener'); }
      } catch (err) { toast(err.message, true); }
      render();
      break;
    }
    case 'copy-wp': {
      const a = S.articles.find((x) => x.id === id);
      const html = markdownToPostHtml(a.body);
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([markdownToPlain(a.body)], { type: 'text/plain' }) })]);
        toast('Article copied with its formatting. In WordPress, add a new post, paste it into the body, then add the headline as the title.');
      } catch { toast('Copy failed: your browser blocked clipboard access', true); }
      break;
    }
    case 'wp-key-manual': {
      const url = $('form[data-form="wp-discover"] [name=url]')?.value.trim();
      if (!url) { toast('Enter your site address first.', true); break; }
      S.wpPending = { site: /^https?:\/\//.test(url) ? url : `https://${url}`, mode: 'key' };
      render();
      break;
    }
    case 'wp-use-key': S.wpPending = { ...S.wpPending, mode: 'key' }; render(); break;
    case 'wp-manual': {
      const url = $('form[data-form="wp-discover"] [name=url]')?.value.trim();
      if (!url) { toast('Enter your site address first.', true); break; }
      S.wpPending = { site: /^https?:\/\//.test(url) ? url : `https://${url}`, authUrl: '', user: S.state.settings.loginEmail || '' };
      render();
      break;
    }
    case 'wp-test':
      try { const r = await api('/api/wordpress/test'); toast(`Connected as ${r.name}.${r.draftsOnly ? ' The Mail app key works.' : r.canPublish ? '' : ' This user can only submit posts for review.'}`); } catch (err) { toast(err.message, true); }
      break;
    case 'wp-disconnect':
      if (!confirm('Disconnect WordPress? You can revoke the application password in WordPress too.')) break;
      S.state.settings = (await api('/api/wordpress', { method: 'PUT', body: { disconnect: true } })).settings;
      S.wpCats = null;
      render();
      break;
    case 'ai-models-reload': if (S.aiModels) delete S.aiModels[t.dataset.provider]; render(); break;
    case 'interested': {
      try {
        const m = await api(`/api/mails/${enc(key)}/interested`, { method: 'POST' });
        toast(`Marked as read · ${m.downloadedFiles.length} file${m.downloadedFiles.length === 1 ? '' : 's'} saved${m.savedZip ? ` · zip saved to ${m.savedZip}` : ''}.`);
        if (m.savedZipError) toast(m.savedZipError, true);
        skippedToast(m.skipped);
        if (S.state.settings.autoZipToDevice) triggerDownload(`/api/mails/${enc(key)}/zip`);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'pickup': {
      try {
        const r = await api(`/api/mails/${enc(key)}/pickup`, { method: 'POST' });
        pickupStarted(r);
        // Load the new article before opening its page, so the page never opens empty.
        S.articles = await api('/api/articles').catch(() => S.articles);
        go(`#/article/${enc(r.articleId)}`);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'status': {
      await api(`/api/mails/${enc(key)}/status`, { method: 'POST', body: { status: t.dataset.status } }).catch((err) => toast(err.message, true));
      if (t.dataset.status === 'dismissed') toast('Dismissed. Find it under the Dismissed tab.');
      break;
    }
    case 'edit-article': S.ui.editing = true; render(); break;
    case 'cancel-edit': S.ui.editing = false; render(); break;
    case 'copy-md':
    case 'copy-txt': {
      const a = S.articles.find((x) => x.id === id);
      const body = S.live[id]?.body ?? a.body;
      const text = t.dataset.action === 'copy-md' ? `# ${a.title}\n\n${body}` : `${a.title}\n\n${markdownToPlain(body)}`;
      await navigator.clipboard.writeText(text).then(() => toast('Copied to clipboard'), () => toast('Copy failed: your browser blocked clipboard access', true));
      break;
    }
    case 'regen':
      await api(`/api/articles/${enc(id)}/regenerate`, { method: 'POST' }).then(() => toast('Rewriting…'), (err) => toast(err.message, true));
      break;
    case 'delete-article':
      if (confirm('Delete this draft?')) { await api(`/api/articles/${enc(id)}`, { method: 'DELETE' }); go('#/articles'); }
      break;
    case 'add-account': accountModal(null); break;
    case 'add-gmail': accountModal(null, { gmail: true }); break;
    case 'edit-account': accountModal(S.state.accounts.find((a) => a.id === id)); break;
    case 'remove-account': {
      const a = S.state.accounts.find((x) => x.id === id);
      if (confirm(`Remove ${a.email}? Its cached emails are removed from BreezeMail. Nothing changes in the real inbox.`)) {
        await api(`/api/accounts/${enc(id)}`, { method: 'DELETE' }).catch((err) => toast(err.message, true));
      }
      break;
    }
    case 'close-modal': closeModal(); break;
    case 'pick-folder': openFolderPicker(); break;
    case 'picker-open': pickerGo(t.dataset.path); break;
    case 'picker-new': {
      const name = prompt(`New folder inside ${S.picker.path}:`);
      if (!name) break;
      try {
        S.picker = { ...(await api('/api/fs/mkdir', { method: 'POST', body: { parent: S.picker.path, name } })), error: '' };
        renderFolderPicker();
      } catch (err) { S.picker.error = err.message; renderFolderPicker(); }
      break;
    }
    case 'picker-select':
      try {
        S.state.settings = await api('/api/settings', { method: 'PUT', body: { serverZipFolder: S.picker.path } });
        closeModal();
        toast(`Press kit zips will be saved to ${S.state.settings.serverZipFolder}.`);
        render();
      } catch (err) { S.picker.error = err.message; renderFolderPicker(); }
      break;
    case 'clear-folder':
      await saveSetting({ serverZipFolder: '' });
      toast('Zips will no longer be saved to a server folder.');
      render();
      break;
    case 'save-zip': {
      t.disabled = true;
      t.innerHTML = t.classList.contains('icon-btn') ? '<span class="spinner"></span>' : '<span class="spinner"></span> Saving…';
      try {
        const r = await api(`/api/mails/${enc(key)}/save-zip`, { method: 'POST' });
        toast(`Saved ${r.file}`);
      } catch (err) { toast(err.message, true); }
      render();
      break;
    }
    case 'fetch-style': {
      t.disabled = true;
      t.innerHTML = '<span class="spinner"></span> Fetching…';
      try {
        const r = await api('/api/style/fetch', { method: 'POST' });
        toast(r.count ? `Loaded ${r.count} of your posts.` : `Couldn't find posts by ${S.state.settings.authorName || 'you'} in that feed.`, !r.count);
      } catch (err) { toast(err.message, true); }
      render();
      break;
    }
    case 'view-style':
      modal(`<div class="modal-body"><h2 style="font-size:20px;margin-bottom:12px">Style samples</h2>${S.state.settings.styleSamples.map((p) => `<div class="card pad small" style="margin-bottom:10px;white-space:pre-wrap;max-height:220px;overflow:auto">${esc(p)}</div>`).join('')}</div><div class="modal-foot"><button class="btn btn-ghost" data-action="close-modal">Close</button></div>`);
      break;
    case 'check-update': checkUpdates(false); break;
    case 'apply-update': applyUpdate(t.dataset.version, t.dataset.mode); break;
    case 'install': S.installPrompt?.prompt(); S.installPrompt = null; break;
    case 'logout': await api('/api/auth/logout', { method: 'POST' }); location.reload(); break;
  }
});

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.input === 'q') { S.ui.q = t.value; render(); }
  if (t.dataset.rangeLabel) $(`#${t.dataset.rangeLabel}`).textContent = `${t.value} days`;
  if (t.dataset.auto && (t.name === 'imapHost' || t.name === 'username')) delete t.dataset.auto; // typed by hand: keep it
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.dataset.change === 'account') { S.ui.account = t.value; render(); return; }
  if (t.dataset.accountSmart) {
    const on = t.checked;
    await api(`/api/accounts/${enc(t.dataset.accountSmart)}/smart`, { method: 'PUT', body: { smart: on } }).catch((err) => toast(err.message, true));
    toast(on ? 'Smart features on. Scanning this inbox now…' : 'Smart features off. This inbox is plain email in Mail now.');
    return;
  }
  if (t.dataset.change === 'category') {
    await api(`/api/mails/${enc(t.dataset.key)}/category`, { method: 'POST', body: { category: t.value } }).catch((err) => toast(err.message, true));
    return;
  }
  if (t.dataset.aiPick) {
    const patch = { [t.dataset.aiPick]: t.value };
    if (t.dataset.aiPick === 'aiProvider') {
      if (S.state.settings.aiBackup === t.value) patch.aiBackup = '';
      S.ui.aiOpen = t.value;
    }
    await saveSetting(patch);
    render();
    return;
  }
  if (t.dataset.aiModel) { await saveSetting({ aiModels: { [t.dataset.aiModel]: t.value } }); return; }
  if (t.dataset.aiUrl) {
    await saveSetting({ aiBaseUrls: { [t.dataset.aiUrl]: t.value } });
    if (S.aiModels) delete S.aiModels[t.dataset.aiUrl];
    render();
    return;
  }
  if (t.dataset.setting) {
    const name = t.dataset.setting;
    let value = t.type === 'checkbox' ? t.checked : t.value;
    if (['daysToScan', 'maxPerAccount', 'scanIntervalMinutes', 'wpCategory', 'maxDownloadMb'].includes(name)) value = Number(value);
    await saveSetting({ [name]: value });
  }
});

document.addEventListener('focusout', async (e) => {
  const t = e.target;
  if (t.matches?.('[data-preset]') && t.value.includes('@')) {
    const form = t.closest('form');
    const help = $('#preset-help');
    try {
      const p = await api(`/api/accounts/preset?email=${enc(t.value)}`);
      if (p.help) { help.textContent = p.name ? `${p.name}: ${p.help}` : p.help; help.classList.remove('hidden'); } else help.classList.add('hidden');
      if (p.host && (!form.imapHost.value || form.imapHost.dataset.auto === '1')) {
        form.imapHost.dataset.auto = '1';
        form.imapHost.value = p.host;
        form.imapPort.value = p.port;
        form.secure.checked = p.secure !== false;
        $('#server-summary').textContent = `${p.host}:${p.port}`;
      }
      if (!form.username.value || form.username.dataset.auto === '1') {
        form.username.value = /iCloud Mail$/.test(p.name || '') ? t.value.split('@')[0] : t.value;
        form.username.dataset.auto = '1';
      }
    } catch { /* ignore */ }
  }
});

document.addEventListener('submit', async (e) => {
  const f = e.target;
  if (!f.dataset.form) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f));
  const btn = f.querySelector('[type=submit],button:not([type])');
  try {
    switch (f.dataset.form) {
      case 'setup':
        if (data.password !== data.confirm) throw new Error("Passwords don't match.");
        await api('/api/auth/setup', { method: 'POST', body: { email: data.email, password: data.password } });
        await start();
        break;
      case 'login':
        await api('/api/auth/login', { method: 'POST', body: { email: data.email, password: data.password } });
        await start();
        break;
      case 'account': {
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Testing connection…'; }
        $('#account-error').textContent = '';
        const secure = f.secure?.type === 'checkbox' ? f.secure.checked : true;
        const editing = !!data.id;
        const body = { ...data, secure, imapPort: Number(data.imapPort) || 993, smtpPort: Number(data.smtpPort) || null };
        if (!editing) body.smart = !!f.smart?.checked; else delete body.smart;
        await api('/api/accounts', { method: 'POST', body });
        closeModal();
        toast(editing ? 'Account saved.' : body.smart ? 'Account added. Scanning now…' : 'Account added. Find it in Mail.');
        break;
      }
      case 'secret':
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>'; }
        S.state.settings = await api('/api/secrets', { method: 'PUT', body: { [f.dataset.secret]: data.value } }).finally(() => { if (btn) { btn.disabled = false; btn.textContent = 'Save'; } });
        toast('Saved.');
        render();
        break;
      case 'ai-key': {
        const provider = f.dataset.provider;
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>'; }
        S.state.settings = await api('/api/secrets', { method: 'PUT', body: { aiKey: { provider, key: data.value } } }).finally(() => { if (btn) { btn.disabled = false; btn.textContent = 'Save'; } });
        if (S.aiModels) delete S.aiModels[provider];
        S.ui.aiOpen = provider;
        toast('Key checked and saved.');
        render();
        break;
      }
      case 'wp-discover': {
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Finding your site…'; }
        const d = await api('/api/wordpress/discover', { method: 'POST', body: { url: data.url, origin: location.origin } }).finally(() => { if (btn) { btn.disabled = false; btn.textContent = 'Connect'; } });
        S.wpPending = { ...d, entered: data.url, user: S.state.settings.loginEmail || '' };
        render();
        // Open the approval page straight away (allowed: this follows the button press).
        if (!d.disabled) window.open(d.authUrl, '_blank', 'noopener');
        break;
      }
      case 'wordpress': {
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Checking…'; }
        const r = await api('/api/wordpress', { method: 'PUT', body: data }).finally(() => { if (btn) { btn.disabled = false; btn.textContent = 'Connect'; } });
        S.state.settings = r.settings;
        S.wpCats = null;
        S.wpPending = null;
        toast(`Connected to WordPress as ${r.name}.`);
        render();
        break;
      }
      case 'wp-key': {
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Checking…'; }
        const r = await api('/api/wordpress', { method: 'PUT', body: { mode: 'key', url: data.url, appId: data.appId, key: data.key } }).finally(() => { if (btn) { btn.disabled = false; btn.textContent = 'Connect'; } });
        S.state.settings = r.settings;
        S.wpPending = null;
        toast(`Connected to ${r.siteName || 'WordPress'}${r.name ? ` as ${r.name}` : ''}.`);
        render();
        break;
      }
      case 'wp-send': {
        const id = S.wpSend.id;
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Sending…'; }
        $('#wp-error').textContent = '';
        try {
          const r = await api(`/api/articles/${enc(id)}/wordpress`, { method: 'POST', body: { status: data.status, category: Number(data.category) || 0, image: data.image || '' } });
          closeModal();
          S.wpSend = null;
          toast(r.status === 'publish' ? 'Published on WordPress.' : r.status === 'draft' ? 'Draft made on WordPress.' : 'Sent to WordPress.');
          if (r.imageError) toast(r.imageError, true);
          S.articles = await api('/api/articles');
          render();
        } catch (err) {
          $('#wp-error').textContent = err.message;
          if (btn) { btn.disabled = false; btn.innerHTML = `${icon('send', 18)} Try again`; }
        }
        break;
      }
      case 'ollama-pull':
        S.ollamaPull = { model: data.model, status: 'Starting download…' };
        S.ui.aiOpen = 'ollama';
        render();
        await api('/api/ai/ollama/pull', { method: 'POST', body: { model: data.model } }).catch((err) => { S.ollamaPull = null; render(); throw err; });
        break;
      case 'mail-folder-new': {
        const st = S.mailFolders;
        if (!data.name.trim()) break;
        if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>'; }
        const r = await api(`/api/accounts/${enc(st.id)}/folders`, { method: 'POST', body: { name: data.name } }).finally(() => { if (btn) btn.disabled = false; });
        Object.assign(st, { folders: r.folders, choice: r.path });
        toast(`Created ${r.path}.`);
        renderPickupFolders();
        break;
      }
      case 'picker-path':
        await pickerGo(data.path);
        break;
      case 'login-email':
        S.state.settings = await api('/api/login-email', { method: 'POST', body: data });
        toast('Login email changed.');
        render();
        break;
      case 'password':
        await api('/api/password', { method: 'POST', body: data });
        f.reset();
        toast('Password changed. Other devices have been logged out.');
        break;
      case 'article':
        await api(`/api/articles/${enc(f.dataset.id)}`, { method: 'PUT', body: data });
        S.ui.editing = false;
        break;
    }
  } catch (err) {
    if (f.dataset.form === 'account') {
      $('#account-error').textContent = err.message;
      if (btn) { btn.disabled = false; btn.textContent = 'Test & save'; }
    } else toast(err.message, true);
  }
});

window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); S.installPrompt = e; });

// ---------------------------------------------------------------- start
async function start() {
  S.auth = await fetch('/api/auth/status').then((r) => r.json());
  render();
  if (!S.auth.loggedIn) return;
  await loadAll();
  connectEvents();
  render();
  // Back from WordPress's "approve BreezeMail" page.
  const q = new URLSearchParams(location.search);
  if (q.has('wpOk') || q.has('wpError')) {
    if (q.has('wpOk')) toast(`Connected to WordPress as ${q.get('wpOk')}.`);
    else toast(q.get('wpError'), true);
    history.replaceState(null, '', `/${location.hash}`);
  }
  if (S.state.settings.autoCheckUpdates) checkUpdates(true);
  if (!S.state.accounts.length && route().name === 'inbox') go('#/accounts');
}

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
start().catch((e) => toast(e.message, true));
