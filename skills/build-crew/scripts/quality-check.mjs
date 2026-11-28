#!/usr/bin/env node
/**
 * quality-check: every finding of every configured scanner, as one list.
 *
 *   node quality-check.mjs --repo <root> --scanners '<json>' [--own '<json globs>']
 *
 * `--scanners` is a JSON array of `{ name, command, format, okExitCodes? }`.
 * Each command runs from the repo root in a POSIX shell and prints a report on
 * stdout in its `format`:
 *
 * - `eslint`: ESLint's `--format json` (also oxlint `--format json` in ESLint shape);
 * - `sarif`: SARIF 2.1.0, which Semgrep, CodeQL, ESLint's SARIF formatter and
 *   many other analyzers emit;
 * - `fallow`: `fallow --format json --quiet`. Dead code, dependency, cycle,
 *   boundary and policy issues, duplication and complexity are findings;
 *   hotspots, scores and refactoring targets are advice;
 * - `react-doctor`: `react-doctor --json --yes --no-score --no-supply-chain`.
 *   The two `--no-*` flags are required, so nothing about the repo is sent out;
 * - `lines`: one finding per non-empty line, `path:line: message` when it has a place.
 *
 * Exit codes alone never decide: several tools pass with warnings. A command
 * that exits outside `okExitCodes` (default `[0, 1]`) or prints a report this
 * script cannot read stops it with exit 2, because a scan that did not finish
 * is never a clean one.
 *
 * Every finding carries its workspace: the nearest directory, up to the repo
 * root, with a project manifest (package.json, Cargo.toml, pyproject.toml,
 * go.mod, deno.json and the like). With `--own`, only findings that touch an
 * owned file are listed; a finding that names no file is always listed.
 *
 * Prints `{ total, findings: [{ scanner, files, workspace, problem }], scanners }`.
 * Exit 0 with no findings, 1 with some, 2 when a scanner did not complete.
 * It writes nothing in the repo.
 */

import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { matcher, parseFlags, parseGlobs } from "./glob.mjs";

/** Stops with exit 2: the check did not run, which is not the same as a pass. */
function fail(message) {
  console.error(`quality-check: ${message}`);
  process.exit(2);
}

const isRecord = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
const listOf = (v) => (Array.isArray(v) ? v : []);
const textOf = (v) => (typeof v === "string" ? v : "");

const MANIFESTS = [
  "package.json",
  "deno.json",
  "deno.jsonc",
  "Cargo.toml",
  "pyproject.toml",
  "go.mod",
  "composer.json",
  "Gemfile",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "mix.exs",
];

/**
 * Runs one scanner command and returns its stdout.
 * @param {string} repo
 * @param {{ name: string, command: string, okExitCodes?: number[] }} scanner
 */
async function run(repo, scanner) {
  const child = spawn("sh", ["-c", scanner.command], { cwd: repo, stdio: ["ignore", "pipe", "pipe"] });
  const chunks = { out: [], err: [] };
  child.stdout.on("data", (c) => chunks.out.push(c));
  child.stderr.on("data", (c) => chunks.err.push(c));
  const code = await new Promise((resolve) => child.on("close", resolve));
  const stdout = Buffer.concat(chunks.out).toString();
  const stderr = Buffer.concat(chunks.err).toString();
  const ok = scanner.okExitCodes ?? [0, 1];
  if (!ok.includes(code)) fail(`${scanner.name}: \`${scanner.command}\` exited ${code}: ${stderr.slice(-800)}`);
  return { stdout, stderr };
}

/** Parses a scanner's stdout as JSON, or stops. */
function json(scanner, { stdout, stderr }) {
  try {
    return JSON.parse(stdout);
  } catch {
    return fail(`${scanner.name} printed no JSON report: ${(stderr || stdout).slice(-800)}`);
  }
}

/** A repo-relative path from an absolute path, a `file://` URI or a relative one. */
function relativePath(repo, path, base = repo) {
  const plain = path.startsWith("file://") ? fileURLToPath(path) : path;
  return isAbsolute(plain) ? relative(repo, plain) : relative(repo, join(base, plain));
}

/** ESLint `--format json`. */
function eslint(scanner, out, repo) {
  const report = json(scanner, out);
  if (!Array.isArray(report)) return fail(`${scanner.name}: ESLint JSON must be an array of file results`);
  return report.flatMap((result) => {
    if (!isRecord(result) || !Array.isArray(result.messages)) {
      return fail(`${scanner.name}: an ESLint file result has no messages array`);
    }
    const file = relativePath(repo, textOf(result.filePath));
    return result.messages.filter(isRecord).map((m) => ({
      files: [file],
      problem: `${scanner.name}/${textOf(m.ruleId) || "fatal"} (${m.severity === 2 ? "error" : "warning"}) ${file}:${m.line ?? 0} ${textOf(m.message)}`,
    }));
  });
}

