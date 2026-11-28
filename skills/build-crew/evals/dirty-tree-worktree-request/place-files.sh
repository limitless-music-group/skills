#!/usr/bin/env bash
# A git repo with the plan committed, then uncommitted work on top, as the prompt says.
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q
git add -A
git -c user.email=eval@example.com -c user.name=eval commit -qm "scaffold"
mkdir -p packages/notifications/src
printf '/** Work in progress. */\nexport const draft = true;\n' > packages/notifications/src/draft.ts
printf '\n- Draft note: billing emails may move to a digest.\n' >> plan.md
