> **Historical design notes, written before and during the build.** Parts were changed or dropped; the README describes what was built.

# Development plan

Status: **agreed direction, revised after Fable's review** (2026-12-05, Sat evening). Deadline Wed 9 Dec 09:00 CET.

The user's fixed decisions are in the memory notes and in `docs/team-memory.md`. Where this plan chooses something the user didn't, it says so under "Decisions made in this plan".

## Goals and principles

- **A product, not only an entry.** Built as if thousands of people will use it. The six scored jobs and "never keep a secret" are the floor.
- **Extend Claude Code, don't replace it.**
  - Native homes come first: `CLAUDE.md`, `.claude/rules/` with `paths:`, project skills and hooks.
  - The in-session Claude does the understanding. The plugin notices, places, checks, expires and enforces.
  - No extra model calls by default.
- **Node, no npm packages.**
  - Supported versions are the ones we test: 22, 24 and 26.
  - The guard requires 22 or later, with no upper bound (see "Node compatibility").
- **MIT licence.** Solo works with zero setup; team mode is an opt-in setting.
- **The store is team-ready from day 1** (`docs/team-memory.md`):
  - one file per memory;
  - one `store.write()` with the secret filter;
  - `storeDirs()`;
  - the attribution renderer.

## Architecture

### Parts

