# Rules for every worker, supervisor and manager on [BUILD NAME]

<!-- Copy to the scratchpad, fill every [bracket], delete this comment and every bracketed example you don't use. Keep the guardrail sections as written: each one exists because a past run broke something without it. validate-args fails while a [placeholder] is left. -->

Repo: `[absolute repo path]`. Branch: `[branch]`. Uncommitted work in progress is expected.

Read these first, in order. They are binding:

1. The repo's agent docs and every standards doc they link: [list them, e.g. `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, a style guide, an architecture doc; or "none: the conventions below are the standard"].
2. The approved plan: `[absolute plan path]`. Your task names the sections it implements. Build exactly what those sections say: the names, contracts, values and tests. When it contradicts the code or itself, or two readings give different contracts, data or security behavior, stop and return `needs_decision`. Settle smaller gaps from the neighboring code and report them under `deviations`.
3. [When the work applies a skill] The skill and the references its rules rely on: [e.g. the effectful skill's `SKILL.md`, `references/match.md`, `references/brands-and-tags.md`, `references/fix-shapes.md`].
4. [When the repo has them] The domain docs: [the glossary, the ADRs that touch your area, each package's README and changelog].

## Goal

[One paragraph: what the build achieves, and the architectural pillars every task honours, e.g. "every capability is a service with a live and a test implementation; independent work runs concurrently; all input is decoded at the boundary".]

## Decisions already made (settled; build on them)

- [Conventions: package layout, import aliases, export maps.]
- [Work already on disk that tasks verify instead of redoing.]
- [Dependency pins: exact versions, each at least 2 weeks old.]
- [Platform choices made during scouting, with the reason: "use the framework's built-in rate limiter; no new dependency".]
- [Data: whether migrations may be generated, and that none are ever applied.]
- [Known gotchas of the stack: renamed APIs, units, stale doc paths.]

## Conventions, by example (copy these)

- [For each kind of code the tasks write: the kind, then one existing `file:line` that does it right. For example: a service and its test implementation, an error type, an endpoint, a component, a test.]

## Standards checklist (supervisors and the manager fail work on any miss)

[Turn each binding doc into lines a reviewer can check, citing the doc. Delete the examples that don't apply, and add the repo's own:]

- **Documentation at creation.** Every new exported symbol has a doc comment in the same edit, covering each property and parameter, with an example where sibling files have one. Existing comments are kept, and those the change made false are updated.
- **Types.** Make illegal states unrepresentable: discriminated unions over boolean-plus-nullable pairs, exhaustive matching, ids and units validated at the boundary, errors classified once, `| undefined` only on pure forwarding props, named keys.
- **Platform.** Use what the language, framework and installed libraries already ship, confirmed against the installed type declarations, before writing a helper.
- **Toolchain.** [Package manager, runtime, test runner and config-loading rules from the repo's standard.] Lint and format are clean on changed files.
- **Quality.** [When scanners are configured] The quality command reports nothing in the files you own, old findings included. [Framework rules the scanners enforce, e.g. "no state derived in effects, stable list keys".]
- **Domain docs.** Use the glossary's vocabulary. State an ADR conflict as `Contradicts ADR-000N … because …`. Update a package's README when its public shape changes, and add a dated changelog entry where the package keeps one.

## Guardrails

1. **Shared tree.** Other agents and the user edit the same working tree.
   - Re-read a file right before editing it.
   - Edit only files that match your task's ownership globs. Everything else becomes a `handoffs` entry.
   - A changed file you didn't write belongs to someone else. Leave it as it is.
   - Format only your own files.
2. **Git.** Read-only `git status`, `git diff` and `git show` only. Commits, branches, refs, worktrees, git snapshots, staging, stashes, resets, checkouts, restores and cleans all stay with the user, the manager included. A stash or checkout on a shared tree silently takes other agents' and the user's work.
3. **Data.** Schema files and generated migrations are fine. Applying migrations, running SQL against any real database and using database tools or MCP servers all stay with the user.
4. **Secrets.** Secret values (`.env` contents, keys, tokens, credentials) never go into code, tests, fixtures, logs or reports. Refer to a secret by its name.
5. **Compiler escape hatches stay out of source:** no type assertions, `any`, non-null assertions or `@ts-ignore` [plus what the check preset bans, e.g. `switch`, `never` defaults, `obj["KEY"]`]. `@ts-expect-error` appears only in tests, to prove an invalid state doesn't compile.
6. **No sequential awaits over independent work**, in source, tests and scripts. Independent work runs concurrently, with a concurrency limit where it fans out. Ordered work says why it is ordered. Never silence the rule.
7. **Config files** (tsconfig, lint, format and scanner config) stay as they are, and no finding is silenced with a comment. Those calls are the user's.

## Verify before reporting (each package you touched)

- Run the package's type-check and tests ([exact commands, run from where]). An error in a file outside your ownership is "in flight": report it and leave it.
- Run the `crew-check` command from your prompt. Fix every finding in your own files. It writes nothing in the repo.
- Run the quality command from your prompt, when there is one. Fix every finding in your own files.
- Type-check the direct consumers of what you changed.
- Root-level gates belong to the manager.

## Severity (supervisors and the manager)

- **blocker**: breaks an acceptance criterion, the plan, a rule in this file, security, data safety, ownership, types or tests, or makes a doc or comment false. It bounces the task.
- **nit**: breaks none of those. It is reported to the user and never bounces.
- The first pass lists every blocker. A re-review verifies that list and may add only regressions, unmet criteria, and security or data-loss faults.

## Worker report (structured output)

- `files_changed`
- `plan_items_done` (quote the plan bullets) and `plan_items_not_done` (each with its reason)
- `ac_results`: every AC id, met or not, with `file:line` or command output
- `feedback_results`: every checklist id you were sent, `fixed`, `disputed` or `not_done`, with evidence
- `needs_decision`: question, evidence, options, recommendation. Empty when there is none
- `deviations`, `handoffs`, `behavior_changes`
- `verification`: the commands you ran and their results

An honest "not done" costs one bounce. A false "done" costs the whole build.
