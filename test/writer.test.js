import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

// A Gemini where every model is "busy", and an OpenAI-compatible server (the
// "custom" writer) that works, to check BreezeMail switches models, then writers.
let gemini;
let compat;
const geminiCalls = [];
const compatCalls = [];
let writer;
let compatMode = 'ok';

before(async () => {
  gemini = http.createServer((req, res) => {
    if (req.url.startsWith('/models?')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ models: [
        { name: 'models/gemini-2.5-pro', displayName: 'Pro', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.0-flash', displayName: 'Flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.0-flash-lite', displayName: 'Flash Lite', supportedGenerationMethods: ['generateContent'] },
      ] }));
    }
    geminiCalls.push(req.url.split('?')[0].replace('/models/', '').replace(':streamGenerateContent', ''));
    res.writeHead(503, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: { code: 503, message: 'This model is currently experiencing high demand.', status: 'UNAVAILABLE' } }));
  });
  compat = http.createServer((req, res) => {
    if (req.url === '/v1/models') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ data: [{ id: 'tiny-1b' }, { id: 'whisper-large' }, { id: 'llama-3.3-70b' }] }));
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const j = JSON.parse(body);
      compatCalls.push({ model: j.model, auth: req.headers.authorization });
      if (compatMode === 'limit') {
        res.writeHead(429, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ error: { message: 'Rate limit reached' } }));
      }
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const d = (content) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;
      res.write(d('<think>hmm, what angle'));
      res.write(d('?</think>\n# Star Drifters Lands in March\n\n'));
      res.write(d('Cracking news, this.'));
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => gemini.listen(0, r));
  await new Promise((r) => compat.listen(0, r));
  process.env.GEMINI_API_BASE = `http://127.0.0.1:${gemini.address().port}`;
  process.env.BREEZEMAIL_RETRY_MS = '0';
  writer = await import('../server/writer.js');
});
after(() => { gemini.close(); compat.close(); });

const mail = { category: 'press', fromName: 'PR', fromEmail: 'pr@example.com', subject: 'Star Drifters', date: '2026-12-01', bodyText: 'Out in March.' };
const base = { authorName: 'Martin Hosking', siteName: 'Controller Nerds', styleSamples: [], styleNotes: '' };
const secrets = { gemini: 'g-key', custom: 'c-key' };
const getSecret = (n) => secrets[n] || '';

test('lists only chat models from an OpenAI-compatible server, best first', async () => {
  const s = { ...base, aiBaseUrls: { custom: `http://127.0.0.1:${compat.address().port}/v1` } };
  const models = await writer.listProviderModels('custom', { key: 'c-key', baseUrl: s.aiBaseUrls.custom });
  assert.deepEqual(models.map((m) => m.id), ['llama-3.3-70b', 'tiny-1b']);
});

test('busy Gemini: retries, tries other free models (not Pro), then the backup writer', async () => {
  compatMode = 'ok';
  const notes = [];
  const texts = [];
  const settings = { ...base, aiProvider: 'gemini', aiBackup: 'custom', aiModels: { custom: 'llama-3.3-70b' }, aiBaseUrls: { custom: `http://127.0.0.1:${compat.address().port}/v1` } };
  const r = await writer.writeArticle({ settings, getSecret, mail, onText: (t) => texts.push(t), onNote: (n) => notes.push(n) });
  assert.equal(r.provider, 'custom');
  assert.equal(r.model, 'llama-3.3-70b');
  assert.equal(r.text, '# Star Drifters Lands in March\n\nCracking news, this.');
  assert.ok(!texts.some((t) => t.includes('think')), 'reasoning is hidden');
  assert.deepEqual(geminiCalls, ['gemini-3.0-flash', 'gemini-3.0-flash', 'gemini-3.0-flash-lite', 'gemini-3.0-flash-lite']);
  assert.equal(compatCalls.at(-1).auth, 'Bearer c-key');
  assert.ok(notes.some((n) => /backup writer/.test(n)));
});

test('no backup writer: a friendly error with a tip', async () => {
  const settings = { ...base, aiProvider: 'gemini', aiBackup: '' };
  await assert.rejects(writer.writeArticle({ settings, getSecret, mail }), (e) => e.userFacing && /busy/.test(e.message) && /backup writer/.test(e.message));
});

test('both writers out of quota: says so for each', async () => {
  compatMode = 'limit';
  const settings = { ...base, aiProvider: 'gemini', aiBackup: 'custom', aiModels: { custom: 'llama-3.3-70b' }, aiBaseUrls: { custom: `http://127.0.0.1:${compat.address().port}/v1` } };
  await assert.rejects(writer.writeArticle({ settings, getSecret, mail }), /busy.*backup writer failed too.*limit/s);
});

test('a writer that is not set up is reported, and a backup that is not set up is skipped', async () => {
  assert.equal(writer.aiProvider({ ...base, aiProvider: 'groq' }, getSecret).missing, 'Add your Groq API key in Settings → AI writer first.');
  assert.equal(writer.aiProvider({ ...base, aiProvider: 'ollama' }, getSecret).missing, '');
  assert.equal(writer.providerReady('custom', { aiBaseUrls: {} }, getSecret), false);
});
