# Client state: tagged state with legal transitions

A multi-step or asynchronous client flow (a save in flight, confirm-then-request, debounce-then-check, an upload) is state with **legal moves between states**. Model it as a tagged union plus transitions, not as separate flags (`saving`, `failed`, `done`) that each reader must keep consistent by hand. A local toggle with no transitions (a disclosure open/closed, an input's text that nothing else reads) can stay a plain UI-framework state hook.

## Smells

- Two or more pieces of state that change together.
- An effect or watcher that sets one piece of state from another.
- A handler that checks "am I already saving?" before it acts.
- A `try/catch` that sets several flags.
- A `required(file)` helper that throws "nothing in progress", because the data a step needs lives in state instead of in the command.

## Shape

- **State is a union.** `{ _tag: "Idle" } | { _tag: "Saving"; draft } | { _tag: "Failed"; draft; error } | { _tag: "Saved"; id }`. Each arm carries only what that state has.
- **Transitions are data** where the flow is event-driven: `Record<State["_tag"], Partial<Record<Event["_tag"], State["_tag"]>>>`, so an illegal move is a missing entry, not an `if`.
- **The command carries its inputs.** The data a step needs is the argument of the command that starts it, so no step ever reads "the current file" out of state and hopes it's set.
- **Async work is an Effect.** A run that is interrupted (unmount, new input, cancel) never lands its result, with no "is this response stale?" check.

## In Effect: Atom

Effect Atom is the Effect-native container for this: `Atom`, `AtomRegistry` and `AsyncResult` from `effect/unstable/reactivity` ([`effect-v4.md`](effect-v4.md)). Confirm every name below in the installed type declarations and copy an existing atom in the repo when there is one.

- **Building blocks.** `Atom.make` for a value or a derived read. A writable atom, where the write function receives events and applies the transition table. A read that returns an Effect for async work, so a recompute interrupts the run in flight. `Atom.fn` for a command that starts work, stopped by writing its interrupt signal.
- **One per instance.** Export a `make…` factory and call it once per component instance. A module-scope atom is shared by every instance on a page and, under server rendering, by every request.
- **Inputs, not imports.** Pass the request function in as a factory input or command payload, and side effects (navigation, toasts, sign-out) as an object the UI layer supplies. The atom file then imports nothing from the server or the UI framework, and tests run without rendering.
- **Placement.** Put the atom file beside the code that owns the flow, plus a small framework binding (a React hook, a Vue composable, a Solid signal adapter) that creates the atoms once per instance and subscribes to them.
- **Gotchas.**
  - `Atom.make(fn)` treats a function as the atom's read function. To store a callback as a value, box it (`{ run }`).
  - A write equal to the held value (by `Equal`) notifies nobody, but a fresh box is always a new value. Compare inside the write function when that matters.
  - Registries keep an unmounted atom alive briefly. A binding that must stop work on unmount writes the stop signal in its cleanup.
  - Inside a command, finalizers that write state go through the registry, not a context that the interruption has already torn down.
- **Tests.** One test file per atom file, using a registry made in the test: each state's legal moves, that an illegal move changes nothing, and where each outcome lands.
- **Dependencies.** A package that uses the framework binding declares it itself, on the version that matches its `effect`.

## Without Effect

Use the UI framework's reducer primitive over the same union and transition table. The shape is what matters; the container is replaceable.
