#!/usr/bin/env node
/**
 * effectful's hooks, one script for every event:
 *
 *   node effectful-activate.mjs              # SessionStart
 *   node effectful-activate.mjs --subagent   # SubagentStart
 *   node effectful-activate.mjs --prompt     # UserPromptSubmit: /effectful-on and /effectful-off
 *
 * Whether the rules load, in order of precedence:
 *   1. the session's mode, set by /effectful-on or /effectful-off;
 *   2. EFFECTFUL_MODE: "always", "off", or "auto" (the default);
 *   3. detection: the project uses Effect v4.
 *
 * In an Effect v4 project it injects the primer as context and shows
 * "[effectful] initialized". In an Effect v3 project it shows that it is
 * standing by. Anywhere else it prints nothing, so a global install costs
 * nothing in other projects. It never fails a session: any error goes to
 * stderr and the hook exits 0.
 */

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { badgeInstalled } from "./badge.mjs";
import { detectEffect } from "./detect.mjs";
import { commandIn, pruneSessionModes, sessionMode, setSessionMode } from "./mode.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const skillRoot = resolve(here, "..");
const role = process.argv.includes("--subagent")
  ? "SubagentStart"
  : process.argv.includes("--prompt")
    ? "UserPromptSubmit"
    : "SessionStart";

/** Reads the hook event from stdin; an empty or malformed event is `{}`. */
function readEvent() {
  try {
    return JSON.parse(readFileSync(0, "utf8") || "{}");
  } catch {
    return {};
  }
}

/** The primer, filled in for this project. */
function primer(version) {
  return readFileSync(join(here, "primer.md"), "utf8")
    .replaceAll("{{VERSION}}", version)
    .replaceAll("{{SKILL_PATH}}", join(skillRoot, "SKILL.md"));
}

/**
 * Decides what this session gets: the rules (with the version to name), a
 * standing-by notice, or nothing.
 * @returns {{ load: true, version: string } | { load: false, notice: string | null }}
 */
function decide(event) {
  const cwd = typeof event.cwd === "string" ? event.cwd : process.cwd();
  const forced = sessionMode(event.session_id) ?? null;
  const env = (process.env.EFFECTFUL_MODE ?? "auto").toLowerCase();
  if (forced === "off") return { load: false, notice: "[effectful] off for this session · /effectful-on to turn it back on" };
  if (forced === null && env === "off") return { load: false, notice: null };
  const effect = detectEffect(cwd);
  const always = forced === "on" || env === "always";
  if (effect === null) {
    return always ? { load: true, version: "v4 (assumed: none detected)" } : { load: false, notice: null };
  }
  if (!always && effect.major !== null && effect.major < 4) {
    return { load: false, notice: `[effectful] standing by: this project uses Effect ${effect.label}, and the rules target v4` };
  }
  return { load: true, version: effect.major === null ? `${effect.label} (confirm it is v4)` : effect.label };
}

const write = (output) => process.stdout.write(JSON.stringify(output));

function main() {
  const event = readEvent();

  if (role === "SessionStart") pruneSessionModes();

  if (role === "UserPromptSubmit") {
    const command = commandIn(event.prompt);
    if (command === null) return;
    setSessionMode(event.session_id, command);
    if (command === "on") {
      const verdict = decide(event);
      if (verdict.load) {
        write({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: primer(verdict.version) } });
      }
    }
    return;
  }

  const verdict = decide(event);
  if (!verdict.load) {
    if (role === "SessionStart" && verdict.notice) write({ systemMessage: verdict.notice });
    return;
  }
  const output = { hookSpecificOutput: { hookEventName: role, additionalContext: primer(verdict.version) } };
  if (role === "SessionStart") {
    const hint = badgeInstalled() ? "" : ' · say "show the effectful badge" to add it to your status line';
    output.systemMessage = `[effectful] initialized: Effect ${verdict.version} rules loaded · /effectful-off to turn it off${hint}`;
  }
  write(output);
}

try {
  main();
} catch (error) {
  process.stderr.write(`effectful: ${error instanceof Error ? error.message : String(error)}\n`);
}
