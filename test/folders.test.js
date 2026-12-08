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
