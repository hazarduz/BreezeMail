import { parse } from 'node-html-parser';
import { convert } from 'html-to-text';

export function htmlToText(html) {
  if (!html) return '';
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { ignoreHref: true } },
    ],
  }).replace(/\n{3,}/g, '\n\n').trim();
}

/** Every <a href> with its text, plus big <img> sources and bare URLs from plain text. */
export function extractLinks(html, plain = '') {
  const links = [];
  const images = [];
  const seen = new Set();
  if (html) {
    const doc = parse(html);
    for (const a of doc.querySelectorAll('a[href]')) {
      const href = (a.getAttribute('href') || '').trim();
      if (!/^https?:\/\//i.test(href) || seen.has(href)) continue;
      seen.add(href);
      links.push({ url: href, text: a.text.trim() });
    }
    for (const img of doc.querySelectorAll('img[src]')) {
      const src = (img.getAttribute('src') || '').trim();
      if (!/^https?:\/\//i.test(src)) continue;
      const w = parseInt(img.getAttribute('width') || '', 10);
      const h = parseInt(img.getAttribute('height') || '', 10);
      if ((w && w < 80) || (h && h < 80)) continue; // icons and tracking pixels
      if (!images.includes(src)) images.push(src);
    }
  }
  for (const m of plain.matchAll(/https?:\/\/[^\s<>"')\]]+/g)) {
    const u = m[0].replace(/[.,;:!?]+$/, '');
    if (!seen.has(u)) { seen.add(u); links.push({ url: u, text: '' }); }
  }
  return { links, images };
}

const FILE_EXT = ['.zip', '.rar', '.7z', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.pdf', '.mp4', '.mov', '.webm', '.psd', '.tif', '.tiff', '.bmp'];
export const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.tif', '.tiff'];
const KIT_WORDS = [
  'press kit', 'presskit', 'press-kit', 'press_kit', 'media kit', 'mediakit', 'media-kit', 'press assets', 'press materials',
  'media assets', 'assets', 'screenshots', 'screens', 'key art', 'keyart', 'logos', 'b-roll', 'broll', 'dopresskit',
  'impress.games', 'download images', 'hi-res', 'high res', 'high-res', 'gallery', 'artwork', 'trailer download',
];
const HOST_HINTS = [
  'dropbox.com', 'drive.google.com', 'wetransfer.com', 'we.tl', 'box.com', 'mega.nz', '1drv.ms', 'onedrive.live.com',
  'sharepoint.com', 'presskit', 'impress.games', 'frontify', 'brandfolder', 'imgur.com', 'flickr.com',
];
const BLOCKED = ['unsubscribe', 'privacy', 'mailto:', 'manage-preferences', 'list-manage.com/profile', 'optout', 'opt-out', 'youtube.com/channel'];
const SOCIAL = ['twitter.com', 'x.com', 'facebook.com', 'instagram.com', 'tiktok.com', 'linkedin.com', 'discord.gg', 'discord.com', 'threads.net', 'bsky.app'];

const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ''; } };
const pathOf = (u) => { try { return new URL(u).pathname.toLowerCase(); } catch { return ''; } };
export const isFileUrl = (u) => FILE_EXT.some((e) => pathOf(u).endsWith(e));
const isSocial = (u) => { const h = hostOf(u); return SOCIAL.some((s) => h === s || h.endsWith('.' + s)); };

/** Picks the links most likely to lead to press kits / downloadable assets. */
export function pickPressKitLinks(links) {
  const scored = [];
  for (const l of links) {
    const u = l.url.toLowerCase();
    const t = (l.text || '').toLowerCase();
    if (BLOCKED.some((b) => u.includes(b)) || isSocial(u)) continue;
    let s = 0;
    if (KIT_WORDS.some((w) => t.includes(w))) s += 5;
    if (KIT_WORDS.some((w) => u.includes(w.replace(/ /g, '')))) s += 4;
    if (HOST_HINTS.some((h) => u.includes(h))) s += 3;
    if (isFileUrl(u)) s += 3;
    if (s >= 3) scored.push([l.url, s]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map((x) => x[0]).slice(0, 15);
}

/** Rewrites share links into direct-download links where the host allows it. */
export function directUrl(url) {
  let u;
  try { u = new URL(url); } catch { return url; }
  const host = u.hostname.toLowerCase();
  if (host.endsWith('dropbox.com')) { u.searchParams.set('dl', '1'); return u.toString(); }
  if (host === 'drive.google.com' && !u.pathname.includes('/folders/')) {
    const id = u.pathname.match(/\/file\/d\/([^/]+)/)?.[1] || u.searchParams.get('id');
    if (id) return `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`;
  }
  if (host.endsWith('1drv.ms') || host.endsWith('onedrive.live.com')) { u.searchParams.set('download', '1'); return u.toString(); }
  return url;
}

export function sanitizeName(s, max = 80) {
  let r = String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/\s+/g, ' ').trim().replace(/[. ]+$/, '');
  if (!r) r = 'file';
  return r.length > max ? r.slice(0, max).trim() : r;
}
