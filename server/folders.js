// Server folder picker (like Sonarr/Radarr's) and saving press kit zips into a chosen folder.
// In Docker, BreezeMail only sees folders mounted into its container (e.g. /mnt:/mnt).
import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { sanitizeName } from './links.js';

// Kernel/system folders that are never a sensible place for press kits.
const HIDDEN_AT_ROOT = new Set(['proc', 'sys', 'dev', 'run', 'boot', 'lost+found', 'bin', 'sbin', 'lib', 'lib64', 'usr', 'etc', 'var', 'tmp', 'app', 'root']);

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
const canWrite = (p) => { try { fs.accessSync(p, fs.constants.W_OK); return true; } catch { return false; } };

function normalise(p) {
  const raw = String(p || '').trim() || '/';
  if (!path.isAbsolute(raw)) throw new Error('Use a full path starting with /');
  return path.resolve(raw);
}

/** Lists the sub-folders of `p` for the picker. */
export function browse(p, { extraShortcuts = [] } = {}) {
  let dir = normalise(p);
  // Typed a path that doesn't exist? Show the nearest folder above it instead.
  while (!isDir(dir) && dir !== '/') dir = path.dirname(dir);
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    throw new Error(e.code === 'EACCES' ? `BreezeMail isn't allowed to open ${dir}.` : `Can't open ${dir} (${e.code || e.message}).`);
  }
  const dirs = entries
    .filter((e) => !e.name.startsWith('.') && !(dir === '/' && HIDDEN_AT_ROOT.has(e.name)))
    .filter((e) => e.isDirectory() || (e.isSymbolicLink() && isDir(path.join(dir, e.name))))
    .map((e) => ({ name: e.name, path: path.join(dir, e.name) }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base', numeric: true }));
  const shortcuts = [...new Set(['/mnt', '/media', '/opt', '/srv', '/share', ...extraShortcuts])].filter(isDir);
  return { path: dir, parent: dir === '/' ? null : path.dirname(dir), dirs, writable: canWrite(dir), shortcuts };
}

/** Creates a sub-folder (used by the picker's "New folder"). */
export function makeFolder(parent, name) {
  const raw = String(name || '').trim();
  if (!raw.replace(/[. ]/g, '')) throw new Error('Enter a folder name.');
  const clean = sanitizeName(raw, 100);
  const dir = path.join(normalise(parent), clean);
  try {
    fs.mkdirSync(dir);
  } catch (e) {
    if (e.code === 'EEXIST') return dir;
    throw new Error(e.code === 'EACCES' || e.code === 'EROFS' ? `BreezeMail doesn't have permission to create folders in ${parent}.` : `Couldn't create the folder (${e.code || e.message}).`);
  }
  return dir;
}

/** Checks a folder exists and BreezeMail can write to it. Returns the normalised path. */
export function checkWritableFolder(p) {
  const dir = normalise(p);
  if (!isDir(dir)) throw new Error(`BreezeMail can't find ${dir}. If it's on a drive, check the drive is mounted and shared with BreezeMail's container as a volume in your stack.`);
  const probe = path.join(dir, `.breezemail-write-test-${process.pid}`);
  try {
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
  } catch {
    const uid = process.getuid?.() ?? '?';
    throw new Error(`BreezeMail can't write to ${dir}. Give user ${uid} write access to it on your server (or set PUID/PGID to a user that has it).`);
  }
  return dir;
}

/** Zips `sourceDir` into `targetDir` as `<name>.zip` (never overwriting). Returns the zip's path. */
export async function saveZip(sourceDir, targetDir, name) {
  const dir = checkWritableFolder(targetDir);
  const base = sanitizeName(name, 120) || 'Press kit';
  let file = path.join(dir, `${base}.zip`);
  for (let i = 2; fs.existsSync(file); i++) file = path.join(dir, `${base} (${i}).zip`);
  const part = `${file}.part`;
  await new Promise((resolve, reject) => {
    const out = fs.createWriteStream(part);
    const zip = new ZipArchive({ zlib: { level: 1 } });
    out.on('close', resolve);
    out.on('error', reject);
    zip.on('error', reject);
    zip.pipe(out);
    zip.directory(sourceDir, false);
    zip.finalize();
  }).catch((e) => {
    fs.rmSync(part, { force: true });
    throw new Error(`Couldn't save the zip to ${dir} (${e.code || e.message}).`);
  });
  fs.renameSync(part, file);
  return file;
}
