// Minimal Docker Engine API client over the unix socket, plus the
// "recreate this container on the newest image" routine used for updates.
import http from 'node:http';
import fs from 'node:fs';

export const SOCKET = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
export const hasDocker = () => {
  try {
    return fs.statSync(SOCKET).isSocket();
  } catch {
    return false;
  }
};

export function docker(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: SOCKET, path, method, headers: { 'Content-Type': 'application/json', ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const buf = Buffer.concat(chunks);
          const text = buf.toString('utf8');
          if (res.statusCode >= 400) {
            let msg = text.trim();
            try { msg = JSON.parse(text).message || msg; } catch { /* not JSON */ }
            const err = new Error(`Docker: ${msg} (${method} ${path.split('?')[0]} → ${res.statusCode})`);
            err.status = res.statusCode;
            return reject(err);
          }
          if (/logs/.test(path)) return resolve(buf);
          try {
            resolve(text ? JSON.parse(text) : null);
          } catch {
            resolve(text); // e.g. newline-delimited progress JSON from /images/create
          }
        });
      },
    );
    req.on('error', (e) => reject(e.code === 'EACCES'
      ? new Error(`BreezeMail isn't allowed to use ${SOCKET}. Check the socket is mounted and readable by the docker group.`)
      : e));
    req.setTimeout(15 * 60_000, () => req.destroy(new Error('Docker took too long to answer.')));
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

/** Turns a non-TTY container log stream (8-byte frame headers) into plain text. */
export function demuxLogs(buf) {
  if (!Buffer.isBuffer(buf)) return String(buf || '');
  let out = '';
  let i = 0;
  while (i + 8 <= buf.length && (buf[i] === 1 || buf[i] === 2) && buf[i + 1] === 0) {
    const len = buf.readUInt32BE(i + 4);
    out += buf.subarray(i + 8, i + 8 + len).toString('utf8');
    i += 8 + len;
  }
  return i === 0 ? buf.toString('utf8') : out;
}

function splitImage(ref) {
  const noDigest = ref.split('@')[0];
  const lastSlash = noDigest.lastIndexOf('/');
  const colon = noDigest.lastIndexOf(':');
  if (colon > lastSlash) return { repo: noDigest.slice(0, colon), tag: noDigest.slice(colon + 1) };
  return { repo: noDigest, tag: 'latest' };
}

/** Pulls an image reference; returns the pulled image's ID. */
export async function pull(imageRef, { username, password } = {}) {
  const { repo, tag } = splitImage(imageRef);
  const headers = {};
  if (username && password) {
    const server = repo.includes('.') ? repo.split('/')[0] : 'docker.io';
    headers['X-Registry-Auth'] = Buffer.from(JSON.stringify({ username, password, serveraddress: server })).toString('base64url');
  }
  const out = await docker('POST', `/images/create?fromImage=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}`, undefined, headers);
  const text = typeof out === 'string' ? out : JSON.stringify(out ?? '');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    let j;
    try { j = JSON.parse(line); } catch { continue; }
    if (j.error) throw new Error(`Couldn't download ${imageRef}: ${j.error}`);
  }
  const img = await docker('GET', `/images/${encodeURIComponent(`${repo}:${tag}`)}/json`);
  return img.Id;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The parts of a container's config that were set for it (by compose/Portainer/you),
 * as opposed to inherited from its image, so the new image's own defaults
 * (start command, built-in variables, health check, labels...) take effect.
 */
export function userConfig(containerConfig, imageConfig) {
  const cfg = { ...containerConfig };
  delete cfg.Hostname; // let the new container get its own ID as hostname
  if (!imageConfig) return cfg;
  for (const k of ['Cmd', 'Entrypoint', 'WorkingDir', 'User', 'Healthcheck', 'StopSignal', 'ExposedPorts', 'Volumes', 'Shell', 'OnBuild']) {
    if (same(cfg[k], imageConfig[k])) delete cfg[k];
  }
  const imageEnv = new Set(imageConfig.Env || []);
  cfg.Env = (cfg.Env || []).filter((e) => !imageEnv.has(e));
  const imageLabels = imageConfig.Labels || {};
  cfg.Labels = Object.fromEntries(Object.entries(cfg.Labels || {}).filter(([k, v]) => imageLabels[k] !== v));
  return cfg;
}

/** Waits for a freshly started container to be running (and healthy, if it has a health check). */
async function waitHealthy(id, { timeoutMs = 120_000, log } = {}) {
  const started = Date.now();
  for (;;) {
    const c = await docker('GET', `/containers/${id}/json`);
    if (!c.State.Running) throw new Error(`The new version stopped straight away (exit code ${c.State.ExitCode}).`);
    const health = c.State.Health?.Status;
    if (!health || health === 'healthy') return;
    if (health === 'unhealthy') throw new Error('The new version failed its health check.');
    if (Date.now() - started > timeoutMs) {
      log?.('Health check still starting; keeping the new version as it is running.');
      return;
    }
    await sleep(3000);
  }
}

/**
 * Recreates `target` (name or ID) on the newest version of its image, keeping its
 * name, settings, volumes, networks and labels (so Portainer still sees it as part
 * of the stack). Rolls back to the old container if the new one won't start.
 * Returns { updated, message }.
 */
export async function recreate(target, { log = () => {}, auth } = {}) {
  const old = await docker('GET', `/containers/${encodeURIComponent(target)}/json`);
  const imageRef = old.Config.Image;
  log(`Downloading ${imageRef}…`);
  const newId = await pull(imageRef, auth);
  if (newId === old.Image) return { updated: false, message: 'Already running the newest image.' };

  const name = old.Name.replace(/^\//, '');
  const backup = `${name}-old-${Date.now()}`;
  const endpoints = {};
  for (const [net, cfg] of Object.entries(old.NetworkSettings?.Networks || {})) {
    endpoints[net] = { Aliases: cfg.Aliases, Links: cfg.Links, DriverOpts: cfg.DriverOpts, IPAMConfig: cfg.IPAMConfig };
  }
  const oldImage = await docker('GET', `/images/${encodeURIComponent(old.Image)}/json`).catch(() => null);
  const createBody = { ...userConfig(old.Config, oldImage?.Config), Image: imageRef, HostConfig: old.HostConfig, NetworkingConfig: { EndpointsConfig: endpoints } };

  log(`Stopping ${name}…`);
  await docker('POST', `/containers/${old.Id}/stop?t=20`).catch(() => {});
  await docker('POST', `/containers/${old.Id}/rename?name=${encodeURIComponent(backup)}`);
  let created;
  try {
    log(`Starting ${name} on the new image…`);
    created = await docker('POST', `/containers/create?name=${encodeURIComponent(name)}`, createBody);
    await docker('POST', `/containers/${created.Id}/start`);
    await waitHealthy(created.Id, { log });
  } catch (err) {
    log(`Rolling back: ${err.message}`);
    if (created?.Id) await docker('DELETE', `/containers/${created.Id}?force=true`).catch(() => {});
    await docker('POST', `/containers/${old.Id}/rename?name=${encodeURIComponent(name)}`).catch(() => {});
    await docker('POST', `/containers/${old.Id}/start`).catch(() => {});
    throw new Error(`Update failed, so the previous version was restored. ${err.message}`);
  }
  await docker('DELETE', `/containers/${old.Id}?force=true`).catch(() => {});
  await docker('POST', `/images/prune?filters=${encodeURIComponent(JSON.stringify({ dangling: ['true'] }))}`).catch(() => {});
  return { updated: true, message: 'Updated and restarted.' };
}
