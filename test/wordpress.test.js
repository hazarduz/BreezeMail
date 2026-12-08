import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normaliseSiteUrl, discoverSite, testWordPress, listCategories, sendPost, articleHtml, pickFeaturedImage } from '../server/wordpress.js';

// A pretend WordPress. `plain` sites only answer ?rest_route= (plain permalinks).
const calls = [];
const posts = new Map();
let nextId = 100;
let server;
let port;
const GOOD = `Basic ${Buffer.from('martin:abcdabcdabcdabcdabcdabcd').toString('base64')}`;

function wp(req, res, route, body, site) {
  const json = (status, j) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(j)); };
  if (route === '/' || route === '') {
    const home = `http://127.0.0.1:${port}/${site}`;
    return json(200, { name: 'Controller Nerds', home, namespaces: ['wp/v2', ...(site === 'noapp' ? ['wordfence/v1'] : [])], authentication: site === 'noapp' ? {} : { 'application-passwords': { endpoints: { authorization: `${home}/wp-admin/authorize-application.php` } } } });
  }
  if (route === '/wp/v2/types/post') return json(200, { slug: 'post' });
  if (req.headers.authorization !== GOOD) return json(401, { code: 'incorrect_password', message: 'The provided password is an invalid application password.' });
  calls.push({ method: req.method, route, type: req.headers['content-type'], disp: req.headers['content-disposition'], size: body.length });
  if (route.startsWith('/wp/v2/users/me')) return json(200, { name: 'Martin Hosking', capabilities: { edit_posts: true, publish_posts: true } });
  if (route.startsWith('/wp/v2/categories')) return json(200, [{ id: 3, name: 'News &amp; Previews', parent: 0 }, { id: 7, name: 'Reviews', parent: 0 }]);
  if (route === '/wp/v2/media' && req.method === 'POST') return json(201, { id: 55 });
  if (route.startsWith('/wp/v2/media/')) return json(200, { id: 55 });
  let m;
  if (route === '/wp/v2/posts' && req.method === 'POST') {
    const p = { id: nextId++, ...JSON.parse(body) };
    posts.set(p.id, p);
    return json(201, { id: p.id, status: p.status, link: `http://x/?p=${p.id}` });
  }
  if ((m = route.match(/^\/wp\/v2\/posts\/(\d+)$/))) {
    const id = Number(m[1]);
    if (!posts.has(id)) return json(404, { code: 'rest_post_invalid_id', message: 'Invalid post ID.' });
    Object.assign(posts.get(id), JSON.parse(body));
    return json(200, { id, status: posts.get(id).status, link: `http://x/?p=${id}` });
  }
  return json(404, { code: 'rest_no_route' });
}

before(async () => {
  server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const u = new URL(req.url, 'http://x');
      let m;
      if ((m = u.pathname.match(/^\/(pretty|noapp)\/wp-json(\/.*)$/))) return wp(req, res, m[2], body, m[1]);
      if (u.pathname === '/plain/' && u.searchParams.get('rest_route')) return wp(req, res, u.searchParams.get('rest_route'), body, 'plain');
      res.writeHead(404, { 'Content-Type': 'text/html' });
      res.end('<html>Not found</html>');
    });
  });
  await new Promise((r) => server.listen(0, r));
  port = server.address().port;
});
after(() => server.close());

const conn = (site) => ({ url: `http://127.0.0.1:${port}/${site}`, user: 'martin', password: 'abcd abcd abcd abcd abcd abcd' });

test('site addresses are tidied up', () => {
  assert.equal(normaliseSiteUrl('controllernerds.co.uk/'), 'https://controllernerds.co.uk');
  assert.equal(normaliseSiteUrl('https://example.com/blog/wp-admin/post-new.php'), 'https://example.com/blog');
  assert.equal(normaliseSiteUrl('https://example.com/wp-json/wp/v2'), 'https://example.com');
});

test('connects with pretty and plain permalinks; lists categories', async () => {
  assert.equal((await testWordPress(conn('pretty'))).name, 'Martin Hosking');
  assert.equal((await testWordPress(conn('plain'))).name, 'Martin Hosking');
  assert.deepEqual((await listCategories(conn('plain'))).map((c) => c.name), ['News & Previews', 'Reviews']);
});

