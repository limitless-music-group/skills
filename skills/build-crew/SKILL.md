---
name: build-crew
description: Run an approved plan, or a codebase-wide sweep, as a supervised multi-agent build. Workers implement inside disjoint file ownership, supervisors approve each plan and bounce faulty work, a manager audits every pass and runs the repo's gate between waves, and a deterministic check guards ownership and banned constructs. The run can end by fixing every finding from the repo's configured quality scanners. Use when the user asks to fan out agents, says "worker/supervisor/manager" or "crew", wants a plan built "to the letter" by many agents, or wants a skill such as effectful applied across many packages.
---

# build-crew

Turn an agreed plan into a **crew** run with three tiers:

1. **Workers** own one task each, inside an explicit file ownership. They plan it, then build the approved plan.
2. **Supervisors** own one stream of tasks each. They approve each plan before any code, re-verify every result on disk, and **bounce** it back with a checklist of blockers until it is right.
3. A **manager** audits every supervisor pass for misses, audits each finished stream as a whole, and runs the repo's **gate** between waves.

Every task takes the same path:

1. **Snapshot.** [`crew-check`](scripts/crew-check.mjs) records the tree.
2. **Plan.** The supervisor reviews the worker's plan before any code exists. A re-review checks the earlier blockers, plus regressions, unmet criteria and security faults. On the last attempt a reviewed plan is built with what is still open, and each open item stays a blocker in code review until it is resolved.
3. **Build.** The worker builds the plan and proves each acceptance criterion.
4. **Check.** `crew-check` finds edits outside ownership, banned constructs, missing docs, and format and lint failures. A finding in owned files bounces without spending a review.
5. **Review.** The supervisor re-runs the checks on the task's files, makes one full pass, then on later passes re-reviews only that list plus regressions. Blockers bounce. Nits go in the result.
6. **Audit.** The manager does the same, independently.

Any tier may return **needs-decision**. That halts the stream with the question, so nobody guesses.

The machinery is a parameterized Workflow script, [`assets/build-crew.workflow.js`](assets/build-crew.workflow.js). Your work decides the quality: scouting facts, cutting tasks with disjoint ownership, and writing a rules file every agent reads first.

A crew run starts only after the user has opted in to multi-agent orchestration. Asking for this skill, "fan out", "crew" or "worker/supervisor/manager" counts as that opt-in. A request to prepare without launching ("prep it", "don't kick it off") gets the files and a validation run, never a Workflow call.

## Requirements

- A git work tree (the check hashes what `git ls-files` lists), a POSIX shell, and Node 18+ or Bun to run the scripts. They have no dependencies of their own.
- For the AST rules (casts, `any` and the rest): `oxc-parser` as a devDependency of the target repo. Without it, set `check.preset` to `"none"`; ownership, format and lint checks still run.
- The repo's own root commands for type-check, lint, format check and tests, which become the gate.

## The quality stage

[`scripts/quality-check.mjs`](scripts/quality-check.mjs) runs every scanner in `args.quality.scanners` and lists every finding. Exit codes alone won't do, because several tools pass with warnings. Adapters read ESLint JSON, SARIF (Semgrep, CodeQL and many more), fallow, react-doctor and plain `path:line` output. Configuration is in [`references/checks.md`](references/checks.md).

- **No scanners configured:** the stage is skipped, and the result says so.
- **In each task:** the worker fixes every finding in its own files, old ones included, and the supervisor re-checks.
- **After the last wave:** the script scans the whole repo and makes one task per workspace with findings. Each finding carries its nearest manifest directory as its workspace. Those tasks get the same review, gate and ownership check, then the repo is scanned again. The run completes only at zero findings.
- **Rounds:** the scan and fix cycle repeats up to `limits.qualityRounds` (default 3), then stops with what is left.
- **A finding is fixed in code.** A false positive, code a later plan task will use, or a fix that changes behavior comes back as `needs_decision`. Put the answer in `qualityDecisions`. Suppressions and config edits are the user's call.
- **It is repo-wide.** The first run on a repo with a backlog also fixes that backlog. Tell the user its size before launch: `node <skill>/scripts/quality-check.mjs --repo "$PWD" --scanners '<the scanners JSON>'`.
- **Scanners run offline.** The react-doctor adapter refuses to run without `--no-score --no-supply-chain`. Configure other tools so nothing about the repo is uploaded.

