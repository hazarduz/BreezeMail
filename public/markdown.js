// Tiny, safe Markdown renderer (escapes everything first) for article drafts and release notes.
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function inline(s) {
  return esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/__([^_]+)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
    .replace(/(^|[\s(])_([^_\n]+)_/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\[([A-Z][a-z]+:[^\]]+)\]/g, '<span class="placeholder-note">[$1]</span>');
}

export function renderMarkdown(md = '') {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.type}>${list.items.map((i) => `<li>${inline(i)}</li>`).join('')}</${list.type}>`); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flushPara(); flushList(); const n = Math.min(4, m[1].length + 1); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { flushPara(); if (list?.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flushPara(); if (list?.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); out.push(`<blockquote>${inline(m[1])}</blockquote>`); continue; }
    if (/^(-{3,}|\*{3,})$/.test(line.trim())) { flushPara(); flushList(); out.push('<hr>'); continue; }
    flushList();
    para.push(line.trim());
  }
  flushPara();
  flushList();
  return out.join('\n');
}

export function markdownToPlain(md = '') {
  return md.replace(/^#+\s*/gm, '').replace(/\*\*|__/g, '').replace(/(^|\s)[*_]([^*_]+)[*_]/g, '$1$2').replace(/^\s*[-*]\s/gm, '• ').replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1 ($2)');
}

/** Post HTML for WordPress: "##" stays an h2, links open normally, "[Name: …]" notes are highlighted. */
export function markdownToPostHtml(md = '') {
  return renderMarkdown(md)
    .replace(/<span class="placeholder-note">([\s\S]*?)<\/span>/g, '<mark>$1</mark>')
    .replace(/ target="_blank" rel="noopener noreferrer"/g, '')
    // The app shows "##" one level smaller (its page title is the h1); on WordPress "##" is a normal h2.
    .replace(/<(\/?)h([34])>/g, (_, slash, n) => `<${slash}h${n - 1}>`);
}

// ---------- embargo warning ----------
// "Embargo", "embargoed" or "embargoes" anywhere in the subject or text means a warning,
// unless every mention says there isn't one: "No embargo", "There is no embargo",
// "not under embargo", "Embargo: none", "embargo-free", "the embargo has lifted"…
const EMBARGO = /\bembargo(?:ed|es)?\b/gi;
const FILLER = String.raw`(?:an?|any|the|under|currently|subject\s+to|on|this|that|set|in\s+place|for|at\s+all)`;
const NOT_BEFORE = new RegExp(String.raw`(?:\b(?:no|not|without|zero|non)|\b(?:isn|aren|wasn|weren)['’]?t|\bfree\s+(?:of|from))(?:[\s-]+${FILLER})*[\s-]*$`, 'i');
const NOT_AFTER = /^(?:\s*-?\s*free\b|\s*[:–—-]\s*(?:none|no\b|nil\b|n\/?a\b|not\s+applicable)|\s+(?:has\s+|have\s+)?(?:now\s+)?(?:been\s+)?lifted\b|\s+(?:is|was)\s+(?:now\s+)?(?:lifted|over)\b)/i;

/** { snippet } when an email is under embargo (the sentence that says so), or null when it isn't. */
export function embargoNotice(subject = '', text = '') {
  const all = `${subject || ''}\n\n${String(text || '').replace(/\r/g, '')}`;
  const found = [];
  for (const m of all.matchAll(EMBARGO)) {
    const before = all.slice(Math.max(0, m.index - 60), m.index).split('\n').pop();
    const after = all.slice(m.index + m[0].length, m.index + m[0].length + 40).split('\n')[0];
    if (NOT_BEFORE.test(before) || NOT_AFTER.test(after)) continue;
    // The sentence it's in, so you can see the date at a glance.
    // (A single line break is just text wrapping; a blank line or a full stop ends the sentence.)
    const stops = ['\n\n', '. ', '! ', '? ', '.\n', '!\n', '?\n'];
    const start = Math.max(0, ...stops.map((p) => { const i = all.lastIndexOf(p, m.index); return i < 0 ? 0 : i + p.length; }));
    const ends = stops.map((p) => all.indexOf(p, m.index)).filter((i) => i >= 0);
    const end = ends.length ? Math.min(...ends) + 1 : all.length;
    // Without the bullet or quote marks it started with (e.g. "* EMBARGO: …").
    let snippet = all.slice(start, end).replace(/\s+/g, ' ').trim().replace(/^(?:[*•·>"“”'‘’-]+\s*)+/, '');
    if (snippet.length > 220) snippet = `${snippet.slice(0, 217).trim()}…`;
    found.push(snippet);
  }
  if (!found.length) return null;
  // Prefer the sentence that says when it lifts.
  const when = found.find((x) => /\d|\buntil\b|\blift|\bbreak|\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\btomorrow\b|\btonight\b/i.test(x));
  return { snippet: when || found[0] };
}
