/**
 * The crew-check rule catalogue: the single source of truth for rule ids,
 * presets and defaults. crew-check enforces them; validate-args checks
 * `args.check` against them before launch.
 */

/** Every rule crew-check knows, with what it flags. */
export const RULES = {
  "no-as-cast": "`x as T` and `<T>x` type assertions (`as const` is allowed)",
  "no-any": "the `any` type",
  "no-non-null-assertion": "`x!` non-null assertions",
  "no-ts-ignore": "`@ts-ignore` and `@ts-nocheck` directives",
  "ts-expect-error-only-in-tests": "`@ts-expect-error` outside test files",
  "no-suppression": "a new lint or analyzer suppression comment (see `suppressions`)",
  "no-never-default": "`as never`, `satisfies never` and `const x: never = …` exhaustiveness defaults",
  "no-switch": "`switch` statements (for repos that branch with `Match` or lookup tables)",
  "no-bracket-key-access": "`obj[\"KEY\"]` string-literal bracket access",
  "no-await-in-loop": "`for await` loops (oxlint and ESLint cover `await` inside a loop body)",
  "jsdoc-missing": "an exported declaration with no JSDoc block",
};

/** Named rule sets. `strict` is the default. */
export const PRESETS = {
  strict: [
    "no-as-cast",
    "no-any",
    "no-non-null-assertion",
    "no-ts-ignore",
    "ts-expect-error-only-in-tests",
    "no-suppression",
    "no-never-default",
  ],
  effectful: [
    "no-as-cast",
    "no-any",
    "no-non-null-assertion",
    "no-ts-ignore",
    "ts-expect-error-only-in-tests",
    "no-suppression",
    "no-never-default",
    "no-switch",
    "no-bracket-key-access",
    "no-await-in-loop",
    "jsdoc-missing",
  ],
  none: [],
};

/** Comment markers that silence a linter or analyzer. A new one is a finding. */
export const DEFAULT_SUPPRESSIONS = [
  "eslint-disable",
  "oxlint-disable",
  "biome-ignore",
  "deno-lint-ignore",
  "fallow-ignore",
  "react-doctor-disable",
  "istanbul ignore",
  "c8 ignore",
];

/** Paths treated as tests: `@ts-expect-error` is allowed there, and JSDoc is not required. */
export const DEFAULT_TEST_GLOBS = [
  "**/*.test.*",
  "**/*.spec.*",
  "**/test/**",
  "**/tests/**",
  "**/__tests__/**",
];

/**
 * The `check` config, validated and with defaults applied.
 * @typedef {object} CheckConfig
 * @property {string[]} rules enabled rule ids
 * @property {string[]} suppressions suppression comment markers
 * @property {string[]} tests test-file globs
 * @property {string | null} format format-check command; changed files are appended
 * @property {string[]} formatFiles globs of changed owned files passed to `format`
 * @property {string | null} lint lint command; changed code files are appended
 */

const isStrings = (value) => Array.isArray(value) && value.every((v) => typeof v === "string");

/**
 * Validates a raw `check` object and applies the defaults.
 * @param {unknown} raw `args.check`, or undefined
 * @returns {CheckConfig}
 * @throws {Error} naming the first invalid field
 */
export function resolveCheckConfig(raw) {
  const config = raw ?? {};
  if (typeof config !== "object" || Array.isArray(config)) throw new Error("check must be an object");
  const { preset = "strict", rules, enable = [], disable = [], suppressions, tests, format, formatFiles, lint } =
    /** @type {Record<string, unknown>} */ (config);
  const known = Object.keys(RULES);
  if (typeof preset !== "string" || !(preset in PRESETS)) {
    throw new Error(`check.preset must be one of ${Object.keys(PRESETS).join(", ")}`);
  }
  for (const [name, list] of [["rules", rules ?? []], ["enable", enable], ["disable", disable]]) {
    if (!isStrings(list)) throw new Error(`check.${name} must be an array of rule ids`);
    const unknown = list.filter((id) => !known.includes(id));
    if (unknown.length) throw new Error(`check.${name}: unknown rule ${unknown.join(", ")} (known: ${known.join(", ")})`);
  }
  for (const [name, value] of [["suppressions", suppressions], ["tests", tests], ["formatFiles", formatFiles]]) {
    if (value !== undefined && !isStrings(value)) throw new Error(`check.${name} must be an array of strings`);
  }
  for (const [name, value] of [["format", format], ["lint", lint]]) {
    if (value !== undefined && value !== null && (typeof value !== "string" || !value.trim())) {
      throw new Error(`check.${name} must be a command string`);
    }
  }
  const base = rules === undefined ? PRESETS[preset] : /** @type {string[]} */ (rules);
  return {
    rules: [...new Set([...base, .../** @type {string[]} */ (enable)])].filter(
      (id) => !/** @type {string[]} */ (disable).includes(id),
    ),
    suppressions: /** @type {string[] | undefined} */ (suppressions) ?? DEFAULT_SUPPRESSIONS,
    tests: /** @type {string[] | undefined} */ (tests) ?? DEFAULT_TEST_GLOBS,
    format: /** @type {string | undefined} */ (format) ?? null,
    formatFiles: /** @type {string[] | undefined} */ (formatFiles) ?? [
      "**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json,md,css}",
    ],
    lint: /** @type {string | undefined} */ (lint) ?? null,
  };
}
