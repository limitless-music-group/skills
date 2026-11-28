# Fanning out a large conversion

For more than a handful of files, one lead plans and verifies while worker agents convert in parallel. The lead owns the root-wide checks; workers own disjoint files. When the `build-crew` skill is installed, it runs these waves with supervisor review, mechanical checks (use its `effectful` check preset) and gates between waves.

## Waves

Run each wave to completion, then verify it, before starting the next.

1. **Survey (read-only, parallel).** Review agents each take a slice of the codebase and write a findings file: `path:line`, the current shape, the proposed union, a confidence, and the runtime code it would delete. They edit nothing.
2. **Vocabulary (one agent, alone).** Consolidate every closed set to one canonical definition and spelling, and fix the import sites. Everything after builds on these names, so this wave runs serially before any parallel work.
3. **Leaves (parallel).** Each agent owns one package or directory with no shared files and converts every finding in it.
4. **Verticals (serial).** A type that crosses packages (shared by a server, a client and a worker) goes to one agent that owns every file along the slice. Run these one at a time, or in parallel only when their file sets are disjoint.
5. **Flags.** Flip any new strictness flags in the shared base config, then fan out the fallout by ownership, the same way as wave 3.
6. **Lock-in (lead).** The lead adds the regression checks from SKILL.md section 7.

## Briefing a worker

Copy [`../assets/agent-rules.md`](../assets/agent-rules.md) to a scratch location, fill in its bracketed sections once per wave, and give every worker:

- the path to that rules file, to read first;
- its **ownership scope**: the exact directories or files it may edit;
- the findings file, plus which findings earlier waves already did;
- the verify commands for its scope.

## Lead checks after each wave

- **Scope.** Diff each worker's changed files against its ownership scope, and revert or reassign anything outside it.
- **Root checks.** Run the full root typecheck, lint, format check and tests (SKILL.md section 5). Workers only check their own scope.
- **Handoffs.** Collect every worker's handoffs and schedule them in the next wave, assigned to the owner of those files.
- **Skipped findings.** Read the "did not do" list. Accept a skip backed by evidence; reassign a skip that has none.
- **Behavior changes.** Collect them into the change description for human review.
