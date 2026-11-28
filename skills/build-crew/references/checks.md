# Configuring the checks

Two deterministic layers sit under the reviewers. `crew-check` runs on every task attempt. `quality-check` runs per task and as the final quality stage. Both are configured in the args file and validated by `scripts/validate-args.mjs` before launch.

## `check`: crew-check

```json
"check": {
  "preset": "strict",
  "enable": ["jsdoc-missing"],
  "disable": [],
  "suppressions": ["eslint-disable", "biome-ignore"],
  "tests": ["**/*.test.*", "**/test/**"],
  "format": "npx --no-install prettier --check",
  "formatFiles": ["**/*.{ts,tsx,js,json,md,css}"],
  "lint": "npx --no-install eslint --max-warnings 0"
}
```

| Field | Meaning | Default |
| --- | --- | --- |
| `preset` | `strict`, `effectful` or `none` | `strict` |
| `rules` | The exact rule list, replacing the preset | the preset's list |
| `enable` / `disable` | Rules added to or removed from the preset | none |
| `suppressions` | Comment markers whose new use is a finding | the common linter and coverage markers |
| `tests` | Globs for test files: `@ts-expect-error` is allowed there, and JSDoc isn't required | `*.test.*`, `*.spec.*`, `test/`, `tests/`, `__tests__/` |
| `format` | A format-check command. The changed owned files matching `formatFiles` are appended | none (skipped) |
| `lint` | A lint command. The changed owned JS/TS files are appended | none (skipped) |

The rule ids and what each one flags are in [`../scripts/rules.mjs`](../scripts/rules.mjs). `strict` holds the rules almost every strict TypeScript codebase wants. `effectful` adds the ones that only fit a codebase that branches with `Match` or lookup tables and documents every export.

- **New lines only.** A finding counts only on a line added since the task's snapshot, so a touched file's old code never fails a task. The quality stage is where a backlog gets fixed.
- **Format and lint.** Use the repo's own commands. Prefer `npx --no-install` (or the package manager's equivalent) so a missing tool fails instead of fetching an unpinned version.
- **Not JS/TS?** Use `"preset": "none"` and point `format` and `lint` at the repo's tools. The ownership check is language-agnostic.

## `quality.scanners`: quality-check

```json
"quality": {
  "scanners": [
    { "name": "eslint", "command": "npx --no-install eslint . --format json", "format": "eslint" },
    { "name": "semgrep", "command": "semgrep scan --config p/default --sarif --metrics off", "format": "sarif" },
    { "name": "fallow", "command": "npx --no-install fallow --format json --quiet", "format": "fallow",
      "hint": "Trace before removing: `npx fallow dead-code --trace <file>:<export>`. Never run `fallow fix`." },
    { "name": "react-doctor", "command": "npx --no-install react-doctor --json --yes --no-score --no-supply-chain",
      "format": "react-doctor", "hint": "`npx react-doctor rules explain <rule>` explains a rule." }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `name` | A label of letters, digits, `-` and `_`. It prefixes each finding |
| `command` | Runs from the repo root in a POSIX shell, and prints the report on stdout |
| `format` | `eslint`, `sarif`, `fallow`, `react-doctor` or `lines` |
| `okExitCodes` | Exit codes that mean "ran to completion". Default `[0, 1]` |
| `hint` | One line for workers, such as how to trace or explain a finding with this tool |

- **A broken scan stops the run.** A scan that exits outside `okExitCodes`, prints a report the adapter can't read, or reports fewer findings than its own summary counts stops with exit 2. It's never treated as clean.
- **Offline only.** The react-doctor adapter refuses a command without `--no-score --no-supply-chain`. For other tools, turn off metrics and uploads in the command (Semgrep's `--metrics off`, for example).
- **`lines`** fits any tool that prints one finding per line. A line that starts with `path:line` is attributed to that file; any other line is a repo-level finding.
- **Pick scanners that report, not advise.** Every finding becomes work the run must close. Leave out scores, hotspots and style suggestions the team doesn't enforce.
- **No scanners** skips the quality stage. Reviewers then check the diff for dead code and duplication by hand.