## Steps

### 1. Confirm the source of truth

You need one file that says what "correct" means: an approved plan (plan-mode output, an ADR, a spec) or a sweep scope.

- If none exists, write one from the user's request and get it approved before going on.
- Every task points at named sections of it.

**Done when:** you can quote, for every task you're about to create, the plan bullets it implements.

### 2. Scout before you brief

Workers trust their brief, and a wrong fact in it costs a full bounce cycle per task.

- Verify inline anything a brief will assert: installed versions, which modules exist, where files live now.
- Check whether the platform or an installed library already ships the capability before a brief asks for new code or a new dependency.
- Check a new dependency's publish dates (`npm view <pkg> time --json`, or the ecosystem's equivalent) and pin a version at least 2 weeks old.
- Find the repo's real gate, format and lint commands in its scripts and CI config, and confirm each one runs.
- Note uncommitted work: `git status`.

**Done when:** you checked every claim a brief will make during this session.

### 3. Cut streams, waves and tasks

Read [`references/decomposition.md`](references/decomposition.md) before cutting. In short:

- **Stream:** one supervisor's area, usually 3 to 6 tasks run serially.
- **Wave:** streams that may run in parallel because their ownership never overlaps.
- **Contracts and vocabulary go first.** Shared types, closed sets, dependency installs and lockfile changes go in wave 1, so later parallel waves never fight over them.
- **Every task has acceptance criteria.** `ac` lists observable results that a reviewer can grade met or not met.
- **Ownership is explicit.** `own` is an array of repo-relative globs the task may edit, with no prose in it. Two tasks that can run at the same time never share a file. The one exception is an append-only file listed in `shared`.

**Done when:** every plan section maps to at least one task, every task has ownership, plan refs, a brief and acceptance criteria, and parallel tasks have no overlapping globs.

### 4. Write the rules file

Copy [`assets/rules-template.md`](assets/rules-template.md) to the scratchpad and fill in every bracketed section:

