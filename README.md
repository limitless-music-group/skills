# Skills

A growing collection of agent skills for holding a codebase to a high standard, and for getting agents to do that work reliably at scale.

[skills.sh](https://skills.sh)

## Available skills

### effectful

> **Requires Effect v4 or higher.**

effectful moves TypeScript code onto Effect and makes illegal states unrepresentable. Runtime guards, casts and `null` checks become types the compiler enforces, so adding a case is a compile error instead of a production bug.

| You have | effectful writes |
| --- | --- |
| A `boolean` next to fields it controls (`loading` + `error`) | A discriminated union, each arm carrying only its fields |
| `switch`, if-chains or ternaries over a union | Exhaustive `Match`, with no `default` and no `never` |
| `throw` for expected failures, `null` for "not found" | Tagged errors in the error channel, and `Option` |
| `JSON.parse` plus manual checks, scattered `process.env` reads | A Schema decode at the boundary, and `Config` |
| Bare `string` ids and units | Branded Schemas, decoded where values enter |
| Loose tsconfig flags | `exactOptionalPropertyTypes`, `noPropertyAccessFromIndexSignature` and `noUncheckedIndexedAccess`, with the fallout fixed without casts or suppressions |

It ships audit greps, worked before/after conversions, client-state patterns for Effect Atom, and a v3→v4 name map. For large conversions, it includes a fan-out playbook for parallel agents.

### build-crew

build-crew turns an approved plan, or a codebase-wide sweep, into a supervised multi-agent build. Every task is planned, approved, built, checked and reviewed twice before the next one builds on it. The crew has three roles:

| Role | Does | Default model |
| --- | --- | --- |
| Worker | Plans one task, then builds the approved plan, inside an explicit file ownership | `sonnet` |
| Supervisor | Approves each plan before any code, re-verifies results on disk, and bounces faulty work with a checklist of blockers | `opus` |
| Manager | Audits every supervisor pass, audits each stream as a whole, and runs the repo's own type-check, lint and test gate between waves | `fable` |

Under the reviewers, deterministic scripts check every attempt for edits outside ownership, banned constructs (casts, `any`, suppressions, plus `switch` and missing docs in the `effectful` preset), and format and lint failures. An optional final stage fixes every finding from the quality scanners you configure: ESLint, SARIF tools such as Semgrep and CodeQL, fallow, react-doctor, or any tool that prints `path:line` findings. A validator checks the whole setup before anything launches.

The models are defaults. Name your own tiers when you ask for the crew, and the skill tells you the tradeoff when a cheaper tier is likely to bounce more often.

**Requires** Claude Code with multi-agent workflows, a git repository, a POSIX shell, and Node 18+ or Bun.

## Install

### skills.sh

Install a skill from your project root:

```bash
npx skills add limitless-music-group/skills --skill effectful
npx skills add limitless-music-group/skills --skill build-crew
```

The skills.sh CLI installs into the current project by default. Add `--global` to make a skill available across your projects:

```bash
npx skills add limitless-music-group/skills --skill effectful --global
```

Start a new agent session after installation. To pull later updates, run:

```bash
npx skills update effectful build-crew
```

### Local development

For local development, clone the repository and symlink a skill into your agent's skills directory. For Claude Code that's `~/.claude/skills/`. Other agents use their own directory, such as `~/.agents/skills/`.

```bash
git clone https://github.com/limitless-music-group/skills.git
mkdir -p "$HOME/.claude/skills"
ln -s "$PWD/skills/skills/effectful" "$HOME/.claude/skills/effectful"
ln -s "$PWD/skills/skills/build-crew" "$HOME/.claude/skills/build-crew"
```

## Use

Skills load on their own when a task matches their description. You can also invoke one explicitly:

```text
/effectful Audit packages/billing for loose shapes and convert them.
/build-crew Run the approved plan in docs/plans/notifications.md. Prepare the crew, but don't launch it yet.
```

The two skills work together. build-crew can run an effectful sweep across many packages: vocabulary consolidation first and alone, then one reviewed task per package, checked with the `effectful` rule preset.

build-crew always prepares and validates the crew first. It launches agents only when you ask it to run, and it never commits, pushes, or applies migrations.

## Repository structure

Each public skill lives in its own directory under `skills/`:

```text
skills/
├── effectful/
│   ├── SKILL.md
│   ├── assets/
│   │   └── agent-rules.md
│   └── references/
│       ├── brands-and-tags.md
│       ├── client-state.md
│       ├── effect-adoption.md
│       ├── effect-v4.md
│       ├── fan-out.md
│       ├── fix-shapes.md
│       ├── match.md
│       └── strictness.md
└── build-crew/
    ├── SKILL.md
    ├── assets/
    │   ├── args.example.json
    │   ├── build-crew.workflow.js
    │   └── rules-template.md
    ├── evals/
    ├── references/
    │   ├── checks.md
    │   ├── decomposition.md
    │   └── monitoring.md
    └── scripts/
        ├── crew-check.mjs
        ├── glob.mjs
        ├── quality-check.mjs
        ├── rules.mjs
        └── validate-args.mjs
```

The root `skills.sh.json` controls how skills are grouped on this repository's skills.sh page as the collection grows.

## Contributing

New skills, fixes and evals are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the ground rules, the skill format and how to run evals.

## License

Released under the [MIT License](LICENSE).
