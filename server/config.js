import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasDocker, SOCKET } from './docker.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

export const config = {
  root,
  version: pkg.version,
  port: Number(process.env.PORT || 8080),
  dataDir: path.resolve(process.env.DATA_DIR || path.join(root, 'data')),
  get downloadsDir() {
    return path.join(this.dataDir, 'downloads');
  },
  // Updates: "git" (running from a git checkout: check out the new tag and restart),
  // "docker" (the Docker socket is mounted: one-click updates from the app), or
  // "manual" (BreezeMail shows the notes and how to redeploy).
  get updateMode() {
    if (process.env.UPDATE_MODE === 'git') return 'git';
    return hasDocker() ? 'docker' : 'manual';
  },
  defaultRepo: process.env.UPDATE_REPO || 'hazarduz/BreezeMail',
  initialPassword: process.env.BREEZEMAIL_PASSWORD || '',
  initialEmail: process.env.BREEZEMAIL_EMAIL || '',
  resetLogin: process.env.BREEZEMAIL_RESET_LOGIN === 'true',
  secretKey: process.env.BREEZEMAIL_SECRET || '',
  trustProxy: process.env.TRUST_PROXY === 'true',
};

fs.mkdirSync(config.dataDir, { recursive: true });
fs.mkdirSync(config.downloadsDir, { recursive: true });

// In Docker we start as root only to fix ownership of the data volume, then drop
// to PUID/PGID (default 1000) for everything else. Like linuxserver.io images,
// BreezeMail stays in the "users" group (100), which NAS shares (Synology, QNAP,
// Unraid…) are commonly writable by. PUID=0 keeps it running as root, like
// containers that don't use PUID/PGID at all.
if (process.getuid?.() === 0 && process.env.RUN_AS_ROOT !== 'true' && process.env.PUID !== '0') {
  const uid = Number(process.env.PUID || 1000);
  const gid = Number(process.env.PGID || 1000);
  const chownTree = (p) => {
    try { fs.lchownSync(p, uid, gid); } catch { /* ignore */ }
    let entries = [];
    try { entries = fs.readdirSync(p, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const child = path.join(p, e.name);
      if (e.isDirectory()) chownTree(child);
      else try { fs.lchownSync(child, uid, gid); } catch { /* ignore */ }
    }
  };
  chownTree(config.dataDir);
  const groups = [gid, 100];
  // Extra groups, e.g. EXTRA_GIDS=1001,65536 for a share writable by another group.
  for (const g of String(process.env.EXTRA_GIDS || '').split(/[\s,]+/)) if (/^\d+$/.test(g)) groups.push(Number(g));
  // Keep access to the Docker socket (for one-click updates) through its group.
  try {
    if (hasDocker()) groups.push(fs.statSync(SOCKET).gid);
  } catch { /* no socket */ }
  try { process.setgroups([...new Set(groups)]); } catch { /* not supported */ }
  process.setgid(gid);
  process.setuid(uid);
}

