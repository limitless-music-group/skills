#!/usr/bin/env node
/**
 * validate-args: checks a crew args file before launch, without a Workflow.
 *
 *   node validate-args.mjs <args.json> [--emit <launch-args.json>]
 *
 * It runs the workflow script's own validation (one source of truth) with
 * `dryRun` forced on and stub hooks, so no agent can start: the script returns
 * its dry-run summary right after validating. Then it checks what the script
 * cannot see from inside the Workflow sandbox:
 *
 * - errors: the rules, plan and script files exist; the rules file has no
 *   unfilled `[placeholder]`; `repo` is a git work tree; `check` is a valid
 *   crew-check config; `oxc-parser` resolves from the repo when AST rules are on;
 *   context pack exists and is filled in; `rulesText`, when present, matches
 *   the rules file;
 * - warnings: an ownership glob into a directory with no files, plan headings
 *   no task references, a task whose `plan` names no heading, files outside a
 *   task's ownership that import code it owns, missing repo docs (AGENTS.md or
 *   CLAUDE.md, README.md, CONTEXT.md, GLOSSARY.md), and a reused `scratch`.
 *
 * `--emit <path>` writes launch-ready args: the same args with the rules
 * file's text inlined as `rulesText`, written only when there are no errors.
 *
 * Prints `{ ok, errors, warnings, summary }`. Exit 0 when there are no
 * errors, 1 when there are, 2 when the args file cannot be read.
 */

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { matcher } from "./glob.mjs";
import { resolveCheckConfig } from "./rules.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const WORKFLOW = join(here, "..", "assets", "build-crew.workflow.js");

const [argsPath] = process.argv.slice(2).filter((a, i, all) => a !== "--emit" && all[i - 1] !== "--emit");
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

// 3. Context packs: every task's pack exists and is filled in.
const packTemplate = bracketsIn(readFileSync(join(here, "..", "assets", "context-pack-template.md"), "utf8"));
for (const task of tasks) {
  if (typeof task.context !== "string" || !existsSync(task.context)) {
    if (typeof task.context === "string") errors.push(`${task.id}: context pack does not exist: ${task.context}`);
    continue;
  }
  const unfilled = [...bracketsIn(readFileSync(task.context, "utf8"))].filter((b) => packTemplate.has(b));
  if (unfilled.length) errors.push(`${task.id}: context pack has unfilled placeholders: ${unfilled.slice(0, 3).join(", ")}`);
}

// 4. The inlined rules text must be the rules file as it is now.
if (typeof args.rulesText === "string" && typeof args.rules === "string" && existsSync(args.rules)) {
  if (args.rulesText !== readFileSync(args.rules, "utf8")) {
    errors.push("rulesText differs from the rules file: re-run validate-args with --emit after editing the rules");
  }
}

// 5. The repo's own docs: agents work best when the codebase explains itself.
const DOCS = [
  { name: "AGENTS.md or CLAUDE.md", paths: ["AGENTS.md", "CLAUDE.md"], why: "binding conventions every agent reads first" },
  { name: "README.md", paths: ["README.md"], why: "what the project is and how to run it" },
  { name: "CONTEXT.md", paths: ["CONTEXT.md", "docs/CONTEXT.md"], why: "architecture, module boundaries and how the pieces fit" },
  { name: "GLOSSARY.md", paths: ["GLOSSARY.md", "docs/GLOSSARY.md"], why: "the domain vocabulary, so agents name things the way the team does" },
];
if (repo && files.length) {
  for (const doc of DOCS) {
    if (!doc.paths.some((p) => files.includes(p))) {
      warnings.push(`repo has no ${doc.name} (${doc.why}): offer to draft it before launch`);
    }
  }
}

// 6. Consumers outside ownership: a file that imports a task's owned code but
// isn't owned by that task is the most common reason a first attempt bounces.
if (repo && files.length) {
  const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
  const EXT = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
  const fileSet = new Set(files);
  const resolveRelative = (from, spec) => {
    const base = join(dirname(from), spec).replace(/\\/g, "/");
    const stem = base.replace(/\.(m|c)?js$/, "");
    const tries = [base, ...EXT.map((e) => base + e), ...EXT.map((e) => stem + e), ...EXT.map((e) => `${base}/index${e}`)];
    return tries.find((t) => fileSet.has(t));
  };
  // Workspace packages: name → the entry files a bare import reaches.
  const entries = new Map();
  for (const manifest of files.filter((f) => f.endsWith("package.json"))) {
    try {
      const pkg = JSON.parse(readFileSync(join(repo, manifest), "utf8"));
      if (typeof pkg.name !== "string") continue;
      const dir = dirname(manifest) === "." ? "" : `${dirname(manifest)}/`;
      const targets = [pkg.main, pkg.module, pkg.types, typeof pkg.exports === "string" ? pkg.exports : null]
        .filter((t) => typeof t === "string")
        .map((t) => `${dir}${t.replace(/^\.\//, "")}`);
      const index = EXT.flatMap((e) => [`${dir}src/index${e}`, `${dir}index${e}`]);
      entries.set(pkg.name, [...targets, ...index].filter((t) => fileSet.has(t)));
    } catch {
      // A manifest that does not parse names no package.
    }
  }
  const importsOf = new Map();
  for (const file of files.filter((f) => CODE.test(f))) {
    let text = "";
    try {
      text = readFileSync(join(repo, file), "utf8");
    } catch {
      continue;
    }
    const specs = [...text.matchAll(/(?:from\s+|import\s*\(\s*|require\s*\(\s*|import\s+)["']([^"']+)["']/g)].map((m) => m[1]);
    const targets = specs.flatMap((spec) => {
      if (spec.startsWith(".")) return [resolveRelative(file, spec)].filter(Boolean);
      const name = spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
      return spec === name ? (entries.get(name) ?? []) : [];
    });
    importsOf.set(file, new Set(targets));
  }
  for (const task of tasks) {
    const owns = matcher(Array.isArray(task.own) ? task.own : []);
    const owned = files.filter(owns);
    const outside = [];
    for (const [importer, targets] of importsOf) {
      if (owns(importer)) continue;
      const hit = owned.find((f) => targets.has(f));
      if (hit) outside.push(`${importer} → ${hit}`);
    }
    if (outside.length) {
      warnings.push(
        `${task.id}: ${outside.length} file(s) outside its ownership import code it owns (own them if the task changes that contract): ${outside.slice(0, 5).join("; ")}${outside.length > 5 ? " …" : ""}`,
      );
    }
  }
}

// --emit: write launch-ready args with the rules text inlined, so every role
// agent's prompt starts with the same cacheable block.
const emitAt = process.argv.indexOf("--emit");
if (emitAt > 0 && errors.length === 0) {
  const out = process.argv[emitAt + 1];
  if (!out) errors.push("--emit needs an output path");
  else {
    const launch = { ...args, rulesText: readFileSync(args.rules, "utf8") };
    delete launch.dryRun;
    writeFileSync(out, `${JSON.stringify(launch, null, 2)}\n`);
    summary = { ...summary, emitted: out };
  }
}

console.log(JSON.stringify({ ok: errors.length === 0, errors, warnings, summary }, null, 2));
process.exit(errors.length === 0 ? 0 : 1);
