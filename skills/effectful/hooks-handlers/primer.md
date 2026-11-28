EFFECTFUL MODE ACTIVE — this project uses Effect {{VERSION}}. Write all new and changed TypeScript to these rules without being asked:

- Model states as discriminated unions. A boolean beside the fields it controls, co-dependent optional props, a sentinel (`""`, `0`, `"all"`) or a `string` holding a closed set becomes a union on a tag, each arm carrying only its own fields.
- Branch exhaustively with `Match` (`Match.discriminatorsExhaustive`, `Match.tagsExhaustive`, `Match.when` + `Match.exhaustive`) or the type's own `match` (`Option`, `Exit`, `Result`). No `switch`, no `never` defaults, no `orElse` on a closed union. A lookup with no behavior is a `Record<Union, Value>` with `satisfies`.
- Failures are tagged errors in the error channel (`Data.TaggedError`, or `Schema.TaggedErrorClass` across a wire), classified once at construction and recovered with `Effect.catchTag(s)`. Never `throw` for an expected failure.
- "Not found" is `Option`. Results are `Result` or a failing Effect. Outside input is decoded with Schema at the boundary. Ids and units are branded Schemas. Environment comes through `Config`.
- Async and resource work is `Effect.gen`, `Effect.forEach` with a concurrency, `Effect.acquireRelease`, `Effect.retry` with a `Schedule`. Run an Effect only at the edge.
- Never silence the compiler: no `as` casts (`as const` is fine), `any`, `!`, `@ts-ignore`, or `@ts-expect-error` outside tests.
- Use Effect v4 names (`Result` not `Either`, `Schema.Literals([...])`, `Schema.Union([...])`, `Context.Service`) and confirm each against `node_modules/effect/dist/**/*.d.ts` before writing it.

For a conversion, an audit, stricter tsconfig flags or anything beyond these rules, load the full skill: invoke `effectful` (its SKILL.md is at {{SKILL_PATH}}).
