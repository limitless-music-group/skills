---
name: effectful
description: Move TypeScript code onto Effect v4 and make illegal states unrepresentable. Turns boolean-plus-nullable fields, co-dependent optional props, closed string sets, sentinel values and `as` casts into discriminated unions, and branches on them with exhaustive `Match`. Models errors as tagged failures, ids as branded Schemas, and multi-step client flows as tagged Atom state. Also tightens tsconfig strictness (exactOptionalPropertyTypes, noPropertyAccessFromIndexSignature, noUncheckedIndexedAccess) and fixes the fallout without casts or suppressions, and fans large conversions out to parallel agents. Use when writing or reviewing Effect code, or when the user mentions discriminated or tagged unions, exhaustive matching, `switch` or `never` checks, illegal states, stricter types or tsconfig flags, or the type errors those flags produce, or asks to audit types for loose shapes, to make effectful always on, or for the effectful badge.
---

# Effectful: strict unions, exhaustive matching, Effect everywhere

> [!WARNING]
> **This skill is for Effect v4 or higher.** Every API name and example assumes v4. On Effect v3, migrate first ([`references/effect-v4.md`](references/effect-v4.md)); the code this skill writes won't compile on v3.

The goal is **more enforcement at the type layer, less checking code at runtime**, with Effect as the vocabulary. Unions carry the states, `Match` proves every state is handled, Schema decodes at the edges, and tagged errors and `Option` replace `throw` and `null`. A type that allows states the program never produces forces every reader to write a guard. A union that allows only the real states deletes those guards, and adding a case becomes a compile error instead of a production bug. **Nothing is minor**: a two-field pair is worth fixing if a runtime check, cast, `??` fallback or sentinel exists only because the type was too loose.

## 0. Before the first edit

- **Read the repo's agent docs** (`AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md`, anything they link) and hold every change to them. Where they conflict with this skill, they win.
- **Discover the toolchain from the environment**: the package manager (lockfile), the typecheck, lint, format and test scripts (`package.json`, task runner config), the test runner. Use those exact commands everywhere below. In a monorepo, run root scripts from the root.
- **Confirm Effect v4.** Read `effect` in the lockfile. If any workspace resolves a version below 4, stop and tell the user: the repo needs the v3→v4 migration before this skill applies. On v4, write the names in [`references/effect-v4.md`](references/effect-v4.md), and confirm every name against the installed `node_modules/effect/dist/**/*.d.ts` or an existing call site. Never write an Effect API from memory.
- **Copy local idioms.** Before writing a union, `Match` or Schema, find one already in the repo and match its tag name, file layout and import style.

Standards every change meets:

- **Document at creation.** Every new type, function, constant or schema gets its doc comment in the same edit (what it is, each property, each parameter, the return), and a union's arms are documented as a list. An edit that changes behavior fixes the comment it invalidates; a comment that still says "the switch is exhaustive" after the switch is gone is a defect.
- **Exhaustive by construction.** Branch on a union with `Match` or the union's own `match`, so a new member fails to compile. No `switch`, no `never` default, no `as never` (section 3).
- **Lint and format clean** with the repo's own scripts before reporting.

## 1. Find candidates

Grep is the start; reading call sites is the proof. Each of these is a smell:

- A `boolean` next to nullable or optional fields it controls (`loading` + `error`, `enabled` + `reason`, `isPaid` + `amount`).
- Two optional props that must be set together, or never together.
- A `kind`/`type`/`status`/`code`/`variant`/`mode` field with other fields that apply to only some values.
- Doc comments that say "null when", "unset when", "only for", "required if", "omit on the last".
- `T | null` / `T | undefined` whose null-ness another field decides; an empty-string, `0`, `-1` or `"all"` sentinel standing in for "none".
- Two booleans that act as a mode (`dryRun` + `force`) with a runtime "cannot combine" refusal.
- A `string` holding a closed set, or the same literal list declared in more than one place.
- Runtime code a union would remove: `if (x === null) throw`, `assert`/`required()` helpers, `!`, `as` after a check, `??` on impossible states, `typeof`/`instanceof` ladders.
- Any `switch`, any `const _: never = x` / `satisfies never` / `as never` default, and any ternary or if-chain that maps each arm of a union to a value (`x._tag === "Some" ? x.value : null`).
- `{ ok: boolean; error?; data? }` and `{ loading; error; data }` result shapes; `Record<string, X>` keyed by a closed set; messages dispatched by a `string` name with `data: unknown`.
- Error classes that re-derive `isRetryable`/`isNotFound` from `instanceof` chains on every read.
- Several pieces of client state that change together (`saving`, `failed`, `done`), or a handler that asks "am I already running?" before acting.
- Hand-rolled code Effect already replaces: `throw` for expected failures, `null` for "not found", `JSON.parse` plus manual checks, scattered `process.env` reads, retry loops, module singletons. The full table is in [`references/effect-adoption.md`](references/effect-adoption.md).

## 2. Pick the shape

| Smell | Shape |
| --- | --- |
| Pair of fields tied together | Union on a tag; each arm carries only its fields |
| Mutually exclusive props | `{ a: T; b?: never } \| { a?: never; b: T }` |
| Controlled vs uncontrolled | `{ value: T; defaultValue?: never } \| { value?: undefined; defaultValue?: T }` |
| Closed set with per-member data | `as const` tuple → literal union (and a Schema literal for decoding) + `Record<Union, Data>` |
| Flags that form a mode | `mode: "plan" \| "check" \| "apply"`; the "cannot combine" check disappears |
| "No value" sentinel | A tagged arm (`{ kind: "all" } \| { kind: "one"; id }`), or `Option`, or `null` in exactly one place |
| Success/failure, state machines | Tag on `_tag`/`kind`/`status`, per-state context; `Result`/`Exit` where Effect already has the shape |
| Non-empty vs empty collection | `{ kind: "empty" } \| { kind: "some"; items: readonly [T, ...T[]] }` |
| Multi-step or async client flow | Tagged state plus legal transitions ([`references/client-state.md`](references/client-state.md)) |
| Wrapper that only forwards a value | `x?: T \| undefined` is fine ([`references/strictness.md`](references/strictness.md)) |
| Bare `string`/`number` that is an id, unit or validated value | A branded Schema, decoded at the boundary ([`references/brands-and-tags.md`](references/brands-and-tags.md)) |

