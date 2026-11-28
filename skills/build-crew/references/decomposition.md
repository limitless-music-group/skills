# Cutting a plan into streams, waves and tasks

## Streams

A stream is one supervisor's area of responsibility.

- Group the tasks that share a concern and a set of packages: foundation/contracts, core primitives, policy, integration.
- Use 3 to 6 tasks per stream. Tasks inside a stream run **serially**, so a later task may build on an earlier one.
- A task that fails all its attempts halts its stream, and later tasks are marked `blocked`. Order tasks so this halt is the right behavior: dependency first.

## Waves

A wave is a set of streams that run in parallel.

- Two streams may share a wave only when no task in one can touch a file owned by a task in the other.
- After every wave the manager runs the repo gate against the baseline. A new failure stops the run.

Order that worked:

1. **Foundation, alone.** Finish half-done restructures, add additive schema, define shared contracts (types, services, closed sets), install dependencies (the lockfile has exactly one owner), write the ADR.
2. **Parallel primitives.** Disjoint directories inside the same package are fine (`src/loans/**` and `src/fines/**`).
3. **Integration, alone.** Wire primitives into apps and APIs, migrate data owners, run removal and cleanup. This is serial by nature.

## Tasks

Tasks go straight into `args.streams[].tasks[]`.

| Field       | What goes in it                                                                                                                                                   |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | `<stream><n>-<slug>`, e.g. `B2-session-store`. Letters, digits, `-` and `_`. Unique in the build. Shows in the progress labels.                                   |
| `plan`      | The plan sections the task implements, by heading text. Supervisors grade against exactly these.                                                                  |
| `own`       | An array of repo-relative globs, the only files the worker may edit. Everything else is a handoff.                                                                |
| `brief`     | The context: the services, contracts, names, TTLs and columns, where facts live, what is out of scope, and any qualifier on the ownership.                        |
| `ac`        | An array of acceptance criteria, numbered `AC1`, `AC2` and so on by position. The task cannot pass until the supervisor and the manager each grade every one met. |
| `risk`      | `high` for security, data, migrations and shared contracts: the manager audits it after the supervisor. `normal` passes on its supervisor's review.                |
| `context`   | The absolute path of the task's context pack ([`../assets/context-pack-template.md`](../assets/context-pack-template.md)), read by every agent on the task first.    |
| `decisions` | The answers from intake that bear on this task, and later the user's answers to its `needs_decision` questions. A stream takes the same field for its stream audit. |

### Ownership globs

- Use one array entry per glob: `["packages/lending/src/loans/**", "packages/lending/test/loans/**"]`.
- A directory needs `/**`. Braces work (`{server,api}.ts`), and `[slug]` is a literal folder name.
- Keep prose out of it. "Only the environment vocabulary in this directory" belongs in `brief`, and in an AC if it must be enforced.
- Parallel streams ignore each other's globs in the per-task check, so the script rejects an overlap at launch. It compares the fixed part before the first wildcard: prefer `dir/{a,b}.ts` to `dir/*.ts` beside another stream's subdirectory.
- A file both streams must edit (an append-only changelog, a package README) is listed by its exact path in `args.shared` and in both tasks' `own`.
- `scripts/validate-args.mjs` warns when a glob points into a directory with no files, which is usually a typo.

### Acceptance criteria

An AC is one observable result that a reviewer can prove with a file, a test or a command.

| Weak                  | Gradable                                                                           |
| --------------------- | ---------------------------------------------------------------------------------- |
| Tokens are secure     | `verify` rejects `alg: none`, a wrong `aud` and an expired token, with a test each |
| Add the session store | A second use of a retired refresh token revokes the session, proven by a test      |
| Update the callers    | A repo grep for the old import path returns no hit                                 |

- Use 3 to 8 per task. More usually means two tasks.
- Cover the failure paths, the consumers and the docs, not only the happy path.

### Conventions as examples

Point at code to copy instead of describing a style: "a service and its in-memory test implementation, shaped like `<an existing file>:<line>`". Conventions every task needs go in the rules file.

### Stop and ask

Workers and reviewers return `needs_decision` when the plan contradicts the code or itself, the work cannot fit its ownership, or two readings give different contracts, data or security behavior. That halts the stream, so settle what you can while cutting:

- resolve every conflict between plan and code you found while scouting, and record it under the rules file's decisions;
- ask the user now about anything only they can choose;
- put a task likely to raise a question first in its stream, so the question arrives before work builds on it.

### A good brief

- Names the exact symbols and shapes the plan specifies, so a supervisor can diff intent against disk.
- States what is **out of scope** and which task owns it ("renames belong to D2").
- Says where facts live ("read the installed library's type declarations first", with the path) instead of leaving the worker to guess APIs.
- Says which earlier work is already on disk, so the worker verifies instead of redoing it.
- Requires security-relevant tests explicitly. Supervisors check the tests a brief demands far more reliably than tests it only implies.

### Ownership rules that prevented collisions

- The lockfile and `package.json` dependency edits belong to one wave-1 task. A dependency or export nothing uses by the end of the run is a quality finding, so add it in the run that first uses it.
- A package's changelog is append-only. Several tasks may add to it.
- A shared file that several streams need gets a wave-1 owner who creates it. Later tasks only import it.
- A mechanical move that touches many files (a package split) is one task, done before anything builds on the new layout.
- A task that changes a shared contract (a type, a service, an export) owns **every consumer**: their source, their tests, and the `package.json` of any consumer that needs a new dependency to reach the contract's new home. Find them with a repo-wide grep before writing `own`. In the first large run, three of the first four tasks failed review only because a consumer test or a consumer's manifest sat outside the task's ownership.
- A task that moves or renames files also owns every comment, JSDoc and README line that cites the old paths. "Import specifiers only" ownership left the move's own stale comments unfixable, and that task failed every review.
- Each wave leaves the repo green. Register a route, export or wiring point only in the same wave as, or after, the code it points at. Otherwise the gate between waves fails on a half-built feature.

## Example: book holds

A library app plan with a table, a service, an API, a client and a page. This is the cut in [`../assets/args.example.json`](../assets/args.example.json): 6 tasks, 4 streams, 3 waves.

- **Wave 1, A (foundation), alone:**
  - A1 (`high`): the `book_holds` table and its generated migration, never applied.
  - A2 (`high`): the `HoldQueue` contract and the closed status set. This task owns the lockfile, so it makes any dependency install.
- **Wave 2, in parallel** (disjoint packages):
  - **B (service):** B1 (`normal`), the database-backed and in-memory implementations of A2's contract.
  - **C (client):** C1 (`normal`), the typed client and its DTO, built against the contract only.
- **Wave 3, D (integration), serial:**
  - D1 (`high`): the API routes, registered in the same task that writes them so the gate stays green.
  - D2 (`normal`): the My holds page, using C1's client.

Why this order:

- Contracts are in wave 1, so B and C never edit the same file.
- The route registration waits for the routes, so no wave's gate fails on a half-built feature.
- The tasks that touch data, the shared contract and the security rule are `high` risk, so the manager audits them.
- The plan's security rule is an AC with a test ("cancelling another patron's hold is rejected").
