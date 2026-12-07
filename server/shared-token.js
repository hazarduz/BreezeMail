// The secret BreezeMail and its updater sidecar use to talk to each other.
// UPDATER_TOKEN wins if set; otherwise the first container to start generates
// one in the shared data volume, so a stack deploys with no variables at all.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export function updaterToken(dataDir = process.env.DATA_DIR || '/data') {
  const fromEnv = process.env.UPDATER_TOKEN || '';
  if (fromEnv.length >= 16) return fromEnv;
  const file = path.join(dataDir, 'updater.token');
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file, crypto.randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 });
    if (process.getuid?.() === 0) {
      // Created by the root-run updater: hand it to the user BreezeMail runs as.
      fs.chownSync(file, Number(process.env.PUID || 1000), Number(process.env.PGID || 1000));
    }
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
  }
  return fs.readFileSync(file, 'utf8').trim();
}