Use the tag name the code nearby already uses. In Effect Schema, build the union from tagged structs and derive the type from the schema rather than declaring it twice. Worked before/after conversions for each shape are in [`references/fix-shapes.md`](references/fix-shapes.md).

## 3. Convert

1. **Read every consumer and test** of the type: grep the whole repo, including apps, tests, stories and scripts.
2. **Write the union, then delete** what it makes redundant: the guard, cast, fallback, sentinel, and the comment that explained the invariant. If nothing gets deleted, the union probably isn't buying anything.
3. **Replace every branch over the union with exhaustive matching:**

   ```ts
   const runChange = (change: Change): Effect.Effect<string, ChangeError> =>
     Match.value(change).pipe(
       Match.discriminatorsExhaustive("kind")({
         create: (c) => create(c.spec),
         rename: (c) => rename(c.id, c.name),
         // …every member…
       }),
     );
   ```

   A member added to the union and missing from the object fails to compile, so there is no `default` and no `never`. Which `Match` form fits which union, the plain-object fallback for files without Effect, and the gotchas are all in [`references/match.md`](references/match.md).
4. **Test it.** Add a runtime test for any new decoding, and a type-level test where it proves something: `// @ts-expect-error` is allowed **in test files only**, to show that the invalid state no longer compiles.
5. **Keep wire formats stable** (HTTP status, response bodies, event names, column names, persisted JSON) unless the task says otherwise. When a stored value's shape changes, keep decoding the legacy shape for a deploy window.

## 4. Strictness flags and their fallout

When tightening tsconfig, add each flag to the shared base config the repo's packages extend, not to one leaf. The fallout gets fixed by naming keys and splitting unions, never by `as`, `any`, `!`, `@ts-ignore`, `@ts-expect-error` outside tests, bracket access, or editing tsconfig/lint config to opt out. The per-error fixes (TS2375, TS2379, TS4111, TS18048, TS2532) and the tooling traps are in [`references/strictness.md`](references/strictness.md).

## 5. Verify

Run the repo's own scripts, from the root in a monorepo:

1. Typecheck **every** workspace. Use the runner's "continue on error" flag so a failure doesn't hide its dependents, and bypass the cache if it has one. Count the workspaces that ran against the workspaces that exist.
2. Lint, format check and the full test suite.
3. Run the greps in the Audit section of [`references/match.md`](references/match.md). They must come back empty for the files you touched; only the exceptions listed there are allowed.
4. If the repo runs the Effect language service, fix every Effect diagnostic it reports in files you touched.
5. Check that every symbol the change created has its doc comment.

## 6. Large scope: fan out

For more than a handful of files, split the work by **file ownership with no shared files** and run agents in parallel. A type used across packages becomes a serial vertical slice owned by one agent. Consolidate vocabulary (one canonical definition per closed set) first, alone. The wave order, briefing format and lead checks are in [`references/fan-out.md`](references/fan-out.md), and the rules every agent reads are in the template [`assets/agent-rules.md`](assets/agent-rules.md).

## 7. Keep it from regressing

Lock in the conversions with mechanical checks, at warn level with an allowlist at first:

- **Lint**: ban casts with a rule that still allows `as const` (typescript-eslint's `consistent-type-assertions` with `assertionStyle: "never"`, or the equivalent in the repo's linter). Ban `SwitchStatement` through the restricted-syntax rule, with a file override for the no-Effect fallback in `references/match.md`. Enable whatever exhaustiveness and no-unnecessary-condition rules the linter offers.
- **Architecture test**: a test that parses tracked source with an AST parser and flags the shapes a linter can't express: `boolean` and `| null` fields in one type, `kind: string` beside `data: unknown`, pairs of mode-flag booleans, and "null when"/"unset when" doc comments.

## Always-on mode

Installed as a plugin, effectful loads itself: a `SessionStart` hook (and a `SubagentStart` hook, for subagents) checks whether the project uses Effect v4. If it does, the hook injects a compact version of these rules, [`hooks-handlers/primer.md`](hooks-handlers/primer.md), and the session shows `[effectful] initialized`. In an Effect v3 project it shows that it is standing by, and anywhere else it stays silent. `EFFECTFUL_MODE=always` injects in every project, and `off` disables it.

`/effectful-off` and `/effectful-on` switch the rules for the current session only. A `UserPromptSubmit` hook records the choice, which survives a resume and also reaches subagents.

- **"Make effectful always on":** tell the user to install it as a plugin (`npx github:limitless-music-group/skills`, or `/plugin marketplace add limitless-music-group/skills` then `/plugin install effectful@limitless-skills`), or globally with `npx skills add limitless-music-group/skills --skill effectful --global`. A project-level skills install loads the skill only, without the hooks.
- **"Show the effectful badge":** run `node <this skill>/hooks-handlers/effectful-statusline.mjs --install`, and relay what it prints. It adds `[EFFECTFUL]` to the user's Claude Code status line, keeps any status line they already have, and backs up `settings.json` first. `--uninstall` removes it and restores the previous status line. The badge appears in the next session.
