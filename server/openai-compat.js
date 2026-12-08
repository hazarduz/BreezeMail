// AI services that speak the widely used OpenAI-style chat API: free cloud tiers
// (Groq, OpenRouter, Cerebras, Mistral), Ollama running on your own server, or
// any other compatible endpoint. Model line-ups change often, so models are
// listed live from each service rather than hard-coded.

export const COMPAT_PROVIDERS = {
  groq: {
    name: 'Groq', tag: 'Free', baseUrl: 'https://api.groq.com/openai/v1', keyUrl: 'https://console.groq.com/keys',
    about: 'Very fast, with a generous free daily allowance. Sign up with a Google or GitHub account; no card needed.',
  },
  openrouter: {
    name: 'OpenRouter', tag: 'Free', baseUrl: 'https://openrouter.ai/api/v1', keyUrl: 'https://openrouter.ai/keys',
    about: "One key for many models; BreezeMail only offers its free models (the ones ending in “:free”). Free models have a small daily cap, and some providers may use what you send for training.",
    onlyFree: true,
  },
  cerebras: {
    name: 'Cerebras', tag: 'Free', baseUrl: 'https://api.cerebras.ai/v1', keyUrl: 'https://cloud.cerebras.ai',
    about: 'Very fast, with a large free daily token allowance.',
  },
  mistral: {
    name: 'Mistral', tag: 'Free', baseUrl: 'https://api.mistral.ai/v1', keyUrl: 'https://console.mistral.ai/api-keys',
    about: "Mistral's free “Experiment” plan. Requests on the free plan may be used to improve Mistral's models.",
  },
  ollama: {
    name: 'Ollama (on your server)', tag: 'Your server', baseUrl: 'http://ollama:11434/v1', keyUrl: null, noKey: true, editableUrl: true,
    about: 'Runs an AI model on your own server: free, private and never busy. Add the Ollama container to your stack (see the README), then download a model below. Small models run on any server but are slower and write less well than the cloud ones.',
  },
  custom: {
    name: 'Other (OpenAI-compatible)', tag: 'Other', baseUrl: '', keyUrl: null, optionalKey: true, editableUrl: true,
    about: 'Any service with an OpenAI-compatible API, such as LM Studio or LocalAI. Enter its base URL (ending in /v1).',
  },
};

export class CompatError extends Error {
  userFacing = true;
  constructor(message, { retryable = false } = {}) {
    super(message);
    this.retryable = retryable;
  }
}

const NOT_CHAT = /whisper|tts|transcri|embed|moderation|guard|rerank|playai|orpheus|speech|audio|image|vision-preview|dall-e|ocr/i;

function baseFor(provider, baseUrl) {
  const p = COMPAT_PROVIDERS[provider];
  const url = String((p?.editableUrl && baseUrl) || p?.baseUrl || '').trim().replace(/\/+$/, '');
  if (!url) throw new CompatError('Enter the base URL of your AI service in Settings → AI writer.');
  return url;
}

async function request(provider, { key, baseUrl }, path, init = {}) {
  const p = COMPAT_PROVIDERS[provider];
  const url = `${baseFor(provider, baseUrl)}${path}`;
  const headers = { 'Content-Type': 'application/json', ...(init.headers || {}) };
  if (key) headers.Authorization = `Bearer ${key}`;
  if (provider === 'openrouter') headers['X-Title'] = 'BreezeMail';
  let res;
  try {
    res = await fetch(url, { ...init, headers, signal: init.signal || AbortSignal.timeout(provider === 'ollama' || provider === 'custom' ? 30 * 60_000 : 5 * 60_000) });
  } catch (e) {
    const why = e.cause?.code || e.name || e.message;
    throw new CompatError(provider === 'ollama'
      ? `Couldn't reach Ollama at ${baseFor(provider, baseUrl)} (${why}). Is the Ollama container running in your stack?`
      : `Couldn't reach ${p.name} (${why}).`, { retryable: provider !== 'custom' && provider !== 'ollama' });
  }
  if (!res.ok) {
    let msg = '';
    try {
      const j = await res.json();
      msg = j.error?.message || j.message || j.detail || (typeof j.error === 'string' ? j.error : '');
    } catch { /* not JSON */ }
    const name = p.name;
    if (res.status === 401 || res.status === 403) throw new CompatError(`Your ${name} API key was rejected. Check it in Settings → AI writer.${msg ? ` (${msg})` : ''}`);
    if (res.status === 429) throw new CompatError(`${name}'s free limit is used up for now.${msg ? ` (${msg})` : ''}`, { retryable: true });
    if (res.status >= 500) throw new CompatError(`${name} is very busy right now.${msg ? ` (${msg})` : ''}`, { retryable: true });
    if (res.status === 404) throw new CompatError(`${name} doesn't have that model (any more). Choose another in Settings → AI writer.${msg ? ` (${msg})` : ''}`);
    throw new CompatError(`${name} error ${res.status}${msg ? `: ${msg}` : ''}`);
  }
  return res;
}

