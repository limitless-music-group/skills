---
name: build-crew
description: Run an approved plan, or a codebase-wide sweep, as a supervised multi-agent build that gets it right the first time. It grills the user and the repo until nothing is left to ask, writes a context pack per task, then launches workers inside disjoint file ownership, with supervisors approving every plan and bouncing faulty work, a manager auditing high-risk tasks and running the repo's gate between waves, and deterministic checks on every attempt. Use when the user asks to fan out agents, says "worker/supervisor/manager" or "crew", wants a plan built "to the letter" by many agents, or wants a skill such as effectful applied across many packages.
---

# build-crew

Turn an agreed plan into a **crew** run that finishes on the first pass. The work up front decides that: an **intake** that settles every question before launch, and a **context pack** per task, so no agent starts cold. Then three tiers build it:

1. **Workers** own one task each, inside an explicit file ownership. They plan it, then build the approved plan.
2. **Supervisors** own one stream of tasks each. They approve each plan before any code, re-verify every result on disk, and **bounce** it back with a checklist of blockers until it is right.
3. A **manager** audits every `high`-risk task, audits each finished stream as a whole, and judges the repo's **gate** between waves.

Every task takes the same path:

1. **Plan.** The worker snapshots the tree, reads its context pack, and plans. The supervisor reviews the plan before any code exists.
2. **Build.** The worker builds the approved plan and proves each acceptance criterion.
3. **Check.** [`crew-check`](scripts/crew-check.mjs) finds edits outside ownership, banned constructs, missing docs, and format and lint failures. A finding bounces without spending a review.
4. **Review.** The supervisor re-runs the checks, makes one full pass, then on later passes re-reviews only that list plus regressions.
5. **Audit.** For a `high`-risk task, the manager does the same, independently.

A bounced worker **resumes its own work**: it gets its previous report and the exact diff of what it changed, so it fixes the checklist instead of exploring again. Any tier may still return **needs-decision**, which halts the stream with the question, but intake exists so that never happens.

The machinery is a parameterized Workflow script, [`assets/build-crew.workflow.js`](assets/build-crew.workflow.js). Your part decides the quality: the intake, the context packs, cutting tasks with disjoint ownership, and the rules file every agent reads first.

A crew run starts only after the user has opted in to multi-agent orchestration. Asking for this skill, "fan out", "crew" or "worker/supervisor/manager" counts as that opt-in. A request to prepare without launching ("prep it", "don't kick it off") gets the files and a validation run, never a Workflow call.

## Requirements

- A git work tree (the check hashes what `git ls-files` lists), a POSIX shell, and Node 18+ or Bun to run the scripts. They have no dependencies of their own.
- For the AST rules (casts, `any` and the rest): `oxc-parser` as a devDependency of the target repo. Without it, set `check.preset` to `"none"`; ownership, format and lint checks still run.
- The repo's own root commands for type-check, lint, format check and tests, which become the gate.
- Recommended: `AGENTS.md` or `CLAUDE.md`, `README.md`, `CONTEXT.md` and `GLOSSARY.md` in the repo. Agents that can read how the codebase works and what its words mean need far less context per task. Intake reminds the user of any that are missing.

## Steps

### 1. Confirm the source of truth

You need one file that says what "correct" means: an approved plan (plan-mode output, an ADR, a spec) or a sweep scope.

- If none exists, write one from the user's request and get it approved before going on.
- Every task points at named sections of it.

**Done when:** you can quote, for every task you're about to create, the plan bullets it implements.

### 2. Intake: grill until nothing is left to ask

Follow [`references/intake.md`](references/intake.md):

1. **Read before you ask.** Read the plan, the repo's docs and toolchain, and run the gate once. Check for `AGENTS.md`/`CLAUDE.md`, `README.md`, `CONTEXT.md` and `GLOSSARY.md`. For each one missing, tell the user what it would give the crew, and offer to draft it.
2. **Ask, in batches.** Cover scope, contracts, data, security, behavior changes, dependencies, conventions, toolchain, agent authority, risk tiers, and models and budget. Ask only what the plan and the repo leave open, with your recommendation first.
3. **Pre-mortem.** Imagine each task failing its first review and fix the cause now: consumers outside ownership, lines two readers could build differently, stale comments, the tests a reviewer will demand, unverified facts.
4. **Record.** Put cross-cutting answers in the rules file and task-level answers in each task's `decisions`. When the user can't be asked (a headless run, or "just prepare it"), record each open question as an **assumption** with your recommendation. A crew built on unconfirmed assumptions is never launched.

