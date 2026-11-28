# Monitoring, steering and recovering a crew run

The Workflow launch result prints a **transcript dir** (`.../subagents/workflows/<runId>/`), a **script path** and a **run ID**. Keep all three.

## Status

`journal.jsonl` records each agent start and result in order. The step, task, attempt and round are in each label: `plan:` (which also takes the task's snapshot), `<supervisor>:plan:`, `worker:B2-session-store r1a2`, `check:`, `<supervisor>:`, `manager:` (high-risk tasks and stream audits), `snapshot:wave-…`, `gate:` (the checker running the gate), `manager:gate-…` (only when the gate has new failures), `quality:`.

```bash
cd <transcript dir>
jq -c '{type, label} | with_entries(select(.value != null))' journal.jsonl | tail -12
# verdicts so far: pass flag and the first words of each issue
jq -c 'select(.type=="result") | .result | if type=="object" then {blockers:((.issues // []) | map(select(.severity=="blocker") | .problem[0:140])), unmet:((.ac_results // []) | map(select(.met==false) | .id)), questions:((.needs_decision // []) | map(.question[0:140])), outside:(.outside_ownership // []), check:(.findings // [] | map(.[0:140]))} else "text" end' journal.jsonl | tail -8
# per-agent activity, most recently written first
ls -t agent-*.jsonl | head -8 | while read -r f; do echo "$(jq -r .description "${f%.jsonl}.meta.json") :: $(ls -l "$f" | awk '{print $6, $7, $8}')"; done
```

Report:

- the current task of each stream, with its attempt and round;
- the bounce reasons, one line each;
- any task on its **last** manager round, since one more miss halts the stream.

Never predict results the journal does not show yet.

## Changing models or briefs mid-run

1. `TaskStop` the workflow task.
2. Edit the args (models, a brief, ownership) or the rules file.
3. Re-run `scripts/validate-args.mjs` on the edited args.
4. Relaunch with the same `scriptPath` and the new `args`.

The cache matches agent calls by prompt and options, and only up to the first call that differs. Edits to the rules or plan file do not change a prompt, so cached calls will not see them: put anything a finished call must react to in the task itself. A changed model or brief re-runs that call and every call after it. Work already written to disk stays there, and the next worker verifies it and builds on it.

## Resuming after a stop

```txt
Workflow({ scriptPath, args, resumeFromRunId: "<run ID>" })
```

Completed agent calls up to the first changed or failed one replay from cache. Read `journal.jsonl` before assuming a cached result holds anything.

## Snapshots

Snapshots live in `<scratch>/crew-check/<task id>` and `<scratch>/crew-check/wave-<keys>`. An existing one is reused, so a retried task is judged from where it first started.

- After you fix a stopped run by hand, your edits show up as changes. Inside the task's ownership that is fine. Outside it, they are listed under `outside_ownership`.
- To deliberately restart a task or wave from the tree as it is now, delete that one snapshot directory first.
- A new build gets a new `scratch`.

## Triage when the run stops

The result has `stop_reasons`, `needs_decision` and `outside_ownership` at the top. Each task has a status, its files, AC results, plan items not done, deviations, handoffs, nits and unresolved blockers.

| Status                                           | Meaning                                                          | What you do                                                           |
| ------------------------------------------------ | ---------------------------------------------------------------- | --------------------------------------------------------------------- |
| `passed`                                         | Supervisor and manager both passed it                            | Relay its nits, deviations and handoffs                               |
| `needs-decision`                                 | Someone stopped to ask: intake missed a question                 | Ask the user, add the answer to that task's `decisions` and context pack, then resume |
| `failed-plan`                                    | The last plan had no step for a criterion, so no reviewer saw it | Fix the brief, the ACs or the ownership, then relaunch                |
| `failed-supervisor`, `failed-manager`            | Blockers survived every allowed attempt                          | Read `unresolved`, then triage as below                               |
| `check-error`                                    | `crew-check` could not run                                       | Run its command yourself: exit 2 prints the cause (path, `oxc-parser`, `check` config) |
| `worker-died`, `supervisor-died`, `manager-died` | An agent returned nothing                                        | Resume, which re-runs that call                                       |
| `blocked`                                        | An earlier task in the stream halted                             | Fix that task first                                                   |

- **A question from the stream audit** (`at: "stream B"`): the answer goes in that stream's `decisions`.
- **An answer that changes the plan for other tasks:** record it in the plan or the rules file too, and in `decisions` of every affected task.
- **Edits outside ownership:** the check cannot know who made them, and the run stops after the wave.
  - Ask the user. Never revert them and never assume.
  - Theirs: add the exact paths to `args.accepted` and resume. This re-runs no agent.
  - A worker's: the user decides whether to keep them. If kept, give the path an owner.
- **Failed on detail** (stale comments, formatting): fix it inline yourself, then resume. The next task's worker verifies disk state.
- **To see exactly what a task changed:** run the `crew-check diff` command for that task (its snapshot is `<scratch>/crew-check/<task id>`). A bounced worker gets the same diff in its prompt.
- **Failed on substance:** the brief was likely wrong or under-specified. Fix the brief, not the worker. Check the blockers against the plan, because a reviewer can also be wrong. Then relaunch.
- **A question or failure in a `quality<N>-…` task:** the answer goes in `args.qualityDecisions`, then resume. When the answer is to silence a finding, the user's config edit comes first, so the next scan no longer reports it. Add the decision too: a cached scan replays until `qualityDecisions` changes.
- **`quality check …` in `stop_reasons`:** the scan did not complete. Run `quality-check.mjs` yourself with the same `--scanners`: exit 2 prints the cause, such as a tool that crashed, printed no report or reported fewer findings than its summary counts.
- **`quality: N findings left`:** `quality.findings` lists them. Triage them like a failed task.
- **`… threw: …` in `stop_reasons`:** a top-level call threw, most often because the token budget is spent (the reason carries the budget left). Everything finished is in the result. Resume when the user has decided whether to continue.
- **`quality.skipped`:** no scanners were configured. That's not a failure, but say so in the report.
- **Gate failure:** compare it against the baseline list. A failure in a file no task owned is either in flight from the user or pre-existing. Ask the user before touching it.
- **A false positive from `crew-check`:** the worker disputes it and the supervisor rules on it, one bounce later. If it recurs, fix the rule in the script.
- **Repeated bounces on one task:** split the task, or sharpen its ACs.
