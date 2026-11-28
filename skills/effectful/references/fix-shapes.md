# Fix shapes: before and after

One worked conversion per shape in SKILL.md section 2. The domain names are illustrative; copy the idiom, then match the tag name and style of the code you're in.

## Tag a pair of fields (breadcrumb)

```ts
// before: "omit href on the last crumb" held only by convention
interface Crumb {
  readonly href: string | undefined;
  readonly label: string;
}

// after
type Crumb =
  | { readonly kind: "link"; readonly href: string; readonly label: string }
  | { readonly kind: "page"; readonly label: string };
```

Consumers branch on `kind` instead of testing `href`. Under `exactOptionalPropertyTypes` the error at the construction site disappears, because the invalid state did.

## Boolean or nullable that picks the arm (log entry)

```ts
// before
interface LogEntry {
  isRequest: boolean;
  method?: string; path?: string; status?: number; durationMs?: number; // request only
  message?: string; data?: unknown;                                    // message only
}

// after
type LogEntry =
  | { readonly kind: "request"; readonly method: string; readonly path: string; readonly status: number; readonly durationMs: number }
  | { readonly kind: "message"; readonly message: string; readonly data?: unknown };
```

The formatter becomes an exhaustive `Match`. A conversion like this regularly turns up a live bug: here, a request entry without a duration printed `undefinedms`.

## Mode flags (sync command)

```ts
// before: plus a runtime "apply and check cannot be combined" check
interface SyncOptions { apply: boolean; check: boolean }

// after
type SyncMode = "plan" | "check" | "apply";
```

The "cannot combine" refusal moves into argument parsing, the one place raw input becomes a `SyncMode`. When a mode needs a capability, go one step further: `{ mode: "apply"; credential: WriteCredential } | { mode: "plan" | "check"; credential: ReadCredential }` makes "apply with a read-only key" unrepresentable.

## Either/or that also feeds a validator (price)

```ts
type Price = PriceBase &
  ({ unitAmount: number; meterId?: never } | { meterId: string; unitAmount?: never });
```

This deletes the runtime "neither amount nor meter" rule for prices written as TypeScript literals. Keep a runtime check only for input that isn't a literal (JSON, a form), decoded through a Schema of the same union. When a generic catalog type infers keys from its own literal, wrap the dependent positions in `NoInfer<…>` so a literal that references an undeclared key fails to compile.

## Closed set with data (status labels)

```ts
export const STATUSES = ["draft", "in-review", "published"] as const;
export type Status = (typeof STATUSES)[number];

const LABEL = {
  draft: "Draft",
  "in-review": "In review",
  published: "Published",
} satisfies Record<Status, string>; // a new status fails to compile here
```

Keep one definition, imported everywhere; the decoding Schema is built from the same tuple. Find the duplicates by grepping for the literals under every spelling the codebase uses (`in-review`, `inReview`, `review`, `pending`).

## Controlled vs uncontrolled, mutually exclusive props (input component)

```ts
type InputProps =
  | { value: string; onChange: (v: string) => void; defaultValue?: never }
  | { value?: undefined; onChange?: (v: string) => void; defaultValue?: string };
```

This removes the `value === undefined ? defaultValue : value` ternary and the "switched from uncontrolled to controlled" class of bug. Props that only make sense together (`confirmLabel` requires `confirmText`) go in the same arm.

## Empty vs non-empty (dashboard data)

```ts
// before
interface Dashboard { owner: Owner | null; widgets: Widget[]; alerts: Alert[] }

// after
type Dashboard =
  | { readonly state: "unclaimed" }
  | {
      readonly state: "claimed";
      readonly owner: Owner;
      readonly widgets: readonly [Widget, ...Widget[]];
      readonly alerts: { readonly kind: "none" } | { readonly kind: "some"; readonly items: readonly [Alert, ...Alert[]] };
    };
```

Every `length === 0` and `=== null` check at the call sites goes away, and the empty state renders from one exhaustive match instead of being re-derived per view.

## Error classification (HTTP client error)

```ts
class ClientError extends Data.TaggedError("ClientError")<{
  readonly operation: "send" | "fetchStatus" | "cancel";
  readonly failure:
    | { readonly _tag: "Response"; readonly status: number }
    | { readonly _tag: "Thrown"; readonly cause: unknown }
    | { readonly _tag: "Timeout" };
}> {
  get isRetryable(): boolean {
    return Match.value(this.failure).pipe(
      Match.tagsExhaustive({
        Response: (r) => r.status >= 500 || r.status === 429,
        Thrown: () => true,
        Timeout: () => true,
      }),
    );
  }
}
```

The failure is classified once at the construction site. This removes `instanceof` ladders on every read and the fake responses some code synthesizes to make a thrown error look like a response. See [`brands-and-tags.md`](brands-and-tags.md).

## Messages dispatched by string name (webhooks, queue events)

`{ type: string; data: unknown }` plus a `HANDLERS: Record<string, …>` lookup becomes a union keyed by the name.

- When the SDK already exports a discriminated union of its events, `Extract` the members you handle and declare the handler map with `satisfies { [K in Handled["type"]]: … }`, so a handled name without a handler fails to compile.
- When the events are defined in your code, derive the union from the event definitions rather than restating it, so `data` is typed per name.
- Keep "unknown event name" (acknowledge and ignore) distinct from "known name, payload failed to decode" (acknowledge and log, or reject). They are different arms, not one `catch`.

## Client flow (upload)

The file an upload needs is the argument of the command that starts it, so `required(file)` helpers that throw "no upload in progress" go away. See [`client-state.md`](client-state.md).

## Database rows

Row-schema generators generally can't emit a union, and a hand-written variant row schema drifts from the table. So:

- enforce the invariant in the database with a `CHECK` constraint (only when existing data can't violate it), and
- build the domain union **outside the row-schema module**, as a projection decoded from the generated row schema (`Lifecycle = Pending | Active | Paused { pausedAt } | Deleted`, produced by `lifecycleOf(row)`).

Never run migrations against a real database as part of this work. Never drop a column or add `NOT NULL` to an existing column without owner approval.