**Done when:** every intake area is answered by the user, answered by the repo, or recorded as an assumption, and the pre-mortem has a settled answer for every predicted failure.

### 3. Cut streams, waves and tasks

Read [`references/decomposition.md`](references/decomposition.md) before cutting. In short:

- **Stream:** one supervisor's area, usually 3 to 6 tasks run serially.
- **Wave:** streams that may run in parallel because their ownership never overlaps.
- **Contracts and vocabulary go first.** Shared types, closed sets, dependency installs and lockfile changes go in wave 1, so later parallel waves never fight over them.
- **Every task has acceptance criteria** (`ac`): observable results a reviewer can grade met or not met.
- **Ownership is explicit.** `own` is an array of repo-relative globs with no prose in it, covering every consumer the task's change breaks. Two tasks that can run at the same time never share a file, except an append-only file listed in `shared`.
- **Every task has a risk tier.** `high` (security, data, migrations, shared contracts) gets the manager's audit as well as the supervisor's. `normal` passes on its supervisor's review, and the manager still audits its whole stream.

**Done when:** every plan section maps to at least one task, and every task has ownership, plan refs, a brief, ACs and a risk tier, with no overlapping globs between parallel tasks.

### 4. Write the rules file and the context packs

- **Rules file.** Copy [`assets/rules-template.md`](assets/rules-template.md) to the scratchpad and fill every bracket: the plan path, the repo's binding docs, any skill the work applies (for an effectful sweep, that skill's `SKILL.md` and references), the decisions and assumptions from intake, the work already on disk, conventions by example, and the standards checklist. Keep the git, data and secrets guardrails and the shared-tree rules as written.
- **One context pack per task.** Copy [`assets/context-pack-template.md`](assets/context-pack-template.md) for each task and set its path as the task's `context`. Each pack holds:
  - the plan text, verbatim;
  - the exact files and excerpts the task touches;
  - every consumer of them;
  - the contracts the task must keep or create;
  - the conventions to copy;
  - the commands to run;
  - the task's decisions;
  - the known traps from the pre-mortem.

  Every agent on the task reads its pack before anything else, so a complete pack is what lets them skip cold exploration.

**Done when:** no bracket placeholders remain in the rules file or any pack, and every decision a worker could otherwise relitigate is written down.

### 5. Choose the checks and the model tiers

- **`check`** ([`references/checks.md`](references/checks.md)): the `strict` preset bans casts, `any`, `!`, `@ts-ignore`, `@ts-expect-error` outside tests, new suppressions and `never` defaults. The `effectful` preset adds `switch`, string-key bracket access, `for await` and missing JSDoc. Set `format` and `lint` to the repo's own commands; changed files are appended.
- **Quality scanners** (optional, also in [`references/checks.md`](references/checks.md)): with scanners configured, the run ends by fixing every finding they report, repo-wide. Tell the user the current count before launch, since the run will fix that backlog too.
- **Models:** the defaults are worker `sonnet`, supervisor `opus`, manager `fable`, and checker `haiku`. The checker only runs commands and copies their output. Override the tiers when the user names them.
  - `haiku` workers are cheap, but on detail-heavy work (docs, comments, formatting, strict typing) they bounce every task 2 to 3 times. Tell the user that tradeoff whenever they ask for `haiku` workers.
  - Keep the manager on the strongest model, because it is the last line of review.

### 6. Validate, then launch

Write the args file (shape in [`assets/args.example.json`](assets/args.example.json)), then validate it and emit the launch args:

```bash
node <skill>/scripts/validate-args.mjs <args.json> --emit <launch-args.json>
```

It runs the workflow script's own validation with stubbed hooks, so no agent starts.

