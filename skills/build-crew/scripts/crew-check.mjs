#!/usr/bin/env node
/**
 * crew-check: the deterministic gate every build-crew worker runs before it
 * reports, and every supervisor re-runs before it reviews.
 *
 *   node crew-check.mjs snapshot --repo <root> --own '<json globs>' --out <dir>
 *   node crew-check.mjs check    --repo <root> --own '<json globs>' --snapshot <dir>
 *                                [--ignore '<json globs>'] [--config '<json>']
 *
 * Plain Node (18+) or Bun; no dependencies of its own. A POSIX shell runs the
 * format and lint commands.
 *
 * `snapshot` records the hash of every tracked or untracked (not ignored) file
 * and copies every file the task owns. An existing snapshot is kept, so a
 * retried task is still judged from where it started. Hashes, not git status,
 * decide what changed: a commit by the user mid-task hides nothing and flags
 * nothing. `check` then prints one JSON report:
 *
 * - `outside_ownership`: files changed since the snapshot that the task does
 *   not own (and that no parallel task in the same wave owns, via `--ignore`);
 * - `banned`: constructs the enabled rules flag (see rules.mjs), found on the
 *   AST of changed owned JS/TS files;
 * - `jsdoc`: exported declarations with no JSDoc, when `jsdoc-missing` is on;
 * - `parse`: files that could not be parsed;
 * - `format` / `lint`: the configured commands' output, when they fail;
 * - `owned_pass`: no finding in the owned files (`pass` also needs nothing in
 *   `outside_ownership`);
 * - `findings`: the owned findings, one line each, for a checklist.
 *
 * A finding counts only when it starts on a line added since the snapshot, so
 * older code in a touched file never fails a task. Supervisors still read the
 * code.
 *
 * The AST rules use `oxc-parser`, resolved from the repo, so the repo needs it
 * as a devDependency when any AST rule is on. Set `"preset": "none"` in the
 * config to run only the ownership, format and lint checks.
 *
 * Exit 0 when clean, 1 on findings, 2 when the check itself could not run.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { matcher, parseFlags, parseGlobs } from "./glob.mjs";
import { resolveCheckConfig } from "./rules.mjs";

/** Stops with exit 2: the check did not run, which is never a pass. */
function fail(message) {
  console.error(`crew-check: ${message}`);
  process.exit(2);
}

const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|mts|cts)$/;
/** A directive only counts at the start of a comment; prose that names one does not. */
const directive = (name) => new RegExp(`^[\\s/*]*${name}\\b`);
const TS_IGNORE = directive("@ts-(?:ignore|nocheck)");
const TS_EXPECT_ERROR = directive("@ts-expect-error");
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Runs git in the repo and returns stdout.
 * @param {string} repo
 * @param {string[]} args
 */
function git(repo, args) {
  const run = spawnSync("git", args, { cwd: repo, maxBuffer: 1 << 30 });
  if (run.status !== 0) fail(`git ${args.join(" ")} failed: ${run.stderr?.toString() ?? run.error}`);
  return run.stdout.toString();
}

