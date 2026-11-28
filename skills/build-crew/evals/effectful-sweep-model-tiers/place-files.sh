#!/usr/bin/env bash
# Three packages with loose shapes for an effectful sweep, committed in a git repo.
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q
git add -A
git -c user.email=eval@example.com -c user.name=eval commit -qm "scaffold"
