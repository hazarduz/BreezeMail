// BreezeMail update agent: a tiny sidecar that recreates the BreezeMail container
// on a newer image when you press "Update Now". It needs /var/run/docker.sock and
// only accepts requests carrying the shared updater token. It never touches other containers.
import http from 'node:http';
import crypto from 'node:crypto';
import { updaterToken } from './shared-token.js';

const SOCKET = process.env.DOCKER_SOCKET || '/var/run/docker.sock';
let TOKEN = '';
const TARGET = process.env.TARGET_CONTAINER || 'breezemail';
const PORT = Number(process.env.UPDATER_PORT || 9090);
const REG_USER = process.env.REGISTRY_USERNAME || '';
const REG_PASS = process.env.REGISTRY_TOKEN || '';

let status = { state: 'idle', message: '', at: null };
const setStatus = (state, message) => {
  status = { state, message, at: new Date().toISOString() };
  console.log(`[updater] ${state}: ${message}`);
};

export function docker(method, path, body, headers = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { socketPath: SOCKET, path, method, headers: { 'Content-Type': 'application/json', ...headers } },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400) return reject(new Error(`Docker ${method} ${path} → ${res.statusCode}: ${text.trim()}`));
          try {
            resolve(text ? JSON.parse(text) : null);
          } catch {
            resolve(text); // e.g. newline-delimited progress JSON from /images/create
          }
        });
      },
    );
    req.on('error', reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });
}

function splitImage(ref) {
  // registry/name:tag (ignore digests)
  const noDigest = ref.split('@')[0];
  const lastSlash = noDigest.lastIndexOf('/');
  const colon = noDigest.lastIndexOf(':');
  if (colon > lastSlash) return { repo: noDigest.slice(0, colon), tag: noDigest.slice(colon + 1) };
  return { repo: noDigest, tag: 'latest' };
}

async function pull(imageRef) {
  const { repo, tag } = splitImage(imageRef);
  const headers = {};
  if (REG_USER && REG_PASS) {
    const server = repo.includes('.') ? repo.split('/')[0] : 'docker.io';
    headers['X-Registry-Auth'] = Buffer.from(JSON.stringify({ username: REG_USER, password: REG_PASS, serveraddress: server })).toString('base64url');
  }
  const out = await docker('POST', `/images/create?fromImage=${encodeURIComponent(repo)}&tag=${encodeURIComponent(tag)}`, undefined, headers);
  const text = typeof out === 'string' ? out : JSON.stringify(out ?? '');
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const j = JSON.parse(line);
      if (j.error) throw new Error(j.error);
    } catch (e) {
      if (!(e instanceof SyntaxError)) throw e;
    }
  }
  const img = await docker('GET', `/images/${encodeURIComponent(`${repo}:${tag}`)}/json`);
  return img.Id;
}

export async function recreate() {
  const old = await docker('GET', `/containers/${TARGET}/json`);
  const imageRef = old.Config.Image;
  setStatus('pulling', `Pulling ${imageRef}`);
  const newId = await pull(imageRef);
  if (newId === old.Image) {
    setStatus('idle', 'Already running the newest image.');
    return false;
  }
  const name = old.Name.replace(/^\//, '');
  const backup = `${name}-old-${Date.now()}`;
  setStatus('recreating', `Restarting ${name} on the new image`);

  const endpoints = {};
  for (const [net, cfg] of Object.entries(old.NetworkSettings?.Networks || {})) {
    endpoints[net] = { Aliases: cfg.Aliases, Links: cfg.Links, DriverOpts: cfg.DriverOpts };
  }
  const createBody = { ...old.Config, Image: imageRef, HostConfig: old.HostConfig, NetworkingConfig: { EndpointsConfig: endpoints } };
  delete createBody.Hostname;

  await docker('POST', `/containers/${old.Id}/stop?t=20`).catch(() => {});
  await docker('POST', `/containers/${old.Id}/rename?name=${encodeURIComponent(backup)}`);
  let created;
  try {
    created = await docker('POST', `/containers/create?name=${encodeURIComponent(name)}`, createBody);
    await docker('POST', `/containers/${created.Id}/start`);
  } catch (err) {
    // Roll back to the old container.
    if (created?.Id) await docker('DELETE', `/containers/${created.Id}?force=true`).catch(() => {});
    await docker('POST', `/containers/${old.Id}/rename?name=${encodeURIComponent(name)}`).catch(() => {});
    await docker('POST', `/containers/${old.Id}/start`).catch(() => {});
    throw err;
  }
  await docker('DELETE', `/containers/${old.Id}?force=true`).catch(() => {});
  await docker('POST', '/images/prune?filters=' + encodeURIComponent(JSON.stringify({ dangling: ['true'] }))).catch(() => {});
  setStatus('done', 'Updated and restarted.');
  return true;
}

function authorized(req) {
  const got = Buffer.from(String(req.headers.authorization || '').replace(/^Bearer /, ''));
  const want = Buffer.from(TOKEN);
  return TOKEN.length >= 16 && got.length === want.length && crypto.timingSafeEqual(got, want);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  try {
    TOKEN = updaterToken();
  } catch (err) {
    console.error(`[updater] Can't read or create the shared token (is the data volume mounted at /data?): ${err.message}`);
    process.exit(1);
  }
  http
    .createServer(async (req, res) => {
      if (!authorized(req)) {
        res.writeHead(401).end('unauthorized');
        return;
      }
      if (req.method === 'GET' && req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(status));
        return;
      }
      if (req.method === 'POST' && req.url === '/update') {
        if (['pulling', 'recreating'].includes(status.state)) {
          res.writeHead(409).end('An update is already running.');
          return;
        }
        res.writeHead(202, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ok: true }));
        recreate().catch((e) => setStatus('error', e.message));
        return;
      }
      res.writeHead(404).end();
    })
    .listen(PORT, () => console.log(`[updater] listening on :${PORT}, managing container "${TARGET}"`));
}
