import { htmlToText } from './links.js';

/** Pulls a few real posts by the author (WordPress REST API, then RSS) for style matching. */
export async function fetchStyleSamples({ feedUrl, author, max = 4 }) {
  const out = [];
  const base = new URL(feedUrl);
  const origin = base.origin;
  const last = author.split(' ').pop().toLowerCase();
  const trim = (s) => (s.length > 7000 ? s.slice(0, 7000) + '…' : s);
  try {
    const users = await fetch(`${origin}/wp-json/wp/v2/users?search=${encodeURIComponent(author.split(' ')[0])}`, { signal: AbortSignal.timeout(20000) });
    if (users.ok) {
      const list = await users.json();
      const match = list.find((u) => (u.name || '').toLowerCase().includes(last)) || list[0];
      if (match?.id) {
        const posts = await fetch(`${origin}/wp-json/wp/v2/posts?author=${match.id}&per_page=${max + 2}&_fields=title,content`, { signal: AbortSignal.timeout(30000) });
        if (posts.ok) {
          for (const p of await posts.json()) {
            const body = htmlToText(p.content?.rendered || '');
            if (body.length > 400) out.push(trim(`${htmlToText(p.title?.rendered || '')}\n\n${body}`));
            if (out.length >= max) return out;
          }
        }
      }
    }
  } catch { /* fall back to RSS */ }

  try {
    const res = await fetch(base, { signal: AbortSignal.timeout(30000) });
    if (res.ok) {
      const xml = await res.text();
      const tag = (s, t) => (s.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1] || '').replace('<![CDATA[', '').replace(']]>', '').trim();
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
        const item = m[1];
        if (author && !tag(item, 'dc:creator').toLowerCase().includes(last)) continue;
        const body = htmlToText(tag(item, 'content:encoded') || tag(item, 'description'));
        if (body.length > 400) out.push(trim(`${htmlToText(tag(item, 'title'))}\n\n${body}`));
        if (out.length >= max) break;
      }
    }
  } catch { /* ignore */ }
  return out;
}
