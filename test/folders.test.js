import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { browse, makeFolder, checkWritableFolder, saveZip } from '../server/folders.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bm-folders-'));

test('browse lists sub-folders only, sorted, without hidden ones', () => {
  const root = tmp();
  for (const d of ['beta', 'Alpha', '.hidden', 'Gamma 10', 'Gamma 9']) fs.mkdirSync(path.join(root, d));
  fs.writeFileSync(path.join(root, 'file.txt'), 'x');
  const r = browse(root);
  assert.equal(r.path, root);
  assert.equal(r.parent, path.dirname(root));
  assert.deepEqual(r.dirs.map((d) => d.name), ['Alpha', 'beta', 'Gamma 9', 'Gamma 10']);
  assert.equal(r.writable, true);
  // A path that doesn't exist falls back to the nearest existing folder.
  assert.equal(browse(path.join(root, 'nope', 'deeper')).path, root);
  assert.throws(() => browse('relative/path'), /full path/);
});

test('makeFolder creates a sanitised sub-folder', () => {
  const root = tmp();
  const made = makeFolder(root, 'Press: Kits');
  assert.ok(fs.statSync(made).isDirectory());
  assert.equal(path.dirname(made), root);
  assert.throws(() => makeFolder(root, '..'), /folder name/);
});

test('checkWritableFolder rejects missing folders', () => {
  assert.throws(() => checkWritableFolder('/definitely/not/here'), /can't find/);
  const root = tmp();
  assert.equal(checkWritableFolder(root + '/'), root);
});

test('saveZip writes a zip without overwriting', async () => {
  const src = tmp();
  fs.writeFileSync(path.join(src, 'keyart.png'), Buffer.alloc(2048, 1));
  const out = tmp();
  const a = await saveZip(src, out, 'Star Drifters: Press Kit');
  const b = await saveZip(src, out, 'Star Drifters: Press Kit');
  assert.equal(path.basename(a), 'Star Drifters_ Press Kit.zip');
  assert.equal(path.basename(b), 'Star Drifters_ Press Kit (2).zip');
  assert.equal(fs.readFileSync(a).subarray(0, 2).toString(), 'PK');
  assert.deepEqual(fs.readdirSync(out).filter((f) => f.endsWith('.part')), []);
});

test('finds which mount a folder is on (NFS, SMB, read-only)', async () => {
  const { mountFor } = await import('../server/folders.js');
  const info = [
    '22 1 0:21 / / rw,relatime - overlay overlay rw',
    '30 22 0:40 / /mnt rw,relatime - ext4 /dev/sda1 rw',
    '31 30 0:41 / /mnt/nas rw,relatime - nfs4 192.168.1.10:/volume1/media rw,vers=4.1',
    '32 30 0:42 / /mnt/My\\040Share ro,relatime - cifs //nas/share rw,uid=0',
  ].join('\n');
  assert.deepEqual(mountFor('/mnt/nas/press', info), { mountPoint: '/mnt/nas', fsType: 'nfs4', source: '192.168.1.10:/volume1/media', readOnly: false });
  assert.equal(mountFor('/mnt/My Share/x', info).fsType, 'cifs');
  assert.equal(mountFor('/mnt/My Share/x', info).readOnly, true);
  assert.equal(mountFor('/mnt/nasty', info).mountPoint, '/mnt');
  assert.equal(mountFor('/opt', info).fsType, 'overlay');
});

test("explains a folder BreezeMail can't write to, with the PUID/PGID to use", { skip: process.getuid?.() !== 0 && 'needs root to switch users' }, async () => {
  const { execFileSync } = await import('node:child_process');
  const dir = fs.mkdtempSync(path.join('/var/tmp', 'bm-nas-'));
  fs.chmodSync(dir, 0o775);
  fs.chownSync(dir, 1026, 100); // like a Synology share: user 1026, group "users"
  const run = () => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
    `import { diagnoseFolder } from ${JSON.stringify(path.resolve('server/folders.js'))}; console.log(JSON.stringify(diagnoseFolder(${JSON.stringify(dir)})));`],
  { uid: 1000, gid: 1000, encoding: 'utf8' }));
  const d = run();
  assert.equal(d.writeError, 'EACCES');
  assert.deepEqual(d.owner, { uid: 1026, gid: 100 });
  assert.deepEqual(d.fixes[0].env, { PUID: '1026', PGID: '100' });
  assert.ok(d.fixes.some((f) => f.env?.EXTRA_GIDS === '100'), 'suggests joining the group the share is writable by');
  assert.ok(d.fixes.some((f) => f.env?.PUID === '0'), 'offers running as root like other containers');
  fs.rmSync(dir, { recursive: true, force: true });
});
