#!/usr/bin/env node
/**
 * One-command installer for this repository's skills.
 *
 *   npx github:limitless-music-group/skills             # show the plan, press Enter to install
 *   npx github:limitless-music-group/skills --yes       # install without asking
 *   npx github:limitless-music-group/skills --dry-run   # print the commands, change nothing
 *   npx github:limitless-music-group/skills --uninstall # remove what it installed
 *
 * Options: --skills effectful,build-crew (default: both) · --no-badge · --source <owner/repo or path>
 *
 * With Claude Code on the PATH it installs the skills as Claude Code plugins
 * from this repository's marketplace (for your user, so every project gets
 * them) and adds the [EFFECTFUL] status-line badge. Without Claude Code it
 * installs them globally with the skills CLI, for the agents that CLI finds.
 * It only ever runs the commands it prints first.
 */

import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MARKETPLACE = "limitless-skills";
const ALL = ["effectful", "build-crew"];

function parseArgs(argv) {
  const opts = { yes: false, dryRun: false, uninstall: false, badge: true, skills: ALL, source: "limitless-music-group/skills" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--yes" || a === "-y") opts.yes = true;
    else if (a === "--dry-run") opts.dryRun = true;
    else if (a === "--uninstall") opts.uninstall = true;
    else if (a === "--no-badge") opts.badge = false;
    else if (a === "--skills") opts.skills = (argv[++i] ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--source") opts.source = argv[++i] ?? opts.source;
    else if (a === "--help" || a === "-h") opts.help = true;
    else throw new Error(`unknown option ${a} (see --help)`);
  }
  const unknown = opts.skills.filter((s) => !ALL.includes(s));
  if (unknown.length || !opts.skills.length) throw new Error(`--skills takes a comma list of: ${ALL.join(", ")}`);
  return opts;
}

/** Whether a command exists on the PATH. */
const has = (cmd) => spawnSync("sh", ["-c", `command -v ${cmd}`], { stdio: "ignore" }).status === 0;

/** The steps, as [label, argv] pairs: printed first, then run in order. */
function plan(opts) {
  const badge = ["node", join(ROOT, "skills", "effectful", "hooks-handlers", "effectful-statusline.mjs")];
  const withBadge = opts.badge && opts.skills.includes("effectful");
  if (has("claude")) {
    const steps = opts.uninstall
      ? [
          ...(withBadge ? [["Remove the [EFFECTFUL] status-line badge", [...badge, "--uninstall"]]] : []),
          ...opts.skills.map((s) => [`Uninstall the ${s} plugin`, ["claude", "plugin", "uninstall", `${s}@${MARKETPLACE}`]]),
          ...(opts.skills.length === ALL.length ? [["Remove the marketplace", ["claude", "plugin", "marketplace", "remove", MARKETPLACE]]] : []),
        ]
      : [
          ["Add the marketplace", ["claude", "plugin", "marketplace", "add", opts.source]],
          ...opts.skills.map((s) => [`Install the ${s} plugin for your user`, ["claude", "plugin", "install", `${s}@${MARKETPLACE}`]]),
          ...(withBadge ? [["Add the [EFFECTFUL] badge to your status line (keeps any you have)", [...badge, "--install"]]] : []),
        ];
    return { agent: "Claude Code", steps };
  }
  const flags = ["--skill", opts.skills.join(","), "--global", "--yes"];
  const steps = opts.uninstall
    ? [["Remove the skills", ["npx", "skills", "remove", ...flags]]]
    : [["Install the skills globally for the agents the skills CLI finds", ["npx", "skills", "add", opts.source, ...flags]]];
  return { agent: "agents found by the skills CLI (Claude Code is not on your PATH)", steps };
}

/** A step that may already be done counts as done when its output says so. */
const ALREADY = /already (added|installed|exists)|not installed|not found/i;

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    console.log("usage: npx github:limitless-music-group/skills [--yes] [--dry-run] [--uninstall] [--skills effectful,build-crew] [--no-badge] [--source <owner/repo|path>]");
    return;
  }
  if (!existsSync(join(ROOT, "skills", "effectful", "SKILL.md"))) throw new Error(`skills not found under ${ROOT}`);
  const { agent, steps } = plan(opts);
  console.log(`\n${opts.uninstall ? "Uninstalling" : "Installing"} ${opts.skills.join(" and ")} for ${agent}:\n`);
  for (const [label, argv] of steps) console.log(`  • ${label}\n      ${argv.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(" ")}`);
  console.log("");
  if (opts.dryRun) return;
  if (!opts.yes) {
    if (!process.stdin.isTTY) throw new Error("not a terminal: rerun with --yes to proceed, or --dry-run to only print the plan");
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question("Press Enter to continue, or type n to cancel: ");
    rl.close();
    if (/^n/i.test(answer.trim())) return console.log("Cancelled. Nothing changed.");
  }
  for (const [label, argv] of steps) {
    const run = spawnSync(argv[0], argv.slice(1), { encoding: "utf8" });
    const out = `${run.stdout ?? ""}${run.stderr ?? ""}`.trim();
    if (run.status === 0) console.log(`  ✔ ${label}`);
    else if (ALREADY.test(out)) console.log(`  ✔ ${label} (already done)`);
    else {
      console.log(`  ✘ ${label}\n${out.split("\n").map((l) => `      ${l}`).join("\n")}`);
      throw new Error("stopped: fix the step above and run the installer again; finished steps are safe to repeat");
    }
  }
  console.log(opts.uninstall ? "\nDone." : "\nDone. Start a new agent session to load the skills.");
}

main().catch((error) => {
  console.error(`\nlimitless-skills: ${error instanceof Error ? error.message : String(error)}`);
  process.exit(1);
});
