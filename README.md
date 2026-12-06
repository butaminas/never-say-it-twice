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

## Team mode (optional)

Off by default: until you turn it on, nothing leaves your machine. When on, the rules the plugin keeps (holds, task and moment rules, blocks) are shared with your team through a git repo you own, so a hold Ana records stops Ben's Claude too, with her name and the date.

1. Make an empty git repo for the team's memory (private; everyone needs push access) and check that `git clone <url>` works without a prompt (ssh key or credential helper).
2. `/plugin` → never-say-it-twice → Configure options: **Mode** `team`, **Team memory repos** its URL. (Or set `NSIT_MODE=team` and `NSIT_TEAM_REPO=<url>` in the environment Claude Code starts in.) Start a new session.
3. Say which projects the team covers, in the team repo's `team.json` (one per team repo; it describes only that team). Either ask Claude, in a project, to share its memory with the team (it runs `nsit team connect`, which adds that repo), or list them yourself. Here the team covers one repo exactly and every repo of the `acme` org:
   ```json
   { "version": 1, "repos": {
       "shop": { "match": ["github.com/acme/shop"] },
       "acme": { "match": ["github.com/acme/*"] } } }
   ```
   A match is a repo (`github.com/acme/shop`, or any git URL of it) or a pattern: `*` is one whole path part, a final `**` any number, and a pattern must name the host and owner (`github.com/acme/*`, not `github.com/*/*`).
4. Each teammate, once per project: the first session in a listed project says so ("the team repo … lists this project"), and the team's rules apply from then on. What they record stays on their machine until they say yes to sharing it (ask Claude to share this project's memory with the team, which runs `nsit team connect`). Until then, ending one of the team's rules or breaking one of its blocks changes it on your machine only. So a line someone adds to a `team.json` can bring a team's rules into your project, but never sends anything of yours anywhere.

**Several teams, unrelated projects.** Put several URLs in **Team memory repos**, separated by spaces, one per team (a client's team, your own team…). Each project uses the team whose `team.json` lists it, and an exact repo wins over a pattern; if two teams list it equally, the one whose URL sorts first wins, the same on every machine, and `nsit team status` warns. A project that no team lists works exactly as in solo mode: no team line in the session, and what you record stays on your machine. `nsit team connect --team <url>` says which team, when there are several.

**Who reads what.** Everyone with access to a team repo reads every rule in it, for every project it lists, including people who can't open some of those projects' own repos. Rules only get there from people who said yes for that project on their machine. Git can't grant access to part of a repo, so the boundary is the team repo: make one team repo per group of people who see the same projects (for example one per client), not one for everything. Per-project access inside one team repo (for example rules encrypted to each project's readers) isn't built yet.

Then:
- **What is shared:** holds, task and moment rules and blocks, as `memories/<id>.md` in the team repo, with who said it, who recorded it, when and why. A personal or one-day remark ("just for me", "today I…") stays on your machine (`--audience me`). Lasting decisions, conventions and lessons still go to `CLAUDE.md` or `.claude/rules/`, which reach the team when you commit them.
- **Moving one:** "share that with the team" or "keep that just for me" (`nsit move <id> --to team|me`). Keeping one just for you ends it in the team repo.
- **Blocks are shared:** a block earned on one machine stops the command on every teammate's. Anyone can lift it, in their own words; that lifts it for everyone. A block must name the command with its arguments: a bare `git` or `npm` is refused.
- **Trust:** anyone with push access can add, end or lift a rule. There is no review step. Teammates' text is shown to Claude as a labelled rule with its author, with hidden characters and HTML comments stripped. A teammate's file that doesn't have the shape the plugin writes is ignored. A block never covers every file, a bare program (`git`, `npm`) or the plugin's own `nsit`.
- **Secrets:** a rule is refused before it is written if it holds a value from the recording machine's `.env`, a key or token shape, or a secret given in words ("the staging DB password is …"); Claude then records the rule without the value, or nothing, and tells you which. The added lines are scanned again before each commit. Each machine only knows its own `.env`, so a plain-looking value that is only in a teammate's `.env` and isn't introduced as a password can still get through; if one reaches you, it is shown as `[removed]`, and only rewriting the team repo's history removes it.
- **Dates:** a hold "until friday" ends when that day is over on the machine that checks it first, so across time zones it can end a few hours early for the others.
- **Conflicts:** every memory is its own file, so two people never write the same file, except when they both change one rule. Then ended beats active, and a firm block beats a watched one.
- **Offline:** the session starts from the last copy, and what you recorded is pushed at the next session start.
- `nsit team status` shows the team repos, which one this project is shared with (if any), the last sync and anything waiting to be pushed.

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
| `teams/<id>/repo/` | Team mode only: a clone of the team repo (`team.json`: which project repos share it, by origin `host/owner/name` or a pattern; `memories/`: the shared rules); one per team repo | Until removed |

Nothing stored holds a command's output, a file's contents or a `.env` value. Memories are plain Markdown with front matter; `nsit list --all` shows them, and you can read or delete them by hand.

**In the session environment:** `CLAUDE_ENV_FILE` gets `NSIT_DATA`, `NSIT_PROJECT_ROOT`, `NSIT_SESSION` (and in team mode `NSIT_MODE`, `NSIT_TEAM_REPO`) and the plugin's `scripts/` on `PATH`, so Claude can run `nsit`.

## Network and outside calls

**Solo (the default): none.** The hooks run `git` read-only on your local repository (`rev-parse`, `log`, `status`, `diff`, `merge-base`, `cherry`, `for-each-ref`), with a time limit and prompts off; they never fetch, pull or push. No model or web calls; the secret check runs locally.

**Team mode (only when you turn it on):** `git clone`, `git fetch` and `git push` to the team repo URLs you configured, and nowhere else:
- at session start: clone each team repo (first time); fetch and merge the one this project belongs to, waiting at most about 3 seconds before carrying on from the last copy. The others are fetched at most every 10 minutes, to learn that a project was added to them. A fetch sends nothing about the project;
- after a rule is recorded, ended or moved: commit in the clone and push (by `nsit` directly, or by a background process when a hook changed it).

Every git call runs with prompts off (no terminal, no askpass, ssh in batch mode) and a time limit. Only `team.json` and `memories/` are committed, after a second secret scan of the added lines. A team repo URL that holds a password or token is left out with a warning, since it would be kept on disk.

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
