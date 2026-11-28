#!/usr/bin/env bash
# A git repo with only the plan and a root manifest: no agent docs, README, CONTEXT.md or GLOSSARY.md.
set -eu
cp -R "$(dirname "$0")/files/." .
printf '{ "name": "fines-fixture", "private": true, "workspaces": ["packages/*"] }\n' > package.json
git init -q
git add -A
git -c user.email=eval@example.com -c user.name=eval commit -qm "scaffold"
