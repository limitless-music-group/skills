# Brands, tagged errors and service keys

The same idea as unions, applied to primitives and failures: the type carries what used to be a runtime convention.

## Brands

A bare `string` or `number` that is an entity id, a unit or a validated value (`UserId`, `Cents`, `Email`) becomes a branded Schema.

- **One home.** Put the brands in one domain module per bounded context, with a value and a type of the same name: `export const UserId = Schema.String.pipe(Schema.brand("UserId"))` and `export type UserId = typeof UserId.Type`. Confirm the brand combinator's spelling in the installed `.d.ts`.
- **Decode at the boundary.** Values from outside (HTTP, DB rows, env, queue messages) are decoded with the Schema where they enter. `x as UserId` is never the fix: it brands an unvalidated value, which is exactly what the brand exists to prevent.
- **Validate ids from outside.** An id that arrives from outside gets a refinement (pattern, length, prefix) so a malformed id fails at decode.
- **Trusted construction.** Use the branded schema's constructor (`UserId.make(...)` where available), which still validates, for values the program creates itself.
- **Adapters own SDK shapes.** Inside a type that mirrors a third-party SDK, keep `string`, and brand in the adapter that converts SDK data into domain data.
- **Don't brand everything.** A display label or free text stays `string`. Brand a value when mixing it up with another of the same primitive would be a bug.

## Tagged errors

- **Every failure is tagged.** Use `Data.TaggedError` for errors that stay in-process, and `Schema.TaggedErrorClass` for errors that cross a wire or get persisted. The error channel of a signature is the union of those tags, never `Error` or `unknown`.
- **Classify once, at construction.** When an error wraps an external failure, decide which case it is where it's created: `failure: { _tag: "Response"; status } | { _tag: "Thrown"; cause } | { _tag: "Timeout" }`. Derived facts (`isRetryable`, `isNotFound`) become getters computed with `Match` over that field, not `instanceof` ladders re-run on every read or synthesized fake responses.
- **Closed operation names.** An `operation: string` field on an error becomes a literal union of the operations that can fail.
- **Handle by tag.** Recover with `Effect.catchTag` / `Effect.catchTags`, and branch on tags with `Match` ([`match.md`](match.md)).

## Service keys

A service's identifier string is unique across the program and namespaced by its owning module (`"@app/billing/Invoices"`), so two services can't collide and a stack trace names the owner. Define it with `Context.Service` ([`effect-v4.md`](effect-v4.md)).
