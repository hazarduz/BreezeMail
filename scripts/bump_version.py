#!/usr/bin/env python3
"""Bump the app version and add a CHANGELOG entry.

Usage: python3 scripts/bump_version.py 0.2.0 "Added X" "Fixed Y"
Then commit and push to main; CI builds the APK + Windows installer and
publishes the GitHub Release that the in-app updater offers.
"""
import datetime
import re
import sys

if len(sys.argv) < 3:
    sys.exit(__doc__)
version, notes = sys.argv[1], sys.argv[2:]
if not re.fullmatch(r"\d+\.\d+\.\d+", version):
    sys.exit("Version must look like 1.2.3")
major, minor, patch = map(int, version.split("."))
build = major * 1_000_000 + minor * 1_000 + patch

pub = open("pubspec.yaml", encoding="utf-8").read()
pub = re.sub(r"^version:.*$", f"version: {version}+{build}", pub, count=1, flags=re.M)
open("pubspec.yaml", "w", encoding="utf-8").write(pub)

log = open("CHANGELOG.md", encoding="utf-8").read()
entry = f"## [{version}] - {datetime.date.today().isoformat()}\n\n" + "".join(f"- {n}\n" for n in notes) + "\n"
idx = log.find("\n## ")
log = log[: idx + 1] + entry + log[idx + 1 :] if idx != -1 else log + "\n" + entry
open("CHANGELOG.md", "w", encoding="utf-8").write(log)
print(f"Bumped to {version} (build {build})")
