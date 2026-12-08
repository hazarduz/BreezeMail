import { test } from 'node:test';
import assert from 'node:assert/strict';
import { userConfig, demuxLogs } from '../server/docker.js';

test('userConfig keeps what was set for the container and drops image defaults', () => {
  const image = { Cmd: ['node', 'server/index.js'], Env: ['PATH=/usr/bin', 'PORT=8080'], Labels: { 'org.opencontainers.image.version': '0.5.0' }, WorkingDir: '/app', Healthcheck: { Test: ['CMD', 'x'] } };
  const container = {
    Hostname: 'abc123', Cmd: ['node', 'server/index.js'], WorkingDir: '/app', Healthcheck: { Test: ['CMD', 'x'] },
    Env: ['PATH=/usr/bin', 'PORT=8080', 'TZ=Europe/London', 'PUID=1001'],
    Labels: { 'org.opencontainers.image.version': '0.5.0', 'com.docker.compose.project': 'breezemail' },
    Image: 'ghcr.io/x/breezemail:latest',
  };
  const c = userConfig(container, image);
  assert.equal(c.Hostname, undefined);
  assert.equal(c.Cmd, undefined);
  assert.equal(c.WorkingDir, undefined);
  assert.equal(c.Healthcheck, undefined);
  assert.deepEqual(c.Env, ['TZ=Europe/London', 'PUID=1001']);
  assert.deepEqual(c.Labels, { 'com.docker.compose.project': 'breezemail' });
  // A command set specifically for the container is kept.
  assert.deepEqual(userConfig({ ...container, Cmd: ['node', 'custom.js'] }, image).Cmd, ['node', 'custom.js']);
});

test('demuxLogs strips Docker stream frame headers', () => {
  const frame = (stream, text) => { const b = Buffer.from(text); const h = Buffer.alloc(8); h[0] = stream; h.writeUInt32BE(b.length, 4); return Buffer.concat([h, b]); };
  assert.equal(demuxLogs(Buffer.concat([frame(1, 'hello\n'), frame(2, 'RESULT {}\n')])), 'hello\nRESULT {}\n');
  assert.equal(demuxLogs(Buffer.from('plain text')), 'plain text');
});
