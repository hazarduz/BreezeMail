// One-shot update helper. BreezeMail starts this in a temporary container (from
// its own image) when you press "Update Now": it can't replace itself while
// running, so this helper pulls the new image, recreates the BreezeMail
// container and exits. BreezeMail reads the RESULT line from its logs afterwards
// and removes the helper.
import { recreate } from './docker.js';

const target = process.env.TARGET_CONTAINER;
const auth = process.env.REGISTRY_USERNAME && process.env.REGISTRY_TOKEN
  ? { username: process.env.REGISTRY_USERNAME, password: process.env.REGISTRY_TOKEN }
  : undefined;
const result = (ok, message) => console.log(`RESULT ${JSON.stringify({ ok, message, at: new Date().toISOString() })}`);

if (!target) {
  result(false, 'No container to update was given.');
  process.exit(1);
}
try {
  const r = await recreate(target, { auth, log: (m) => console.log(`[update] ${m}`) });
  result(true, r.message);
} catch (err) {
  result(false, err.message);
  process.exitCode = 1;
}