/** Every tracked or untracked (not ignored) path, repo-relative, once each. */
function repoPaths(repo) {
  const listed = git(repo, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return [...new Set(listed.split("\0").filter(Boolean))];
}

/** SHA-256 of a file's bytes, or `"absent"` when it no longer exists. */
async function hashOf(repo, path) {
  try {
    return createHash("sha256").update(await readFile(join(repo, path))).digest("hex");
  } catch {
    return "absent";
  }
}

/** A file's text, or `null` when it does not exist. */
async function textOf(path) {
  try {
    return await readFile(path, "utf8");
  } catch {
    return null;
  }
}

/** The hash of every path, by path. */
async function hashesOf(repo, paths) {
  return new Map(await Promise.all(paths.map(async (p) => [p, await hashOf(repo, p)])));
}

/** `snapshot`: record every file's hash and copy every owned file, once. */
async function snapshot(flags) {
  const repo = required(flags, "repo");
  const out = required(flags, "out");
  const owns = matcher(parseGlobs(required(flags, "own"), "--own"));
  const record = join(out, "hashes.json");
  if (existsSync(record)) {
    console.log(JSON.stringify({ snapshot: out, kept: true }));
    return;
  }
  const paths = repoPaths(repo);
  const hashes = await hashesOf(repo, paths);
  // `absent` is a tracked file deleted in the working tree: nothing to copy.
  const copied = paths.filter((p) => hashes.get(p) !== "absent" && owns(p));
  await Promise.all(
    copied.map(async (p) => {
      const target = join(out, "files", p);
      await mkdir(dirname(target), { recursive: true });
      await copyFile(join(repo, p), target);
    }),
  );
  await mkdir(out, { recursive: true });
  // Written last: its presence is what marks the snapshot complete.
  await writeFile(record, JSON.stringify(Object.fromEntries(hashes)));
  console.log(JSON.stringify({ snapshot: out, files: paths.length }));
}

/** 1-based numbers of the lines in `now` that `before` lacks (multiset difference). */
function addedLineNumbers(before, now) {
  const pool = new Map();
  for (const l of before.split("\n")) pool.set(l, (pool.get(l) ?? 0) + 1);
  const added = new Set();
  now.split("\n").forEach((text, i) => {
    const left = pool.get(text) ?? 0;
    if (left > 0) pool.set(text, left - 1);
    else added.add(i + 1);
  });
  return added;
}

/** Maps a source offset to its 1-based line, given each line's start offset. */
function lineAt(lineStarts, offset) {
  let lo = 0;
  let hi = lineStarts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (lineStarts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

/** Whether a JSDoc block ends right before `start`; `//` lines may sit between. */
function hasJsdoc(source, comments, start) {
  let next = start;
  for (const comment of comments.filter((c) => c.end <= start).reverse()) {
    if (source.slice(comment.end, next).trim() !== "") return false;
    if (comment.type === "Block") return comment.value.startsWith("*");
    next = comment.start;
  }
  return false;
}

/** Loads `oxc-parser` from the repo, so the skill can live anywhere. */
async function loadParser(repo) {
  try {
    const resolved = createRequire(join(repo, "package.json")).resolve("oxc-parser");
    const mod = await import(pathToFileURL(resolved).href);
    const parseSync = mod.parseSync ?? mod.default?.parseSync;
    if (typeof parseSync !== "function") fail("oxc-parser has no parseSync export");
    return parseSync;
  } catch (error) {
    return fail(
      `oxc-parser is not resolvable from ${repo} (${error instanceof Error ? error.message : error}). ` +
        'Add it as a devDependency, or set check.preset to "none" to skip the AST rules.',
    );
  }
}

/** Calls `visit` on every AST node, depth first. */
function walk(node, visit) {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit);
    return;
  }
  if (node === null || typeof node !== "object") return;
  if (typeof node.type === "string") visit(node);
  for (const [key, value] of Object.entries(node)) {
    if (key !== "parent" && value !== null && typeof value === "object") walk(value, visit);
  }
}

/** Walks one file's AST and returns every enabled finding as a rule and an offset. */
function scan(parseSync, path, source, isTest, config) {
  const on = new Set(config.rules);
  const result = parseSync(path, source);
  const comments = result.comments ?? [];
  const hits = [];
  const hit = (rule, start) => on.has(rule) && hits.push({ rule, start });
  const suppression = config.suppressions.length
    ? new RegExp(`^[\\s/*]*(?:${config.suppressions.map(escape).join("|")})`)
    : null;

  for (const c of comments) {
    if (TS_IGNORE.test(c.value)) hit("no-ts-ignore", c.start);
    if (suppression?.test(c.value)) hit("no-suppression", c.start);
    if (!isTest && TS_EXPECT_ERROR.test(c.value)) hit("ts-expect-error-only-in-tests", c.start);
  }

  const isNever = (t) => t?.type === "TSNeverKeyword";
  const exported = (start) => {
    if (!isTest && !hasJsdoc(source, comments, start)) hit("jsdoc-missing", start);
  };

  /** One handler per AST node type that can carry a finding. */
  const visitors = {
    ForOfStatement: (n) => n.await && hit("no-await-in-loop", n.start),
    SwitchStatement: (n) => hit("no-switch", n.start),
    TSAnyKeyword: (n) => hit("no-any", n.start),
    TSNonNullExpression: (n) => hit("no-non-null-assertion", n.end - 1),
    TSTypeAssertion: (n) => hit("no-as-cast", n.start),
    TSAsExpression: (n) => {
      const t = n.typeAnnotation;
      const asConst =
        t?.type === "TSTypeReference" && t.typeName?.type === "Identifier" && t.typeName.name === "const";
      if (isNever(t)) hit("no-never-default", t.start);
      else if (!asConst) hit("no-as-cast", t.start);
    },
    TSSatisfiesExpression: (n) => isNever(n.typeAnnotation) && hit("no-never-default", n.typeAnnotation.start),
    VariableDeclarator: (n) => {
      const t = n.id?.typeAnnotation?.typeAnnotation;
      if (isNever(t)) hit("no-never-default", t.start);
    },
    MemberExpression: (n) =>
      n.computed &&
      n.property?.type === "Literal" &&
      typeof n.property.value === "string" &&
      hit("no-bracket-key-access", n.property.start),
    ExportNamedDeclaration: (n) => n.declaration && exported(n.start),
    ExportDefaultDeclaration: (n) => exported(n.start),
  };
  walk(result.program, (n) => visitors[n.type]?.(n));

  return { hits, parseErrors: (result.errors ?? []).map((e) => e.message ?? String(e)) };
}

/**
 * Every path whose hash differs from the snapshot, with the current hashes.
 * @param {string} repo
 * @param {string} snap the snapshot directory
 */
async function changedSince(repo, snap) {
  const recordText = await textOf(join(snap, "hashes.json"));
  if (recordText === null) fail(`no snapshot at ${snap}`);
  const before = new Map(Object.entries(JSON.parse(recordText)));
  const candidates = [...new Set([...repoPaths(repo), ...before.keys()])];
  const now = await hashesOf(repo, candidates);
  return { now, changed: candidates.filter((p) => (before.get(p) ?? "absent") !== now.get(p)) };
}

/** Runs a configured command with files appended; returns its output when it fails. */
function tool(repo, command, files) {
  if (command === null || files.length === 0) return null;
  const run = spawnSync("sh", ["-c", `${command} "$@"`, "sh", ...files], { cwd: repo, maxBuffer: 1 << 26 });
  const out = `${run.stdout?.toString() ?? ""}${run.stderr?.toString() ?? ""}`.trim();
  return run.status === 0 ? null : out.slice(-4000) || `exited ${run.status ?? run.signal}`;
}

/** Reads a required flag or stops. */
function required(flags, name) {
  const value = flags.get(name);
  if (value === undefined) fail(`missing --${name}`);
  return value;
}

/** `check`: the gate. Prints one JSON report; exit 1 on any finding. */
async function check(flags) {
  const repo = required(flags, "repo");
  const snap = required(flags, "snapshot");
  const owns = matcher(parseGlobs(required(flags, "own"), "--own"));
  const ignored = matcher(parseGlobs(flags.get("ignore"), "--ignore"));
  /** @type {import("./rules.mjs").CheckConfig} */
  let config;
  try {
    config = resolveCheckConfig(flags.has("config") ? JSON.parse(flags.get("config")) : undefined);
  } catch (error) {
    return fail(`--config: ${error instanceof Error ? error.message : error}`);
  }
  const isTest = matcher(config.tests);
  const { now, changed } = await changedSince(repo, snap);

  const outside = changed.filter((p) => !owns(p) && !ignored(p));
  const ownedChanged = changed.filter(owns);
  // A deleted file has nothing to format or lint.
  const ownedPresent = ownedChanged.filter((p) => now.get(p) !== "absent");
  const code = ownedPresent.filter((p) => CODE.test(p));

  const banned = [];
  const jsdoc = [];
  const parse = [];
  const parseSync = config.rules.length && code.length ? await loadParser(repo) : null;
  for (const path of parseSync ? code : []) {
    const source = await textOf(join(repo, path));
    if (source === null) continue;
    const previous = (await textOf(join(snap, "files", path))) ?? "";
    const added = addedLineNumbers(previous, source);
    const lines = source.split("\n");
    const lineStarts = [];
    let offset = 0;
    for (const l of lines) {
      lineStarts.push(offset);
      offset += l.length + 1;
    }
    const { hits, parseErrors } = scan(parseSync, path, source, isTest(path), config);
    if (parseErrors.length) parse.push({ file: path, errors: parseErrors });
    for (const { rule, start } of hits) {
      const line = lineAt(lineStarts, start);
      if (!added.has(line)) continue;
      const finding = { file: path, line, rule, text: (lines[line - 1] ?? "").trim() };
      (rule === "jsdoc-missing" ? jsdoc : banned).push(finding);
    }
  }

  const format = tool(repo, config.format, ownedPresent.filter(matcher(config.formatFiles)));
  const lint = tool(repo, config.lint, code);

  const findings = [
    ...[...banned, ...jsdoc].map((f) => `${f.file}:${f.line} ${f.rule}: ${f.text}`),
    ...parse.map((p) => `${p.file} parse: ${p.errors.join("; ")}`),
    ...(format === null ? [] : [`format: ${format}`]),
    ...(lint === null ? [] : [`lint: ${lint}`]),
  ];
  const report = {
    pass: outside.length === 0 && findings.length === 0,
    owned_pass: findings.length === 0,
    findings,
    changed: ownedChanged,
    outside_ownership: outside,
    rules: config.rules,
    banned,
    jsdoc,
    parse,
    format,
    lint,
  };
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.pass ? 0 : 1);
}

