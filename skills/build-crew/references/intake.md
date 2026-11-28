# Intake: settle everything before the crew starts

A crew that starts with open questions pays for each one twice: a worker stops with `needs_decision`, the stream halts, and every task after it waits. Intake moves all of that to the front. The lead grills the user and the repo until no task could reasonably stop to ask, then writes the answers down where every agent will read them.

Grill **relentlessly**: a question the plan or the code already answers is not asked; every other question is.

## 1. Read before you ask

Answer what you can without the user, so the questions you ask are only the real ones.

- The plan, end to end, and every file it names.
- The repo's own docs: `AGENTS.md` or `CLAUDE.md`, `README.md`, `CONTEXT.md` and `GLOSSARY.md` (at the root or under `docs/`), the ADRs, and each touched package's README.
- The toolchain: lockfile, manifests, scripts, CI config. Run the gate commands once to see that they work and what fails today.
- `git status`, for uncommitted work.

### The four repo docs

Agents work best when the codebase explains itself, so check for these and remind the user of any that are missing:

| Doc | What agents get from it |
| --- | --- |
| `AGENTS.md` or `CLAUDE.md` | The binding conventions every agent reads first |
| `README.md` | What the project is, and how to install, run and test it |
| `CONTEXT.md` | Architecture: the modules, their boundaries, and how data flows between them |
| `GLOSSARY.md` | The domain vocabulary, so agents name things the way the team does |

For each missing one, tell the user what it would give the crew, and offer to draft it from what you learned in this step (the `domain-modeling` skill helps with a glossary, when installed). Drafting happens before launch, and the user reviews the draft. A missing doc never blocks the run; it only makes every context pack longer and every agent slower.

## 2. Ask, in batches

Ask with the question tool when the session has one, up to four questions at a time, each standing on its own with its options and your recommendation first. Otherwise ask in one numbered message. Go through every area below, and ask only what step 1 left open:

| Area | Settle |
| --- | --- |
| **Scope** | What is in, what is explicitly out, and what "done" looks like for the whole build |
| **Contracts** | The exact names, shapes, routes, columns and values the plan leaves vague; where each shared contract lives |
| **Data** | Whether schema changes and migrations may be written; that none are applied; what happens to existing data |
| **Security** | Who may read and change what; every rule that needs a test; how secrets are reached |
| **Behavior changes** | Which existing behavior may change, and which must not (wire formats, public APIs, stored data) |
| **Dependencies** | Whether new dependencies are allowed, which ones, at which pinned versions |
| **Conventions** | The existing code each kind of new code should copy |
| **Toolchain** | The gate commands, the format and lint commands, the check preset, and the quality scanners |
| **Authority** | What agents may decide alone (a helper's name, a test's file) and what always comes back to the user |
| **Risk** | Which tasks are `high` risk (security, data, shared contracts, migrations) and get a manager audit, and which are `normal` |
| **Models and budget** | The model tiers, and any cost or time ceiling |

**Done when:** every area is either answered by the user, answered by the repo (with where), or recorded as an assumption (below).

## 3. Pre-mortem

Before writing tasks, imagine each one failing its first review, and fix the cause now. For every task, check:

- **Consumers outside ownership.** Grep for every importer and caller of what the task changes. `validate-args` also scans imports and warns. Either own them, or make the change additive so they don't break.
- **Questions a worker would ask.** Any line of the plan two readers could build differently. Settle it and write it into the task's `decisions`.
- **Stale text.** Comments, docs and READMEs that cite what the task moves or renames. Own them.
- **Tests the reviewer will demand.** Every failure path and security rule gets an AC that names its test.
- **Facts the brief asserts.** Versions, module names and file locations, each checked in this session.
- **A green wave.** Nothing registers a route, an export or a wiring point before the code it points at exists.

Write what you found, and how you settled it, under **Known traps** in the task's context pack.

## 4. Record the answers

- **The rules file** gets every cross-cutting answer under **Decisions already made**.
- **Each task's `decisions`** gets the answers that bear on that task, word for word.
- **Each task's context pack** ([`../assets/context-pack-template.md`](../assets/context-pack-template.md)) gets the plan text, the files and excerpts, the consumers, the contracts, the conventions, the commands, the decisions and the known traps. Every agent on the task reads it before anything else, so it replaces their exploration: make it complete and exact.

### When the user can't be asked

In a headless run, or when the user says "just prepare it", record each open question as an **assumption**: the question, your recommended answer, and why. Put assumptions in the rules file under their own heading, apply them, and list them in your report. A crew built on assumptions is never launched until the user has confirmed them.

## 5. Readiness gate

Launch only when all of these hold:

- [ ] No open question is left. Every assumption has been confirmed by the user.
- [ ] Every task has `risk`, a filled context pack, plan refs, a brief and gradable ACs.
- [ ] `validate-args` reports no errors, and every warning was read and either fixed or accepted with a reason.
- [ ] The user has seen the streams, waves, gate, checks, scanners, models, and the missing-docs reminder.
