import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import os from 'node:os';
import { config } from './config.js';
import { docker, demuxLogs, SOCKET } from './docker.js';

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

const HELPER_LABEL = 'breezemail.update-helper';

/** BreezeMail's own container (its hostname is the container ID unless a hostname was set). */
async function ownContainer() {
  for (const id of [os.hostname(), process.env.BREEZEMAIL_CONTAINER, 'breezemail'].filter(Boolean)) {
    try {
      return await docker('GET', `/containers/${encodeURIComponent(id)}/json`);
    } catch { /* try the next name */ }
  }
  throw new Error("BreezeMail couldn't find its own container in Docker. If you gave it a custom hostname, set BREEZEMAIL_CONTAINER to the container's name.");
}

/** Reads the result of finished update helpers, removes them, and reports whether one is still running. */
// The database is loaded lazily so the version helpers above stay side-effect free.
const settings = () => import('./db.js');

export async function collectUpdateHelpers() {
  if (config.updateMode !== 'docker') return { running: false };
  const { getSetting, setSetting } = await settings();
  let running = false;
  const list = await docker('GET', `/containers/json?all=true&filters=${encodeURIComponent(JSON.stringify({ label: [HELPER_LABEL] }))}`).catch(() => []);
  for (const c of list || []) {
    const justCreated = c.State === 'created' && Date.now() / 1000 - c.Created < 60;
    if (c.State === 'running' || justCreated) { running = true; continue; }
    const logs = demuxLogs(await docker('GET', `/containers/${c.Id}/logs?stdout=true&stderr=true&tail=200`).catch(() => ''));
    const line = logs.split('\n').reverse().find((l) => l.startsWith('RESULT '));
    let result = { ok: false, message: 'The update helper stopped without saying why.' };
    try { if (line) result = JSON.parse(line.slice(7)); } catch { /* keep default */ }
    const steps = logs.split('\n').filter((l) => l.startsWith('[update] ')).map((l) => l.slice(9));
    setSetting('lastUpdate', { ...result, steps, version: config.version, finishedAt: new Date().toISOString() });
    await docker('DELETE', `/containers/${c.Id}?force=true`).catch(() => {});
  }
  return { running, last: getSetting('lastUpdate') };
}

/** Applies an update: one-click via Docker, or by checking out the new tag in a git install. */
export async function applyUpdate(targetVersion) {
  if (config.updateMode === 'docker') {
    const { running } = await collectUpdateHelpers();
    if (running) throw new Error('An update is already in progress.');
    const { setSetting } = await settings();
    const self = await ownContainer();
    const socketOnHost = self.Mounts?.find((m) => m.Destination === SOCKET)?.Source || SOCKET;
    const env = [`TARGET_CONTAINER=${self.Id}`, `DOCKER_SOCKET=${SOCKET}`];
    for (const k of ['REGISTRY_USERNAME', 'REGISTRY_TOKEN']) if (process.env[k]) env.push(`${k}=${process.env[k]}`);
    const helperBody = (image) => ({
      Image: image,
      Cmd: ['node', 'server/self-update.js'],
      User: '0:0',
      Env: env,
      Labels: { [HELPER_LABEL]: 'true' },
      Healthcheck: { Test: ['NONE'] },
      HostConfig: { Binds: [`${socketOnHost}:${SOCKET}`], NetworkMode: 'none', RestartPolicy: { Name: 'no' } },
    });
    const name = `breezemail-update-${Date.now()}`;
    let helper;
    try {
      // The image BreezeMail is running now; the helper then downloads the new one.
      helper = await docker('POST', `/containers/create?name=${name}`, helperBody(self.Image));
    } catch (e) {
      if (e.status !== 404) throw e;
      // That exact image is no longer addressable by ID (e.g. its tag moved): use the image name instead.
      helper = await docker('POST', `/containers/create?name=${name}`, helperBody(self.Config.Image));
    }
    setSetting('lastUpdate', { ok: null, message: 'Updating…', target: targetVersion, startedAt: new Date().toISOString() });
    await docker('POST', `/containers/${helper.Id}/start`);
    return { message: `Downloading v${targetVersion}. BreezeMail will restart in a moment.` };
  }
  if (config.updateMode === 'git') {
    await run('git', ['fetch', '--tags', 'origin'], { cwd: config.root });
    await run('git', ['checkout', '--force', `v${targetVersion}`], { cwd: config.root });
    await run('npm', ['ci', '--omit=dev'], { cwd: config.root });
    setTimeout(() => process.exit(0), 500); // systemd / pm2 / docker restart policy brings us back
    return { message: 'Updated. BreezeMail is restarting.' };
  }
  throw new Error('Update this install by redeploying it with the latest image (see the steps in the update window).');
}