/**
 * `diff`: a unified diff of every owned file changed since the snapshot, so a
 * bounced worker resumes from its own work instead of re-exploring. Plain text.
 */
async function diff(flags) {
  const repo = required(flags, "repo");
  const snap = required(flags, "snapshot");
  const owns = matcher(parseGlobs(required(flags, "own"), "--own"));
  const { now, changed: all } = await changedSince(repo, snap);
  const changed = all.filter(owns);
  if (!changed.length) {
    console.log("no owned file has changed since the snapshot");
    return;
  }
  for (const path of changed) {
    const old = join(snap, "files", path);
    const left = existsSync(old) ? old : "/dev/null";
    const right = now.get(path) === "absent" ? "/dev/null" : join(repo, path);
    const run = spawnSync("git", ["diff", "--no-index", "--no-color", "--", left, right], { maxBuffer: 1 << 26 });
    // Name both sides by the repo path, not the snapshot's location.
    // git prints an absolute path as `a/abs/path`: swap each side for the repo path.
    let text = run.stdout.toString();
    for (const [side, file] of [["a", left], ["b", left], ["a", right], ["b", right]]) {
      if (file !== "/dev/null") text = text.split(`${side}${file}`).join(`${side}/${path}`);
    }
    console.log(text.trimEnd());
  }
}

const [command, ...rest] = process.argv.slice(2);
try {
  if (command === "snapshot") await snapshot(parseFlags(rest, ["repo", "own", "out"]));
  else if (command === "check") await check(parseFlags(rest, ["repo", "own", "snapshot", "ignore", "config"]));
  else if (command === "diff") await diff(parseFlags(rest, ["repo", "own", "snapshot"]));
  else fail("usage: crew-check.mjs <snapshot|check|diff> --repo <root> --own '<json>' ...");
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
