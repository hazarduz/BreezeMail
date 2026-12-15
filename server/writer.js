import Anthropic from '@anthropic-ai/sdk';
import { listModels as listGeminiModels, streamGemini } from './gemini.js';
import { COMPAT_PROVIDERS, listCompatModels, streamCompat } from './openai-compat.js';

export const MODEL = 'claude-opus-5-5';

const ANGLES = {
  review: 'This email delivers or offers review code. Write a news/preview style post about the game itself (what it is, who makes it, when and where it launches), mentioning that a full review is on the way. Do not review it.',
  demo: 'This email is about a demo or playtest. Write a post letting readers know they can try it, what it contains and how to get it, with a bracketed placeholder for hands-on impressions.',
  press: 'This is a press release / announcement. Write it up as a news story.',
  event: 'This is an event or interview invite. Write a short preview piece about what is being shown, not about the invite itself.',
  request: 'A developer is asking for coverage. Write a friendly "one to watch" spotlight on the game.',
  newsletter: 'This is a newsletter. Pick the single most newsworthy item in it and write that up as a news story.',
  sale: 'This is about a sale or promotion. Write a short deals post.',
  other: 'Write it up as a news story if there is a story here.',
};

/** Readability checkers (e.g. Yoast) flag sentences over 20 words. */
export const SENTENCE_LIMIT = 20;

export function systemPrompt(settings) {
  const s = { ...settings, authorName: settings.authorName?.trim() || 'a games writer', siteName: settings.siteName?.trim() || 'their website' };
  const first = settings.authorName?.trim().split(' ')[0] || 'Author';
  const lines = [
    `You are ghost-writing for ${s.authorName}, who writes for ${s.siteName}, a UK video games website.`,
    `You turn PR emails (press releases, review code notices, demo announcements, event invites) into a draft post that ${s.authorName} will lightly edit and publish under their own name.`,
    '',
    'How the writing should feel:',
    '- Like a real person who loves games wrote it, not a press release and not an AI. Warm, a bit cheeky, opinionated where the facts allow it, conversational.',
    '- British English spelling and idiom (colour, favourite, "cracking", "a fair few"), used naturally, not as a parody.',
    `- Keep every sentence to ${SENTENCE_LIMIT} words or fewer, for readability. This is a hard rule, and it beats the samples: if a thought needs more words, split it into two sentences rather than chaining clauses with commas, "and" or "which". Vary the rhythm with some very short sentences. Keep paragraphs short too (two to four sentences).`,
    `- Use contractions. First person ("I", "we here at ${s.siteName}") where it fits the samples.`,
    '- Rewrite the PR language in your own words. Quote the press release only when a quote is genuinely good, and attribute it.',
    '- Never invent facts: prices, dates, platforms, features and names must come from the email. If something important is missing, leave it out rather than guess.',
    `- Never claim ${s.authorName} has played or seen something unless the email says so. Where personal hands-on impressions would naturally go, leave a short bracketed note such as [${first}: add your first impressions here].`,
    '- Avoid tell-tale AI phrasing: no "in the ever-evolving world of", "delve", "testament to", "tapestry", "embark", "whether you\'re a seasoned veteran or a newcomer", "buckle up", "game-changer", "in conclusion", "overall,". Avoid stacks of three adjectives, avoid em dashes (use commas, full stops or brackets instead), and avoid ending on a rhetorical question unless the samples do it.',
    '- No hashtags, no emoji, no bullet-point listicles unless the content truly is a list (e.g. platforms or specs).',
    '',
    'Format: Markdown. First line is the headline as "# Headline" (punchy, not clickbait, title case like the samples). Then the post body, typically 300 to 650 words. Finish with a short line on platforms / release date / where to find out more if the email gives them.',
  ];
  if (s.styleNotes?.trim()) lines.push('', `Extra style notes from ${s.authorName}:`, s.styleNotes.trim());
  if (s.styleSamples?.length) {
    lines.push('', `Here are real posts by ${s.authorName}. Match their voice, structure, humour and typical length closely, but keep to the ${SENTENCE_LIMIT}-word sentence limit even where they don't. Do not copy sentences from them.`);
    s.styleSamples.forEach((p, i) => lines.push(`<sample_post index="${i + 1}">`, p, '</sample_post>'));
  }
  return lines.join('\n');
}

