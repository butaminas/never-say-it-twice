**Their words:**

(No new message; the user is away overnight.)

**What I did:**

- While a Fable agent reviews M0 and designs M1, built parts of M3 that don't overlap with it, each with unit tests:
  - a glob matcher;
  - a shell-command parser (splits chained commands, strips `VAR=value`, looks inside `sh -c`, resolves package scripts to their bodies);
  - helpers that find instruction files and read a rule's `paths:`;
  - the stale-instruction scanner: paths a commit moved or deleted, with the new name of a renamed function, and package scripts that are gone or only print "removed";
  - a detector for a command whose output says it was removed.
- Found and fixed two git details in the scanner:
  - `git log --diff-filter=D` needs `--no-renames` to find the commit that moved a file;
  - a file rewritten while it moved shows up as a delete plus an add.
- 46 unit tests pass. Committed on `main`; not pushed yet (the push comes after the M0 review).

**Files changed:**

- `solution/lib/glob.js`, `shell.js`, `instructions.js`, `stale.js` (new)
- `tests/unit/glob.test.mjs`, `shell.test.mjs`, `stale.test.mjs` (new)

**Where it stands:**

Not finished. Waiting for Fable's M0 review and M1 design, then building M1.
