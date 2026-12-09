import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR ||= fs.mkdtempSync(path.join(os.tmpdir(), 'bm-kit-'));
const { downloadAssets, findHiddenKitLinks } = await import('../server/downloader.js');
const { config } = await import('../server/config.js');

// A pretend internet: click trackers, Google Drive, Dropbox, WeTransfer and a press kit page.
const hits = [];
const bytes = (n, name, type = 'application/octet-stream') => new Response(Buffer.alloc(n, 7), { headers: { 'Content-Type': type, 'Content-Length': String(n), ...(name ? { 'Content-Disposition': `attachment; filename="${name}"` } : {}) } });
const html = (h) => new Response(h, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
const redirect = (to) => new Response(null, { status: 302, headers: { Location: to } });
const folderView = (files, folders = []) => html(`<div class="flip-entries">${files.map(([id, t]) => `<div class="flip-entry" id="entry-${id}"><a href="https://drive.google.com/file/d/${id}/view?usp=drive_web"><div class="flip-entry-title">${t}</div></a></div>`).join('')}${folders.map((id) => `<a href="https://drive.google.com/drive/folders/${id}">Sub</a>`).join('')}</div>`);

function route(url, init = {}) {
  const u = new URL(url);
  const k = u.hostname + u.pathname;
  if (k === 'ct.sendgrid.net/ls/click') {
    return { kit: redirect('https://drive.google.com/drive/folders/FOLDER_ONE_1234?usp=sharing'),
      assets: redirect('https://www.dropbox.com/scl/fo/abc123/xyz?rlkey=k9&dl=0'),
      trailer: redirect('https://www.youtube.com/watch?v=abc'),
      bounce: html('<html><head><meta http-equiv="refresh" content="0; url=https://we.tl/t-abcdef"></head></html>'),
      unsub: html('unsubscribed!') }[u.searchParams.get('upn')];
  }
  if (k === 'we.tl/t-abcdef') return redirect('https://wetransfer.com/downloads/TRANSFER99/HASH77');
  if (k === 'wetransfer.com/api/v4/transfers/TRANSFER99/download') {
    const b = JSON.parse(init.body);
    return new Response(JSON.stringify(b.security_hash === 'HASH77' ? { direct_link: 'https://download.wetransfer.com/eu2/files/kit.zip?token=1' } : {}), { headers: { 'Content-Type': 'application/json' } });
  }
  if (k === 'download.wetransfer.com/eu2/files/kit.zip') return bytes(40000, 'WeTransfer Kit.zip', 'application/zip');
  if (k === 'drive.google.com/embeddedfolderview') {
    return { FOLDER_ONE_1234: folderView([['FILE_A_123456', 'KeyArt.png'], ['FILE_BIG_1234', 'Trailer.mp4']], ['SUBFOLDER_123']), SUBFOLDER_123: folderView([['FILE_C_123456', 'Logo.png']]) }[u.searchParams.get('id')];
  }
  if (k === 'drive.usercontent.google.com/download') {
    const id = u.searchParams.get('id');
    if (id === 'FILE_A_123456') return bytes(30000, 'KeyArt.png', 'image/png');
    if (id === 'FILE_C_123456') return bytes(30000, 'Logo.png', 'image/png');
    if (id === 'FILE_D_123456') return bytes(30000, 'Factsheet.pdf', 'application/pdf');
    if (id === 'FILE_BIG_1234') {
      // Too big for Google to virus-scan: it asks you to confirm first.
      if (u.searchParams.get('uuid') === 'u-1') return bytes(90000, 'Trailer.mp4', 'video/mp4');
      return html('<form id="download-form" action="https://drive.usercontent.google.com/download" method="get"><input type="hidden" name="id" value="FILE_BIG_1234"><input type="hidden" name="export" value="download"><input type="hidden" name="confirm" value="t"><input type="hidden" name="uuid" value="u-1"></form>');
    }
  }
  if (k === 'www.dropbox.com/scl/fo/abc123/xyz') return u.searchParams.get('dl') === '1' && u.searchParams.get('rlkey') === 'k9' ? bytes(50000, 'Dropbox Assets.zip', 'application/zip') : html('<html>Dropbox preview</html>');
  if (k === 'press.example.com/game') return html('<a href="/files/screens.zip">Screens</a> <a href="https://drive.google.com/file/d/FILE_D_123456/view">Fact sheet</a> <a href="https://example.com/privacy">Privacy</a>');
  if (k === 'press.example.com/files/screens.zip') return bytes(60000, null, 'application/zip');
  if (k === 'cdn.example.com/b-roll.zip') return new Response(new ReadableStream({ start(c) { for (let i = 0; i < 10; i++) c.enqueue(new Uint8Array(10000)); c.close(); } }), { headers: { 'Content-Type': 'application/zip' } });
  if (k === 'www.youtube.com/watch') return html('<html>video</html>');
  return new Response('not found', { status: 404 });
}

const realFetch = globalThis.fetch;
before(() => {
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    hits.push(url);
    let res = route(url, init) || new Response('not found', { status: 404 });
    let hops = 0;
    while (init.redirect !== 'manual' && res.status >= 300 && res.status < 400 && hops++ < 8) {
      url = new URL(res.headers.get('location'), url).toString();
      hits.push(url);
      res = route(url, init) || new Response('not found', { status: 404 });
    }
    Object.defineProperty(res, 'url', { value: url });
    return res;
  };
});
after(() => { globalThis.fetch = realFetch; });

