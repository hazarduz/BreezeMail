import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

let server;
let seen = [];
before(async () => {
  server = http.createServer((req, res) => {
    seen.push({ url: req.url, key: req.headers['x-goog-api-key'] });
    if (req.headers['x-goog-api-key'] !== 'good-key') {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } }));
    }
    if (req.url.startsWith('/models?')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ models: [
        { name: 'models/gemini-2.5-pro', displayName: 'Gemini 2.5 Pro', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.0-flash', displayName: 'Gemini 3 Flash', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-3.5-flash-preview-09-2026', displayName: 'Gemini 3.5 Flash Preview', supportedGenerationMethods: ['generateContent'] },
        { name: 'models/gemini-embedding-001', displayName: 'Embedding', supportedGenerationMethods: ['embedContent'] },
        { name: 'models/gemini-3.0-flash-image', displayName: 'Image', supportedGenerationMethods: ['generateContent'] },
      ] }));
    }
    if (req.url.includes('quota')) {
      res.writeHead(429, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { code: 429, message: 'Quota exceeded', status: 'RESOURCE_EXHAUSTED' } }));
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const j = JSON.parse(body);
      assert.ok(j.systemInstruction.parts[0].text.includes('ghost-writing'));
      res.writeHead(200, { 'Content-Type': 'text/event-stream' });
      const chunk = (parts, extra = {}) => `data: ${JSON.stringify({ candidates: [{ content: { role: 'model', parts }, ...extra }] })}\r\n\r\n`;
      res.write(chunk([{ text: 'thinking…', thought: true }]));
      res.write(chunk([{ text: '# Star Drifters Lands in March\n\n' }]));
      res.end(chunk([{ text: 'Cracking news, this.' }], { finishReason: 'STOP' }));
    });
  });
  await new Promise((r) => server.listen(0, r));
  process.env.GEMINI_API_BASE = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const mail = { category: 'press', fromName: 'PR', fromEmail: 'pr@x.com', subject: 'Star Drifters', date: '2026-12-01', bodyText: 'It launches in March.' };
const settings = { authorName: 'Martin Hosking', siteName: 'Controller Nerds', styleSamples: [], geminiModel: '' };

test('lists text models, newest stable Flash first', async () => {
  const { listModels } = await import('../server/gemini.js');
  const models = await listModels('good-key');
  assert.deepEqual(models.map((m) => m.id), ['gemini-3.0-flash', 'gemini-2.5-pro', 'gemini-3.5-flash-preview-09-2026']);
});

test('streams an article and skips thought parts', async () => {
  const { writeArticle } = await import('../server/writer.js');
  const updates = [];
  const { text } = await writeArticle({ settings: { ...settings, aiProvider: 'gemini' }, getSecret: (n) => (n === 'gemini' ? 'good-key' : ''), mail, onText: (t) => updates.push(t) });
  assert.equal(text, '# Star Drifters Lands in March\n\nCracking news, this.');
  assert.ok(!text.includes('thinking'));
  assert.ok(seen.some((s) => s.url.startsWith('/models/gemini-3.0-flash:streamGenerateContent?alt=sse')));
  assert.ok(updates.length >= 2);
});

test('friendly errors for bad keys and quota', async () => {
  const { writeArticle } = await import('../server/writer.js');
  const { streamGemini } = await import('../server/gemini.js');
  const as = (key) => (n) => (n === 'gemini' ? key : '');
  await assert.rejects(writeArticle({ settings: { ...settings, aiProvider: 'gemini', geminiModel: 'gemini-3.0-flash' }, getSecret: as('bad-key'), mail }), /Gemini API key was rejected/);
  await assert.rejects(streamGemini({ key: 'good-key', model: 'quota', system: 'ghost-writing', user: 'x' }), (e) => /free limit is used up/.test(e.message) && e.retryable);
  // A model out of free quota: moves on to the next free model by itself.
  const r = await writeArticle({ settings: { ...settings, aiProvider: 'gemini', aiModels: { gemini: 'quota' } }, getSecret: as('good-key'), mail });
  assert.equal(r.model, 'gemini-3.0-flash');
});
