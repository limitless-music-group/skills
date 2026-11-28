# Effect v4 names this skill uses

> [!WARNING]
> **This skill targets Effect v4 or higher.** Every example uses v4 names. On v3, migrate first with the official v3→v4 migration guide (`migration/` in the `effect-smol` repository), because the shapes this skill writes won't compile there.

Confirm every name in `node_modules/effect/dist/**/*.d.ts` or an existing call site before writing it. This table records the names that most often get written wrong from memory. The right column is the v3 spelling: finding it in the repo means legacy code that predates the migration.

| Concept | Write (v4) | Legacy (v3) spelling |
| --- | --- | --- |
| Success-or-failure value | `Result` (`effect/Result`) | `Either` (`effect/Either`) |
| Literal set schema | `Schema.Literals(["a", "b"])`; `Schema.Literal("a")` is a single literal | `Schema.Literal("a", "b")` (variadic) |
| Union schema | `Schema.Union([A, B])` | `Schema.Union(A, B)` |
| Subset of a literal schema | `Schema.Literals([...]).pick([...])` | `Schema.pickLiteral(...)` |
| Schema-backed error class | `Schema.TaggedErrorClass` | `Schema.TaggedError` |
| Pattern refinement | `Schema.check(Schema.isPattern(re))` | `Schema.pattern(re)` |
| Effectful decode | `Schema.decodeUnknownEffect` | `Schema.decodeUnknown` |
| Sync decode to a result | `Schema.decodeUnknownExit` | `Schema.decodeUnknownEither` |
| Service definition | `Context.Service` | `Context.Tag` |
| Reactive client state | `Atom`, `AtomRegistry`, `AsyncResult` from `effect/unstable/reactivity` | A separate package outside `effect` |

`Match` keeps its core vocabulary: `Match.value`, `Match.type`, `Match.tag`, `Match.tagsExhaustive`, `Match.valueTags`, `Match.discriminatorsExhaustive`, `Match.when`, `Match.exhaustive`, `Match.orElse`.

## Traps

- **Two `effect` copies.** In a monorepo, a workspace pinned to an older major gets its own copy of `effect`, and its types don't match the other copy. Check that every workspace resolves the same v4 version before blaming the code.
- **`effect/unstable/*` modules** can change in minor releases. Re-check their names after a bump.
- **Prereleases.** Early v4 prereleases renamed some APIs between releases. If a name here doesn't exist in the installed `.d.ts`, the installed version wins.