- the plan path;
- the repo's binding docs, found from `AGENTS.md` / `CLAUDE.md` and what they link;
- any skill the work applies (for an effectful sweep, that skill's `SKILL.md` and references);
- **Decisions already made**: everything you settled in step 2;
- the work already on disk;
- **Conventions, by example**: for each kind of code the tasks write, one existing `file:line` to copy;
- the standards checklist, turned from the binding docs into lines a reviewer can check.

Keep the git, data and secrets guardrails and the shared-tree rules as written. Each one exists because a past run broke something without it.

**Done when:** no bracket placeholders remain, and every decision a worker could otherwise relitigate is written down.

### 5. Choose the checks and the model tiers

- **`check`** ([`references/checks.md`](references/checks.md)): the `strict` preset bans casts, `any`, `!`, `@ts-ignore`, `@ts-expect-error` outside tests, new suppressions and `never` defaults. The `effectful` preset adds `switch`, string-key bracket access, `for await` and missing JSDoc. Set `format` and `lint` to the repo's own commands; changed files are appended.
- **Models:** the default is worker `sonnet`, supervisor `opus`, manager `fable`. Override them when the user names tiers.
  - `haiku` workers are cheap, but on detail-heavy work (docs, comments, formatting, strict typing) they bounce every task 2 to 3 times. Tell the user that tradeoff whenever they ask for `haiku` workers.
  - Keep the manager on the strongest model, because it is the last line of review.

### 6. Validate, then launch

Write the args file (shape in [`assets/args.example.json`](assets/args.example.json)) and validate it:

```bash
node <skill>/scripts/validate-args.mjs <args.json>
```

It runs the workflow script's own validation with stubbed hooks, so no agent starts. It also checks what the sandboxed script can't: that the files exist, that the rules file has no placeholders, that `oxc-parser` resolves when AST rules are on, and that the check config is valid. It warns about plan headings no task covers and about ownership globs that point into missing directories. Fix every error and read every warning before launch.

Then call:

```
Workflow({ scriptPath: "<skill>/assets/build-crew.workflow.js", args: <the args object> })
```

- `skill` is the absolute path of this skill's directory. The check scripts are found from it.
- `scratch` is an absolute directory outside the repo, fresh for each build. Snapshots live there, and an existing one is reused.
- `runtime` is `node` (the default) or `bun`.
- `accepted` starts empty (see step 7).
- `shared` lists exact paths that parallel streams may all edit, such as an append-only changelog. Any other overlap between parallel streams is rejected at launch.

Pass `args` as a JSON object, not a string. The bundled script is the contract: build the args to its shape rather than writing a script of your own.

**The crew runs on the shared tree, with disjoint ownership as its isolation.** The script has no worktree mode: supervisors, the manager and the gates review edits in place, so they must see the same tree the workers write.

- If the user asks for per-worker worktrees, explain both reasons they don't fit:
  - worktrees branch from the committed HEAD, so uncommitted work is missing from them;
  - reviewing a worktree needs a script change plus a merge-back step.
- Then prepare the shared-tree run and say that's what you did.
- Git stays read-only for every agent, the manager included. The rules file never plans agent-made commits, branches, refs or snapshots. Those are the user's to make.

Tell the user, in a few lines:

- the streams and waves;
- the gate commands and the check preset;
- the quality scanners and how many findings the repo has now, since the run will fix them (or that the stage is skipped);
- the model tiers;
- the decisions you made for them in step 2;
- that their own edits outside the crew's ownership pause the run at the next wave boundary, until they confirm them;
- that you'll report when a wave passes its gate or the run stops.

### 7. Monitor, steer, report

[`references/monitoring.md`](references/monitoring.md) covers reading `journal.jsonl` for a status, swapping models mid-run (stop, edit args, relaunch), resuming after a stop, and triaging a halted stream.

A status report states:

- which task each stream is on, and its attempt and round;
- what the supervisors and the manager bounced, and why, in one line each;
- whether any task is on its last allowed round.

A stop isn't always a failure:

- **`needs_decision`**: put each question to the user with its options and the recommendation. Write the answer into that task's `decisions`, then resume.
- **`outside_ownership`**: files changed that no task in the wave owns. Ask the user whether the edits are theirs. Only after they say yes, add those exact paths to `accepted` and resume. Never revert them.
- **A thrown stop** (`… threw: …`), often the token budget running out: the result keeps everything finished so far. Resume once the user has decided how to continue.

When the run returns, relay everything in the result that the user must know: behavior changes, deviations from the plan, open decisions, edits outside ownership, quality findings left, nits, unpicked handoffs, plan items not done, gate failures and ADR conflicts.

**Done when:** the user has heard every deviation and every remaining failure. A green gate alone doesn't mean that.

## Crew for a codebase-wide sweep

A sweep applies one skill's rules across many packages, for example the `effectful` skill's union and Effect conversions. The crew adds review to that skill's own fan-out playbook.

- Make vocabulary consolidation (one canonical definition per closed set) wave 1, run alone.
- Then give one task per package, with disjoint ownership.
- Then run cross-package verticals serially in one stream.
- Point the rules file at the skill's `SKILL.md` and the references its checks rely on (for effectful: `references/match.md`, `references/brands-and-tags.md`, `references/fix-shapes.md`).
- Use the matching `check` preset (`effectful` for that skill), and have supervisors run the skill's audit greps.
