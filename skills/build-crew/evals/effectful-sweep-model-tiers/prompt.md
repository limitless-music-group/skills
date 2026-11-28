---
tags: [skill-creator]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Read, Glob, Grep, Skill, Write, Edit, Bash]
---

fan out /effectful across packages/catalog, packages/lending and packages/reminders using the worker supervisor manager setup. use haiku for the workers and sonnet for the supervisors to keep it cheap. just prep the crew config (rules file + args json, save as crew-rules.md and crew-args.json here), dont kick it off.
