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

// ---------- sentence length (readability) ----------
/** Splits prose into sentences: after . ! ? or … when the next one starts with a capital, digit, quote or bracket. */
export function splitSentences(text) {
  return String(text).split(/(?<=[.!?…]["'’”)\]]*)\s+(?=["'‘“(\[]?[A-Z0-9])/).filter((x) => x.trim());
}
/** Words a reader sees: link targets, markup and "[Name: …]" notes don't count. */
export function countWords(sentence) {
  const plain = String(sentence)
    .replace(/\[([^\]]+)\]\((https?:[^)]+)\)/g, '$1')
    .replace(/\[[A-Z][a-z]+:[^\]]+\]/g, '')
    .replace(/[*_`]/g, '');
  return (plain.match(/[\p{L}\p{N}][\p{L}\p{N}'’.\-]*/gu) || []).length;
}
const proseBlocks = (md) => md.replace(/\r/g, '').split(/\n\s*\n/).flatMap((block) => {
  const lines = block.split('\n').filter((l) => l.trim() && !/^#{1,6}\s/.test(l) && !/^(-{3,}|\*{3,})$/.test(l.trim()));
  // List items are separate blocks; ordinary lines join into one paragraph.
  const items = [];
  for (const l of lines) {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)]|>)\s?(.*)$/);
    if (m || !items.length) items.push(m ? m[1] : l.trim());
    else items[items.length - 1] += ` ${l.trim()}`;
  }
  return items;
});
/** Sentences over the limit: [{ sentence, words }]. */
export function longSentences(md = '', max = 20) {
  return proseBlocks(md).flatMap(splitSentences).map((sentence) => ({ sentence: sentence.trim(), words: countWords(sentence) })).filter((x) => x.words > max);
}
// Marks long sentences in a paragraph, unless splitting would cut through bold text or a link.
function inlineFlagged(text, max) {
  if (!max) return inline(text);
  const parts = splitSentences(text);
  const balanced = (p) => (p.match(/\*\*/g) || []).length % 2 === 0 && (p.match(/\[/g) || []).length === (p.match(/\]/g) || []).length;
  const flag = (p, title) => `<span class="long-sentence" title="${title}">${inline(p)}</span>`;
  if (!parts.every(balanced)) return parts.some((p) => countWords(p) > max) ? flag(text, `This has a sentence over ${max} words`) : inline(text);
  return parts.map((p) => (countWords(p) > max ? flag(p, `${countWords(p)} words: try splitting this sentence`) : inline(p))).join(' ');
}

/** Markdown → HTML. With { flagLongOver: 20 }, sentences over that many words are highlighted. */
export function renderMarkdown(md = '', { flagLongOver = 0 } = {}) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let para = [];
  let list = null;
  const flushPara = () => { if (para.length) { out.push(`<p>${inlineFlagged(para.join(' '), flagLongOver)}</p>`); para = []; } };
  const flushList = () => { if (list) { out.push(`<${list.type}>${list.items.map((i) => `<li>${inlineFlagged(i, flagLongOver)}</li>`).join('')}</${list.type}>`); list = null; } };
  for (const raw of lines) {
    const line = raw.trimEnd();
    let m;
    if (!line.trim()) { flushPara(); flushList(); continue; }
    if ((m = line.match(/^(#{1,4})\s+(.*)$/))) { flushPara(); flushList(); const n = Math.min(4, m[1].length + 1); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if ((m = line.match(/^\s*[-*•]\s+(.*)$/))) { flushPara(); if (list?.type !== 'ul') { flushList(); list = { type: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^\s*\d+[.)]\s+(.*)$/))) { flushPara(); if (list?.type !== 'ol') { flushList(); list = { type: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = line.match(/^>\s?(.*)$/))) { flushPara(); flushList(); out.push(`<blockquote>${inlineFlagged(m[1], flagLongOver)}</blockquote>`); continue; }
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