- **Errors** block the launch: missing files, unfilled placeholders in the rules file or any context pack, a missing risk tier, a parser that doesn't resolve, an invalid check config.
- **Warnings** need a reading: consumers outside a task's ownership (found by scanning imports), plan headings no task covers, globs into missing directories, and missing repo docs.
- **Emitting.** `--emit` writes the launch args with the rules file inlined as `rulesText`, only when there are no errors. Every role agent's prompt then starts with the same rules block, so later agents reuse the prompt cache instead of re-reading the file.

Pass the **launch** args to the Workflow:

```js
Workflow({ scriptPath: "<skill>/assets/build-crew.workflow.js", args: <the launch args object> })
```

- `skill` is the absolute path of this skill's directory. The check scripts are found from it.
- `scratch` is an absolute directory outside the repo, fresh for each build. Snapshots live there, and an existing one is reused.
- `runtime` is `node` (the default) or `bun`.
- `accepted` starts empty (see step 7).
- `shared` lists exact paths that parallel streams may all edit, such as an append-only changelog.

**The crew runs on the shared tree, with disjoint ownership as its isolation.** The script has no worktree mode: supervisors, the manager and the gates review edits in place, so they must see the same tree the workers write.

- If the user asks for per-worker worktrees, explain both reasons they don't fit:
  - worktrees branch from the committed HEAD, so uncommitted work is missing from them;
  - reviewing a worktree needs a script change plus a merge-back step.
- Then prepare the shared-tree run and say that's what you did.
- Git stays read-only for every agent, the manager included. The rules file never plans agent-made commits, branches, refs or snapshots. Those are the user's to make.

Before launch, check the readiness gate in [`references/intake.md`](references/intake.md), then tell the user, in a few lines:

- the streams and waves, with each task's risk tier;
- the gate commands, the check preset, and the agent count if nothing bounces (from the summary);
- the quality scanners and today's finding count, or that the stage is skipped;
- the model tiers;
- the decisions and assumptions from intake;
- that their own edits outside the crew's ownership pause the run at the next wave boundary, until they confirm them;
- that you'll report when a wave passes its gate or the run stops.

### 7. Monitor, steer, report

[`references/monitoring.md`](references/monitoring.md) covers reading `journal.jsonl` for a status, swapping models mid-run (stop, edit args, relaunch), resuming after a stop, and triaging a halted stream.

A status report states:

- which task each stream is on, and its attempt and round;
- what the supervisors and the manager bounced, and why, in one line each;
- whether any task is on its last allowed round.

A stop isn't always a failure:

- **`needs_decision`**: intake missed a question. Put it to the user with its options and the recommendation, write the answer into that task's `decisions` and its context pack, then resume. Note the miss, so the next intake asks it.
- **`outside_ownership`**: files changed that no task in the wave owns. Ask the user whether the edits are theirs. Only after they say yes, add those exact paths to `accepted` and resume. Never revert them.
- **A thrown stop** (`… threw: …`), often the token budget running out: the result keeps everything finished so far. Resume once the user has decided how to continue.

When the run returns, relay everything in the result that the user must know: behavior changes, deviations from the plan, open decisions, edits outside ownership, quality findings left, nits, unpicked handoffs, plan items not done, gate failures and ADR conflicts.

**Done when:** the user has heard every deviation and every remaining failure. A green gate alone doesn't mean that.

## Crew for a codebase-wide sweep

A sweep applies one skill's rules across many packages, for example the `effectful` skill's union and Effect conversions. The crew adds review to that skill's own fan-out playbook.

- Make vocabulary consolidation (one canonical definition per closed set) wave 1, run alone, at `high` risk.
- Then give one task per package, with disjoint ownership, usually at `normal` risk.
- Then run cross-package verticals serially in one stream, at `high` risk.
- Point the rules file at the skill's `SKILL.md` and the references its checks rely on (for effectful: `references/match.md`, `references/brands-and-tags.md`, `references/fix-shapes.md`).
- Use the matching `check` preset (`effectful` for that skill), and have supervisors run the skill's audit greps.
