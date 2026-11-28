#!/usr/bin/env node
/**
 * validate-args: checks a crew args file before launch, without a Workflow.
 *
 *   node validate-args.mjs <args.json>
 *
 * It runs the workflow script's own validation (one source of truth) with
 * `dryRun` forced on and stub hooks, so no agent can start: the script returns
 * its dry-run summary right after validating. Then it checks what the script
 * cannot see from inside the Workflow sandbox:
 *
 * - errors: the rules, plan and script files exist; the rules file has no
 *   unfilled `[placeholder]`; `repo` is a git work tree; `check` is a valid
 *   crew-check config; `oxc-parser` resolves from the repo when AST rules are on;
 * - warnings: an ownership glob that matches no existing file (fine for a new
 *   file, a typo otherwise), plan headings no task references, a task whose
 *   `plan` names no heading, and a `scratch` directory that already exists.
 *
 * Prints `{ ok, errors, warnings, summary }`. Exit 0 when there are no
 * errors, 1 when there are, 2 when the args file cannot be read.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { matcher } from "./glob.mjs";
import { resolveCheckConfig } from "./rules.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const WORKFLOW = join(here, "..", "assets", "build-crew.workflow.js");

const [argsPath] = process.argv.slice(2);
if (!argsPath) {
  console.error("usage: validate-args.mjs <args.json>");
  process.exit(2);
}
let args;
try {
  args = JSON.parse(readFileSync(argsPath, "utf8"));
} catch (error) {
  console.error(`validate-args: cannot read ${argsPath}: ${error.message}`);
  process.exit(2);
}

const errors = [];
const warnings = [];

// 1. The workflow's own validation, with every hook stubbed.
const source = readFileSync(WORKFLOW, "utf8").replace(/^export const meta\b/m, "const meta");
const AsyncFunction = (async () => {}).constructor;
const refuse = (name) => () => {
  throw new Error(`${name}() was called: the dry run must return before any agent starts`);
};
let summary = null;
try {
  const run = new AsyncFunction("args", "agent", "parallel", "pipeline", "phase", "log", "budget", "workflow", source);
  summary = await run(
    { ...args, dryRun: true },
    refuse("agent"),
    refuse("parallel"),
    refuse("pipeline"),
    () => {},
    () => {},
    { total: null, spent: () => 0, remaining: () => Infinity },
    refuse("workflow"),
  );
} catch (error) {
  errors.push(error instanceof Error ? error.message : String(error));
}

// 2. What the sandboxed script cannot check.
const exists = (label, path) => {
  if (typeof path === "string" && path.startsWith("/") && !existsSync(path)) errors.push(`${label} does not exist: ${path}`);
};
exists("rules", args.rules);
exists("plan", args.plan);
exists("crewCheck", args.crewCheck ?? (args.skill && `${args.skill}/scripts/crew-check.mjs`));
exists("qualityCheck", args.qualityCheck ?? (args.skill && `${args.skill}/scripts/quality-check.mjs`));

// A bracket the template itself uses is an unfilled placeholder: an error.
// Any other bracketed text (a `[slug]` route folder in prose, an `[AC1]`
// reference) may be legitimate, so it only warns.
const bracketsIn = (text) =>
  new Set(
    [
      ...text
        .replace(/```[\s\S]*?```/g, "")
        .replace(/`[^`\n]*`/g, "")
        .replace(/<!--[\s\S]*?-->/g, "")
        .matchAll(/\[(?! |x\])[^\]\n]{3,}\](?!\()/g),
    ].map((m) => m[0]),
  );
if (typeof args.rules === "string" && existsSync(args.rules)) {
  const template = bracketsIn(readFileSync(join(here, "..", "assets", "rules-template.md"), "utf8"));
  const found = [...bracketsIn(readFileSync(args.rules, "utf8"))];
  const unfilled = found.filter((b) => template.has(b));
  const other = found.filter((b) => !template.has(b));
  if (unfilled.length) errors.push(`rules file has unfilled template placeholders: ${unfilled.slice(0, 5).join(", ")}`);
  if (other.length) warnings.push(`rules file has bracketed text; confirm none is a placeholder: ${other.slice(0, 5).join(", ")}`);
}

const repo = typeof args.repo === "string" ? args.repo : null;
let files = [];
if (repo) {
  const listed = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: repo,
    maxBuffer: 1 << 30,
  });
  if (listed.status !== 0) errors.push(`repo is not a git work tree: ${repo}`);
  else files = listed.stdout.toString().split("\0").filter(Boolean);
}

try {
  const config = resolveCheckConfig(args.check);
  if (config.rules.length && repo) {
    try {
      createRequire(join(repo, "package.json")).resolve("oxc-parser");
    } catch {
      errors.push(
        `check: AST rules are on (${config.rules.join(", ")}) but oxc-parser does not resolve from ${repo}. Add it as a devDependency or set check.preset to "none".`,
      );
    }
  }
} catch (error) {
  errors.push(error.message);
}

const tasks = Array.isArray(args.streams) ? args.streams.flatMap((s) => (Array.isArray(s?.tasks) ? s.tasks : [])) : [];
// A glob that matches nothing is normal for a file the task creates. One whose
// directory holds no file at all is more likely a typo, so only that warns.
if (files.length) {
  const dirOf = (glob) => {
    const segments = glob.split("/");
    const wild = segments.findIndex((s) => /[*?{]/.test(s));
    return (wild < 0 ? segments.slice(0, -1) : segments.slice(0, wild)).join("/");
  };
  for (const task of tasks) {
    for (const glob of Array.isArray(task.own) ? task.own : []) {
      const dir = dirOf(glob);
      if (files.some(matcher([glob])) || dir === "" || files.some((f) => f.startsWith(`${dir}/`))) continue;
      warnings.push(`${task.id}: own ${glob}: no file exists under ${dir}/ yet (fine for a new directory, a typo otherwise)`);
    }
  }
}

if (typeof args.plan === "string" && existsSync(args.plan)) {
  const headings = [...readFileSync(args.plan, "utf8").matchAll(/^#{2,6}\s+(.+?)\s*#*\s*$/gm)].map((m) => m[1].trim());
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const refs = tasks.map((task) => ({
    id: task.id,
    parts: String(task.plan ?? "").split(/[;>]/).map(norm).filter(Boolean),
  }));
  const named = (heading) => refs.some((r) => r.parts.some((p) => p.includes(norm(heading)) || norm(heading).includes(p)));
  const uncovered = headings.filter((h) => !named(h));
  if (uncovered.length) warnings.push(`plan headings no task references: ${uncovered.join(" | ")}`);
  for (const r of refs) {
    if (!r.parts.some((p) => headings.some((h) => p.includes(norm(h)) || norm(h).includes(p)))) {
      warnings.push(`${r.id}: plan field names no heading of the plan`);
    }
  }
}

if (typeof args.scratch === "string" && existsSync(args.scratch)) {
  warnings.push(`scratch already exists (${args.scratch}): its snapshots will be reused; use a fresh directory for a new build`);
}

console.log(JSON.stringify({ ok: errors.length === 0, errors, warnings, summary }, null, 2));
process.exit(errors.length === 0 ? 0 : 1);
