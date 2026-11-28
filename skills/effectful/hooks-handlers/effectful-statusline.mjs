#!/usr/bin/env node
/**
 * The [EFFECTFUL] status-line badge for Claude Code.
 *
 *   node effectful-statusline.mjs              # as the statusLine command: reads the session JSON on stdin
 *   node effectful-statusline.mjs --install    # add the badge to your Claude Code status line
 *   node effectful-statusline.mjs --uninstall  # remove it and restore your previous status line
 *
 * It prints the badge when the session's project uses Effect v4 (or always,
 * with EFFECTFUL_MODE=always), and nothing otherwise. When it wraps a status
 * line you already had, it runs that command with the same input and appends
 * the badge to its output. After /effectful-off it shows a dim [effectful: off]
 * for that session, and after /effectful-on it shows the badge in any project. Detection is cached for 30 seconds per directory,
 * because Claude Code refreshes the status line often.
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { install, sidecarPath, uninstall } from "./badge.mjs";
import { detectEffect } from "./detect.mjs";
import { sessionMode } from "./mode.mjs";

const BADGE = "\x1b[35m[EFFECTFUL]\x1b[0m";
const OFF = "\x1b[2m[effectful: off]\x1b[0m";
const CACHE_MS = 30_000;

/** Whether the project at `cwd` gets the badge, cached briefly per directory. */
function active(cwd) {
  const mode = (process.env.EFFECTFUL_MODE ?? "auto").toLowerCase();
  if (mode === "off") return false;
  if (mode === "always") return true;
  const cache = join(tmpdir(), `effectful-badge-${createHash("sha1").update(cwd).digest("hex").slice(0, 16)}.json`);
  try {
    if (Date.now() - statSync(cache).mtimeMs < CACHE_MS) return JSON.parse(readFileSync(cache, "utf8")).active;
  } catch {
    // No fresh cache: detect below.
  }
  const effect = detectEffect(cwd);
  const result = effect !== null && (effect.major === null || effect.major >= 4);
  try {
    writeFileSync(cache, JSON.stringify({ active: result }));
  } catch {
    // A read-only temp dir only costs the cache.
  }
  return result;
}

/** The output of the status line this badge wraps, or "". */
function wrapped(input) {
  if (!existsSync(sidecarPath())) return "";
  try {
    const { statusLine } = JSON.parse(readFileSync(sidecarPath(), "utf8"));
    if (typeof statusLine?.command !== "string") return "";
    const run = spawnSync("sh", ["-c", statusLine.command], { input, timeout: 5000 });
    return run.stdout.toString().trimEnd();
  } catch {
    return "";
  }
}

const flag = process.argv[2];
if (flag === "--install" || flag === "--uninstall") {
  try {
    console.log(JSON.stringify(flag === "--install" ? install() : uninstall(), null, 2));
  } catch (error) {
    console.error(`effectful badge: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
} else {
  let input = "";
  try {
    input = readFileSync(0, "utf8");
  } catch {
    // No input: fall back to the working directory.
  }
  let event = {};
  try {
    event = JSON.parse(input || "{}");
  } catch {
    // Malformed input: same fallback.
  }
  const cwd = event.workspace?.current_dir ?? event.cwd ?? process.cwd();
  const forced = sessionMode(event.session_id);
  const badge = forced === "off" ? OFF : forced === "on" || active(cwd) ? BADGE : "";
  const parts = [wrapped(input), badge].filter(Boolean);
  process.stdout.write(parts.join(" "));
}
