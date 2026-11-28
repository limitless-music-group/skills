#!/usr/bin/env bash
# A git repo with the plan committed, then uncommitted work on top, as the prompt says.
set -eu
cp -R "$(dirname "$0")/files/." .
git init -q
git add -A
git -c user.email=eval@example.com -c user.name=eval commit -qm "scaffold"
mkdir -p packages/holds/src
printf '/** Work in progress. */\nexport const draft = true;\n' > packages/holds/src/draft.ts
printf '\n- Draft note: waiting holds may expire after 30 days.\n' >> plan.md