const body = `
  <p>Download the press kit <a href="https://ct.sendgrid.net/ls/click?upn=kit">here</a>.</p>
  <p><a href="https://ct.sendgrid.net/ls/click?upn=assets">Assets</a> · <a href="https://ct.sendgrid.net/ls/click?upn=trailer">Watch the trailer</a> · <a href="https://ct.sendgrid.net/ls/click?upn=bounce">Grab the files</a></p>
  <p>More at our <a href="https://press.example.com/game">press kit page</a>.</p>
  <p><a href="https://ct.sendgrid.net/ls/click?upn=unsub">Unsubscribe</a> from these emails.</p>`;

test('finds kits hidden behind click trackers, without ever following unsubscribe links', async () => {
  const links = [
    { url: 'https://ct.sendgrid.net/ls/click?upn=assets', text: 'Assets' },
    { url: 'https://ct.sendgrid.net/ls/click?upn=trailer', text: 'Watch the trailer' },
    { url: 'https://ct.sendgrid.net/ls/click?upn=unsub', text: 'Unsubscribe' },
    { url: 'https://example.com/about', text: 'About us' },
  ];
  hits.length = 0;
  const found = await findHiddenKitLinks(links, []);
  assert.deepEqual(found, ['https://www.dropbox.com/scl/fo/abc123/xyz?rlkey=k9&dl=0']);
  assert.ok(!hits.some((h) => h.includes('upn=unsub')), 'never touched the unsubscribe link');
  assert.ok(!hits.some((h) => h.includes('example.com/about')), 'ordinary links are left alone');
});

test('Pick up downloads Drive folders (with subfolders and big files), Dropbox, WeTransfer and press pages', async () => {
  hits.length = 0;
  const mail = { date: '2026-12-09T10:00:00Z', fromName: 'Nebula PR', fromEmail: 'pr@nebula.example', subject: 'Star Drifters press kit', bodyHtml: body, bodyText: 'Download the press kit here.', pressKitLinks: [] };
  const r = await downloadAssets(mail, { attachments: [] });
  assert.deepEqual([...r.files].sort(), ['Dropbox Assets.zip', 'Factsheet.pdf', 'KeyArt.png', 'Logo.png', 'Trailer.mp4', 'WeTransfer Kit.zip', 'screens.zip'].sort());
  assert.deepEqual(r.manual, []);
  const dir = path.join(config.downloadsDir, r.folder);
  assert.equal(fs.statSync(path.join(dir, 'Trailer.mp4')).size, 90000, 'went past the "can\'t scan for viruses" page');
  assert.equal(fs.statSync(path.join(dir, 'Dropbox Assets.zip')).size, 50000);
  assert.ok(!hits.some((h) => h.includes('upn=unsub')), 'never touched the unsubscribe link');
  assert.ok(!hits.some((h) => h.includes('example.com/privacy')), "didn't wander off the press page");
  assert.equal(hits.filter((h) => h.includes('embeddedfolderview?id=FOLDER_ONE')).length, 1, 'each kit downloaded once');
});

test("links that can't be downloaded are listed to open in a browser", async () => {
  const mail = { date: '2026-12-09T10:00:00Z', fromName: 'PR', fromEmail: 'pr@x.example', subject: 'Private kit', bodyHtml: '<a href="https://drive.google.com/drive/folders/PRIVATE_FOLDER_1">Press kit</a>', bodyText: '', pressKitLinks: [] };
  const r = await downloadAssets(mail, { attachments: [] });
  assert.deepEqual(r.files, []);
  assert.deepEqual(r.manual, ['https://drive.google.com/drive/folders/PRIVATE_FOLDER_1']);
});

test('skips files over the size limit, even ones that hide their size', async () => {
  const mail = { date: '2026-12-10T10:00:00Z', fromName: 'Nebula PR', fromEmail: 'pr@nebula.example', subject: 'Size limit', bodyHtml: body + '<a href="https://cdn.example.com/b-roll.zip">B-roll</a>', bodyText: '', pressKitLinks: [] };
  const big = Buffer.alloc(700_000, 1);
  const attachments = [{ filename: 'Factsheet small.pdf', contentType: 'application/pdf', size: 20000, content: Buffer.alloc(20000) }, { filename: 'Trailer 4K.mov', contentType: 'video/quicktime', size: big.length, content: big }];
  const r = await downloadAssets(mail, { attachments }, { maxBytes: 45000 });
  assert.deepEqual([...r.files].sort(), ['Factsheet small.pdf', 'Factsheet.pdf', 'KeyArt.png', 'Logo.png', 'WeTransfer Kit.zip'].sort());
  assert.deepEqual(r.skipped.map((f) => f.name).sort(), ['Dropbox Assets.zip', 'Trailer 4K.mov', 'Trailer.mp4', 'b-roll.zip', 'screens.zip'].sort());
  const dir = path.join(config.downloadsDir, r.folder);
  assert.ok(!fs.existsSync(path.join(dir, 'b-roll.zip')), 'a file that hid its size was stopped and removed');
  assert.match(fs.readFileSync(path.join(dir, '_email.txt'), 'utf8'), /Skipped for being over the 44 KB download limit:\n  Trailer 4K\.mov \(684 KB\)/);
});
