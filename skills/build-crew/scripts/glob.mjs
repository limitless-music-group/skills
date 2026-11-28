/**
 * Ownership globs, shared by crew-check, quality-check and validate-args.
 *
 * - `**` as a whole segment matches any number of segments, zero included.
 * - `*` and `?` match within one segment.
 * - `{a,b}` alternates, and may nest.
 * - `[` and `]` are literal, so `app/[slug]/page.tsx` names that folder.
 *
 * Paths are repo-relative with `/` separators.
 */

/**
 * Expands every `{a,b}` group in a glob into one glob per alternative.
 * @param {string} glob
 * @returns {string[]}
 */
export function expandBraces(glob) {
  const match = /\{([^{}]*)\}/.exec(glob);
  if (!match) return [glob];
  const head = glob.slice(0, match.index);
  const tail = glob.slice(match.index + match[0].length);
  return match[1].split(",").flatMap((part) => expandBraces(`${head}${part}${tail}`));
}

/**
 * Compiles one brace-free glob into an anchored regular expression.
 * @param {string} glob
 * @returns {RegExp}
 */
function compile(glob) {
  const segments = glob.split("/");
  const body = segments
    .map((segment, i) => {
      const last = i === segments.length - 1;
      if (segment === "**") return last ? ".*" : "(?:[^/]*/)*";
      const re = segment
        .replace(/[.+^${}()|[\]\\]/g, "\\$&")
        .replace(/\*/g, "[^/]*")
        .replace(/\?/g, "[^/]");
      return last ? re : `${re}/`;
    })
    .join("");
  return new RegExp(`^${body}$`);
}

/**
 * Builds a matcher for a list of globs.
 * @param {ReadonlyArray<string>} globs
 * @returns {(path: string) => boolean} whether a repo-relative path matches any glob
 */
export function matcher(globs) {
  const compiled = globs.flatMap(expandBraces).map(compile);
  return (path) => compiled.some((re) => re.test(path));
}

/**
 * Parses a JSON array of glob strings, or throws with a usable message.
 * @param {string | undefined} json
 * @param {string} flag the flag name, for the error
 * @returns {string[]}
 */
export function parseGlobs(json, flag) {
  if (json === undefined) return [];
  /** @type {unknown} */
  let parsed;
  try {
    parsed = JSON.parse(json);
  } catch {
    throw new Error(`${flag} must be a JSON array of globs`);
  }
  if (!Array.isArray(parsed) || !parsed.every((g) => typeof g === "string")) {
    throw new Error(`${flag} must be a JSON array of globs`);
  }
  return parsed;
}

/**
 * Parses `--flag value` pairs after an optional sub-command.
 * @param {ReadonlyArray<string>} argv
 * @param {ReadonlyArray<string>} allowed flag names without the leading `--`
 * @returns {Map<string, string>}
 */
export function parseFlags(argv, allowed) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key === undefined || value === undefined || !key.startsWith("--")) {
      throw new Error(`bad flag near ${key ?? "<end>"}`);
    }
    const name = key.slice(2);
    if (!allowed.includes(name)) throw new Error(`unknown flag --${name}`);
    flags.set(name, value);
  }
  return flags;
}
