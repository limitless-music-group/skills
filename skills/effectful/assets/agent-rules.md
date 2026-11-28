# Rules for every discriminated-union worker agent

<!--
Template. Copy to a scratch path, fill every [bracketed] section, and tell every
worker to read it FIRST. Delete this comment in the copy.
-->

Repo: **[repo root path; language, runtime, package manager, exact Effect v4 version, schema and DB tooling]**. This work assumes **Effect v4 or higher**; if a workspace resolves an older `effect`, stop and report it. Read the repo's agent docs (**[AGENTS.md / CLAUDE.md / linked standards]**) before anything else. They are binding, and they win over this file where the two conflict.

## Goal

Stronger type-level enforcement and **less** runtime checking code. Everywhere a type, props type, Schema or return type can be a discriminated union, make it one. Everywhere an if-chain, ternary or lookup runs over a closed literal set, make it an exhaustive `Match` or a `Record<Union, …>`, so adding a member is a compile error. Nothing is minor. Delete the guards, casts, `??` fallbacks, `throw`s and sentinel values the union makes unnecessary.

## Your scope and findings

Ownership scope: **[directories / files this agent may edit]**.

Findings file: **[path]**. Already done by earlier waves: **[list, so you skip it]**. Findings predate earlier waves: check each one against the file on disk first, and find code by name, since line numbers drift. Do **every** remaining finding in your scope. Where a finding is low confidence or a call site contradicts it, decide on the evidence and say so in your report.

## Decisions already made (do not re-litigate)

**[Canonical spellings and tag names; files not to edit; wire values that stay.]**

Wire formats (HTTP status, response bodies, event names, column names, persisted JSON) don't change unless your brief says so. When you change a response schema, update every in-repo consumer and test in the same pass.

## Hard rules

1. **Toolchain.** Use only **[package manager and runner commands]**. Tests use **[test runner]**; run an Effect in a test with **[the repo's pattern, e.g. `Effect.runPromise` or the test integration]**.
2. **Schemas.** **[Schema library]** is the only schema system. Table and row schemas come from **[generator]**; don't restate a table by hand.
3. **Strict config.** The tsconfig enables **[flags]**. Don't edit any tsconfig, lint or format config.
4. **No silencing.** No `as` casts, `any`, `!` assertions, `@ts-ignore`, or `@ts-expect-error` in source. `@ts-expect-error` is allowed **only in test files**, to prove an invalid state no longer compiles. Remove existing ones your change makes unnecessary.
5. **Name keys.** No bracket access `obj["KEY"]` to get past `noPropertyAccessFromIndexSignature`. Name the keys (interface or Schema decode) or destructure. For bundler-inlined env, follow the skill's `references/strictness.md`. If brackets are truly required, stop and report.
6. **Optional props.** Under `exactOptionalPropertyTypes`, add `| undefined` only to a pure forwarding prop. When absence carries meaning, it's a union. For a third-party target you can't widen, omit the key: `...(x === undefined ? {} : { x })`.
7. **Exhaustive matching.** Branch on a union with `Match`, the union's own `match`, or a module `match` (`Option`, `Exit`, `Result`), per the skill's `references/match.md`. No `switch`, no `never` default, no `orElse` on a closed union.
8. **Brands and errors.** Ids, units and validated values become branded Schemas in **[domain module path]**, decoded at the boundary, never `as Brand`. Errors are tagged and classified once at construction. See the skill's `references/brands-and-tags.md`.
9. **Comments.** Keep every existing comment in files you edit, and update the ones your change makes false. Every symbol you create gets its doc comment in the same edit: each property, parameter and return.
10. **Shared working tree.** Other agents and the user edit the tree at the same time. Re-read a file immediately before editing it. Edit only files in your scope; list anything outside it under Handoffs. Don't revert, stash, reset or reformat files you don't own. Don't commit, push or touch git state. Format only your own files, never the whole repo.
11. **Database safety.** Never run migrations or SQL against a real database. You may write schema changes and generate a migration file with the repo's tooling, exercised only by the local test harness. Report any column drop, table drop, or `NOT NULL` on an existing column as "needs owner approval".
12. **Consumers.** When a union changes a public type, update every in-repo consumer and test (grep the whole repo) so every workspace still type-checks.
13. **Tests.** Add a runtime test for new parsing or decoding, and a type-level test where it proves something.
14. **Effect diagnostics.** If the repo runs the Effect language service, fix every diagnostic it reports in files you touched.

## Verify before reporting (per package you touched)

- **[Scoped typecheck command]** → zero errors, in your packages and in the packages that consume what you changed.
- **[Scoped test command]** → pass. Separate genuine pre-existing failures from yours, and report environmental skips.
- **[Lint and format-check commands on your changed files]** → clean.
- The audit greps in the skill's `references/match.md`, run over your changed files → no new hits.
- Don't run root-wide checks. The lead does that.

## Report (under 500 words, no praise)

1. Files changed, grouped by package.
2. Unions and exhaustive matches made: name, the union in one line, the runtime code removed.
3. Findings you deliberately didn't do, with the evidence.
4. Handoffs: changes needed outside your scope (file, what).
5. Behavior changes a reviewer must know about.
6. Verification results.