test('finds the "approve BreezeMail" page; only returns automatically to https', async () => {
  const d = await discoverSite(`127.0.0.1:${port}/pretty`.replace(/^/, 'http://'), { returnUrl: 'https://breezemail.example.com/api/wordpress/callback' });
  assert.equal(d.name, 'Controller Nerds');
  const u = new URL(d.authUrl);
  assert.equal(u.pathname, '/pretty/wp-admin/authorize-application.php');
  assert.equal(u.searchParams.get('app_name'), 'BreezeMail');
  assert.equal(u.searchParams.get('success_url'), 'https://breezemail.example.com/api/wordpress/callback');
  assert.equal(d.returnsAutomatically, true);
  const plain = await discoverSite(`http://127.0.0.1:${port}/plain`, { returnUrl: 'http://192.168.1.5:8080/api/wordpress/callback' });
  assert.equal(new URL(plain.authUrl).searchParams.has('success_url'), false, 'WordPress refuses http return addresses');
  assert.equal(plain.returnsAutomatically, false);
  const off = await discoverSite(`http://127.0.0.1:${port}/noapp`);
  assert.equal(off.disabled, true);
  assert.deepEqual(off.fixes.map((f) => f.title), ["WordPress doesn't think your site uses HTTPS", 'Wordfence', 'Still not working?']);
  assert.match(off.fixes[1].steps, /Disable WordPress application passwords/);
  assert.match(off.authUrl, /\/noapp\/wp-admin\/authorize-application\.php\?app_name=BreezeMail/);
});

test('a wrong application password gets a helpful message', async () => {
  await assert.rejects(testWordPress({ ...conn('pretty'), password: 'nope' }), (e) => e.userFacing && /app password/.test(e.message) && /Google/.test(e.message));
});

test('sends a draft with a featured image, then updates the same post', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bm-wp-'));
  fs.writeFileSync(path.join(dir, 'logo.png'), Buffer.alloc(5000));
  fs.writeFileSync(path.join(dir, 'screenshot1.jpg'), Buffer.alloc(3000));
  fs.writeFileSync(path.join(dir, 'KeyArt_1920.jpg'), Buffer.alloc(2000));
  fs.writeFileSync(path.join(dir, 'factsheet.pdf'), Buffer.alloc(9000));
  const best = pickFeaturedImage(dir, fs.readdirSync(dir));
  assert.equal(best, 'KeyArt_1920.jpg');

  const r = await sendPost(conn('pretty'), { title: 'Star Drifters Lands in March', body: 'Cracking news.\n\n[Martin: add your first impressions here]', status: 'draft', categories: [3], imageFile: path.join(dir, best) });
  assert.equal(r.status, 'draft');
  assert.match(r.editLink, /\/wp-admin\/post\.php\?post=100&action=edit$/);
  const upload = calls.find((c) => c.route === '/wp/v2/media');
  assert.equal(upload.type, 'image/jpeg');
  assert.match(upload.disp, /filename="KeyArt_1920.jpg"/);
  const p = posts.get(r.id);
  assert.equal(p.featured_media, 55);
  assert.deepEqual(p.categories, [3]);
  assert.match(p.content, /<mark>\[Martin: add your first impressions here\]<\/mark>/);

  const again = await sendPost(conn('pretty'), { title: 'New headline', body: 'Better.', status: 'publish', existingId: r.id });
  assert.equal(again.id, r.id);
  assert.equal(posts.get(r.id).title, 'New headline');
  assert.equal(posts.get(r.id).featured_media, 55, 'keeps the old image when none is chosen');

  const gone = await sendPost(conn('pretty'), { title: 'Deleted on site', body: 'x', existingId: 9999 });
  assert.notEqual(gone.id, 9999, 'makes a new post if the old one was deleted');
});

test('Markdown becomes clean post HTML', () => {
  const html = articleHtml('Intro with a [link](https://example.com).\n\n## Details\n\n- PS5\n- PC');
  assert.equal(html.replace(/\n/g, ''), '<p>Intro with a <a href="https://example.com">link</a>.</p><h2>Details</h2><ul><li>PS5</li><li>PC</li></ul>');
});