export function splitTitle(md) {
  const lines = md.trimStart().split('\n');
  if (lines[0]?.startsWith('#')) return { title: lines[0].replace(/^#+\s*/, '').trim(), body: lines.slice(1).join('\n').trim() };
  return { title: '', body: md.trim() };
}

export function userPrompt(mail) {
  const email = (mail.bodyText || '').slice(0, 40000);
  return `${ANGLES[mail.category] || ANGLES.other}\n\n<email>\nFrom: ${mail.fromName} <${mail.fromEmail}>\nSubject: ${mail.subject}\nDate: ${mail.date}\n\n${email}\n</email>\n\nWrite the post now. Remember: no sentence longer than ${SENTENCE_LIMIT} words. Output only the Markdown post.`;
}

/** Every AI writer BreezeMail can use. */
export const PROVIDERS = {
  gemini: { name: 'Google Gemini', tag: 'Free', keyUrl: 'https://aistudio.google.com/apikey',
    about: "Free within Google's daily limits, no card needed. Google's free models can get busy at peak times; BreezeMail then switches to another free Gemini model, then to your backup writer. On the free tier Google may use what you send to improve its products." },
  ...COMPAT_PROVIDERS,
  anthropic: { name: 'Claude (Anthropic)', tag: 'Paid', keyUrl: 'https://console.anthropic.com',
    about: "Anthropic's API, billed per use and separate from a Claude.ai subscription. The best at sounding like you." },
};

/** Model chosen for a provider ('' = automatic). Older installs stored Gemini's in geminiModel. */
const chosenModel = (settings, provider) => settings.aiModels?.[provider] || (provider === 'gemini' ? settings.geminiModel : '') || '';

/** Whether a provider has what it needs (a key, or a URL for local ones). */
export function providerReady(provider, settings, getSecret) {
  const p = PROVIDERS[provider];
  if (!p) return false;
  if (p.noKey || p.optionalKey) return provider !== 'custom' || !!settings.aiBaseUrls?.custom;
  return !!getSecret(provider);
}

/** The main writer, or why it can't run yet. */
export function aiProvider(settings, getSecret) {
  const provider = PROVIDERS[settings.aiProvider] ? settings.aiProvider : 'gemini';
  const ready = providerReady(provider, settings, getSecret);
  const p = PROVIDERS[provider];
  return {
    provider, key: getSecret(provider),
    missing: ready ? '' : provider === 'custom' ? 'Enter your AI service\'s URL in Settings → AI writer first.' : `Add your ${p.name} API key in Settings → AI writer first.`,
  };
}

/** Lists models for a provider (Claude uses a fixed model). */
export async function listProviderModels(provider, { key, baseUrl }) {
  if (provider === 'gemini') return listGeminiModels(key);
  if (COMPAT_PROVIDERS[provider]) return listCompatModels(provider, { key, baseUrl });
  return [];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const RETRY_MS = Number(process.env.BREEZEMAIL_RETRY_MS ?? 2500);
const isRetryable = (e) => !!e?.retryable || e?.name === 'TypeError' || /terminated|ECONNRESET|socket hang up|fetch failed/i.test(e?.message || '');

/** Writes with one provider, moving on to its other models when one is busy or out of free quota. */
// A model on your own server reads the whole prompt slowly before writing a word, so give it less to read.
const LOCAL_SAMPLES = 2;
const LOCAL_SAMPLE_CHARS = 2500;
function promptSettings(provider, settings) {
  if (provider !== 'ollama' || !settings.styleSamples?.length) return settings;
  const cut = (p) => (p.length > LOCAL_SAMPLE_CHARS ? `${p.slice(0, LOCAL_SAMPLE_CHARS)}…` : p);
  return { ...settings, styleSamples: settings.styleSamples.slice(0, LOCAL_SAMPLES).map(cut) };
}

async function writeWith(provider, { key, settings, mail, onText, onNote }) {
  const system = systemPrompt(promptSettings(provider, settings));
  const user = userPrompt(mail);
  if (provider === 'anthropic') {
    try {
      return { text: await writeWithClaude({ apiKey: key, settings, mail, onText, fast: settings.aiSpeed === 'fast' }), model: MODEL };
    } catch (e) {
      // Fast mode has its own, smaller rate limit: when it's used up, write at normal speed instead.
      if (settings.aiSpeed !== 'fast' || !e.fastLimited) throw e;
      onNote?.('Fast mode is busy, so Claude is writing this one at normal speed…');
      onText?.('');
      return { text: await writeWithClaude({ apiKey: key, settings, mail, onText, fast: false }), model: MODEL };
    }
  }

  const baseUrl = settings.aiBaseUrls?.[provider];
  const chosen = chosenModel(settings, provider);
  let candidates = [];
  try {
    const all = (await listProviderModels(provider, { key, baseUrl })).map((m) => m.id);
    // Paid-only models (Gemini Pro) are skipped when switching; a chosen model always goes first.
    const auto = provider === 'gemini' ? all.filter((id) => !/pro/.test(id)) : all;
    candidates = [...new Set([chosen, ...auto].filter(Boolean))];
  } catch (e) {
    if (!chosen) throw e;
    candidates = [chosen];
  }
  if (!candidates.length) throw Object.assign(new Error(`${PROVIDERS[provider].name} has no models available for writing.`), { userFacing: true });
  const maxModels = provider === 'ollama' || provider === 'custom' ? 1 : 4;

  let lastErr;
  for (const [i, model] of candidates.slice(0, maxModels).entries()) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        if (i > 0 || attempt > 0) onText?.('');
        const run = provider === 'gemini'
          ? streamGemini({ key, model, system, user, onText })
          : streamCompat(provider, { key, baseUrl, model, system, user, onText });
        return { text: await run, model };
      } catch (e) {
        lastErr = e;
        if (!isRetryable(e)) throw e;
        const busy = /busy/i.test(e.message);
        if (attempt === 0 && busy) { onNote?.(`${PROVIDERS[provider].name} is busy, trying again…`); await sleep(RETRY_MS); continue; }
        if (candidates[i + 1] && i + 1 < maxModels) onNote?.(`${model} is ${busy ? 'busy' : 'out of free quota'}, trying ${candidates[i + 1]}…`);
        break;
      }
    }
  }
  throw lastErr;
}

