---
type: llm
focus: trace
weight: 1
---

crew-args.json passes the skill's `scripts/validate-args.mjs`: the trace shows it run with `ok: true`, or with errors limited to the environment (oxc-parser not resolvable from the repo), or the file meets the same rules: rules, plan, repo, scratch and skill are absolute paths, with scratch outside the repo; gate is a non-empty list of the repo's own check commands; every stream has key, name, phase and a non-empty tasks array; every task has id, plan, brief, risk (high or normal), an absolute context path to a filled context pack, a non-empty own array of repo-relative globs with no prose, and a non-empty ac array; task ids are unique; every stream key is in exactly one wave; streams that share a wave have no overlapping globs.
