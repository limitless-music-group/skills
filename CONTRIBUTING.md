# Contributing

Thanks for helping improve these skills. A skill is a set of instructions an agent loads to do one kind of work well. Most of a skill is writing, so contributions are held to the same bar as code: precise, verified, and easy for an agent to follow.

## Ways to contribute

- **New skills** that solve a real, recurring engineering task.
- **Improvements to existing skills**: sharper steps, missing edge cases, better examples, stronger checks.
- **Fixes**: wrong API names, broken links, scripts that fail, stale advice.
- **Evals** that prove a skill behaves the way it claims.
- **Bug reports**: open a [bug report](https://github.com/limitless-music-group/skills/issues/new?template=bug_report.yml) with the prompt you used, what the agent did, and what you expected.

For a new skill or a large rewrite, open a [skill request](https://github.com/limitless-music-group/skills/issues/new?template=skill_request.yml) first, so we can agree on scope before you put in the work. Small fixes can go straight to a pull request; the pull request template walks you through the checklist below.

## Getting set up

1. Fork the repository and create a branch: `git checkout -b add-<skill-name>`.
2. To try a skill while you work on it, link it into your agent's skills directory. For Claude Code:

   ```bash
   ln -s "$PWD/skills/<skill-name>" ~/.claude/skills/<skill-name>
   ```

3. Start a new session, so the agent loads the skill, and run it on a real task in a scratch repository.

## Repository layout

```txt
skills/
  <skill-name>/
    SKILL.md          # entry point: frontmatter, then the steps an agent follows
    references/       # detail loaded only when a step points to it
    assets/           # templates and files the skill copies or runs
    scripts/          # helper scripts the skill runs
    evals/            # test cases: prompt, input files, graders
    .claude-plugin/   # plugin.json, so the skill also installs as a Claude Code plugin
    hooks/            # optional: hooks the plugin registers (hooks.json)
.claude-plugin/
  marketplace.json    # the Claude Code marketplace listing every plugin
bin/install.mjs       # the one-command installer (`npx github:limitless-music-group/skills`)
skills.sh.json        # how skills are grouped in the skills.sh catalog
```

Only `SKILL.md` is required. Add the other folders when the skill needs them.

## Ground rules

1. **No private or company information.** Never include internal repository paths, package names, product or customer names, credentials, or stories from a private codebase. Use a clearly fictional domain for examples and eval fixtures, such as a library app with `packages/catalog` and a "book holds" feature.
2. **Framework-agnostic by default.** Have the agent find the toolchain in the target repo (its lockfile, scripts and CI config) instead of hard-coding a package manager, test runner or linter. A skill built around one technology says so at the top, the way `effectful` does with its Effect v4 warning.
3. **Verify every claim.** Check API names, flags and versions against the installed type declarations or the official docs, never memory. When a name can vary by version, tell the agent to confirm it in the installed package.
4. **Pin what you depend on.** Name exact versions, at least two weeks old. Never fetch a tool at `@latest` from inside a script.
5. **Safe by default.** A skill never has an agent commit, push, apply migrations, run SQL against a real database, or write secret values into code, logs or reports, unless the user asks for that specific action.

## Writing a skill

- **Name.** Lowercase and hyphenated (`build-crew`). The directory name and the frontmatter `name` match.
- **Description.** Start with what the skill does, then list the distinct situations that should trigger it, one phrase each. Keep it under 1024 characters. The description is always loaded, so every word costs.
- **Steps end in a "Done when" condition** the agent can check, not a vague goal.
- **Keep `SKILL.md` lean.** Move detail that only some paths need into `references/`, and link it from the step that needs it. Every link must resolve.
- **Say what to do, not what to avoid.** State the target behavior. Keep prohibitions for hard guardrails, and pair each one with what to do instead.
- **Cut no-ops.** If a sentence doesn't change what the agent would do by default, delete it.
- **Show examples.** Before/after code or a worked case teaches more than a description of a style.

## Scripts

- Plain ESM JavaScript (`.mjs`) that runs on Node 18+ or Bun, with no dependencies of its own. When a script needs a library from the target repo, resolve it from that repo, and fail with a clear message when it's missing.
- Exit codes: `0` clean, `1` findings, `2` the script couldn't run. A scan that didn't finish is never reported as clean.
- Machine-readable JSON on stdout, errors on stderr.
- Test against a scratch git repository before you open a pull request, including the failure paths.

## Evals

Each eval lives in `skills/<skill-name>/evals/<case-name>/`:

| File | Holds |
| --- | --- |
| `prompt.md` | The user request, written the way a real user would type it, with `max_turns`, `timeout_seconds` and `allowed_tools` in its frontmatter |
| `case.yaml` | The expected outcome, and `scaffold_script` when the case needs input files |
| `files/` + `place-files.sh` | The input files, and the script that lays them out (and runs `git init` when the skill needs a repository) |
| `graders/NN-<check>.md` | One observable check per file |

A grader checks something a reviewer can verify in the transcript or the output files, such as "no Workflow tool call was made" or "crew-args.json passes validate-args.mjs".

Run a skill's evals with Claude Code:

```bash
claude plugin eval skills/<skill-name> --scaffold --allow-tools Bash Write Edit --no-publish --output-dir /tmp/eval-results
```

- `--scaffold` runs each case's `place-files.sh`, so use it only on cases you've read.
- `--allow-tools` grants the tools a case's `allowed_tools` lists. Without it, `Bash`, `Write` and `Edit` stay blocked, and any case that writes files fails.
- `--output-dir` keeps results outside the skill folder, so they're never loaded as part of the plugin.
- Add `--case <name>` to run one case, `--runs 1` for a quick pass, and `--ablation none` to skip the run without the skill.

A change that alters a skill's behavior updates or adds evals to match.

## Pull request checklist

- [ ] No internal names, paths or secrets. Grep your diff for them.
- [ ] Every relative link resolves.
- [ ] Scripts run, and their failure paths were tested.
- [ ] Evals updated for any change in behavior, and they pass.
- [ ] A new skill is listed under a grouping in `skills.sh.json`, in `.claude-plugin/marketplace.json`, in `ALL` in `bin/install.mjs`, and in the README.
- [ ] `claude plugin validate skills/<skill-name> --strict` and `claude plugin validate .` pass.
- [ ] The pull request description says what changed, why, and how you verified it.

## Code of conduct and security

Everyone taking part in this project follows the [Code of Conduct](CODE_OF_CONDUCT.md).

Please don't report a security problem in a public issue. [SECURITY.md](SECURITY.md) explains how to report one privately, and what counts as a security issue for a skill.

## License

This repository is [MIT licensed](LICENSE). By contributing, you agree that your contributions are licensed under the same terms.
