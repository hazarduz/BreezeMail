import Anthropic from '@anthropic-ai/sdk';
import { resolveModel, streamGemini } from './gemini.js';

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

export function systemPrompt(s) {
  const lines = [
    `You are ghost-writing for ${s.authorName}, who writes for ${s.siteName}, a UK video games website.`,
    `You turn PR emails (press releases, review code notices, demo announcements, event invites) into a draft post that ${s.authorName} will lightly edit and publish under their own name.`,
    '',
    'How the writing should feel:',
    '- Like a real person who loves games wrote it, not a press release and not an AI. Warm, a bit cheeky, opinionated where the facts allow it, conversational.',
    '- British English spelling and idiom (colour, favourite, "cracking", "a fair few"), used naturally, not as a parody.',
    `- Mix short punchy sentences with longer ones. Use contractions. First person ("I", "we here at ${s.siteName}") where it fits the samples.`,
    '- Rewrite the PR language in your own words. Quote the press release only when a quote is genuinely good, and attribute it.',
    '- Never invent facts: prices, dates, platforms, features and names must come from the email. If something important is missing, leave it out rather than guess.',
    `- Never claim ${s.authorName} has played or seen something unless the email says so. Where personal hands-on impressions would naturally go, leave a short bracketed note such as [${s.authorName.split(' ')[0]}: add your first impressions here].`,
    '- Avoid tell-tale AI phrasing: no "in the ever-evolving world of", "delve", "testament to", "tapestry", "embark", "whether you\'re a seasoned veteran or a newcomer", "buckle up", "game-changer", "in conclusion", "overall,". Avoid stacks of three adjectives, avoid em dashes (use commas, full stops or brackets instead), and avoid ending on a rhetorical question unless the samples do it.',
    '- No hashtags, no emoji, no bullet-point listicles unless the content truly is a list (e.g. platforms or specs).',
    '',
    'Format: Markdown. First line is the headline as "# Headline" (punchy, not clickbait, title case like the samples). Then the post body, typically 300 to 650 words. Finish with a short line on platforms / release date / where to find out more if the email gives them.',
  ];
  if (s.styleNotes?.trim()) lines.push('', `Extra style notes from ${s.authorName}:`, s.styleNotes.trim());
  if (s.styleSamples?.length) {
    lines.push('', `Here are real posts by ${s.authorName}. Match their voice, rhythm, structure, humour and typical length closely. Do not copy sentences from them.`);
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
  return `${ANGLES[mail.category] || ANGLES.other}\n\n<email>\nFrom: ${mail.fromName} <${mail.fromEmail}>\nSubject: ${mail.subject}\nDate: ${mail.date}\n\n${email}\n</email>\n\nWrite the post now. Output only the Markdown post.`;
}

/** The provider the writer will use, and whether its key is set. */
export function aiProvider(settings, getSecret) {
  const provider = settings.aiProvider === 'anthropic' ? 'anthropic' : 'gemini';
  const key = getSecret(provider);
  const label = provider === 'anthropic' ? 'Anthropic (Claude)' : 'Google Gemini';
  return { provider, key, missing: key ? '' : `Add your ${label} API key in Settings → AI writer first.` };
}

/**
 * Streams a draft article for `mail` with the chosen provider. Calls
 * onText(fullTextSoFar) as text arrives and returns the full Markdown.
 */
export async function writeArticle({ provider, apiKey, settings, mail, onText }) {
  if (provider === 'gemini') {
    const model = await resolveModel(apiKey, settings.geminiModel);
    return streamGemini({ key: apiKey, model, system: systemPrompt(settings), user: userPrompt(mail), onText });
  }
  return writeWithClaude({ apiKey, settings, mail, onText });
}

/** Claude, via the official Anthropic SDK with server-side refusal fallbacks enabled. */
async function writeWithClaude({ apiKey, settings, mail, onText }) {
  const client = new Anthropic({ apiKey });
  let text = '';
  try {
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'high' },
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
    if (err instanceof Anthropic.AuthenticationError) throw new Error('Your Anthropic API key was rejected. Check it in Settings.');
    if (err instanceof Anthropic.RateLimitError) throw new Error('Rate limited by the Claude API. Try again in a minute.');
    if (err instanceof Anthropic.APIConnectionError) throw new Error('Could not reach the Claude API.');
    if (err instanceof Anthropic.APIError) throw new Error(`Claude API error ${err.status ?? ''}: ${err.message}`);
    throw err;
  }
}