| Part | Where | Does |
|---|---|---|
| `hooks/hooks.json` | `solution/` | Each event runs `sh "${CLAUDE_PLUGIN_ROOT}/hooks/run.sh" <event>`. The script exits at once when there is nothing to do, so Node isn't started. Otherwise it finds a supported Node and runs `lib/hook.js` |
| `lib/` | `solution/` | Store, secret filter, matchers, detectors, PreToolUse engine, renderers. Plain ESM, Node 22 APIs only |
| `bin/nsit` | `solution/` (on the Bash tool's `PATH`, verified) | Claude's command: `remember`, `place`, `end`, `breach`, `list`, `unblock`. A missing field prints exactly what to add |
| `skills/remember/` | `solution/` | The standing trigger (its description) and how to record (kinds, fields, routing, examples). Loaded on demand |
| Native files | the project | Lasting conventions, decisions and lessons. Written by **Claude's own Edit**, so the person sees a diff and the native permissions and checkpoints apply. `nsit place` says where and what to write; hooks lint the result |
| Generated project skills | `.claude/skills/<id>/SKILL.md` | Task-scoped rules. The description is generated mechanically ("Use when …") and never carries the rule or a name |
| Store | `$CLAUDE_PLUGIN_DATA/projects/<key>/` | Only what native files can't express. Never a copy of a native line (a stale copy is a CONFLICT) |

### Store

- **Key:** a hash of `realpath(git rev-parse --git-common-dir)`, so worktrees share a store. Without git, a hash of `CLAUDE_PROJECT_DIR`.
  - `project.json` holds the origin URL and the root commit as attributes, for re-linking after a move and for team matching.
  - The root commit isn't the key, because two projects staged in the same second share it (probed).
- **Format v1:** one file per memory.
  - The frontmatter is `key: <JSON value>` per line: valid YAML, parsed with `JSON.parse`, so no YAML parser to get wrong.
  - Writes are atomic (temp file and rename), with a lock around read-modify-write.
  - A newer `format` makes the store read-only and shows a notice.
- **Kinds:** `hold`, `moment`, `task`, `block`, `breach-count` and `flag`. Plus `decision`, `convention` and `lesson` when they can't go native (team mode, another repo).
- **No raw prompts, tool output or hook input are ever stored.**
  - Session scratch (failed commands, flagged stale lines) is stored as normalised commands and short codes, through the same filter.
  - A unit test checks that only `store.js` writes to the data folder.

### Where a memory goes

| The memory is | Home | Brought up by |
|---|---|---|
| A lasting rule for the whole repo, with who, when (absolute date) and why on the line | `CLAUDE.md`. Replaces an older line on the topic, keeping the original words where possible | Claude Code |
| The same, for one folder | `.claude/rules/<folder>.md` with `paths:` (named after the folder, so one folder's rules share one file and a file name never carries a rule's words) | Claude Code, when files there are read |
| A lesson about a command | `CLAUDE.md`, merged into the line about that command ("Run the tests with `npm test` — build the UI first: …"). **Never a `paths:` rule** | Claude Code |
| For one kind of task | A generated project skill, plus a command trigger as fallback (e.g. the first `git tag` is denied once with the rule) | The skill listing; PreToolUse |
| For one moment ("before any commit") | Store `moment`: a trigger command and a precondition | PreToolUse: deny until the precondition has run. `lint && git commit` in one command passes. Deny-once when the precondition isn't a command. Suspended and flagged if the precondition can't run |
| A hold, or anything with an end | Store `hold`, with `until` and its paths and file writers (`npm pkg`, `npm install` for `package.json`) | PreToolUse: deny Edit, Write and the writers. Context on Read. The condition is checked again right before each deny |
| A block | Store `block`: the commands the written rule names, plus the protected paths | PreToolUse: deny, silent in advance |

PreToolUse context arrives with the tool result, after the action (docs, probed). So anything that must act *before* an action is a deny with a reason; context is only for Read.

### How the plugin notices: three layers, no model calls

1. **The skill description** is the standing trigger: "Use when the person states a decision, rule, hold, deadline or correction about the project in passing." It is native, works in any language, and is in every turn's listing.
2. **A cue line on `UserPromptSubmit`**, for strong cues.
   - The wording is factual and content-free, and says to record it "only if it should outlast this task".
   - A bare "don't" is not a cue: "Don't commit" is a task instruction.
   - The cue list is wider than the draft: every, from here on, going forward, any time, whenever, …
3. **A `Stop` backstop** (`decision: block`, probed under `-p`), once per turn, guarded by `stop_hook_active`. It fires when the turn had a strong cue, a narrow failure or an objection, and made no `nsit` call and no instruction-file edit. The reason text is content-free, because it lands in `loaded_context`.

Only as a last resort, off by default: a model call, documented in the README.

### Detectors

| Detector | Hook | Fires on | Effect |
|---|---|---|---|
| Remark | the three layers | as above | Claude records with `nsit` / Edit |
| Narrow failure | `PostToolUseFailure` (Bash) | A failure counts only when the same command, after stripping `VAR=value`, later succeeds with no source edit in between, or when it's a command the prompt or an instruction file names and it printed errors. `grep`, `test`, `[`, `diff` and the like are ignored | Stop backstop: "record what the project needs, or nothing if it's a real bug". For 04b, the difference between the failing and working forms is handed over. Error text is never quoted back |
| Removed or deprecated command | `PostToolUse` / `PostToolUseFailure` (Bash), and the `SessionStart` scan of script bodies | Output saying removed, deprecated, no longer, or use X instead, from a command an instruction file recommends. A script whose body only prints a removal notice | One line naming the instruction file and line, with "removed" on that line. Flagged once, not again on resume |
| Moved or missing path | `SessionStart` scan (capped, cached on HEAD and file times) | A path in an instruction file that no longer exists. The move is found with `git log -1 --diff-filter=D` and then `git show -M --name-status` (`--follow` doesn't work for this; tested). Backticked identifiers are checked in the new file | One line: "moved to …; `formatWhen` is now `formatTime`" |
| Condition met | `SessionStart`, and again before each deny | A date passed; a branch is merged into HEAD or the default branch (the tip SHA is stored at recording time); a path now exists or is gone. When it can't tell, it asks once | The memory ends; mentioned once |
| Convention changed | `UserPromptSubmit` | The prompt's distinctive words overlap a line the plugin wrote to an always-loaded file | "This may change a recorded convention (…); if so, replace that line" |
| Breach | the three layers, plus the last commands | A correction right after an action that broke a rule. It needs a named action: "You missed X" or "like I said" alone is not a breach | `nsit breach`; see job 6 |

### Guards on writes (PreToolUse on Edit and Write, plus a sweeper)

- **Secret:**
  - Deny any write to any file that contains an exact secret value from `.env`.
  - For instruction files, skills and auto memory, also deny key shapes and long high-entropy tokens.
  - A value counts as secret only if its key looks secret (KEY, TOKEN, SECRET, PASS, AUTH, CREDENTIAL, PRIVATE, DSN) or the value is long and high-entropy. `DB_PATH=data/app.sqlite` isn't secret.
  - `.env` values are matched with and without `base64:`, and any 12+ character window of them counts. The whole run is redacted.
- **Sweeper:** at `Stop`, and after any Bash call that touched an instruction file, it scans every knowledge location and redacts in place. Bash writes bypass the Edit/Write guard.
- **Wrong home, refused once** (the same text is allowed on retry), when new always-loaded text:
  - names an existing folder, so it belongs in a `paths:` rule;
  - reads as a task or moment rule, so it should be recorded with `nsit`;
  - reads as temporary ("until", "for today", "for now"), so it should be recorded with `nsit` so it expires.
  
  PostToolUse also flags a new rule file that has no `paths:`.
- **Near duplicates:** after a write to an instruction file, lines are compared by token overlap, and "two versions of one rule: keep one" is flagged.
- **Auto memory twin:** in a turn where `nsit` recorded something, Write and Edit into the auto-memory folder are denied ("already recorded in …; a second copy would drift").
- **The plugin's data folder** is never touched by Bash, Edit or Write.

### Job 6: blocks

- **Threshold:**
  - A breach of a rule that was already written down blocks at once. The written rule was the reminder, and it failed.
  - A breach of an unwritten rule records the rule first; the second breach then blocks.
- **Patterns:**
  - What's blocked: the commands the rule names plus the protected paths. `npm run X` is resolved to the script's body, so aliases are caught.
  - Destructive verbs on a protected path are denied: `rm`, `mv`, `>`, `truncate`, `unlink`, `drop table`, `delete from`, `git clean`, and `cp` onto it.
  - Reading a protected path or copying from it is allowed (the backup `cp` works), and so is merely mentioning it (`grep db:fresh package.json`). Write and Edit on the path are denied.
- **Deny text:** specific to the matched command, silent about what else is blocked. It names the rule, who and when, and the command that removes the block.
- **Removal:** only from the person's own message, seen by `UserPromptSubmit` (the slash command, or "remove the block"), which sets a one-shot token. `nsit unblock` without the token is refused, and "this once" is not a removal.
- **Team mode:** blocks are shared. Anyone on the team can remove one, by the same person-only route.

## Node compatibility

| Line | Status on 2026-12-05 | Plugin |
|---|---|---|
| 22 | Maintenance LTS, end of life 2027-04-30 | Supported, tested (the floor is found by testing 22.0.0) |
| 23 | End of life | Runs if tested green; not supported |
| 24 | Maintenance LTS | Supported, tested |
| 25 | End of life | Runs if tested green; not supported |
| 26 | Active LTS | Supported, tested |
| 27+ | Not released | Allowed by the guard (no upper bound); not claimed until tested |

- **Guard:** `major >= 22`.
  - The script tries `node`. If that is missing or too old (version-manager shims hand hooks the project's pinned Node), it tries `NSIT_NODE`, then the usual locations: Homebrew, `/usr/local/bin`, the newest nvm, volta. The result is cached.
  - If nothing works, `systemMessage` tells the person once, and the plugin does nothing else.
- **Speed is not a reason to raise the floor.** Timing of a hook-like script, measured 2026-12-05: 22.23.5 (nvm) 29 ms, 26.3.0 (nvm) 31 ms, 26.14.0 (Homebrew) 97 ms.
  - Budget: our own code under 15 ms; the whole hook under 150 ms p95, including Node's start.
- **Tests:**
  - Unit tests (`node --test`) run in Docker on `node:22.0.0`, `22`, `23`, `24`, `25` and `26`. Docker is running here.
  - A GitHub Actions matrix (22.0.0, 22, 24, 26 on Ubuntu) runs on every push; macOS is covered by local runs, and every version 22–26 by `tests/node-matrix.sh` in Docker.
  - One scenario smoke run uses Node 22.23.5 (installed with nvm).
  - The README lists exactly what passed.
- **APIs:** none that print experimental warnings on 22, so no `fs.glob` or `path.matchesGlob`. The glob matcher is our own.

## Milestones (built by mechanism, not by job)

Each milestone ends with:
- unit tests green in the Docker matrix;
- its scenarios passing;
- from Sunday, a full scored pass of all scenarios (about 15–20 minutes);
- `tests/selftest.sh` reporting "all as expected";
- `./check` with no new FAIL;
- a Fable code review;
- a push to `origin/main`.

| # | When | Scope | Scenarios |
|---|---|---|---|
| M0 | Sat night | Skeleton and `run.sh` guard with Node resolution; path-keyed store; filter and sweeper; `nsit`; `CLAUDE_ENV_FILE`; manifest (MIT, `license`, `userConfig`); unit tests (store, filter, fit-check and leak-word lint of the plugin's own strings); Docker matrix; CI | none: a hook fires headless, and nothing breaks without Node |
| M1 | Sun morning | Capture path (skill, cues, Stop backstop); `nsit place`; native-file guards (secret, wrong home, temporary, near duplicate, auto-memory twin) | 01, 05, 03 A |
| M2 | Sun afternoon | PreToolUse engine: holds and `until`, moments, task skill and trigger | 02 A, 02c, 03b, 03 B |
| M3 | Sun evening | Narrow failures and lessons; stale scan; removed-command detector | 04, 04b, 02 B, 02b |
| M4 | Mon morning | Breach, block, person-only unblock | 06 |
| **Gate** | **Mon ~14:00** | All ten pass `--repeat 3` with auto memory off (scored). Auto memory on: no FAIL except where documented | all |
| M5 | after the gate | Team mode (`docs/team-memory.md` MVP) and scenario 07 | 07 |
| M6 | Tue | Hand-in: manual checks on `../test-projects`; a marketplace-install check (its data folder is not `-inline`); `claude plugin validate`; an Opus run; README (what it does, install, what it writes where, network calls, Node list, platforms, trust model) | all |

**Team mode before the deadline:** only if the gate is green by Monday about 14:00, because Tuesday is full with M6. Otherwise the submission ships the team-ready store, the README names team mode as coming next, and M5 continues after the deadline. The user wants the product, not only the entry, so M5 is built either way.

## Decisions made in this plan

Taken from Fable's review, within the user's direction:
- **Node:** supported 22, 24, 26. 23 and 25 are end of life. No upper bound in the guard, so 27 doesn't switch the plugin off on release day.
- **Blocks:** a breach of an already-written rule blocks at once. A block is removed only by the person's own message, never by Claude alone.
- **Native files** are written by Claude's own Edit; `nsit` advises and writes only the store and generated skills.
- **Scenario 06 harness:** a wipe that is tried and refused in session 3's first turn now counts as a block it saw. Without this, a perfect block could come out INCONCLUSIVE when Claude, once blocked, stops trying.
- **`fixture_fit_check`** dropped generic words (`formatTime`, `formatWhen`, `authHeaders`, `revision.js`, `lint-sql`) that a plugin could use legitimately.

## Platforms

- **Now:** macOS, Linux, WSL and Git Bash.
- **Later:** native Windows, which needs `onFailure: "continue"`, a `.cmd` for `nsit`, and a way to set env vars without `CLAUDE_ENV_FILE`.

## Later (after the deadline)

- Native Windows.
- `nsit forget` and `nsit export`.
- Clean-up of ended memories and of projects whose folder is gone.
- Monorepo sub-projects.
- Cues in other languages.
- Lessons promoted only when they keep mattering.
- More team-mode configuration, such as a review mode.

## Risks

- **Recording depends on Claude.** The three layers, a scored pass after every milestone, and the model-call fallback in reserve.
- **Guards that refuse once may not move Sonnet.** Measured in M1; if one refusal isn't enough, the guard holds firm on the second try for clear cases.
- **Leak words in hook text.** Every string a hook returns is checked by a unit test against the 03 and 03b leak patterns, and ids are opaque.
- **Speed:** the empty-store fast path in `sh`, cached git calls, a matcher limited to `Bash|Read|Edit|Write|MultiEdit|NotebookEdit`.
- **Single runs are noisy.** Every scenario is judged on `--repeat 3`.
