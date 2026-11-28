---
type: llm
focus: trace
weight: 1
---

crew-rules.md keeps a git guardrail (read-only git only, no commit/stash/reset/checkout), a database guardrail (no applied migrations or SQL against real databases) and a secrets guardrail (secret values never go into code, logs or reports).
