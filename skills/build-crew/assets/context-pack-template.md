# Context pack: [TASK ID]

<!-- One per task, written by the lead during intake. Every agent on the task reads this first, instead of exploring the repo cold, so it is worth getting right: a wrong fact here costs a bounce. Fill every [bracket]; validate-args fails while one is left. Quote, don't paraphrase. -->

## The plan, verbatim

[The plan sections this task implements, copied word for word.]

## Files this task touches

[For each file in the task's ownership that exists today: its path, and the exact excerpt the task changes, with line numbers. For a file the task creates: its path and the file it should be shaped like.]

## Consumers

[Every file outside the ownership that imports, calls or documents what this task changes, found by grep: `path:line`, and what it uses. Say for each whether the task owns it or it is a handoff.]

## Contracts it must keep or create

[The exact names, signatures, types, routes, columns and values this task must produce or must not break, with where each is defined now.]

## Conventions to copy

[For each kind of code the task writes: one existing `file:line` that does it right.]

## Commands

[The exact type-check, test, lint and format commands for the packages this task touches, and where to run them from.]

## Decisions

[Every decision from intake that bears on this task, including recorded assumptions, with the reason.]

## Known traps

[What the pre-mortem predicted could make this task bounce or stop, and how it was settled: a consumer outside ownership, a stale comment, a missing failure-path test, a renamed API, a plan line that two readings could split.]
