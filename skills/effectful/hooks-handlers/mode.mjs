/**
 * Per-session effectful mode, set by /effectful-on and /effectful-off.
 *
 * One small file per session under the Claude config dir. It overrides
 * EFFECTFUL_MODE and the project detection for that session only, and it
 * survives a resume. Files untouched for 7 days are pruned at session start.
 */

import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { configDir } from "./badge.mjs";

/** A session id safe to use as a file name, or null. */
const safeId = (id) => (typeof id === "string" && /^[\w-]{1,128}$/.test(id) ? id : null);
const stateFile = (id) => join(configDir(), "effectful", "sessions", id);

/** The session's mode: "on", "off", or null when the user hasn't switched it. */
export function sessionMode(sessionId) {
  const id = safeId(sessionId);
  if (!id) return null;
  try {
    const mode = readFileSync(stateFile(id), "utf8").trim();
    return mode === "on" || mode === "off" ? mode : null;
  } catch {
    return null;
  }
}

/** Records the session's mode. */
export function setSessionMode(sessionId, mode) {
  const id = safeId(sessionId);
  if (!id) return;
  mkdirSync(join(configDir(), "effectful", "sessions"), { recursive: true });
  writeFileSync(stateFile(id), mode);
}

/** Removes the mode of every session untouched for a week. */
export function pruneSessionModes(maxAgeMs = 7 * 24 * 60 * 60 * 1000) {
  const dir = join(configDir(), "effectful", "sessions");
  let names = [];
  try {
    names = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    try {
      if (Date.now() - statSync(join(dir, name)).mtimeMs > maxAgeMs) rmSync(join(dir, name), { force: true });
    } catch {
      // Another session removed it first.
    }
  }
}

/** The mode a prompt switches to, when it is one of the commands. */
export function commandIn(prompt) {
  const match = /^\s*\/(?:effectful:)?effectful-(on|off)\b/.exec(typeof prompt === "string" ? prompt : "");
  return match ? match[1] : null;
}