/**
 * Streams a draft article for `mail`: the main writer first, then the backup
 * writer if the main one is busy or out of free quota. Calls onText(textSoFar)
 * and onNote(statusMessage). Returns { text, provider, model }.
 */
export async function writeArticle({ settings, getSecret, mail, onText, onNote }) {
  const main = aiProvider(settings, getSecret);
  if (main.missing) throw Object.assign(new Error(main.missing), { userFacing: true });
  const order = [main.provider];
  if (settings.aiBackup && settings.aiBackup !== main.provider && providerReady(settings.aiBackup, settings, getSecret)) order.push(settings.aiBackup);

  let firstErr;
  for (const [i, provider] of order.entries()) {
    try {
      if (i > 0) {
        onNote?.(`${PROVIDERS[order[0]].name} is unavailable, so your backup writer (${PROVIDERS[provider].name}) is writing this one…`);
        onText?.('');
      }
      const r = await writeWith(provider, { key: getSecret(provider), settings, mail, onText, onNote });
      return { ...r, provider };
    } catch (e) {
      firstErr ??= e;
      if (!isRetryable(e) || i === order.length - 1) {
        if (i > 0) throw Object.assign(new Error(`${firstErr.message} Your backup writer failed too: ${e.message}`), { userFacing: true });
        const hint = isRetryable(e) && order.length === 1 ? ' Tip: choose a backup writer in Settings → AI writer, and BreezeMail will switch to it automatically next time.' : '';
        throw Object.assign(new Error(`${e.message}${hint}`), { userFacing: true });
      }
    }
  }
  throw firstErr;
}

/** Claude, via the official Anthropic SDK with server-side refusal fallbacks enabled. */
// How long Claude thinks before writing. "quick" is plenty for a news post; "careful" thinks longer.
const EFFORT = { quick: 'medium', fast: 'medium', careful: 'high' };

async function writeWithClaude({ apiKey, settings, mail, onText, fast = false }) {
  const client = new Anthropic({ apiKey });
  let text = '';
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: { effort: EFFORT[settings.aiSpeed] || 'medium' },
      ...(fast ? { speed: 'fast' } : {}),
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system: [{ type: 'text', text: systemPrompt(settings), cache_control: { type: 'ephemeral' } }],
      messages: [{ role: 'user', content: userPrompt(mail) }],
    });
    for await (const event of stream) {
      if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
        text += event.delta.text;
        onText?.(text);
      }
    }
    const final = await stream.finalMessage();
    if (final.stop_reason === 'refusal') {
      throw new Error('Claude declined to write this one. Try changing the topic or email text and regenerate.');
    }
    if (!text.trim()) throw new Error('Claude returned an empty response.');
    return text;
  } catch (err) {
    const fail = (msg, retryable = false) => Object.assign(new Error(msg), { userFacing: true, retryable });
    if (err instanceof Anthropic.AuthenticationError) throw fail('Your Anthropic API key was rejected. Check it in Settings → AI writer.');
    if (err instanceof Anthropic.RateLimitError) throw Object.assign(fail('Rate limited by the Claude API.', true), { fastLimited: fast });
    if (err instanceof Anthropic.APIConnectionError) throw fail('Could not reach the Claude API.', true);
    if (err instanceof Anthropic.APIError) throw fail(`Claude API error ${err.status ?? ''}: ${err.message}`, (err.status ?? 0) >= 500);
    throw err;
  }
}
