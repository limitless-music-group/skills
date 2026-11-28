# Hand-rolled code Effect replaces

Each row is a smell (left) and the Effect v4 module that replaces it (right). Convert a row when you touch the code it lives in, and convert it repo-wide when the hand-rolled version keeps causing bugs. Confirm every name in the installed `.d.ts` ([`effect-v4.md`](effect-v4.md)).

| Hand-rolled | Effect |
| --- | --- |
| `throw` for an expected failure, `try`/`catch` around it | A tagged error in the error channel; recover with `Effect.catchTag` / `Effect.catchTags` ([`brands-and-tags.md`](brands-and-tags.md)) |
| Wrapping a promise or throwing API | `Effect.tryPromise` / `Effect.try`, mapping the cause into a tagged error once |
| `async`/`await` chains, `.then` ladders | `Effect.gen` |
| Returning `null`/`undefined` for "not found" | `Option`; `Option.fromNullable` at the boundary with code that returns null |
| `{ ok, data, error }` result objects | `Result`, or a failing `Effect` |
| `JSON.parse` plus manual field checks, `as` on parsed data | A Schema decode (`Schema.decodeUnknownEffect`) at the boundary |
| `process.env.X` reads scattered through the code | `Config`, read once in a layer ([`strictness.md`](strictness.md)) |
| Retry loops, `setTimeout` backoff, hand-rolled timeouts | `Effect.retry` with a `Schedule`, `Effect.timeout` |
| `Promise.all` with a hand-rolled concurrency limit | `Effect.all` / `Effect.forEach` with `{ concurrency }` |
| Open/close pairs in `try`/`finally` | `Effect.acquireRelease` in a scope |
| Module-level singletons, imported clients, global mocks in tests | A service plus a `Layer`; tests provide a test layer |
| `let` state shared across async callbacks | `Ref` (or `SynchronizedRef` when updates are effectful) |
| `Date.now()` / `new Date()` inside logic | `Clock`, so tests control time with the test clock |
| `console.log` diagnostics | `Effect.log*` with annotations and spans |
| `if`/`switch` over a union | `Match` ([`match.md`](match.md)) |
| `useState` flags that move together | Atom state with legal transitions ([`client-state.md`](client-state.md)) |
| Bare `string` ids and units | Branded Schemas ([`brands-and-tags.md`](brands-and-tags.md)) |

Run an Effect only at the edge (the entry point, a request handler, a test). An `Effect.run*` call inside library code is a smell of its own: return the Effect and let the caller run it.
