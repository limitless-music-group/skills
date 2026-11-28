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

build-crew turns an approved plan, or a codebase-wide sweep, into a supervised multi-agent build that aims to get it right on the first pass.

- **Intake first.** Before anything launches, it questions you and the repo until nothing is left to ask: scope, contracts, data, security, what agents may decide alone, and which tasks are high risk. It runs a pre-mortem on every task, and it reminds you to add `AGENTS.md` or `CLAUDE.md`, `README.md`, `CONTEXT.md` and `GLOSSARY.md` if your repo lacks them.
- **A context pack per task.** Every agent starts from a file with the exact code, consumers, conventions and decisions for its task, so it doesn't explore the repo cold.
- **Warm retries.** A bounced worker gets its own previous report and the diff of what it changed, so it fixes the problem instead of starting over.

Every task is planned, approved, built, checked and reviewed before the next one builds on it. The crew has three roles:

| Role | Does | Default model |
| --- | --- | --- |
| Worker | Plans one task, then builds the approved plan, inside an explicit file ownership | `sonnet` |
| Supervisor | Approves each plan before any code, re-verifies results on disk, and bounces faulty work with a checklist of blockers | `opus` |
| Manager | Audits every high-risk task, audits each stream as a whole, and judges the repo's own type-check, lint and test gate between waves | `fable` |

Under the reviewers, deterministic scripts check every attempt for edits outside ownership, banned constructs (casts, `any`, suppressions, plus `switch` and missing docs in the `effectful` preset), and format and lint failures. An optional final stage fixes every finding from the quality scanners you configure: ESLint, SARIF tools such as Semgrep and CodeQL, fallow, react-doctor, or any tool that prints `path:line` findings. A validator checks the whole setup before anything launches, including files outside a task's ownership that import code it changes. Commands that only run a script go to a `haiku` checker, and every agent's prompt starts with the same rules block so later agents reuse the prompt cache.

The models are defaults. Name your own tiers when you ask for the crew, and the skill tells you the tradeoff when a cheaper tier is likely to bounce more often.

**Requires** Claude Code with multi-agent workflows, a git repository, a POSIX shell, and Node 18+ or Bun.

## Install

### One command

```bash
npx github:limitless-music-group/skills
```

It shows what it will change and waits for Enter. With Claude Code on your PATH, it adds this repository's plugin marketplace, installs both skills as plugins for your user, and adds the `[EFFECTFUL]` badge to your status line, keeping any status line you already have. Without Claude Code, it installs the skills globally for the agents the skills CLI finds.

- `--yes` skips the prompt, and `--dry-run` only prints the plan.
- `--skills effectful` installs one skill, and `--no-badge` skips the badge.
- `--uninstall` removes everything it added and restores your previous status line.

### skills.sh

Install a skill from your project root:

```bash
npx skills add limitless-music-group/skills --skill effectful
npx skills add limitless-music-group/skills --skill build-crew
```

The skills.sh CLI installs into the current project by default: it places the skill in `.agents/skills/` and links it into each agent's own directory, such as `.claude/skills/` for Claude Code. Add `--global` to make a skill available across your projects:

```bash
npx skills add limitless-music-group/skills --skill effectful --global
```

Start a new agent session after installation. To pull later updates, run:

```bash
npx skills update effectful build-crew
```

### Claude Code plugin

Both skills also install as Claude Code plugins, from this repository's marketplace:

```text
/plugin marketplace add limitless-music-group/skills
/plugin install effectful@limitless-skills
/plugin install build-crew@limitless-skills
```

Plugins install for your user, so they're available in every project.

#### Always-on effectful

Installed as a plugin, or globally with `npx skills add … --global`, effectful turns itself on. In any project that uses Effect v4, every new session and subagent starts with a compact version of its rules loaded, and the session shows:

```text
[effectful] initialized: Effect 4.1.4 rules loaded
```

In an Effect v3 project it shows that it is standing by, and in projects without Effect it stays silent. A project-level `npx skills add` installs the skill without this behavior.

- **Status-line badge.** `[EFFECTFUL]` stays in your Claude Code status line while the rules are active. The one-command installer adds it; otherwise say "show the effectful badge" in a session. It keeps any status line you already have, and `node <skill>/hooks-handlers/effectful-statusline.mjs --uninstall` removes it.
- **Switch it per session.** `/effectful-off` turns the rules off for the current session (the badge shows `[effectful: off]`), and `/effectful-on` turns them back on, even in a project where Effect wasn't detected. The choice survives resuming the session, and sub-agents follow it.
- **Switch it everywhere.** Set `EFFECTFUL_MODE=always` to load the rules in every project, or `EFFECTFUL_MODE=off` to disable them.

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
/effectful Audit packages/lending for loose shapes and convert them.
/build-crew Run the approved plan in docs/plans/book-holds.md. Prepare the crew, but don't launch it yet.
```

The two skills work together. build-crew can run an effectful sweep across many packages: vocabulary consolidation first and alone, then one reviewed task per package, checked with the `effectful` rule preset.

build-crew always prepares and validates the crew first. It launches agents only when you ask it to run, and it never commits, pushes, or applies migrations.

## Repository structure

Each public skill lives in its own directory under `skills/`, and doubles as a Claude Code plugin. The root `.claude-plugin/marketplace.json` lists them:

```text
skills/
├── effectful/
│   ├── .claude-plugin/plugin.json
│   ├── SKILL.md
│   ├── commands/
│   │   ├── effectful-off.md
│   │   └── effectful-on.md
│   ├── hooks/hooks.json
│   ├── hooks-handlers/
│   │   ├── badge.mjs
│   │   ├── detect.mjs
│   │   ├── effectful-activate.mjs
│   │   ├── effectful-statusline.mjs
│   │   ├── mode.mjs
│   │   └── primer.md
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
    ├── .claude-plugin/plugin.json
    ├── SKILL.md
    ├── assets/
    │   ├── args.example.json
    │   ├── build-crew.workflow.js
    │   ├── context-pack-template.md
    │   └── rules-template.md
    ├── evals/
    ├── references/
    │   ├── checks.md
    │   ├── decomposition.md
    │   ├── intake.md
    │   └── monitoring.md
    └── scripts/
        ├── crew-check.mjs
        ├── glob.mjs
        ├── quality-check.mjs
        ├── rules.mjs
        └── validate-args.mjs
```

The root `skills.sh.json` controls how skills are grouped on this repository's skills.sh page as the collection grows, and `bin/install.mjs` (with the root `package.json`) is the one-command installer.

## Contributing

New skills, fixes and evals are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) for the ground rules, the skill format and how to run evals. Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md).

To report a security problem, follow [SECURITY.md](SECURITY.md) rather than opening a public issue.

## License

Released under the [MIT License](LICENSE).