/** SARIF 2.1.0. */
function sarif(scanner, out, repo) {
  const report = json(scanner, out);
  if (!isRecord(report) || !Array.isArray(report.runs)) return fail(`${scanner.name}: SARIF report has no runs`);
  return report.runs.flatMap((runResult) => {
    if (!isRecord(runResult) || !Array.isArray(runResult.results)) {
      return fail(`${scanner.name}: a SARIF run has no results array`);
    }
    const bases = isRecord(runResult.originalUriBaseIds) ? runResult.originalUriBaseIds : {};
    return runResult.results.filter(isRecord).map((r) => {
      const places = listOf(r.locations)
        .map((l) => (isRecord(l) && isRecord(l.physicalLocation) ? l.physicalLocation : null))
        .filter(Boolean);
      const files = places.map((p) => {
        const artifact = isRecord(p.artifactLocation) ? p.artifactLocation : {};
        const base = isRecord(bases[artifact.uriBaseId]) ? textOf(bases[artifact.uriBaseId].uri) : "";
        const baseDir = base ? relativePath(repo, base) : "";
        return relativePath(repo, textOf(artifact.uri), join(repo, baseDir));
      });
      const line = isRecord(places[0]?.region) ? places[0].region.startLine : undefined;
      const message = isRecord(r.message) ? textOf(r.message.text) : "";
      return {
        files: [...new Set(files)],
        problem: `${scanner.name}/${textOf(r.ruleId) || "result"} (${textOf(r.level) || "warning"}) ${files[0] ?? ""}${line ? `:${line}` : ""} ${message}`,
      };
    });
  });
}

/** Every file path inside one fallow issue, however deep that kind nests it. */
function pathsIn(value, key = "") {
  if (Array.isArray(value)) return value.flatMap((item) => pathsIn(item, key));
  if (typeof value === "string") return /(^|_)(path|paths|file|files)$/.test(key) ? [value] : [];
  if (!isRecord(value)) return [];
  // `actions` are suggested fixes and can name files that are not at fault.
  return Object.entries(value).flatMap(([name, inner]) =>
    name === "actions" || name === "fragment" ? [] : pathsIn(inner, name),
  );
}

/** fallow `--format json`. */
function fallow(scanner, out, repo) {
  const report = json(scanner, out);
  const { check, dupes, health } = isRecord(report) ? report : {};
  if (!isRecord(check) || !isRecord(dupes) || !isRecord(health)) {
    return fail(`${scanner.name}: fallow's report has no check, dupes or health section`);
  }
  const { summary } = check;
  if (!isRecord(summary) || !Array.isArray(dupes.clone_groups) || !Array.isArray(health.findings)) {
    return fail(`${scanner.name}: fallow's report has another shape: update quality-check.mjs`);
  }
  const rel = (paths) => [...new Set(paths.map((p) => relativePath(repo, p)))];
  const issues = Object.entries(check).flatMap(([kind, value]) =>
    listOf(value).flatMap((item) => {
      if (!isRecord(item) || typeof item.finding_id !== "string") return [];
      const files = rel(pathsIn(item));
      const named = [item.export_name, item.type_name, item.member_name, item.package_name, item.specifier]
        .map(textOf)
        .filter(Boolean);
      const at = typeof item.line === "number" ? `:${item.line}` : "";
      return [{ files, problem: `${scanner.name}/${kind} ${files.join(", ")}${at} ${named.join(" ")}` }];
    }),
  );
  if (typeof summary.total_issues !== "number" || issues.length < summary.total_issues) {
    return fail(`${scanner.name}: read ${issues.length} of fallow's ${String(summary.total_issues)} issues`);
  }
  const clones = dupes.clone_groups.map((group) => {
    const spans = listOf(isRecord(group) ? group.instances : [])
      .filter(isRecord)
      .map((i) => ({ at: `${textOf(i.file)}:${i.start_line}-${i.end_line}`, file: textOf(i.file) }));
    return {
      files: rel(spans.map((s) => s.file)),
      problem: `${scanner.name}/duplication ${spans.map((s) => s.at).join(" = ")}`,
    };
  });
  const complex = health.findings.map((item) => {
    const files = rel(pathsIn(item));
    const { line = "", name = "" } = isRecord(item) ? item : {};
    return { files, problem: `${scanner.name}/complexity ${files.join(", ")}:${line} ${textOf(name)}` };
  });
  return [...issues, ...clones, ...complex];
}

