// Google Gemini (free tier friendly) via the Gemini API's REST endpoints.
// Google renames and retires models often, so instead of hard-coding one we ask
// the API which models this key can use and pick the newest stable Flash model.
const BASE = process.env.GEMINI_API_BASE || 'https://generativelanguage.googleapis.com/v1beta';

// Models that can't write articles (embeddings, speech, images, live audio, robotics...).
const NOT_TEXT = /embed|image|tts|audio|live|vision|robotics|computer-use|aqa|learnlm|banana|veo|imagen/i;

export class GeminiError extends Error {
  userFacing = true; // already a friendly message: show as-is
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.retryable = retryable; // busy or out of free quota: worth trying another model or service
  }
}

async function apiError(res) {
  let msg = '';
  let status = '';
  try {
    const j = await res.json();
    msg = j.error?.message || '';
    status = j.error?.status || '';
  } catch { /* not JSON */ }
  if (res.status === 429 || status === 'RESOURCE_EXHAUSTED') {
    return new GeminiError("Gemini's free limit is used up for now (it resets daily, at midnight Pacific time).", { retryable: true });
  }
  if (res.status >= 500 || status === 'UNAVAILABLE' || /overloaded|high demand/i.test(msg)) {
    return new GeminiError('Gemini is very busy right now (Google\'s free models get overloaded at peak times).', { retryable: true });
  }
  if (/api key/i.test(msg) || res.status === 401 || res.status === 403 || status === 'PERMISSION_DENIED' || status === 'UNAUTHENTICATED') {
    return new GeminiError(`Your Gemini API key was rejected. Check it in Settings → AI writer. (${msg || res.status})`);
  }
  if (/location is not supported/i.test(msg)) return new GeminiError("Google doesn't offer the Gemini API in your server's region.");
  if (res.status === 404) return new GeminiError(`That Gemini model isn't available any more. Choose another in Settings → AI writer. (${msg})`);
  return new GeminiError(`Gemini API error ${res.status}: ${msg || res.statusText}`);
}

async function request(path, key, init = {}) {
  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      headers: { 'x-goog-api-key': key, 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
  } catch (e) {
    throw new GeminiError(`Could not reach the Gemini API (${e.cause?.code || e.message}).`, { retryable: true });
  }
  if (!res.ok) throw await apiError(res);
  return res;
}

const modelCache = new Map();

/** Text models this key can use: [{ id, name }], best first. */
export async function listModels(key) {
  const hit = modelCache.get(key);
  if (hit && Date.now() - hit.at < 60 * 60 * 1000) return hit.models;
  const out = [];
  let pageToken = '';
  do {
    const res = await request(`/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`, key);
    const j = await res.json();
    for (const m of j.models || []) {
      const id = String(m.name || '').replace(/^models\//, '');
      if (!id.startsWith('gemini') || NOT_TEXT.test(id)) continue;
      if (!(m.supportedGenerationMethods || []).includes('generateContent')) continue;
      out.push({ id, name: m.displayName || id });
    }
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  const models = rankModels(out);
  modelCache.set(key, { at: Date.now(), models });
  return models;
}

const versionOf = (id) => Number((id.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
const unstable = (id) => /preview|exp|\d{2}-\d{2}$|-\d{3}$/.test(id);

/** Sort so the best free-tier writing model comes first: the "flash-latest" alias,
 *  then the newest stable Flash, then other stable models, then previews. */
export function rankModels(models) {
  const score = ({ id }) => {
    if (id === 'gemini-flash-latest') return 1e6;
    let s = versionOf(id) * 100;
    if (/flash/.test(id) && !/lite/.test(id)) s += 50;
    else if (/lite/.test(id)) s += 20;
    else if (/pro/.test(id)) s += 10; // Pro often isn't on the free tier
    if (/-latest$/.test(id)) s += 5;
    if (unstable(id)) s -= 1000;
    return s;
  };
  return [...models].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id));
}

export async function resolveModel(key, chosen) {
  if (chosen) return chosen;
  const models = await listModels(key);
  if (!models.length) throw new GeminiError('This Gemini API key has no text models available.');
  return models[0].id;
}

/** Streams text from Gemini. Calls onText(fullTextSoFar). Returns the full text. */
export async function streamGemini({ key, model, system, user, onText }) {
  const res = await request(`/models/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`, key, {
    method: 'POST',
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 1 },
      // Game press releases talk about guns, monsters and gore all the time; only block the truly extreme.
      safetySettings: ['HARM_CATEGORY_HARASSMENT', 'HARM_CATEGORY_HATE_SPEECH', 'HARM_CATEGORY_SEXUALLY_EXPLICIT', 'HARM_CATEGORY_DANGEROUS_CONTENT']
        .map((category) => ({ category, threshold: 'BLOCK_ONLY_HIGH' })),
    }),
  });

  let text = '';
  let finish = '';
  let blocked = '';
  const handle = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload) return;
    const j = JSON.parse(payload);
    if (j.error) {
      const busy = j.error.code === 429 || j.error.code >= 500 || /UNAVAILABLE|RESOURCE_EXHAUSTED/.test(j.error.status || '');
      throw new GeminiError(busy ? 'Gemini is very busy right now.' : `Gemini API error: ${j.error.message || j.error.status}`, { retryable: busy });
    }
    if (j.promptFeedback?.blockReason) blocked = j.promptFeedback.blockReason;
    const c = j.candidates?.[0];
    if (c?.finishReason) finish = c.finishReason;
    for (const p of c?.content?.parts || []) {
      if (p.thought || typeof p.text !== 'string') continue;
      text += p.text;
    }
    onText?.(text);
  };

  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      handle(buf.slice(0, i).replace(/\r$/, ''));
      buf = buf.slice(i + 1);
    }
  }
  if (buf.trim()) handle(buf.trim());

  if (blocked) throw new GeminiError(`Gemini refused this email (${blocked}). Try regenerating, or switch to Claude for this one.`);
  if (!text.trim() && ['SAFETY', 'PROHIBITED_CONTENT', 'BLOCKLIST', 'RECITATION', 'SPII'].includes(finish)) {
    throw new GeminiError(`Gemini stopped without writing anything (${finish}). Try regenerating.`);
  }
  if (!text.trim()) throw new GeminiError('Gemini returned an empty response.');
  return text;
}
