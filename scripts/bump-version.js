#!/usr/bin/env node
// Bump the version and add a CHANGELOG entry, e.g.
//   node scripts/bump-version.js 0.2.0 "Added X" "Fixed Y"
// Commit and push: CI builds the image and publishes the Release that
// BreezeMail's "Update Now" picks up.
import fs from 'node:fs';

const [version, ...notes] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version || '') || !notes.length) {
  console.error('Usage: node scripts/bump-version.js 1.2.3 "What changed" ["Another change"]');
  process.exit(1);
}
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
pkg.version = version;
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
lock.version = version;
if (lock.packages?.['']) lock.packages[''].version = version;
fs.writeFileSync('package-lock.json', JSON.stringify(lock, null, 2) + '\n');

const log = fs.readFileSync('CHANGELOG.md', 'utf8');
const entry = `## [${version}] - ${new Date().toISOString().slice(0, 10)}\n\n${notes.map((n) => `- ${n}`).join('\n')}\n\n`;
const i = log.indexOf('\n## ');
fs.writeFileSync('CHANGELOG.md', i === -1 ? `${log}\n${entry}` : log.slice(0, i + 1) + entry + log.slice(i + 1));
console.log(`Bumped to ${version}`);
