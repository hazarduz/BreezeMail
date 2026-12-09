import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { discoverSite, checkDraftKey, sendDraft } from '../server/wordpress.js';

// A pretend site with the email drafts plugin and app passwords switched off.
// `plain` only answers ?rest_route=; `stripped` drops the Authorization header like some proxies do.
const KEY = `cnk_${'a1B2'.repeat(16)}`;
const drafts = [];
const seen = [];
let fails = 0;
let server;
let port;

function plugin(req, res, route, body, site) {
  const json = (status, j) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (route === '/' || route === '') return json(200, { name: 'Test Site', home: `https://127.0.0.1/${site}`, namespaces: ['wp/v2', 'cn/v1', 'wordfence/v1'], authentication: {} });
  if (!route.startsWith('/cn/v1/')) return json(404, { code: 'rest_no_route', message: 'No route was found matching the URL and request method.', data: { status: 404 } });
  const auth = site === 'stripped' ? '' : req.headers.authorization;
  const key = auth?.replace(/^Bearer /, '') || req.headers['x-cn-key'];
  seen.push({ route, app: req.headers['x-cn-app'], auth: !!auth });
  if (!key) return json(401, { code: 'cn_ed_no_key', message: 'No mail app key was sent.', data: { status: 401 } });
  if (key !== KEY) { fails++; return json(401, { code: 'cn_ed_bad_key', message: 'That mail app key is wrong or has been revoked.', data: { status: 401 } }); }
  if (req.headers['x-cn-app'] !== 'breezemail') return json(403, { code: 'cn_ed_wrong_app', message: 'This key was made for a different app.', data: { status: 403 } });
  if (route === '/cn/v1/check') return json(200, { ok: true, user: 'Martin Hosking', site: 'Test Site' });
  if (route === '/cn/v1/draft') {
    const b = JSON.parse(body || '{}');
    if (!b.title) return json(400, { code: 'cn_ed_no_title', message: 'The draft needs a title.', data: { status: 400 } });
    const id = 1234 + drafts.length;
    drafts.push({ id, ...b, type: req.headers['content-type'] });
    return json(201, { id, title: b.title, status: 'draft', edit_url: `https://127.0.0.1/${site}/wp-admin/post.php?post=${id}&action=edit` });
  }
  return json(404, { code: 'rest_no_route' });
}

before(async () => {
  server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const u = new URL(req.url, 'http://x');
      let m;
      if ((m = u.pathname.match(/^\/(pretty|stripped|nodrafts)\/wp-json(\/.*)$/))) {
        if (m[1] === 'nodrafts' && m[2].startsWith('/cn/')) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"code":"rest_no_route","message":"No route"}'); }
        return plugin(req, res, m[2], body, m[1]);
      }
      if (u.pathname === '/plain/' && u.searchParams.get('rest_route')) return plugin(req, res, u.searchParams.get('rest_route'), body, 'plain');
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('<html>Not found</html>');
    });
  });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
after(() => server.close());

const conn = (site, extra = {}) => ({ url: `http://127.0.0.1:${port}/${site}`, key: KEY, appId: 'breezemail', ...extra });

test('discovery notices the email drafts plugin, even with app passwords off', async () => {
  const d = await discoverSite(`http://127.0.0.1:${port}/pretty`);
  assert.equal(d.disabled, true);
  assert.equal(d.draftKeys, true);
});

test('checks a key with pretty and plain permalinks, and when Authorization is stripped', async () => {
  assert.deepEqual(await checkDraftKey(conn('pretty')), { name: 'Martin Hosking', siteName: 'Test Site', site: `http://127.0.0.1:${port}/pretty`, draftsOnly: true });
  assert.equal((await checkDraftKey(conn('plain'))).name, 'Martin Hosking');
  assert.equal((await checkDraftKey(conn('stripped'))).name, 'Martin Hosking');
  assert.ok(seen.every((s) => s.app === 'breezemail'));
});

test("wrong keys and app IDs are explained and never retried", async () => {
  const before = fails;
  await assert.rejects(checkDraftKey(conn('pretty', { key: `cnk_${'z'.repeat(64)}` })), (e) => e.userFacing && e.status === 401 && /wrong or has been revoked/.test(e.message) && /Mail app key/.test(e.message));
  assert.equal(fails - before, 1, 'one attempt only, so the app never locks itself out');
  await assert.rejects(checkDraftKey(conn('pretty', { appId: 'other.app' })), (e) => e.status === 403 && /App ID/.test(e.message));
  await assert.rejects(checkDraftKey(conn('nodrafts')), (e) => /doesn't have the email drafts plugin/.test(e.message));
});

test('makes a draft with the email as its source', async () => {
  const r = await sendDraft(conn('pretty'), {
    title: '  Terrible Lizards demo\n out now  ',
    content: '<p>Hello</p>',
    source: { from: 'PR Person <pr@example.com>', subject: 'Terrible Lizards: demo out now', date: '2026-12-09T10:00:00Z' },
  });
  assert.equal(r.status, 'draft');
  assert.match(r.editLink, /post=1234&action=edit$/);
  const d = drafts.at(-1);
  assert.equal(d.title, 'Terrible Lizards demo out now');
  assert.equal(d.type, 'application/json');
  assert.deepEqual(d.source, { from: 'PR Person <pr@example.com>', subject: 'Terrible Lizards: demo out now', date: '2026-12-09T10:00:00Z' });
  await assert.rejects(sendDraft(conn('pretty'), { title: 'Big', content: 'x'.repeat(500_001) }), (e) => e.status === 413);
});
