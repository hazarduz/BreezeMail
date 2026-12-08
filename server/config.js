import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  // Updates: "git" (running from a git checkout: check out the new tag and restart)
  // or "manual" (Docker/Portainer: BreezeMail shows the notes and how to redeploy).
  // Older installs may still say "docker" or "none"; both mean manual now.
  updateMode: process.env.UPDATE_MODE === 'git' ? 'git' : 'manual',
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
// to the unprivileged "node" user (uid/gid 1000) for everything else.
if (process.getuid?.() === 0 && process.env.RUN_AS_ROOT !== 'true') {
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
  process.setgid(gid);
  process.setuid(uid);
}
