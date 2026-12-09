// Server folder picker (like Sonarr/Radarr's) and saving press kit zips into a chosen folder.
// In Docker, BreezeMail only sees folders mounted into its container (e.g. /mnt:/mnt).
import fs from 'node:fs';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { sanitizeName } from './links.js';

/** Who BreezeMail is running as (after dropping to PUID/PGID). */
export function whoAmI() {
  const uid = process.getuid?.() ?? null;
  const gid = process.getgid?.() ?? null;
  const groups = (process.getgroups?.() || []).filter((g) => g !== gid);
  return { uid, gid, groups, root: uid === 0 };
}

// Kernel/system folders that are never a sensible place for press kits.
const HIDDEN_AT_ROOT = new Set(['proc', 'sys', 'dev', 'run', 'boot', 'lost+found', 'bin', 'sbin', 'lib', 'lib64', 'usr', 'etc', 'var', 'tmp', 'app', 'root']);

const isDir = (p) => { try { return fs.statSync(p).isDirectory(); } catch { return false; } };
// Actually try writing: permission checks (access()) are often wrong on NFS/SMB shares,
// ACLs and FUSE mounts, in both directions. Returns '' if it worked, or the error code.
function writeTest(dir) {
  const probe = path.join(dir, `.breezemail-write-test-${process.pid}-${Date.now().toString(36)}`);
  try {
    fs.writeFileSync(probe, '');
  } catch (e) {
    return e.code || 'EIO';
  }
  try { fs.rmSync(probe, { force: true }); } catch { /* wrote fine; leave it */ }
  return '';
}
const canWrite = (p) => writeTest(p) === '';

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
  const code = writeTest(dir);
  if (code) {
    const d = diagnoseFolder(dir);
    throw Object.assign(new Error(`BreezeMail can't write to ${dir} (${code}). ${d.fixes[0]?.text || ''}`.trim()), { userFacing: true });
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

// ---------- "Why can't BreezeMail use this folder?" ----------

/** The mount a path lives on, from the kernel's mount table: { mountPoint, fsType, source, readOnly }. */
export function mountFor(p, mountinfo = null) {
  let text = mountinfo;
  if (text == null) {
    try { text = fs.readFileSync('/proc/self/mountinfo', 'utf8'); } catch { return null; }
  }
  const unescape = (x) => x.replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));
  let best = null;
  for (const line of text.split('\n')) {
    const [left, right] = line.split(' - ');
    if (!right) continue;
    const f = left.split(' ');
    const mountPoint = unescape(f[4] || '');
    const [fsType, source, superOpts = ''] = right.split(' ');
    const inside = p === mountPoint || p.startsWith(mountPoint === '/' ? '/' : `${mountPoint}/`);
    if (inside && (!best || mountPoint.length >= best.mountPoint.length)) {
      best = { mountPoint, fsType, source: unescape(source || ''), readOnly: /(^|,)ro(,|$)/.test(f[5] || '') || /(^|,)ro(,|$)/.test(superOpts) };
    }
  }
  return best;
}

const NETWORK_FS = /^(nfs4?|cifs|smb3?|fuse(\..*)?|9p|virtiofs|glusterfs|ceph|davfs)$/;

/**
 * Explains why BreezeMail can't use a folder and what to change, using who
 * BreezeMail runs as, who owns the folder, and what kind of share it is.
 */
export function diagnoseFolder(p, { mountinfo = null, me = whoAmI() } = {}) {
  const dir = normalise(p);
  const out = { path: dir, me, exists: false, owner: null, mode: '', mount: null, readError: '', writeError: '', empty: false, fixes: [] };
  const fix = (text, env = null) => out.fixes.push({ text, env });
  let st;
  try {
    st = fs.statSync(dir);
    out.exists = st.isDirectory();
  } catch (e) {
    out.readError = e.code || e.message;
  }
  out.mount = mountFor(dir, mountinfo);
  const net = out.mount && NETWORK_FS.test(out.mount.fsType);
  if (!out.exists) {
    fix(`BreezeMail can't see ${dir}. Add it as a volume in BreezeMail's stack (e.g. - ${dir}:${dir}) and redeploy.`);
    return out;
  }
  out.owner = { uid: st.uid, gid: st.gid };
  out.mode = (st.mode & 0o7777).toString(8).padStart(4, '0');
  try {
    out.empty = fs.readdirSync(dir).length === 0;
  } catch (e) {
    out.readError = e.code || e.message;
  }
  out.writeError = writeTest(dir);
  if (!out.writeError && !out.readError) {
    if (out.empty && !net && dir.split('/').filter(Boolean).length >= 2) {
      fix(`This folder is empty. If your NAS is meant to be here, it isn't showing inside BreezeMail: it was probably mounted on the server after BreezeMail started. Restart the BreezeMail container, or add :rslave to the volume (e.g. - /mnt:/mnt:rslave) so later mounts show up.`);
    }
    return out;
  }

  const code = out.writeError || out.readError;
  const { uid, gid, groups = [] } = me;
  const inGroup = (g) => g === gid || groups.includes(g);
  const modeBits = st.mode & 0o777;
  if (code === 'EROFS' || out.mount?.readOnly) {
    fix(`${dir} is mounted read-only. Remove ":ro" from its volume line in BreezeMail's stack, or make the NAS share/export writable, then redeploy.`);
    return out;
  }
  if (out.mount?.fsType?.startsWith('fuse') && out.readError) {
    fix('This is a FUSE mount (e.g. rclone or mergerfs). Mount it on the server with the allow_other option so containers can use it.');
  }
  if (st.uid !== uid && !me.root) {
    fix(`The folder belongs to user ${st.uid}, group ${st.gid}. Set PUID=${st.uid} and PGID=${st.gid} in BreezeMail's environment and redeploy, so BreezeMail writes as that user (match what your other containers use).`, { PUID: String(st.uid), PGID: String(st.gid) });
  }
  if ((modeBits & 0o020) && !inGroup(st.gid) && st.gid !== 0) {
    fix(`The folder is writable by group ${st.gid}. Alternatively add EXTRA_GIDS=${st.gid} to BreezeMail's environment and redeploy.`, { EXTRA_GIDS: String(st.gid) });
  }
  if (out.mount?.fsType === 'cifs' || /^smb/.test(out.mount?.fsType || '')) {
    fix("It's an SMB/CIFS share: the server's mount options (uid=, gid=, file_mode=, dir_mode=) decide who may write. Use the uid/gid from those options as PUID/PGID, or mount it with uid/gid set to 1000.");
  } else if (/^nfs/.test(out.mount?.fsType || '')) {
    fix('It\'s an NFS share: the NAS decides by user number. Use the same PUID/PGID as your NAS user (e.g. Synology users usually start at 1026, group 100), or set the NFS export\'s squash option to map all users to admin.');
  }
  if (!me.root) {
    fix('If your other containers that use this share run as root (they have no PUID/PGID set), run BreezeMail the same way: set PUID=0 and PGID=0 and redeploy.', { PUID: '0', PGID: '0' });
  }
  if (!out.fixes.length) fix(`Writing failed with ${code}. Check the share's permissions on your NAS.`);
  return out;
}
