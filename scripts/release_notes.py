#!/usr/bin/env python3
"""Print the CHANGELOG.md section for a version (used as GitHub release notes)."""
import re
import sys

version = sys.argv[1]
text = open("CHANGELOG.md", encoding="utf-8").read()
pattern = re.compile(r"^## \[?v?" + re.escape(version) + r"\]?.*?$(.*?)(?=^## |\Z)", re.M | re.S)
m = pattern.search(text)
print(m.group(1).strip() if m else f"BreezeMail {version}")