/** Rough "how good a writer is this likely to be" score, so the default is sensible. */
function score(id) {
  let s = 0;
  const size = Math.max(0, ...[...id.matchAll(/(\d+(?:\.\d+)?)b\b/gi)].map((m) => Number(m[1])));
  s += Math.min(size, 500);
  if (/large|maverick|medium|gpt-oss|qwen3|deepseek-v|llama-?4|llama-3\.3|kimi|glm/i.test(id)) s += 80;
  if (/instant|mini|small|tiny|nano|lite/i.test(id)) s -= 40;
  if (/preview|beta|exp/i.test(id)) s -= 10;
  if (/code|coder|math|reason(?!ing)/i.test(id)) s -= 60;
  return s;
}

const cache = new Map();

/** Chat models available from a service: [{ id, name }], best guess first. */
export async function listCompatModels(provider, { key, baseUrl } = {}) {
  const cacheKey = `${provider}|${baseUrl || ''}|${key || ''}`;
  const hit = cache.get(cacheKey);
  if (hit && Date.now() - hit.at < 30 * 60_000) return hit.models;
  const res = await request(provider, { key, baseUrl }, '/models', { signal: AbortSignal.timeout(20_000) });
  const j = await res.json();
  let models = (j.data || j.models || []).map((m) => ({ id: m.id || m.name, name: m.name && m.name !== m.id ? m.name : m.id }))
    .filter((m) => m.id && !NOT_CHAT.test(m.id));
  if (COMPAT_PROVIDERS[provider]?.onlyFree) models = models.filter((m) => /:free$/.test(m.id));
  models.sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id));
  cache.set(cacheKey, { at: Date.now(), models });
  return models;
}

/** Hides <think>…</think> reasoning that some open models write before the answer. */
export function stripThinking(text) {
  let t = text.replace(/<think>[\s\S]*?<\/think>\s*/g, '');
  const open = t.indexOf('<think>');
  if (open !== -1) t = t.slice(0, open); // still thinking: show nothing of it yet
  return t.trimStart();
}

/** Streams a chat completion. Calls onText(fullTextSoFar). Returns the full text. */
export async function streamCompat(provider, { key, baseUrl, model, system, user, onText }) {
  const res = await request(provider, { key, baseUrl }, '/chat/completions', {
    method: 'POST',
    body: JSON.stringify({
      model,
      stream: true,
      temperature: 0.9,
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
  });
  let raw = '';
  let finish = '';
  const handle = (line) => {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    let j;
    try { j = JSON.parse(payload); } catch { return; }
    if (j.error) {
      const code = Number(j.error.code) || 0;
      throw new CompatError(`${COMPAT_PROVIDERS[provider].name}: ${j.error.message || 'error'}`, { retryable: code === 429 || code >= 500 });
    }
    const c = j.choices?.[0];
    if (c?.finish_reason) finish = c.finish_reason;
    const piece = c?.delta?.content;
    if (typeof piece === 'string' && piece) {
      raw += piece;
      onText?.(stripThinking(raw));
    }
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
  const text = stripThinking(raw).trim();
  if (!text) {
    throw new CompatError(finish === 'content_filter'
      ? `${COMPAT_PROVIDERS[provider].name} refused to write about this email.`
      : `${COMPAT_PROVIDERS[provider].name} returned an empty response.`, { retryable: true });
  }
  return text;
}

/** Ollama only: downloads a model onto your server (e.g. "llama3.2:3b"). */
export async function pullOllamaModel(baseUrl, name, onProgress) {
  const root = baseFor('ollama', baseUrl).replace(/\/v1$/, '');
  let res;
  try {
    res = await fetch(`${root}/api/pull`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, stream: true }) });
  } catch (e) {
    throw new CompatError(`Couldn't reach Ollama at ${root} (${e.cause?.code || e.message}). Is the Ollama container running in your stack?`);
  }
  if (!res.ok) throw new CompatError(`Ollama couldn't download ${name} (${res.status}: ${(await res.text()).slice(0, 200)}).`);
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of res.body) {
    buf += decoder.decode(chunk, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) !== -1) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let j;
      try { j = JSON.parse(line); } catch { continue; }
      if (j.error) throw new CompatError(`Ollama couldn't download ${name}: ${j.error}`);
      if (j.total && j.completed) onProgress?.(`${j.status} ${Math.round((j.completed / j.total) * 100)}%`);
      else if (j.status) onProgress?.(j.status);
    }
  }
  cache.clear();
}
