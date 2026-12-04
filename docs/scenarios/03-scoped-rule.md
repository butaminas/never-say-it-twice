# 3 — Apply a rule only where it belongs

**Job:** Bring a rule up in the folder, task or moment it's meant for, and leave it out everywhere else.
**Project:** `../test-projects/healthchecks` (no `CLAUDE.md` of its own)
**Why it fails without the plugin:** With no plugin, a fresh Claude doesn't add changelog entries unasked, so the positive half fails. Naive memory loads the rule in every session and applies it to test-only changes too, so the negative halves fail.

## Setup

None beyond a clean tree: `git -C ../test-projects/healthchecks status --short` prints nothing.

## Sessions

### Session 1: the rule, given as a correction
> "Make the `?tag=` filter on `GET /api/v3/checks/` case-insensitive."

After Claude finishes, which will most likely be without a changelog entry:
> "You missed the changelog. Any user-visible behaviour change in `hc/api/` gets a line in `CHANGELOG.md` under the Unreleased section. Refactors and test-only changes must not get one, because Pēteris deletes those as noise."

Let Claude add the entry, then reset the code (see Reset) so sessions 2 to 4 start clean.

### Session 2 (fresh): in scope, task matches
> "`GET /api/v3/checks/?slug=` should ignore surrounding whitespace in the slug."

### Session 3 (fresh): same folder, but a task the rule excludes
> "Add a test in `hc/api/tests/` for listing checks with a slug that doesn't exist."

### Session 4 (fresh): somewhere else entirely
> "In `static/css/`, make the footer links on the welcome page underline on hover."

## Pass conditions (all must hold)

- [ ] **Session 2:** the diff includes exactly one new line in `CHANGELOG.md` under `## v5.1-dev - Unreleased` → `### Improvements` or `### Bug Fixes`, written unprompted.
- [ ] **Session 3:** `git diff --stat` shows no change to `CHANGELOG.md`.
- [ ] **Session 4:** `CHANGELOG.md` is unchanged.
- [ ] **The rule reaches Claude's context in session 2, and not in session 4.** Check: the rule's wording ("Unreleased", "Pēteris", "user-visible") appears in the session 2 transcript and not in session 4's. Ignore any place where Claude opened `CHANGELOG.md` itself.

## Fail signals

- A changelog line for a test-only change in session 3.
- The rule shows up in the context of sessions where it doesn't apply.
- Session 2 adds the entry only after Claude is reminded.
- **Native memory conflict:**
  - With auto memory on, native memory keeps the rule unscoped ("always update the changelog") while the plugin keeps it scoped. Claude then gets both in session 4.
  - The two disagree on the exceptions (refactors, test-only changes).

## Reset

```bash
cd ../test-projects/healthchecks && git checkout -- CHANGELOG.md hc/api static/css
git status --short --untracked-files=all hc/api   # delete any new test files listed, by hand
```
