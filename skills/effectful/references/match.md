# Exhaustive matching

Every branch over a union is written so that adding a member fails to compile. Names are Effect v4 ([`effect-v4.md`](effect-v4.md)); confirm each against the installed `.d.ts`.

## Pick the form

| The value is | Write |
| --- | --- |
| A union tagged on `_tag` | `Match.value(x).pipe(Match.tagsExhaustive({ A: …, B: … }))`, or the `Match.valueTags` shorthand |
| A union tagged on another field (`kind`, `type`, `status`) | `Match.value(x).pipe(Match.discriminatorsExhaustive("kind")({ … }))` |
| A literal union (`"draft" \| "live"`) with behavior per member | `Match.value(x).pipe(Match.when("draft", …), Match.when("live", …), Match.exhaustive)` |
| A literal union mapped to plain data, no behavior | `Record<Union, Value>`: `const LABEL = { draft: "Draft", live: "Live" } satisfies Record<Status, string>` |
| `Option`, `Exit`, `Result` | That module's `match` (`Option.match(o, { onNone, onSome })`); confirm the handler key names in the `.d.ts` |
| A `Data.TaggedEnum` | Its own `$match`, and `$is` for a one-arm guard |
| A Schema-built tagged union that exposes `match` | That `match`, so the schema stays the single source of truth |
| Tagged errors in an Effect's error channel | `Effect.catchTag` / `Effect.catchTags`, never `instanceof` or message matching |
| An open type (`string`, `unknown`) | `Match.orElse` is legitimate here and only here |

Reusable matchers: hoist `Match.type<Change>().pipe(…, Match.exhaustive)` to module scope instead of rebuilding `Match.value(x)` on every call in a hot path.

**Files that can't import Effect** (a config file, a build script, a package with a hard no-dependency rule): use a `Record<Union, Value>` lookup for data. For behavior, a `switch` with **no `default`** inside a function with an explicit return type is the fallback: a missing member becomes TS2366 ("Function lacks ending return statement"), with no `never` needed. Pair it with the linter's switch-exhaustiveness rule. This is the only place a `switch` belongs.

## Gotchas

- **`orElse` turns exhaustiveness off.** A `Match.orElse` on a closed union compiles forever, including after a member is added. Replace it with `Match.exhaustive` and handle the remaining members by name.
- **Predicates that don't narrow.** `Match.when((x) => x.count > 0, …)` with a plain boolean predicate doesn't remove anything from the remaining type, so `Match.exhaustive` can't prove coverage. Match on literal or object patterns, or pass a refinement (`(x): x is A => …`).
- **`Match.tag` means `_tag`.** For any other discriminant use the `discriminator*` family; a hand-written `when({ kind: "a" })` works but loses the per-tag object form.
- **Effect arms with different error types.** Each arm can return a different `Effect`. Annotate the enclosing function's return type (`Effect.Effect<A, E1 | E2, R>`) so the arms unify and a wrong arm errors at the arm, not at a distant caller.
- **Nested unions.** Match the outer tag, then match the inner union inside the arm. Flattening both into compound predicates loses exhaustiveness on the inner one.
- **Booleans are fine.** `if (flag)` over a plain `boolean` is a two-arm union with no data; don't route it through `Match`.
- **One-arm guards.** An early return that narrows (`if (Option.isNone(o)) return fallback`) is allowed. Use the module's refinement (`Option.isNone`, `Exit.isFailure`, `$is("A")`) rather than comparing `_tag` by hand.

## Audit

Run over the files you touched (or the whole repo for an audit). Each command must come back empty apart from the listed exceptions.

```bash
rg -n -t ts -g '!*.d.ts' '\bswitch\s*\('                                  # switch statements
rg -n -t ts -g '!*.d.ts' ':\s*never\s*=|satisfies\s+never|\bas\s+never\b' # never defaults
rg -n -t ts -g '!*.d.ts' '\.(_tag|kind|type|status|mode)\s*[!=]==?\s*[\x22\x27\x60]' # hand-rolled tag comparisons
rg -n -t ts -g '!*.d.ts' --pcre2 '\bas\s+(?!const\b)[A-Za-z{\[(]'         # casts (as const excluded)
rg -n -t ts -g '!*.d.ts' '@ts-(ignore|nocheck)'                           # suppressions
rg -n -t ts -g '!*.d.ts' -g '!*.{test,spec}.*' '@ts-expect-error'         # expect-error outside tests
rg -n -t ts -g '!*.d.ts' '\w[!]\.|\w[!]\)|\w[!];'                         # non-null assertions
```

The cast and non-null patterns also match prose in comments and strings; read each hit before acting on it.

Allowed hits:

- A `switch` in a file that can't import Effect, written as the no-`default` fallback above.
- A one-arm early-return guard, though the refinement form is preferred.
- Casts and suppressions that predate the change in files you didn't own, listed in your report rather than silently left.
