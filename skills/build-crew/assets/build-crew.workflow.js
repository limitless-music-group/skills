export const meta = {
  name: "build-crew",
  description:
    "Supervised crew build: workers plan then implement, supervisors approve plans and bounce faulty work, a manager audits every pass, and deterministic checks guard ownership between waves",
  whenToUse:
    "Building an approved plan, or a codebase-wide sweep, across many packages with tiered review",
  phases: [
    { title: "Baseline", detail: "manager records pre-existing gate failures" },
    { title: "Checks", detail: "crew-check snapshots and checks, quality scans" },
    { title: "Quality", detail: "after the last wave: fix every configured scanner finding" },
    { title: "Manager", detail: "task audits, stream audits, wave gates" },
  ],
};

// ---------------------------------------------------------------------------
// Inputs (see assets/args.example.json). Streams get their own progress group
// named by stream.phase. Everything is validated before the first agent runs;
// scripts/validate-args.mjs runs this same validation without a Workflow.
// ---------------------------------------------------------------------------
const invalid = (message) => new Error(`build-crew: ${message}`);

if (!args || typeof args !== "object" || Array.isArray(args))
  throw invalid("pass args as a JSON object (see assets/args.example.json)");

const { rules: RULES, plan: PLAN, repo: REPO, scratch: SCRATCH, streams: STREAM_LIST } = args;
if (args.skill === undefined && (args.crewCheck === undefined || args.qualityCheck === undefined))
  throw invalid("args.skill must be the absolute path of the build-crew skill directory");
const CREW_CHECK = args.crewCheck ?? `${args.skill}/scripts/crew-check.mjs`;
const QUALITY_CHECK = args.qualityCheck ?? `${args.skill}/scripts/quality-check.mjs`;

// The scripts are plain ESM. Bun needs --no-env-file so a repo .env is not
// loaded into the check; Node never loads one.
const RUNTIMES = { node: "node", bun: "bun --no-env-file" };
const RUNTIME = args.runtime ?? "node";
if (!Object.hasOwn(RUNTIMES, RUNTIME))
  throw invalid(`args.runtime must be one of ${Object.keys(RUNTIMES).join(", ")}`);
const RUN = RUNTIMES[RUNTIME];

// crew-check validates the rule ids itself; validate-args checks them before launch.
const CHECK_CONFIG = args.check ?? {};
if (typeof CHECK_CONFIG !== "object" || CHECK_CONFIG === null || Array.isArray(CHECK_CONFIG))
  throw invalid("args.check must be an object (see references/checks.md)");

const SCANNER_FORMATS = ["eslint", "sarif", "fallow", "react-doctor", "lines"];
const SCANNERS = (args.quality ?? {}).scanners ?? [];
if (!Array.isArray(SCANNERS)) throw invalid("args.quality.scanners must be an array");
for (const [i, scanner] of SCANNERS.entries()) {
  const where = `args.quality.scanners[${i}]`;
  if (!scanner || typeof scanner !== "object" || !/^[\w-]+$/.test(scanner.name ?? ""))
    throw invalid(`${where} needs a name of letters, digits, - and _`);
  if (typeof scanner.command !== "string" || !scanner.command.trim())
    throw invalid(`${where} needs a command`);
  if (!SCANNER_FORMATS.includes(scanner.format))
    throw invalid(`${where}.format must be one of ${SCANNER_FORMATS.join(", ")}`);
  if (scanner.hint !== undefined && typeof scanner.hint !== "string")
    throw invalid(`${where}.hint must be a string`);
  if (
    scanner.format === "react-doctor" &&
    !(/--no-score\b/.test(scanner.command) && /--no-supply-chain\b/.test(scanner.command))
  )
    throw invalid(`${where}: react-doctor must run with --no-score --no-supply-chain`);
}
const QUALITY_ON = SCANNERS.length > 0;

// The rules file's text, inlined by `validate-args.mjs --emit`. Every role
// agent's prompt starts with the same block, so later agents reuse the prompt
// cache instead of each re-reading the file cold.
const RULES_TEXT = args.rulesText;
if (RULES_TEXT !== undefined && (typeof RULES_TEXT !== "string" || !RULES_TEXT.trim()))
  throw invalid("args.rulesText must be the rules file's text (validate-args.mjs --emit writes it)");
const RULES_REF = RULES_TEXT ? "the CREW RULES at the top of this prompt" : RULES;
const PREFIX = RULES_TEXT
  ? `CREW RULES (binding for every agent in this crew; identical in every prompt):\n\n${RULES_TEXT}\n\n=== END OF CREW RULES ===\n\n`
  : "";

const paths = {
  rules: RULES,
  plan: PLAN,
  repo: REPO,
  scratch: SCRATCH,
  crewCheck: CREW_CHECK,
  qualityCheck: QUALITY_CHECK,
};
for (const [key, value] of Object.entries(paths)) {
  if (typeof value !== "string" || !value.startsWith("/"))
    throw invalid(`args.${key} must be an absolute path`);
}
if (`${SCRATCH}/`.startsWith(`${REPO}/`))
  throw invalid("args.scratch must be outside the repo, or the snapshots count as edits");

const strings = (value) =>
  Array.isArray(value) && value.every((v) => typeof v === "string" && v.trim() !== "");

if (!Array.isArray(STREAM_LIST) || !STREAM_LIST.length)
  throw invalid("args.streams must be a non-empty array");
