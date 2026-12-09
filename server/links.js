import { parse } from 'node-html-parser';
import { convert } from 'html-to-text';

export function htmlToText(html) {
  if (!html) return '';
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { ignoreHref: true } },
      ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'].map((selector) => ({ selector, options: { uppercase: false } })),
      { selector: 'table', format: 'block' },
      { selector: 'tr', format: 'block' },
      { selector: 'td', format: 'block' },
      { selector: 'th', format: 'block' },
    ],
  }).replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Some mailing tools (PressEngine, SendGrid templates…) put the HTML source in the
 * "plain text" part of the email. True when a text body is really HTML.
 */
export function looksLikeHtml(text) {
  if (!text) return false;
  const tags = text.slice(0, 50000).match(/<\/?(p|div|br|img|table|tbody|td|tr|span|a|h[1-6]|strong|b|em|i|ul|ol|li|font|center|html|body|head|style|meta)\b[^>]*>/gi) || [];
  return tags.length >= 4;
}

/** The readable text and the HTML of an email, whichever parts it came with. */
export function normaliseBodies(html, text) {
  let h = html || '';
  let t = text || '';
  if (looksLikeHtml(t)) {
    if (!h) h = t;
    t = '';
  }
  if (!t.trim() && h) t = htmlToText(h);
  return { html: h, text: t };
}

/**
 * Makes an email's HTML safe to show in the app: no scripts, frames, forms,
 * event handlers or javascript: links. (It is also shown in a sandboxed frame
 * with a Content-Security-Policy that blocks scripts, so this is belt and braces.)
 */
export function sanitizeEmailHtml(html) {
  const doc = parse(html || '', { comment: false, blockTextElements: { script: true, style: true, noscript: true, pre: true } });
  for (const el of doc.querySelectorAll('script, iframe, frame, frameset, object, embed, applet, form, base, noscript, meta[http-equiv], link:not([rel~="stylesheet"])')) el.remove();
  for (const el of doc.querySelectorAll('*')) {
    for (const name of Object.keys(el.attributes)) {
      const v = String(el.getAttribute(name) || '');
      if (/^on/i.test(name) || (/^(href|src|action|formaction|xlink:href|background)$/i.test(name) && /^\s*(javascript|vbscript|data:text\/html)/i.test(v))) el.removeAttribute(name);
    }
    if (el.tagName === 'A') {
      el.setAttribute('target', '_blank');
      el.setAttribute('rel', 'noopener noreferrer');
    }
  }
  return doc.toString();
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
      let text = a.text.replace(/\s+/g, ' ').trim();
      // "Download the press kit <a>here</a>": the meaning is in the words around the link.
      if (/^(here|click here|this link|link|download|this|view|access|get it|open)$/i.test(text) || !text) {
        let p = a.parentNode;
        while (p && p.text.replace(/\s+/g, ' ').trim().length <= text.length && p.parentNode) p = p.parentNode;
        const around = (p?.text || '').replace(/\s+/g, ' ').trim();
        if (around && around.length < 300) text = `${around}`;
      }
      links.push({ url: href, text });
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

// Link text that must never be followed, even just to see where it goes (a click could unsubscribe you).
export const BLOCKED_TEXT = /unsubscribe|opt[ -]?out|preferences|privacy|terms (of|and)|cookie|view (this|it|the email)? ?(in|on) (your |a )?(browser|web)|web version|forward to a friend|update your (profile|details)|manage (your )?(subscription|email)|report (spam|abuse)/i;
// Click-tracking and short-link services: the address hides where the link really goes.
const TRACKERS = /(^|\.)(ct\.sendgrid\.net|sendgrid\.net|list-manage\.com|mailchi\.mp|mandrillapp\.com|hubspotlinks\.com|hs-sites\.com|hubspotemail\.net|mailgun\.org|sparkpostmail\.com|mjt\.lu|sendibt\d?\.com|sendinblue\.com|brevo\.com|r\.mailjet\.com|createsend\d*\.com|cmail\d+\.com|exct\.net|clicks\.aweber\.com|constantcontact\.com|rs6\.net|mailerlite\.com|mlsend\.com|substack\.com|beehiiv\.com|klclick\d?\.com|klaviyomail\.com|campaign-archive\.com|bit\.ly|tinyurl\.com|t\.co|ow\.ly|buff\.ly|rebrand\.ly|lnkd\.in|cutt\.ly|is\.gd|shorturl\.at|tiny\.cc|we\.tl|1drv\.ms|goo\.gl|pressengine\.net|prezly\.com|keymailer\.co)$/i;
export const isTrackingUrl = (u) => {
  const h = hostOf(u);
  return TRACKERS.test(h) || /^(click|clicks|link|links|track|trk|email|go|url\d*|r|em)\./.test(h) || /\/(ls\/click|track\/click|click|redirect|c)(\/|$)/i.test(pathOf(u));
};
/** Where a press kit usually lives (file hosts and press kit services). */
export const isKitHost = (u) => HOST_HINTS.some((h) => u.toLowerCase().includes(h));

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
    if (BLOCKED.some((b) => u.includes(b)) || isSocial(u) || BLOCKED_TEXT.test(l.text || '')) continue;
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