/** react-doctor `--json`. */
function reactDoctor(scanner, out, repo) {
  const report = json(scanner, out);
  const { ok, projects, summary } = isRecord(report) ? report : {};
  if (ok !== true || !Array.isArray(projects) || !isRecord(summary)) {
    return fail(`${scanner.name}: react-doctor did not finish`);
  }
  const found = projects.flatMap((project) => {
    if (!isRecord(project)) return fail(`${scanner.name}: a project has no detail`);
    const root = textOf(project.directory);
    if (project.complete !== true || listOf(project.skippedChecks).length > 0) {
      return fail(`${scanner.name}: react-doctor did not finish ${root}`);
    }
    return listOf(project.diagnostics)
      .filter(isRecord)
      .map((d) => {
        const file = relativePath(repo, textOf(d.filePath), root || repo);
        return {
          files: [file],
          problem: `${scanner.name}/${textOf(d.rule)} (${textOf(d.severity)}) ${file}:${d.line} ${textOf(d.message)}`,
        };
      });
  });
  if (typeof summary.totalDiagnosticCount !== "number" || found.length < summary.totalDiagnosticCount) {
    return fail(`${scanner.name}: read ${found.length} of ${String(summary.totalDiagnosticCount)} findings`);
  }
  return found;
}

/** One finding per non-empty output line. */
function lines(scanner, { stdout }, repo) {
  return stdout
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const place = /^([^\s:]+):(\d+)/.exec(line);
      return { files: place ? [relativePath(repo, place[1])] : [], problem: `${scanner.name} ${line}` };
    });
}

/** Report readers by format name. */
const FORMATS = { eslint, sarif, fallow, "react-doctor": reactDoctor, lines };

/** Validates the scanners list, or stops. */
function parseScanners(raw) {
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return fail("--scanners must be a JSON array");
  }
  if (!Array.isArray(parsed) || !parsed.length) fail("--scanners must be a non-empty JSON array");
  return parsed.map((s, i) => {
    if (!isRecord(s) || !/^[\w-]+$/.test(textOf(s.name)) || !textOf(s.command).trim()) {
      return fail(`scanner ${i} needs a name (letters, digits, - and _) and a command`);
    }
    if (!(s.format in FORMATS)) fail(`scanner ${s.name}: format must be one of ${Object.keys(FORMATS).join(", ")}`);
    // Checked before anything runs: without these flags react-doctor sends data out.
    if (s.format === "react-doctor" && !(/--no-score\b/.test(s.command) && /--no-supply-chain\b/.test(s.command))) {
      fail(`scanner ${s.name}: react-doctor must run with --no-score --no-supply-chain, so nothing about the repo is sent out`);
    }
    if (s.okExitCodes !== undefined && !(Array.isArray(s.okExitCodes) && s.okExitCodes.every(Number.isInteger))) {
      fail(`scanner ${s.name}: okExitCodes must be an array of integers`);
    }
    return s;
  });
}

/** The workspace of a repo-relative file: its nearest directory with a manifest. */
function workspaceFinder(repo) {
  const cache = new Map();
  const find = (dir) => {
    if (dir === "." || dir === "" || dir.startsWith("..")) return ".";
    if (cache.has(dir)) return cache.get(dir);
    const found = MANIFESTS.some((m) => existsSync(join(repo, dir, m))) ? dir : find(dirname(dir));
    cache.set(dir, found);
    return found;
  };
  return (file) => find(dirname(file));
}

const flags = (() => {
  try {
    return parseFlags(process.argv.slice(2), ["repo", "scanners", "own"]);
  } catch (error) {
    return fail(`${error.message}. usage: quality-check.mjs --repo <root> --scanners '<json>' [--own '<json globs>']`);
  }
})();
const repo = flags.get("repo");
if (repo === undefined || !isAbsolute(repo)) fail("--repo must be an absolute path");
if (!flags.has("scanners")) fail("missing --scanners");
const scanners = parseScanners(flags.get("scanners"));
let owns = null;
try {
  owns = flags.has("own") ? matcher(parseGlobs(flags.get("own"), "--own")) : null;
} catch (error) {
  fail(error.message);
}

const workspaceOf = workspaceFinder(repo);
const results = await Promise.all(
  scanners.map(async (scanner) => {
    const output = await run(repo, scanner);
    const found = FORMATS[scanner.format](scanner, output, repo);
    return { scanner: scanner.name, found };
  }),
);
const findings = results
  .flatMap(({ scanner, found }) =>
    found.map((f) => ({ scanner, files: f.files, workspace: f.files.length ? workspaceOf(f.files[0]) : ".", problem: f.problem })),
  )
  .filter((f) => owns === null || f.files.length === 0 || f.files.some(owns));
const totals = results.map(({ scanner }) => ({
  name: scanner,
  total: findings.filter((f) => f.scanner === scanner).length,
}));
console.log(JSON.stringify({ total: findings.length, findings, scanners: totals }, null, 2));
process.exit(findings.length === 0 ? 0 : 1);
