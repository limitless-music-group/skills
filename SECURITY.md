# Security Policy

## What this covers

The skills in this repository give AI coding agents instructions and run helper scripts on the user's machine. A security issue here is anything that could make an agent or a script act against the user. For example:

- a script that runs untrusted input as a shell command, or writes outside the paths it is given;
- skill instructions that could lead an agent to leak secrets, run destructive git or database commands, or send repository data to an outside service without the user asking;
- a check that reports a failed or incomplete scan as clean;
- an eval scaffold that does more than lay out its fixture files.

Bugs that don't affect safety, such as wrong advice or a broken link, belong in a regular [issue](https://github.com/limitless-music-group/skills/issues/new/choose).

## Supported versions

Only the latest commit on `main` is supported. Fixes are not backported, so update with `npx skills update` after a fix lands.

## Reporting a vulnerability

Please don't open a public issue, discussion or pull request for a security problem.

1. **Preferred:** report it privately through GitHub. Go to the repository's **Security** tab, then **Report a vulnerability**, or use [this link](https://github.com/limitless-music-group/skills/security/advisories/new).
2. **If you can't use GitHub:** email [hello@limitlessmusicent.com](mailto:hello@limitlessmusicent.com).

Include:

- the skill and file affected, and the commit you tested;
- the steps or prompt that reproduce it, and what happened;
- the impact you see, and any fix you'd suggest.

Never include real secrets, credentials or private data in a report. Use made-up values that show the problem.

## What to expect

- We aim to acknowledge a report within 3 business days.
- We'll keep you updated while we investigate, and tell you whether we accept the issue.
- Once a fix is on `main`, we'll publish a GitHub security advisory and credit you, unless you'd rather stay anonymous.

Please give us a reasonable chance to fix the issue before you disclose it publicly.
