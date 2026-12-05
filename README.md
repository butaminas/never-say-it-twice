# never-say-it-twice: a project memory for Claude Code

A Claude Code plugin that gives Claude a project memory, so you don't have to explain the same thing in every session.

It listens while you work. When you agree something, correct Claude, put something on hold or hit a failure, it records it once, in the right place, with who said it, when and why. Later it brings that back only where it applies, ends it when it stops being true, and stops a rule that keeps getting broken.

The understanding is done by Claude in your session. The plugin adds hooks, a skill and a small CLI around it. It calls no model and no service of its own.

## What it does

| Job | How |
|---|---|
| **Remember decisions: who, when, why** | When a message holds a decision, convention, hold or correction, Claude records it with the `remember` skill. Lasting rules become one line in your project's instructions: `- <rule> — <who>, <date>: <why>`. |
| **Expire rules** | A rule with an end ("until the redesign branch is merged", "today", "until Friday") is kept by the plugin, not written into `CLAUDE.md`. It ends by itself when the branch lands in its target branch (by merge, squash or rebase, local or remote) or when the day is over. At session start, instruction lines that point at moved files or removed scripts are reported, with what replaced them. |
| **Scope rules** | A rule about one folder goes into `.claude/rules/<folder>.md` with a `paths:` filter, so it loads only when files there are read; when Claude works there through the shell instead (`cat`, `sed -i`), the plugin hands it that file's rules, once per session. A rule for one kind of task ("every release gets a changelog check") reaches only the prompts that ask for that task. A rule for one moment ("lint before every commit") is checked when that command is about to run. |
| **Learn from failures** | If a command failed and then worked once it was run differently (a step first, a variable set) with no code changed in between, Claude is asked to record the lesson. If a command's output says it was removed while an instruction still recommends it, Claude is pointed at that line. |
| **Replace, don't add** | Before a rule is written, `nsit place` finds the line it replaces (the same subject, an older wording, a reversed decision) and prints the edit: one line changed, no duplicate, no contradiction. Writes that would add a duplicate, or put a rule in the wrong place, are refused once, with the reason. |
| **Block a rule that keeps getting broken** | When Claude breaks a rule and you object, it is recorded as a block. From then on, every spelling of that command (`npm run x`, the script's body, `bash -c …`) and every write to the protected path is stopped before it runs. Only you can lift it, in your own words. |
| **Never keep a secret** | Every write the plugin makes, and every line Claude adds to an instruction or memory file, is checked first. Values from `.env` files, known key shapes, `Bearer …`, passwords in URLs and secret-named assignments are refused or replaced with `[removed]`. Your own lines are never touched. |

Asked "is there anything on hold?", Claude gets the list of rules in force and the ones that ended recently, so it can answer without searching.

## Install

Requires Claude Code and Node.js 22 or newer (tested on 22.0 through 26).

```
/plugin marketplace add butaminas/never-say-it-twice
/plugin install never-say-it-twice@never-say-it-twice
```

Then start a new session in your project. Nothing needs configuring.

To try it without your own settings: `./try-plugin ~/some-project` from a clone of this repo.

If no Node 22+ is found, the plugin stays out of the way and says so once a day at session start. Set `NSIT_NODE` to a Node path to choose one.

## What it writes where

**In your project** (by Claude, through normal Edit and Write, so you see every change):

| File | What |
|---|---|
| `CLAUDE.md` (or `.claude/CLAUDE.md` if that is where yours is) | Project-wide decisions, conventions and lessons, one line each |
| `.claude/rules/<folder>.md` | Rules for one folder, with a `paths:` filter |

The plugin itself edits instruction and memory files (these, Claude's auto memory for the project, your own `~/.claude` rules) only to replace a secret Claude just added there with `[removed]`.

**In the plugin's data folder** (`$CLAUDE_PLUGIN_DATA`, inside Claude Code's config folder, never in your repo):

| Path | What | Kept |
|---|---|---|
| `projects/<key>/project.json` | The project's root path, and the git root commit and origin used to recognise it | Until removed |
| `projects/<key>/memories/<id>.md` | Holds, task and moment rules, blocks: the text, who, when, why, what ends it, and the status (active or ended, with by whom and why) | Until removed |
| `projects/<key>/sessions/<id>.json` | Per-session bookkeeping: hashes of what this turn did (a failure's command key, whether a rule was recorded) | 3 days |
| `projects/<key>/sessions/<id>.lines.json` | Hashes of the lines in your instruction and memory files at the start of each turn, so a later sweep tells your lines from Claude's. Hashes only, no text. | 3 days |
| `projects/<key>/state/` | A cache of the last branch-merge check per hold | While the hold is active |
| `hot/<key>` | An empty marker: this project has an active hold (lets file reads skip Node otherwise) | While a hold is active |
| `cache/`, `node-path` | Project identity cache; the Node path that worked | Until removed |

Nothing stored holds a command's output, a file's contents or a `.env` value. Memories are plain Markdown with front matter; `nsit list --all` shows them, and you can read or delete them by hand.

**In the session environment:** `CLAUDE_ENV_FILE` gets `NSIT_DATA`, `NSIT_PROJECT_ROOT`, `NSIT_SESSION` and the plugin's `scripts/` on `PATH`, so Claude can run `nsit`.

## Network and outside calls

None of its own. The hooks run `git` read-only on your local repository (`rev-parse`, `log`, `status`, `diff`, `merge-base`, `cherry`, `for-each-ref`), with a time limit and prompts off; they never fetch, pull or push. No model or web calls; the secret check runs locally.

## How it works

- `solution/hooks/hooks.json`: hooks on SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure and Stop, all through `hooks/run.sh` → `lib/hook.js`.
- `solution/skills/remember/SKILL.md`: how Claude records something: which kind, where it goes, the line format.
- `solution/scripts/nsit`: the CLI Claude calls: `nsit place` (where a lasting rule goes and which line it replaces), `nsit remember` (holds, tasks, moments, blocks), `nsit end`, `nsit list`.
- Secret checks: `lib/secrets.js`, `lib/guards.js`, `lib/sweep.js`. Rules and their ends: `lib/rules.js`, `lib/enforce.js`. Learning: `lib/learn.js`, `lib/stale.js`.

Plain JavaScript, no dependencies, no build step.

## Tests

- `node --test tests/unit/*.test.mjs`: unit and end-to-end hook tests, no model.
- `tests/run-all.sh --plugin on|off`: headless Claude sessions through the six jobs on a small fixture project (`tests/fixtures/shared-app`). Each scenario is written to fail without the plugin; `--plugin off` checks that.
- `tests/node-matrix.sh`: the unit tests on Node 22.0 through 26.

## Licence

MIT
