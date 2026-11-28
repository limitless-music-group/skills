#!/usr/bin/env bash
# A git repo with the plan committed, so crew-check and validate-args can run.
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q
git add -A
git -c user.email=eval@example.com -c user.name=eval commit -qm "scaffold"