const STREAMS = new Map();
const taskIds = new Set();
for (const stream of STREAM_LIST) {
  const { key, name, phase: group, tasks, decisions = [] } = stream;
  if (!/^[\w-]+$/.test(key ?? "") || !name || !group || !Array.isArray(tasks) || !tasks.length)
    throw invalid(`stream ${JSON.stringify(key)} needs key, name, phase and tasks`);
  if (STREAMS.has(key)) throw invalid(`stream key ${key} is used twice`);
  if (/^quality\d+$/.test(key))
    throw invalid(`stream key ${key} is reserved for the quality stage`);
  if (!strings(decisions)) throw invalid(`stream ${key}: decisions must be an array of strings`);
  for (const task of tasks) {
    const where = `task ${JSON.stringify(task.id)} in stream ${key}`;
    if (!task.id || !task.plan || !task.brief) throw invalid(`${where} needs id, plan and brief`);
    if (!/^[\w-]+$/.test(task.id))
      throw invalid(`${where}: id may only hold letters, digits, - and _`);
    if (taskIds.has(task.id) || task.id.endsWith("-stream-fix") || /^quality\d+-/.test(task.id))
      throw invalid(`${where}: id is used twice or uses the reserved -stream-fix or quality names`);
    taskIds.add(task.id);
    if (!strings(task.own) || !task.own.length)
      throw invalid(`${where}: own must be a non-empty array of globs`);
    for (const glob of task.own) {
      if (/\s|'/.test(glob) || /^[/!]|^\.\//.test(glob) || glob.split("/").includes(".."))
        throw invalid(
          `${where}: own entry ${JSON.stringify(glob)} must be a repo-relative glob with no spaces or quotes (qualifiers go in brief)`,
        );
    }
    if (!strings(task.ac) || !task.ac.length)
      throw invalid(`${where}: ac must be a non-empty array of acceptance criteria`);
    if (task.decisions !== undefined && !strings(task.decisions))
      throw invalid(`${where}: decisions must be an array of strings`);
    if (!["high", "normal"].includes(task.risk))
      throw invalid(`${where}: risk must be "high" or "normal" (set during intake)`);
    if (typeof task.context !== "string" || !task.context.startsWith("/"))
      throw invalid(`${where}: context must be the absolute path of the task's context pack`);
  }
  STREAMS.set(key, stream);
}

const waves = args.waves ?? STREAM_LIST.map((stream) => [stream.key]);
if (!Array.isArray(waves) || !waves.every((wave) => strings(wave) && wave.length))
  throw invalid("args.waves must be an array of non-empty arrays of stream keys");
const scheduled = waves.flat();
for (const key of scheduled)
  if (!STREAMS.has(key)) throw invalid(`wave references unknown stream ${key}`);
for (const key of STREAMS.keys())
  if (scheduled.filter((k) => k === key).length !== 1)
    throw invalid(`stream ${key} must be in exactly one wave`);

const ACCEPTED = args.accepted ?? [];
if (!strings(ACCEPTED))
  throw invalid("args.accepted must be an array of exact repo-relative paths");

const SHARED = args.shared ?? [];
if (!strings(SHARED) || SHARED.some((path) => /[*?{}]/.test(path)))
  throw invalid("args.shared must be an array of exact paths, with no wildcards");

const QUALITY_DECISIONS = args.qualityDecisions ?? [];
if (!strings(QUALITY_DECISIONS)) throw invalid("args.qualityDecisions must be an array of strings");

// Quality tasks may touch the root lockfile when a fix removes or moves a dependency.
const LOCKFILES = args.lockfiles ?? [
  "package-lock.json",
  "npm-shrinkwrap.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lock",
  "bun.lockb",
  "deno.lock",
];
if (!strings(LOCKFILES)) throw invalid("args.lockfiles must be an array of exact repo-relative paths");

// Parallel streams ignore each other's globs in the check, so an overlap would
// be an edit nobody sees. Compared on static prefixes, which errs toward refusing.
const expand = (glob) => {
  const match = /\{([^{}]*)\}/.exec(glob);
  if (!match) return [glob];
  const head = glob.slice(0, match.index);
  const tail = glob.slice(match.index + match[0].length);
  return match[1].split(",").flatMap((part) => expand(`${head}${part}${tail}`));
};
const staticPrefix = (glob) => {
  const segments = glob.split("/");
  const wild = segments.findIndex((segment) => /[*?]/.test(segment));
  return wild < 0 ? segments : segments.slice(0, wild);
};
const mayOverlap = (a, b) => {
  const left = staticPrefix(a);
  const right = staticPrefix(b);
  const length = Math.min(left.length, right.length);
  return left.slice(0, length).join("/") === right.slice(0, length).join("/");
};
for (const wave of waves) {
  const owned = wave.map((key) => ({
    key,
    globs: STREAMS.get(key)
      .tasks.flatMap((task) => task.own.flatMap(expand))
      .filter((glob) => !SHARED.includes(glob)),
  }));
  for (const [i, one] of owned.entries())
    for (const other of owned.slice(i + 1))
      for (const a of one.globs) {
        const b = other.globs.find((glob) => mayOverlap(a, glob));
        if (b)
          throw invalid(
            `streams ${one.key} and ${other.key} share a wave and may overlap (${a}, ${b}): split the globs, move a stream to another wave, or list an append-only file in args.shared`,
          );
      }
}

const models = args.models ?? {};
const WORKER_MODEL = models.worker ?? "sonnet";
const SUPERVISOR_MODEL = models.supervisor ?? "opus";
const MANAGER_MODEL = models.manager ?? "fable";
const CHECKER_MODEL = models.checker ?? "haiku";

const limit = (key, fallback) => {
  const value = (args.limits ?? {})[key] ?? fallback;
  if (!Number.isInteger(value) || value < 1)
    throw invalid(`args.limits.${key} must be a positive integer`);
  return value;
};
const MAX_PLAN_ATTEMPTS = limit("planAttempts", 2);
const MAX_SUPERVISOR_ATTEMPTS = limit("supervisorAttempts", 3);
const MAX_MANAGER_ROUNDS = limit("managerRounds", 2);
const MAX_QUALITY_ROUNDS = limit("qualityRounds", 3);

// The repo's own root commands: type-check, lint, format check, tests.
const GATE = args.gate;
if (!strings(GATE) || !GATE.length)
  throw invalid("args.gate must be a non-empty array of the repo's root check commands");

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------
const STRING = { type: "string" };
const BOOLEAN = { type: "boolean" };
const LIST = { type: "array", items: STRING };
const object = (properties) => ({ type: "object", properties, required: Object.keys(properties) });
const listOf = (properties) => ({ type: "array", items: object(properties) });

const DECISIONS = listOf({
  question: STRING,
  evidence: STRING,
  options: LIST,
  recommended: STRING,
});
const ISSUES = listOf({
  severity: { type: "string", enum: ["blocker", "nit"] },
  file: STRING,
  problem: STRING,
  plan_or_rule_ref: STRING,
  required_fix: STRING,
});

const PLAN_SCHEMA = object({
  snapshot: object({ exit_code: { type: "integer" }, output: STRING }),
  files: LIST,
  steps: listOf({ step: STRING, covers: LIST }),
  tests: LIST,
  needs_decision: DECISIONS,
});
const PLAN_REVIEW_SCHEMA = object({ issues: ISSUES, needs_decision: DECISIONS });
const WORK_SCHEMA = object({
  files_changed: LIST,
  plan_items_done: LIST,
  plan_items_not_done: LIST,
  ac_results: listOf({ id: STRING, met: BOOLEAN, evidence: STRING }),
  feedback_results: listOf({
    id: STRING,
    status: { type: "string", enum: ["fixed", "disputed", "not_done"] },
    evidence: STRING,
  }),
  needs_decision: DECISIONS,
  deviations: LIST,
  handoffs: LIST,
  behavior_changes: LIST,
  verification: STRING,
});
// There is no `pass` field: the script derives every verdict from these lists.
const REVIEW_SCHEMA = object({
  issues: ISSUES,
  ac_results: listOf({ id: STRING, met: BOOLEAN, evidence: STRING }),
  resolved: listOf({ id: STRING, resolved: BOOLEAN, evidence: STRING }),
  needs_decision: DECISIONS,
  checked: LIST,
  verification_rerun: STRING,
});
const STREAM_AUDIT_SCHEMA = object({ issues: ISSUES, needs_decision: DECISIONS, notes: STRING });
const SNAPSHOT_SCHEMA = object({ exit_code: { type: "integer" }, output: STRING });
const CHECK_SCHEMA = object({
  exit_code: { type: "integer" },
  owned_pass: BOOLEAN,
  outside_ownership: LIST,
  findings: LIST,
});
const QUALITY_SCHEMA = object({
  exit_code: { type: "integer" },
  total: { type: "integer" },
  findings: listOf({ scanner: STRING, files: LIST, workspace: STRING, problem: STRING }),
});
const GATE_RUN_SCHEMA = object({ failures: LIST, tasks_ran: STRING });
const GATE_SCHEMA = object({
  pass: BOOLEAN,
  new_failures: LIST,
  pre_existing_failures: LIST,
  tasks_ran: STRING,
});

// ---------------------------------------------------------------------------
// Verdicts
// ---------------------------------------------------------------------------
const blockersOf = (issues) => issues.filter((issue) => issue.severity === "blocker");
const nitsOf = (issues) => issues.filter((issue) => issue.severity === "nit");
const acIds = (task) => task.ac.map((_, i) => `AC${i + 1}`);
const unique = (values) => [...new Set(values)];
const unaccepted = (files) => unique(files).filter((file) => !ACCEPTED.includes(file));

/**
 * Turns a review into a verdict. An earlier blocker stays open until the review
 * says it is resolved, and an acceptance criterion the review did not grade as
 * met is a blocker of its own.
 */
function grade(task, review, prior) {
  const open = prior.filter((item) => !review.resolved.some((r) => r.id === item.id && r.resolved));
  const added = blockersOf(review.issues);
  for (const id of acIds(task)) {
    const results = review.ac_results.filter((r) => r.id === id);
    if (results.length && results.every((r) => r.met)) continue;
    const cited = [...open, ...added].some((b) => b.plan_or_rule_ref.split(/\W+/).includes(id));
    if (cited) continue;
    added.push({
      severity: "blocker",
      file: "n/a",
      problem: `${id} is not met: ${results.map((r) => r.evidence).join("; ") || "not graded"}`,
      plan_or_rule_ref: id,
      required_fix: `Meet ${id} and show the evidence.`,
    });
  }
  return { open, added };
}

// ---------------------------------------------------------------------------
// crew-check commands
// ---------------------------------------------------------------------------
const quote = (value) => `'${value.replaceAll("'", "'\\''")}'`;

// Line numbers move between attempts, so findings are compared without them.
const withoutLine = (finding) => finding.replace(/:\d+ /, " ");

/** The current findings, when the worker disputed every one when it was sent back. */
function disputedFindings(feedback, report, findings) {
  const disputed = feedback
    .filter((item) => item.from === "crew-check")
    .filter((item) =>
      report.feedback_results.some((r) => r.id === item.id && r.status === "disputed"),
    )
    .map((item) => withoutLine(item.problem));
  return findings.length && findings.every((finding) => disputed.includes(withoutLine(finding)))
    ? findings
    : [];
}

const CONFIG_FLAG = Object.keys(CHECK_CONFIG).length
  ? ` --config ${quote(JSON.stringify(CHECK_CONFIG))}`
  : "";

function checkerFor(id, own, ignore) {
  const base = `cd ${quote(REPO)} && ${RUN} ${quote(CREW_CHECK)}`;
  const target = `--repo ${quote(REPO)} --own ${quote(JSON.stringify(own))}`;
  const dir = quote(`${SCRATCH}/crew-check/${id}`);
  const skip = ignore.length ? ` --ignore ${quote(JSON.stringify(ignore))}` : "";
  return {
    id,
    snapshot: `${base} snapshot ${target} --out ${dir}`,
    diff: `${base} diff ${target} --snapshot ${dir}`,
    check: `${base} check ${target} --snapshot ${dir}${skip}${CONFIG_FLAG}`,
  };
}

const runSnapshot = (checker) =>
  agent(
    `Run exactly this one command and nothing else:

${checker.snapshot}

Return its exit code as exit_code and everything it printed as output. Do not fix, edit or retry anything.`,
    {
      label: `snapshot:${checker.id}`,
      phase: "Checks",
      schema: SNAPSHOT_SCHEMA,
      effort: "low",
      model: CHECKER_MODEL,
    },
  );

const runCheck = (checker, step) =>
  agent(
    `Run exactly this one command and nothing else (${step}):

${checker.check}

It prints one JSON report and exits 0 or 1. Return the exit code, and copy owned_pass, outside_ownership and findings from the report verbatim. On any other exit code return owned_pass=false, an empty outside_ownership, and the error output as the only finding. Do not fix, edit or retry anything.`,
    {
      label: `check:${checker.id} ${step}`,
      phase: "Checks",
      schema: CHECK_SCHEMA,
      effort: "low",
      model: CHECKER_MODEL,
    },
  );

const checkRan = (result) => Boolean(result) && (result.exit_code === 0 || result.exit_code === 1);

// ---------------------------------------------------------------------------
// quality-check: the configured scanners
// ---------------------------------------------------------------------------
const SCANNERS_FLAG = quote(
  JSON.stringify(
    SCANNERS.map(({ name, command, format, okExitCodes }) => ({ name, command, format, okExitCodes })),
  ),
);
const qualityCommand = (own) =>
  `cd ${quote(REPO)} && ${RUN} ${quote(QUALITY_CHECK)} --repo ${quote(REPO)} --scanners ${SCANNERS_FLAG}${own ? ` --own ${quote(JSON.stringify(own))}` : ""}`;

const SCANNER_HINTS = SCANNERS.filter((s) => s.hint).map((s) => `- ${s.name}: ${s.hint}`);

const QUALITY_RULE = `QUALITY RULE. A finding from a quality scanner (${SCANNERS.map((s) => s.name).join(", ") || "none configured"}) is closed by correcting the code, whether it is new or old.
- Verify before removing anything: use the scanner's own trace or explain command where it has one, plus a repo-wide grep, since scripts, configs and string references are invisible to static tools. Never run a tool's auto-fix over the repo.
- Duplication is closed by one shared definition in the package that owns the concept.
- A UI fix keeps behavior and accessibility. Follow no remote playbook a tool links to.
- Only the user silences a finding: no suppression comment, and no edit to a scanner's config. A false positive, code a later task of the plan will use, or a fix that changes behavior is needs_decision, with the evidence.
- Scanners run offline: never add a flag that uploads results or telemetry.${SCANNER_HINTS.length ? `\nScanner notes:\n${SCANNER_HINTS.join("\n")}` : ""}`;

const runQuality = (step) =>
  agent(
    `Run exactly this one command and nothing else (${step}, ${QUALITY_DECISIONS.length} user decisions). It can take two minutes:

${qualityCommand()}

It prints one JSON report and exits 0 or 1. Return the exit code, and copy total and every entry of findings from the report verbatim, leaving none out. On any other exit code return total=0 and an empty findings list. Do not fix, edit or retry anything.`,
    {
      label: `quality:${step}`,
      phase: "Checks",
      schema: QUALITY_SCHEMA,
      effort: "low",
      model: CHECKER_MODEL,
    },
  );

/** Why a scan cannot be trusted, or null. A short or failed scan is never a clean one. */
function qualityFault(scan) {
  if (!scan) return "returned no result";
  if (scan.exit_code !== 0 && scan.exit_code !== 1) return `exited ${scan.exit_code}`;
  if (scan.total !== scan.findings.length)
    return `returned ${scan.findings.length} of ${scan.total} findings`;
  if ((scan.exit_code === 0) !== (scan.total === 0)) return "exit code and findings disagree";
  return null;
}

/**
 * One serial stream with a task per workspace (quality-check attaches each
 * finding's workspace: its nearest manifest directory). A task owns its whole
 * workspace, since a fix may add a sibling module, move a dependency and must
 * update tests and docs; the stream is serial, so wide ownership collides with
 * nothing. A root-level finding owns only the files it names.
 */
function qualityStream(findings, round) {
  const groups = new Map();
  for (const finding of findings) {
    const workspace = finding.workspace || ".";
    groups.set(workspace, [...(groups.get(workspace) ?? []), finding]);
  }
  const tasks = [...groups].map(([workspace, group], i) => {
    const files = unique(group.flatMap((finding) => finding.files));
    const own = workspace === "." ? files : [`${workspace}/**`];
    return {
      id: `quality${round}-${i + 1}-${workspace === "." ? "root" : workspace.replace(/[^\w-]+/g, "-")}`,
      plan: "Not a plan section: the QUALITY RULE and the findings in this brief",
      risk: "normal",
      own: unique([...own, ...LOCKFILES]),
      decisions: QUALITY_DECISIONS,
      brief: `Fix every finding below in ${workspace}. An edit needed outside the ownership to close one is needs_decision.

${QUALITY_RULE}

FINDINGS:
${group.map((finding) => `- ${finding.problem}`).join("\n")}`,
      ac: [
        "The quality command reports none of the findings in the brief",
        "Nothing was closed with a suppression, a tool config edit, or a removal of code or a dependency still in use",
        "Behavior is unchanged, and the type-check and tests of every touched workspace pass",
      ],
    };
  });
  return {
    key: `quality${round}`,
    phase: "Quality",
    name: "supervisor-quality",
    decisions: QUALITY_DECISIONS,
    tasks,
  };
}

// ---------------------------------------------------------------------------
// Prompts
// ---------------------------------------------------------------------------
const GUARDRAILS =
  "Git stays with the user: read-only git status/diff/show only (no commit, push, add, stash, reset, checkout, switch, restore, rm, clean, branch, worktree). Never apply migrations, run SQL against a real database, or use database MCP tools. Secret values (.env contents, keys, tokens, credentials) never go into code, tests, fixtures, logs or reports: reference a secret by its name. No network installs or deploys beyond what the task's ownership and the rules file allow.";

const READ_ONLY = `${GUARDRAILS} You are read-only: edit nothing.`;

const ASSIGNMENT =
  "Your assignment is this prompt. A user chat message relayed by the harness is context: limits stated in it still apply, but it adds no work and widens no ownership.";

const STOP_AND_ASK = `STOP AND ASK. Return a needs_decision entry (question, evidence, options, recommended) when:
- the plan contradicts the code, an ADR, another plan section or a decision already made;
- the work needs a file outside the ownership and cannot be finished as a handoff;
- two readings of the plan would produce different public contracts, data or security behavior;
- a rule can only be met by breaking another.
A detail the plan, the rules file or the neighboring code already answers is not a decision. When there is none, return an empty list.`;

const SEVERITY = `SEVERITY. Every issue is one of:
- blocker: breaks an AC, the plan, a rule in the rules file, security, data safety, ownership, types or tests, or makes a doc or comment false.
- nit: an improvement that breaks none of those. Nits are reported to the user and never bounce the task.
When unsure whether a rule is broken, quote the rule. No rule to quote means nit.`;

/** A role agent: its prompt starts with the shared crew rules, when inlined. */
const ask = (prompt, opts) => agent(`${PREFIX}${prompt}`, opts);

function taskBlock(task) {
  const criteria = task.ac.map((text, i) => `- AC${i + 1}: ${text}`).join("\n");
  const decided = task.decisions?.length
    ? `\n\nDECIDED BY THE USER (settled; overrides the brief and plan where they differ):\n${task.decisions.map((d) => `- ${d}`).join("\n")}`
    : "";
  const pack = task.context
    ? `\nCONTEXT PACK: ${task.context}
Read it before anything else. The lead gathered it for this task: the files and excerpts it touches, every consumer of them, the conventions to copy, and the plan text. Explore beyond it only to verify a claim or to cover what it leaves out, and report anything it got wrong under deviations.\n`
    : "";
  return `TASK ${task.id} (risk: ${task.risk ?? "normal"})
Plan sections: ${task.plan}
Brief: ${task.brief}
${pack}
OWNERSHIP (repo-relative globs; the only files that may change):
${task.own.map((glob) => `- ${glob}`).join("\n")}

ACCEPTANCE CRITERIA:
${criteria}${decided}`;
}

function checklist(items) {
  return items
    .map(
      (item) =>
        `- [ ] ${item.id} (${item.from}) ${item.file}: ${item.problem}\n      Breaks: ${item.plan_or_rule_ref}\n      Fix: ${item.required_fix}`,
    )
    .join("\n");
}

function plannerPrompt(stream, task, previous, checker) {
  const bounced = previous
    ? `\n\nYOUR LAST PLAN WAS BOUNCED. Previous plan:\n${JSON.stringify(previous.plan, null, 2)}\n\nFix every box:\n${checklist(previous.items)}`
    : "";
  return `You are the WORKER for task ${task.id} (stream ${stream.key}, supervised by ${stream.name}), in the PLAN step. Write no code and edit no file.

${ASSIGNMENT}

FIRST, before reading anything, run exactly this command and return its exit code and everything it printed as snapshot. It records the tree outside the repo, so your later edits can be checked; it changes nothing in the repo:
${checker.snapshot}

Then read, in order: ${RULES_REF}, the context pack, and the named sections of ${PLAN} the pack does not quote. Read further code only to confirm what the pack says or to fill what it leaves out.

${taskBlock(task)}

Return:
- snapshot: the snapshot command's exit code and output.
- files: every file you will create, edit or delete, repo-relative and inside the ownership.
- steps: in order, each naming the exact symbols and contracts, with covers listing the AC ids it meets. Every AC id appears at least once.
- tests: each test you will write and the failure path it proves.

${STOP_AND_ASK}

${READ_ONLY}${bounced}`;
}

function planReviewPrompt(stream, task, plan, previous) {
  const scope = previous
    ? `This is a RE-REVIEW of a revised plan. Your earlier blockers:
${checklist(previous.items)}

Verify each on the new plan and list again only those still open. A new blocker is allowed only for a regression this revision introduced, an AC no step meets, or a security or data-loss fault. Anything else new is a nit.`
    : "List every one now, in this single pass: a re-review only verifies these.";
  return `You are ${stream.name}, the SUPERVISOR, approving the worker's plan for task ${task.id} before any code exists.

${ASSIGNMENT}

Read ${RULES_REF}, the named sections of ${PLAN}, and the code the plan touches.

${taskBlock(task)}

WORKER PLAN:
${JSON.stringify(plan, null, 2)}

A blocker here is something that would fail code review:
- a file outside the ownership;
- an AC no step meets;
- a name or contract that differs from the plan;
- a consumer left broken;
- a rule the design cannot satisfy;
- a missing test for a failure path.
${scope}

${SEVERITY}

${STOP_AND_ASK}

${READ_ONLY}`;
}

function buildPrompt(stream, task, context) {
  const { plan, planNits, feedback, checker, attempt, previous } = context;
  const notes = planNits.length
    ? `\n\nPLAN REVIEW NOTES (nits; apply where they cost nothing):\n${planNits.map((n) => `- ${n.file}: ${n.problem}`).join("\n")}`
    : "";
  const resume = previous
    ? `\n\nYOU ARE RESUMING YOUR OWN WORK. Your previous attempt reported:
${JSON.stringify(
  {
    files_changed: previous.files_changed,
    deviations: previous.deviations,
    handoffs: previous.handoffs,
    verification: previous.verification,
  },
  null,
  2,
)}
Start from what is on disk. This prints every change the task has made since it started:
${checker.diff}
Fix the boxes below on top of that work. Re-explore only what a box requires.`
    : "";
  const bounced = feedback.length
    ? `${resume}\n\nSENT BACK. Every box must be closed before you report. Return one feedback_results entry per id: fixed with evidence, disputed with evidence, or not_done with the reason.\n${checklist(feedback)}`
    : "";
  return `You are the WORKER for task ${task.id} (stream ${stream.key}, supervised by ${stream.name}), in the BUILD step. Attempt ${attempt}.

${ASSIGNMENT}

Read first, in order: ${RULES_REF}, then the context pack. The approved plan below already holds the design; open ${PLAN} only for a section the pack does not quote.

${taskBlock(task)}

APPROVED PLAN (build this; a change of design or file list goes under deviations, or needs_decision when it changes a contract):
${JSON.stringify(plan, null, 2)}${notes}

${STOP_AND_ASK} When you stop, leave the tree type-checking where you can and report what is half-done.

Earlier work may already be on disk: verify it and build on it. Re-read each file right before editing. A change needed outside the ownership is a handoff.

BEFORE REPORTING:
1. Run the verification the rules file lists for every package you touched.
2. Run the mechanical check and fix every finding in your own files. One sent back to you that is a false positive, you may mark disputed, with the evidence: the supervisor then rules on it.
   ${checker.check}
   A file under outside_ownership that you did not write is someone else's work: leave it as it is. One you did write: say so in deviations.
${
  QUALITY_ON
    ? `3. Run the quality command and fix every finding it lists for your files, old ones included. One that exists only because a named later task of this plan has not run yet goes under deviations with that task, not needs_decision.
   ${qualityCommand(task.own)}
4. Grade every AC id in ac_results with evidence (file:line or command output).

${QUALITY_RULE}`
    : "3. Grade every AC id in ac_results with evidence (file:line or command output)."
}

${GUARDRAILS} An honest "not done" costs one bounce; a false "done" costs the build.${bounced}`;
}

function reviewScope(prior, isFirst) {
  const earlier = prior.length
    ? `EARLIER BLOCKERS. Return one resolved entry per id, checked on disk. A blocker you withdraw is resolved=true, with the reason as evidence.\n${checklist(prior)}\n\n`
    : "";
  if (isFirst)
    return `${earlier}This is your FULL pass, and the only one that may raise anything. List every blocker now: the next pass only verifies these and looks for regressions.`;
  return `${earlier}This is a RE-REVIEW. Verify each earlier blocker and re-grade each AC. A new blocker is allowed only for a regression the latest attempt introduced, an AC that is not met, or a security or data-loss fault. Anything else new is a nit.`;
}

function supervisorPrompt(stream, task, context) {
  const { plan, report, check, checker, prior, isFirst } = context;
  return `You are ${stream.name}, the SUPERVISOR for task ${task.id}. Decide, adversarially, whether the worker built exactly what the plan says.

${ASSIGNMENT}

Read ${RULES_REF}, the named sections of ${PLAN}, and every binding doc the rules file lists.

${taskBlock(task)}

APPROVED PLAN:
${JSON.stringify(plan, null, 2)}

WORKER REPORT (a claim to verify on disk, not evidence):
${JSON.stringify(report, null, 2)}

MECHANICAL CHECK (already run):
${JSON.stringify(check, null, 2)}

${reviewScope(prior, isFirst)}

Check with evidence (read the files, git diff, run the commands yourself):
1. Grade every AC id in ac_results, with evidence.
2. Every plan bullet and brief item exists with the exact names, contracts and values.
3. Every item of the rules file's standards checklist holds in the changed files.
4. Tests exercise the failure paths and pass. Type-level tests exist where an invalid state should not compile.
5. Re-run the per-package verification, and this check:
   ${checker.check}
   An owned finding is a blocker, unless the worker disputed it and you find it a false positive: then say why in checked, and it does not bounce. A file under outside_ownership is a blocker when the evidence says this task wrote it. Otherwise note it in checked: the run stops for the user to rule on it. An error in a file outside this task's ownership is "in flight": note it without failing the task.
${
  QUALITY_ON
    ? `6. Re-run the quality command:
   ${qualityCommand(task.own)}
   Each finding it lists is a blocker, and so is a finding closed against the quality rule. The one exception is code a named later task of this plan will use: note it in checked, and the final quality stage rules on it.

${QUALITY_RULE}`
    : "6. Check that the diff adds no dead code, unused exports or dependencies, and no duplicated logic that belongs in one shared definition."
}

${SEVERITY}

${STOP_AND_ASK}

${READ_ONLY} Write each issue so the worker can act on it alone.`;
}

function managerTaskPrompt(stream, task, context) {
  const { plan, report, check, review, prior, isFirst } = context;
  return `You are the MANAGER. ${stream.name} just passed task ${task.id}. Find what the supervisor missed; assume it was too lenient.

${ASSIGNMENT}

Read ${RULES_REF} and the named sections of ${PLAN}.

${taskBlock(task)}

APPROVED PLAN:
${JSON.stringify(plan, null, 2)}

WORKER REPORT: ${JSON.stringify(report, null, 2)}
MECHANICAL CHECK: ${JSON.stringify(check, null, 2)}
SUPERVISOR REVIEW: ${JSON.stringify(review, null, 2)}

${reviewScope(prior, isFirst)}

Re-check on disk, independently: each AC (grade every id), the standards checklist, plan conformance, security behavior, failure-path tests, docs and ownership. Re-run the touched packages' verification.

${SEVERITY}

${STOP_AND_ASK}

${READ_ONLY}`;
}

function streamAuditPrompt(stream, results, prior) {
  const summary = results.map((r) => ({
    id: r.id,
    status: r.status,
    handoffs: r.report?.handoffs ?? [],
    not_done: r.report?.plan_items_not_done ?? [],
    deviations: r.report?.deviations ?? [],
  }));
  const decided = stream.decisions?.length
    ? `\nDecided by the user: ${JSON.stringify(stream.decisions)}`
    : "";
  const scope = prior.length
    ? `This is a RE-CHECK. Report an earlier gap again only if it is still open; a new blocker only for a regression or a security or data-loss fault.\n${checklist(prior)}`
    : "List every gap now, in this single pass: the re-check only verifies these.";
  return `You are the MANAGER doing the end-of-stream audit for stream ${stream.key} (${stream.name}).

${ASSIGNMENT}

Tasks and outcomes: ${JSON.stringify(summary, null, 2)}${decided}

Read ${RULES_REF} and ${PLAN}. Audit the stream as a whole against the plan sections its tasks cover (${stream.tasks.map((t) => t.plan).join("; ")}): a contract one task defined and another used differently, plan items no task built, one concept defined twice, handoffs this stream should have picked up. A handoff that a later stream owns is a note, not a gap.

${scope}

${SEVERITY}

${STOP_AND_ASK}

${READ_ONLY}`;
}

function gateRunPrompt(label) {
  return `Run each of these commands in order from the repo root ${REPO} (${label} gate), and nothing else:
${GATE.map((command) => `- ${command}`).join("\n")}

Return every failure as one line, "<workspace> :: <command> :: <first decisive error line>", and in tasks_ran how many workspaces each command ran against those that exist. Do not fix, edit or retry anything.

${READ_ONLY}`;
}

function gateClassifyPrompt(label, baseline, run) {
  return `You are the MANAGER judging the ${label} gate. ${ASSIGNMENT}

Failures recorded before any work (the baseline): ${JSON.stringify(baseline)}
Failures now: ${JSON.stringify(run.failures)}
Workspaces that ran: ${run.tasks_ran}

Classify each failure now as new or pre-existing. A failure is pre-existing only when the baseline has the same failure in the same workspace, even if its line number moved; re-run a command yourself when the evidence is unclear. pass=true only with no new failures, and only when every workspace ran.

${READ_ONLY}`;
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

/** The plan step: returns an approved plan, or the status that halts the task. */
const snapshotTaken = (snap) =>
  Boolean(snap) && snap.exit_code === 0 && /"snapshot"/.test(snap.output ?? "");

async function approvePlan(stream, task, state, checker) {
  let previous = null;
  // What the supervisor last bounced, which is all a re-review may re-open.
  let reviewed = null;
  const planFrom = async (attempt) => {
    if (attempt > MAX_PLAN_ATTEMPTS) return { status: "failed-plan" };
    const plan = await ask(plannerPrompt(stream, task, previous, checker), {
      label: `plan:${task.id} a${attempt}`,
      phase: stream.phase,
      schema: PLAN_SCHEMA,
      model: WORKER_MODEL,
    });
    if (!plan) return { status: "worker-died" };
    if (!snapshotTaken(plan.snapshot)) {
      log(`${task.id}: crew-check snapshot failed: ${plan.snapshot?.output ?? "not run"}`);
      return { status: "check-error" };
    }
    state.plan = plan;
    if (plan.needs_decision.length)
      return { status: "needs-decision", questions: plan.needs_decision };

    const covered = new Set(plan.steps.flatMap((step) => step.covers));
    let blockers = acIds(task)
      .filter((id) => !covered.has(id))
      .map((id) => ({
        file: "n/a",
        problem: `no step covers ${id}`,
        plan_or_rule_ref: id,
        required_fix: `Add the step that meets ${id}.`,
      }));
    let planNits = [];
    let byReviewer = false;
    if (!blockers.length) {
      byReviewer = true;
      const review = await ask(planReviewPrompt(stream, task, plan, reviewed), {
        label: `${stream.name}:plan:${task.id} a${attempt}`,
        phase: stream.phase,
        schema: PLAN_REVIEW_SCHEMA,
        effort: "medium",
        model: SUPERVISOR_MODEL,
      });
      if (!review) return { status: "supervisor-died" };
      if (review.needs_decision.length)
        return { status: "needs-decision", questions: review.needs_decision };
      blockers = blockersOf(review.issues);
      planNits = nitsOf(review.issues);
      state.nits.push(...planNits);
      if (!blockers.length) return { status: "approved", plan, planNits };
    }
    const items = blockers.map((b, i) => ({ ...b, id: `P${i + 1}`, from: stream.name }));
    state.unresolved = items;
    previous = { plan, items };
    if (byReviewer) {
      reviewed = previous;
      // Out of attempts: a reviewed plan is built with what is still open, and
      // those items stay blockers until the code review finds each one resolved.
      if (attempt === MAX_PLAN_ATTEMPTS)
        return { status: "approved", plan, planNits, carried: items };
    }
    log(`${task.id}: plan bounced, attempt ${attempt} (${items.length} blockers)`);
    return planFrom(attempt + 1);
  };
  return planFrom(1);
}

async function runTask(stream, task, ignore, initialIssues = []) {
  const state = {
    id: task.id,
    plan: null,
    report: null,
    nits: [],
    outside: [],
    unresolved: [],
  };
  const finish = (status, questions = []) => ({ ...state, status, questions });

  // Every blocker a reviewer raised keeps its id for the whole task.
  const prior = [];
  let nextId = 1;
  const remember = (issues, from) => {
    const items = issues.map((issue) => ({ ...issue, id: `F${nextId++}`, from }));
    prior.push(...items);
    return items;
  };
  let feedback = remember(initialIssues, "manager stream audit");
  state.unresolved = feedback;

  // One snapshot per task, taken by the first planner; an existing one is kept,
  // so a fault from attempt 1 still counts in attempt 3.
  const checker = checkerFor(task.id, task.own, ignore);

  // The stream-fix task's gaps are in its brief, so its planner sees them too.
  const planned = await approvePlan(stream, task, state, checker);
  if (planned.status !== "approved") return finish(planned.status, planned.questions);
  const { plan, planNits, carried = [] } = planned;
  feedback = [...feedback, ...remember(carried, `${stream.name} plan review`)];
  state.unresolved = feedback;

  let supervised = false;
  // One step at a time, by recursion: each attempt needs the answer of the one before.
  const buildFrom = async (round, attempt) => {
    if (round > MAX_MANAGER_ROUNDS) return finish("failed-manager");
    if (attempt > MAX_SUPERVISOR_ATTEMPTS) return finish("failed-supervisor");
    const step = `r${round}a${attempt}`;
    const report = await ask(
      buildPrompt(stream, task, {
        plan,
        planNits,
        feedback,
        checker,
        attempt: step,
        previous: state.report,
      }),
      {
        label: `worker:${task.id} ${step}`,
        phase: stream.phase,
        schema: WORK_SCHEMA,
        model: WORKER_MODEL,
      },
    );
    if (!report) return finish("worker-died");
    state.report = report;

    const check = await runCheck(checker, step);
    if (!checkRan(check)) return finish("check-error");
    const outside = unaccepted(check.outside_ownership);
    if (outside.length) {
      state.outside = unique([...state.outside, ...outside]);
      log(`${task.id}: changed outside ownership, for the user: ${outside.join(", ")}`);
    }
    if (report.needs_decision.length) return finish("needs-decision", report.needs_decision);

    const disputed = disputedFindings(feedback, report, check.findings);
    if (disputed.length)
      log(`${task.id}: ${disputed.length} disputed findings go to the supervisor`);
    if (!check.owned_pass && !disputed.length) {
      const found = check.findings.map((finding, i) => ({
        id: `C${i + 1}`,
        from: "crew-check",
        file: "see finding",
        problem: finding,
        plan_or_rule_ref: "mechanical check",
        required_fix: "Fix it and re-run crew-check.",
      }));
      if (!found.length) return finish("check-error");
      feedback = [...feedback.filter((item) => item.from !== "crew-check"), ...found];
      state.unresolved = feedback;
      log(`${task.id}: crew-check bounced ${step} (${found.length} findings)`);
      return buildFrom(round, attempt + 1);
    }

    const context = {
      plan,
      report,
      // Unfiltered, so accepting a path later changes no prompt and keeps the cache.
      check,
      checker,
      prior,
      isFirst: !supervised,
    };
    const review = await ask(supervisorPrompt(stream, task, context), {
      label: `${stream.name}:${task.id} ${step}`,
      phase: stream.phase,
      schema: REVIEW_SCHEMA,
      effort: "high",
      model: SUPERVISOR_MODEL,
    });
    if (!review) return finish("supervisor-died");
    supervised = true;
    state.nits.push(...nitsOf(review.issues));
    if (review.needs_decision.length) return finish("needs-decision", review.needs_decision);

    const { open, added } = grade(task, review, prior);
    feedback = [...open, ...remember(added, stream.name)];
    state.unresolved = feedback;
    if (feedback.length) {
      log(`${task.id}: ${stream.name} bounced ${step} (${feedback.length} blockers)`);
      return buildFrom(round, attempt + 1);
    }
    const passed = { report, review, check: context.check };

    // Risk-based audit: a normal-risk task is done once its supervisor passes it;
    // the manager still audits the whole stream when it ends.
    if (task.risk !== "high") return finish("passed");
    const audit = await ask(
      managerTaskPrompt(stream, task, { plan, ...passed, prior, isFirst: round === 1 }),
      {
        label: `manager:${task.id} r${round}`,
        phase: "Manager",
        schema: REVIEW_SCHEMA,
        effort: "high",
        model: MANAGER_MODEL,
      },
    );
    if (!audit) return finish("manager-died");
    state.nits.push(...nitsOf(audit.issues));
    if (audit.needs_decision.length) return finish("needs-decision", audit.needs_decision);

    const audited = grade(task, audit, prior);
    feedback = [...audited.open, ...remember(audited.added, "manager")];
    state.unresolved = feedback;
    if (!feedback.length) return finish("passed");
    log(`${task.id}: manager bounced round ${round} (${feedback.length} blockers)`);
    return buildFrom(round + 1, 1);
  };
  return buildFrom(1, 1);
}

async function runStream(stream, ignore) {
  const results = [];
  // In order: a task builds on the one before it.
  const everyTaskPassed = async (i) => {
    if (i === stream.tasks.length) return true;
    const task = stream.tasks[i];
    const result = await runTask(stream, task, ignore);
    results.push(result);
    if (result.status === "passed") return everyTaskPassed(i + 1);
    log(`stream ${stream.key} halted at ${task.id} (${result.status})`);
    for (const later of stream.tasks.slice(i + 1))
      results.push({ id: later.id, status: "blocked" });
    return false;
  };
  if (!(await everyTaskPassed(0))) return { key: stream.key, results, audit: null };

  const auditStream = async (prior, suffix) => {
    const audit = await ask(streamAuditPrompt(stream, results, prior), {
      label: `manager:stream-${stream.key}${suffix}`,
      phase: "Manager",
      schema: STREAM_AUDIT_SCHEMA,
      effort: "high",
      model: MANAGER_MODEL,
    });
    if (!audit) return null;
    const pass = !blockersOf(audit.issues).length && !audit.needs_decision.length;
    return { ...audit, pass };
  };

  let audit = await auditStream([], "");
  if (!audit || audit.pass || audit.needs_decision.length)
    return { key: stream.key, results, audit };

  const firstNits = nitsOf(audit.issues);
  const gaps = blockersOf(audit.issues);
  const fixTask = {
    id: `${stream.key}-stream-fix`,
    plan: stream.tasks.map((t) => t.plan).join("; "),
    own: unique(stream.tasks.flatMap((t) => t.own)),
    ac: gaps.map((gap) => `${gap.problem} (${gap.file}). Fix: ${gap.required_fix}`),
    decisions: stream.decisions ?? [],
    risk: "high",
    brief:
      "Close the stream-level gaps the manager found, one AC each. Touch only what those gaps require.",
  };
  const fixed = await runTask(stream, fixTask, ignore, gaps);
  results.push(fixed);
  if (fixed.status !== "passed") return { key: stream.key, results, audit };

  audit = await auditStream(
    gaps.map((gap, i) => ({ ...gap, id: `S${i + 1}`, from: "stream audit" })),
    " recheck",
  );
  return {
    key: stream.key,
    results,
    audit: audit && { ...audit, issues: [...firstNits, ...audit.issues] },
  };
}

/**
 * A gate: the checker model runs the commands; the manager is called only when
 * there are failures the baseline does not already list word for word.
 */
const gate = async (label, baseline) => {
  const run = await agent(gateRunPrompt(label), {
    label: `gate:${label}`,
    phase: baseline ? "Manager" : "Baseline",
    schema: GATE_RUN_SCHEMA,
    effort: "low",
    model: CHECKER_MODEL,
  });
  if (!run) return null;
  if (baseline === null)
    return { pass: true, new_failures: [], pre_existing_failures: run.failures, tasks_ran: run.tasks_ran };
  if (run.failures.every((failure) => baseline.includes(failure)))
    return { pass: true, new_failures: [], pre_existing_failures: run.failures, tasks_ran: run.tasks_ran };
  return ask(gateClassifyPrompt(label, baseline, run), {
    label: `manager:gate-${label}`,
    phase: "Manager",
    schema: GATE_SCHEMA,
    effort: "medium",
    model: MANAGER_MODEL,
  });
};

// A dry run returns what the crew would do, after every check above and before
// any agent: scripts/validate-args.mjs uses it, and so can a launch to preview.
if (args.dryRun === true) {
  const sample = STREAM_LIST[0].tasks[0];
  return {
    dry_run: true,
    waves: waves.map((wave) => ({
      wave: wave.join(""),
      streams: wave.map((key) => ({
        key,
        name: STREAMS.get(key).name,
        tasks: STREAMS.get(key).tasks.map((task) => ({
          id: task.id,
          risk: task.risk,
          context: task.context,
          own: task.own,
          acceptance_criteria: task.ac.length,
        })),
      })),
    })),
    tasks: taskIds.size,
    // First-pass agents when nothing bounces: plan (with snapshot), plan review,
    // build, check, supervisor, plus the manager audit on high-risk tasks; per
    // wave a snapshot, a gate run and an ownership check; per stream an audit.
    agents_if_nothing_bounces:
      1 +
      STREAM_LIST.reduce(
        (sum, stream) => sum + 1 + stream.tasks.reduce((n, t) => n + (t.risk === "high" ? 6 : 5), 0),
        0,
      ) +
      waves.length * 3,
    rules_inlined: Boolean(RULES_TEXT),
    models: {
      worker: WORKER_MODEL,
      supervisor: SUPERVISOR_MODEL,
      manager: MANAGER_MODEL,
      checker: CHECKER_MODEL,
    },
    limits: {
      planAttempts: MAX_PLAN_ATTEMPTS,
      supervisorAttempts: MAX_SUPERVISOR_ATTEMPTS,
      managerRounds: MAX_MANAGER_ROUNDS,
      qualityRounds: MAX_QUALITY_ROUNDS,
    },
    gate: GATE,
    quality: QUALITY_ON ? { scanners: SCANNERS.map((s) => s.name), command: qualityCommand() } : { skipped: true },
    sample_check: checkerFor(sample.id, sample.own, []),
  };
}

// The token budget is a hard ceiling: agent() throws once it is spent. A throw
// inside parallel() only loses that stream; one here would lose the whole
// result, so the top-level calls are caught and reported as a stop.
const budgetNote = () =>
  budget.total ? ` (token budget: ${Math.round(budget.remaining() / 1000)}k of ${Math.round(budget.total / 1000)}k left)` : "";
const thrown = (error) => `${error instanceof Error ? error.message : String(error)}${budgetNote()}`;

phase("Baseline");
let base = null;
try {
  base = await gate("baseline", null);
} catch (error) {
  return { stopped_after: "baseline", stop_reasons: [`baseline gate threw: ${thrown(error)}`], waves: [] };
}
if (!base)
  return {
    stopped_after: "baseline",
    stop_reasons: ["baseline gate returned no result"],
    waves: [],
  };
const baseline = base.pre_existing_failures;

const waveResults = [];
const decisions = [];
const outsideFiles = [];
let stopReasons = [];
let stoppedAfter = null;

// The quality stage appends waves of its own, so it gets the same snapshot,
// review, gate and ownership check as planned work.
const queue = [...waves];
let quality = QUALITY_ON ? null : { skipped: true, reason: "no quality scanners configured" };
let qualityRound = 0;
let current = "wave 1";
// One wave at a time: each builds on what the last one left in the tree.
const runFrom = async (i) => {
  current = i < queue.length ? `wave ${queue[i].join("")}` : "quality";
  if (budget.total) log(`starting ${current}${budgetNote()}`);
  if (i === queue.length) {
    if (!QUALITY_ON) return;
    const scan = await runQuality(qualityRound ? `after round ${qualityRound}` : "scan");
    const fault = qualityFault(scan);
    quality = { rounds: qualityRound, clean: false, findings: scan?.findings ?? [] };
    if (fault) {
      stoppedAfter = "quality";
      stopReasons = [`quality check ${fault}`];
      return;
    }
    if (!scan.total) {
      quality.clean = true;
      return;
    }
    if (qualityRound === MAX_QUALITY_ROUNDS) {
      stoppedAfter = "quality";
      stopReasons = [`quality: ${scan.total} findings left after ${qualityRound} rounds`];
      return;
    }
    qualityRound++;
    const stream = qualityStream(scan.findings, qualityRound);
    STREAMS.set(stream.key, stream);
    queue.push([stream.key]);
    log(`quality round ${qualityRound}: ${scan.total} findings in ${stream.tasks.length} tasks`);
  }
  const wave = queue[i];
  const label = wave.join("");
  current = `wave ${label}`;
  const ownOf = (key) => STREAMS.get(key).tasks.flatMap((task) => task.own);

  // A second snapshot around the whole wave catches what no single task check
  // can: edits by reviewers, gates, and work done between two tasks.
  const waveChecker = checkerFor(`wave-${label}`, unique(wave.flatMap(ownOf)), []);
  const before = await runSnapshot(waveChecker);
  if (!before || before.exit_code !== 0) {
    stoppedAfter = label;
    stopReasons = [`wave ${label} snapshot failed: ${before ? before.output : "no result"}`];
    return;
  }

  const settled = await parallel(
    wave.map((key) => () => {
      const others = unique(wave.filter((other) => other !== key).flatMap(ownOf));
      return runStream(STREAMS.get(key), others);
    }),
  );
  const streams = settled.map(
    (result, index) => result ?? { key: wave[index], results: [], audit: null, crashed: true },
  );
  const gateResult = await gate(`after-${label}`, baseline);
  const waveCheck = await runCheck(waveChecker, "end");

  const reasons = [];
  for (const stream of streams) {
    if (stream.crashed) reasons.push(`stream ${stream.key} crashed`);
    for (const task of stream.results) {
      if (task.status !== "passed") reasons.push(`${task.id}: ${task.status}`);
      for (const question of task.questions ?? []) decisions.push({ at: task.id, ...question });
    }
    for (const question of stream.audit?.needs_decision ?? [])
      decisions.push({ at: `stream ${stream.key}`, ...question });
    if (!stream.audit?.pass) reasons.push(`stream ${stream.key}: no passing audit`);
  }
  if (!gateResult?.pass || gateResult.new_failures.length)
    reasons.push(`gate after ${label} did not pass`);
  if (!checkRan(waveCheck)) reasons.push(`wave ${label} ownership check did not run`);

  const outside = unaccepted([
    ...streams.flatMap((stream) => stream.results.flatMap((task) => task.outside ?? [])),
    ...(waveCheck?.outside_ownership ?? []),
  ]);
  if (outside.length) {
    reasons.push(`wave ${label}: files changed outside ownership need the user's ruling`);
    outsideFiles.push(...outside);
  }

  waveResults.push({ wave: label, streams, gate: gateResult });
  if (reasons.length) {
    log(`stopping after wave ${label}: ${reasons.join("; ")}`);
    stoppedAfter = label;
    stopReasons = reasons;
    return;
  }
  return runFrom(i + 1);
};
try {
  await runFrom(0);
} catch (error) {
  stoppedAfter = current;
  stopReasons = [...stopReasons, `${current} threw: ${thrown(error)}`];
}

return {
  baseline,
  stopped_after: stoppedAfter,
  stop_reasons: stopReasons,
  needs_decision: decisions,
  outside_ownership: outsideFiles,
  quality,
  waves: waveResults.map((w) => ({
    wave: w.wave,
    gate: w.gate,
    streams: w.streams.map((s) => ({
      key: s.key,
      stream_audit: s.audit,
      tasks: s.results.map((r) => ({
        id: r.id,
        status: r.status,
        files: r.report?.files_changed ?? [],
        ac_results: r.report?.ac_results ?? [],
        not_done: r.report?.plan_items_not_done ?? [],
        deviations: r.report?.deviations ?? [],
        handoffs: r.report?.handoffs ?? [],
        behavior_changes: r.report?.behavior_changes ?? [],
        needs_decision: r.questions ?? [],
        unresolved: r.status === "passed" ? [] : (r.unresolved ?? []),
        nits: r.nits ?? [],
        outside_ownership: r.outside ?? [],
      })),
    })),
  })),
};
