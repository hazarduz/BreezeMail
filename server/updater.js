import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { config } from './config.js';

const run = promisify(execFile);

export function parseVersion(s) {
  const m = String(s).match(/(\d+)\.(\d+)(?:\.(\d+))?/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3] || 0)] : null;
}
export function cmpVersion(a, b) {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}
const fmt = (v) => v.join('.');

/** Returns { current, latest, changes[] } where changes = every release newer than the running one, newest first. */
export async function checkForUpdate({ repo, token, current = config.version }) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'BreezeMail-Updater' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const releases = [];
  for (let page = 1; page <= 5; page++) {
    const res = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, { headers, signal: AbortSignal.timeout(20000) });
    if (res.status === 404) throw new Error(`Release repo "${repo}" not found. If it's private, add a GitHub token in Settings → Updates.`);
    if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
      const reset = new Date(Number(res.headers.get('x-ratelimit-reset')) * 1000);
      const when = Number.isNaN(reset.getTime()) ? 'within the hour' : `after ${reset.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`;
      throw new Error(`GitHub's limit on update checks from your network was reached. Try again ${when}, or add a GitHub token in Settings → Updates.`);
    }
    if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
    const list = await res.json();
    for (const r of list) {
      if (r.draft || r.prerelease) continue;
      const v = parseVersion(r.tag_name);
      if (v) releases.push({ version: fmt(v), v, tag: r.tag_name, name: r.name || r.tag_name, notes: (r.body || '').trim(), publishedAt: r.published_at, url: r.html_url });
    }
    if (list.length < 100) break;
  }
  const cur = parseVersion(current) || [0, 0, 0];
  releases.sort((a, b) => cmpVersion(b.v, a.v));
  const newer = releases.filter((r) => cmpVersion(r.v, cur) > 0).map(({ v, ...r }) => r);
  return { current: fmt(cur), latest: newer[0] || null, changes: newer, mode: config.updateMode };
}

/** Applies the update when running from a git checkout. Docker installs update by redeploying. */
export async function applyUpdate(targetVersion) {
  if (config.updateMode === 'git') {
    await run('git', ['fetch', '--tags', 'origin'], { cwd: config.root });
    await run('git', ['checkout', '--force', `v${targetVersion}`], { cwd: config.root });
    await run('npm', ['ci', '--omit=dev'], { cwd: config.root });
    setTimeout(() => process.exit(0), 500); // systemd / pm2 / docker restart policy brings us back
    return { message: 'Updated. BreezeMail is restarting.' };
  }
  throw new Error('Update this install by redeploying it with the latest image (see the steps in the update window).');
}
