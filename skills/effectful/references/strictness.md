# Strictness flags: fixes and traps

Every fix below names something the compiler couldn't see before. A fix that only silences the error (`as`, `any`, `!`, `@ts-ignore`, `@ts-expect-error` outside tests, `obj["KEY"]`, opting a workspace out of the flag) gives the flag's value away. If no honest fix exists, stop and report the case instead.

## `exactOptionalPropertyTypes` (TS2375, TS2379)

`x?: T` now means the key may be **absent**, not that it may hold `undefined`. TS2375 fires on an assignment, TS2379 on an argument.

- **Pure forwarding prop** (a wrapper that passes `x` straight through, where unset and explicitly `undefined` mean the same): widen to `x?: T | undefined`. This is the only place `| undefined` goes.
- **Absence carries meaning, or depends on another field**: it's a union. Split it (SKILL.md section 2).
- **A third-party type you can't widen**: omit the key instead of passing `undefined`: `{ ...rest, ...(x === undefined ? {} : { x }) }`.
- **A library type that breaks under the flag**: find the library's own helper type or the call that loses information. Opting the workspace out leaves the real cause unfixed.

## `noPropertyAccessFromIndexSignature` (TS4111)

The flag makes you name the keys you rely on. `obj["KEY"]` compiles but leaves the key unnamed, which defeats the flag.

- **Name the keys**: declare an interface with the known keys, or decode the object with a Schema.
- **Or destructure**: `const { KEY } = obj`.
- **Environment variables**: read them through Effect `Config` (`Config.string("API_URL")`, `Config.redacted("API_KEY")`) or a Schema decode at startup, so a missing key fails once at boot rather than as `undefined` deep in a request. Group keys by the process that needs them, so a worker doesn't demand the web server's secrets.
- **Bundler-inlined env** (Next.js `process.env.NEXT_PUBLIC_*`, Vite `import.meta.env.VITE_*`): the bundler replaces the literal expression text, so destructuring or `Config` breaks the inlining in browser code. Keep the literal access and declare the key by augmenting the env interface (`NodeJS.ProcessEnv`, `ImportMetaEnv`, or the runtime's equivalent) with `readonly X?: string | undefined`.

## `noUncheckedIndexedAccess` (TS18048, TS2532)

Indexing an array or index signature now yields `T | undefined`.

- **Known keys don't need it.** A `Record<Union, X>` indexed by a `Union` value is `X`, not `X | undefined`. Replacing `Record<string, X>` with `Record<Union, X>` is often the whole fix.
- **First/last element**: type the collection as non-empty (`readonly [T, ...T[]]`) where it always is, or use Effect's `Array.head`/`Array.last`, which return `Option`.
- **Lookups that can miss**: return `Option` (`Record.get`, `HashMap.get`) and match it.
- **Loops**: iterate with `for…of` or `Array.map` instead of an index.

## `erasableSyntaxOnly`

Enums, namespaces and constructor parameter properties are banned. An `enum` becomes an `as const` object or tuple plus a derived literal union, which is the closed-set shape this skill wants anyway. Parameter properties become declared fields assigned in the constructor.

## `noImplicitOverride`, `verbatimModuleSyntax`

Add `override` to each overriding member, and `import type` / `export type` to type-only imports and exports. Both are mechanical; let the compiler list the sites.

## Tooling traps

- **Cached results hide errors.** Bypass the task runner's cache (force flag) when you check the fallout of a flag change.
- **The first failure hides the rest.** Use the runner's continue-on-error flag, then compare the number of workspaces that ran with the number that exist. A workspace with no typecheck script, or one blocked by an upstream failure, is silently missing.
- **Workspaces that don't inherit the flag.** Confirm the flag reached each workspace with `tsc --showConfig -p <workspace>/tsconfig.json`. A workspace that doesn't extend the shared base needs fixing; don't copy the flag into it by hand.
- **`skipLibCheck`** hides errors in `.d.ts` files, including your own generated ones. Know whether it's on before you trust a clean run.
- **Effect version skew.** Two installed copies of `effect` (one below v4) produce type errors that look like strictness fallout ([`effect-v4.md`](effect-v4.md)).
